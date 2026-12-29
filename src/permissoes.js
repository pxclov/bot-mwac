import { ChannelType, PermissionFlagsBits } from 'discord.js';

// Consulta cargos e membro no Discord a cada vez: permissões antigas do cache não autorizam nada.
export async function membroAtual(servidor, idUsuario) {
  await servidor.roles.fetch();
  return servidor.members.fetch({ user: idUsuario, force: true });
}
export const ehAdministrador = async (servidor, idUsuario) =>
  (await membroAtual(servidor, idUsuario)).permissions.has(PermissionFlagsBits.Administrator);

const NOMES = { ViewChannel: 'Ver Canal', SendMessages: 'Enviar Mensagens', EmbedLinks: 'Inserir Links', AttachFiles: 'Anexar Arquivos',
  ReadMessageHistory: 'Ler Histórico de Mensagens', ManageMessages: 'Gerenciar Mensagens', ManageChannels: 'Gerenciar Canais' };
export function permissoesAusentes(canal, membro, nomes) {
  const atuais = canal.permissionsFor(membro);
  return nomes.filter(nome => !atuais?.has(PermissionFlagsBits[nome])).map(nome => NOMES[nome]);
}
export const PERMISSOES_INSTAGRAM = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles', 'ReadMessageHistory'];

// Problema que impede o bot de dar ou tirar o cargo, ou null.
export function problemaCargo(cargo, servidor, membroBot) {
  if (!cargo || cargo.guild.id !== servidor.id) return 'esse cargo não existe neste servidor';
  if (cargo.id === servidor.id) return '@everyone não pode ser usado';
  if (cargo.managed) return 'esse cargo é gerenciado por uma integração';
  if (!membroBot.permissions.has(PermissionFlagsBits.ManageRoles)) return 'o bot precisa de Gerenciar Cargos';
  if (membroBot.roles.highest.comparePositionTo(cargo) <= 0) return 'coloque o cargo do bot acima desse cargo';
  return null;
}
export async function problemaInstagram(servidor, idCanal, membroBot) {
  const canal = await buscarCanal(servidor, idCanal);
  if (canal?.type !== ChannelType.GuildText) return 'o canal precisa ser de texto e deste servidor';
  const faltam = permissoesAusentes(canal, membroBot, PERMISSOES_INSTAGRAM);
  return faltam.length ? `falta ao bot: ${faltam.join(', ')}` : null;
}

// null quando o canal não existe, é de outro servidor ou o bot não tem acesso; outras falhas continuam sendo erro.
export async function buscarCanal(servidor, id) {
  try {
    const canal = await servidor.channels.fetch(id, { force: true });
    return canal?.guildId === servidor.id ? canal : null;
  } catch (erro) {
    if ([10003, 50001].includes(erro.code) || erro.code === 'GuildChannelUnowned') return null;
    throw erro;
  }
}
