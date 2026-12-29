import testar from 'node:test';
import verificar from 'node:assert/strict';
import { IDS } from './apoio/discord-falso.js';
import { ABERTO, CHAT, ENTRADA, PRIVADO, TXT, esperar, ligarBot } from './apoio/bot-falso.js';

const NOVO = '100000000000000050';
const extras = { saida: '110000000000000081', call: '110000000000000082', saiuCall: '110000000000000083', voz: '110000000000000084', convite: '110000000000000085', bans: '110000000000000086' };
const comLogs = { canais: Object.entries(extras).map(([name, id]) => ({ id, name, permission_overwrites: PRIVADO })),
  ambiente: { ID_CANAL_SAIDA: extras.saida, ID_CANAL_ENTRADA_CALL: extras.call, ID_CANAL_SAIDA_CALL: extras.saiuCall, ID_CANAL_VOZ: extras.voz, ID_CANAL_CONVITE: extras.convite, ID_CANAL_MODERACAO: extras.bans } };
const cargosDados = c => c.requisicoes.filter(({ method, rota }) => method === 'PUT' && rota.includes('/roles/'));

testar('cargo automático: dá na entrada ou depois das regras, e não depende do log', async contexto => {
  const c = await ligarBot(contexto, { ambiente: { ID_CARGO_MEMBRO: IDS.cargoComum, ID_CANAL_ENTRADA: ABERTO } });
  c.eventos.entrar(NOVO, { pending: true });
  await esperar();
  verificar.equal(cargosDados(c).length, 0);
  c.remoto.membro(NOVO).pending = false;
  c.eventos.membro(NOVO);
  await esperar();
  verificar.equal(cargosDados(c).length, 1);
  c.eventos.entrar('100000000000000051');
  await esperar();
  verificar.equal(cargosDados(c).length, 2);
  verificar.equal(c.falas(ABERTO).length, 0, 'log em canal aberto é descartado');
});

testar('cargo que o bot não alcança não derruba nada e aparece no log de entrada', async contexto => {
  const c = await ligarBot(contexto, { ambiente: { ID_CARGO_MEMBRO: IDS.cargoBot } });
  verificar.match(c.erros.join(), /ID_CARGO_MEMBRO/);
  c.eventos.entrar(NOVO);
  await esperar();
  verificar.equal(cargosDados(c).length, 0);
  verificar.match(c.textos(ENTRADA).at(-1), /Membro entrou.*Não atribuído|Não atribuído/);
});

testar('entrada, saída, call, mute, convite e castigo vão cada um para o próprio canal', async contexto => {
  const c = await ligarBot(contexto, comLogs);
  const voz = extra => c.eventos.receber('VOICE_STATE_UPDATE', { guild_id: IDS.servidor, user_id: IDS.comum, session_id: 's', channel_id: CHAT, self_mute: false, self_deaf: false, mute: false, deaf: false, suppress: false, ...extra });
  c.eventos.entrar(NOVO);
  c.eventos.receber('GUILD_MEMBER_REMOVE', { guild_id: IDS.servidor, user: c.remoto.membro(NOVO).user });
  voz({}); await esperar(20);
  voz({ self_mute: true }); await esperar(20);
  voz({ channel_id: null });
  c.eventos.receber('INVITE_CREATE', { guild_id: IDS.servidor, channel_id: CHAT, code: 'abc', inviter: c.remoto.membro(IDS.admin).user, max_age: 3600, max_uses: 0, temporary: false, uses: 0, created_at: new Date().toISOString() });
  c.eventos.receber('GUILD_AUDIT_LOG_ENTRY_CREATE', { id: '500000000000000009', guild_id: IDS.servidor, user_id: IDS.admin, target_id: IDS.comum, action_type: 24,
    changes: [{ key: 'communication_disabled_until', new_value: new Date(Date.now() + 60_000).toISOString() }] });
  await esperar(80);
  for (const [canal, texto] of [[ENTRADA, 'Membro entrou'], [extras.saida, 'Membro saiu'], [extras.call, 'Entrou na call'], [extras.saiuCall, 'Saiu da call'],
    [extras.voz, 'Desativou o próprio microfone'], [extras.convite, 'Convite criado'], [extras.bans, 'Castigo aplicado']]) {
    verificar.equal(c.falas(canal).length, 1, texto);
    verificar.match(c.textos(canal)[0], new RegExp(texto));
  }
});

testar('banimento sem canal próprio é descartado, sem cair em outro destino', async contexto => {
  const c = await ligarBot(contexto);
  const antes = c.requisicoes.filter(({ method }) => method === 'POST').length;
  c.eventos.receber('GUILD_AUDIT_LOG_ENTRY_CREATE', { id: '500000000000000010', guild_id: IDS.servidor, user_id: IDS.admin, target_id: IDS.comum, action_type: 22 });
  await esperar();
  verificar.equal(c.requisicoes.filter(({ method }) => method === 'POST').length, antes);
});

testar('mensagem apagada com cache traz o conteúdo; sem cache, admite que não o conhece', async contexto => {
  const c = await ligarBot(contexto);
  const bruta = await c.digitar('texto que some', { autor: IDS.comum });
  c.eventos.mensagemApagada(CHAT, bruta.id);
  await esperar(80);
  verificar.match(c.textos(TXT).at(-1), /texto que some/);
  c.eventos.mensagemApagada(CHAT, '1300000000000000000');
  await esperar(80);
  verificar.doesNotMatch(c.textos(TXT).at(-1), /texto que some/);
  verificar.equal(c.textos(TXT).length, 2);
});

testar('a falha de um módulo não impede os outros no mesmo evento', async contexto => {
  const c = await ligarBot(contexto, { ambiente: { ID_CARGO_MEMBRO: IDS.cargoComum } });
  c.remoto.aoReceber(({ method, rota }) => { if (method === 'POST' && rota.includes(ENTRADA)) throw Object.assign(new Error('x'), { status: 500 }); });
  c.eventos.entrar(NOVO);
  await esperar();
  verificar.equal(cargosDados(c).length, 1);
  await c.digitar('m!ajuda');
  verificar.equal(c.falas(CHAT).length, 1);
});

testar('ban nativo contra quem tem Antiban é apontado no log, sem desfazer nem punir', async contexto => {
  const ANTIBAN = '500000000000000071';
  const c = await ligarBot(contexto, { ...comLogs, cargosExtras: [{ id: ANTIBAN, position: 1 }], opcoes: { 'acessos.idCargoAntiban': ANTIBAN } });
  const banir = async (id, saiuAntes) => {
    c.eventos.entrar(id);
    c.remoto.cargosDoMembro(id, id === NOVO ? [ANTIBAN] : []);
    c.eventos.membro(id);
    await esperar(20);
    if (saiuAntes) c.eventos.sair(id);
    c.eventos.receber('GUILD_AUDIT_LOG_ENTRY_CREATE', { id: String(500000000000000900n + BigInt(c.requisicoes.length)), guild_id: IDS.servidor, user_id: IDS.admin, target_id: id, action_type: 22, reason: 'x' });
    await esperar(60);
    return c.textos(extras.bans).at(-1);
  };
  for (const saiuAntes of [true, false]) verificar.match(await banir(NOVO, saiuAntes), /tinha Antiban/);
  const comum = await banir('100000000000000052', true);
  verificar.match(comum, /Membro banido/);
  verificar.doesNotMatch(comum, /Antiban/);
  verificar.ok(!c.requisicoes.some(({ rota }) => rota.includes('/bans/')));
  verificar.deepEqual(c.bot.blacklist.listarAtivas(), []);
});
