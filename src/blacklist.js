import { join } from 'node:path';
import { temPosse } from './acessos.js';
import { gravarJson, lerJson } from './armazenamento.js';
import { problemaCargo } from './permissoes.js';

const CONFERIR = 15_000;
const MAXIMO_TENTATIVAS = 5;
const AMARELO = 0xfee75c;
const campo = (name, value) => ({ name, value: String(value).slice(0, 1024) });
export const duracaoTexto = minutos => minutos % 1440 === 0 && minutos > 1440 ? `${minutos / 1440} dias` : minutos % 60 === 0 ? `${minutos / 60} h` : `${minutos} min`;
const comEstado = (cargos, ...estados) => Object.keys(cargos).filter(id => estados.includes(cargos[id]));
const listar = ids => ids.map(id => `<@&${id}>`).join(', ') || 'nenhum';

// Blacklist de cargos, por pessoa. O histórico fica em disco: sair do servidor ou reiniciar o bot não limpa nada.
// Estado de cada cargo em uma ocorrência: removendo, removido, falhou (fora do alcance do bot), externo (dado por fora
// durante a BL), devolvido, lateral (volta só em call), excluido ou revisar (não dá para saber se deve voltar).
export function criarBlacklist({ configuracao, enviarLog, registrarErro, pasta, aoLiberar = async () => {}, agora = Date.now }) {
  const caminho = join(pasta, 'blacklist.json');
  const pessoas = lerJson(caminho, 'A blacklist') ?? {};
  const filas = new Map();
  let relogio = null;
  const gravar = () => gravarJson(caminho, pessoas);
  const ultima = id => pessoas[id]?.at(-1);
  const ativa = id => ultima(id)?.situacao === 'ativa' && ultima(id).ate > agora();

  // Uma operação por vez para cada pessoa: aplicar, liberar e vencer nunca se atropelam.
  function naVez(id, tarefa) {
    const atual = (filas.get(id) ?? Promise.resolve()).catch(() => {}).then(tarefa);
    filas.set(id, atual);
    return atual.finally(() => { if (filas.get(id) === atual) filas.delete(id); });
  }
  async function buscarMembro(servidor, id) {
    await servidor.roles.fetch();
    try { return await servidor.members.fetch({ user: id, force: true }); }
    catch (erro) { if ([10007, 10013].includes(erro.code)) return null; throw erro; }
  }

  // retomada: depois de uma queda, termina só o que já estava marcado.
  async function removerCargos(servidor, membro, ocorrencia, retomada = false) {
    const bot = await servidor.members.fetchMe({ force: true });
    const { cargos } = ocorrencia;
    if (!retomada) for (const cargo of membro.roles.cache.values()) {
      if (cargo.id !== servidor.id) cargos[cargo.id] = problemaCargo(cargo, servidor, bot) ? 'falhou' : 'removendo';
    }
    // O que ficou "removendo" de uma queda anterior e a pessoa já não tem foi mesmo removido.
    for (const id of comEstado(cargos, 'removendo')) if (!membro.roles.cache.has(id)) cargos[id] = 'removido';
    gravar(); // Antes de remover: se o bot cair no meio, ainda sabe o que precisa devolver.
    for (const id of comEstado(cargos, 'removendo')) {
      try { await membro.roles.remove(id, `Blacklist, ${ocorrencia.numero}ª ocorrência`); cargos[id] = 'removido'; }
      catch (erro) { registrarErro(`Falha ao remover o cargo ${id} de ${membro.id} na blacklist`, erro); cargos[id] = 'falhou'; }
    }
    gravar();
  }

  async function devolverCargos(servidor, id, ocorrencia, manual) {
    const { cargos } = ocorrencia;
    const pendentes = comEstado(cargos, 'removido', 'removendo', ...(manual ? ['revisar'] : []));
    const membro = await buscarMembro(servidor, id);
    // Saiu e voltou: o próprio Discord já tinha tirado os cargos, então devolver depende de alguém decidir.
    const voltou = membro && membro.joinedTimestamp > ocorrencia.desde;
    if (!membro || (voltou && !manual)) for (const idCargo of pendentes) cargos[idCargo] = 'revisar';
    else {
      const bot = await servidor.members.fetchMe({ force: true });
      ocorrencia.tentativas = (ocorrencia.tentativas ?? 0) + 1;
      for (const idCargo of pendentes) {
        const cargo = servidor.roles.cache.get(idCargo);
        if (!cargo) cargos[idCargo] = 'excluido';
        else if (membro.roles.cache.has(idCargo)) cargos[idCargo] = 'devolvido';
        else if (configuracao.call.cargos.includes(idCargo)) cargos[idCargo] = 'lateral';
        else if (problemaCargo(cargo, servidor, bot)) cargos[idCargo] = 'revisar';
        else {
          try { await membro.roles.add(idCargo, 'Fim da blacklist'); cargos[idCargo] = 'devolvido'; }
          catch (erro) {
            registrarErro(`Falha ao devolver o cargo ${idCargo} a ${id}`, erro);
            // Uma falha passageira continua "removido" e é tentada de novo, com limite.
            if ((erro.status >= 400 && erro.status < 500) || ocorrencia.tentativas >= MAXIMO_TENTATIVAS) cargos[idCargo] = 'revisar';
          }
        }
      }
    }
    gravar();
    const revisar = comEstado(cargos, 'revisar', 'removido', 'removendo');
    await enviarLog({ title: 'Blacklist encerrada', color: 0x57f287, usuario: { id, user: membro?.user },
      ...(ocorrencia.idLiberador ? { responsavel: { id: ocorrencia.idLiberador } } : {}),
      fields: [campo('Ocorrência', ocorrencia.numero), campo('Devolvidos', listar(comEstado(cargos, 'devolvido'))),
        ...(revisar.length ? [campo('Para revisar', listar(revisar))] : [])] }, 'blacklist');
    if (membro) await aoLiberar(membro, { cargoAutomatico: Boolean(voltou || ocorrencia.automatico) });
    return revisar.length;
  }

  // Devolve { aplicada, texto }. "incidente" identifica a origem: o mesmo pedido nunca conta duas vezes.
  const aplicar = (servidor, id, { motivo, contexto = null, idResponsavel = null, incidente }) => naVez(id, async () => {
    const historico = pessoas[id] ?? [];
    if (historico.some(item => item.incidente === incidente)) return { aplicada: false, texto: 'Esse incidente já foi contado.' };
    const politica = configuracao.blacklist;
    const numero = historico.filter(({ anulada }) => !anulada).length + 1;
    const minutos = politica.minutos[numero - 1] ?? (politica.depois === 'repetir' ? politica.minutos.at(-1) : null);
    const inicio = agora();
    const anterior = historico.at(-1);
    const seguida = anterior?.situacao === 'ativa';
    // O que ainda esperava devolução ou revisão passa para a ocorrência nova, para nenhum cargo se perder.
    const herdados = seguida ? anterior.cargos
      : Object.fromEntries(comEstado(anterior?.cargos ?? {}, 'removido', 'removendo', 'revisar').map(idCargo => [idCargo, 'revisar']));
    const pessoasDoLog = { usuario: { id }, ...(idResponsavel ? { responsavel: { id: idResponsavel } } : {}) };
    const campos = [campo('Ocorrência', numero), campo('Motivo', motivo), ...(contexto ? [campo('Contexto', contexto)] : [])];
    if (minutos === null && seguida) {
      await enviarLog({ title: 'Blacklist já ativa; durações esgotadas', color: AMARELO, ...pessoasDoLog, fields: campos }, 'blacklist');
      return { aplicada: false, texto: `<@${id}> já está na blacklist, e a lista de durações acabou. O dono precisa definir o que vem depois em \`${configuracao.prefixo}config\`.` };
    }
    const ocorrencia = { numero, incidente, motivo, contexto, idResponsavel, inicio, ate: minutos === null ? inicio : Math.max(inicio + minutos * 60_000, seguida ? anterior.ate : 0),
      desde: seguida ? anterior.desde : inicio, situacao: minutos === null ? 'aguardando' : 'ativa', cargos: herdados, automatico: Boolean(seguida && anterior.automatico) };
    if (seguida) Object.assign(anterior, { situacao: 'substituida', cargos: {} });
    pessoas[id] = [...historico, ocorrencia];
    gravar();
    if (minutos === null) {
      await enviarLog({ title: 'Blacklist aguardando decisão', color: AMARELO, ...pessoasDoLog, fields: campos }, 'blacklist');
      return { aplicada: false, texto: `Registrei a ${numero}ª ocorrência de <@${id}>, mas a lista de durações acabou e nada foi aplicado. O dono precisa definir o que vem depois em \`${configuracao.prefixo}config\`.` };
    }
    let aviso = '';
    try {
      const membro = await buscarMembro(servidor, id);
      if (membro) await removerCargos(servidor, membro, ocorrencia);
    } catch (erro) { registrarErro(`Blacklist de ${id}: não foi possível conferir os cargos`, erro); aviso = ' Não consegui conferir os cargos atuais.'; }
    const falhas = comEstado(ocorrencia.cargos, 'falhou');
    const removidos = comEstado(ocorrencia.cargos, 'removido');
    await enviarLog({ title: 'Blacklist aplicada', color: 0xed4245, ...pessoasDoLog, fields: [...campos, campo('Até', `<t:${Math.floor(ocorrencia.ate / 1000)}:f>`),
      campo('Cargos removidos', listar(removidos)), ...(falhas.length ? [campo('Não removidos', listar(falhas))] : [])] }, 'blacklist');
    return { aplicada: true, texto: `<@${id}> está na blacklist por ${duracaoTexto(minutos)} (${numero}ª ocorrência). Cargos removidos: ${removidos.length}.${
      falhas.length ? ` ${falhas.length} fora do alcance do bot.` : ''}${aviso}` };
  });

  const liberar = (servidor, id, { idResponsavel, anular = false }) => naVez(id, async () => {
    const ocorrencia = ultima(id);
    if (!ocorrencia) return 'Essa pessoa não tem registro na blacklist.';
    const estavaAtiva = ocorrencia.situacao === 'ativa';
    const pendentes = comEstado(ocorrencia.cargos, 'removido', 'removendo', 'revisar').length;
    if (!estavaAtiva && !pendentes && !anular) return 'Essa pessoa não está na blacklist nem tem cargos para revisar.';
    Object.assign(ocorrencia, { idLiberador: idResponsavel, ...(estavaAtiva ? { situacao: 'liberada' } : {}), ...(anular ? { anulada: true } : {}) });
    gravar();
    const revisar = estavaAtiva || pendentes ? await devolverCargos(servidor, id, ocorrencia, true) : 0;
    return `${estavaAtiva ? `<@${id}> saiu da blacklist.` : 'Registro atualizado.'}${anular ? ' A última ocorrência não conta mais.' : ''}${revisar ? ` ${revisar} cargos ainda precisam de revisão.` : ''}`;
  });

  // Vencidas enquanto o bot rodava ou estava desligado, e devoluções interrompidas.
  async function conferirVencidas(servidor) {
    for (const id of Object.keys(pessoas)) {
      const precisa = () => { const item = ultima(id); return item.situacao === 'ativa' ? item.ate <= agora() : comEstado(item.cargos, 'removido', 'removendo').length > 0; };
      if (!precisa()) continue;
      await naVez(id, async () => {
        if (!precisa()) return;
        const ocorrencia = ultima(id);
        if (ocorrencia.situacao === 'ativa') { ocorrencia.situacao = 'vencida'; gravar(); }
        await devolverCargos(servidor, id, ocorrencia, false);
      }).catch(erro => registrarErro(`Falha ao encerrar a blacklist de ${id}`, erro));
    }
  }

  return {
    ativa, aplicar, liberar, conferirVencidas,
    // O cargo automático foi segurado durante a BL: quem libera precisa dar.
    segurarAutomatico(id) { if (ativa(id) && !ultima(id).automatico) { ultima(id).automatico = true; gravar(); } },
    historico: id => structuredClone(pessoas[id] ?? []),
    listarAtivas: () => Object.keys(pessoas).filter(ativa),
    listarRevisar: () => Object.keys(pessoas).filter(id => comEstado(ultima(id).cargos, 'revisar').length > 0),

    // Tentativa comprovada de passar da autorização. Só vira BL quando o dono liga o gatilho; antes disso fica no log.
    async registrarTentativa(tipo, { servidor, idAutor, origem, contexto }) {
      const autor = await buscarMembro(servidor, idAutor);
      if (configuracao.blacklist.gatilhos[tipo] && autor && !temPosse(configuracao, autor)) {
        await aplicar(servidor, idAutor, { motivo: tipo === 'ban' ? 'Tentou banir sem autorização' : 'Tentou atribuir um cargo não autorizado', contexto, incidente: origem });
        return;
      }
      await enviarLog({ title: 'Tentativa sem autorização', color: AMARELO, usuario: { id: idAutor, user: autor?.user }, fields: [campo('Contexto', contexto)] }, 'blacklist');
    },

    // Cargo dado por fora durante a BL. No modo "remover" o bot tira uma vez só; se voltar, apenas avisa.
    aoAtualizarMembro: (anterior, atual) => ativa(atual.id) ? naVez(atual.id, async () => {
      if (!ativa(atual.id)) return;
      const ocorrencia = ultima(atual.id);
      const novos = [...atual.roles.cache.values()].filter(cargo => cargo.id !== atual.guild.id && !cargo.managed
        && !anterior.roles.cache.has(cargo.id) && !['removendo', 'falhou'].includes(ocorrencia.cargos[cargo.id]));
      for (const cargo of novos) {
        const primeira = !['externo', 'revisar'].includes(ocorrencia.cargos[cargo.id]);
        ocorrencia.cargos[cargo.id] = 'externo';
        let acao = 'só aviso; o cargo ficou';
        if (primeira && configuracao.blacklist.externos === 'remover') {
          try { await atual.roles.remove(cargo.id, 'Cargo dado por fora durante a blacklist'); ocorrencia.cargos[cargo.id] = 'revisar'; acao = 'removido; fica para revisão'; }
          catch (erro) { registrarErro(`Falha ao remover o cargo ${cargo.id} dado durante a blacklist`, erro); acao = 'não consegui remover'; }
        }
        gravar();
        await enviarLog({ title: 'Cargo dado por fora durante a blacklist', color: AMARELO, usuario: { id: atual.id, user: atual.user },
          fields: [campo('Cargo', `<@&${cargo.id}>`), campo('Ação', acao)] }, 'blacklist');
      }
    }) : null,
    async iniciar(servidor) {
      relogio ??= setInterval(() => conferirVencidas(servidor).catch(erro => registrarErro('Falha ao conferir a blacklist', erro)), CONFERIR);
      // Uma queda pode ter interrompido a retirada. A consulta também põe a pessoa no cache, para o bot notar cargos dados por fora.
      for (const id of Object.keys(pessoas).filter(ativa)) {
        await naVez(id, async () => {
          const ocorrencia = ultima(id);
          const membro = await buscarMembro(servidor, id);
          if (membro && comEstado(ocorrencia.cargos, 'removendo').length) await removerCargos(servidor, membro, ocorrencia, true);
        }).catch(erro => registrarErro(`Falha ao retomar a blacklist de ${id}`, erro));
      }
      await conferirVencidas(servidor);
    },
    encerrar() { clearInterval(relogio); relogio = null; },
  };
}
