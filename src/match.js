import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { AttachmentBuilder } from 'discord.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import opentype from 'opentype.js';
import { ErroUso, lerUsuario, primeiraPalavra } from './comandos.js';
import { iconeEmTexto } from './icones.js';

const exigir = createRequire(import.meta.url);
const arquivoFonte = readFileSync(exigir.resolve('@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff'));
const fonte = opentype.parse(arquivoFonte.buffer.slice(arquivoFonte.byteOffset, arquivoFonte.byteOffset + arquivoFonte.byteLength));

// Letras decoradas viram letras comuns; o que a fonte não tem sai, em vez de aparecer como quadrado.
export function nomeLegivel(nome) {
  const legivel = [...String(nome).normalize('NFKC')].filter(letra => fonte.charToGlyphIndex(letra) > 0).join('').trim();
  return legivel || 'Sem nome';
}

export function textoMatch(texto, x, y, tamanho, cor = '#fff', larguraMaxima = 700) {
  const largura = fonte.getAdvanceWidth(texto, tamanho);
  const ajustado = largura > larguraMaxima ? tamanho * larguraMaxima / largura : tamanho;
  const caminho = fonte.getPath(texto, x - fonte.getAdvanceWidth(texto, ajustado) / 2, y, ajustado);
  caminho.fill = cor;
  return caminho.toSVG(2);
}
export function calcularMatch(idServidor, primeiro, segundo, data = new Date()) {
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(data);
  return createHash('sha256').update([idServidor, ...[primeiro, segundo].sort(), dia].join(':')).digest().readUInt32BE(0) % 101;
}

export function fraseMatch(porcentagem) {
  if (porcentagem >= 90) return 'Pode chamar o cupido: esse casal promete!';
  if (porcentagem >= 70) return 'Tem química no ar! Quem vai dar o primeiro passo?';
  if (porcentagem >= 40) return 'Uma conversa boa e esse match pode subir!';
  if (porcentagem >= 15) return 'O cupido ainda está tentando acertar a flecha...';
  return 'Hoje o cupido resolveu tirar uma folga!';
}

export async function criarImagemMatch({ nomePrimeiro, nomeSegundo, avatarPrimeiro, avatarSegundo, porcentagem }) {
  if (!Number.isInteger(porcentagem) || porcentagem < 0 || porcentagem > 100) throw new Error('Porcentagem inválida');
  const circulo = Buffer.from('<svg width="190" height="190"><circle cx="95" cy="95" r="95" fill="white"/></svg>');
  const avatar = async arquivo => {
    const imagem = arquivo ? sharp(arquivo, { limitInputPixels: 4_000_000 }).resize(190, 190, { fit: 'cover' })
      : sharp({ create: { width: 190, height: 190, channels: 4, background: '#a78bfa' } });
    return imagem.composite([{ input: circulo, blend: 'dest-in' }]).png().timeout({ seconds: 5 }).toBuffer();
  };
  const [primeiro, segundo] = await Promise.all([avatar(avatarPrimeiro), avatar(avatarSegundo)]);
  const fundo = Buffer.from(`<svg width="800" height="440" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="fundo" x2="1" y2="1"><stop stop-color="#23133f"/><stop offset="1" stop-color="#672f84"/></linearGradient>
    <linearGradient id="rosa"><stop stop-color="#ff4d9d"/><stop offset="1" stop-color="#ff94c8"/></linearGradient></defs>
    <rect width="800" height="440" rx="30" fill="url(#fundo)"/>
    <circle cx="750" cy="10" r="160" fill="#aa61c4" opacity=".12"/><circle cx="0" cy="410" r="160" fill="#ff72b6" opacity=".1"/>
    ${textoMatch('SERÁ QUE DÁ MATCH?', 400, 48, 26)}
    <circle cx="200" cy="173" r="101" fill="#f8d9ff"/><circle cx="600" cy="173" r="101" fill="#f8d9ff"/>
    <path d="M400 216 C376 196 347 177 347 152 C347 120 383 112 400 140 C417 112 453 120 453 152 C453 177 424 196 400 216Z" fill="url(#rosa)"/>
    ${textoMatch(nomeLegivel(nomePrimeiro), 200, 301, 21, '#fff', 300)}
    ${textoMatch(nomeLegivel(nomeSegundo), 600, 301, 21, '#fff', 300)}
    <rect x="90" y="325" width="620" height="51" rx="25" fill="#241130" stroke="#e6c4ff" stroke-width="2"/>
    ${porcentagem ? `<rect x="94" y="329" width="${612 * porcentagem / 100}" height="43" rx="${Math.min(21, 306 * porcentagem / 100)}" fill="url(#rosa)"/>` : ''}
    ${textoMatch(`${porcentagem}%`, 400, 361, 29, '#fff')}
    ${textoMatch('Só por diversão • O resultado muda a cada dia', 400, 412, 15, '#ddc4ed')}
  </svg>`);
  return sharp(fundo).composite([{ input: primeiro, left: 105, top: 78 }, { input: segundo, left: 505, top: 78 }]).png().timeout({ seconds: 5 }).toBuffer();
}

const cacheAvatares = new Map();

async function baixarAvatar(usuario) {
  try {
    const url = usuario.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true });
    const salvo = cacheAvatares.get(url);
    if (salvo && salvo.expira > Date.now()) return salvo.arquivo;
    const resposta = await fetch(url, { signal: AbortSignal.timeout(2000) });
    if (!resposta.ok) return null;
    const arquivo = Buffer.from(await resposta.arrayBuffer());
    if (arquivo.length > 2_000_000) return null;
    if (cacheAvatares.size >= 100) cacheAvatares.delete(cacheAvatares.keys().next().value);
    cacheAvatares.set(url, { arquivo, expira: Date.now() + 600_000 });
    return arquivo;
  } catch { return null; }
}

export function criarComandoMatch({ registrarErro, obterAvatar = baixarAvatar, gerarImagem = criarImagemMatch, prazoImagem = 8000 }) {
  const emAndamento = new Set();
  return async function aoMatch(comando) {
    const idSegundo = lerUsuario(primeiraPalavra(comando.texto)[0]);
    if (!idSegundo) throw new ErroUso('Mencione a pessoa.');
    const primeiro = comando.user;
    let segundo;
    try { segundo = await comando.guild.client.users.fetch(idSegundo); }
    catch (erro) {
      if (erro.code !== 10013) throw erro;
      throw new ErroUso('Não encontrei essa pessoa.');
    }
    if (primeiro.id === segundo.id || segundo.bot) { await comando.responder('Escolha outra pessoa, que não seja um bot.'); return; }
    if (emAndamento.has(primeiro.id)) { await comando.responder('Espere seu match anterior terminar.'); return; }
    emAndamento.add(primeiro.id);
    let temporizador;
    try {
      const porcentagem = calcularMatch(comando.guildId, primeiro.id, segundo.id);
      const resultado = `${iconeEmTexto('coracao')}<@${primeiro.id}> + <@${segundo.id}> — **${porcentagem}%**\n${fraseMatch(porcentagem)}`;
      // O resultado sai antes da imagem: se ela falhar, a resposta já está no chat.
      await comando.responder(resultado);
      const preparar = async () => {
        const [avatarPrimeiro, avatarSegundo] = await Promise.all([obterAvatar(primeiro), obterAvatar(segundo)]);
        return gerarImagem({ nomePrimeiro: primeiro.displayName, nomeSegundo: segundo.displayName, avatarPrimeiro, avatarSegundo, porcentagem });
      };
      try {
        const imagem = await Promise.race([preparar(), new Promise((_, rejeitar) => {
          temporizador = setTimeout(() => rejeitar(new Error('a imagem do match passou do prazo')), prazoImagem);
        })]);
        await comando.responder({ content: resultado, files: [new AttachmentBuilder(imagem, { name: 'match.png', description: `Match de ${porcentagem}%, só por diversão.` })] });
      } catch (erro) { registrarErro('Match sem imagem', erro); }
    } finally { clearTimeout(temporizador); emAndamento.delete(primeiro.id); }
  };
}
