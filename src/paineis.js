import { randomBytes } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SeparatorBuilder,
  StringSelectMenuBuilder, TextDisplayBuilder } from 'discord.js';
import { ehAdministrador } from './permissoes.js';
import { ROSA, emojiDe, iconeEmTexto } from './icones.js';

const DEZ_MINUTOS = 10 * 60_000;
// Limite do Discord para a soma dos textos de uma mensagem, com folga para título e aviso.
const LIMITE_TEXTO = 3600;
const SEM_MENCOES = { parse: [], repliedUser: false };

// Getters: os ícones só existem depois que o bot conecta.
export const ESTADOS = { get ativado() { return `${iconeEmTexto('online')}Ativado`; }, get desativado() { return `${iconeEmTexto('desativado')}Desativado`; },
  get pendente() { return `${iconeEmTexto('pendente')}Pendente`; }, get erro() { return `${iconeEmTexto('aviso')}Com erro`; } };
export const linhaDe = componente => new ActionRowBuilder().addComponents(componente);
export const botao = (acao, rotulo, estilo = ButtonStyle.Secondary, desativado = false) =>
  ({ tipo: 'botao', acao, rotulo, estilo, desativado });
// opcoes: { acao, rotulo, descricao, icone }. A escolha vira a própria ação.
export const menu = (dica, opcoes) => ({ tipo: 'menu', dica, opcoes });
// Seletores de canal, cargo ou usuário: a ação é fixa e os escolhidos chegam em "valores".
export const seletor = (acao, construtor) => ({ tipo: 'seletor', acao, construtor });
export const voltar = (tela = 'inicio') => ({ acao: `ir|${tela}`, rotulo: 'Voltar', descricao: 'Volta para a tela anterior.', icone: 'voltar' });
export const FECHAR = { acao: 'fechar', rotulo: 'Fechar', descricao: 'Encerra este painel.', icone: 'offline' };

export function montarSecao({ icone, nome, descricao, atual }) {
  return [`### ${iconeEmTexto(icone)}${nome}`, descricao, atual && `> **Configuração atual:** ${atual}`].filter(Boolean).join('\n');
}

function montarMensagem({ titulo, icone = 'detalhes', texto, secoes = [], controles = [] }, sessao, aviso) {
  const id = acao => `p:${sessao.id}:${sessao.versao}:${acao}`;
  const painel = new ContainerBuilder().setAccentColor(ROSA);
  const escrever = conteudo => painel.addTextDisplayComponents(new TextDisplayBuilder().setContent(conteudo));
  escrever(`## ${iconeEmTexto(icone)}${titulo}\nOi, <@${sessao.idAutor}>! ${texto ?? 'Escolha uma opção no menu.'}`);
  let restante = LIMITE_TEXTO;
  if (secoes.length) painel.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
  for (const secao of secoes) {
    const conteudo = typeof secao === 'string' ? secao : montarSecao(secao);
    if (conteudo.length > restante) { escrever('… há mais itens do que cabe aqui.'); break; }
    restante -= conteudo.length;
    escrever(conteudo);
  }
  if (aviso) {
    painel.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
    escrever(aviso.slice(0, 400));
  }
  let botoes = [];
  const soltarBotoes = () => { if (botoes.length) painel.addActionRowComponents(new ActionRowBuilder().addComponents(botoes)); botoes = []; };
  for (const [indice, controle] of controles.filter(Boolean).entries()) {
    if (controle.tipo === 'botao') {
      botoes.push(new ButtonBuilder().setCustomId(id(controle.acao)).setLabel(controle.rotulo).setStyle(controle.estilo).setDisabled(controle.desativado));
      if (botoes.length === 5) soltarBotoes();
      continue;
    }
    soltarBotoes();
    painel.addActionRowComponents(linhaDe(controle.tipo === 'seletor' ? controle.construtor.setCustomId(id(controle.acao))
      : new StringSelectMenuBuilder().setCustomId(id(`menu${indice}`)).setPlaceholder(controle.dica).addOptions(controle.opcoes.slice(0, 25)
        .map(({ acao, rotulo, descricao, icone }) => ({ value: acao, label: rotulo.slice(0, 100),
          ...(descricao ? { description: descricao.slice(0, 100) } : {}), ...(emojiDe(icone) ? { emoji: emojiDe(icone) } : {}) })))));
  }
  soltarBotoes();
  return { components: [painel], flags: MessageFlags.IsComponentsV2, allowedMentions: SEM_MENCOES };
}

const mensagemFinal = texto => ({ components: [new ContainerBuilder().setAccentColor(ROSA)
  .addTextDisplayComponents(new TextDisplayBuilder().setContent(texto))], flags: MessageFlags.IsComponentsV2, allowedMentions: SEM_MENCOES });

// Painéis de administrador. As sessões vivem só na memória: depois de um reinício, um painel antigo não faz nada.
// Cada tela tem montar(sessao, contexto) e, se precisar, acoes e modais. Uma ação devolve o aviso a mostrar, ou nada.
export function criarPaineis({ configuracao, registrarErro, prazo = DEZ_MINUTOS, autorizar = ehAdministrador }) {
  const sessoes = new Map();

  async function editarMensagem(sessao, dados) {
    try { await sessao.mensagem?.edit(dados); }
    catch (erro) { if (![10003, 10008].includes(erro.code)) registrarErro('Falha ao atualizar um painel', erro); }
  }
  function encerrar(sessao) {
    clearTimeout(sessao.relogio);
    sessoes.delete(sessao.id);
  }
  function renovar(sessao) {
    clearTimeout(sessao.relogio);
    sessao.relogio = setTimeout(() => {
      encerrar(sessao);
      editarMensagem(sessao, mensagemFinal(`Painel expirado. Use \`${configuracao.prefixo}${sessao.comando}\` para abrir outro.`));
    }, prazo);
    sessao.relogio.unref?.();
  }
  async function montar(sessao, contexto, aviso) {
    sessao.versao++;
    return montarMensagem(await sessao.telas[sessao.tela].montar(sessao, contexto), sessao, aviso);
  }

  return {
    // autorizar e recusa trocam a regra padrão (administradores) em um painel com acesso próprio.
    async abrir({ comando, telas, tela = 'inicio', parametro = null, autorizar: podeUsar = autorizar, recusa = 'Somente administradores podem' }) {
      if (!await podeUsar(comando.guild, comando.user.id)) {
        await comando.responder(`${recusa} usar \`${comando.prefixo}${comando.nome}\`.`);
        return;
      }
      const sessao = { id: randomBytes(8).toString('hex'), idAutor: comando.user.id, comando: comando.nome, podeUsar, telas, tela, parametro,
        pagina: 0, versao: 0, ocupada: false, modal: null, mensagem: null };
      sessoes.set(sessao.id, sessao);
      try { sessao.mensagem = await comando.responder(await montar(sessao, { servidor: comando.guild, canal: comando.channel, usuario: comando.user })); }
      catch (erro) { encerrar(sessao); throw erro; }
      if (sessoes.has(sessao.id)) renovar(sessao);
    },

    // Devolve true quando a interação pertence a um painel.
    async aoInteragir(interacao) {
      if (!interacao.customId?.startsWith('p:')) return false;
      const avisar = content => interacao.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: SEM_MENCOES });
      const [, id, versao, acaoFixa] = interacao.customId.split(':');
      const sessao = sessoes.get(id);
      if (!sessao || interacao.guildId !== configuracao.idServidor || !interacao.guild) {
        await avisar('Este painel não está mais ativo. Envie o comando de novo.'); return true;
      }
      if (sessao.idAutor !== interacao.user.id) { await avisar('Só quem abriu este painel pode usar.'); return true; }
      const doModal = interacao.isModalSubmit();
      if (doModal ? sessao.modal !== versao : String(sessao.versao) !== versao) { await avisar('O painel mudou. Escolha de novo na versão atual.'); return true; }
      if (sessao.ocupada) { await avisar('Espere a ação anterior terminar.'); return true; }
      // Marca antes de qualquer espera: dois cliques não executam duas vezes.
      sessao.ocupada = true;
      clearTimeout(sessao.relogio);
      const pedido = acaoFixa.startsWith('menu') ? interacao.values[0] : acaoFixa;
      const [acao, ...argumentos] = pedido.split('|');
      const contexto = { servidor: interacao.guild, canal: interacao.channel, usuario: interacao.user, interacao, argumentos,
        valores: interacao.values ?? [], campo: nome => interacao.fields.getTextInputValue(nome).trim() };
      let aviso;
      try {
        const formulario = !doModal && sessao.telas[sessao.tela].modais?.[acao];
        // Um modal precisa ser a primeira resposta; as outras ações ganham tempo com deferUpdate.
        if (!formulario) await interacao.deferUpdate();
        if (!await sessao.podeUsar(interacao.guild, interacao.user.id)) {
          encerrar(sessao);
          const semAcesso = mensagemFinal('Painel encerrado: você não tem mais acesso.');
          if (formulario) await interacao.update(semAcesso);
          else await interacao.editReply(semAcesso);
          return true;
        }
        if (acao === 'fechar') { encerrar(sessao); await interacao.editReply(mensagemFinal('Painel fechado.')); return true; }
        if (formulario) {
          sessao.modal = `m${sessao.versao}`;
          await interacao.showModal(formulario(sessao, contexto).setCustomId(`p:${sessao.id}:${sessao.modal}:${pedido}`));
          // Um menu novo permite escolher a mesma opção outra vez se a pessoa fechar a janela sem enviar.
          await editarMensagem(sessao, await montar(sessao, contexto));
          return true;
        }
        if (doModal) sessao.modal = null;
        if (acao === 'ir') Object.assign(sessao, { tela: argumentos[0], parametro: argumentos[1] ?? null, pagina: 0 });
        else if (acao === 'pagina') sessao.pagina = Math.max(0, Number(argumentos[0]) || 0);
        else if (acao !== 'atualizar') {
          try { aviso = await sessao.telas[sessao.tela].acoes[acao](sessao, contexto); }
          catch (erro) {
            registrarErro(`Falha na ação ${acao} do painel ${sessao.comando}`, erro);
            aviso = `${iconeEmTexto('aviso')}Não consegui concluir. Confira o estado atual antes de tentar de novo.`;
          }
        }
        await interacao.editReply(await montar(sessao, contexto, aviso));
      } catch (erro) {
        registrarErro(`Falha no painel ${sessao.comando}`, erro);
        try { if (!interacao.deferred && !interacao.replied) await avisar('Não consegui continuar. Tente de novo.'); }
        catch (falha) { registrarErro('Falha ao responder no painel', falha); }
      } finally {
        sessao.ocupada = false;
        if (sessoes.has(sessao.id)) renovar(sessao);
      }
      return true;
    },
  };
}
