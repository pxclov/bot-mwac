import { appendFileSync, closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Lê um JSON do disco. Arquivo ausente devolve null; corrompido lança erro, para nunca ser sobrescrito em silêncio.
export function lerJson(caminho, descricao) {
  let texto;
  try { texto = readFileSync(caminho, 'utf8'); }
  catch (erro) {
    if (erro.code === 'ENOENT') return null;
    throw new Error(`Não foi possível ler ${descricao} (${caminho}): ${erro.message}`);
  }
  try {
    const valor = JSON.parse(texto);
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) throw new Error('formato inválido');
    return valor;
  } catch (erro) {
    throw new Error(`${descricao} está corrompido em ${caminho}: ${erro.message}. O arquivo foi mantido como está; corrija ou mova antes de ligar o bot.`);
  }
}

// Grava em um temporário e troca de uma vez: uma queda no meio não deixa o arquivo pela metade.
// Síncrono de propósito: duas alterações simultâneas nunca se misturam.
export function gravarJson(caminho, valor) {
  mkdirSync(dirname(caminho), { recursive: true });
  const temporario = `${caminho}.tmp`;
  const arquivo = openSync(temporario, 'w', 0o600);
  try {
    writeFileSync(arquivo, JSON.stringify(valor, null, 2));
    fsyncSync(arquivo);
  } finally { closeSync(arquivo); }
  renameSync(temporario, caminho);
}

export function acrescentarLinha(caminho, valor) {
  mkdirSync(dirname(caminho), { recursive: true });
  appendFileSync(caminho, `${JSON.stringify(valor)}\n`, { mode: 0o600 });
}
