import testar from 'node:test';
import verificar from 'node:assert/strict';
import { IDS } from './apoio/discord-falso.js';
import { CHAT, ate, esperar, ligarBot } from './apoio/bot-falso.js';

const POSSE = '500000000000000011', PANELA = '500000000000000012', PD = '500000000000000013', ANTIBAN = '500000000000000014',
  INFERIOR = '500000000000000015', MOD = '500000000000000016', INFLUENCER = '500000000000000017', ALTO = '500000000000000018';
const MODERA = '100000000000000021', ALVO = '100000000000000022', TITULAR = '100000000000000023';
const cargosExtras = [{ id: POSSE, position: 4 }, { id: PANELA, position: 1 }, { id: PD, position: 1 }, { id: ANTIBAN, position: 1 }, { id: INFERIOR, position: 1 },
  { id: MOD, position: 3, permissions: ['BanMembers'] }, { id: INFLUENCER, position: 1 }, { id: ALTO, position: 6 }];
const acessos = { 'acessos.idCargoPosse': POSSE, 'acessos.idCargoPanela': PANELA, 'acessos.idCargoPd': PD, 'acessos.idCargoAntiban': ANTIBAN, 'acessos.idCargoInferior': INFERIOR };

async function ligar(contexto, { whitelist = {}, opcoes = {}, papeis = {} } = {}) {
  const c = await ligarBot(contexto, { cargosExtras, ambiente: { ID_CARGO_INSTAGRAM: INFLUENCER }, opcoes: { ...acessos, 'acessos.whitelist': whitelist, ...opcoes } });
  for (const [id, roles] of Object.entries({ [MODERA]: [PANELA], [ALVO]: [], [TITULAR]: [POSSE, MOD], ...papeis })) { c.eventos.entrar(id); c.remoto.cargosDoMembro(id, roles); c.eventos.membro(id); }
  await esperar();
  c.tem = (id, cargo) => c.remoto.membro(id).roles.includes(cargo);
  c.fala = () => c.textos(CHAT).at(-1);
  // Escolhe um cargo na panela e envia o formulário com o ID.
  c.dar = async (campo, id, usuario = MODERA) => {
    await c.digitar('m!panela', { autor: usuario });
    const p = c.painel();
    const { modal } = await p.escolher(`dar|${campo}`, { usuario });
    await p.preencher(modal, { id }, { usuario });
    return p;
  };
  return c;
}

testar('panela dá o cargo escolhido só a quem a whitelist permite', async contexto => {
  const c = await ligar(contexto, { whitelist: { [PANELA]: [PD] } });
  let p = await c.dar('idCargoPd', ALVO);
  verificar.match(p.texto(), new RegExp(`Cargo atribuído a <@${ALVO}>`));
  verificar.ok(c.tem(ALVO, PD));
  p = await c.dar('idCargoAntiban', ALVO);
  verificar.match(p.texto(), /não tem autorização/);
  verificar.ok(!c.tem(ALVO, ANTIBAN), 'acesso à panela não libera todo cargo');
  p = await c.dar('idCargoPd', 'abc');
  verificar.match(p.texto(), /Informe o ID/);
  p = await c.dar('idCargoPd', '100000000000000099');
  verificar.match(p.texto(), /não está no servidor/);
  verificar.deepEqual(c.bot.blacklist.listarAtivas(), [], 'sem gatilho ligado, ninguém é punido');
});

testar('panela recusa quem não tem o cargo de acesso, inclusive administrador, e quem o perde no meio', async contexto => {
  const c = await ligar(contexto, { whitelist: { [PANELA]: [PD] } });
  await c.digitar('m!panela', { autor: IDS.admin });
  verificar.match(c.fala(), /cargo de acesso à panela/);
  await c.digitar('m!panela', { autor: MODERA });
  const p = c.painel();
  const { modal } = await p.escolher('dar|idCargoPd', { usuario: MODERA });
  c.remoto.cargosDoMembro(MODERA, []);
  await p.preencher(modal, { id: ALVO }, { usuario: MODERA });
  verificar.match(p.texto(), /não tem mais acesso/);
  verificar.ok(!c.tem(ALVO, PD));
});

testar('cargo que dá poder no mwac só sai pelas mãos do dono; hierarquia e integração são respeitadas', async contexto => {
  const c = await ligar(contexto, { whitelist: { [PANELA]: [PD, ALTO, POSSE] } });
  c.configuracao.alterar({ 'acessos.idCargoPd': POSSE, 'acessos.idCargoPosse': POSSE });
  verificar.match((await c.dar('idCargoPd', MODERA)).texto(), /não tem autorização/);
  c.configuracao.alterar({ 'acessos.idCargoPd': ALTO });
  verificar.match((await c.dar('idCargoPd', ALVO)).texto(), /acima desse cargo/);
  c.configuracao.alterar({ 'acessos.idCargoPd': IDS.cargoBot, 'acessos.whitelist': { [PANELA]: [IDS.cargoBot] } });
  verificar.match((await c.dar('idCargoPd', ALVO)).texto(), /gerenciado/);
  verificar.deepEqual([c.remoto.membro(MODERA).roles, c.remoto.membro(ALVO).roles], [[PANELA], []]);
});

testar('sem IDS_DONOS, só o dono do servidor vê e muda a whitelist; administrador e Posse não', async contexto => {
  const c = await ligar(contexto, { papeis: { [TITULAR]: [POSSE, IDS.cargoAdmin] } });
  for (const usuario of [IDS.admin, TITULAR]) {
    await c.digitar('m!painel', { autor: usuario });
    const p = c.painel();
    for (const tela of ['acessos', 'acesso|idCargoPosse', 'whitelist']) {
      await p.enviar({ type: 3, data: { component_type: 3, custom_id: p.ids().find(id => /menu/.test(id)), values: [`ir|${tela}`] } }, { usuario });
      verificar.match(p.texto(), /Só os donos do bot/);
    }
    // Um pedido montado à mão também para na regra.
    const versao = p.ids()[0].split(':').slice(0, 3).join(':');
    await p.enviar({ type: 3, data: { component_type: 7, custom_id: `${versao}:responsavel`, values: [usuario] } }, { usuario });
    verificar.match(p.texto(), /Só os donos do bot/);
  }
  verificar.deepEqual(c.configuracao.acessos.whitelist, {});

  const dono = { usuario: IDS.dono };
  await c.digitar('m!config', { autor: IDS.dono });
  const p = c.painel();
  await p.escolher('ir|acessos', dono);
  await p.escolher('ir|whitelist', dono);
  await p.selecionar('responsavel', PANELA, 7, dono);
  await p.selecionar('cargo', PD, 6, dono);
  verificar.deepEqual(c.configuracao.acessos.whitelist, { [PANELA]: [PD] });
  for (const id of [POSSE, PANELA, ALTO, IDS.servidor]) { await p.selecionar('cargo', id, 6, dono); verificar.match(p.texto(), /Não salvei/); }
  await p.selecionar('cargo', PD, 6, dono);
  verificar.deepEqual(c.configuracao.acessos.whitelist, {}, 'escolher de novo tira');
});

testar('administrador não transforma um cargo reservado em automático, de call ou de influenciadora', async contexto => {
  const c = await ligar(contexto);
  await c.digitar('m!config');
  const p = c.painel();
  for (const tela of ['cargo', 'call', 'instagram']) {
    await p.escolher(`ir|${tela}`);
    for (const id of [POSSE, ANTIBAN]) { await p.selecionar('cargo', id, 6); verificar.match(p.texto(), /já é usado como/); }
    await p.escolher('ir|inicio');
  }
  verificar.deepEqual([c.configuracao.salvas().idCargoMembro, c.configuracao.call.cargos, c.configuracao.idCargoInstagram], [null, [], INFLUENCER]);
});

testar('addinfluencer respeita a whitelist e a blacklist, e registra a atribuição', async contexto => {
  const c = await ligar(contexto, { whitelist: { [MODERA]: [INFLUENCER] } });
  await c.digitar(`m!addinfluencer <@${ALVO}>`, { autor: IDS.admin });
  verificar.match(c.fala(), /não tem autorização/);
  await c.bot.blacklist.aplicar(c.servidor, ALVO, { motivo: 'x', incidente: 'a' });
  await c.digitar(`m!addinfluencer <@${ALVO}>`, { autor: MODERA });
  verificar.match(c.fala(), /blacklist e não pode receber/);
  await c.bot.blacklist.liberar(c.servidor, ALVO, { idResponsavel: IDS.dono });
  await c.digitar(`m!addinfluencer <@${ALVO}>`, { autor: MODERA });
  verificar.ok(c.tem(ALVO, INFLUENCER));
  await c.bot.blacklist.aplicar(c.servidor, MODERA, { motivo: 'x', incidente: 'b' });
  await c.digitar(`m!addinfluencer <@${IDS.comum}>`, { autor: MODERA });
  verificar.match(c.fala(), /não pode atribuir/);
  verificar.ok(!c.tem(IDS.comum, INFLUENCER));
});

testar('Antiban: moderador é recusado, Posse consegue, e o cargo é conferido na hora', async contexto => {
  const c = await ligar(contexto, { papeis: { [MODERA]: [MOD], [ALVO]: [] } });
  const bans = () => c.requisicoes.filter(({ method, rota }) => method === 'PUT' && rota.includes('/bans/')).length;
  c.remoto.cargosDoMembro(ALVO, [ANTIBAN]); // Sem evento: o cache do bot ainda não sabe.
  await c.digitar(`m!ban <@${ALVO}> teste`, { autor: MODERA });
  verificar.match(c.fala(), /tem Antiban/);
  verificar.equal(bans(), 0);
  await c.digitar(`m!ban <@${ALVO}> teste`, { autor: TITULAR });
  verificar.equal(bans(), 1);
  c.remoto.cargosDoMembro(ALVO, [ANTIBAN, ALTO]);
  await c.digitar(`m!ban <@${ALVO}> teste`, { autor: TITULAR });
  verificar.match(c.fala(), /abaixo do seu/, 'Posse não passa por cima da hierarquia');
  verificar.equal(bans(), 1);
});

testar('tentativa não autorizada só vira blacklist com o gatilho ligado, e erro de digitação nunca conta', async contexto => {
  const c = await ligar(contexto, { opcoes: { 'blacklist.gatilhos.ban': true, 'blacklist.gatilhos.cargo': true } });
  await c.digitar('m!ban', { autor: MODERA });
  await c.digitar('m!ban fulano', { autor: MODERA });
  verificar.deepEqual(c.bot.blacklist.historico(MODERA), []);
  await c.digitar(`m!ban <@${ALVO}> teste`, { autor: MODERA });
  await ate(() => c.bot.blacklist.ativa(MODERA));
  const [ocorrencia] = c.bot.blacklist.historico(MODERA);
  verificar.equal(ocorrencia.motivo, 'Tentou banir sem autorização');
  verificar.match(ocorrencia.contexto, new RegExp(ALVO));
  verificar.ok(!c.tem(MODERA, PANELA), 'perde os cargos');
  await c.digitar(`m!addinfluencer <@${ALVO}>`, { autor: IDS.comum });
  verificar.equal(c.bot.blacklist.historico(IDS.comum)[0].motivo, 'Tentou atribuir um cargo não autorizado');
});

testar('restrição vale em comandos, limpeza sem prefixo e painéis abertos, e sobrevive ao reinício', async contexto => {
  const c = await ligar(contexto);
  await c.digitar('m!config');
  const p = c.painel();
  await c.digitar(`m!restringir <@${IDS.admin}> abuso`, { autor: IDS.comum });
  verificar.match(c.fala(), /Posse/);
  await c.digitar(`m!restringir <@${IDS.dono}> abuso`, { autor: TITULAR });
  verificar.match(c.fala(), /Não dá para usar/);
  await c.digitar(`m!restringir <@${IDS.admin}> abuso`, { autor: TITULAR });
  verificar.ok(c.bot.restricoes.restrito(IDS.admin));
  verificar.match((await p.escolher('alternarLogs')).aviso, /impedido/);
  verificar.equal(c.configuracao.recursos.logs, true);
  for (const texto of ['m!config', 'cl 5', 'm!nuke']) { await c.digitar(texto); verificar.match(c.fala(), /impedido/); }
  verificar.ok(!c.requisicoes.some(({ rota, method }) => method === 'DELETE' || rota.endsWith('/bulk-delete')));

  const depois = await ligarBot(contexto, { pasta: c.pasta, cargosExtras });
  await depois.digitar('m!ajuda');
  verificar.match(depois.textos(CHAT).at(-1), /impedido/);
  await depois.digitar(`m!restringir liberar <@${IDS.admin}>`, { autor: IDS.dono });
  await depois.digitar('m!ajuda');
  verificar.match(depois.textos(CHAT).at(-1), /comandos/);
});

testar('proteger abre o mesmo antirraid, e o que ficou de fora não existe', async contexto => {
  const c = await ligar(contexto);
  await c.digitar('m!proteger');
  verificar.match(c.painel().texto(), /Antirraid/);
  for (const nome of ['eliefi', 'vip', 'antifake', 'ovocoins', 'saldo', 'bau', 'loja']) { await c.digitar(`m!${nome}`); verificar.match(c.fala(), /Comando desconhecido/); }
});

testar('depois de começar a encerrar, nenhum comando ou botão novo é aceito', async contexto => {
  const c = await ligar(contexto);
  await c.digitar('m!config');
  const p = c.painel();
  await c.bot.encerrar();
  const antes = c.falas(CHAT).length;
  await c.digitar('m!ajuda');
  verificar.equal(c.falas(CHAT).length, antes);
  verificar.match((await p.escolher('alternarLogs')).aviso, /reiniciado/);
});

testar('com IDS_DONOS, só os IDs da lista mandam no bot; o dono do servidor perde esse acesso', async contexto => {
  const c = await ligarBot(contexto, { cargosExtras, ambiente: { IDS_DONOS: `${IDS.comum}, ${MODERA}` } });
  const abrir = async usuario => { await c.digitar('m!config', { autor: usuario }); const p = c.painel(); await p.escolher('ir|acessos', { usuario }); return p; };
  c.remoto.cargosDoMembro(IDS.comum, [IDS.cargoAdmin]);
  for (const usuario of [IDS.dono, IDS.admin]) verificar.match((await abrir(usuario)).texto(), /Só os donos do bot/);
  const p = await abrir(IDS.comum);
  await p.escolher('ir|acesso|idCargoPosse', { usuario: IDS.comum });
  await p.selecionar('cargo', POSSE, 6, { usuario: IDS.comum });
  verificar.equal(c.configuracao.acessos.idCargoPosse, POSSE);
  await c.digitar(`m!bl <@${ALVO}> x`, { autor: IDS.dono });
  verificar.match(c.textos(CHAT).at(-1), /Somente os donos do bot/);
  await c.digitar(`m!bl <@${IDS.dono}> x`, { autor: IDS.comum });
  verificar.match(c.textos(CHAT).at(-1), /Não dá para usar/, 'o dono do servidor continua protegido como alvo');
  await c.digitar(`m!ban <@${IDS.comum}> x`, { autor: IDS.dono });
  verificar.match(c.textos(CHAT).at(-1), /um dono do bot/);
});
