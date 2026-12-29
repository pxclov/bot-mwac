const SEM_MENCOES = { parse: [], repliedUser: false };
const MAXIMO_LEMBRADOS = 2000;

// Erro de quem digitou: a mensagem pode ser mostrada no chat.
export class ErroUso extends Error {}

const escapar = texto => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "m!ban @x motivo" vira { nome: 'ban', texto: '@x motivo' }; o texto mantém espaços e quebras de linha.
export function separarComando(prefixo, conteudo) {
  const partes = new RegExp(`^\\s*${escapar(prefixo)}([^\\s]+)(?:\\s([\\s\\S]*))?$`, 'i').exec(conteudo);
  return partes ? { nome: partes[1].toLowerCase(), texto: partes[2] ?? '' } : null;
}

// cl e tomalerda também valem sem prefixo, mas só sozinhos ou com um número: frases comuns não são comandos.
export function separarLimpeza(prefixo, conteudo) {
  const comPrefixo = separarComando(prefixo, conteudo);
  if (comPrefixo) return ['cl', 'tomalerda'].includes(comPrefixo.nome) ? comPrefixo : null;
  const solto = /^\s*(cl|tomalerda)(?:\s+([-+]?\d+(?:[.,]\d+)?))?\s*$/i.exec(conteudo);
  return solto ? { nome: solto[1].toLowerCase(), texto: solto[2] ?? '' } : null;
}

export function lerQuantidade(texto) {
  const valor = texto.trim();
  if (!valor) return null;
  if (!/^\d+$/.test(valor) || !Number.isSafeInteger(Number(valor)) || Number(valor) < 1) {
    throw new ErroUso('A quantidade precisa ser um número inteiro maior que zero.');
  }
  return Number(valor);
}

export const lerUsuario = texto => /^(?:<@!?(\d{17,20})>|(\d{17,20}))$/.exec(texto)?.slice(1).find(Boolean) ?? null;
export const lerCanal = texto => /^(?:<#(\d{17,20})>|(\d{17,20}))$/.exec(texto)?.slice(1).find(Boolean) ?? null;
// Separa a primeira palavra e mantém o resto exatamente como foi escrito.
export function primeiraPalavra(texto) {
  const partes = /^\s*(\S+)(?:\s([\s\S]*))?$/.exec(texto);
  return partes ? [partes[1], partes[2] ?? ''] : ['', ''];
}

// Responde à mensagem do comando; as chamadas seguintes editam a mesma resposta.
export function criarResposta(mensagem) {
  let enviada = null;
  const montar = dados => ({ ...(typeof dados === 'string' ? { content: dados } : dados), allowedMentions: SEM_MENCOES });
  const enviar = async dados => { enviada = await mensagem.reply({ ...montar(dados), failIfNotExists: false }); return enviada; };
  return async dados => {
    if (!enviada) return enviar(dados);
    try { await enviada.edit(montar(dados)); return enviada; }
    catch (erro) {
      if (erro.code !== 10008) throw erro;
      return enviar(dados); // Alguém apagou a resposta: o resultado sai em outra, sem refazer a operação.
    }
  };
}

export function criarRoteador({ configuracao, comandos, limpar, registrarErro, restrito = () => false }) {
  const vistos = new Set();
  // Após uma reconexão o Discord pode repetir o evento; um comando nunca roda duas vezes.
  function repetido(id) {
    if (vistos.has(id)) return true;
    vistos.add(id);
    if (vistos.size > MAXIMO_LEMBRADOS) vistos.delete(vistos.values().next().value);
    return false;
  }

  return async mensagem => {
    if (mensagem.guildId !== configuracao.idServidor || !mensagem.guild || mensagem.author.bot || mensagem.webhookId) return;
    const { prefixo } = configuracao;
    const limpeza = separarLimpeza(prefixo, mensagem.content);
    const pedido = limpeza ?? separarComando(prefixo, mensagem.content);
    if (!pedido || repetido(mensagem.id)) return;
    const comando = { ...pedido, prefixo, id: mensagem.id, mensagem, guild: mensagem.guild, guildId: mensagem.guildId,
      channel: mensagem.channel, user: mensagem.author, responder: criarResposta(mensagem) };
    if (restrito(mensagem.author.id)) {
      await comando.responder('Você está impedido de usar os comandos do mwac.').catch(erro => registrarErro('Falha ao responder a uma pessoa restrita', erro));
      return;
    }
    const definicao = Object.hasOwn(comandos, pedido.nome) ? comandos[pedido.nome] : null;
    try {
      if (limpeza) await limpar(comando, lerQuantidade(limpeza.texto));
      else if (!definicao) await comando.responder(`Comando desconhecido. Use \`${prefixo}ajuda\`.`);
      else if (definicao.exigeTexto && !pedido.texto.trim()) throw new ErroUso('');
      else await definicao.executar(comando);
    } catch (erro) {
      const uso = limpeza ? `${prefixo}${pedido.nome} 20` : definicao?.uso ? `${prefixo}${definicao.uso}` : null;
      if (!(erro instanceof ErroUso)) registrarErro(`Falha em ${prefixo}${pedido.nome}`, erro);
      try {
        await comando.responder(erro instanceof ErroUso
          ? [erro.message, uso && `Use assim: \`${uso}\``].filter(Boolean).join('\n')
          : `Não consegui concluir o \`${prefixo}${pedido.nome}\`. Confira o que aconteceu antes de tentar de novo.`);
      } catch (falha) { registrarErro(`Falha ao responder a ${prefixo}${pedido.nome}`, falha); }
    }
  };
}

export const montarAjuda = prefixo => ['**mwac — comandos**',
  ['cl', 'cl 20', 'tomalerda 20'], ['ban @pessoa motivo', 'nuke'], ['match @pessoa', 'ig', 'addinfluencer @pessoa'], ['falar #canal texto', 'panela'],
  ['bl @pessoa motivo', 'bl ver @pessoa', 'bl liberar @pessoa'], ['restringir @pessoa motivo', 'restringir liberar @pessoa'],
  ['backup', 'backupgeral ID_CATEGORIA', 'recuperar'], ['config', 'canais', 'proteger', 'raid status'],
].map(linha => typeof linha === 'string' ? linha : linha.map(item => `\`${prefixo}${item}\``).join(' · ')).join('\n');
