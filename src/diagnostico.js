// Erros do terminal sem segredos: token e endereços completos (que podem ser assinados) ficam de fora.
export function ocultarSegredos(texto, segredos = []) {
  let limpo = String(texto);
  for (const segredo of segredos.filter(Boolean)) limpo = limpo.replaceAll(segredo, '[OCULTO]');
  return limpo.replace(/\b(https?:\/\/)([^\s/?#@]*@)?([^\s/?#]+)[^\s]*/gi, '$1$3/[…]');
}

export function criarRegistroErros({ segredos = [], escrever = console.error } = {}) {
  return (contexto, erro) => {
    const codigo = erro?.code !== undefined && !String(erro.message).includes(String(erro.code)) ? ` [código ${erro.code}]` : '';
    escrever(ocultarSegredos(`[${new Date().toISOString()}] ${contexto}: ${erro?.message ?? erro}${codigo}`, segredos));
  };
}

// Diz se vale a pena esperar ou se alguém precisa corrigir algo.
export function explicarFalhaInicial(erro) {
  if (erro.code === 'TokenInvalid' || erro.status === 401) return 'TOKEN_DISCORD inválido ou revogado. Gere outro no Developer Portal';
  if (erro.code === 'DisallowedIntents' || /disallowed intents/i.test(erro.message)) {
    return 'Intents bloqueados. Ligue Server Members Intent e Message Content Intent em Bot > Privileged Gateway Intents no Developer Portal';
  }
  if ([10004, 50001].includes(erro.code)) return 'ID_SERVIDOR: o bot não está nesse servidor. Confira o ID e convide o bot';
  return 'O Discord não respondeu agora (indisponibilidade temporária ou rede). Tente iniciar de novo em instantes';
}
