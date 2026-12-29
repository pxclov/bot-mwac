// Liga o bot inteiro ao servidor de mentira: mesmos eventos e comandos do bot real, sem rede e sem token.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection, ComponentType } from 'discord.js';
import { lerAmbiente } from '../../src/ambiente.js';
import { criarBot } from '../../src/bot.js';
import { criarConfiguracao } from '../../src/configuracao.js';
import { IDS, criarServidorFalso, idEm, mensagemBruta, permissaoCargo, permissaoMembro } from './discord-falso.js';

export const CHAT = '110000000000000001', TXT = '110000000000000002', NUKE = '110000000000000003', RAID = '110000000000000004',
  INSTA = '110000000000000005', CONFIG = '110000000000000006', ABERTO = '110000000000000007', ENTRADA = '110000000000000008';
export const PRIVADO = [permissaoCargo(IDS.servidor, { deny: ['ViewChannel'] }),
  permissaoMembro(IDS.bot, { allow: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles'] })];
export const PERMISSOES = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ReadMessageHistory', 'ManageChannels', 'ManageRoles',
  'ManageMessages', 'ViewAuditLog', 'BanMembers', 'ModerateMembers'];
export const esperar = (ms = 40) => new Promise(seguir => setTimeout(seguir, ms));
export async function ate(condicao, prazo = 4000) {
  const fim = Date.now() + prazo;
  while (!condicao()) { if (Date.now() > fim) throw new Error('A condição do teste não aconteceu a tempo.'); await esperar(5); }
}

export async function ligarBot(contexto, { ambiente = {}, permissoesBot = PERMISSOES, canais = [], cargosExtras = [], opcoes = {}, pasta, iniciar = true } = {}) {
  const falso = criarServidorFalso({ permissoesBot, cargosExtras, canais: [{ id: CHAT, name: 'geral', position: 3 }, ...[[TXT, 'mensagens'], [NUKE, 'nuke'], [RAID, 'antirraid'],
    [CONFIG, 'configuracao'], [ENTRADA, 'entrada']].map(([id, name]) => ({ id, name, permission_overwrites: PRIVADO })),
    { id: INSTA, name: 'insta' }, { id: ABERTO, name: 'aberto' }, ...canais] });
  falso.cliente.application = { emojis: { fetch: async () => new Collection(), create: async ({ name }) => ({ id: '1400000000000000001', name }) } };
  const propria = !pasta;
  pasta ??= mkdtempSync(join(tmpdir(), 'mwac-'));
  const erros = [], informes = [];
  const configuracao = criarConfiguracao({ pasta, ambiente: lerAmbiente({ TOKEN_DISCORD: 'token-falso', ID_SERVIDOR: IDS.servidor, ID_CANAL_MENSAGENS: TXT, ID_CANAL_NUKE: NUKE,
    ID_CANAL_ANTIRRAID: RAID, ID_CANAL_CONFIGURACAO: CONFIG, ID_CANAL_ENTRADA: ENTRADA, ID_CANAL_INSTAGRAM: INSTA, ID_CARGO_INSTAGRAM: IDS.cargoComum, ...ambiente }) });
  if (Object.keys(opcoes).length) configuracao.alterar(opcoes);
  const bot = criarBot({ cliente: falso.cliente, configuracao, pasta, informar: texto => informes.push(texto),
    registrarErro: (texto, erro) => erros.push(`${texto}: ${erro?.message ?? erro}`) });
  if (iniciar) await bot.iniciar();
  contexto.after(async () => {
    bot.antirraid.encerrar();
    bot.blacklist.encerrar();
    bot.estadoLogs.encerrar();
    await esperar(60);
    if (propria) rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  let sequencia = 0;
  const c = { ...falso, bot, configuracao, erros, informes, pasta,
    // Texto de tudo o que o bot publicou ou editou num canal, na ordem.
    falas: canal => falso.requisicoes.filter(({ method, rota }) => ['POST', 'PATCH'].includes(method) && rota.startsWith(`/channels/${canal}/messages`) && !rota.endsWith('/bulk-delete')).map(({ body }) => body),
    textos: canal => c.falas(canal).map(body => JSON.stringify(body)),
    async digitar(content, { autor = IDS.admin, canal = CHAT, pausa = 60, ...resto } = {}) {
      const bruta = mensagemBruta({ id: idEm(Date.now(), ++sequencia), canal, autor, content, member: { roles: falso.remoto.membro(autor)?.roles ?? [], joined_at: '2026-01-01T00:00:00Z', flags: 0 }, ...resto });
      falso.remoto.mensagens(canal).set(bruta.id, structuredClone(bruta));
      falso.eventos.mensagemCriada(bruta);
      await esperar(pausa);
      return bruta;
    },
    painel(canal = CHAT) { return abrirPainel(c, canal); },
  };
  return c;
}

const achatar = componentes => componentes.flatMap(item => [item, ...achatar(item.components ?? [])]);
// Manipula o último painel publicado como uma pessoa faria: escolhe no menu, clica, preenche o formulário.
function abrirPainel(c, canal) {
  const publicado = [...c.requisicoes].reverse().find(({ method, rota, body }) => method === 'POST' && rota === `/channels/${canal}/messages` && body.components?.length);
  let atual = publicado.body.components;
  let numero = 0;
  const itens = () => achatar(atual).map(item => item.toJSON?.() ?? item);
  const p = {
    texto: () => itens().filter(({ type }) => type === ComponentType.TextDisplay).map(({ content }) => content).join('\n'),
    opcoes: () => itens().flatMap(({ options }) => options ?? []).map(({ value }) => value),
    ids: () => itens().map(({ custom_id }) => custom_id).filter(Boolean),
    async enviar(dados, { usuario = IDS.admin } = {}) {
      const antes = c.requisicoes.length;
      const id = `9${String(Date.now()).slice(-10)}${String(++numero).padStart(6, '0')}`;
      c.eventos.interagir({ id, application_id: IDS.bot, token: `t${id}`, version: 1, guild_id: IDS.servidor, channel_id: canal, channel: { id: canal, type: 0 },
        member: { user: { id: usuario, username: 'x', discriminator: '0', avatar: null }, roles: c.remoto.membro(usuario).roles, joined_at: '2026-01-01T00:00:00Z', flags: 0, permissions: '0' },
        message: { id: '300000000000000001', channel_id: canal, content: '', type: 0, author: { id: IDS.bot, username: 'mwac', discriminator: '0', avatar: null }, embeds: [], attachments: [], mentions: [], mention_roles: [], timestamp: '2026-01-01T00:00:00Z' },
        entitlements: [], authorizing_integration_owners: {}, attachment_size_limit: 10_000_000, ...dados });
      await esperar(80);
      const novas = c.requisicoes.slice(antes);
      const edicao = novas.filter(({ method, body }) => method === 'PATCH' && body?.components?.length).at(-1);
      if (edicao) atual = edicao.body.components;
      const resposta = novas.find(({ rota }) => rota.startsWith('/interactions/'))?.body;
      return { aviso: resposta?.data?.content, modal: resposta?.type === 9 ? resposta.data : null };
    },
    escolher: (valor, extra) => p.enviar({ type: 3, data: { component_type: 3, custom_id: p.ids()[itens().filter(({ custom_id }) => custom_id).findIndex(({ options }) => options?.some(({ value }) => value === valor))], values: [valor] } }, extra),
    clicar: (acao, extra) => p.enviar({ type: 3, data: { component_type: 2, custom_id: p.ids().find(id => id.endsWith(`:${acao}`)) } }, extra),
    // tipo 8: canal; 6: cargo; 5: usuário.
    selecionar: (acao, valor, tipo = 8, extra) => p.enviar({ type: 3, data: { component_type: tipo, custom_id: p.ids().find(id => id.endsWith(`:${acao}`)), values: [valor],
      resolved: {} } }, extra),
    preencher: (modal, campos, extra) => p.enviar({ type: 5, data: { custom_id: modal.custom_id, components: Object.entries(campos)
      .map(([custom_id, value]) => ({ type: 1, components: [{ type: 4, custom_id, value }] })) } }, extra),
    enviarArquivo: (modal, campo, anexo, extra) => p.enviar({ type: 5, data: { custom_id: modal.custom_id, resolved: { attachments: { [anexo.id]: anexo } },
      components: [{ type: 18, component: { type: 19, custom_id: campo, values: [anexo.id] } }] } }, extra),
  };
  return p;
}
