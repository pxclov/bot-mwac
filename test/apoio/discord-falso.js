// Servidor de mentira para testes: estruturas e cálculo de permissões reais do discord.js, sem rede.
import { ChannelType, OverwriteType, PermissionsBitField } from 'discord.js';
import { criarCliente } from '../../src/cliente.js';

export const IDS = { servidor: '100000000000000001', bot: '100000000000000002', admin: '100000000000000003',
  comum: '100000000000000004', cargoAdmin: '100000000000000005', cargoComum: '100000000000000006',
  cargoBot: '100000000000000007', categoria: '100000000000000008', dono: '100000000000000009' };

const bits = nomes => String(PermissionsBitField.resolve(nomes));
const usuario = (id, bot = false) => ({ id, username: `u${id.slice(-1)}`, discriminator: '0', global_name: null, avatar: null, bot });

export const permissaoCargo = (id, { allow = [], deny = [] }) => ({ id, type: OverwriteType.Role, allow: bits(allow), deny: bits(deny) });
export const permissaoMembro = (id, { allow = [], deny = [] }) => ({ id, type: OverwriteType.Member, allow: bits(allow), deny: bits(deny) });
export const PRIVADO = [permissaoCargo(IDS.servidor, { deny: ['ViewChannel'] }),
  permissaoMembro(IDS.bot, { allow: ['ViewChannel', 'SendMessages', 'EmbedLinks'] })];

export function criarServidorFalso({ canais = [], cargosExtras = [], cliente = criarCliente(), everyone = ['ViewChannel', 'SendMessages'], permissoesBot = [
  'ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ReadMessageHistory', 'ManageChannels', 'ViewAuditLog'] } = {}) {
  const requisicoes = [];
  let interceptar;
  let criados = 0;
  let dono = IDS.dono;
  const cargo = (id, name, permissions, extra = {}) => ({ id, name, permissions: bits(permissions), position: id === IDS.servidor ? 0 : 1,
    color: 0, colors: { primary_color: 0 }, hoist: false, managed: false, mentionable: false, flags: 0, ...extra });
  const membro = (id, roles, bot) => ({ user: usuario(id, bot), roles, joined_at: '2026-01-01T00:00:00Z', deaf: false, mute: false, flags: 0 });
  const dadosCanal = ({ id, name, ...resto }) => ({ id, name, type: ChannelType.GuildText, guild_id: IDS.servidor, position: 0,
    parent_id: null, topic: null, permission_overwrites: [], ...resto });
  const cargos = [cargo(IDS.servidor, '@everyone', everyone), cargo(IDS.cargoAdmin, 'dona', ['Administrator'], { position: 3 }),
    cargo(IDS.cargoComum, 'member', []), cargo(IDS.cargoBot, 'mwac', permissoesBot, { managed: true, position: 5, tags: { bot_id: IDS.bot } }),
    ...cargosExtras.map(({ id, position, permissions = [], managed = false }) => cargo(id, `c${id.slice(-3)}`, permissions, { position, managed }))];
  const membros = new Map([membro(IDS.bot, [IDS.cargoBot], true), membro(IDS.admin, [IDS.cargoAdmin]), membro(IDS.comum, [IDS.cargoComum]),
    membro(IDS.dono, [])].map(item => [item.user.id, item]));
  const listaCanais = new Map(canais.map(dadosCanal).map(item => [item.id, item]));

  // Mensagens existentes no Discord, por canal, no formato bruto da API.
  const historico = new Map();
  const mensagensDe = id => { if (!historico.has(id)) historico.set(id, new Map()); return historico.get(id); };

  cliente.rest.request = async ({ method, fullRoute, body, files, query }) => {
    requisicoes.push({ method, rota: fullRoute, body, ...(files?.length ? { arquivos: files.map(({ name, data }) => ({ nome: name, texto: data.toString('utf8') })) } : {}),
      ...(query ? { consulta: Object.fromEntries(query) } : {}) });
    const troca = await interceptar?.({ method, rota: fullRoute, body, files });
    if (troca) return troca;
    const partes = fullRoute.split('/').slice(1);
    if (partes[2] === 'messages' && (method === 'DELETE' || partes[3] === 'bulk-delete')) {
      const guardadas = mensagensDe(partes[1]);
      const ids = method === 'DELETE' ? [partes[3]] : body.messages;
      if (method === 'DELETE' && !guardadas.has(partes[3])) falhar(10008);
      ids.forEach(id => guardadas.delete(id));
      if (method === 'DELETE') eventos.mensagemApagada(partes[1], partes[3]);
      else eventos.loteApagado(partes[1], ids);
      return undefined;
    }
    if (method === 'GET' && partes[2] === 'messages') {
      const guardadas = mensagensDe(partes[1]);
      if (partes[3]) return structuredClone(guardadas.get(partes[3]) ?? falhar(10008));
      return structuredClone([...guardadas.values()].filter(({ id }) => !query.get('before') || BigInt(id) < BigInt(query.get('before')))
        .sort((a, b) => BigInt(a.id) > BigInt(b.id) ? -1 : 1).slice(0, Number(query.get('limit'))));
    }
    if (method === 'GET' && partes[0] === 'channels') return listaCanais.get(partes[1]) ?? falhar(10003);
    if (partes[0] === 'interactions') return body?.type === 9 ? undefined : { interaction: { id: partes[1], type: 3 }, resource: { type: 6 } };
    if (partes[0] === 'webhooks') return { id: partes[4] ?? '1', channel_id: '1', content: '', type: 0, author: usuario(IDS.bot, true), embeds: [], attachments: [], mentions: [], mention_roles: [], timestamp: '2026-01-01T00:00:00Z' };
    if (method === 'GET' && partes[0] === 'users') return partes[1] === '@me' ? usuario(IDS.bot, true) : membros.get(partes[1])?.user ?? falhar(10013);
    if (method === 'PUT' && partes[2] === 'bans') return undefined;
    if (method === 'PUT' && partes[4] === 'roles') {
      if (!membros.has(partes[3])) falhar(10007);
      membros.get(partes[3]).roles.push(partes[5]); eventos.membro(partes[3]); return undefined;
    }
    if (method === 'DELETE' && partes[4] === 'roles') {
      const alvo = membros.get(partes[3]) ?? falhar(10007);
      alvo.roles = alvo.roles.filter(id => id !== partes[5]);
      eventos.membro(partes[3]);
      return undefined;
    }
    if (method === 'PATCH' && partes[2] === 'members') {
      const alvo = Object.assign(membros.get(partes[3]) ?? falhar(10007), body);
      eventos.membro(partes[3]);
      return structuredClone(alvo);
    }
    if (method === 'GET' && partes[0] === 'guilds' && partes.length === 2) return { id: IDS.servidor, name: 'teste', owner_id: dono, roles: cargos };
    if (method === 'GET' && partes[2] === 'channels') return [...listaCanais.values()];
    if (method === 'GET' && partes[2] === 'roles') return partes[3] ? cargos.find(item => item.id === partes[3]) ?? falhar(10011) : cargos;
    if (method === 'GET' && partes[2] === 'members') return membros.get(partes[3]) ?? falhar(10007);
    if (method === 'GET' && partes.at(-1) === 'emojis') return { items: [] };
    if (method === 'GET' && partes.at(-1) === 'commands') return [];
    if (method === 'POST' && partes[2] === 'channels') {
      const novo = dadosCanal({ ...body, id: String(200000000000000000n + BigInt(++criados)),
        permission_overwrites: body.permission_overwrites ?? [] });
      listaCanais.set(novo.id, novo);
      return novo;
    }
    if (partes[2] === 'messages' && ['POST', 'PATCH'].includes(method)) return { id: String(300000000000000001n + BigInt(requisicoes.length)), channel_id: partes[1], content: '', type: 0,
      author: usuario(IDS.bot, true), embeds: [],
      attachments: (files ?? []).map(({ name, data }, indice) => ({ id: `70000000000000000${indice}`, filename: name, size: data.length, url: `https://cdn.discordapp.com/${name}` })), mentions: [], mention_roles: [], timestamp: '2026-01-01T00:00:00Z' };
    if (method === 'PATCH' && partes[2] === 'channels') return [];
    if (method === 'DELETE' && partes[0] === 'channels' && partes.length === 2) {
      const canal = listaCanais.get(partes[1]) ?? falhar(10003);
      listaCanais.delete(canal.id);
      eventos.canalExcluido(canal.id);
      return canal;
    }
    if (method === 'POST' && partes.at(-1) === 'emojis') return { id: '400000000000000001', name: body?.name ?? 'x' };
    throw new Error(`Requisição inesperada no teste: ${method} ${fullRoute}`);
  };
  function falhar(code) { throw Object.assign(new Error('Unknown'), { code }); }

  cliente.user ??= cliente.users._add(usuario(IDS.bot, true));
  const servidor = cliente.guilds._add({ id: IDS.servidor, name: 'teste', owner_id: IDS.dono, roles: cargos, emojis: [], stickers: [],
    features: [], channels: [...listaCanais.values()], members: [membros.get(IDS.bot)], member_count: membros.size, unavailable: false });
  // A lista completa vem pelo gateway, que aqui não existe.
  const buscarMembros = servidor.members.fetch.bind(servidor.members);
  servidor.members.fetch = async opcoes => {
    if (opcoes !== undefined) return buscarMembros(opcoes);
    for (const item of membros.values()) servidor.members._add(structuredClone(item));
    return servidor.members.cache;
  };
  const enviosPara = id => requisicoes.filter(item => item.method === 'POST' && item.rota === `/channels/${id}/messages`);
  const canaisCriados = () => requisicoes.filter(item => item.method === 'POST' && item.rota === `/guilds/${IDS.servidor}/channels`);
  const alteracoes = () => requisicoes.filter(item => ['PATCH', 'PUT', 'DELETE'].includes(item.method));
  // Simula alguém mudando as permissões no Discord.
  const definirPermissoes = (id, permission_overwrites) => { remoto.permissoes(id, permission_overwrites); eventos.canal(id); };
  // Eventos do gateway com o estado atual do servidor de mentira, processados pelo próprio discord.js.
  cliente.ws.status = 0;
  const receber = (t, d) => cliente.ws.handlePacket({ t, d: structuredClone(d) }, { id: 0, status: 0 });
  const eventos = {
    receber,
    canal: id => receber('CHANNEL_UPDATE', listaCanais.get(id)),
    canalExcluido: id => receber('CHANNEL_DELETE', { id }),
    cargo: id => receber('GUILD_ROLE_UPDATE', { guild_id: IDS.servidor, role: cargos.find(item => item.id === id) }),
    cargoExcluido: id => receber('GUILD_ROLE_DELETE', { guild_id: IDS.servidor, role_id: id }),
    entrar: (id, extra = {}) => { membros.set(id, { ...membro(id, []), ...extra }); receber('GUILD_MEMBER_ADD', { guild_id: IDS.servidor, ...membros.get(id) }); },
    sair: id => { const { user } = membros.get(id); membros.delete(id); receber('GUILD_MEMBER_REMOVE', { guild_id: IDS.servidor, user }); },
    voz: (id, channel_id) => receber('VOICE_STATE_UPDATE', { guild_id: IDS.servidor, user_id: id, channel_id, session_id: 'x', deaf: false, mute: false, self_deaf: false, self_mute: false, member: membros.get(id) }),
    interagir: d => receber('INTERACTION_CREATE', d),
    membro: id => receber('GUILD_MEMBER_UPDATE', { guild_id: IDS.servidor, ...membros.get(id) }),
    servidor: () => receber('GUILD_UPDATE', { id: IDS.servidor, name: 'teste', owner_id: dono }),
    mensagemCriada: d => receber('MESSAGE_CREATE', d),
    mensagemEditada: d => receber('MESSAGE_UPDATE', d),
    mensagemApagada: (channel_id, id, guild_id = IDS.servidor) => receber('MESSAGE_DELETE', { id, channel_id, guild_id }),
    loteApagado: (channel_id, ids) => receber('MESSAGE_DELETE_BULK', { ids, channel_id, guild_id: IDS.servidor }),
    servidorFora: () => receber('GUILD_DELETE', { id: IDS.servidor, unavailable: true }),
    servidorDeVolta: (extra = {}) => receber('GUILD_CREATE', { ...extra, id: IDS.servidor, unavailable: false, roles: cargos, channels: [...listaCanais.values()], members: [membros.get(IDS.bot)] }),
  };
  // Mudanças que o bot ainda não recebeu por evento: só aparecem para quem consultar o Discord de novo.
  const remoto = {
    membro: id => membros.get(id),
    canal: id => listaCanais.get(id),
    permissoes(id, permission_overwrites) { listaCanais.get(id).permission_overwrites = permission_overwrites; },
    cargo(id, permissions) { Object.assign(cargos.find(item => item.id === id), { permissions: bits(permissions) }); },
    cargosDoMembro(id, roles) { membros.get(id).roles = roles; },
    dono(id) { dono = id; },
    canais: () => structuredClone([...listaCanais.values()]),
    excluirCargo(id) { cargos.splice(cargos.findIndex(item => item.id === id), 1); },
    mensagens: mensagensDe,
    excluir(id) { listaCanais.delete(id); },
    servidorDoCanal(id, guild_id) { listaCanais.get(id).guild_id = guild_id; },
    // Chamado antes de cada resposta; pode lançar um erro ou mudar o servidor no meio do caminho.
    aoReceber(funcao) { interceptar = funcao; },
  };
  return { cliente, servidor, requisicoes, enviosPara, canaisCriados, alteracoes, definirPermissoes, remoto, eventos };
}

// Mensagem no formato bruto da API; o ID define a data de criação.
export const idEm = (instante, sequencia = 0) => String((BigInt(instante) - 1420070400000n << 22n) + BigInt(sequencia));
export const mensagemBruta = ({ id, canal, autor = IDS.comum, content = '', ...resto }) => ({ id, channel_id: canal, guild_id: IDS.servidor, type: 0, content,
  author: usuario(autor, autor === IDS.bot), embeds: [], attachments: [], mentions: [], mention_roles: [], mention_everyone: false, pinned: false, tts: false,
  timestamp: new Date(Number(BigInt(id) >> 22n) + 1420070400000).toISOString(), edited_timestamp: null, ...resto });
export const anexoBruto = (id, filename, extra = {}) => ({ id, filename, size: 10, content_type: 'image/png', url: `https://cdn.discordapp.com/attachments/1/${id}/${filename}?ex=a`, ...extra });
