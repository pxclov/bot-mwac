import { ErroUso } from './comandos.js';
import { criarLimpeza, montarResumo } from './limpeza.js';
import { permissoesAusentes } from './permissoes.js';

const plural = (total, texto) => `${total} ${total === 1 ? texto : texto.replace('mensagem', 'mensagens')}`;

export function criarComandoLimpeza({ enviarLog, registrarErro, controle, pastaTemporaria, limiteParte, agora = Date.now }) {
  const emAndamento = new Map();
  const limpar = criarLimpeza({ enviarLog, registrarErro, controle, pastaTemporaria, agora, limiteParte });
  let encerrando = false;

  // Os avisos vão para o canal de origem, então nunca citam o que foi arquivado.
  function avisoDoResultado({ erro, arquivada, falhas, editadas }) {
    if (erro?.code === 'ARQUIVO_NAO_ENVIADO') return 'Nada foi apagado: não consegui guardar a cópia das mensagens. Avise um administrador.';
    if (erro && !arquivada) return 'A limpeza falhou e nada foi apagado. Confira as permissões do bot.';
    if (erro) return 'A limpeza parou no meio e pode ter apagado parte das mensagens.';
    if (!falhas && !editadas) return null; // Deu tudo certo: o comando já sumiu do chat.
    return `Limpeza parcial: ${[falhas && `não consegui apagar ${plural(falhas, 'mensagem')}`,
      editadas && `mantive ${plural(editadas, 'mensagem')} que mudaram durante a limpeza`].filter(Boolean).join(' e ')}.`;
  }

  async function executar(comando, quantidade) {
    const { mensagem, guild, channel: canal, user } = comando;
    const membroBot = guild.members.me ?? await guild.members.fetchMe();
    const faltam = permissoesAusentes(canal, membroBot, ['ViewChannel', 'ReadMessageHistory', 'ManageMessages']);
    if (faltam.length) { await comando.responder(`Falta ao bot neste canal: ${faltam.join(', ')}.`); return; }
    // Sem ter onde guardar o arquivo, nem vale a pena ler o histórico.
    const motivo = enviarLog.motivoBloqueio('mensagens');
    if (motivo) {
      registrarErro(`Limpeza não iniciada no canal ${canal.id}`, new Error(`logs de mensagens: ${motivo}`));
      await comando.responder(avisoDoResultado({ erro: { code: 'ARQUIVO_NAO_ENVIADO' } }));
      return;
    }
    const nomeComando = mensagem.content.trim().toLowerCase();
    const verificarAcesso = () => { if (encerrando) throw new Error('o bot está sendo encerrado'); };
    const resultado = await limpar({ mensagem, nomeComando, quantidade, verificarAcesso });
    if (resultado.erro) registrarErro(`Falha na limpeza do canal ${canal.id}`, resultado.erro);
    const envio = await enviarLog(montarResumo({ mensagem, nomeComando, quantidade, resultado }), 'mensagens');
    if (envio?.ok !== true) registrarErro(`Resumo da limpeza do canal ${canal.id} não enviado`, new Error(envio?.motivo ?? 'envio sem confirmação'));
    const aviso = avisoDoResultado(resultado);
    if (aviso) await comando.responder(aviso);
    if (!resultado.arquivada) return;
    await enviarLog({ title: 'Limpeza de mensagens', color: 0x5865f2, usuario: { id: user.id, user },
      fields: [{ name: 'Canal', value: `<#${canal.id}>` }, { name: 'Mensagens apagadas', value: String(resultado.apagadas) },
        { name: 'Comando', value: nomeComando }] }, 'limpeza');
  }

  return Object.assign(async (comando, quantidade) => {
    const { channel: canal, user, mensagem } = comando;
    if (canal.isThread?.() && mensagem.id === canal.id) throw new ErroUso('Envie o comando como uma resposta neste tópico.');
    const chave = `${canal.id}:${user.id}`;
    if (emAndamento.has(chave)) { await comando.responder('Sua limpeza anterior ainda não terminou.'); return; }
    const limpeza = executar(comando, quantidade);
    emAndamento.set(chave, limpeza);
    try { await limpeza; }
    finally { emAndamento.delete(chave); }
  }, {
    // Para de apagar e espera o registro da limpeza parcial sair.
    async encerrar() {
      encerrando = true;
      await Promise.allSettled(emAndamento.values());
    },
  });
}
