import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const LIMITE_ARQUIVO = 512 * 1024 * 1024;
const PRAZO_DOWNLOAD = 120_000;
const MARCA = '📜 Backup |';
const VAZIO = { mensagens: 0, arquivos: 0, falhas: 0, bytes: 0 };

export async function baixarArquivoBackup(url, caminho, tamanho) {
  const endereco = new URL(url);
  if (endereco.protocol !== 'https:' || !['cdn.discordapp.com', 'media.discordapp.net'].includes(endereco.hostname)) throw new Error('origem de anexo não permitida');
  if (tamanho > LIMITE_ARQUIVO) throw new Error('anexo excede 512 MiB');
  const resposta = await fetch(endereco, { redirect: 'error', signal: AbortSignal.timeout(PRAZO_DOWNLOAD) });
  let recebidos = 0;
  // Só números e cabeçalhos: o endereço assinado nunca vai para o terminal.
  const detalhes = () => `esperado=${tamanho ?? 'desconhecido'} bytes; recebido=${recebidos} bytes; HTTP=${resposta.status}; content-length=${
    resposta.headers.get('content-length') ?? 'ausente'}; content-encoding=${resposta.headers.get('content-encoding') ?? 'ausente'}; origem=${endereco.hostname}`;
  if (!resposta.ok || !resposta.body) throw new Error(`download recusado: ${detalhes()}`);
  const limitar = new Transform({ transform(parte, _, concluir) {
    recebidos += parte.length;
    concluir(recebidos > LIMITE_ARQUIVO ? new Error('anexo excede 512 MiB') : null, parte);
  } });
  try {
    await pipeline(Readable.fromWeb(resposta.body), limitar, createWriteStream(`${caminho}.tmp`));
    if (tamanho !== undefined && recebidos !== tamanho) throw new Error(`download incompleto: ${detalhes()}`);
    await rename(`${caminho}.tmp`, caminho);
  } finally { await rm(`${caminho}.tmp`, { force: true }); }
}

const contar = (registro, texto) => ({ mensagens: 1, arquivos: registro.anexos.filter(({ arquivo }) => arquivo).length,
  falhas: registro.anexos.filter(({ arquivo }) => !arquivo).length,
  bytes: Buffer.byteLength(texto) + registro.anexos.reduce((soma, { arquivo, tamanho }) => soma + (arquivo ? tamanho ?? 0 : 0), 0) });
const somar = (alvo, parcela, sinal = 1) => { for (const chave of Object.keys(VAZIO)) alvo[chave] += sinal * parcela[chave]; };

export function criarBackupMensagens({ pasta, dados, idServidor, registrarErro, baixar = baixarArquivoBackup, agora = Date.now }) {
  const raiz = resolve(pasta);
  const filas = new Map(), historicos = new Map(), restauracoes = new Map(), resumos = new Map(), repeticoes = new Map();
  const destinos = new Set();
  let filaCapturas = Promise.resolve();
  const selecionado = id => dados.obter(id)?.idServidor === idServidor;
  const ativo = id => { const registro = dados.obter(id); return registro?.idServidor === idServidor && !registro.restauradoId; };

  function caminho(...ids) {
    if (ids.some(id => !/^[\w.-]+$/.test(String(id)) || String(id).includes('..'))) throw new Error('caminho de backup inválido');
    const destino = resolve(raiz, ...ids.map(String));
    if (!destino.startsWith(raiz + sep)) throw new Error('caminho fora do backup');
    return destino;
  }
  async function lerTexto(arquivo) {
    try { return await readFile(arquivo, 'utf8'); }
    catch (erro) { if (erro.code === 'ENOENT') return null; throw erro; }
  }
  const ler = async (arquivo, padrao) => { const texto = await lerTexto(arquivo); return texto === null ? padrao : JSON.parse(texto); };
  async function gravarTexto(arquivo, texto) {
    await writeFile(`${arquivo}.tmp`, texto, { mode: 0o600 });
    await rename(`${arquivo}.tmp`, arquivo);
  }
  const gravar = (arquivo, valor) => gravarTexto(arquivo, JSON.stringify(valor));
  // Arquivos de mensagens em ordem cronológica; o ID do Discord cresce com o tempo.
  async function listarIds(id) {
    const nomes = await readdir(caminho(id)).catch(erro => { if (erro.code === 'ENOENT') return []; throw erro; });
    return nomes.filter(nome => /^\d+\.json$/.test(nome)).map(nome => nome.slice(0, -5)).sort((a, b) => BigInt(a) < BigInt(b) ? -1 : 1);
  }

  // Conta o que há em disco uma vez por canal; depois cada gravação ajusta os números.
  function totais(id) {
    if (!resumos.has(id)) {
      const contagem = (async () => {
        const total = { ...VAZIO };
        for (const idMensagem of await listarIds(id)) {
          const texto = await lerTexto(caminho(id, `${idMensagem}.json`));
          if (texto !== null) somar(total, contar(JSON.parse(texto), texto));
        }
        return total;
      })();
      resumos.set(id, contagem);
      contagem.catch(() => resumos.delete(id));
    }
    return resumos.get(id);
  }

  // Uma tarefa por vez em cada mensagem: edição, captura e nova tentativa nunca se atropelam.
  function enfileirar(idCanal, idMensagem, tarefa) {
    const chave = `${idCanal}:${idMensagem}`;
    const atual = (filas.get(chave) ?? Promise.resolve()).catch(() => {}).then(tarefa);
    filas.set(chave, atual);
    return atual.finally(() => { if (filas.get(chave) === atual) filas.delete(chave); });
  }
  const esperarFilas = id => Promise.allSettled([...filas.entries()].filter(([chave]) => chave.startsWith(`${id}:`)).map(([, fila]) => fila));

  async function gravarRegistro(id, registro, anterior) {
    const total = await totais(id);
    const texto = JSON.stringify(registro);
    await gravarTexto(caminho(id, `${registro.id}.json`), texto);
    const contagem = contar(registro, texto);
    if (anterior) somar(total, anterior, -1);
    somar(total, contagem);
    return contagem;
  }

  async function salvarAnexos(id, registro, contagem) {
    for (const anexo of registro.anexos) {
      if (!selecionado(id)) return contagem;
      const destino = caminho(id, `${anexo.id}.bin`);
      const salvo = anexo.arquivo && await stat(destino).catch(() => null);
      if (salvo && (anexo.tamanho === undefined || salvo.size === anexo.tamanho)) continue;
      try {
        await baixar(anexo.url, destino, anexo.tamanho);
        Object.assign(anexo, { arquivo: `${anexo.id}.bin`, erro: null });
      } catch (erro) {
        Object.assign(anexo, { arquivo: null, erro: 'Não foi possível salvar o arquivo' });
        registrarErro(`Falha ao guardar o anexo ${anexo.id} do canal ${id}`, erro);
      }
      if (selecionado(id)) contagem = await gravarRegistro(id, registro, contagem);
    }
    return contagem;
  }

  function guardar(mensagem) {
    const id = mensagem.channelId;
    if (mensagem.guildId !== idServidor || !ativo(id)) return Promise.resolve();
    if (mensagem.author?.id === mensagem.client?.user?.id && mensagem.content?.startsWith(MARCA)) return Promise.resolve();
    return enfileirar(id, mensagem.id, async () => {
      // Uma tarefa já aceita termina mesmo se o canal acabou de ser recuperado; remover o backup cancela a gravação.
      if (!selecionado(id)) return;
      if (mensagem.partial) mensagem = await mensagem.fetch();
      await mkdir(caminho(id), { recursive: true });
      const textoAntigo = await lerTexto(caminho(id, `${mensagem.id}.json`));
      const antigo = textoAntigo && JSON.parse(textoAntigo);
      const versao = mensagem.editedTimestamp ?? mensagem.createdTimestamp;
      if (antigo && antigo.versao > versao) return;
      const registro = { id: mensagem.id, idCanal: id, autor: mensagem.author?.username ?? 'desconhecido',
        idAutor: mensagem.author?.id ?? null, criadoEm: mensagem.createdTimestamp, versao,
        texto: mensagem.content ?? '', respostaA: mensagem.reference?.messageId ?? null,
        embeds: mensagem.embeds?.map(embed => embed.toJSON()) ?? [],
        anexos: [...mensagem.attachments.values()].map(anexo => ({ id: anexo.id, nome: anexo.name, tamanho: anexo.size, url: anexo.url,
          arquivo: antigo?.anexos.find(item => item.id === anexo.id)?.arquivo ?? null, erro: null })) };
      if (!selecionado(id)) return;
      // Salva primeiro o texto: uma falha de download não perde a mensagem inteira.
      const contagem = await gravarRegistro(id, registro, antigo && contar(antigo, textoAntigo));
      await salvarAnexos(id, registro, contagem);
    });
  }

  const marcarCaptura = (id, captura) => { if (selecionado(id)) dados.salvar({ ...dados.obter(id), captura: { ...dados.obter(id).captura, ...captura } }); };

  // Um histórico por vez: vários canais selecionados juntos esperam em fila.
  function capturar(canal) {
    const { id } = canal;
    if (!ativo(id) || !canal.messages?.fetch) return Promise.resolve();
    if (historicos.has(id)) return historicos.get(id).tarefa;
    const progresso = { estado: 'aguardando', lidas: 0 };
    const tarefa = filaCapturas.then(async () => {
      if (!ativo(id)) return;
      progresso.estado = 'copiando';
      marcarCaptura(id, { estado: 'copiando' });
      try {
        let antes;
        while (ativo(id)) {
          const pagina = await canal.messages.fetch({ limit: 100, ...(antes ? { before: antes } : {}), cache: false });
          if (!pagina.size) break;
          for (const mensagem of pagina.values()) {
            if (!ativo(id)) return;
            await guardar(mensagem);
            progresso.lidas++;
          }
          const proximo = [...pagina.keys()].reduce((a, b) => BigInt(a) < BigInt(b) ? a : b);
          if (proximo === antes) throw new Error('o histórico não avançou');
          antes = proximo;
        }
        if (ativo(id)) marcarCaptura(id, { estado: 'concluida', concluidaEm: agora() });
      } catch (erro) { marcarCaptura(id, { estado: 'falhou' }); throw erro; }
    }).finally(() => historicos.delete(id));
    historicos.set(id, { tarefa, progresso });
    filaCapturas = tarefa.catch(() => {});
    return tarefa;
  }

  // Tenta uma vez cada anexo que falta; os que já estão no disco não são baixados de novo.
  function repetirFaltantes(id, canal = null) {
    if (repeticoes.has(id)) return repeticoes.get(id);
    const tarefa = (async () => {
      const antes = (await totais(id)).falhas;
      for (const idMensagem of await listarIds(id)) {
        if (!selecionado(id)) break;
        await enfileirar(id, idMensagem, async () => {
          const texto = await lerTexto(caminho(id, `${idMensagem}.json`));
          const registro = texto && JSON.parse(texto);
          if (!registro?.anexos.some(({ arquivo }) => !arquivo)) return;
          // O link salvo pode ter vencido; se a mensagem ainda existe, ela traz um novo.
          const atual = await canal?.messages.fetch({ message: idMensagem, force: true, cache: false }).catch(() => null);
          for (const anexo of registro.anexos) anexo.url = atual?.attachments.get(anexo.id)?.url ?? anexo.url;
          await salvarAnexos(id, registro, contar(registro, texto));
        });
      }
      const { falhas } = await totais(id);
      return { recuperados: Math.max(0, antes - falhas), faltando: falhas };
    })().finally(() => repeticoes.delete(id));
    repeticoes.set(id, tarefa);
    return tarefa;
  }

  const arquivoEstado = (id, idDestino) => caminho(id, `restauracao-${idDestino}.json`);
  const incerto = (envio, cause) => Object.assign(new Error(`o envio ${envio} ficou incerto; revise o canal antes de retomar${cause ? ` (${cause.message})` : ''}`), { code: 'ENVIO_INCERTO' });
  const estadoInicial = { ultimo: null, pendente: null, concluida: false };

  function montarPartes(id, mensagem, limiteUpload) {
    const cabecalho = `${MARCA} ${mensagem.autor.replace(/[\r\n@`]/g, '').slice(0, 80)} (${mensagem.idAutor ?? '?'}) | ${new Date(mensagem.criadoEm).toISOString()}\n`;
    const texto = mensagem.texto || (mensagem.embeds.length ? '[Mensagem com embed; o conteúdo completo está no arquivo do backup.]' : '[Mensagem sem texto]');
    const partes = [];
    for (let inicio = 0; inicio < texto.length; inicio += 1700) partes.push({ content: cabecalho + texto.slice(inicio, inicio + 1700) });
    let falhas = 0;
    for (const { arquivo, tamanho, nome } of mensagem.anexos) {
      if (arquivo && (tamanho ?? 0) <= limiteUpload) { partes.push({ content: cabecalho, files: [{ attachment: caminho(id, arquivo), name: nome.replace(/[\\/]/g, '_') }] }); continue; }
      falhas++;
      partes.push({ content: `${cabecalho}Anexo: ${nome.slice(0, 200)} — ${arquivo ? 'guardado no backup, mas acima do limite de upload deste servidor' : 'não foi possível salvar o arquivo'}.` });
    }
    return { partes, falhas };
  }

  function restaurar(id, canal, limiteUpload = 10 * 1024 * 1024) {
    if (restauracoes.has(id)) return restauracoes.get(id);
    destinos.add(canal.id);
    const tarefa = (async () => {
      await esperarFilas(id);
      const ids = canal.send ? await listarIds(id) : [];
      await mkdir(caminho(id), { recursive: true });
      const estado = await ler(arquivoEstado(id, canal.id), estadoInicial);
      const salvar = mudanca => { Object.assign(estado, mudanca); return gravar(arquivoEstado(id, canal.id), estado); };
      if (estado.pendente) throw incerto(estado.pendente);
      if (ids.length && !estado.ultimo) {
        // O canal novo herda os arquivos, permitindo recuperá-lo outra vez no futuro.
        await mkdir(caminho(canal.id), { recursive: true });
        for (const nome of await readdir(caminho(id))) if (/^\d+\.(json|bin)$/.test(nome)) await copyFile(caminho(id, nome), caminho(canal.id, nome));
        resumos.delete(canal.id);
      }
      const [ultimoId, ultimaParte] = estado.ultimo?.split(':') ?? ['0', '-1'];
      let falhas = 0;
      for (const idMensagem of ids) {
        const { partes, falhas: perdidos } = montarPartes(id, await ler(caminho(id, `${idMensagem}.json`)), limiteUpload);
        falhas += perdidos;
        for (const [indice, parte] of partes.entries()) {
          if (BigInt(idMensagem) < BigInt(ultimoId) || (idMensagem === ultimoId && indice <= Number(ultimaParte))) continue;
          const chave = `${idMensagem}:${indice}`;
          await salvar({ pendente: chave });
          try {
            await canal.send({ ...parte, allowedMentions: { parse: [] },
              nonce: createHash('sha256').update(`${id}:${canal.id}:${chave}`).digest('hex').slice(0, 24), enforceNonce: true });
          } catch (erro) {
            // Uma recusa 4xx confirma que nada foi enviado; o resto exige conferir o canal.
            if (!(erro.status >= 400 && erro.status < 500)) throw incerto(chave, erro);
            await salvar({ pendente: null });
            throw erro;
          }
          await salvar({ ultimo: chave, pendente: null });
        }
      }
      await salvar({ concluida: true });
      return { mensagens: ids.length, falhas };
    })().finally(() => { restauracoes.delete(id); destinos.delete(canal.id); });
    restauracoes.set(id, tarefa);
    return tarefa;
  }

  return {
    guardar, capturar, restaurar, repetirFaltantes,
    async resumo(id) { return { ...await totais(id), progresso: historicos.has(id) ? { ...historicos.get(id).progresso } : null }; },
    ocupado: id => restauracoes.has(id) || destinos.has(id),
    republicacao: (id, idDestino) => ler(arquivoEstado(id, idDestino), estadoInicial),
    // Depois de alguém olhar o canal: a mensagem incerta chegou (segue adiante) ou não chegou (envia de novo).
    async resolverIncerto(id, idDestino, chegou) {
      const estado = await ler(arquivoEstado(id, idDestino), estadoInicial);
      if (estado.pendente) await gravar(arquivoEstado(id, idDestino), { ...estado, ultimo: chegou ? estado.pendente : estado.ultimo, pendente: null });
    },
    async remover(id) {
      if (selecionado(id)) throw new Error('desative o backup antes de remover os arquivos');
      await historicos.get(id)?.tarefa.catch(() => {});
      await repeticoes.get(id)?.catch(() => {});
      await esperarFilas(id);
      await rm(caminho(id), { recursive: true, force: true });
      resumos.delete(id);
    },
  };
}
