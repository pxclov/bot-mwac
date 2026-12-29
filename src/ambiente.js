// Lê as variáveis de ambiente. Segredos, donos do bot e autorizações do m!falar vivem só aqui;
// o resto serve de valor inicial e depois quem manda é o arquivo salvo pelo painel (src/configuracao.js).
export const VARIAVEIS_CANAIS = {
  entrada: 'ID_CANAL_ENTRADA', saida: 'ID_CANAL_SAIDA', voz: 'ID_CANAL_VOZ',
  entradaCall: 'ID_CANAL_ENTRADA_CALL', saidaCall: 'ID_CANAL_SAIDA_CALL', moderacao: 'ID_CANAL_MODERACAO',
  convite: 'ID_CANAL_CONVITE', limpeza: 'ID_CANAL_LIMPEZA', mensagens: 'ID_CANAL_MENSAGENS', status: 'ID_CANAL_STATUS',
  nuke: 'ID_CANAL_NUKE', backup: 'ID_CANAL_BACKUP', antirraid: 'ID_CANAL_ANTIRRAID', configuracao: 'ID_CANAL_CONFIGURACAO',
  cargos: 'ID_CANAL_CARGOS', blacklist: 'ID_CANAL_BLACKLIST',
};
export const VARIAVEIS_RECURSOS = {
  cargoAutomatico: 'ATIVAR_CARGO_AUTOMATICO', logs: 'ATIVAR_LOGS', logsVoz: 'ATIVAR_LOGS_VOZ',
  logsLimpeza: 'ATIVAR_LOGS_LIMPEZA', instagram: 'ATIVAR_INSTAGRAM',
};
const ID = /^\d{17,20}$/;

export const prefixoValido = valor => typeof valor === 'string' && /^[^\s<>@#`*_~|\\/]{1,5}$/.test(valor);

export function lerAmbiente(ambiente = process.env) {
  const ler = chave => ambiente[chave]?.trim() || null;
  const lerId = chave => {
    const valor = ler(chave);
    if (valor && !ID.test(valor)) throw new Error(`${chave} deve ser um ID do Discord (somente números).`);
    return valor;
  };
  for (const chave of ['TOKEN_DISCORD', 'ID_SERVIDOR']) {
    if (!ler(chave)) throw new Error(`Preencha ${chave} no arquivo .env ou no ambiente da hospedagem.`);
  }
  const recursos = Object.fromEntries(Object.entries(VARIAVEIS_RECURSOS).map(([nome, chave]) => {
    const valor = ler(chave)?.toLowerCase() ?? 'true';
    if (!['true', 'false'].includes(valor)) throw new Error(`${chave} deve ser true ou false.`);
    return [nome, valor === 'true'];
  }));
  const prefixo = ler('PREFIXO') ?? 'm!';
  if (!prefixoValido(prefixo)) throw new Error('PREFIXO deve ter de 1 a 5 caracteres, sem espaços nem símbolos de formatação.');
  const lerIds = chave => {
    const ids = (ler(chave) ?? '').split(/[\s,;]+/).filter(Boolean);
    if (ids.some(id => !ID.test(id))) throw new Error(`${chave} deve ter IDs de usuários separados por vírgula.`);
    return ids;
  };
  return {
    token: ler('TOKEN_DISCORD'),
    idServidor: lerId('ID_SERVIDOR'),
    idsFalar: lerIds('IDS_AUTORIZADOS_FALAR'),
    idsDonos: lerIds('IDS_DONOS'),
    iniciais: {
      prefixo, recursos,
      canais: Object.fromEntries(Object.entries(VARIAVEIS_CANAIS).map(([categoria, chave]) => [categoria, lerId(chave)])),
      idCargoMembro: lerId('ID_CARGO_MEMBRO'),
      idCanalInstagram: lerId('ID_CANAL_INSTAGRAM'),
      idCargoInstagram: lerId('ID_CARGO_INSTAGRAM'),
    },
  };
}
