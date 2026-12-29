import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { NOMES_CATEGORIAS } from './configuracao.js';
import { ehAdministrador, permissoesAusentes, PERMISSOES_INSTAGRAM } from './permissoes.js';
import { listarNoDiscord } from './privacidade.js';

const NOMES_CANAIS = { entrada: 'entrada', saida: 'saida', entradaCall: 'entrada-call', saidaCall: 'saida-call', voz: 'mute', moderacao: 'bans',
  convite: 'convites', mensagens: 'mensagens', limpeza: 'limpeza', nuke: 'nuke', backup: 'backup', antirraid: 'antirraid',
  configuracao: 'configuracao', cargos: 'cargos', blacklist: 'blacklist', status: 'status', instagram: 'insta' };
const PERMISSOES_LOG = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles'];

// O tópico reconhece um canal criado pelo bot mesmo que ele seja renomeado ou que a gravação do ID falhe.
const marca = categoria => `Canal do mwac [${categoria}]`;

export function criarGestorCanais({ configuracao, estadoLogs, registrarErro }) {
  let emAndamento = false;
  const campoDe = categoria => categoria === 'instagram' ? 'idCanalInstagram' : `canais.${categoria}`;

  function criar(servidor, membroBot, categoria, idCategoriaPai) {
    return servidor.channels.create({
      name: NOMES_CANAIS[categoria], type: ChannelType.GuildText, reason: 'mwac: canal usado pelo bot',
      topic: `${marca(categoria)}. Não apague este texto: o bot usa para encontrar o canal.`,
      ...(categoria === 'instagram' ? {} : {
        parent: idCategoriaPai,
        // Logs nascem privados: além do bot, só administradores veem.
        permissionOverwrites: [
          { id: servidor.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: membroBot.id, allow: PERMISSOES_LOG.map(nome => PermissionFlagsBits[nome]) },
        ],
      }),
    });
  }

  async function preparar(comando) {
    const { guild: servidor, user } = comando;
    const { recursos } = configuracao;
    const categorias = [...Object.keys(NOMES_CATEGORIAS).filter(configuracao.categoriaAtiva), ...(recursos.instagram ? ['instagram'] : [])];
    if (!categorias.length) { await comando.responder(`Os logs e o Instagram estão desligados. Ligue em \`${comando.prefixo}config\`.`); return; }
    await comando.responder('Processando…');
    const membroBot = await servidor.members.fetchMe({ force: true });
    const canais = [...(await servidor.channels.fetch()).values()].filter(canal => canal?.type === ChannelType.GuildText);
    const salvos = { ...configuracao.canais, instagram: configuracao.idCanalInstagram };
    const existentes = new Map(categorias.map(categoria => [categoria, canais.find(({ id }) => id === salvos[categoria])
      ?? canais.find(({ topic }) => topic?.startsWith(marca(categoria)))]));
    const idCategoriaPai = [...existentes].find(([categoria, canal]) => categoria !== 'instagram' && canal?.parentId)?.[1].parentId ?? null;
    const criados = [], problemas = [], falhas = [];
    for (const categoria of categorias) {
      try {
        let canal = existentes.get(categoria);
        if (!canal) {
          if (!membroBot.permissions.has(PermissionFlagsBits.ManageChannels)) throw new Error('o bot precisa de Gerenciar Canais');
          canal = await criar(servidor, membroBot, categoria, idCategoriaPai);
          criados.push(`<#${canal.id}>`); // Antes de salvar: uma falha posterior não esconde o canal criado.
        }
        configuracao.alterar({ [campoDe(categoria)]: canal.id }, { idAutor: user.id, origem: 'canais' });
        existentes.set(categoria, canal);
      } catch (erro) {
        registrarErro(`Falha ao preparar o canal ${NOMES_CANAIS[categoria]}`, erro);
        falhas.push(NOMES_CANAIS[categoria]);
        existentes.delete(categoria);
      }
    }
    // Uma conferência para todos: um canal recusado continua escolhido, mas nada sai para ele até ser corrigido.
    await estadoLogs.validarTudo();
    for (const [categoria, canal] of existentes) {
      if (!canal) continue;
      if (categoria === 'instagram') {
        const faltam = permissoesAusentes(canal, membroBot, PERMISSOES_INSTAGRAM);
        if (faltam.length) problemas.push(`<#${canal.id}>: falta ao bot ${faltam.join(', ')}`);
        else if (!configuracao.idCargoInstagram) problemas.push(`<#${canal.id}>: escolha o cargo do Instagram em \`${comando.prefixo}config\``);
        continue;
      }
      const { estado, quem, motivo } = estadoLogs.situacao(canal.id);
      if (quem?.length) problemas.push(`<#${canal.id}>: visível para ${listarNoDiscord(quem)}; deixe Ver Canal só para administradores`);
      else if (estado !== 'seguro') problemas.push(`<#${canal.id}>: ${motivo || 'ainda não conferido'}`);
      else if (categoria === 'mensagens' && permissoesAusentes(canal, membroBot, ['AttachFiles']).length) problemas.push(`<#${canal.id}>: falta ao bot Anexar Arquivos`);
    }
    await comando.responder([
      criados.length ? `Criados: ${criados.join(', ')}.` : '',
      problemas.length ? `Precisam de ajuste (nada é enviado até lá):\n${[...new Set(problemas)].slice(0, 10).map(item => `- ${item}`).join('\n')}` : '',
      falhas.length ? `Não consegui preparar: ${falhas.join(', ')}. Confira as permissões do bot.` : '',
    ].filter(Boolean).join('\n').slice(0, 2000) || 'Nenhum canal faltando.');
  }

  return async function aoPrepararCanais(comando) {
    if (!await ehAdministrador(comando.guild, comando.user.id)) { await comando.responder(`Somente administradores podem usar \`${comando.prefixo}canais\`.`); return; }
    if (emAndamento) { await comando.responder('Já existe uma criação de canais em andamento.'); return; }
    emAndamento = true;
    try { await preparar(comando); }
    finally { emAndamento = false; }
  };
}
