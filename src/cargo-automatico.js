import { problemaCargo } from './permissoes.js';

// Dá o cargo a quem entra. Nunca lança: uma falha vira um aviso no terminal e não derruba o bot.
export function criarCargoAutomatico({ configuracao, registrarErro, retido = () => null }) {
  const emAndamento = new Set();

  // Devolve o texto que vai para o log de entrada, ou null quando o recurso está desligado.
  async function atribuir(membro) {
    const idCargo = configuracao.idCargoMembro;
    if (!idCargo || membro.guild.id !== configuracao.idServidor) return null;
    if (membro.user?.bot) return 'Não se aplica a bots.';
    const motivo = retido(membro.id);
    if (motivo) return motivo;
    if (membro.pending) return 'Aguardando aceitar as regras do servidor.';
    if (membro.roles.cache.has(idCargo)) return `<@&${idCargo}>`;
    if (emAndamento.has(membro.id)) return 'Atribuição em andamento.';
    emAndamento.add(membro.id);
    try {
      const cargo = membro.guild.roles.cache.get(idCargo);
      const problema = problemaCargo(cargo, membro.guild, membro.guild.members.me ?? await membro.guild.members.fetchMe());
      if (problema) throw new Error(`cargo automático ${idCargo}: ${problema}`);
      await membro.roles.add(idCargo, 'Cargo automático de novos membros');
      return `<@&${idCargo}>`;
    } catch (erro) {
      registrarErro('Não foi possível atribuir o cargo automático', erro);
      return 'Não atribuído. Confira Gerenciar Cargos e a posição do cargo do bot.';
    } finally { emAndamento.delete(membro.id); }
  }

  return {
    atribuir,
    async aoAtualizarMembro(anterior, atual) {
      if (anterior.pending === true && atual.pending === false) await atribuir(atual);
    },
  };
}
