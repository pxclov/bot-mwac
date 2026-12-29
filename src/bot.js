import { join } from 'node:path';
import { Events, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { criarAcessos } from './acessos.js';
import { criarAntirraid, NOMES_MODULOS } from './antirraid.js';
import { criarTelasAntirraid } from './antirraid-painel.js';
import { removerTemporariosAntigos } from './arquivo-limpeza.js';
import { criarBackup, criarComandosBackup, criarDadosBackup } from './backup.js';
import { criarBackupMensagens } from './backup-mensagens.js';
import { criarTelasBackup } from './backup-painel.js';
import { criarComandoBan } from './ban.js';
import { criarBarrinhas } from './barrinhas.js';
import { criarBlacklist } from './blacklist.js';
import { criarGestorCanais } from './canais-servidor.js';
import { criarCargoAutomatico } from './cargo-automatico.js';
import { criarCargosCall } from './cargos-call.js';
import { ErroUso, criarRoteador, montarAjuda } from './comandos.js';
import { criarTelasConfig } from './config-painel.js';
import { registrarHistorico } from './configuracao.js';
import { criarControleExclusoes } from './controle-exclusoes.js';
import { criarEnviadorLogs } from './enviar-log.js';
import { criarEstadoLogs } from './estado-logs.js';
import { criarEventosServidor } from './eventos-servidor.js';
import { criarComandoFalar } from './falar.js';
import { iconeEmTexto, prepararIconesBot } from './icones.js';
import { criarInstagram } from './instagram.js';
import { criarDadosInstagram } from './instagram-dados.js';
import { criarComandoLimpeza } from './limpeza-comando.js';
import { criarLogsMensagens } from './logs-mensagens.js';
import { criarComandoMatch } from './match.js';
import { criarComandoNuke, criarDiarioNuke } from './nuke.js';
import { criarComandoInfluencer, criarComandoPanela } from './panela.js';
import { criarPaineis } from './paineis.js';
import { ehAdministrador, problemaCargo, problemaInstagram } from './permissoes.js';
import { criarComandosPunicao } from './punicoes-comandos.js';
import { criarRestricoes } from './restricoes.js';

// Liga todos os módulos a um cliente do Discord. Não faz login nem lê o ambiente, então os testes usam a mesma ligação.
export function criarBot({ cliente, configuracao, pasta, registrarErro, informar = console.log }) {
  const temporarios = join(pasta, 'temporarios-limpeza');
  const estadoLogs = criarEstadoLogs({ cliente, configuracao, registrarErro, informar });
  const enviarLog = criarEnviadorLogs({ cliente, configuracao, estadoLogs, registrarErro });
  const controle = criarControleExclusoes();
  let cargo, cargosCall;
  let encerrando = false;
  const antirraid = criarAntirraid({ configuracao, enviarLog, registrarErro, pasta, aoLiberar: membro => cargo.atribuir(membro) });
  const blacklist = criarBlacklist({ configuracao, enviarLog, registrarErro, pasta, aoLiberar: async (membro, { cargoAutomatico }) => {
    if (cargoAutomatico) await cargo.atribuir(membro); // Quem já era membro só recebe de volta o que tinha.
    await cargosCall.ajustar(membro);
  } });
  // Cargo automático e de call nunca passam por cima de uma quarentena ou da blacklist.
  const retido = id => antirraid.emQuarentena(id) ? 'Retido pela quarentena do antirraid.' : blacklist.ativa(id) ? 'Retido pela blacklist de cargos.' : null;
  cargo = criarCargoAutomatico({ configuracao, registrarErro, retido: id => { blacklist.segurarAutomatico(id); return retido(id); } });
  cargosCall = criarCargosCall({ configuracao, enviarLog, registrarErro, retido });
  const acessos = criarAcessos({ configuracao, registrarErro, enviarLog, blacklist });
  const restricoes = criarRestricoes({ pasta });
  const barrinhas = criarBarrinhas({ configuracao, registrarErro, pasta });
  const punicoes = criarComandosPunicao({ configuracao, blacklist, restricoes, enviarLog });
  const eventos = criarEventosServidor({ configuracao, enviarLog, registrarErro });
  const logsMensagens = criarLogsMensagens({ configuracao, enviarLog, controle });
  const instagram = criarInstagram({ configuracao, registrarErro, dados: criarDadosInstagram({ caminho: join(pasta, 'instagram.json') }) });
  const dadosBackup = criarDadosBackup({ caminho: join(pasta, 'backups.json') });
  const mensagensBackup = criarBackupMensagens({ pasta: join(pasta, 'mensagens'), dados: dadosBackup, idServidor: configuracao.idServidor, registrarErro });
  const backup = criarBackup({ dados: dadosBackup, mensagens: mensagensBackup, configuracao, registrarErro, enviarLog });
  const diario = criarDiarioNuke({ pasta });
  const paineis = criarPaineis({ configuracao, registrarErro });
  const limpar = criarComandoLimpeza({ enviarLog, registrarErro, controle, pastaTemporaria: temporarios });

  const abrirBackup = (comando, tela) => paineis.abrir({ comando, tela, telas: criarTelasBackup({ backup, configuracao, registrarErro }) });
  const comandosBackup = criarComandosBackup({ backup, abrirPainel: abrirBackup });

  async function aoRaid(comando) {
    const pedido = comando.texto.trim().toLowerCase();
    if (!pedido) { await paineis.abrir({ comando, telas: criarTelasAntirraid({ configuracao, antirraid }) }); return; }
    if (!['status', 'ativar', 'desativar'].includes(pedido)) throw new ErroUso('Use status, ativar ou desativar.');
    if (!await ehAdministrador(comando.guild, comando.user.id)) { await comando.responder(`Somente administradores podem usar \`${comando.prefixo}raid\`.`); return; }
    if (pedido !== 'status') { await comando.responder(await antirraid[pedido](comando.guild, comando.user)); return; }
    const { protecao, quantidade, usaQuarentena, problema } = await antirraid.descrever(comando.guild);
    const ligados = Object.entries(configuracao.antirraid.modulos).filter(([, { ativo }]) => ativo).map(([nome]) => NOMES_MODULOS[nome].toLowerCase());
    await comando.responder([`Proteção: ${protecao}. Em quarentena: ${quantidade}.`,
      `Detecções: ${ligados.join(', ') || 'nenhuma'}. Ação: ${usaQuarentena ? 'quarentena em pelo menos um módulo' : 'somente alertar'}.`,
      problema && `${iconeEmTexto('aviso')}A quarentena não funciona: ${problema}.`,
      !configuracao.idsCanaisLogs.antirraid && `${iconeEmTexto('pendente')}Sem canal para os alertas. Escolha em \`${comando.prefixo}config\`.`].filter(Boolean).join('\n'));
  }

  const abrirConfig = comando => paineis.abrir({ comando, telas: criarTelasConfig({ configuracao, estadoLogs, antirraid, acessos, barrinhas }) });
  const comandos = {
    ajuda: { executar: comando => comando.responder(montarAjuda(comando.prefixo)) },
    config: { executar: abrirConfig },
    painel: { executar: abrirConfig },
    panela: { executar: criarComandoPanela({ configuracao, acessos, paineis }) },
    addinfluencer: { uso: 'addinfluencer @pessoa', exigeTexto: true, executar: criarComandoInfluencer({ configuracao, acessos }) },
    bl: { uso: 'bl @pessoa motivo', executar: punicoes.bl },
    restringir: { uso: 'restringir @pessoa motivo', executar: punicoes.restringir },
    ban: { uso: 'ban @pessoa motivo', exigeTexto: true, executar: criarComandoBan({ configuracao, blacklist, registrarErro }) },
    nuke: { executar: criarComandoNuke({ configuracao, estadoLogs, enviarLog, registrarErro, diario, backup }) },
    canais: { executar: criarGestorCanais({ configuracao, estadoLogs, registrarErro }) },
    backup: { uso: 'backup #canal true', executar: comandosBackup.backup },
    backupgeral: { uso: 'backupgeral ID_CATEGORIA', exigeTexto: true, executar: comandosBackup.backupgeral },
    recuperar: { uso: 'recuperar ID', executar: comandosBackup.recuperar },
    falar: { uso: 'falar #canal texto', exigeTexto: true, executar: criarComandoFalar({ configuracao, registrarErro }) },
    match: { uso: 'match @pessoa', exigeTexto: true, executar: criarComandoMatch({ registrarErro }) },
    ig: { uso: 'ig', executar: instagram.aoPublicar },
    raid: { uso: 'raid status', executar: aoRaid },
    proteger: { uso: 'proteger status', executar: aoRaid },
  };
  const rotear = criarRoteador({ configuracao, comandos, limpar, registrarErro, restrito: restricoes.restrito });

  const historico = registrarHistorico({ pasta, registrarErro });
  configuracao.aoAlterar(registro => {
    historico(registro);
    const servidor = cliente.guilds.cache.get(configuracao.idServidor);
    if (servidor) cargosCall.aoAlterar(servidor, registro)?.catch(erro => registrarErro('Falha ao ajustar os cargos de call', erro));
    const mostrar = valor => valor === null ? 'nenhum' : typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
    enviarLog({ title: 'Configuração alterada', responsavel: { id: registro.idAutor, user: cliente.users.cache.get(registro.idAutor) },
      fields: [{ name: 'Origem', value: registro.origem }, ...registro.mudancas.map(({ campo, de, para }) => ({ name: campo, value: `${mostrar(de)} → ${mostrar(para)}` }))] }, 'configuracao');
  });

  const doServidor = guildId => guildId === configuracao.idServidor;
  // Cada parte trata o próprio evento: a falha de uma não impede as outras.
  function observar(evento, ...manipuladores) {
    for (const manipulador of manipuladores) {
      cliente.on(evento, (...argumentos) => { Promise.resolve().then(() => manipulador(...argumentos)).catch(erro => registrarErro(evento, erro)); });
    }
  }
  observar(Events.GuildMemberAdd, async membro => {
    if (!doServidor(membro.guild.id)) return;
    // A quarentena decide antes do cargo; e nenhuma falha dela impede o cargo de quem não ficou retido.
    await antirraid.aoEntrar(membro).catch(erro => registrarErro('Falha no antirraid ao receber um membro', erro));
    await eventos.aoEntrarMembro(membro, await cargo.atribuir(membro));
  });
  observar(Events.GuildMemberUpdate, cargo.aoAtualizarMembro, antirraid.aoAtualizarMembro,
    (anterior, atual) => doServidor(atual.guild.id) ? blacklist.aoAtualizarMembro(anterior, atual) : null);
  observar(Events.GuildMemberRemove, eventos.aoSairMembro);
  observar(Events.VoiceStateUpdate, eventos.aoAtualizarVoz, cargosCall.aoAtualizarVoz);
  observar(Events.InviteCreate, eventos.aoCriarConvite);
  observar(Events.GuildAuditLogEntryCreate, eventos.aoCriarRegistroAuditoria);
  observar(Events.MessageCreate, mensagensBackup.guardar, antirraid.aoReceberMensagem, barrinhas.aoReceberMensagem,
    mensagem => restricoes.restrito(mensagem.author?.id) ? null : instagram.aoReceberMensagem(mensagem),
    mensagem => encerrando ? null : rotear(mensagem));
  observar(Events.MessageUpdate, logsMensagens.aoEditar, (_, mensagem) => mensagensBackup.guardar(mensagem));
  observar(Events.MessageDelete, logsMensagens.aoApagar, instagram.aoExcluirMensagem);
  observar(Events.MessageBulkDelete, logsMensagens.aoApagarLote,
    mensagens => Promise.all([...mensagens.values()].map(instagram.aoExcluirMensagem)));
  observar(Events.ChannelUpdate, (_, canal) => backup.atualizar(canal));
  observar(Events.ChannelDelete, backup.atualizar, canal => doServidor(canal.guildId) ? instagram.aoExcluirCanal(canal) : null);
  observar(Events.InteractionCreate, async interacao => {
    // Vale também para painéis abertos antes da restrição.
    const recusa = encerrando ? 'O bot está sendo reiniciado.' : restricoes.restrito(interacao.user.id) ? 'Você está impedido de usar o mwac.' : null;
    if (recusa) { if (interacao.isRepliable()) await interacao.reply({ content: recusa, flags: MessageFlags.Ephemeral }); return; }
    if (!await paineis.aoInteragir(interacao)) await instagram.aoInteragir(interacao);
  });
  cliente.on(Events.Error, erro => registrarErro('Discord', erro));
  cliente.on(Events.ShardError, erro => registrarErro('Conexão', erro));

  return {
    configuracao, enviarLog, estadoLogs, antirraid, backup, paineis, blacklist, restricoes, cargosCall,
    async iniciar() {
      await removerTemporariosAntigos(temporarios).catch(erro => registrarErro('Não foi possível remover temporários antigos da limpeza', erro));
      const servidor = await cliente.guilds.fetch(configuracao.idServidor);
      const membroBot = await servidor.members.fetchMe();
      estadoLogs.iniciar();
      await estadoLogs.validarTudo();
      // Um recurso com problema fica pendente e aparece em m!config; o resto do bot continua funcionando.
      const avisarRecurso = (variavel, problema) => { if (problema) registrarErro(variavel, new Error(problema)); };
      if (configuracao.recursos.logs && !membroBot.permissions.has(PermissionFlagsBits.ViewAuditLog)) avisarRecurso('Logs de moderação', 'o bot precisa de Ver Registro de Auditoria');
      if (configuracao.idCargoMembro) avisarRecurso('ID_CARGO_MEMBRO', problemaCargo(await servidor.roles.fetch(configuracao.idCargoMembro), servidor, membroBot));
      if (configuracao.idCanalInstagram) avisarRecurso('ID_CANAL_INSTAGRAM', await problemaInstagram(servidor, configuracao.idCanalInstagram, membroBot));
      const divergentes = configuracao.divergencias();
      if (divergentes.length) informar(`Valem as opções salvas pelo Discord, e não estas do ambiente: ${divergentes.join(', ')}.`);
      for (const { antigo, novo, etapa } of diario.listar()) registrarErro('Nuke para conferir', new Error(`canal ${antigo}, cópia ${novo}: ${etapa}`));
      await prepararIconesBot(cliente, registrarErro);
      await instagram.preparar(cliente);
      await backup.preparar(servidor);
      await antirraid.iniciar(servidor);
      await blacklist.iniciar(servidor);
      const conferirCall = () => cargosCall.reconciliar(servidor).catch(erro => registrarErro('Falha ao conferir os cargos de call', erro));
      await conferirCall();
      observar(Events.GuildAvailable, disponivel => doServidor(disponivel.id) ? conferirCall() : null); // Quem saiu da call durante uma queda não gera evento.
      const semArquivo = enviarLog.motivoBloqueio('mensagens');
      if (semArquivo) informar(`Limpezas indisponíveis (ID_CANAL_MENSAGENS): ${semArquivo}.`);
      informar(`mwac conectado como ${cliente.user.tag}. Prefixo: ${configuracao.prefixo}`);
      await enviarLog({ title: 'Bot online', description: 'Bot iniciado.' }, 'status');
    },
    async encerrar() {
      encerrando = true;
      await limpar.encerrar();
      antirraid.encerrar();
      blacklist.encerrar();
      await enviarLog({ title: 'Bot offline', description: 'Encerramento normal do bot.' }, 'status');
      estadoLogs.encerrar();
    },
  };
}
