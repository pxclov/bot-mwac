import testar from 'node:test';
import verificar from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { criarPaineis } from '../src/paineis.js';
import { IDS } from './apoio/discord-falso.js';
import { ABERTO, CHAT, CONFIG, ENTRADA, INSTA, RAID, esperar, ligarBot } from './apoio/bot-falso.js';

const abrir = async (contexto, comando = 'm!config', opcoes) => {
  const c = await ligarBot(contexto, opcoes);
  await c.digitar(comando);
  return { c, p: c.painel() };
};

testar('m!config troca o prefixo, grava em disco e registra quem mudou', async contexto => {
  const { c, p } = await abrir(contexto);
  verificar.match(p.texto(), new RegExp(`Oi, <@${IDS.admin}>`));
  verificar.match(p.texto(), /Configuração atual:\*\* `m!`/);
  const { modal } = await p.escolher('prefixo');
  await p.preencher(modal, { prefixo: 'a b' });
  verificar.match(p.texto(), /<:mwac_aviso_v1:\d+> Use de 1 a 5/);
  await p.preencher((await p.escolher('prefixo')).modal, { prefixo: '!' });
  verificar.match(p.texto(), /<:mwac_online_v1:\d+> Salvo/);
  verificar.equal(JSON.parse(readFileSync(join(c.pasta, 'configuracao.json'), 'utf8')).prefixo, '!');
  const historico = JSON.parse(readFileSync(join(c.pasta, 'configuracao-historico.jsonl'), 'utf8').trim());
  verificar.deepEqual([historico.idAutor, historico.mudancas], [IDS.admin, [{ campo: 'prefixo', de: 'm!', para: '!' }]]);
  await esperar(50);
  verificar.match(c.textos(CONFIG).at(-1), /Configuração alterada/);
  verificar.deepEqual(c.erros, []);
});

testar('canal de log aberto é recusado e o anterior continua; canal privado é salvo', async contexto => {
  const { c, p } = await abrir(contexto);
  await p.escolher('ir|logs');
  await p.escolher('ir|destino|entrada');
  await p.selecionar('canal', ABERTO);
  verificar.match(p.texto(), /Não salvei/);
  verificar.equal(c.configuracao.canais.entrada, ENTRADA);
  await p.selecionar('canal', RAID);
  verificar.equal(c.configuracao.canais.entrada, RAID);
  await p.escolher('retirar');
  verificar.equal(c.configuracao.canais.entrada, null);
  await p.escolher('ir|logs');
  await p.escolher('ir|inicio');
  verificar.match(p.texto(), /Configuração do mwac/);
});

testar('cargo e Instagram são conferidos antes de salvar', async contexto => {
  const { c, p } = await abrir(contexto);
  await p.escolher('ir|cargo');
  for (const id of [IDS.servidor, IDS.cargoBot]) { await p.selecionar('cargo', id, 6); verificar.match(p.texto(), /Não salvei/); }
  verificar.equal(c.configuracao.idCargoMembro, null);
  await p.selecionar('cargo', IDS.cargoComum, 6);
  verificar.equal(c.configuracao.idCargoMembro, IDS.cargoComum);
  await p.escolher('alternar');
  verificar.equal(c.configuracao.idCargoMembro, null);
  verificar.equal(c.configuracao.salvas().idCargoMembro, IDS.cargoComum, 'desligar preserva a escolha');
  await p.escolher('ir|inicio');
  await p.escolher('ir|instagram');
  verificar.match(p.texto(), new RegExp(`Ativado · <#${INSTA}>`));
});

testar('só quem abriu usa; versão antiga, clique duplo e perda de acesso não executam', async contexto => {
  const { c, p } = await abrir(contexto);
  verificar.match((await p.escolher('ir|logs', { usuario: IDS.dono })).aviso, /Só quem abriu/);
  const antigo = { type: 3, data: { component_type: 3, custom_id: p.ids()[0], values: ['ir|logs'] } };
  await p.enviar(antigo);
  verificar.match((await p.enviar(antigo)).aviso, /O painel mudou/);
  const desligar = { type: 3, data: { component_type: 3, custom_id: p.ids()[1], values: ['alternarLogs'] } };
  await Promise.all([p.enviar(desligar), p.enviar(desligar)]);
  verificar.equal(c.configuracao.recursos.logs, false, 'dois cliques desligam uma vez só');
  c.remoto.cargosDoMembro(IDS.admin, []);
  await p.escolher('alternarLogs');
  verificar.match(p.texto(), /não tem mais acesso/);
  verificar.equal(c.configuracao.recursos.logs, false);
});

testar('painel de antes do reinício não faz nada', async contexto => {
  const { c, p } = await abrir(contexto);
  const novo = await ligarBot(contexto, { pasta: c.pasta });
  await novo.digitar('m!ajuda');
  await novo.digitar('m!config');
  const outro = novo.painel();
  const { aviso } = await outro.enviar({ type: 3, data: { component_type: 3, custom_id: p.ids()[0], values: ['ir|logs'] } });
  verificar.match(aviso, /não está mais ativo/);
});

testar('painel expira sozinho e avisa como abrir outro', async () => {
  const edicoes = [], avisos = [];
  const paineis = criarPaineis({ configuracao: { prefixo: '$', idServidor: 's' }, registrarErro: () => {}, prazo: 20, autorizar: async () => true });
  let enviado;
  await paineis.abrir({ comando: { nome: 'config', prefixo: '$', guild: {}, user: { id: '1' }, responder: async dados => { enviado = dados; return { edit: async d => edicoes.push(d) }; } },
    telas: { inicio: { montar: () => ({ titulo: 't', controles: [{ tipo: 'botao', acao: 'x', rotulo: 'x', estilo: 2 }] }) } } });
  // O relógio do painel não segura o processo; esta espera segura.
  await esperar(60);
  verificar.match(JSON.stringify(edicoes.at(-1)), /Painel expirado. Use `\$config`/);
  const customId = enviado.components[0].toJSON().components.at(-1).components[0].custom_id;
  verificar.equal(await paineis.aoInteragir({ customId, guildId: 's', guild: {}, user: { id: '1' }, reply: async d => avisos.push(d.content) }), true);
  verificar.match(avisos[0], /não está mais ativo/);
});

testar('painéis exigem administrador e não mostram token nem edição do m!falar', async contexto => {
  const { c, p } = await abrir(contexto);
  verificar.doesNotMatch(JSON.stringify(c.falas(CHAT)), /token-falso/);
  verificar.ok(p.opcoes().every(opcao => !/falar/i.test(opcao)));
  verificar.throws(() => c.configuracao.alterar({ idsFalar: [IDS.admin] }), /desconhecida/);
  for (const nome of ['config', 'raid', 'backup', 'recuperar', 'canais', 'nuke']) {
    await c.digitar(`m!${nome}`, { autor: IDS.comum });
    verificar.match(c.falas(CHAT).at(-1).content, /Somente administradores/, nome);
  }
});

testar('todas as telas cabem nos limites do Discord', async contexto => {
  const { c, p } = await abrir(contexto);
  const conferir = nome => {
    const mensagem = c.requisicoes.filter(({ body }) => body?.components?.length).at(-1).body;
    const contar = itens => itens.reduce((soma, item) => soma + 1 + contar(item.components ?? []), 0);
    verificar.ok(contar(JSON.parse(JSON.stringify(mensagem.components))) <= 40, `${nome}: componentes`);
    verificar.ok(p.texto().length <= 4000, `${nome}: texto`);
    const opcoes = JSON.stringify(mensagem.components).match(/"value":/g)?.length ?? 0;
    verificar.equal(JSON.stringify(mensagem.components).match(/"emoji":\{"id":"\d+","name":"mwac_/g)?.length ?? 0, opcoes, `${nome}: ícone em cada opção`);
    verificar.equal(mensagem.embeds?.length ?? 0, 0, `${nome}: sem embeds junto dos componentes`);
  };
  for (const caminho of [['ir|logs', 'ir|destino|mensagens', 'ir|logs', 'ir|inicio'], ['ir|cargo', 'ir|inicio'], ['ir|instagram', 'ir|inicio'],
    ['ir|raid', 'ir|raidModulo|flood', 'ir|raid', 'ir|raidExcecoes', 'ir|raid', 'ir|inicio'], ['ir|call', 'ir|inicio'], ['ir|barrinha|icons', 'ir|inicio'], ['ir|barrinha|passtime', 'ir|inicio'], ['ir|blacklist', 'ir|inicio'],
    ['ir|acessos', 'ir|inicio'], ['fechar']]) {
    for (const passo of caminho) { await p.escolher(passo); conferir(passo); }
  }
  verificar.match(p.texto(), /Painel fechado/);
  verificar.deepEqual(c.erros, []);
});

testar('telas do dono cabem nos limites com a configuração cheia', async contexto => {
  const ids = Array.from({ length: 40 }, (_, indice) => String(500000000000000100n + BigInt(indice)));
  const c = await ligarBot(contexto, { opcoes: { 'acessos.whitelist': Object.fromEntries(ids.map(id => [id, ids])), 'call.cargos': ids, 'call.canais': ids } });
  await c.digitar('m!config', { autor: IDS.dono });
  const p = c.painel();
  const dono = { usuario: IDS.dono };
  for (const passo of ['ir|call', 'ir|inicio', 'ir|blacklist', 'ir|inicio', 'ir|acessos', 'ir|acesso|idCargoPosse', 'ir|acessos', 'ir|whitelist']) {
    await p.escolher(passo, dono);
    verificar.ok(p.texto().length <= 4000, passo);
  }
  await p.selecionar('responsavel', ids[0], 7, dono);
  verificar.match(p.texto(), /e mais 25/);
  verificar.deepEqual(c.erros, []);
});
