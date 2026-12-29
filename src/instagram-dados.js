import { gravarJson, lerJson } from './armazenamento.js';

export function criarDadosInstagram({ caminho } = {}) {
  let postagens = (caminho && lerJson(caminho, 'O arquivo de postagens')) ?? {};
  for (const [id, postagem] of Object.entries(postagens)) {
    if (postagem.idMensagem !== id || !postagem.idAutor || !postagem.idCanal || !postagem.idServidor
      || typeof postagem.legenda !== 'string' || ![postagem.midias, postagem.curtidas, postagem.favoritos].every(Array.isArray)) {
      throw new Error(`Postagem inválida em ${caminho}: ${id}.`);
    }
  }

  function gravar(proximas) {
    if (caminho) gravarJson(caminho, proximas);
    postagens = proximas;
  }

  return {
    obter(id) { return postagens[id] ? structuredClone(postagens[id]) : null; },
    listar() { return structuredClone(Object.values(postagens)); },
    salvar(postagem) { gravar({ ...postagens, [postagem.idMensagem]: structuredClone(postagem) }); },
    remover(id) {
      if (!Object.hasOwn(postagens, id)) return;
      const proximas = { ...postagens };
      delete proximas[id];
      gravar(proximas);
    },
  };
}
