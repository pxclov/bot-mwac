import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { PermissionFlagsBits } from 'discord.js';
import { gravarJson, lerJson } from './armazenamento.js';

export const NOMES_MODULOS = { entradas: 'Entradas em massa', flood: 'Flood de mensagens', repeticao: 'Mensagens repetidas', mencoes: 'Excesso de menções' };
const MAXIMO_PESSOAS = 5000;
const SILENCIO_ALERTA = 60_000;
// Depois de uma onda de entradas, a proteção continua por este tempo sem nenhuma nova detecção.
const DURACAO_ONDA = 5 * 60_000;
const TOLERANCIA = 1500;
const CONFERIR = 30_000;
const VERMELHO = 0xed4245;

// Contadores em memória, por chave, que vencem com a janela e têm tamanho máximo.
function criarContador() {
  const eventos = new Map();
  return {
    somar(chave, instante, { limite, janela }, peso = 1) {
      const recentes = (eventos.get(chave) ?? []).filter(item => instante - item.instante < janela * 1000);
      recentes.push({ instante, peso });
      while (recentes.length > limite) recentes.shift();
      eventos.delete(chave); // Volta para o fim: quem está parado há mais tempo sai primeiro.
      eventos.set(chave, recentes);
      if (eventos.size > MAXIMO_PESSOAS) eventos.delete(eventos.keys().next().value);
      return recentes.reduce((soma, item) => soma + item.peso, 0);
    },
    zerar: chave => eventos.delete(chave),
    limpar(instante, janelaMaxima) {
      for (const [chave, itens] of eventos) if (instante - itens.at(-1).instante >= janelaMaxima) eventos.delete(chave);
    },
    get tamanho() { return eventos.size; },
  };
}

// Detecta excessos e alerta. Só restringe alguém quando o módulo está configurado para quarentena,
// que é o castigo (timeout) do próprio Discord: tem prazo, vale em todos os canais e pode ser desfeito.
export function criarAntirraid({ configuracao, enviarLog, registrarErro, pasta = null, aoLiberar = async () => {}, agora = Date.now }) {
  const caminho = pasta && join(pasta, 'antirraid.json');
  const salvo = (caminho && lerJson(caminho, 'O estado do antirraid')) ?? {};
  // quarentenas: { idMembro: { ate, motivo, aplicada } }
  const estado = { manual: salvo.manual ?? null, quarentenas: salvo.quarentenas ?? {} };
  const contadores = { flood: criarContador(), repeticao: criarContador(), mencoes: criarContador() };
  const alertas = new Map();
  let entradas = [];
  let naoInformadas = []; // Quarentenas de entrada que ainda não saíram em nenhum log.
  let ondaAte = 0;
  let servidorAtual = null;
  let relogio = null;
  let encerrando = null;
  const gravar = () => { if (caminho) gravarJson(caminho, estado); };
  const opcoes = () => configuracao.antirraid;
  const campo = (name, value) => ({ name, value: String(value) });
  const listar = ids => ids.slice(0, 15).map(id => `<@${id}>`).join(', ') + (ids.length > 15 ? ` e mais ${ids.length - 15}` : '');

  // Um alerta por minuto para o mesmo assunto: um raid não pode virar flood de logs.
  const emSilencio = chave => agora() - (alertas.get(chave) ?? -Infinity) < SILENCIO_ALERTA;
  function alertar(chave, titulo, campos, usuario) {
    const instante = agora();
    if (emSilencio(chave)) return Promise.resolve();
    alertas.set(chave, instante);
    if (alertas.size > MAXIMO_PESSOAS) alertas.delete(alertas.keys().next().value);
    return enviarLog({ title: titulo, color: VERMELHO, ...(usuario ? { usuario } : {}), fields: campos }, 'antirraid');
  }

  // Por que a quarentena não restringiria ninguém agora, ou null quando ela funciona.
  async function problemaQuarentena(servidor) {
    const bot = servidor.members.me ?? await servidor.members.fetchMe();
    return bot.permissions.has(PermissionFlagsBits.ModerateMembers) ? null : 'o bot precisa da permissão Castigar Membros';
  }

  const restritoAgora = membro => (membro.communicationDisabledUntilTimestamp ?? 0) > agora();
  const mesmoPrazo = (membro, registro) => Math.abs((membro.communicationDisabledUntilTimestamp ?? 0) - registro.ate) <= TOLERANCIA;

  // Devolve { ok, motivo }. Nunca troca um castigo que a moderação já tenha dado.
  async function quarentenar(membro, motivo) {
    if (estado.quarentenas[membro.id]) return { ok: true };
    if (restritoAgora(membro)) return { ok: false, motivo: 'já tem um castigo da moderação' };
    if (!membro.moderatable) return { ok: false, motivo: 'o cargo dessa pessoa está acima do bot, ou falta Castigar Membros' };
    const ate = agora() + opcoes().quarentenaMinutos * 60_000;
    // Gravado antes de aplicar: se o bot cair no meio, a restrição ainda pode ser revista.
    estado.quarentenas[membro.id] = { ate, motivo, aplicada: false };
    try {
      gravar();
      await membro.disableCommunicationUntil(ate, `Quarentena do antirraid: ${motivo}`);
      if (estado.quarentenas[membro.id]) estado.quarentenas[membro.id].aplicada = true;
      gravar();
      return { ok: true };
    } catch (erro) {
      registrarErro(`Falha na quarentena de ${membro.id}`, erro);
      // Uma recusa 4xx confirma que nada mudou; o resto fica registrado para conferir ao liberar.
      if (erro.status >= 400 && erro.status < 500) { delete estado.quarentenas[membro.id]; gravar(); }
      return { ok: false, motivo: 'o Discord não confirmou o castigo' };
    }
  }

  async function encerrarQuarentena(id, membro) {
    delete estado.quarentenas[id];
    gravar();
    if (membro) await aoLiberar(membro);
  }

  // Tira só o que o próprio antirraid pôs. Se alguém mudou o prazo no meio do caminho, a mudança fica.
  async function liberar(servidor, id) {
    const registro = estado.quarentenas[id];
    let membro;
    try { membro = await servidor.members.fetch({ user: id, force: true }); }
    catch (erro) {
      if (![10007, 10013].includes(erro.code)) throw erro;
      await encerrarQuarentena(id);
      return 'saiu';
    }
    const nosso = restritoAgora(membro) && mesmoPrazo(membro, registro);
    const mantido = restritoAgora(membro) && !nosso;
    if (nosso) {
      registro.aplicada = false; // A própria liberação não pode parecer uma mudança da moderação.
      try { await membro.disableCommunicationUntil(null, 'Fim da quarentena do antirraid'); }
      catch (erro) { registro.aplicada = true; throw erro; }
    }
    await encerrarQuarentena(id, membro);
    return mantido ? 'mantido' : 'liberado';
  }

  const protegendo = () => Boolean(estado.manual) || agora() < ondaAte;

  async function aoEntrar(membro) {
    if (membro.guild.id !== configuracao.idServidor) return;
    servidorAtual = membro.guild;
    // Saiu e voltou durante a quarentena: o Discord mantém o castigo e o registro continua valendo.
    const modulo = opcoes().modulos.entradas;
    const instante = agora();
    if (membro.user?.bot || (!modulo.ativo && !estado.manual)) return;
    entradas = entradas.filter(item => instante - item.instante < modulo.janela * 1000).slice(-499);
    entradas.push({ instante, membro });
    const detectou = modulo.ativo && entradas.length >= modulo.limite;
    if (detectou) ondaAte = instante + DURACAO_ONDA;
    if (!protegendo()) return;
    const alvos = modulo.acao !== 'quarentena' ? [] : detectou ? entradas.map(item => item.membro) : [membro];
    const falhas = [];
    // O membro atual vem primeiro, para o cargo automático dele já encontrar a restrição.
    for (const alvo of alvos.toReversed()) {
      if (estado.quarentenas[alvo.id]) continue;
      const { ok, motivo } = await quarentenar(alvo, detectou ? 'entradas em massa' : 'proteção ativada');
      if (ok) naoInformadas.push(alvo.id);
      else falhas.push(`<@${alvo.id}>: ${motivo}`);
    }
    const chave = detectou ? 'entradas' : 'protecao';
    if (emSilencio(chave)) return;
    const aplicadas = naoInformadas;
    naoInformadas = [];
    await alertar(chave, detectou ? 'Entradas em massa detectadas' : 'Entrada durante a proteção', [
      campo('Motivo', detectou ? `${entradas.length} entradas em ${modulo.janela} s (limite: ${modulo.limite})` : 'a proteção está ativa'),
      campo('Quem entrou', listar(entradas.map(item => item.membro.id))),
      campo('Ação', modulo.acao === 'quarentena' ? `quarentena de ${opcoes().quarentenaMinutos} min; aplicada a ${aplicadas.length ? listar(aplicadas) : 'ninguém agora'}` : 'somente alerta; ninguém foi restringido'),
      ...(falhas.length ? [campo('Não aplicada', falhas.slice(0, 5).join('; '))] : []),
    ]);
  }

  function isento(mensagem) {
    const { canais, cargos, usuarios } = opcoes().excecoes;
    return canais.includes(mensagem.channelId) || canais.includes(mensagem.channel?.parentId) || usuarios.includes(mensagem.author.id)
      || cargos.some(id => mensagem.member?.roles.cache.has(id));
  }

  // Bots e webhooks também contam; só as mensagens do próprio mwac ficam de fora, para não criar um ciclo.
  async function aoReceberMensagem(mensagem) {
    if (mensagem.guildId !== configuracao.idServidor || !mensagem.author || mensagem.system
      || mensagem.author.id === mensagem.client.user.id || isento(mensagem)) return;
    servidorAtual = mensagem.guild;
    const { modulos } = opcoes();
    const { id } = mensagem.author;
    const instante = agora();
    const texto = mensagem.content?.trim().toLowerCase().replace(/\s+/g, ' ');
    const { users, roles, everyone } = mensagem.mentions;
    const mencoes = users.size + roles.size + (everyone ? 1 : 0);
    const medidas = [
      ['flood', id, 1], ['repeticao', texto && `${id}:${createHash('sha256').update(texto).digest('base64')}`, 1], ['mencoes', mencoes && id, mencoes],
    ];
    for (const [nome, chave, peso] of medidas) {
      const modulo = modulos[nome];
      if (!modulo.ativo || !chave) continue;
      const total = contadores[nome].somar(chave, instante, modulo, peso);
      if (total < modulo.limite) continue;
      contadores[nome].zerar(chave);
      let acao = 'somente alerta; ninguém foi restringido';
      if (modulo.acao === 'quarentena') {
        const membro = mensagem.webhookId ? null : mensagem.member ?? await mensagem.guild.members.fetch(id).catch(() => null);
        const { ok, motivo } = membro ? await quarentenar(membro, NOMES_MODULOS[nome].toLowerCase()) : { ok: false, motivo: 'é um webhook ou não está no servidor' };
        acao = ok ? `quarentena de ${opcoes().quarentenaMinutos} min` : `quarentena não aplicada: ${motivo}`;
      }
      await alertar(`${nome}:${id}`, `${NOMES_MODULOS[nome]}`, [campo('Canal', `<#${mensagem.channelId}>`),
        campo('Motivo', `${total} em até ${modulo.janela} s (limite: ${modulo.limite})`), campo('Origem', mensagem.webhookId ? 'webhook' : mensagem.author.bot ? 'bot' : 'membro'),
        campo('Ação', acao)], { id, user: mensagem.author });
    }
  }

  // Quarentenas vencidas: o castigo já caiu sozinho no Discord; falta retomar o cargo automático.
  async function conferirVencidas(servidor = servidorAtual) {
    const instante = agora();
    for (const contador of Object.values(contadores)) contador.limpar(instante, 600_000);
    for (const [chave, quando] of alertas) if (instante - quando >= SILENCIO_ALERTA) alertas.delete(chave);
    if (naoInformadas.length && !emSilencio('entradas') && !emSilencio('protecao')) {
      const aplicadas = naoInformadas;
      naoInformadas = [];
      await enviarLog({ title: 'Mais quarentenas aplicadas', color: VERMELHO, fields: [campo('Quantidade', aplicadas.length), campo('Quem', listar(aplicadas))] }, 'antirraid');
    }
    if (!servidor || encerrando) return;
    for (const [id, { ate }] of Object.entries(estado.quarentenas)) {
      if (ate > instante) continue;
      try { await liberar(servidor, id); }
      catch (erro) { registrarErro(`Falha ao encerrar a quarentena vencida de ${id}`, erro); }
    }
  }

  async function encerrarTudo(servidor) {
    estado.manual = null;
    ondaAte = 0;
    entradas = [];
    gravar();
    const total = { liberado: 0, mantido: 0, saiu: 0, falha: 0 };
    const pendentes = [];
    for (const id of Object.keys(estado.quarentenas)) {
      try { total[await liberar(servidor, id)]++; }
      catch (erro) { registrarErro(`Falha ao desfazer a quarentena de ${id}`, erro); total.falha++; pendentes.push(id); }
    }
    return { ...total, pendentes };
  }

  return {
    aoEntrar, aoReceberMensagem, problemaQuarentena, protegendo, conferirVencidas,
    emQuarentena: id => Object.hasOwn(estado.quarentenas, id),
    quarentenas: () => Object.entries(estado.quarentenas).map(([id, dados]) => ({ id, ...dados })),
    manual: () => estado.manual,
    // Um moderador tirou ou trocou o castigo: a decisão dele vale e o antirraid deixa de cuidar desse membro.
    async aoAtualizarMembro(_, membro) {
      const registro = estado.quarentenas[membro.id];
      if (membro.guild.id !== configuracao.idServidor || !registro?.aplicada || registro.ate <= agora() || mesmoPrazo(membro, registro)) return;
      await encerrarQuarentena(membro.id, membro);
      await enviarLog({ title: 'Quarentena alterada pela moderação', color: VERMELHO, usuario: { id: membro.id, user: membro.user },
        fields: [campo('Situação', 'o antirraid não vai mais mexer no castigo dessa pessoa')] }, 'antirraid');
    },
    async ativar(servidor, usuario) {
      servidorAtual = servidor;
      const { entradas: modulo } = opcoes().modulos;
      const problema = modulo.acao === 'quarentena' ? await problemaQuarentena(servidor) : null;
      if (problema) return `Proteção não ativada: ${problema}.`;
      estado.manual = { idAutor: usuario.id, desde: agora() };
      gravar();
      await enviarLog({ title: 'Proteção ativada', color: VERMELHO, responsavel: { id: usuario.id, user: usuario },
        fields: [campo('Ação para quem entrar', modulo.acao === 'quarentena' ? `quarentena de ${opcoes().quarentenaMinutos} min` : 'somente alerta')] }, 'antirraid');
      return modulo.acao === 'quarentena' ? `Proteção ativada: quem entrar fica em quarentena por ${opcoes().quarentenaMinutos} min.`
        : `Proteção ligada só para alertar: ninguém será restringido. Para restringir, mude a ação de entradas em \`${configuracao.prefixo}raid\`.`;
    },
    async desativar(servidor, usuario) {
      servidorAtual = servidor;
      if (encerrando) return 'A proteção já está sendo encerrada.';
      encerrando = encerrarTudo(servidor);
      let resultado;
      try { resultado = await encerrando; }
      finally { encerrando = null; }
      const { liberado, mantido, saiu, falha, pendentes } = resultado;
      await enviarLog({ title: 'Proteção encerrada', color: 0x57f287, responsavel: { id: usuario.id, user: usuario },
        fields: [campo('Liberados', liberado), campo('Mantidos por mudança da moderação', mantido), campo('Já tinham saído', saiu), campo('Não revertidos', falha ? listar(pendentes) : 0)] }, 'antirraid');
      return `Proteção encerrada. ${liberado} liberados${mantido ? `; ${mantido} mantidos porque a moderação mudou o castigo` : ''}${
        falha ? `; ${falha} não puderam ser revertidos. Tente de novo` : ''}.`;
    },
    async descrever(servidor) {
      const { modulos } = opcoes();
      const quantidade = Object.keys(estado.quarentenas).length;
      const usaQuarentena = Object.values(modulos).some(({ ativo, acao }) => ativo && acao === 'quarentena');
      const problema = usaQuarentena ? await problemaQuarentena(servidor) : null;
      return { protecao: estado.manual ? `ativada por <@${estado.manual.idAutor}> <t:${Math.floor(estado.manual.desde / 1000)}:R>`
        : agora() < ondaAte ? `ligada por entradas em massa, até <t:${Math.ceil(ondaAte / 1000)}:R>` : 'desligada', quantidade, usaQuarentena, problema };
    },
    iniciar(servidor) {
      servidorAtual = servidor;
      relogio ??= setInterval(() => conferirVencidas().catch(erro => registrarErro('Falha ao conferir quarentenas', erro)), CONFERIR);
      return conferirVencidas();
    },
    encerrar() { clearInterval(relogio); relogio = null; },
  };
}
