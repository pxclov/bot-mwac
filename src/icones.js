import { fileURLToPath } from 'node:url';

// Cor única dos embeds e painéis; os PNGs em assets usam a mesma.
export const ROSA = 0xffb3d9;
const TIPOS = ['entrada', 'saida', 'entrada_call', 'saida_call', 'moderacao', 'limpeza', 'backup', 'recuperar', 'online', 'offline', 'aviso',
  'usuario', 'detalhes', 'convite', 'editar', 'voltar', 'protecao', 'coroa', 'medalha', 'chave', 'desativado', 'pendente', 'tempo', 'pasta',
  'pasta_mais', 'adicionar', 'anexo', 'imagem', 'olho', 'olho_cortado', 'trancado', 'destrancado', 'sino', 'som'];
// O nome repete o de instagram-icones.js: o mesmo emoji serve aos dois.
const DO_INSTAGRAM = { instagram: 'instagram', coracao: 'coracao_cheio' };
export const ARQUIVOS_ICONES = { ...Object.fromEntries(TIPOS.map(tipo => [tipo, { nome: `mwac_${tipo}_v1`, arquivo: `bot/${tipo}` }])),
  ...Object.fromEntries(Object.entries(DO_INSTAGRAM).map(([tipo, arquivo]) => [tipo, { nome: `mwac_ig_${arquivo}`, arquivo: `instagram/${arquivo}` }])) };
const icones = new Map();

export async function prepararIconesBot(cliente, registrarErro) {
  icones.clear();
  let existentes;
  try { existentes = await cliente.application.emojis.fetch(); }
  catch (erro) { registrarErro('Ícones indisponíveis; as mensagens saem só com texto', erro); return; }
  for (const [tipo, { nome, arquivo }] of Object.entries(ARQUIVOS_ICONES)) {
    try {
      const emoji = existentes.find(item => item.name === nome) ?? await cliente.application.emojis.create({
        name: nome, attachment: fileURLToPath(new URL(`../assets/${arquivo}.png`, import.meta.url)),
      });
      icones.set(tipo, { id: emoji.id, name: emoji.name });
    } catch (erro) { registrarErro(`Falha ao preparar ícone ${tipo}`, erro); }
  }
}

// Para menus e botões. Sem o ícone, a opção aparece só com o texto.
export const emojiDe = tipo => icones.get(tipo);
// Já vem com o espaço que separa do texto; vazio quando o ícone não existe.
export function iconeEmTexto(tipo) {
  const emoji = icones.get(tipo);
  return emoji ? `<:${emoji.name}:${emoji.id}> ` : '';
}

export function mensagemComIcone(texto, tipo = 'aviso') {
  const mensagem = `${iconeEmTexto(tipo)}${texto}`;
  // Mensagens próximas do limite mantêm todo o conteúdo original.
  return mensagem.length <= 2000 ? mensagem : texto;
}

export function logComIcone(dados, categoria) {
  const tipos = { entrada: 'entrada', saida: 'saida', entradaCall: 'entrada_call',
    saidaCall: 'saida_call', voz: 'saida_call', moderacao: 'moderacao', limpeza: 'limpeza', convite: 'convite', mensagens: 'detalhes',
    nuke: 'limpeza', backup: 'backup', antirraid: 'aviso', configuracao: 'detalhes', cargos: 'usuario', blacklist: 'moderacao' };
  const tipo = dados.title?.startsWith('Falha') ? 'aviso'
    : categoria === 'status' ? (dados.title === 'Bot online' ? 'online' : 'offline')
      : tipos[categoria] ?? 'aviso';
  const emoji = icones.get(tipo);
  if (!emoji) return dados;
  const { title, ...restante } = dados;
  return { ...restante, author: { name: title, icon_url: `https://cdn.discordapp.com/emojis/${emoji.id}.png` } };
}
