import testar from 'node:test';
import verificar from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerAmbiente } from '../src/ambiente.js';
import { criarBlacklist } from '../src/blacklist.js';
import { criarConfiguracao } from '../src/configuracao.js';
import { IDS, criarServidorFalso } from './apoio/discord-falso.js';
import { CHAT, PERMISSOES, ate, esperar, ligarBot } from './apoio/bot-falso.js';

const A = '500000000000000031', B = '500000000000000032', ALTO = '500000000000000033', INTEGRACAO = '500000000000000034', AUTO = '500000000000000035';
const PESSOA = '100000000000000031';
const cargosExtras = [{ id: A, position: 1 }, { id: B, position: 1 }, { id: ALTO, position: 6 }, { id: INTEGRACAO, position: 1, managed: true }, { id: AUTO, position: 1 }];
const MINUTO = 60_000;

function preparar(contexto, opcoes = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'mwac-bl-'));
  contexto.after(() => rmSync(pasta, { recursive: true, force: true }));
  const falso = criarServidorFalso({ permissoesBot: PERMISSOES, cargosExtras });
  const configuracao = criarConfiguracao({ ambiente: lerAmbiente({ TOKEN_DISCORD: 'x', ID_SERVIDOR: IDS.servidor }) });
  configuracao.alterar({ 'blacklist.minutos': [15, 30, 60, 720, 1440], ...opcoes });
  const c = { ...falso, configuracao, logs: [], erros: [], liberados: [], agora: Date.now() };
  c.ligar = () => { c.bl = criarBlacklist({ configuracao, pasta, agora: () => c.agora, registrarErro: (texto, erro) => c.erros.push(`${texto}: ${erro.message}`),
    enviarLog: async dados => { c.logs.push(dados); return { ok: true }; }, aoLiberar: async (membro, dados) => { c.liberados.push({ id: membro.id, ...dados }); } }); };
  c.ligar();
  c.entrar = (roles, joined_at = '2026-01-01T00:00:00Z') => { c.eventos.entrar(PESSOA, { joined_at }); c.remoto.cargosDoMembro(PESSOA, [...roles]); c.eventos.membro(PESSOA); };
  c.cargos = () => [...c.remoto.membro(PESSOA).roles].sort();
  c.passar = async minutos => { c.agora += minutos * MINUTO; await c.bl.conferirVencidas(c.servidor); };
  let numero = 0;
  c.aplicar = (motivo = 'teste') => c.bl.aplicar(c.servidor, PESSOA, { motivo, idResponsavel: IDS.dono, incidente: `i${++numero}` });
  c.estados = () => c.bl.historico(PESSOA).at(-1).cargos;
  return c;
}

testar('duração cresce a cada ocorrência e, depois da última, nada é inventado', async contexto => {
  const c = preparar(contexto);
  c.entrar([A]);
  for (const minutos of [15, 30, 60, 720, 1440]) {
    verificar.ok((await c.aplicar()).aplicada);
    verificar.equal(c.bl.historico(PESSOA).at(-1).ate - c.agora, minutos * MINUTO);
    await c.passar(minutos - 0.1);
    verificar.deepEqual([c.bl.ativa(PESSOA), c.cargos()], [true, []]);
    await c.passar(0.1);
    verificar.deepEqual([c.bl.ativa(PESSOA), c.cargos()], [false, [A]]);
  }
  const sexta = await c.aplicar();
  verificar.equal(sexta.aplicada, false);
  verificar.match(sexta.texto, /6ª ocorrência.*nada foi aplicado/);
  verificar.deepEqual(c.cargos(), [A]);
  c.configuracao.alterar({ 'blacklist.depois': 'repetir' });
  verificar.ok((await c.aplicar()).aplicada);
  verificar.equal(c.bl.historico(PESSOA).at(-1).ate - c.agora, 1440 * MINUTO);
});

testar('o mesmo incidente conta uma vez, mesmo com pedidos simultâneos', async contexto => {
  const c = preparar(contexto);
  c.entrar([A]);
  const pedido = () => c.bl.aplicar(c.servidor, PESSOA, { motivo: 'x', incidente: 'mesmo' });
  const respostas = await Promise.all([pedido(), pedido()]);
  verificar.deepEqual(respostas.map(({ aplicada }) => aplicada), [true, false]);
  verificar.equal(c.bl.historico(PESSOA).length, 1);
});

testar('só conta como removido o que saiu; @everyone, integração e cargo alto não', async contexto => {
  const c = preparar(contexto);
  c.entrar([A, B, ALTO, INTEGRACAO]);
  c.remoto.aoReceber(({ method, rota }) => { if (method === 'DELETE' && rota.endsWith(B)) throw Object.assign(new Error('sem acesso'), { code: 50013, status: 403 }); });
  const { texto } = await c.aplicar();
  verificar.match(texto, /Cargos removidos: 1\. 3 fora do alcance/);
  verificar.deepEqual(c.estados(), { [A]: 'removido', [B]: 'falhou', [ALTO]: 'falhou', [INTEGRACAO]: 'falhou' });
  verificar.match(JSON.stringify(c.logs[0]), /Não removidos/);
});

testar('nova ocorrência durante outra guarda os cargos já retirados', async contexto => {
  const c = preparar(contexto);
  c.entrar([A, B]);
  await c.aplicar();
  await c.aplicar();
  verificar.deepEqual(c.bl.historico(PESSOA).map(({ situacao }) => situacao), ['substituida', 'ativa']);
  await c.passar(30);
  verificar.deepEqual(c.cargos(), [A, B]);
});

testar('reinício: blacklist continua valendo, e a que venceu desligada é encerrada ao ligar', async contexto => {
  const c = preparar(contexto);
  c.entrar([A]);
  await c.aplicar();
  c.ligar();
  verificar.ok(c.bl.ativa(PESSOA));
  c.agora += 20 * MINUTO;
  await c.bl.iniciar(c.servidor);
  c.bl.encerrar();
  verificar.deepEqual([c.bl.ativa(PESSOA), c.cargos()], [false, [A]]);
});

testar('queda no meio da retirada: termina ao ligar e devolve tudo no fim', async contexto => {
  const c = preparar(contexto);
  c.entrar([A, B]);
  // B não responde antes da "queda".
  let soltar;
  c.remoto.aoReceber(({ method, rota }) => method === 'DELETE' && rota.endsWith(B) ? new Promise((_, recusar) => { soltar = recusar; }) : undefined);
  const interrompida = c.aplicar();
  while (!soltar) await esperar(5);
  c.remoto.aoReceber(null);
  c.ligar();
  await c.bl.iniciar(c.servidor);
  c.bl.encerrar();
  verificar.deepEqual([c.cargos(), c.estados()], [[], { [A]: 'removido', [B]: 'removido' }]);
  await c.passar(15);
  verificar.deepEqual(c.cargos(), [A, B]);
  soltar(new Error('fim do teste'));
  await interrompida;
});

testar('sair e voltar não limpa a blacklist, e os cargos antigos ficam para revisão', async contexto => {
  const c = preparar(contexto);
  c.entrar([A]);
  await c.aplicar();
  c.eventos.sair(PESSOA);
  c.entrar([], new Date(c.agora + MINUTO).toISOString());
  verificar.ok(c.bl.ativa(PESSOA));
  await c.passar(15);
  verificar.deepEqual([c.cargos(), c.estados(), c.bl.listarRevisar()], [[], { [A]: 'revisar' }, [PESSOA]]);
  verificar.deepEqual(c.liberados, [{ id: PESSOA, cargoAutomatico: true }]);
  await c.bl.liberar(c.servidor, PESSOA, { idResponsavel: IDS.dono });
  verificar.deepEqual([c.cargos(), c.bl.listarRevisar()], [[A], []], 'só volta quando alguém decide');
});

testar('na devolução, cargo excluído não volta e cargo fora do alcance fica para revisão', async contexto => {
  const c = preparar(contexto);
  c.entrar([A, B]);
  await c.aplicar();
  c.remoto.excluirCargo(A);
  c.eventos.cargoExcluido(A);
  c.remoto.cargo(IDS.cargoBot, ['ViewChannel']);
  await c.passar(15);
  verificar.deepEqual([c.cargos(), c.estados()], [[], { [A]: 'excluido', [B]: 'revisar' }]);
});

testar('falha passageira ao devolver é tentada de novo, com limite', async contexto => {
  const c = preparar(contexto);
  c.entrar([A]);
  await c.aplicar();
  c.remoto.aoReceber(({ method }) => { if (method === 'PUT') throw new Error('fora do ar'); });
  await c.passar(15);
  verificar.deepEqual(c.estados(), { [A]: 'removido' });
  for (let i = 0; i < 10; i++) await c.passar(0);
  verificar.deepEqual(c.estados(), { [A]: 'revisar' });
  verificar.equal(c.erros.length, 5, 'sem repetir para sempre');
});

testar('cargo dado por fora: só avisa no padrão; no modo remover, tira uma vez e não entra em disputa', async contexto => {
  for (const externos of ['avisar', 'remover']) {
    const c = preparar(contexto, { 'blacklist.externos': externos });
    c.entrar([]);
    c.cliente.on('guildMemberUpdate', (antes, depois) => c.bl.aoAtualizarMembro(antes, depois));
    await c.aplicar();
    const dar = async () => { c.remoto.cargosDoMembro(PESSOA, [A]); c.eventos.membro(PESSOA); await esperar(); };
    await dar();
    verificar.deepEqual(c.cargos(), externos === 'remover' ? [] : [A]);
    await dar();
    verificar.deepEqual(c.cargos(), [A], 'na segunda vez só avisa');
    verificar.equal(c.requisicoes.filter(({ method }) => method === 'DELETE').length, externos === 'remover' ? 1 : 0);
  }
});

testar('anular desconta a ocorrência; liberar não', async contexto => {
  const c = preparar(contexto);
  c.entrar([A]);
  await c.aplicar();
  await c.bl.liberar(c.servidor, PESSOA, { idResponsavel: IDS.dono });
  verificar.deepEqual([c.bl.ativa(PESSOA), c.cargos()], [false, [A]]);
  await c.aplicar();
  verificar.equal(c.bl.historico(PESSOA).at(-1).numero, 2);
  await c.bl.liberar(c.servidor, PESSOA, { idResponsavel: IDS.dono, anular: true });
  await c.aplicar();
  verificar.equal(c.bl.historico(PESSOA).at(-1).numero, 2);
});

testar('m!bl: só dono e Posse, com motivo, sem alcançar dono, bot ou outro Posse', async contexto => {
  const c = await ligarBot(contexto, { cargosExtras, opcoes: { 'acessos.idCargoPosse': A } });
  const posse = '100000000000000041', outro = '100000000000000042';
  for (const id of [posse, outro]) { c.eventos.entrar(id); c.remoto.cargosDoMembro(id, [A]); }
  const pedir = async (texto, autor) => { await c.digitar(`m!bl ${texto}`, { autor }); return c.textos(CHAT).at(-1); };
  verificar.match(await pedir(`<@${IDS.comum}> x`, IDS.admin), /Somente os donos/);
  verificar.match(await pedir(`<@${IDS.comum}>`, posse), /Falta o motivo/);
  verificar.match(await pedir(`<@${IDS.dono}> x`, posse), /Não dá para usar/);
  verificar.match(await pedir(`<@${IDS.bot}> x`, posse), /Não dá para usar/);
  verificar.match(await pedir(`<@${outro}> x`, posse), /Só um dono/);
  verificar.match(await pedir(`<@${IDS.comum}> abuso`, posse), /15 min \(1ª ocorrência\)/);
  verificar.match(await pedir(`ver <@${IDS.comum}>`, posse), /abuso/);
  verificar.match(await pedir('', posse), new RegExp(IDS.comum));
  verificar.match(await pedir(`liberar <@${IDS.comum}>`, posse), /saiu da blacklist/);
  verificar.deepEqual(c.remoto.membro(IDS.comum).roles, [IDS.cargoComum]);
  verificar.match(await pedir(`<@${posse}> abuso`, IDS.dono), /está na blacklist/);
  verificar.match(await pedir(`<@${IDS.comum}> x`, posse), /Somente os donos/, 'Posse na blacklist perde o comando');
});

testar('blacklist segura cargo automático e de call', async contexto => {
  const c = await ligarBot(contexto, { cargosExtras, canais: [{ id: '110000000000000050', name: 'call', type: 2 }], ambiente: { ID_CARGO_MEMBRO: AUTO, ATIVAR_CARGO_AUTOMATICO: 'true' },
    opcoes: { 'call.ativo': true, 'call.cargos': [B] } });
  const aplicar = incidente => c.bot.blacklist.aplicar(c.servidor, PESSOA, { motivo: 'x', incidente });
  await aplicar('antes de entrar');
  c.eventos.entrar(PESSOA, { joined_at: new Date().toISOString() });
  c.eventos.voz(PESSOA, '110000000000000050');
  await esperar(120);
  verificar.deepEqual(c.remoto.membro(PESSOA).roles, []);
  await c.bot.blacklist.liberar(c.servidor, PESSOA, { idResponsavel: IDS.dono });
  await esperar(80);
  verificar.deepEqual([...c.remoto.membro(PESSOA).roles].sort(), [B, AUTO]);

  await aplicar('em call');
  verificar.deepEqual(c.remoto.membro(PESSOA).roles, []);
  c.eventos.voz(PESSOA, null);
  await esperar(80);
  await c.bot.blacklist.liberar(c.servidor, PESSOA, { idResponsavel: IDS.dono });
  await esperar(80);
  verificar.deepEqual(c.remoto.membro(PESSOA).roles, [AUTO], 'cargo de call não volta para quem saiu da call');
  verificar.deepEqual(c.erros, []);
});

testar('quarentena e blacklist juntas: o cargo automático só sai quando as duas acabam, em qualquer ordem', async contexto => {
  for (const ordem of ['blacklist', 'quarentena']) {
    const c = await ligarBot(contexto, { cargosExtras, ambiente: { ID_CARGO_MEMBRO: AUTO }, opcoes: { 'antirraid.modulos.entradas.acao': 'quarentena' } });
    await c.digitar('m!raid ativar');
    c.eventos.entrar(PESSOA, { joined_at: '2026-01-01T00:00:00Z' });
    await ate(() => c.bot.antirraid.emQuarentena(PESSOA));
    await c.bot.blacklist.aplicar(c.servidor, PESSOA, { motivo: 'x', incidente: 'a' });
    const acabar = { blacklist: () => c.bot.blacklist.liberar(c.servidor, PESSOA, { idResponsavel: IDS.dono }), quarentena: () => c.digitar('m!raid desativar', { pausa: 150 }) };
    await acabar[ordem]();
    await esperar();
    verificar.deepEqual(c.remoto.membro(PESSOA).roles, [], `${ordem} acabou primeiro`);
    await acabar[ordem === 'blacklist' ? 'quarentena' : 'blacklist']();
    await esperar();
    verificar.deepEqual(c.remoto.membro(PESSOA).roles, [AUTO], `${ordem} acabou primeiro`);
  }
});
