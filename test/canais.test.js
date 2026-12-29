import testar from 'node:test';
import verificar from 'node:assert/strict';
import { PermissionsBitField } from 'discord.js';
import { NOMES_CATEGORIAS } from '../src/configuracao.js';
import { IDS } from './apoio/discord-falso.js';
import { CHAT, ENTRADA, ate, ligarBot } from './apoio/bot-falso.js';

const pronto = (c, vezes = 1) => ate(() => c.falas(CHAT).filter(({ content }) => content && content !== 'Processando…').length >= vezes);

testar('m!canais cria só o que falta, privado, e repetir não duplica nem mexe no que existe', async contexto => {
  const c = await ligarBot(contexto);
  await c.digitar('m!canais');
  await pronto(c);
  const criados = c.canaisCriados();
  verificar.equal(criados.length, Object.keys(NOMES_CATEGORIAS).length - 5, 'cinco categorias já tinham canal');
  for (const { body } of criados) {
    const [todos, bot] = body.permission_overwrites;
    verificar.equal(todos.id, IDS.servidor);
    verificar.ok(new PermissionsBitField(BigInt(todos.deny)).has('ViewChannel'));
    verificar.equal(bot.id, IDS.bot);
  }
  verificar.equal(c.configuracao.canais.entrada, ENTRADA);
  verificar.ok(Object.values(c.configuracao.canais).every(id => c.bot.estadoLogs.situacao(id).estado === 'seguro'));
  await c.digitar('m!canais');
  await pronto(c, 2);
  verificar.match(c.falas(CHAT).at(-1).content, /Nenhum canal faltando/);
  verificar.equal(c.canaisCriados().length, criados.length);
  verificar.ok(c.requisicoes.every(({ method, rota }) => !['PATCH', 'PUT', 'DELETE'].includes(method) || rota.includes('/messages/')));
});

testar('canal criado é reconhecido pela marca mesmo renomeado e sem o ID salvo; nome igual não basta', async contexto => {
  const c = await ligarBot(contexto, { canais: [{ id: '110000000000000070', name: 'renomeado', topic: 'Canal do mwac [status]. x' }, { id: '110000000000000071', name: 'convites' }] });
  await c.digitar('m!canais');
  await pronto(c);
  verificar.equal(c.configuracao.canais.status, '110000000000000070');
  verificar.notEqual(c.configuracao.canais.convite, '110000000000000071');
  verificar.match(c.falas(CHAT).at(-1).content, /<#110000000000000070>: visível para/, 'aberto: avisa e não muda permissões');
  verificar.equal(c.bot.enviarLog.motivoBloqueio('status') === null, false);
});

testar('sem Gerenciar Canais, diz o que não conseguiu preparar', async contexto => {
  const c = await ligarBot(contexto, { permissoesBot: ['ViewChannel', 'SendMessages', 'ReadMessageHistory'] });
  await c.digitar('m!canais');
  await pronto(c);
  verificar.equal(c.canaisCriados().length, 0);
  verificar.match(c.falas(CHAT).at(-1).content, /Não consegui preparar: /);
});
