import testar from 'node:test';
import verificar from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarAntirraid } from '../src/antirraid.js';
import { PADRAO_ANTIRRAID } from '../src/configuracao.js';
import { IDS } from './apoio/discord-falso.js';
import { CHAT, RAID, esperar, ligarBot } from './apoio/bot-falso.js';

// Relógio e servidor controlados: prazos de minutos passam sem esperar.
function cenario({ modulos = {}, minutos = 60, excecoes = {}, pasta, moderatable = true, manter } = {}) {
  let instante = 1_000_000;
  const membros = new Map(), logs = [], liberados = [], castigos = [], erros = [];
  const configuracao = { idServidor: 's', prefixo: 'm!', antirraid: { quarentenaMinutos: minutos, excecoes: { canais: [], cargos: [], usuarios: [], ...excecoes },
    modulos: Object.fromEntries(Object.entries(PADRAO_ANTIRRAID.modulos).map(([nome, padrao]) => [nome, { ...padrao, ...modulos[nome] }])) } };
  const servidor = { id: 's', members: { me: { permissions: { has: () => true } }, fetch: async pedido => membros.get(pedido.user ?? pedido) ?? Promise.reject(Object.assign(new Error('x'), { code: 10007 })) } };
  const criar = () => criarAntirraid({ configuracao, pasta, registrarErro: (...erro) => erros.push(erro), agora: () => instante,
    enviarLog: async (dados, categoria) => logs.push({ ...dados, categoria }), aoLiberar: async ({ id }) => liberados.push(id) });
  const membro = (id, extra = {}) => { const m = { id, guild: servidor, user: { id, bot: false }, roles: { cache: new Map() }, moderatable, communicationDisabledUntilTimestamp: null,
    async disableCommunicationUntil(ate) { if (manter?.erro) throw manter.erro; castigos.push([id, ate]); m.communicationDisabledUntilTimestamp = ate; }, ...extra }; membros.set(id, m); return m; };
  const antirraid = criar();
  let contador = 0;
  const falar = (m, content, extra = {}) => antirraid.aoReceberMensagem({ id: String(++contador), guildId: 's', guild: servidor, channelId: 'c', channel: {}, author: m.user, member: m, content,
    client: { user: { id: 'bot' } }, mentions: { users: new Map(), roles: new Map(), everyone: false }, ...extra });
  return { antirraid, criar, membro, membros, falar, logs, liberados, castigos, erros, servidor, configuracao, passar: ms => { instante += ms; } };
}
const quarentena = nome => ({ [nome]: { acao: 'quarentena' } });
const temQuarentena = { entradas: { limite: 3, janela: 10, acao: 'quarentena' } };

testar('padrão é só alertar: nenhuma detecção restringe, e o mesmo assunto alerta uma vez por minuto', async () => {
  const c = cenario();
  for (let i = 0; i < 12; i++) await c.antirraid.aoEntrar(c.membro(`e${i}`));
  const autor = c.membro('a');
  for (let i = 0; i < 30; i++) await c.falar(autor, 'igual');
  verificar.equal(c.castigos.length, 0);
  verificar.equal(c.logs.filter(({ title }) => /Entradas em massa/.test(title)).length, 1);
  verificar.equal(c.logs.filter(({ title }) => title === 'Flood de mensagens').length, 1);
  verificar.equal(c.logs.filter(({ title }) => title === 'Mensagens repetidas').length, 1);
  verificar.ok(c.logs.every(({ categoria }) => categoria === 'antirraid'));
});

testar('limites: abaixo não dispara, fora da janela não acumula, menções somam pessoas e cargos', async () => {
  const c = cenario({ modulos: { flood: { limite: 5, janela: 5 }, repeticao: { ativo: false }, mencoes: { limite: 4, janela: 10 } } });
  const autor = c.membro('a');
  for (let i = 0; i < 4; i++) await c.falar(autor, `t${i}`);
  c.passar(5001);
  for (let i = 0; i < 4; i++) await c.falar(autor, `u${i}`);
  verificar.equal(c.logs.length, 0);
  await c.falar(autor, 'v');
  verificar.equal(c.logs.length, 1);
  await c.falar(c.membro('b'), 'oi', { mentions: { users: new Map([['1'], ['2'], ['3']]), roles: new Map([['4']]), everyone: false } });
  verificar.equal(c.logs.at(-1).title, 'Excesso de menções');
  verificar.doesNotMatch(JSON.stringify(c.logs), /"t0"|"oi"/, 'o alerta não copia a conversa');
});

testar('exceções por canal, cargo e usuário; mensagens do próprio bot não contam', async () => {
  for (const [excecoes, extra] of [[{ canais: ['c'] }, {}], [{ cargos: ['r'] }, { roles: { cache: new Map([['r', {}]]) } }], [{ usuarios: ['a'] }, {}]]) {
    const c = cenario({ excecoes });
    const autor = c.membro('a', extra);
    for (let i = 0; i < 20; i++) await c.falar(autor, 'igual');
    verificar.equal(c.logs.length, 0, JSON.stringify(excecoes));
  }
  const c = cenario();
  for (let i = 0; i < 20; i++) await c.falar(c.membro('bot'), 'igual');
  verificar.equal(c.logs.length, 0);
});

testar('entradas em massa em quarentena: prende a onda, segura o cargo e libera no prazo', async () => {
  const c = cenario({ modulos: temQuarentena });
  for (const id of ['1', '2', '3', '4']) await c.antirraid.aoEntrar(c.membro(id));
  verificar.deepEqual(c.castigos.map(([id]) => id).sort(), ['1', '2', '3', '4']);
  verificar.ok(c.antirraid.emQuarentena('1'));
  verificar.ok(c.castigos.every(([, ate]) => ate === 1_000_000 + 3_600_000));
  c.passar(61_000);
  await c.antirraid.conferirVencidas(c.servidor);
  verificar.ok(c.logs.some(({ title }) => title === 'Mais quarentenas aplicadas'), 'as aplicadas em silêncio aparecem depois');
  c.passar(3_600_000);
  await c.antirraid.conferirVencidas(c.servidor);
  verificar.deepEqual(c.liberados.sort(), ['1', '2', '3', '4']);
  verificar.equal(c.antirraid.protegendo(), false);
});

testar('encerrar desfaz só o que o antirraid aplicou; castigo da moderação continua', async () => {
  const c = cenario({ modulos: temQuarentena });
  c.membro('m', { communicationDisabledUntilTimestamp: 9_000_000 });
  for (const id of ['1', '2']) await c.antirraid.aoEntrar(c.membro(id));
  await c.antirraid.aoEntrar(c.membros.get('m'));
  verificar.equal(c.antirraid.emQuarentena('m'), false, 'não troca um castigo que já existia');
  c.membros.get('2').communicationDisabledUntilTimestamp = 50_000_000; // A moderação aumentou.
  const texto = await c.antirraid.desativar(c.servidor, { id: 'adm' });
  verificar.match(texto, /1 liberados; 1 mantidos/);
  verificar.equal(c.membros.get('1').communicationDisabledUntilTimestamp, null);
  verificar.equal(c.membros.get('2').communicationDisabledUntilTimestamp, 50_000_000);
  verificar.equal(c.membros.get('m').communicationDisabledUntilTimestamp, 9_000_000);
});

testar('moderador que muda o castigo assume o caso e o cargo volta a andar', async () => {
  const c = cenario({ modulos: quarentena('flood') });
  const autor = c.membro('a');
  for (let i = 0; i < 10; i++) await c.falar(autor, `x${i}`);
  verificar.ok(c.antirraid.emQuarentena('a'));
  await c.antirraid.aoAtualizarMembro(null, autor);
  verificar.ok(c.antirraid.emQuarentena('a'), 'o próprio castigo não conta como mudança');
  autor.communicationDisabledUntilTimestamp = null;
  await c.antirraid.aoAtualizarMembro(null, autor);
  verificar.equal(c.antirraid.emQuarentena('a'), false);
  verificar.deepEqual(c.liberados, ['a']);
  verificar.match(c.logs.at(-1).title, /alterada pela moderação/);
});

testar('quarentena e proteção manual sobrevivem ao reinício', async contexto => {
  const pasta = mkdtempSync(join(tmpdir(), 'mwac-raid-'));
  contexto.after(() => rmSync(pasta, { recursive: true, force: true }));
  const c = cenario({ modulos: temQuarentena, pasta });
  await c.antirraid.ativar(c.servidor, { id: 'adm' });
  await c.antirraid.aoEntrar(c.membro('1'));
  const depois = c.criar();
  verificar.ok(depois.emQuarentena('1') && depois.protegendo());
  verificar.match(await depois.desativar(c.servidor, { id: 'adm' }), /1 liberados/);
});

testar('quem o bot não alcança e falhas do Discord aparecem no alerta, sem fingir sucesso', async () => {
  const c = cenario({ modulos: quarentena('flood'), moderatable: false });
  const autor = c.membro('a');
  for (let i = 0; i < 10; i++) await c.falar(autor, `x${i}`);
  verificar.match(JSON.stringify(c.logs.at(-1)), /quarentena não aplicada: o cargo/);
  const f = cenario({ modulos: quarentena('flood'), manter: { erro: Object.assign(new Error('x'), { status: 403 }) } });
  const outro = f.membro('b');
  for (let i = 0; i < 10; i++) await f.falar(outro, `x${i}`);
  verificar.match(JSON.stringify(f.logs.at(-1)), /quarentena não aplicada: o Discord não confirmou/);
  verificar.equal(f.antirraid.emQuarentena('b'), false);
});

testar('no bot inteiro: quem entra na proteção fica retido, sem cargo, até alguém encerrar', async contexto => {
  const c = await ligarBot(contexto, { ambiente: { ID_CARGO_MEMBRO: IDS.cargoComum } });
  await c.digitar('m!raid ativar');
  verificar.match(c.falas(CHAT).at(-1).content, /ninguém será restringido/);
  await c.digitar('m!raid');
  const p = c.painel();
  await p.escolher('ir|raidModulo|entradas');
  await p.escolher('acao|quarentena');
  await p.preencher((await p.escolher('limites')).modal, { limite: '1', janela: '10' });
  verificar.match(p.texto(), /<:mwac_aviso_v1:\d+> Use limite de 2 a 200/);
  await c.digitar('m!raid ativar');
  const novo = '100000000000000060';
  c.eventos.entrar(novo);
  await esperar(80);
  verificar.ok(Date.parse(c.remoto.membro(novo).communication_disabled_until) > Date.now());
  verificar.ok(!c.remoto.membro(novo).roles.length, 'retido não recebe o cargo automático');
  await c.digitar('m!raid status');
  verificar.match(c.falas(CHAT).at(-1).content, /Em quarentena: 1/);
  await c.digitar('m!raid desativar', { pausa: 120 });
  verificar.match(c.falas(CHAT).at(-1).content, /1 liberados/);
  verificar.equal(c.remoto.membro(novo).communication_disabled_until, null);
  verificar.deepEqual(c.remoto.membro(novo).roles, [IDS.cargoComum], 'o cargo sai quando a quarentena acaba');
  verificar.ok(c.falas(RAID).length >= 3);
  verificar.equal(c.requisicoes.filter(({ rota }) => rota.includes('/bans/')).length, 0, 'nunca bane sozinho');
  verificar.deepEqual(c.erros, []);
});
