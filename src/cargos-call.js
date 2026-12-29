import { problemaCargo } from './permissoes.js';

// Cargos decorativos de quem está em call. Só mexe nos cargos cadastrados para isso.
export function criarCargosCall({ configuracao, enviarLog, registrarErro, retido = () => null }) {
  const filas = new Map();
  const avisados = new Set(); // O mesmo problema de um cargo só vai ao terminal uma vez, até a configuração mudar.

  function avisar(idCargo, problema) {
    const chave = `${idCargo}:${problema}`;
    if (avisados.has(chave)) return;
    avisados.add(chave);
    registrarErro(`Cargo de call ${idCargo}`, new Error(problema));
  }

  async function executar({ id: idMembro, guild }, retirados) {
    // Consulta sempre: logo depois de uma mudança o cache ainda mostra os cargos de antes.
    const membro = await guild.members.fetch({ user: idMembro, force: true }).catch(erro => { if (erro.code === 10007) return null; throw erro; });
    if (!membro) return;
    const { ativo, cargos, canais } = configuracao.call;
    const servidor = membro.guild;
    const idCanal = servidor.voiceStates.cache.get(membro.id)?.channelId;
    const elegivel = ativo && idCanal && (!canais.length || canais.includes(idCanal)) && !membro.user.bot && !retido(membro.id);
    const mudar = [...cargos.map(id => [id, Boolean(elegivel)]), ...retirados.map(id => [id, false])].filter(([id, ter]) => membro.roles.cache.has(id) !== ter);
    const feitas = [];
    for (const [id, ter] of mudar) {
      const problema = problemaCargo(servidor.roles.cache.get(id), servidor, servidor.members.me);
      if (problema) { avisar(id, problema); continue; }
      try {
        await membro.roles[ter ? 'add' : 'remove'](id, ter ? 'Entrou em call' : 'Saiu da call');
        feitas.push(`${ter ? '+' : '−'} <@&${id}>`);
      } catch (erro) { avisar(id, erro.message); }
    }
    if (feitas.length) await enviarLog({ title: 'Cargo de call', color: 0x5865f2, usuario: { id: membro.id, user: membro.user }, fields: [{ name: 'Mudanças', value: feitas.join(', ') }] }, 'cargos');
  }

  // Um ajuste por vez para cada pessoa, sempre pelo estado atual: entrar e sair rápido termina certo.
  function ajustar(membro, retirados = []) {
    const { cargos } = configuracao.call;
    if (!membro || membro.guild.id !== configuracao.idServidor || (!cargos.length && !retirados.length)) return Promise.resolve();
    const atual = (filas.get(membro.id) ?? Promise.resolve()).then(() => executar(membro, retirados))
      .catch(erro => registrarErro(`Falha no cargo de call de ${membro.id}`, erro));
    filas.set(membro.id, atual);
    return atual.finally(() => { if (filas.get(membro.id) === atual) filas.delete(membro.id); });
  }

  // Quem está em call sem o cargo e quem ficou com ele fora de call.
  async function reconciliar(servidor, retirados = []) {
    const { ativo, cargos } = configuracao.call;
    if (!cargos.length && !retirados.length) return;
    const membros = await servidor.members.fetch();
    for (const membro of membros.values()) {
      if ((ativo && servidor.voiceStates.cache.get(membro.id)?.channelId) || [...cargos, ...retirados].some(id => membro.roles.cache.has(id))) await ajustar(membro, retirados);
    }
  }

  return {
    ajustar, reconciliar,
    aoAtualizarVoz(anterior, atual) {
      if (anterior.channelId === atual.channelId) return null;
      return ajustar(atual.member);
    },
    // Um cargo tirado da configuração também sai de quem estava com ele.
    aoAlterar(servidor, { mudancas }) {
      const daCall = mudancas.filter(({ campo }) => campo.startsWith('call.'));
      if (!daCall.length) return null;
      avisados.clear();
      const antes = daCall.find(({ campo }) => campo === 'call.cargos')?.de ?? [];
      return reconciliar(servidor, antes.filter(id => !configuracao.call.cargos.includes(id)));
    },
  };
}
