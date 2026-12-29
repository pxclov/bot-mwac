import { join } from 'node:path';
import { gravarJson, lerJson } from './armazenamento.js';

// Quem não pode usar o mwac. Não mexe no acesso da pessoa ao servidor.
export function criarRestricoes({ pasta }) {
  const caminho = join(pasta, 'restricoes.json');
  let pessoas = lerJson(caminho, 'A lista de restrições') ?? {};
  function gravar(proximas) { gravarJson(caminho, proximas); pessoas = proximas; }
  return {
    restrito: id => Object.hasOwn(pessoas, id),
    obter: id => pessoas[id] ?? null,
    listar: () => Object.entries(pessoas).map(([id, dados]) => ({ id, ...dados })),
    restringir(id, dados) { gravar({ ...pessoas, [id]: { ...dados, quando: Date.now() } }); },
    liberar(id) { const { [id]: _, ...resto } = pessoas; gravar(resto); },
  };
}
