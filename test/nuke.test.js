import testar from 'node:test';
import verificar from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { IDS } from './apoio/discord-falso.js';
import { ABERTO, CHAT, NUKE, RAID, TXT, ate, ligarBot } from './apoio/bot-falso.js';

const CANAIS = `/guilds/${IDS.servidor}/channels`;
const passos = c => c.requisicoes.filter(({ method }) => method !== 'GET').map(({ method, rota }) => `${method} ${rota}`);
const criado = c => [...c.servidor.channels.cache.keys()].filter(id => id.startsWith('2')).at(-1);
const erroHttp = status => Object.assign(new Error('falha simulada'), { status });

testar('nuke é direto: clona, posiciona, apaga e só então escreve a mensagem combinada no canal novo', async contexto => {
  const c = await ligarBot(contexto);
  const antes = c.requisicoes.length;
  await c.digitar('m!nuke', { pausa: 150 });
  const novo = criado(c);
  verificar.deepEqual(passos({ requisicoes: c.requisicoes.slice(antes) }), [`POST ${CANAIS}`, `PATCH ${CANAIS}`, `DELETE /channels/${CHAT}`, `POST /channels/${NUKE}/messages`, `POST /channels/${novo}/messages`]);
  verificar.equal(c.falas(CHAT).length, 0, 'sem botão, aviso ou resposta no canal antigo');
  const [mensagem] = c.falas(novo);
  verificar.equal(mensagem.content, `Canal recriado por <@${IDS.admin}>.`);
  verificar.deepEqual([mensagem.components?.length ?? 0, mensagem.allowed_mentions.parse], [0, []]);
  verificar.equal(c.remoto.canal(novo).name, 'geral');
  verificar.deepEqual(c.erros, []);
});

testar('destinos, Instagram e exceções passam para o canal novo, e os logs continuam', async contexto => {
  const c = await ligarBot(contexto);
  c.configuracao.alterar({ 'canais.voz': TXT, 'antirraid.excecoes.canais': [TXT] });
  await c.digitar('m!nuke', { canal: TXT, pausa: 200 });
  const novo = criado(c);
  verificar.deepEqual([c.configuracao.canais.mensagens, c.configuracao.canais.voz, c.configuracao.antirraid.excecoes.canais], [novo, novo, [novo]]);
  verificar.equal(c.configuracao.canais.antirraid, RAID, 'os outros destinos não mudam');
  verificar.equal(c.bot.estadoLogs.situacao(novo).estado, 'seguro');
  await c.digitar('m!nuke', { canal: NUKE, pausa: 200 });
  verificar.match(c.textos(c.configuracao.canais.nuke).join(), /Nuke concluído/);
});

testar('dois pedidos no mesmo canal criam uma cópia só', async contexto => {
  const c = await ligarBot(contexto);
  await Promise.all([c.digitar('m!nuke', { pausa: 150 }), c.digitar('m!nuke', { pausa: 150 })]);
  verificar.equal(c.canaisCriados().length, 1);
});

for (const [etapa, falha, texto] of [
  ['criar', ({ method, rota }) => method === 'POST' && rota === CANAIS, /Não consegui criar a cópia.*não foi apagado/],
  ['posicionar', ({ method, rota }) => method === 'PATCH' && rota === CANAIS, /não consegui posicioná-la.*não foi apagado/],
  ['excluir', ({ method, rota }) => method === 'DELETE' && rota === `/channels/${CHAT}`, /não consegui confirmar se o canal antigo foi apagado/],
]) {
  testar(`falha ao ${etapa}: o original fica e o aviso é honesto`, async contexto => {
    const c = await ligarBot(contexto);
    c.configuracao.alterar({ 'canais.voz': CHAT });
    c.remoto.aoReceber(pedido => { if (falha(pedido)) throw erroHttp(500); });
    await c.digitar('m!nuke', { pausa: 150 });
    verificar.ok(c.remoto.canal(CHAT));
    verificar.match(c.falas(CHAT).at(-1).content, texto);
    verificar.equal(c.configuracao.canais.voz, CHAT);
    verificar.equal(c.erros.length, 1);
  });
}

testar('erro na exclusão com o canal já apagado segue como concluído', async contexto => {
  const c = await ligarBot(contexto);
  c.remoto.aoReceber(({ method, rota }) => {
    if (method === 'DELETE' && rota === `/channels/${CHAT}`) { c.remoto.excluir(CHAT); throw erroHttp(500); }
  });
  await c.digitar('m!nuke', { pausa: 150 });
  verificar.equal(c.falas(criado(c))[0].content, `Canal recriado por <@${IDS.admin}>.`);
});

testar('falha ao salvar os destinos aparece no canal novo, no log e no próximo início', async contexto => {
  const c = await ligarBot(contexto);
  c.configuracao.alterar({ 'canais.voz': CHAT });
  // Uma pasta no lugar do arquivo faz a gravação falhar de verdade.
  const arquivo = join(c.pasta, 'configuracao.json');
  rmSync(arquivo);
  mkdirSync(arquivo);
  await c.digitar('m!nuke');
  await ate(() => c.falas(criado(c)).length);
  verificar.match(c.falas(criado(c))[0].content, /^Canal recriado por .*\nNão consegui atualizar os destinos/);
  verificar.match(c.textos(NUKE).join(), /com pendências/);
  rmSync(arquivo, { recursive: true });
  const outro = await ligarBot(contexto, { pasta: c.pasta });
  verificar.match(outro.erros.join(), /Nuke para conferir: canal \d+, cópia \d+: canal recriado, mas faltou atualizar os destinos/);
});

testar('backup antigo é preservado e o canal novo passa a ser acompanhado', async contexto => {
  const c = await ligarBot(contexto);
  await c.digitar('mensagem guardada', { canal: ABERTO, autor: IDS.comum });
  await c.digitar(`m!backup <#${ABERTO}> true`, { pausa: 200 });
  await c.digitar('m!nuke', { canal: ABERTO, pausa: 300 });
  const { dados } = c.bot.backup;
  verificar.ok(dados.obter(ABERTO));
  verificar.ok(dados.obter(criado(c)));
  await c.digitar('m!backup');
  verificar.match(c.painel().texto(), /1 ativos/);
  verificar.match(c.painel().texto(), /1 apagados com backup/);
});
