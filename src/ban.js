import { PermissionFlagsBits } from 'discord.js';
import { temPosse } from './acessos.js';
import { ErroUso, lerUsuario, primeiraPalavra } from './comandos.js';
import { mensagemComIcone } from './icones.js';
import { membroAtual } from './permissoes.js';

export function criarComandoBan({ configuracao, blacklist, registrarErro }) {
  const emAndamento = new Set();

  // Devolve o motivo da recusa, ou null quando o ban pode seguir.
  async function recusar(comando, idAlvo) {
    const { guild: servidor, user } = comando;
    const autor = await membroAtual(servidor, user.id);
    if (!autor.permissions.has(PermissionFlagsBits.BanMembers)) {
      await blacklist.registrarTentativa('ban', { servidor, idAutor: user.id, origem: comando.id, contexto: `tentou banir <@${idAlvo}> sem a permissão Banir Membros` });
      return 'Você precisa da permissão Banir Membros.';
    }
    if (blacklist.ativa(user.id)) return 'Você está na blacklist e não pode banir.';
    if ([autor.id, servidor.ownerId, servidor.client.user.id].includes(idAlvo) || configuracao.ehDono(servidor, idAlvo)) return 'Não dá para banir você mesmo, o dono do servidor, um dono do bot ou este bot.';
    const membroBot = await servidor.members.fetchMe({ force: true });
    if (!membroBot.permissions.has(PermissionFlagsBits.BanMembers)) return 'O bot precisa da permissão Banir Membros.';
    let alvo;
    try { alvo = await servidor.members.fetch({ user: idAlvo, force: true }); }
    catch (erro) {
      if (![10007, 10013].includes(erro.code)) throw erro;
      return 'Essa pessoa não está no servidor.';
    }
    const { idCargoAntiban } = configuracao.acessos;
    if (idCargoAntiban && alvo.roles.cache.has(idCargoAntiban) && !temPosse(configuracao, autor)) {
      await blacklist.registrarTentativa('ban', { servidor, idAutor: user.id, origem: comando.id, contexto: `tentou banir <@${idAlvo}>, que tem Antiban, sem ter Posse` });
      return 'Essa pessoa tem Antiban. Só quem tem Posse pode banir.';
    }
    if (autor.id !== servidor.ownerId && autor.roles.highest.comparePositionTo(alvo.roles.highest) <= 0) return 'Você só pode banir quem tem cargo abaixo do seu.';
    if (membroBot.roles.highest.comparePositionTo(alvo.roles.highest) <= 0) return 'O cargo do bot precisa estar acima do cargo dessa pessoa.';
    return null;
  }

  return async function aoBanir(comando) {
    const [mencao, resto] = primeiraPalavra(comando.texto);
    const idAlvo = lerUsuario(mencao);
    if (!idAlvo) throw new ErroUso('Mencione a pessoa ou informe o ID.');
    const motivo = resto.trim() || 'Não informado';
    if (motivo.length > 400) throw new ErroUso('O motivo pode ter até 400 caracteres.');
    if (emAndamento.has(idAlvo)) { await comando.responder('Já existe um banimento em andamento para essa pessoa.'); return; }
    emAndamento.add(idAlvo);
    try {
      const recusa = await recusar(comando, idAlvo);
      if (recusa) { await comando.responder(recusa); return; }
      try {
        // Só o evento de auditoria do Discord gera o log, então a ação aparece uma vez.
        await comando.guild.members.ban(idAlvo, { reason: `Pedido por ${comando.user.id} | ${motivo}`, deleteMessageSeconds: 0 });
      } catch (erro) {
        registrarErro('Falha no ban', erro);
        await comando.responder('Não consegui confirmar o ban. Veja se a pessoa ainda está no servidor antes de tentar de novo.');
        return;
      }
      await comando.responder(mensagemComIcone(`<@${idAlvo}> foi banido por <@${comando.user.id}>.`, 'moderacao'));
    } finally { emAndamento.delete(idAlvo); }
  };
}
