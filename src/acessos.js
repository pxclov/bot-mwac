import { NOMES_ACESSOS } from './configuracao.js';
import { membroAtual, problemaCargo } from './permissoes.js';

// Dono do servidor ou quem tem o cargo Posse.
export const temPosse = (configuracao, membro) => membro.guild.ownerId === membro.id || membro.roles.cache.has(configuracao.acessos.idCargoPosse);

// Regra única de autorização do mwac. Um cargo alto no Discord não autoriza nada aqui.
export function criarAcessos({ configuracao, registrarErro, enviarLog, blacklist }) {
  const emAndamento = new Set();
  const ehDono = (servidor, id) => servidor.ownerId === id;
  // Quem recebe um destes ganha poder no mwac: só o dono pode dar, mesmo que a whitelist diga outra coisa.
  const cargosDePoder = () => new Set([configuracao.acessos.idCargoPosse, configuracao.acessos.idCargoPanela, ...Object.keys(configuracao.acessos.whitelist)].filter(Boolean));

  function podeAtribuir(autor, idCargo) {
    if (ehDono(autor.guild, autor.id)) return true;
    if (cargosDePoder().has(idCargo)) return false;
    return Object.entries(configuracao.acessos.whitelist).some(([id, cargos]) =>
      (id === autor.id || autor.roles.cache.has(id)) && cargos.includes(idCargo));
  }

  // Único caminho para um comando dar um cargo. Devolve o texto da resposta; "origem" identifica o pedido.
  async function atribuir({ servidor, idAutor, idAlvo, idCargo, recurso, origem }) {
    if (!idCargo) return 'Esse cargo ainda não foi configurado.';
    const chave = `${idAlvo}:${idCargo}`;
    if (emAndamento.has(chave)) return 'Esse cargo já está sendo atribuído.';
    emAndamento.add(chave);
    try {
      const autor = await membroAtual(servidor, idAutor);
      if (blacklist.ativa(idAutor)) return 'Você está na blacklist e não pode atribuir cargos.';
      if (!podeAtribuir(autor, idCargo)) {
        await blacklist.registrarTentativa('cargo', { servidor, idAutor, origem, contexto: `${recurso}: tentou dar <@&${idCargo}> a <@${idAlvo}>` });
        return 'Você não tem autorização para atribuir esse cargo.';
      }
      let alvo;
      try { alvo = await servidor.members.fetch({ user: idAlvo, force: true }); }
      catch (erro) {
        if (![10007, 10013].includes(erro.code)) throw erro;
        return 'Essa pessoa não está no servidor.';
      }
      const problema = problemaCargo(servidor.roles.cache.get(idCargo), servidor, await servidor.members.fetchMe({ force: true }));
      if (problema) return `Não dá para atribuir: ${problema}.`;
      if (alvo.roles.cache.has(idCargo)) return `<@${idAlvo}> já tem esse cargo.`;
      if (blacklist.ativa(idAlvo)) return 'Essa pessoa está na blacklist e não pode receber cargos.';
      try { await alvo.roles.add(idCargo, `${recurso}, pedido por ${idAutor}`); }
      catch (erro) {
        registrarErro(`Falha ao atribuir o cargo ${idCargo}`, erro);
        return 'Não consegui confirmar o cargo. Confira o perfil da pessoa antes de tentar de novo.';
      }
      await enviarLog({ title: 'Cargo atribuído', color: 0x57f287, usuario: { id: idAlvo, user: alvo.user }, responsavel: { id: idAutor, user: autor.user },
        fields: [{ name: 'Cargo', value: `<@&${idCargo}>` }, { name: 'Origem', value: recurso }] }, 'cargos');
      return `Cargo atribuído a <@${idAlvo}>.`;
    } finally { emAndamento.delete(chave); }
  }

  return {
    podeAtribuir, atribuir,
    // Um administrador não pode transformar um destes em cargo automático ou de call: seria dar o poder a si mesmo.
    nomeReservado: id => Object.entries(NOMES_ACESSOS).find(([campo]) => configuracao.acessos[campo] === id)?.[1]
      ?? (cargosDePoder().has(id) ? 'responsável na whitelist' : null),
  };
}
