import testar from 'node:test';
import verificar from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ErroUso, lerQuantidade, montarAjuda, separarComando, separarLimpeza } from '../src/comandos.js';
import { lerPedidoBackup } from '../src/backup.js';
import { IDS } from './apoio/discord-falso.js';
import { CHAT, ligarBot } from './apoio/bot-falso.js';

testar('parser usa o prefixo configurado e preserva o texto', () => {
  verificar.deepEqual(separarComando('m!', 'M!Falar <#1> a  b\n c'), { nome: 'falar', texto: '<#1> a  b\n c' });
  verificar.equal(separarComando('m!', 'r!ban'), null);
  verificar.equal(separarComando('m!', 'oi m!ban'), null);
  verificar.deepEqual(separarComando('?.', '?.ig'), { nome: 'ig', texto: '' });
});

testar('cl e tomalerda valem com e sem prefixo, mas frases comuns não são comandos', () => {
  for (const [texto, esperado] of [['cl', ['cl', '']], ['  CL  ', ['cl', '']], ['tomalerda 20', ['tomalerda', '20']], ['m!cl 20', ['cl', '20']], ['M!TOMALERDA', ['tomalerda', '']], ['cl -1', ['cl', '-1']], ['m!cl abc', ['cl', 'abc']]]) {
    verificar.deepEqual(Object.values(separarLimpeza('m!', texto)), esperado, texto);
  }
  for (const texto of ['cl abc', 'cl 20 mensagens', 'o cl', 'clube', 'tomalerda você', 'm!clear', 'eliefi', 'm!eliefi']) verificar.equal(separarLimpeza('m!', texto), null, texto);
  verificar.equal(lerQuantidade(' 20 '), 20);
  verificar.equal(lerQuantidade(''), null);
  for (const texto of ['0', '-1', '2.5', '2,5', 'abc', '1 2', '99999999999999999999']) verificar.throws(() => lerQuantidade(texto), ErroUso, texto);
});

testar('formas de texto do backup', () => {
  verificar.equal(lerPedidoBackup('  '), null);
  verificar.deepEqual(lerPedidoBackup(`<#${CHAT}> true`), { id: CHAT, guardar: true });
  verificar.deepEqual(lerPedidoBackup(`<#${CHAT}> false`), { id: CHAT, guardar: false });
  verificar.deepEqual(lerPedidoBackup(`id:${CHAT} guardar:false`), { id: CHAT, guardar: false });
  for (const texto of ['true', 'xyz', `<#${CHAT}> talvez`]) verificar.throws(() => lerPedidoBackup(texto), ErroUso);
});

testar('mudar o prefixo muda comandos, ajuda e exemplos; o antigo deixa de valer', async contexto => {
  const c = await ligarBot(contexto);
  c.configuracao.alterar({ prefixo: '$' });
  await c.digitar('$ajuda');
  verificar.equal(c.falas(CHAT).at(-1).content, montarAjuda('$'));
  verificar.doesNotMatch(montarAjuda('$'), /[mr]!/);
  await c.digitar('$ban');
  verificar.match(c.falas(CHAT).at(-1).content, /`\$ban @pessoa motivo`/);
  const antes = c.falas(CHAT).length;
  await c.digitar('m!ajuda');
  verificar.equal(c.falas(CHAT).length, antes);
});

testar('respostas são replies sem menções; evento repetido, bots e outro servidor não executam', async contexto => {
  const c = await ligarBot(contexto);
  const bruta = await c.digitar('m!ajuda');
  const [resposta] = c.falas(CHAT);
  verificar.equal(resposta.message_reference.message_id, bruta.id);
  verificar.deepEqual(resposta.allowed_mentions, { parse: [], replied_user: false });
  c.eventos.mensagemCriada(bruta);
  await c.digitar('m!ajuda', { autor: IDS.bot });
  verificar.equal(c.falas(CHAT).length, 1);
  await c.digitar('m!constructor');
  verificar.match(c.falas(CHAT).at(-1).content, /desconhecido/);
  verificar.ok(c.requisicoes.every(({ method }) => method !== 'DELETE'), 'o comando não é apagado');
});

testar('o código não traz economia, eliefi, prefixo antigo nem IDs fixos', () => {
  const pasta = new URL('../src/', import.meta.url);
  for (const nome of readdirSync(pasta)) {
    const codigo = readFileSync(new URL(nome, pasta), 'utf8');
    verificar.doesNotMatch(codigo, /eliefi|ovocoin|saldo|\bba[úu]s?\b|reffgirls|\br!|['"`]\d{17,20}['"`]/i, nome);
    if (nome !== 'ambiente.js') verificar.doesNotMatch(codigo, /m!(?!\w*\s*(#|id:|\w+:|;|,|\.|$))[a-z]+['`]/, nome);
  }
});
