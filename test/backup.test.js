import testar from 'node:test';
import verificar from 'node:assert/strict';
import { IDS, anexoBruto, idEm, mensagemBruta } from './apoio/discord-falso.js';
import { ABERTO, CHAT, CONFIG, ate, esperar, ligarBot } from './apoio/bot-falso.js';

const CATEGORIA = '110000000000000090', FILHO = '110000000000000091', FORUM = '110000000000000092';
async function cenario(contexto, { mensagens = 3, anexo = false, opcoes = {} } = {}) {
  let rede = true;
  contexto.mock.method(globalThis, 'fetch', async () => { if (!rede) throw new Error('rede'); return new Response('0123456789'); });
  const c = await ligarBot(contexto, { canais: [{ id: CATEGORIA, name: 'cat', type: 4 }, { id: FILHO, name: 'filho', parent_id: CATEGORIA }, { id: FORUM, name: 'forum', type: 15, parent_id: CATEGORIA }], ...opcoes });
  for (let i = 0; i < mensagens; i++) {
    const m = mensagemBruta({ id: idEm(Date.now() - 60_000 + i * 1000), canal: ABERTO, content: `mensagem ${i}`, ...(anexo && i === 0 ? { attachments: [anexoBruto('600000000000000001', 'foto.png')] } : {}) });
    c.remoto.mensagens(ABERTO).set(m.id, m);
  }
  return { ...c, rede: valor => { rede = valor; },
    async situacao(id) { const registro = c.bot.backup.dados.obter(id); return c.bot.backup.situacao(registro, Boolean(c.remoto.canal(id))); },
    async concluir(id) { await ate(() => c.bot.backup.dados.obter(id)?.captura?.estado === 'concluida'); } };
}

testar('m!backup guarda histórico e anexos, e o painel mostra números, tamanho e última captura', async contexto => {
  const c = await cenario(contexto, { anexo: true });
  await c.digitar(`m!backup <#${ABERTO}> true`);
  await c.concluir(ABERTO);
  const { resumo, estado } = await c.situacao(ABERTO);
  verificar.deepEqual([estado, resumo.mensagens, resumo.arquivos, resumo.falhas], ['concluido', 3, 1, 0]);
  verificar.ok(resumo.bytes > 10);
  await c.digitar('m!backup');
  const p = c.painel();
  await p.escolher('ir|ativos');
  await p.escolher(`ir|detalhe|${ABERTO}`);
  verificar.match(p.texto(), /3 mensagens · 1 anexos salvos · 0 faltando · [\d,]+ KiB/);
  verificar.match(p.texto(), /Última captura concluída/);
  verificar.deepEqual(c.erros, []);
});

testar('anexo que falhou aparece em falhas e a nova tentativa baixa só o que falta', async contexto => {
  const c = await cenario(contexto, { anexo: true });
  c.rede(false);
  await c.digitar(`m!backup <#${ABERTO}> true`);
  await c.concluir(ABERTO);
  verificar.equal((await c.situacao(ABERTO)).estado, 'falhas');
  await c.digitar('m!backup');
  const p = c.painel();
  await p.escolher('ir|falhas');
  await p.escolher(`ir|detalhe|${ABERTO}`);
  c.rede(true);
  const antes = globalThis.fetch.mock.callCount();
  await p.escolher('repetir');
  await esperar(100);
  verificar.equal((await c.situacao(ABERTO)).resumo.falhas, 0);
  verificar.equal(globalThis.fetch.mock.callCount() - antes, 1);
  await p.clicar('atualizar');
  verificar.match(p.texto(), /0 faltando/);
});

testar('m!backupgeral guarda os canais da categoria e explica o que ficou de fora', async contexto => {
  const c = await cenario(contexto);
  await c.digitar(`m!backupgeral ${CATEGORIA}`, { pausa: 200 });
  const { content } = c.falas(CHAT).at(-1);
  verificar.match(content, /com 1 canal/);
  verificar.match(content, new RegExp(`<#${FORUM}>: tipo não suportado`));
  verificar.ok(c.bot.backup.dados.obter(CATEGORIA) && c.bot.backup.dados.obter(FILHO));
  await c.digitar(`m!backupgeral ${ABERTO}`);
  verificar.match(c.falas(CHAT).at(-1).content, /ID de uma categoria/);
});

async function apagado(contexto, opcoes) {
  const c = await cenario(contexto, opcoes);
  await c.digitar(`m!backup <#${ABERTO}> true`);
  await c.concluir(ABERTO);
  c.remoto.excluir(ABERTO);
  c.eventos.canalExcluido(ABERTO);
  await esperar();
  return c;
}
const recriado = c => c.bot.backup.dados.obter(ABERTO).restauradoId;

testar('recuperar recria o canal e reenvia em ordem, com autoria e sem menções', async contexto => {
  const c = await apagado(contexto);
  await c.digitar(`m!recuperar ${ABERTO}`, { pausa: 200 });
  const enviadas = c.falas(recriado(c));
  verificar.equal(enviadas.length, 3);
  verificar.ok(enviadas.every(({ content }, i) => content.includes(`mensagem ${i}`) && content.includes('u4')));
  verificar.ok(enviadas.every(({ allowed_mentions }) => allowed_mentions.parse.length === 0));
  verificar.match(c.falas(CHAT).at(-1).content, /recuperado, com 3 mensagens/);
  await c.digitar(`m!recuperar ${ABERTO}`);
  verificar.match(c.falas(CHAT).at(-1).content, /já foi recuperado/);
  verificar.equal(c.canaisCriados().length, 1);
});

testar('reenvio com resposta perdida para, não duplica e só continua depois de alguém conferir', async contexto => {
  const c = await apagado(contexto);
  let envios = 0;
  c.remoto.aoReceber(({ method, rota }) => {
    if (method === 'POST' && /^\/channels\/2\d+\/messages$/.test(rota) && ++envios === 2) throw new Error('timeout');
  });
  await c.digitar(`m!recuperar ${ABERTO}`, { pausa: 200 });
  verificar.match(c.falas(CHAT).at(-1).content, /Não sei se a última mensagem chegou/);
  await c.digitar(`m!recuperar ${ABERTO}`, { pausa: 150 });
  verificar.equal(envios, 2, 'não reenvia no escuro');
  await c.digitar('m!backup');
  const p = c.painel();
  await p.escolher('ir|falhas');
  await p.escolher(`ir|detalhe|${ABERTO}`);
  verificar.match(p.texto(), /Confira se a última mensagem republicada chegou/);
  await p.escolher('resolver|sim');
  await c.digitar(`m!recuperar ${ABERTO}`, { pausa: 200 });
  verificar.equal(envios, 3, 'segue da próxima');
  verificar.match(c.falas(CHAT).at(-1).content, /recuperado, com/);
});

testar('criação do canal com resultado incerto não é repetida sozinha', async contexto => {
  const c = await apagado(contexto);
  c.remoto.aoReceber(({ method, rota }) => { if (method === 'POST' && rota.endsWith(`${IDS.servidor}/channels`)) throw new Error('timeout'); });
  await c.digitar(`m!recuperar ${ABERTO}`, { pausa: 120 });
  await c.digitar(`m!recuperar ${ABERTO}`, { pausa: 120 });
  verificar.match(c.falas(CHAT).at(-1).content, /ficou incerta/);
  verificar.equal(c.canaisCriados().length, 1);
});

testar('cargo apagado nas permissões impede a recriação em vez de abrir o canal', async contexto => {
  const c = await cenario(contexto, { opcoes: { canais: [{ id: CATEGORIA, name: 'x', permission_overwrites: [{ id: IDS.cargoComum, type: 0, allow: '0', deny: '1024' }] }] } });
  await c.digitar(`m!backup <#${CATEGORIA}> true`, { pausa: 150 });
  c.remoto.excluir(CATEGORIA);
  c.eventos.canalExcluido(CATEGORIA);
  c.remoto.excluirCargo(IDS.cargoComum);
  c.eventos.cargoExcluido(IDS.cargoComum);
  await esperar();
  await c.digitar(`m!recuperar ${CATEGORIA}`, { pausa: 120 });
  verificar.match(c.falas(CHAT).at(-1).content, /cargo usado nas permissões foi apagado/);
  verificar.equal(c.canaisCriados().length, 0);
});

testar('nome de canal apagado só aparece em painel aberto onde só administradores veem', async contexto => {
  const c = await apagado(contexto);
  await c.digitar('m!recuperar');
  verificar.match(c.painel().texto(), /nome oculto neste chat/);
  verificar.doesNotMatch(c.painel().texto(), /aberto/);
  await c.digitar('m!recuperar', { canal: CONFIG });
  verificar.match(c.painel(CONFIG).texto(), /\*\*aberto\*\*/);
});

testar('remover pede confirmação e apaga do disco', async contexto => {
  const c = await cenario(contexto);
  await c.digitar(`m!backup <#${ABERTO}> true`);
  await c.concluir(ABERTO);
  await c.digitar('m!backup');
  const p = c.painel();
  await p.escolher('ir|ativos');
  await p.escolher(`ir|detalhe|${ABERTO}`);
  await p.escolher(`ir|remover|${ABERTO}`);
  verificar.ok(c.bot.backup.dados.obter(ABERTO));
  await p.clicar('confirmar');
  verificar.equal(c.bot.backup.dados.obter(ABERTO), null);
});
