import { ActionRowBuilder, ChannelSelectMenuBuilder, ChannelType, ModalBuilder, RoleSelectMenuBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { prefixoValido } from './ambiente.js';
import { criarTelasAntirraid } from './antirraid-painel.js';
import { criarTelasCargos } from './cargos-painel.js';
import { NOMES_BARRINHAS, NOMES_CATEGORIAS, NOMES_RECURSOS } from './configuracao.js';
import { ESTADOS, FECHAR, menu, seletor, voltar } from './paineis.js';
import { problemaCargo, problemaInstagram } from './permissoes.js';
import { listarNoDiscord } from './privacidade.js';
import { iconeEmTexto } from './icones.js';

export function criarTelasConfig({ configuracao, estadoLogs, antirraid, acessos, barrinhas }) {
  const telasCargos = criarTelasCargos({ configuracao, acessos, barrinhas });
  const salvar = (campos, { usuario }) => { configuracao.alterar(campos, { idAutor: usuario.id }); return `${iconeEmTexto('online')}Salvo.`; };
  const alternar = nome => (_, contexto) => salvar({ [`recursos.${nome}`]: !configuracao.recursos[nome] }, contexto);
  const opcaoAlternar = (nome, acao = 'alternar') => ({ acao, rotulo: `${configuracao.recursos[nome] ? 'Desativar' : 'Ativar'}: ${NOMES_RECURSOS[nome]}`, icone: configuracao.recursos[nome] ? 'desativado' : 'online' });
  const canaisTexto = dica => new ChannelSelectMenuBuilder().setPlaceholder(dica).setChannelTypes(ChannelType.GuildText);

  async function estadoCargo(servidor) {
    const { idCargoMembro } = configuracao.salvas();
    if (!configuracao.recursos.cargoAutomatico) return ESTADOS.desativado;
    if (!idCargoMembro) return `${ESTADOS.pendente}: escolha o cargo`;
    const problema = problemaCargo(await servidor.roles.fetch(idCargoMembro), servidor, servidor.members.me);
    return problema ? `${ESTADOS.erro}: ${problema}` : `${ESTADOS.ativado} · <@&${idCargoMembro}>`;
  }
  async function estadoInstagram(servidor) {
    const { idCanalInstagram, idCargoInstagram } = configuracao.salvas();
    if (!configuracao.recursos.instagram) return ESTADOS.desativado;
    const faltam = [!idCanalInstagram && 'o canal', !idCargoInstagram && 'o cargo'].filter(Boolean);
    if (faltam.length) return `${ESTADOS.pendente}: escolha ${faltam.join(' e ')}`;
    const problema = await problemaInstagram(servidor, idCanalInstagram, servidor.members.me)
      ?? (servidor.roles.cache.has(idCargoInstagram) ? null : 'o cargo não existe mais');
    return problema ? `${ESTADOS.erro}: ${problema}` : `${ESTADOS.ativado} · <#${idCanalInstagram}> · <@&${idCargoInstagram}>`;
  }
  function estadoDestino(categoria) {
    const id = configuracao.canais[categoria];
    if (!configuracao.categoriaAtiva(categoria)) return ESTADOS.desativado;
    if (!id) return `${ESTADOS.pendente}: sem canal`;
    const { estado, quem, motivo } = estadoLogs.situacao(id);
    if (estado === 'seguro') return `${iconeEmTexto('online')}<#${id}>`;
    if (estado === 'pendente') return `${iconeEmTexto('pendente')}<#${id}>: conferindo a privacidade`;
    return `${iconeEmTexto('aviso')}<#${id}>: ${quem?.length ? `visível para ${listarNoDiscord(quem)}` : motivo}`;
  }

  return {
    inicio: {
      async montar(_, { servidor }) {
        const { protecao } = await antirraid.descrever(servidor);
        const estados = Object.keys(NOMES_CATEGORIAS).filter(configuracao.categoriaAtiva).map(categoria => configuracao.canais[categoria] && estadoLogs.situacao(configuracao.canais[categoria]).estado);
        const liberados = estados.filter(estado => estado === 'seguro').length;
        const recusados = estados.filter(estado => estado === 'inseguro').length;
        return { titulo: 'Configuração do mwac', icone: 'detalhes', secoes: [
          { icone: 'editar', nome: 'Prefixo', descricao: 'O que vem antes de cada comando.', atual: `\`${configuracao.prefixo}\`` },
          { icone: 'detalhes', nome: 'Logs', descricao: 'Um canal para cada assunto, visível só para administradores.',
            atual: !configuracao.recursos.logs ? ESTADOS.desativado : `${recusados ? ESTADOS.erro : liberados ? ESTADOS.ativado : ESTADOS.pendente} · ${liberados} liberados · ${recusados} recusados · ${estados.filter(estado => !estado).length} sem canal` },
          { icone: 'usuario', nome: 'Cargo automático', descricao: 'Dado a quem entra no servidor.', atual: await estadoCargo(servidor) },
          { icone: 'chave', nome: 'Posse, panela e whitelist', descricao: 'Quem pode dar cada cargo. Só o dono do servidor muda.', atual: telasCargos.resumo.acessos() },
          { icone: 'desativado', nome: 'Blacklist de cargos', descricao: 'Durações e gatilhos. Só o dono do servidor muda.', atual: telasCargos.resumo.blacklist() },
          { icone: 'entrada_call', nome: 'Cargos de call', descricao: 'Aparecem enquanto a pessoa está em call.', atual: telasCargos.resumo.call() },
          ...Object.keys(NOMES_BARRINHAS).map(nome => ({ icone: 'imagem', nome: NOMES_BARRINHAS[nome], descricao: 'Barrinha depois de cada postagem.', atual: telasCargos.resumo.barrinha(nome) })),
          { icone: 'instagram', nome: 'Instagram', descricao: 'Canal das postagens e cargo de influenciadora.', atual: await estadoInstagram(servidor) },
          { icone: 'protecao', nome: 'Antirraid', descricao: 'Detecção de entradas em massa, flood, repetição e menções.', atual: `Proteção ${protecao}` },
          { icone: 'aviso', nome: 'Falar pelo bot', descricao: 'As pessoas autorizadas são definidas pelo dono, só na hospedagem.', atual: configuracao.idsFalar.size ? ESTADOS.ativado : `${ESTADOS.pendente}: ninguém autorizado` },
        ], controles: [menu('Selecione o que quer configurar', [
          { acao: 'prefixo', rotulo: 'Prefixo', icone: 'editar' }, { acao: 'ir|logs', rotulo: 'Logs', icone: 'detalhes' }, { acao: 'ir|cargo', rotulo: 'Cargo automático', icone: 'usuario' },
          { acao: 'ir|instagram', rotulo: 'Instagram', icone: 'instagram' }, { acao: 'ir|acessos', rotulo: 'Posse, panela e whitelist', icone: 'chave' }, { acao: 'ir|blacklist', rotulo: 'Blacklist de cargos', icone: 'desativado' },
          { acao: 'ir|call', rotulo: 'Cargos de call', icone: 'entrada_call' }, ...Object.entries(NOMES_BARRINHAS).map(([nome, rotulo]) => ({ acao: `ir|barrinha|${nome}`, rotulo, icone: 'imagem' })),
          { acao: 'ir|raid', rotulo: 'Antirraid', icone: 'protecao' }, FECHAR])] };
      },
      modais: { prefixo: () => new ModalBuilder().setTitle('Prefixo').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
        .setCustomId('prefixo').setLabel('De 1 a 5 caracteres, sem espaços').setStyle(TextInputStyle.Short).setMaxLength(5).setValue(configuracao.prefixo))) },
      acoes: { prefixo: (_, contexto) => {
        const prefixo = contexto.campo('prefixo');
        return prefixoValido(prefixo) ? salvar({ prefixo }, contexto) : `${iconeEmTexto('aviso')}Use de 1 a 5 caracteres, sem espaços nem símbolos de formatação.`;
      } },
    },
    logs: {
      montar: () => ({ titulo: 'Logs', icone: 'detalhes', texto: 'Escolha um assunto para definir o canal.',
        secoes: [Object.entries(NOMES_CATEGORIAS).map(([categoria, nome]) => `**${nome}:** ${estadoDestino(categoria).slice(0, 180)}`).join('\n')],
        controles: [menu('Selecione um assunto', Object.entries(NOMES_CATEGORIAS).map(([categoria, rotulo]) => ({ acao: `ir|destino|${categoria}`, rotulo, icone: 'detalhes' }))),
          menu('Outras opções', [opcaoAlternar('logs', 'alternarLogs'), opcaoAlternar('logsVoz', 'alternarVoz'), opcaoAlternar('logsLimpeza', 'alternarLimpeza'), voltar()])] }),
      acoes: Object.fromEntries([['alternarLogs', 'logs'], ['alternarVoz', 'logsVoz'], ['alternarLimpeza', 'logsLimpeza']]
        .map(([acao, nome]) => [acao, async (_, contexto) => { const aviso = alternar(nome)(_, contexto); await estadoLogs.validarPendentes(); return aviso; }])),
    },
    destino: {
      montar: ({ parametro }) => ({ titulo: NOMES_CATEGORIAS[parametro], icone: 'detalhes', texto: 'O canal precisa ser visível só para o bot e administradores.',
        secoes: [{ icone: 'detalhes', nome: 'Canal', descricao: parametro === 'mensagens' ? 'Também recebe os TXT: sem ele, as limpezas não apagam nada.' : '', atual: estadoDestino(parametro) }],
        controles: [seletor('canal', canaisTexto('Escolha o canal')), menu('Outras opções', [
          ...(configuracao.canais[parametro] ? [{ acao: 'retirar', rotulo: 'Retirar o canal', icone: 'limpeza' }] : []), voltar('logs')])] }),
      acoes: {
        canal: async ({ parametro }, contexto) => {
          const id = contexto.valores[0];
          const problema = await estadoLogs.conferirCandidato(id);
          if (problema) {
            return `${iconeEmTexto('aviso')}Não salvei <#${id}>: ${problema.quem?.length ? `visível para ${listarNoDiscord(problema.quem)}. Deixe Ver Canal só para administradores` : problema.motivo}.`;
          }
          const aviso = salvar({ [`canais.${parametro}`]: id }, contexto);
          await estadoLogs.validarPendentes();
          return aviso;
        },
        retirar: ({ parametro }, contexto) => salvar({ [`canais.${parametro}`]: null }, contexto),
      },
    },
    cargo: {
      montar: async (_, { servidor }) => ({ titulo: 'Cargo automático', icone: 'usuario', texto: 'Dado depois que a pessoa aceita as regras, se houver.',
        secoes: [{ icone: 'detalhes', nome: 'Cargo', descricao: 'Precisa estar abaixo do cargo do bot.', atual: await estadoCargo(servidor) }],
        controles: [seletor('cargo', new RoleSelectMenuBuilder().setPlaceholder('Escolha o cargo')), menu('Outras opções', [opcaoAlternar('cargoAutomatico'), voltar()])] }),
      acoes: {
        alternar: alternar('cargoAutomatico'),
        cargo: async (_, contexto) => {
          const [id] = contexto.valores;
          const problema = telasCargos.conflito(id, 'cargo automático')
            ?? problemaCargo(await contexto.servidor.roles.fetch(id), contexto.servidor, await contexto.servidor.members.fetchMe({ force: true }));
          return problema ? `${iconeEmTexto('aviso')}Não salvei: ${problema}.` : salvar({ idCargoMembro: id }, contexto);
        },
      },
    },
    instagram: {
      montar: async (_, { servidor }) => ({ titulo: 'Instagram', icone: 'instagram', texto: 'Este canal pode ser público.',
        secoes: [{ icone: 'detalhes', nome: 'Postagens', descricao: `Quem tem o cargo publica com \`${configuracao.prefixo}ig\`.`, atual: await estadoInstagram(servidor) }],
        controles: [seletor('canal', canaisTexto('Canal das postagens')), seletor('cargo', new RoleSelectMenuBuilder().setPlaceholder('Cargo de influenciadora')),
          menu('Outras opções', [opcaoAlternar('instagram'), voltar()])] }),
      acoes: {
        alternar: alternar('instagram'),
        canal: async (_, contexto) => {
          const problema = await problemaInstagram(contexto.servidor, contexto.valores[0], await contexto.servidor.members.fetchMe({ force: true }));
          return problema ? `${iconeEmTexto('aviso')}Não salvei: ${problema}.` : salvar({ idCanalInstagram: contexto.valores[0] }, contexto);
        },
        cargo: async (_, contexto) => {
          const cargo = await contexto.servidor.roles.fetch(contexto.valores[0]);
          if (!cargo) return `${iconeEmTexto('aviso')}Não salvei: esse cargo não existe neste servidor.`;
          const conflito = telasCargos.conflito(cargo.id, 'influenciadora');
          if (conflito) return `${iconeEmTexto('aviso')}Não salvei: ${conflito}.`;
          return cargo.id === contexto.servidor.id ? `${iconeEmTexto('aviso')}Não salvei: escolha um cargo diferente de @everyone.` : salvar({ idCargoInstagram: cargo.id }, contexto);
        },
      },
    },
    ...telasCargos.telas,
    ...criarTelasAntirraid({ configuracao, antirraid, raiz: 'raid', sair: voltar() }),
  };
}
