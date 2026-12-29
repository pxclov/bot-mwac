import { ChannelType, PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import { gravarJson, lerJson } from './armazenamento.js';
import { ErroUso, lerCanal } from './comandos.js';
import { buscarCanal, ehAdministrador, permissoesAusentes } from './permissoes.js';
import { iconeEmTexto } from './icones.js';

const MEGA = 1024 * 1024;
// Limite de anexo conforme o nível de impulso do servidor.
const limiteUpload = servidor => ({ 2: 50 * MEGA, 3: 100 * MEGA })[servidor.premiumTier] ?? 10 * MEGA;
export const TIPOS_BACKUP = [ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildCategory];

export function criarDadosBackup({ caminho } = {}) {
  let registros = (caminho && lerJson(caminho, 'A lista de backups')) ?? {};
  for (const [id, registro] of Object.entries(registros)) {
    if (registro.id !== id || !registro.idServidor || !TIPOS_BACKUP.includes(registro.tipo)
      || typeof registro.nome !== 'string' || !Array.isArray(registro.permissoes)) throw new Error(`Backup inválido em ${caminho}: ${id}.`);
  }
  function gravar(proximos) {
    if (caminho) gravarJson(caminho, proximos);
    registros = proximos;
  }
  return {
    listar: () => structuredClone(Object.values(registros)),
    obter: id => registros[id] ? structuredClone(registros[id]) : null,
    salvar: (...novos) => gravar({ ...registros, ...Object.fromEntries(novos.map(registro => [registro.id, structuredClone(registro)])) }),
    remover(id) { const proximos = { ...registros }; delete proximos[id]; gravar(proximos); },
  };
}

export const copiarCanal = canal => ({ id: canal.id, idServidor: canal.guildId, nome: canal.name, tipo: canal.type,
  categoria: canal.parentId ?? null, posicao: canal.rawPosition ?? 0,
  topico: canal.topic ?? null, nsfw: canal.nsfw ?? false, intervalo: canal.rateLimitPerUser ?? 0,
  bitrate: canal.bitrate, limiteUsuarios: canal.userLimit, regiao: canal.rtcRegion, qualidadeVideo: canal.videoQualityMode,
  permissoes: [...canal.permissionOverwrites.cache.values()].map(regra => ({ id: regra.id, type: regra.type,
    allow: regra.allow.bitfield.toString(), deny: regra.deny.bitfield.toString() })),
  salvoEm: Date.now(), pendente: false, restauradoId: null });

export function formatarTamanho(bytes) {
  const [unidade, divisor] = bytes >= 1024 ** 3 ? ['GiB', 1024 ** 3] : bytes >= MEGA ? ['MiB', MEGA] : ['KiB', 1024];
  return `${(bytes / divisor).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${unidade}`;
}

// Operações de backup, usadas pelos comandos de texto e pelo painel. As funções devolvem o texto da resposta.
export function criarBackup({ dados, mensagens, configuracao, registrarErro, enviarLog = async () => {} }) {
  const ocupados = new Set();
  const doServidor = id => { const registro = dados.obter(id); return registro?.idServidor === configuracao.idServidor ? registro : null; };
  const salvarEstrutura = canal => ({ ...copiarCanal(canal), captura: dados.obter(canal.id)?.captura ?? null });
  const capturar = canal => { mensagens.capturar(canal).catch(erro => registrarErro(`Falha no histórico do canal ${canal.id}`, erro)); };
  const registrarAcao = (titulo, alvo, usuario) => enviarLog({ title: titulo, responsavel: { id: usuario.id, user: usuario },
    fields: [{ name: 'Canal ou categoria', value: String(alvo) }] }, 'backup');
  const emUso = id => ocupados.has(id) || mensagens.ocupado(id);

  // Por que o canal não pode entrar no backup agora, ou null.
  function impedimento(canal, membroBot) {
    if (emUso(canal.id) || dados.obter(canal.id)?.pendente) return 'recuperação pendente';
    const precisa = canal.type === ChannelType.GuildCategory ? ['ViewChannel'] : ['ViewChannel', 'ReadMessageHistory'];
    const faltam = permissoesAusentes(canal, membroBot, precisa);
    return faltam.length ? `falta ao bot ${faltam.join(' e ')}` : null;
  }

  async function ativar(servidor, idCanal, usuario) {
    const canal = await buscarCanal(servidor, idCanal);
    if (!TIPOS_BACKUP.includes(canal?.type)) return 'Escolha um canal de texto, voz ou categoria deste servidor.';
    const motivo = impedimento(canal, await servidor.members.fetchMe({ force: true }));
    if (motivo) return `Não dá para guardar <#${canal.id}>: ${motivo}.`;
    dados.salvar(salvarEstrutura(canal));
    capturar(canal);
    await registrarAcao('Backup ativado', `<#${canal.id}> (${canal.id})`, usuario);
    return `Backup ativado para <#${canal.id}>.${canal.type === ChannelType.GuildCategory ? ` Só a categoria; para os canais dela, use \`${configuracao.prefixo}backupgeral\`.` : ' O histórico está sendo copiado.'}`;
  }

  async function ativarCategoria(servidor, idCategoria, usuario) {
    const canais = await servidor.channels.fetch();
    const categoria = canais.get(idCategoria);
    if (categoria?.type !== ChannelType.GuildCategory) return 'Informe o ID de uma categoria deste servidor.';
    const membroBot = await servidor.members.fetchMe({ force: true });
    const motivo = impedimento(categoria, membroBot);
    if (motivo) return `Não dá para guardar <#${idCategoria}>: ${motivo}.`;
    const incluidos = [], ignorados = [];
    for (const canal of canais.values()) {
      if (canal?.parentId !== idCategoria) continue;
      const problema = [ChannelType.GuildText, ChannelType.GuildVoice].includes(canal.type) ? impedimento(canal, membroBot) : 'tipo não suportado';
      if (problema) ignorados.push(`<#${canal.id}>: ${problema}`);
      else incluidos.push(canal);
    }
    dados.salvar(salvarEstrutura(categoria), ...incluidos.map(salvarEstrutura));
    incluidos.forEach(capturar);
    await registrarAcao('Backup de categoria ativado', `<#${idCategoria}>: ${incluidos.length} canais`, usuario);
    return [`Backup ativado para <#${idCategoria}>, com ${incluidos.length} ${incluidos.length === 1 ? 'canal' : 'canais'}. O histórico está sendo copiado.`,
      ...(ignorados.length ? ['Ficaram de fora:', ...ignorados.slice(0, 10), ...(ignorados.length > 10 ? [`e mais ${ignorados.length - 10}`] : [])] : [])].join('\n');
  }

  async function remover(id, usuario) {
    const salvo = doServidor(id);
    if (!salvo) return 'Esse canal não tem backup.';
    if (emUso(id)) return 'Esse canal está sendo recuperado. Aguarde.';
    dados.remover(id);
    await mensagens.remover(id);
    await registrarAcao('Backup removido', `${salvo.nome} (${id})`, usuario);
    return `Backup de **${escapeMarkdown(salvo.nome)}** removido.`;
  }

  // Segue as recriações até a categoria que existe hoje, sem entrar em círculos.
  function localizarCategoria(canais, idCategoria) {
    const visitados = new Set();
    while (idCategoria && !visitados.has(idCategoria)) {
      visitados.add(idCategoria);
      const canal = canais.get(idCategoria);
      if (canal) return canal.type === ChannelType.GuildCategory ? canal : null;
      idCategoria = doServidor(idCategoria)?.restauradoId;
    }
    return null;
  }

  async function republicar(id, destino, usuario, atualizar) {
    await atualizar(`Canal <#${destino.id}> recuperado. Reenviando as mensagens…`);
    try {
      const resultado = await mensagens.restaurar(id, destino, limiteUpload(destino.guild));
      await registrarAcao('Histórico republicado', `<#${destino.id}>: ${resultado.mensagens} mensagens; ${resultado.falhas} anexos não reenviados`, usuario);
      return `Canal <#${destino.id}> recuperado, com ${resultado.mensagens} mensagens.${resultado.falhas ? ` ${resultado.falhas} anexos não puderam ser reenviados.` : ''}`;
    } catch (erro) {
      registrarErro(`A republicação do backup ${id} parou no meio`, erro);
      return erro.code === 'ENVIO_INCERTO'
        ? `Não sei se a última mensagem chegou em <#${destino.id}>. Confira o canal e resolva em \`${configuracao.prefixo}backup\`.`
        : `O canal <#${destino.id}> foi recriado, mas o reenvio parou no meio. Para continuar: \`${configuracao.prefixo}recuperar ${id}\`.`;
    }
  }

  async function recuperar(servidor, id, usuario, atualizar = async () => {}) {
    const salvo = doServidor(id);
    if (!salvo) return 'Não achei um backup com esse ID.';
    if (emUso(id)) return 'Esse canal já está sendo recuperado. Aguarde.';
    ocupados.add(id);
    try {
      const canais = await servidor.channels.fetch();
      if (salvo.restauradoId) {
        const destino = canais.get(salvo.restauradoId);
        if (!destino) return `O canal recuperado também foi apagado. Recupere pelo ID \`${salvo.restauradoId}\`.`;
        if ((await mensagens.republicacao(id, destino.id)).concluida) return `Esse backup já foi recuperado em <#${destino.id}>.`;
        return await republicar(id, destino, usuario, atualizar);
      }
      if (salvo.pendente) return `A recuperação anterior ficou incerta. Confira se o canal já foi recriado e resolva em \`${configuracao.prefixo}backup\`.`;
      if (canais.has(id)) return `<#${id}> ainda existe. Só recupero canais apagados.`;
      const bot = await servidor.members.fetchMe({ force: true });
      if (!bot.permissions.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles])) return 'O bot precisa de Gerenciar Canais e Gerenciar Cargos.';
      const cargos = await servidor.roles.fetch();
      if (salvo.permissoes.some(regra => regra.type === 0 && !cargos.has(regra.id))) {
        return 'Um cargo usado nas permissões foi apagado. Não recriei o canal para não abrir o acesso a quem não devia.';
      }
      const categoria = localizarCategoria(canais, salvo.categoria);
      if (salvo.categoria && !categoria) return `Recupere primeiro a categoria desse canal (\`${salvo.categoria}\`).`;
      dados.salvar({ ...salvo, pendente: true });
      let novo;
      try {
        novo = await servidor.channels.create({ name: salvo.nome, type: salvo.tipo, parent: categoria?.id ?? null, position: salvo.posicao,
          permissionOverwrites: salvo.permissoes.map(regra => ({ ...regra, allow: BigInt(regra.allow), deny: BigInt(regra.deny) })),
          ...(salvo.tipo === ChannelType.GuildText ? { topic: salvo.topico, nsfw: salvo.nsfw, rateLimitPerUser: salvo.intervalo } : {}),
          ...(salvo.tipo === ChannelType.GuildVoice ? { nsfw: salvo.nsfw, rateLimitPerUser: salvo.intervalo, bitrate: salvo.bitrate, userLimit: salvo.limiteUsuarios,
            rtcRegion: salvo.regiao, videoQualityMode: salvo.qualidadeVideo } : {}),
          reason: `Recuperação do backup ${id} por ${usuario.id}` });
      } catch (erro) {
        // Uma recusa 4xx confirma que nada foi criado; o resto exige conferir o servidor.
        if (erro.status >= 400 && erro.status < 500) dados.salvar({ ...salvo, pendente: false });
        registrarErro(`Falha ao recriar o canal do backup ${id}`, erro);
        return 'Não consegui confirmar a recriação do canal. Confira o servidor antes de tentar de novo.';
      }
      dados.salvar({ ...salvo, pendente: false, restauradoId: novo.id }, { ...copiarCanal(novo), captura: salvo.captura ?? null });
      await registrarAcao('Canal recuperado', `${salvo.nome}: ${id} → <#${novo.id}>`, usuario);
      if (salvo.tipo === ChannelType.GuildCategory) return `Categoria <#${novo.id}> recuperada.`;
      return await republicar(id, novo, usuario, atualizar);
    } finally { ocupados.delete(id); }
  }

  // Situação de um backup para o painel. "existe" diz se o canal original ainda está no servidor.
  async function situacao(registro, existe) {
    const { captura, restauradoId, tipo } = registro;
    const resumo = await mensagens.resumo(registro.id);
    const base = { registro, existe, resumo };
    if (registro.pendente) return { ...base, estado: 'pendente', rotulo: `${iconeEmTexto('aviso')}Recuperação pendente: a criação do canal ficou incerta` };
    if (restauradoId) {
      if (emUso(registro.id)) return { ...base, estado: 'recuperando', rotulo: `${iconeEmTexto('recuperar')}Reenviando as mensagens` };
      const { pendente, concluida } = await mensagens.republicacao(registro.id, restauradoId);
      if (tipo === ChannelType.GuildCategory || concluida) return { ...base, estado: 'recuperado', rotulo: `${iconeEmTexto('online')}Recuperado em <#${restauradoId}>` };
      return { ...base, estado: 'pendente', incerto: Boolean(pendente), rotulo: `${iconeEmTexto('aviso')}Recuperação pendente: o reenvio ${pendente ? 'tem uma mensagem incerta' : 'parou no meio'}` };
    }
    if (resumo.progresso) {
      return { ...base, estado: 'copiando', rotulo: resumo.progresso.estado === 'copiando'
        ? `${iconeEmTexto('tempo')}Copiando: ${resumo.progresso.lidas} mensagens lidas nesta captura` : `${iconeEmTexto('tempo')}Selecionado, esperando a vez` };
    }
    if (tipo === ChannelType.GuildCategory) return { ...base, estado: 'concluido', rotulo: `${iconeEmTexto('online')}Estrutura salva` };
    if (captura?.estado === 'falhou' || captura?.estado === 'copiando') return { ...base, estado: 'falhas', rotulo: `${iconeEmTexto('aviso')}Com falhas: histórico incompleto` };
    if (resumo.falhas) return { ...base, estado: 'falhas', rotulo: `${iconeEmTexto('aviso')}Com falhas: ${resumo.falhas} anexos faltando` };
    return captura?.estado === 'concluida' ? { ...base, estado: 'concluido', rotulo: `${iconeEmTexto('online')}Concluído` } : { ...base, estado: 'selecionado', rotulo: `${iconeEmTexto('tempo')}Selecionado, ainda sem captura` };
  }

  return {
    dados, ativar, ativarCategoria, remover, recuperar, situacao,
    ocupado: emUso,
    // Recaptura e tentativas rodam em segundo plano; o painel mostra o andamento.
    async recapturar(servidor, id) {
      const canal = await buscarCanal(servidor, id);
      if (!canal) return 'O canal não existe mais. O que já foi salvo continua guardado.';
      capturar(canal);
      return 'Captura iniciada.';
    },
    async repetirFaltantes(servidor, id) {
      const { recuperados, faltando } = await mensagens.repetirFaltantes(id, await buscarCanal(servidor, doServidor(id)?.id));
      return `${recuperados} anexos recuperados; ${faltando} ainda faltando.`;
    },
    // Depois de conferir o servidor: "chegou" vale para o canal recriado ou para a mensagem incerta.
    async resolver(id, chegou) {
      const salvo = doServidor(id);
      if (salvo?.restauradoId) await mensagens.resolverIncerto(id, salvo.restauradoId, chegou);
      else if (salvo?.pendente) dados.salvar({ ...salvo, pendente: false });
      return `Pronto. Use Recuperar para ${salvo?.restauradoId ? 'continuar o reenvio' : 'tentar de novo'}.`;
    },
    atualizar(canal) {
      if (canal.guildId !== configuracao.idServidor || !TIPOS_BACKUP.includes(canal.type)) return;
      const salvo = dados.obter(canal.id);
      if (salvo && !salvo.pendente && !salvo.restauradoId) dados.salvar(salvarEstrutura(canal));
    },
    // Depois de um nuke: o registro antigo fica intacto e o canal novo começa o próprio acompanhamento.
    acompanharNovo(idAntigo, novo) {
      const antigo = doServidor(idAntigo);
      if (!antigo || antigo.restauradoId) return;
      dados.salvar(copiarCanal(novo));
      capturar(novo);
    },
    async preparar(servidor) {
      for (const canal of (await servidor.channels.fetch()).values()) {
        const salvo = canal && doServidor(canal.id);
        if (!salvo || salvo.pendente || salvo.restauradoId) continue;
        dados.salvar(salvarEstrutura(canal));
        capturar(canal);
      }
    },
  };
}

// m!backup #canal true|false, m!backup id:ID guardar:false; sem argumentos, null abre o painel.
export function lerPedidoBackup(texto) {
  const partes = texto.trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return null;
  const pedido = { id: null, guardar: true };
  let informouGuardar = false;
  for (const parte of partes) {
    const valor = /^(?:guardar[:=])?(true|sim|false|nao|não)$/i.exec(parte);
    const id = lerCanal(parte.replace(/^(?:id|canal)[:=]/i, ''));
    if (valor && !informouGuardar) { pedido.guardar = /^(true|sim)$/i.test(valor[1]); informouGuardar = true; }
    else if (id && !pedido.id) pedido.id = id;
    else throw new ErroUso('Não entendi o pedido.');
  }
  if (!pedido.id) throw new ErroUso('Informe o canal ou o ID.');
  return pedido;
}

export function criarComandosBackup({ backup, abrirPainel }) {
  const somenteAdministrador = executar => async comando => {
    if (!await ehAdministrador(comando.guild, comando.user.id)) { await comando.responder('Somente administradores podem gerenciar backups.'); return; }
    await executar(comando);
  };
  const lerId = texto => { const id = lerCanal(texto.trim()); if (!id) throw new ErroUso('Informe o ID.'); return id; };
  return {
    backup: async comando => {
      const pedido = lerPedidoBackup(comando.texto);
      if (!pedido) { await abrirPainel(comando, 'inicio'); return; }
      await somenteAdministrador(async () => comando.responder(pedido.guardar
        ? await backup.ativar(comando.guild, pedido.id, comando.user) : await backup.remover(pedido.id, comando.user)))(comando);
    },
    backupgeral: somenteAdministrador(async comando => comando.responder(await backup.ativarCategoria(comando.guild, lerId(comando.texto), comando.user))),
    recuperar: async comando => {
      if (!comando.texto.trim()) { await abrirPainel(comando, 'apagados'); return; }
      const id = lerId(comando.texto);
      await somenteAdministrador(async () => {
        await comando.responder('Processando…');
        await comando.responder(await backup.recuperar(comando.guild, id, comando.user, comando.responder));
      })(comando);
    },
  };
}
