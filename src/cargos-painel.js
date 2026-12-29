import { ActionRowBuilder, ChannelSelectMenuBuilder, ChannelType, FileUploadBuilder, LabelBuilder, MentionableSelectMenuBuilder, ModalBuilder,
  RoleSelectMenuBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { temModelo } from './barrinhas.js';
import { duracaoTexto } from './blacklist.js';
import { NOMES_ACESSOS, NOMES_BARRINHAS } from './configuracao.js';
import { ESTADOS, menu, seletor, voltar } from './paineis.js';
import { problemaCargo } from './permissoes.js';
import { iconeEmTexto } from './icones.js';

const DADOS_PELO_BOT = ['idCargoPd', 'idCargoAntiban', 'idCargoInferior'];
const alternarItem = (lista, id) => lista.includes(id) ? lista.filter(item => item !== id) : [...lista, id];
const listarCargos = ids => ids.slice(0, 15).map(id => `<@&${id}>`).join(', ') + (ids.length > 15 ? ` e mais ${ids.length - 15}` : '');

// Telas de m!config sobre cargos, blacklist, call e barrinhas.
export function criarTelasCargos({ configuracao, acessos, barrinhas }) {
  const salvar = (campos, { usuario }) => { configuracao.alterar(campos, { idAutor: usuario.id }); return `${iconeEmTexto('online')}Salvo.`; };
  // Autorizações e política de blacklist: nem administradores nem Posse, para ninguém ampliar o próprio poder.
  const ehDono = ({ servidor, usuario }) => configuracao.ehDono(servidor, usuario.id);
  const soDono = executar => (sessao, contexto) => ehDono(contexto) ? executar(sessao, contexto) : `${iconeEmTexto('aviso')}Só os donos do bot podem mudar isto.`;
  const soParaDono = montar => (sessao, contexto) => ehDono(contexto) ? montar(sessao, contexto)
    : { titulo: 'Acesso restrito', icone: 'aviso', texto: 'Só os donos do bot veem e mudam esta parte.', controles: [menu('Outras opções', [voltar()])] };

  // Outro uso do mesmo cargo que tornaria a escolha perigosa ou contraditória, ou null. Automático e influenciadora podem coincidir.
  function conflito(id, uso) {
    const usos = [['cargo automático', configuracao.salvas().idCargoMembro === id], ['cargo de call', configuracao.call.cargos.includes(id)], ['influenciadora', configuracao.idCargoInstagram === id]];
    const outro = acessos.nomeReservado(id) ?? usos.find(([nome, usado]) => usado && nome !== uso && [nome, uso].some(item => !['cargo automático', 'influenciadora'].includes(item)))?.[0];
    return outro ? `esse cargo já é usado como ${outro}` : null;
  }
  const resumo = {
    acessos: () => {
      const faltam = Object.entries(NOMES_ACESSOS).filter(([campo]) => !configuracao.acessos[campo]).length;
      const total = Object.keys(configuracao.acessos.whitelist).length;
      return `${faltam ? `${ESTADOS.pendente}: ${faltam} cargos por escolher` : ESTADOS.ativado} · ${total} na whitelist`;
    },
    blacklist: () => {
      const { minutos, depois, gatilhos } = configuracao.blacklist;
      return `${minutos.map(duracaoTexto).join(' → ')} · depois: ${depois === 'repetir' ? 'repete a última' : 'espera decisão'} · automática: ${Object.values(gatilhos).some(Boolean) ? 'sim' : 'não'}`;
    },
    call: () => {
      const { ativo, cargos, canais } = configuracao.call;
      return !ativo ? ESTADOS.desativado : !cargos.length ? `${ESTADOS.pendente}: escolha os cargos` : `${ESTADOS.ativado} · ${cargos.length} cargos · ${canais.length ? `${canais.length} canais` : 'qualquer call'}`;
    },
    barrinha: nome => {
      const { ativo, idCanal, arquivo } = configuracao.barrinhas[nome];
      const faltam = [!idCanal && 'o canal', !arquivo && 'a imagem', !temModelo(nome) && 'o modelo da postagem'].filter(Boolean);
      return !ativo && !idCanal && !arquivo ? ESTADOS.desativado : faltam.length ? `${ESTADOS.pendente}: falta ${faltam.join(' e ')}` : `${ativo ? ESTADOS.ativado : ESTADOS.desativado} · <#${idCanal}>`;
    },
  };

  const telas = {
    acessos: { montar: soParaDono(() => ({ titulo: 'Posse, panela e whitelist', icone: 'chave',
      secoes: [Object.entries(NOMES_ACESSOS).map(([campo, nome]) => `**${nome}:** ${configuracao.acessos[campo] ? `<@&${configuracao.acessos[campo]}>` : ESTADOS.pendente}`).join('\n'),
        { icone: 'detalhes', nome: 'Whitelist', descricao: 'Cada responsável só dá os cargos liberados para ele. Ter Posse ou o acesso à panela não basta.', atual: `${Object.keys(configuracao.acessos.whitelist).length} responsáveis` }],
      controles: [menu('Selecione uma opção', [...Object.entries(NOMES_ACESSOS).map(([campo, rotulo]) => ({ acao: `ir|acesso|${campo}`, rotulo, icone: 'medalha' })),
        { acao: 'ir|whitelist', rotulo: 'Whitelist', icone: 'detalhes' }, voltar()])] })) },
    acesso: {
      montar: soParaDono(({ parametro }) => ({ titulo: NOMES_ACESSOS[parametro], icone: 'medalha', texto: 'Escolha o cargo.',
        secoes: [{ icone: 'detalhes', nome: 'Cargo', atual: configuracao.acessos[parametro] ? `<@&${configuracao.acessos[parametro]}>` : ESTADOS.pendente }],
        controles: [seletor('cargo', new RoleSelectMenuBuilder().setPlaceholder('Escolha o cargo')), menu('Outras opções', [
          ...(configuracao.acessos[parametro] ? [{ acao: 'retirar', rotulo: 'Retirar o cargo', icone: 'limpeza' }] : []), voltar('acessos')])] })),
      acoes: {
        cargo: soDono(async ({ parametro }, contexto) => {
          const { servidor, valores: [id] } = contexto;
          if (configuracao.acessos[parametro] === id) return `${iconeEmTexto('online')}Já é esse cargo.`;
          const cargo = await servidor.roles.fetch(id);
          const problema = conflito(id) ?? (DADOS_PELO_BOT.includes(parametro) ? problemaCargo(cargo, servidor, await servidor.members.fetchMe({ force: true }))
            : !cargo || id === servidor.id ? 'escolha um cargo deste servidor, diferente de @everyone' : null);
          return problema ? `${iconeEmTexto('aviso')}Não salvei: ${problema}.` : salvar({ [`acessos.${parametro}`]: id }, contexto);
        }),
        retirar: soDono(({ parametro }, contexto) => salvar({ [`acessos.${parametro}`]: null }, contexto)),
      },
    },
    whitelist: {
      montar: soParaDono((_, { servidor }) => {
        const itens = Object.entries(configuracao.acessos.whitelist);
        return { titulo: 'Whitelist', icone: 'detalhes', texto: 'Escolha um cargo ou uma pessoa responsável para definir o que pode dar.',
          secoes: itens.length ? itens.slice(0, 15).map(([id, cargos]) => `${servidor.roles.cache.has(id) ? `<@&${id}>` : `<@${id}>`} pode dar: ${listarCargos(cargos.slice(0, 5))}${cargos.length > 5 ? '…' : ''}`) : ['Ninguém ainda. Só os donos do bot conseguem dar cargos.'],
          controles: [seletor('responsavel', new MentionableSelectMenuBuilder().setPlaceholder('Cargo ou pessoa responsável')), menu('Outras opções', [voltar('acessos')])] };
      }),
      acoes: { responsavel: soDono((sessao, { servidor, valores: [id] }) => {
        if (id === servidor.id) return `${iconeEmTexto('aviso')}@everyone não pode ser responsável.`;
        Object.assign(sessao, { tela: 'whitelistCargos', parametro: id });
      }) },
    },
    whitelistCargos: {
      montar: soParaDono(({ parametro }, { servidor }) => {
        const cargos = configuracao.acessos.whitelist[parametro] ?? [];
        return { titulo: 'Whitelist', icone: 'detalhes', texto: `O que ${servidor.roles.cache.has(parametro) ? `<@&${parametro}>` : `<@${parametro}>`} pode dar. Escolher acrescenta; escolher de novo tira.`,
          secoes: [{ icone: 'usuario', nome: 'Cargos liberados', atual: listarCargos(cargos) || 'nenhum' }],
          controles: [seletor('cargo', new RoleSelectMenuBuilder().setPlaceholder('Cargo que pode dar')), menu('Outras opções', [
            ...(cargos.length ? [{ acao: 'limpar', rotulo: 'Tirar tudo', icone: 'limpeza' }] : []), voltar('whitelist')])] };
      }),
      acoes: {
        cargo: soDono(async ({ parametro }, contexto) => {
          const { servidor, valores: [id] } = contexto;
          const { whitelist, idCargoPosse, idCargoPanela } = configuracao.acessos;
          const atuais = whitelist[parametro] ?? [];
          if (!atuais.includes(id)) {
            const problema = [idCargoPosse, idCargoPanela, parametro, ...Object.keys(whitelist)].includes(id) ? 'esse cargo dá poder no mwac, então só um dono do bot pode dar'
              : problemaCargo(await servidor.roles.fetch(id), servidor, await servidor.members.fetchMe({ force: true }));
            if (problema) return `${iconeEmTexto('aviso')}Não salvei: ${problema}.`;
          }
          const { [parametro]: _, ...resto } = whitelist;
          const cargos = alternarItem(atuais, id);
          return salvar({ 'acessos.whitelist': cargos.length ? { ...resto, [parametro]: cargos } : resto }, contexto);
        }),
        limpar: soDono(({ parametro }, contexto) => {
          const { [parametro]: _, ...resto } = configuracao.acessos.whitelist;
          return salvar({ 'acessos.whitelist': resto }, contexto);
        }),
      },
    },
    blacklist: {
      montar: () => {
        const { minutos, depois, externos, gatilhos } = configuracao.blacklist;
        return { titulo: 'Blacklist de cargos', icone: 'desativado', texto: `Para aplicar ou rever, use \`${configuracao.prefixo}bl\`. Só os donos do bot mudam as regras.`, secoes: [
          { icone: 'tempo', nome: 'Durações', descricao: 'Uma para cada ocorrência, em ordem.', atual: minutos.map(duracaoTexto).join(' → ') },
          { icone: 'detalhes', nome: 'Quando a lista acaba', atual: depois === 'repetir' ? 'repete a última duração' : 'registra, não aplica e espera a decisão de um dono do bot' },
          { icone: 'aviso', nome: 'Cargo dado por fora durante a blacklist', atual: externos === 'remover' ? 'tira uma vez e avisa' : 'só avisa' },
          { icone: 'moderacao', nome: 'Aplicar sozinha', descricao: 'Quando alguém tenta passar da própria autorização no mwac. Erro de digitação não conta.',
            atual: `cargo fora da whitelist: ${gatilhos.cargo ? 'sim' : 'não'} · ban sem autorização: ${gatilhos.ban ? 'sim' : 'não'}` },
        ], controles: [menu('Selecione uma opção', [
          { acao: 'minutos', rotulo: 'Mudar durações', icone: 'tempo' },
          { acao: 'depois', rotulo: depois === 'repetir' ? 'No fim da lista: esperar decisão' : 'No fim da lista: repetir a última', icone: 'recuperar' },
          { acao: 'externos', rotulo: externos === 'remover' ? 'Cargo dado por fora: só avisar' : 'Cargo dado por fora: tirar', icone: 'olho' },
          { acao: 'gatilho|cargo', rotulo: `${gatilhos.cargo ? 'Desligar' : 'Ligar'}: cargo fora da whitelist`, icone: 'medalha' },
          { acao: 'gatilho|ban', rotulo: `${gatilhos.ban ? 'Desligar' : 'Ligar'}: ban sem autorização`, icone: 'moderacao' }, voltar()])] };
      },
      modais: { minutos: () => new ModalBuilder().setTitle('Durações da blacklist').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('minutos')
        .setLabel('Minutos, separados por vírgula').setStyle(TextInputStyle.Short).setMaxLength(80).setValue(configuracao.blacklist.minutos.join(', ')))) },
      acoes: {
        minutos: soDono((_, contexto) => {
          const partes = contexto.campo('minutos').split(',').map(parte => parte.trim());
          if (partes.length > 10 || !partes.every(parte => /^\d{1,5}$/.test(parte) && Number(parte) >= 1 && Number(parte) <= 43_200)) return `${iconeEmTexto('aviso')}Use de 1 a 10 números, de 1 a 43200 minutos.`;
          return salvar({ 'blacklist.minutos': partes.map(Number) }, contexto);
        }),
        depois: soDono((_, contexto) => salvar({ 'blacklist.depois': configuracao.blacklist.depois === 'repetir' ? 'decidir' : 'repetir' }, contexto)),
        externos: soDono((_, contexto) => salvar({ 'blacklist.externos': configuracao.blacklist.externos === 'remover' ? 'avisar' : 'remover' }, contexto)),
        gatilho: soDono((_, contexto) => { const [nome] = contexto.argumentos; return salvar({ [`blacklist.gatilhos.${nome}`]: !configuracao.blacklist.gatilhos[nome] }, contexto); }),
      },
    },
    call: {
      montar: () => {
        const { ativo, cargos, canais } = configuracao.call;
        return { titulo: 'Cargos de call', icone: 'entrada_call', texto: 'Escolher acrescenta; escolher de novo tira.', secoes: [
          { icone: 'usuario', nome: 'Cargos', descricao: 'Entram quando a pessoa entra em call e saem quando ela sai.', atual: `${ativo ? ESTADOS.ativado : ESTADOS.desativado} · ${listarCargos(cargos) || 'nenhum'}` },
          { icone: 'entrada_call', nome: 'Canais', atual: canais.length ? canais.slice(0, 15).map(id => `<#${id}>`).join(', ') : 'qualquer call' },
        ], controles: [seletor('cargo', new RoleSelectMenuBuilder().setPlaceholder('Cargo de call')),
          seletor('canal', new ChannelSelectMenuBuilder().setPlaceholder('Limitar a estes canais').setChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)),
          menu('Outras opções', [{ acao: 'alternar', rotulo: ativo ? 'Desativar' : 'Ativar', icone: ativo ? 'desativado' : 'online' },
            ...(canais.length ? [{ acao: 'todos', rotulo: 'Valer em qualquer call', icone: 'som' }] : []), voltar()])] };
      },
      acoes: {
        alternar: (_, contexto) => salvar({ 'call.ativo': !configuracao.call.ativo }, contexto),
        todos: (_, contexto) => salvar({ 'call.canais': [] }, contexto),
        canal: (_, contexto) => salvar({ 'call.canais': alternarItem(configuracao.call.canais, contexto.valores[0]) }, contexto),
        cargo: async (_, contexto) => {
          const { servidor, valores: [id] } = contexto;
          const problema = configuracao.call.cargos.includes(id) ? null : conflito(id, 'cargo de call')
            ?? problemaCargo(await servidor.roles.fetch(id), servidor, await servidor.members.fetchMe({ force: true }));
          return problema ? `${iconeEmTexto('aviso')}Não salvei: ${problema}.` : salvar({ 'call.cargos': alternarItem(configuracao.call.cargos, id) }, contexto);
        },
      },
    },
    barrinha: {
      montar: ({ parametro }) => {
        const { ativo, idCanal, arquivo } = configuracao.barrinhas[parametro];
        return { titulo: NOMES_BARRINHAS[parametro], icone: 'imagem',
          texto: parametro === 'icons' ? 'Cada mensagem com nove imagens recebe uma barrinha depois.' : 'O modelo da postagem ainda não foi definido, então nenhuma barrinha sai por enquanto.',
          secoes: [{ icone: 'detalhes', nome: 'Barrinha', descricao: `Canal: ${idCanal ? `<#${idCanal}>` : 'nenhum'}\nImagem: ${arquivo ? 'salva' : 'nenhuma'}`, atual: resumo.barrinha(parametro) }],
          controles: [seletor('canal', new ChannelSelectMenuBuilder().setPlaceholder('Canal das postagens').setChannelTypes(ChannelType.GuildText)), menu('Outras opções', [
            { acao: 'arquivo', rotulo: arquivo ? 'Trocar a imagem ou o GIF' : 'Enviar a imagem ou o GIF', icone: 'imagem' },
            { acao: 'alternar', rotulo: ativo ? 'Desativar' : 'Ativar', icone: ativo ? 'desativado' : 'online' },
            ...(idCanal || arquivo ? [{ acao: 'remover', rotulo: 'Remover a configuração', icone: 'limpeza' }] : []), voltar()])] };
      },
      modais: { arquivo: ({ parametro }) => new ModalBuilder().setTitle(`Barrinha de ${NOMES_BARRINHAS[parametro]}`).addLabelComponents(new LabelBuilder()
        .setLabel('Imagem ou GIF, até 10 MB').setFileUploadComponent(new FileUploadBuilder().setCustomId('arquivo').setMaxValues(1))) },
      acoes: {
        canal: async ({ parametro }, contexto) => {
          const [id] = contexto.valores;
          const outro = Object.keys(NOMES_BARRINHAS).find(nome => nome !== parametro && configuracao.barrinhas[nome].idCanal === id);
          const problema = outro ? `esse canal já é o de ${NOMES_BARRINHAS[outro]}` : await barrinhas.problemaCanal(contexto.servidor, id);
          return problema ? `${iconeEmTexto('aviso')}Não salvei: ${problema}.` : salvar({ [`barrinhas.${parametro}.idCanal`]: id }, contexto);
        },
        arquivo: ({ parametro }, { interacao, usuario }) => barrinhas.trocarArquivo(parametro, interacao.fields.getUploadedFiles('arquivo')?.first(), { idAutor: usuario.id, id: interacao.id }),
        alternar: ({ parametro }, contexto) => {
          const { ativo, idCanal, arquivo } = configuracao.barrinhas[parametro];
          return !ativo && (!idCanal || !arquivo) ? `${iconeEmTexto('aviso')}Escolha antes o canal e a imagem.` : salvar({ [`barrinhas.${parametro}.ativo`]: !ativo }, contexto);
        },
        remover: ({ parametro }, { usuario }) => barrinhas.remover(parametro, usuario.id),
      },
    },
  };
  return { telas, resumo, conflito };
}
