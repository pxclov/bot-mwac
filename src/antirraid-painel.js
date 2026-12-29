import { ActionRowBuilder, ChannelSelectMenuBuilder, ChannelType, ModalBuilder, RoleSelectMenuBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder } from 'discord.js';
import { NOMES_MODULOS } from './antirraid.js';
import { LIMITES_ANTIRRAID } from './configuracao.js';
import { ESTADOS, FECHAR, menu, seletor, voltar } from './paineis.js';
import { quemMaisVe } from './privacidade.js';
import { iconeEmTexto } from './icones.js';

const DESCRICOES = {
  entradas: 'Muita gente entrando no servidor em pouco tempo.', flood: 'Uma pessoa mandando mensagens demais.',
  repeticao: 'A mesma pessoa repetindo o mesmo texto.', mencoes: 'Uma pessoa marcando gente ou cargos demais.',
};
const EXCECOES = { canais: 'Canais', cargos: 'Cargos', usuarios: 'Usuários' };
const ACOES = { alertar: 'somente alertar', quarentena: 'quarentena' };
const entrada = (id, rotulo, valor) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(rotulo)
  .setStyle(TextInputStyle.Short).setMaxLength(6).setValue(String(valor)));

// Telas usadas tanto por m!raid quanto por m!config. "raiz" é a tela inicial do antirraid em cada painel.
export function criarTelasAntirraid({ configuracao, antirraid, raiz = 'inicio', sair = FECHAR }) {
  const salvar = (campos, usuario) => { configuracao.alterar(campos, { idAutor: usuario.id }); return `${iconeEmTexto('online')}Salvo.`; };
  const descreverModulo = ({ ativo, limite, janela, acao }) => `${ativo ? ESTADOS.ativado : ESTADOS.desativado} · ${limite} em ${janela} s · ${ACOES[acao]}`;
  const lerInteiro = (texto, [minimo, maximo]) => /^\d+$/.test(texto) && Number(texto) >= minimo && Number(texto) <= maximo ? Number(texto) : null;

  return {
    [raiz]: {
      async montar(_, { servidor }) {
        const { modulos, excecoes, quarentenaMinutos } = configuracao.antirraid;
        const { protecao, quantidade, problema } = await antirraid.descrever(servidor);
        const semLog = !configuracao.idsCanaisLogs.antirraid;
        return { titulo: 'Antirraid', icone: 'protecao', secoes: [
          { icone: 'aviso', nome: 'Proteção', descricao: `Situação do modo de proteção.${semLog ? `\n${iconeEmTexto('pendente')}Pendente: sem canal de logs do antirraid, os alertas não aparecem.` : ''}${problema ? `\n${iconeEmTexto('aviso')}A quarentena não funciona: ${problema}.` : ''}`,
            atual: `${protecao} · ${quantidade} em quarentena` },
          ...Object.entries(modulos).map(([nome, modulo]) => ({ icone: nome === 'entradas' ? 'entrada' : 'detalhes', nome: NOMES_MODULOS[nome], descricao: DESCRICOES[nome], atual: descreverModulo(modulo) })),
          { icone: 'usuario', nome: 'Quarentena e exceções', descricao: 'A quarentena impede falar, reagir e entrar em call. Não esconde canais.',
            atual: `${quarentenaMinutos} min · exceções: ${Object.entries(EXCECOES).map(([tipo, rotulo]) => `${excecoes[tipo].length} ${rotulo.toLowerCase()}`).join(', ')}` },
        ], controles: [menu('Selecione um módulo ou uma ação', [
          ...Object.entries(NOMES_MODULOS).map(([nome, rotulo]) => ({ acao: `ir|raidModulo|${nome}`, rotulo, descricao: DESCRICOES[nome], icone: 'protecao' })),
          { acao: 'duracao', rotulo: 'Duração da quarentena', icone: 'tempo' },
          { acao: 'ir|raidExcecoes', rotulo: 'Exceções', descricao: 'Canais, cargos e usuários ignorados.', icone: 'olho_cortado' },
          { acao: 'ligar', rotulo: 'Ativar proteção agora', icone: 'aviso' },
          { acao: 'desligar', rotulo: 'Encerrar proteção', descricao: 'Desfaz só o que o antirraid aplicou.', icone: 'destrancado' }, sair])] };
      },
      modais: { duracao: () => new ModalBuilder().setTitle('Duração da quarentena')
        .addComponents(entrada('minutos', 'Minutos (1 a 10080)', configuracao.antirraid.quarentenaMinutos)) },
      acoes: {
        duracao: (_, { campo, usuario }) => {
          const minutos = lerInteiro(campo('minutos'), LIMITES_ANTIRRAID.quarentenaMinutos);
          return minutos === null ? `${iconeEmTexto('aviso')}Use um número de 1 a 10080.` : salvar({ 'antirraid.quarentenaMinutos': minutos }, usuario);
        },
        ligar: (_, { servidor, usuario }) => antirraid.ativar(servidor, usuario),
        desligar: (_, { servidor, usuario }) => antirraid.desativar(servidor, usuario),
      },
    },
    raidModulo: {
      montar({ parametro }) {
        const modulo = configuracao.antirraid.modulos[parametro];
        return { titulo: NOMES_MODULOS[parametro], icone: 'protecao', texto: DESCRICOES[parametro],
          secoes: [{ icone: 'detalhes', nome: 'Regra', descricao: 'Conta dentro da janela e age ao chegar no limite.', atual: descreverModulo(modulo) }],
          controles: [menu('Selecione uma opção', [
            { acao: 'alternar', rotulo: modulo.ativo ? 'Desativar' : 'Ativar', icone: modulo.ativo ? 'desativado' : 'online' },
            { acao: 'limites', rotulo: 'Mudar limite e janela', icone: 'editar' },
            modulo.acao === 'alertar' ? { acao: 'acao|quarentena', rotulo: 'Passar a aplicar quarentena', descricao: 'Castigo temporário e reversível.', icone: 'trancado' }
              : { acao: 'acao|alertar', rotulo: 'Voltar a somente alertar', icone: 'sino' }, voltar(raiz)])] };
      },
      modais: { limites: ({ parametro }) => {
        const { limite, janela } = configuracao.antirraid.modulos[parametro];
        return new ModalBuilder().setTitle(NOMES_MODULOS[parametro]).addComponents(entrada('limite', 'Limite (2 a 200)', limite), entrada('janela', 'Janela em segundos (2 a 600)', janela));
      } },
      acoes: {
        alternar: ({ parametro }, { usuario }) => salvar({ [`antirraid.modulos.${parametro}.ativo`]: !configuracao.antirraid.modulos[parametro].ativo }, usuario),
        limites: ({ parametro }, { campo, usuario }) => {
          const limite = lerInteiro(campo('limite'), LIMITES_ANTIRRAID.limite);
          const janela = lerInteiro(campo('janela'), LIMITES_ANTIRRAID.janela);
          if (limite === null || janela === null) return `${iconeEmTexto('aviso')}Use limite de 2 a 200 e janela de 2 a 600 segundos.`;
          return salvar({ [`antirraid.modulos.${parametro}.limite`]: limite, [`antirraid.modulos.${parametro}.janela`]: janela }, usuario);
        },
        acao: async ({ parametro }, { argumentos: [acao], servidor, usuario }) => {
          const problema = acao === 'quarentena' ? await antirraid.problemaQuarentena(servidor) : null;
          return problema ? `${iconeEmTexto('aviso')}Não mudei: ${problema}.` : salvar({ [`antirraid.modulos.${parametro}.acao`]: acao }, usuario);
        },
      },
    },
    raidExcecoes: {
      montar(_, { canal, servidor }) {
        const { excecoes } = configuracao.antirraid;
        // Num chat aberto, a lista mostraria a um invasor por onde passar.
        const restrito = quemMaisVe(canal.isThread?.() ? canal.parent : canal, servidor.members.me).length === 0;
        const mencionar = { canais: id => `<#${id}>`, cargos: id => `<@&${id}>`, usuarios: id => `<@${id}>` };
        const construtores = {
          canais: new ChannelSelectMenuBuilder().setChannelTypes(ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildAnnouncement, ChannelType.GuildForum),
          cargos: new RoleSelectMenuBuilder(), usuarios: new UserSelectMenuBuilder() };
        return { titulo: 'Exceções do antirraid', icone: 'olho_cortado', texto: 'Escolher um item acrescenta; escolher de novo remove.',
          secoes: [{ icone: 'detalhes', nome: 'Ignorados pelas detecções de mensagens', descricao: Object.entries(EXCECOES).map(([tipo, rotulo]) =>
            `**${rotulo}:** ${!excecoes[tipo].length ? 'nenhum' : restrito ? excecoes[tipo].slice(0, 15).map(mencionar[tipo]).join(', ') : `${excecoes[tipo].length} (abra num canal só de administradores para ver)`}`).join('\n') }],
          controles: [...Object.entries(EXCECOES).map(([tipo, rotulo]) => seletor(`excecao${tipo}`, construtores[tipo].setPlaceholder(rotulo))),
            menu('Outras opções', [{ acao: 'limparExcecoes', rotulo: 'Remover todas', icone: 'limpeza' }, voltar(raiz)])] };
      },
      acoes: {
        ...Object.fromEntries(Object.keys(EXCECOES).map(tipo => [`excecao${tipo}`, (_, { valores: [id], usuario }) => {
          const atuais = configuracao.antirraid.excecoes[tipo];
          return salvar({ [`antirraid.excecoes.${tipo}`]: atuais.includes(id) ? atuais.filter(item => item !== id) : [...atuais, id] }, usuario);
        }])),
        limparExcecoes: (_, { usuario }) => salvar(Object.fromEntries(Object.keys(EXCECOES).map(tipo => [`antirraid.excecoes.${tipo}`, []])), usuario),
      },
    },
  };
}
