import { escapeMarkdown } from 'discord.js';
import { temPosse } from './acessos.js';
import { ErroUso, lerUsuario, primeiraPalavra } from './comandos.js';
import { membroAtual } from './permissoes.js';

const quando = instante => `<t:${Math.floor(instante / 1000)}:R>`;
const mencionar = ids => ids.slice(0, 20).map(id => `<@${id}>`).join(', ') + (ids.length > 20 ? ` e mais ${ids.length - 20}` : '');

// m!bl e m!restringir: só os donos do bot e quem tem o cargo Posse.
export function criarComandosPunicao({ configuracao, blacklist, restricoes, enviarLog }) {
  async function autorizado(comando) {
    if (!blacklist.ativa(comando.user.id) && temPosse(configuracao, await membroAtual(comando.guild, comando.user.id))) return true;
    await comando.responder(`Somente os donos do bot e quem tem o cargo Posse podem usar \`${comando.prefixo}${comando.nome}\`.`);
    return false;
  }
  // Lê "[ação] @pessoa resto". Sem ação, é uma punição nova.
  function lerPedido(comando, acoes) {
    const [primeira, resto] = primeiraPalavra(comando.texto);
    const acao = acoes.includes(primeira.toLowerCase()) ? primeira.toLowerCase() : 'aplicar';
    const [mencao, motivo] = acao === 'aplicar' ? [primeira, resto] : primeiraPalavra(resto);
    const id = lerUsuario(mencao);
    if (!id) throw new ErroUso('Mencione a pessoa ou informe o ID.');
    if (acao === 'aplicar' && !motivo.trim()) throw new ErroUso('Falta o motivo.');
    if (motivo.length > 400) throw new ErroUso('O motivo pode ter até 400 caracteres.');
    return { acao, id, motivo: motivo.trim() };
  }
  // Posse não pune Posse, nem um dono, nem a si: isso é decisão de um dono.
  async function alvoProtegido(comando, id) {
    const { guild: servidor, user } = comando;
    if ([servidor.ownerId, servidor.client.user.id, user.id].includes(id) || configuracao.ehDono(servidor, id)) return 'Não dá para usar em você mesmo, no dono do servidor, em um dono do bot ou neste bot.';
    const alvo = await servidor.members.fetch({ user: id, force: true }).catch(erro => { if ([10007, 10013].includes(erro.code)) return null; throw erro; });
    return alvo && !configuracao.ehDono(servidor, user.id) && temPosse(configuracao, alvo) ? 'Só um dono do bot pode usar em quem tem Posse.' : null;
  }

  return {
    async bl(comando) {
      if (!await autorizado(comando)) return;
      if (!comando.texto.trim()) {
        const ativas = blacklist.listarAtivas(), revisar = blacklist.listarRevisar();
        await comando.responder(`Na blacklist agora: ${mencionar(ativas) || 'ninguém'}.${revisar.length ? `\nCom cargos para revisar: ${mencionar(revisar)}.` : ''}`);
        return;
      }
      const { acao, id, motivo } = lerPedido(comando, ['ver', 'liberar', 'anular']);
      if (acao === 'ver') {
        const linhas = blacklist.historico(id).slice(-5).map(({ numero, motivo: texto, situacao, inicio, ate, cargos, anulada }) => {
          const revisar = Object.keys(cargos).filter(cargo => cargos[cargo] === 'revisar');
          return `**${numero}ª** · ${anulada ? 'anulada' : situacao} · ${quando(inicio)}${situacao === 'ativa' ? ` · até ${quando(ate)}` : ''}\n${escapeMarkdown(texto).slice(0, 200)}${
            revisar.length ? `\nPara revisar: ${revisar.slice(0, 5).map(cargo => `<@&${cargo}>`).join(', ')}${revisar.length > 5 ? '…' : ''}` : ''}`;
        });
        await comando.responder(linhas.length ? `Blacklist de <@${id}>:\n${linhas.join('\n')}`.slice(0, 2000) : `<@${id}> não tem registro na blacklist.`);
        return;
      }
      const recusa = await alvoProtegido(comando, id);
      if (recusa) { await comando.responder(recusa); return; }
      if (acao !== 'aplicar') { await comando.responder(await blacklist.liberar(comando.guild, id, { idResponsavel: comando.user.id, anular: acao === 'anular' })); return; }
      await comando.responder((await blacklist.aplicar(comando.guild, id, { motivo, idResponsavel: comando.user.id, incidente: comando.id })).texto);
    },

    async restringir(comando) {
      if (!await autorizado(comando)) return;
      if (!comando.texto.trim()) { await comando.responder(`Impedidos de usar o mwac: ${mencionar(restricoes.listar().map(({ id }) => id)) || 'ninguém'}.`); return; }
      const { acao, id, motivo } = lerPedido(comando, ['ver', 'liberar']);
      const atual = restricoes.obter(id);
      if (acao === 'ver') {
        await comando.responder(atual ? `<@${id}> foi impedido por <@${atual.idResponsavel}> ${quando(atual.quando)}: ${escapeMarkdown(atual.motivo)}`.slice(0, 2000) : `<@${id}> pode usar o mwac.`);
        return;
      }
      const recusa = await alvoProtegido(comando, id);
      if (recusa) { await comando.responder(recusa); return; }
      if (acao === 'liberar' && !atual) { await comando.responder(`<@${id}> já pode usar o mwac.`); return; }
      if (acao === 'liberar') restricoes.liberar(id);
      else restricoes.restringir(id, { motivo, idResponsavel: comando.user.id });
      await enviarLog({ title: acao === 'liberar' ? 'Restrição retirada' : 'Pessoa impedida de usar o mwac',
        usuario: { id }, responsavel: { id: comando.user.id, user: comando.user }, fields: motivo ? [{ name: 'Motivo', value: motivo }] : [] }, 'blacklist');
      await comando.responder(acao === 'liberar' ? `<@${id}> pode usar o mwac de novo.` : `<@${id}> não pode mais usar os comandos do mwac.`);
    },
  };
}
