import { ButtonStyle, ChannelSelectMenuBuilder, ChannelType, escapeMarkdown } from 'discord.js';
import { formatarTamanho } from './backup.js';
import { FECHAR, botao, menu, seletor, voltar } from './paineis.js';
import { quemMaisVe } from './privacidade.js';

const POR_PAGINA = 5;
const LISTAS = {
  ativos: { titulo: 'Backups ativos', aceita: ({ existe, registro }) => existe && !registro.restauradoId },
  andamento: { titulo: 'Capturas em andamento', aceita: ({ estado }) => ['copiando', 'recuperando', 'selecionado'].includes(estado) },
  apagados: { titulo: 'Canais apagados com backup', aceita: ({ existe, estado }) => !existe && estado !== 'recuperado' },
  falhas: { titulo: 'Backups com falhas', aceita: ({ estado }) => ['falhas', 'pendente'].includes(estado) },
};
const tiposTexto = { [ChannelType.GuildText]: 'texto', [ChannelType.GuildVoice]: 'voz', [ChannelType.GuildCategory]: 'categoria' };

export function criarTelasBackup({ backup, configuracao, registrarErro }) {
  async function carregar({ servidor }) {
    const canais = await servidor.channels.fetch();
    return Promise.all(backup.dados.listar().filter(({ idServidor }) => idServidor === configuracao.idServidor)
      .map(registro => backup.situacao(registro, canais.has(registro.id))));
  }
  // Nomes de canais apagados ou privados só aparecem quando ninguém além de administradores vê o painel.
  const restrito = ({ canal, servidor }) => quemMaisVe(canal.isThread?.() ? canal.parent : canal, servidor.members.me).length === 0;
  const nomear = ({ registro, existe }, contexto) => existe ? `<#${registro.id}>`
    : restrito(contexto) ? `**${escapeMarkdown(registro.nome).slice(0, 60)}**` : 'Canal apagado (nome oculto neste chat)';
  const numeros = ({ registro, resumo }) => registro.tipo === ChannelType.GuildCategory ? 'Só a estrutura da categoria'
    : `${resumo.mensagens} mensagens · ${resumo.arquivos} anexos salvos · ${resumo.falhas} faltando · ${formatarTamanho(resumo.bytes)}`;
  const ultima = ({ registro: { captura } }) => captura?.concluidaEm ? `Última captura concluída <t:${Math.floor(captura.concluidaEm / 1000)}:R>` : 'Nenhuma captura concluída';

  const telaLista = nome => ({
    async montar(sessao, contexto) {
      const itens = (await carregar(contexto)).filter(LISTAS[nome].aceita);
      const paginas = Math.max(1, Math.ceil(itens.length / POR_PAGINA));
      sessao.pagina = Math.min(sessao.pagina, paginas - 1);
      const visiveis = itens.slice(sessao.pagina * POR_PAGINA, (sessao.pagina + 1) * POR_PAGINA);
      return { titulo: LISTAS[nome].titulo, icone: 'backup', texto: itens.length ? `${itens.length} no total. Página ${sessao.pagina + 1} de ${paginas}.` : 'Nada por aqui.',
        secoes: visiveis.map(item => `${nomear(item, contexto)} · \`${item.registro.id}\`\n${item.rotulo}\n${numeros(item)}`),
        controles: [menu('Escolha um backup', [...visiveis.map(({ registro }) => ({ acao: `ir|detalhe|${registro.id}`,
          rotulo: restrito(contexto) ? registro.nome : `Backup ${registro.id}`, descricao: `Ver detalhes · ${tiposTexto[registro.tipo]}`, icone: 'pasta' })), voltar()]),
        ...(paginas > 1 ? [botao(`pagina|${sessao.pagina - 1}`, 'Anterior', ButtonStyle.Secondary, sessao.pagina === 0),
          botao(`pagina|${sessao.pagina + 1}`, 'Próxima', ButtonStyle.Secondary, sessao.pagina === paginas - 1)] : []), botao('atualizar', 'Atualizar')] };
    },
  });
  const escolher = (titulo, texto, tipos, executar) => ({
    montar: () => ({ titulo, icone: 'backup', texto, controles: [
      seletor('escolhido', new ChannelSelectMenuBuilder().setPlaceholder('Selecione').setChannelTypes(...tipos)), menu('Outras opções', [voltar()])] }),
    acoes: { escolhido: async (sessao, { servidor, usuario, valores }) => {
      const resposta = await executar(servidor, valores[0], usuario);
      sessao.tela = 'inicio';
      return resposta;
    } },
  });

  return {
    inicio: {
      async montar(sessao, contexto) {
        const itens = await carregar(contexto);
        const total = nome => itens.filter(LISTAS[nome].aceita).length;
        const bytes = itens.reduce((soma, { resumo }) => soma + resumo.bytes, 0);
        return { titulo: 'Backups', icone: 'backup', secoes: [
          { icone: 'backup', nome: 'Canais guardados', descricao: 'Estrutura, mensagens e anexos salvos no disco do bot.', atual: `${total('ativos')} ativos · ${formatarTamanho(bytes)}` },
          { icone: 'detalhes', nome: 'Capturas', descricao: 'Históricos sendo copiados agora.', atual: `${total('andamento')} em andamento` },
          { icone: 'recuperar', nome: 'Recuperação', descricao: 'Canais apagados que podem ser recriados, com novo ID.', atual: `${total('apagados')} apagados com backup` },
          { icone: 'aviso', nome: 'Falhas', descricao: 'Anexos faltantes, históricos incompletos e recuperações para revisar.', atual: `${total('falhas')} com falhas` },
        ], controles: [menu('Selecione uma opção', [
          { acao: 'ir|canal', rotulo: 'Guardar um canal', descricao: 'Texto ou voz.', icone: 'adicionar' },
          { acao: 'ir|categoria', rotulo: 'Guardar uma categoria inteira', descricao: 'A categoria e os canais atuais dela.', icone: 'pasta_mais' },
          { acao: 'ir|ativos', rotulo: 'Ver backups ativos', icone: 'pasta' },
          { acao: 'ir|andamento', rotulo: 'Ver capturas em andamento', icone: 'tempo' },
          { acao: 'ir|apagados', rotulo: 'Ver canais apagados', descricao: 'Recriar a partir do backup.', icone: 'recuperar' },
          { acao: 'ir|falhas', rotulo: 'Ver falhas', icone: 'aviso' }, FECHAR]), botao('atualizar', 'Atualizar')] };
      },
    },
    canal: escolher('Guardar um canal', 'Qual canal quer guardar?', [ChannelType.GuildText, ChannelType.GuildVoice], backup.ativar),
    categoria: escolher('Guardar uma categoria', 'Canais criados depois não entram sozinhos.', [ChannelType.GuildCategory], backup.ativarCategoria),
    ...Object.fromEntries(Object.keys(LISTAS).map(nome => [nome, telaLista(nome)])),
    detalhe: {
      async montar(sessao, contexto) {
        const item = (await carregar(contexto)).find(({ registro }) => registro.id === sessao.parametro);
        if (!item) return { titulo: 'Backup', icone: 'backup', texto: 'Esse backup não existe mais.', controles: [menu('Outras opções', [voltar()])] };
        const { registro, existe, estado, resumo, incerto } = item;
        const incertoCanal = estado === 'pendente' && registro.pendente;
        return { titulo: 'Detalhes do backup', icone: 'backup', texto: `${nomear(item, contexto)} · \`${registro.id}\``,
          secoes: [{ icone: 'detalhes', nome: 'Situação', descricao: `${numeros(item)}\n${ultima(item)}`, atual: item.rotulo },
            ...(incertoCanal ? ['Confira no servidor se o canal foi recriado. Se houver uma cópia, apague-a antes de liberar.'] : []),
            ...(incerto ? [`Confira se a última mensagem republicada chegou em <#${registro.restauradoId}>.`] : [])],
          controles: [menu('Selecione uma ação', [
            ...(!existe && estado !== 'recuperado' && !incerto && !incertoCanal ? [{ acao: 'recuperar', rotulo: 'Recuperar', descricao: 'Recria o canal e reenvia as mensagens.', icone: 'recuperar' }] : []),
            ...(incertoCanal ? [{ acao: 'resolver|nao', rotulo: 'Já conferi: liberar nova tentativa', icone: 'destrancado' }] : []),
            ...(incerto ? [{ acao: 'resolver|sim', rotulo: 'A mensagem chegou: seguir da próxima', icone: 'online' },
              { acao: 'resolver|nao', rotulo: 'A mensagem não chegou: enviar de novo', icone: 'recuperar' }] : []),
            ...(resumo.falhas ? [{ acao: 'repetir', rotulo: 'Tentar anexos faltantes', descricao: 'Não baixa de novo o que já está salvo.', icone: 'anexo' }] : []),
            ...(existe && !registro.restauradoId && registro.tipo !== ChannelType.GuildCategory ? [{ acao: 'recapturar', rotulo: 'Copiar o histórico de novo', icone: 'tempo' }] : []),
            { acao: `ir|remover|${registro.id}`, rotulo: 'Remover backup', descricao: 'Pede confirmação.', icone: 'limpeza' }, voltar()]), botao('atualizar', 'Atualizar')] };
      },
      acoes: {
        // Pode demorar muito: segue em segundo plano e o painel mostra a situação.
        recuperar: async (sessao, { servidor, usuario, canal }) => {
          const { prefixo } = configuracao;
          backup.recuperar(servidor, sessao.parametro, usuario).then(content => canal.send({ content, allowedMentions: { parse: [] } }))
            .catch(erro => registrarErro('Falha na recuperação pedida pelo painel', erro));
          return `Recuperação iniciada. O resultado sai neste canal; acompanhe em \`${prefixo}backup\`.`;
        },
        repetir: (sessao, { servidor }) => {
          backup.repetirFaltantes(servidor, sessao.parametro).catch(erro => registrarErro('Falha ao repetir anexos', erro));
          return 'Tentando os anexos faltantes. Use Atualizar para acompanhar.';
        },
        recapturar: (sessao, { servidor }) => backup.recapturar(servidor, sessao.parametro),
        resolver: (sessao, { argumentos }) => backup.resolver(sessao.parametro, argumentos[0] === 'sim'),
      },
    },
    remover: {
      montar: sessao => ({ titulo: 'Remover backup', icone: 'aviso', texto: `Apagar o backup \`${sessao.parametro}\` do disco? As mensagens e os anexos salvos somem e não dá para desfazer.`,
        controles: [botao('confirmar', 'Remover', ButtonStyle.Danger), botao(`ir|detalhe|${sessao.parametro}`, 'Voltar')] }),
      acoes: { confirmar: async (sessao, { usuario }) => {
        const resposta = await backup.remover(sessao.parametro, usuario);
        sessao.tela = 'inicio';
        return resposta;
      } },
    },
  };
}
