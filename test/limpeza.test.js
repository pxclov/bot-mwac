import testar from 'node:test';
import verificar from 'node:assert/strict';
import { criarControleExclusoes } from '../src/controle-exclusoes.js';
import { criarComandoLimpeza } from '../src/limpeza-comando.js';
import { IDS, anexoBruto, idEm, mensagemBruta } from './apoio/discord-falso.js';
import { CHAT, PRIVADO, TXT, ate, ligarBot } from './apoio/bot-falso.js';

const LIMPEZA = '110000000000000060';
const DIA = 86_400_000;

async function cenario(contexto, { proprias = 5, alheias = 3, antigas = 0, ambiente } = {}) {
  const c = await ligarBot(contexto, { canais: [{ id: LIMPEZA, name: 'limpeza', permission_overwrites: PRIVADO }], ambiente: { ID_CANAL_LIMPEZA: LIMPEZA, ...ambiente } });
  const guardar = (autor, idade, texto, extra) => { const m = mensagemBruta({ id: idEm(Date.now() - idade), canal: CHAT, autor, content: texto, ...extra }); c.remoto.mensagens(CHAT).set(m.id, m); return m; };
  const minhas = [...Array(proprias).keys()].map(i => guardar(IDS.comum, 100_000 - i * 1000, `minha ${i}`));
  for (let i = 0; i < antigas; i++) guardar(IDS.comum, 20 * DIA - i * 1000, `antiga ${i}`);
  for (let i = 0; i < alheias; i++) guardar(IDS.admin, 99_500 - i * 1000, `de outra pessoa ${i}`);
  const resumos = () => c.textos(TXT).filter(texto => /"(?:[^"]*)Limpeza (concluída|parcial|cancelada)/.test(texto));
  return { ...c, minhas, guardar, resumos,
    restantes: autor => [...c.remoto.mensagens(CHAT).values()].filter(m => m.author.id === autor).map(m => m.content),
    arquivos: () => c.requisicoes.flatMap(({ arquivos }) => arquivos ?? []).filter(({ nome }) => nome.startsWith('limpeza-')),
    exclusoes: () => c.requisicoes.filter(({ method, rota }) => method === 'DELETE' || rota.endsWith('bulk-delete')),
    async limpar(texto, autor = IDS.comum) { const antes = resumos().length; const m = await c.digitar(texto, { autor, pausa: 0 }); await ate(() => resumos().length > antes); await new Promise(r => setTimeout(r, 50)); return m; } };
}

testar('sem quantidade apaga tudo de quem pediu, inclusive o que passou de 14 dias, e nada dos outros', async contexto => {
  const c = await cenario(contexto, { antigas: 2 });
  await c.limpar('cl');
  verificar.deepEqual(c.restantes(IDS.comum), []);
  verificar.equal(c.restantes(IDS.admin).length, 3);
  const [{ texto }] = c.arquivos();
  verificar.match(texto, /Mensagens selecionadas: 8, incluindo a do comando/);
  verificar.ok(texto.indexOf('antiga 0') < texto.indexOf('minha 0') && texto.indexOf('minha 0') < texto.indexOf('minha 4'), 'ordem cronológica');
  verificar.doesNotMatch(texto, /de outra pessoa/);
  verificar.match(c.resumos()[0], /Limpeza concluída/);
  verificar.deepEqual(c.falas(CHAT).map(({ content }) => content), [], 'nenhuma resposta quando dá certo');
  verificar.equal(c.falas(LIMPEZA).length, 1);
  verificar.equal(c.textos(TXT).length, 2, 'só o TXT e o resumo: as exclusões não viram logs repetidos');
});

testar('a quantidade vale só para as mensagens do autor e não conta o comando', async contexto => {
  for (const texto of ['cl 2', 'm!tomalerda 2']) {
    const c = await cenario(contexto);
    await c.limpar(texto);
    verificar.deepEqual(c.restantes(IDS.comum), ['minha 0', 'minha 1', 'minha 2'], texto);
    verificar.equal(c.restantes(IDS.admin).length, 3);
    verificar.match(c.arquivos()[0].texto, /Quantidade solicitada: 2.*\nMensagens selecionadas: 3,/);
  }
});

testar('quantidade acima do disponível apaga o que houver; inválida não apaga nada', async contexto => {
  const c = await cenario(contexto);
  for (const texto of ['cl 0', 'cl -3', 'm!cl 2,5', 'm!cl abc']) await c.digitar(texto, { autor: IDS.comum });
  verificar.equal(c.falas(CHAT).length, 4);
  verificar.equal(c.exclusoes().length, 0);
  await c.limpar('cl 500');
  verificar.equal(c.restantes(IDS.comum).filter(texto => texto.startsWith('minha')).length, 0);
});

testar('nada é apagado antes de o TXT estar confirmado', async contexto => {
  const c = await cenario(contexto);
  await c.limpar('cl');
  const envio = c.requisicoes.findIndex(({ arquivos }) => arquivos);
  const primeira = c.requisicoes.findIndex(({ method, rota }) => method === 'DELETE' || rota.endsWith('bulk-delete'));
  verificar.ok(envio >= 0 && envio < primeira);
});

testar('falha no TXT ou canal de mensagens indisponível cancela sem apagar', async contexto => {
  const c = await cenario(contexto);
  c.remoto.aoReceber(({ files }) => { if (files?.length) throw Object.assign(new Error('x'), { status: 500 }); });
  await c.limpar('cl');
  verificar.equal(c.exclusoes().length, 0);
  verificar.match(c.falas(CHAT).at(-1).content, /Nada foi apagado/);
  const sem = await cenario(contexto, { ambiente: { ID_CANAL_MENSAGENS: '' } });
  await sem.digitar('cl', { autor: IDS.comum });
  verificar.equal(sem.exclusoes().length, 0);
  verificar.match(sem.falas(CHAT).at(-1).content, /Nada foi apagado/);
});

// Partes pequenas para dividir o arquivo sem precisar de 4 MiB de texto.
testar('falha em qualquer parte do TXT, mesmo na última, impede toda a exclusão', async contexto => {
  const c = await cenario(contexto, { proprias: 12 });
  const canal = c.cliente.channels.cache.get(CHAT);
  const executar = async partesBoas => {
    let partes = 0;
    const logs = [];
    const limpar = criarComandoLimpeza({ registrarErro: () => {}, controle: criarControleExclusoes(), pastaTemporaria: `${c.pasta}/t`, limiteParte: 2000,
      enviarLog: Object.assign(async dados => { if (dados.arquivos) return ++partes > partesBoas ? { ok: false, motivo: 'x' } : { ok: true }; logs.push(dados.title); return { ok: true }; }, { motivoBloqueio: () => null }) });
    const bruta = mensagemBruta({ id: idEm(Date.now()), canal: CHAT, content: 'cl' });
    c.remoto.mensagens(CHAT).set(bruta.id, bruta);
    const mensagem = canal.messages._add(bruta);
    await limpar({ mensagem, guild: c.servidor, channel: canal, user: mensagem.author, responder: async () => {} }, null);
    return { partes, logs };
  };
  const completa = await executar(0);
  verificar.equal(completa.partes, 1);
  // Conta as partes sem apagar: a última falha.
  let total = 1;
  while ((await executar(total)).partes > total) { verificar.equal(c.exclusoes().length, 0); total++; if (total > 60) break; }
  verificar.ok(total > 2, 'o arquivo foi mesmo dividido');
  verificar.ok(c.exclusoes().length > 0, 'com todas as partes confirmadas, apaga');
});

testar('editadas, removidas por terceiros e mensagens posteriores ficam fora da exclusão', async contexto => {
  const c = await cenario(contexto);
  let agiu = false;
  c.remoto.aoReceber(({ files }) => {
    if (!files?.length || agiu) return;
    agiu = true;
    Object.assign(c.remoto.mensagens(CHAT).get(c.minhas[0].id), { content: 'mudei', edited_timestamp: new Date().toISOString() });
    c.remoto.mensagens(CHAT).delete(c.minhas[1].id);
    c.guardar(IDS.comum, -5000, 'depois do comando');
  });
  await c.limpar('cl');
  verificar.deepEqual(c.restantes(IDS.comum).sort(), ['depois do comando', 'mudei']);
  verificar.match(c.resumos()[0], /Limpeza parcial/);
  verificar.match(c.falas(CHAT).at(-1).content, /mantive 1 mensagem/);
});

testar('segunda limpeza da mesma pessoa espera; a de outra pessoa roda junto', async contexto => {
  const c = await cenario(contexto);
  await Promise.all([c.digitar('cl', { autor: IDS.comum, pausa: 0 }), c.digitar('cl', { autor: IDS.comum, pausa: 0 }), c.digitar('cl', { autor: IDS.admin, pausa: 0 })]);
  await ate(() => c.resumos().length === 2);
  verificar.equal(c.falas(CHAT).filter(({ content }) => /anterior ainda não terminou/.test(content)).length, 1);
  verificar.deepEqual(c.restantes(IDS.admin), []);
});

testar('anexos entram no TXT como link, com aviso de que podem expirar', async contexto => {
  const c = await cenario(contexto, { proprias: 0 });
  c.guardar(IDS.comum, 1000, '', { attachments: [anexoBruto('600000000000000001', 'foto.png')] });
  await c.limpar('cl');
  verificar.match(c.arquivos()[0].texto, /foto\.png/);
  verificar.match(c.arquivos()[0].texto, /links podem expirar/);
});
