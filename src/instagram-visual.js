import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder,
  MediaGalleryItemBuilder, MessageFlags, SeparatorBuilder, StringSelectMenuBuilder, TextDisplayBuilder } from 'discord.js';
import { ROSA, emojiDe } from './icones.js';

const logoDe = ({ instagram }) => instagram ? `<:${instagram.name}:${instagram.id}> ` : '';
const opcao = (dados, icone) => ({ ...dados, ...(icone ? { emoji: icone } : {}) });

export function criarBotaoInstagram(acao, idPostagem, rotulo, estilo = ButtonStyle.Secondary, icone) {
  const botao = new ButtonBuilder().setCustomId(`ig:${acao}:${idPostagem}`).setLabel(rotulo).setStyle(estilo);
  if (icone) botao.setEmoji(icone);
  return botao;
}

// Mensagem pública curta: o Discord só permite resposta privada a partir de um clique.
export function criarConviteInstagram(id, idAutor, icones = {}) {
  return { content: `<@${idAutor}>, clique para postar. Só você vai ver o painel.`, allowedMentions: { parse: [] },
    components: [new ActionRowBuilder().addComponents(
      criarBotaoInstagram('abrir', id, 'Abrir painel', ButtonStyle.Primary, icones.instagram))] };
}

// O número da versão muda o ID do menu: o Discord só limpa a opção escolhida quando o ID é outro.
export function criarPainelInstagram({ id, versao = 0, etapa, texto, legenda }, icones = {}) {
  const painel = new ContainerBuilder().setAccentColor(ROSA)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${logoDe(icones)}Nova postagem\n${texto}`));
  if (legenda) {
    painel.addTextDisplayComponents(new TextDisplayBuilder().setContent(`**Legenda:**\n${legenda}`));
  }
  if (etapa === 'legenda') {
    painel.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`ig:painel:${id}:${versao}`).setPlaceholder('Selecione uma opção').addOptions(
        opcao({ label: 'Escrever legenda', value: 'legenda', description: 'Abre uma caixa de texto. Pode deixar em branco.' }, emojiDe('editar')),
        opcao({ label: 'Postar sem legenda', value: 'sem', description: 'Vai direto para a foto ou o vídeo.' }, icones.instagram),
        opcao({ label: 'Cancelar', value: 'cancelar', description: 'Desiste da postagem.' }, emojiDe('offline')),
      )));
  } else if (etapa === 'midia') {
    painel.addActionRowComponents(new ActionRowBuilder().addComponents(criarBotaoInstagram('desistir', id, 'Cancelar')));
  }
  return { components: [painel], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

export function criarCardInstagram(postagem, icones = {}) {
  const card = new ContainerBuilder().setAccentColor(ROSA)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${logoDe(icones)}**Post by <@${postagem.idAutor}>**`));
  if (postagem.legenda) card.addTextDisplayComponents(new TextDisplayBuilder().setContent(postagem.legenda));
  card.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(postagem.midias.map(midia =>
    new MediaGalleryItemBuilder().setURL(`attachment://${midia.nome}`)
      .setDescription(midia.descricao).setSpoiler(Boolean(midia.spoiler)))));
  card.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
  card.addActionRowComponents(new ActionRowBuilder().addComponents(
    criarBotaoInstagram('curtir', postagem.idMensagem, `Curtir · ${postagem.curtidas.length}`, ButtonStyle.Secondary,
      postagem.curtidas.length ? icones.curtido : icones.curtir),
    criarBotaoInstagram('favoritar', postagem.idMensagem, 'Favoritar', ButtonStyle.Secondary,
      icones.favoritar),
    criarBotaoInstagram('configurar', postagem.idMensagem, 'Configurar', ButtonStyle.Secondary,
      icones.configurar),
  ));
  return { components: [card], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}
