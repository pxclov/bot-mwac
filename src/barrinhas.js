import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ChannelType } from 'discord.js';
import { baixarArquivoBackup } from './backup-mensagens.js';
import { NOMES_BARRINHAS } from './configuracao.js';
import { buscarCanal, permissoesAusentes } from './permissoes.js';
import { iconeEmTexto } from './icones.js';

export const IMAGENS_POR_ICONS = 9;
const LIMITE_ARQUIVO = 10 * 1024 * 1024;
const EXTENSOES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const ehImagem = anexo => anexo.contentType ? anexo.contentType.startsWith('image/') : /\.(png|jpe?g|webp|gif)$/i.test(anexo.name);

// Cada recurso reconhece a própria postagem: true recebe a barrinha, texto explica o que faltou, false ignora.
const RECONHECER = {
  icons: ({ attachments }) => {
    const imagens = attachments.filter(ehImagem).size;
    if (imagens === IMAGENS_POR_ICONS && attachments.size === IMAGENS_POR_ICONS) return true;
    return imagens ? `Uma postagem de icons precisa de ${IMAGENS_POR_ICONS} imagens na mesma mensagem; esta tem ${imagens}. Nada foi apagado.` : false;
  },
  // Sem função até o modelo do passtime ser aprovado: a configuração já existe, mas nenhuma barrinha sai.
  passtime: null,
};
export const temModelo = nome => Boolean(RECONHECER[nome]);

// Manda uma imagem ou GIF depois de cada postagem reconhecida nos canais de icons e passtime.
export function criarBarrinhas({ configuracao, registrarErro, pasta }) {
  const pastaArquivos = join(pasta, 'barrinhas');
  const filas = new Map();
  const vistas = new Set();

  async function problemaCanal(servidor, idCanal) {
    const canal = await buscarCanal(servidor, idCanal);
    if (canal?.type !== ChannelType.GuildText) return 'o canal precisa ser de texto e deste servidor';
    const faltam = permissoesAusentes(canal, await servidor.members.fetchMe(), ['ViewChannel', 'SendMessages', 'AttachFiles']);
    return faltam.length ? `falta ao bot: ${faltam.join(', ')}` : null;
  }

  return {
    problemaCanal,
    // Bots ficam de fora, inclusive este: uma barrinha nunca puxa outra.
    async aoReceberMensagem(mensagem) {
      if (mensagem.guildId !== configuracao.idServidor || mensagem.author.bot || mensagem.webhookId || mensagem.system) return;
      const nome = Object.keys(NOMES_BARRINHAS).find(item => configuracao.barrinhas[item].ativo && configuracao.barrinhas[item].idCanal === mensagem.channelId);
      const { arquivo } = configuracao.barrinhas[nome] ?? {};
      const resultado = arquivo && RECONHECER[nome]?.(mensagem);
      if (!resultado || vistas.has(mensagem.id)) return;
      vistas.add(mensagem.id);
      if (vistas.size > 1000) vistas.delete(vistas.values().next().value);
      if (resultado !== true) { await mensagem.reply({ content: resultado, allowedMentions: { parse: [], repliedUser: false }, failIfNotExists: false }); return; }
      const canal = mensagem.channel;
      const envio = (filas.get(canal.id) ?? Promise.resolve())
        .then(() => canal.send({ files: [{ attachment: join(pastaArquivos, arquivo), name: arquivo }], nonce: mensagem.id, enforceNonce: true }))
        .catch(erro => registrarErro(`Falha ao enviar a barrinha de ${nome}`, erro));
      filas.set(canal.id, envio);
      await envio;
      if (filas.get(canal.id) === envio) filas.delete(canal.id);
    },

    // Guarda o arquivo no disco do bot, porque o link do Discord expira. Devolve o aviso para o painel.
    async trocarArquivo(nome, anexo, { idAutor, id }) {
      const extensao = EXTENSOES[anexo?.contentType?.split(';')[0]];
      if (!extensao) return `${iconeEmTexto('aviso')}Envie uma imagem PNG, JPG ou WebP, ou um GIF.`;
      if (anexo.size > LIMITE_ARQUIVO) return `${iconeEmTexto('aviso')}O arquivo pode ter até 10 MB.`;
      const arquivo = `${nome}-${id}.${extensao}`;
      const antigo = configuracao.barrinhas[nome].arquivo;
      await mkdir(pastaArquivos, { recursive: true });
      await baixarArquivoBackup(anexo.url, join(pastaArquivos, arquivo), anexo.size);
      try { configuracao.alterar({ [`barrinhas.${nome}.arquivo`]: arquivo }, { idAutor }); }
      catch (erro) { await rm(join(pastaArquivos, arquivo), { force: true }); throw erro; }
      // A antiga só sai depois de a nova estar salva.
      if (antigo && antigo !== arquivo) await rm(join(pastaArquivos, antigo), { force: true }).catch(erro => registrarErro('Falha ao apagar a barrinha antiga', erro));
      return `${iconeEmTexto('online')}Barrinha salva.`;
    },
    async remover(nome, idAutor) {
      const { arquivo } = configuracao.barrinhas[nome];
      configuracao.alterar({ [`barrinhas.${nome}`]: { ativo: false, idCanal: null, arquivo: null } }, { idAutor });
      if (arquivo) await rm(join(pastaArquivos, arquivo), { force: true }).catch(erro => registrarErro('Falha ao apagar a barrinha', erro));
      return `${iconeEmTexto('online')}Configuração removida.`;
    },
  };
}
