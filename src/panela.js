import { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { ErroUso, lerUsuario, primeiraPalavra } from './comandos.js';
import { NOMES_ACESSOS } from './configuracao.js';
import { ESTADOS, FECHAR, menu } from './paineis.js';
import { membroAtual } from './permissoes.js';
import { iconeEmTexto } from './icones.js';

const OPCOES = {
  idCargoPd: { icone: 'coroa', descricao: 'Cargo de primeira-dama do grupo.' },
  idCargoAntiban: { icone: 'protecao', descricao: 'Só quem tem Posse consegue banir a pessoa pelo mwac.' },
  idCargoInferior: { icone: 'medalha', descricao: 'Cargo escolhido pelos donos do bot.' },
};

// m!panela: quem tem o cargo de acesso dá PD, Antiban ou o cargo inferior. A whitelist ainda decide cada cargo.
export function criarComandoPanela({ configuracao, acessos, paineis }) {
  const telas = { inicio: {
    montar: () => ({ titulo: 'Panela', icone: 'usuario', texto: 'Escolha o cargo e informe o ID da pessoa.',
      secoes: Object.entries(OPCOES).map(([campo, { icone, descricao }]) => ({ icone, nome: NOMES_ACESSOS[campo], descricao,
        atual: configuracao.acessos[campo] ? `<@&${configuracao.acessos[campo]}>` : `${ESTADOS.pendente}: sem cargo configurado` })),
      controles: [menu('Selecione o cargo', [...Object.entries(OPCOES).filter(([campo]) => configuracao.acessos[campo])
        .map(([campo, { icone, descricao }]) => ({ acao: `dar|${campo}`, rotulo: NOMES_ACESSOS[campo], descricao, icone })), FECHAR])] }),
    modais: { dar: (_, { argumentos: [campo] }) => new ModalBuilder().setTitle(NOMES_ACESSOS[campo]).addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('id').setLabel('ID da pessoa').setStyle(TextInputStyle.Short).setMaxLength(30))) },
    acoes: { dar: async (_, { argumentos: [campo], campo: ler, servidor, usuario, interacao }) => {
      const idAlvo = lerUsuario(ler('id'));
      if (!idAlvo || !Object.hasOwn(OPCOES, campo)) return `${iconeEmTexto('aviso')}Informe o ID da pessoa, só com números.`;
      return acessos.atribuir({ servidor, idAutor: usuario.id, idAlvo, idCargo: configuracao.acessos[campo], recurso: 'Painel de panela', origem: interacao.id });
    } },
  } };
  const autorizar = async (servidor, id) => configuracao.ehDono(servidor, id)
    || (await membroAtual(servidor, id)).roles.cache.has(configuracao.acessos.idCargoPanela);
  return comando => paineis.abrir({ comando, telas, autorizar, recusa: 'Você precisa do cargo de acesso à panela para' });
}

// m!addinfluencer: a equipe autorizada é quem tem o cargo de influenciadora na whitelist.
export function criarComandoInfluencer({ configuracao, acessos }) {
  return async comando => {
    const idAlvo = lerUsuario(primeiraPalavra(comando.texto)[0]);
    if (!idAlvo) throw new ErroUso('Mencione a pessoa ou informe o ID.');
    await comando.responder(await acessos.atribuir({ servidor: comando.guild, idAutor: comando.user.id, idAlvo,
      idCargo: configuracao.idCargoInstagram, recurso: 'Influenciadora', origem: comando.id }));
  };
}
