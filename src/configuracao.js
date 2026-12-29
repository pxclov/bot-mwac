import { join } from 'node:path';
import { acrescentarLinha, gravarJson, lerJson } from './armazenamento.js';
import { VARIAVEIS_CANAIS, VARIAVEIS_RECURSOS, prefixoValido } from './ambiente.js';

export const NOMES_CATEGORIAS = {
  entrada: 'Entrada de membros', saida: 'Saída de membros', entradaCall: 'Entrada em call', saidaCall: 'Saída de call',
  voz: 'Mute e áudio', moderacao: 'Bans e castigos', convite: 'Convites', mensagens: 'Mensagens e TXT', limpeza: 'Limpezas',
  nuke: 'Nuke', backup: 'Backups', antirraid: 'Antirraid', configuracao: 'Configuração',
  cargos: 'Cargos dados pelo bot', blacklist: 'Blacklist e restrições', status: 'Status do bot',
};
export const NOMES_RECURSOS = {
  cargoAutomatico: 'Cargo automático', logs: 'Logs', logsVoz: 'Logs de voz', logsLimpeza: 'Avisos de limpeza', instagram: 'Instagram',
};
// Detecções individuais contam por pessoa; "entradas" conta o servidor inteiro. A janela é em segundos.
export const PADRAO_ANTIRRAID = {
  modulos: {
    entradas: { ativo: true, limite: 10, janela: 10, acao: 'alertar' },
    flood: { ativo: true, limite: 10, janela: 6, acao: 'alertar' },
    repeticao: { ativo: true, limite: 5, janela: 30, acao: 'alertar' },
    mencoes: { ativo: true, limite: 15, janela: 20, acao: 'alertar' },
  },
  quarentenaMinutos: 60,
  excecoes: { canais: [], cargos: [], usuarios: [] },
};
// Cargos que dão ou protegem poder no mwac. Só os donos do bot mudam estes campos (src/acessos.js).
export const NOMES_ACESSOS = { idCargoPosse: 'Posse', idCargoPanela: 'Acesso ao painel de panela', idCargoPd: 'PD / Primeira-dama',
  idCargoAntiban: 'Antiban', idCargoInferior: 'Cargo inferior da panela' };
// whitelist: { [ID do cargo ou da pessoa responsável]: [cargos que pode atribuir] }
export const PADRAO_ACESSOS = { ...Object.fromEntries(Object.keys(NOMES_ACESSOS).map(nome => [nome, null])), whitelist: {} };
// minutos: duração de cada ocorrência. depois: o que fazer quando a lista acaba. gatilhos: incidentes que aplicam a BL sozinhos.
export const PADRAO_BLACKLIST = { minutos: [15, 30, 60, 720, 1440], depois: 'decidir', externos: 'avisar', gatilhos: { cargo: false, ban: false } };
// canais vazio vale para qualquer call.
export const PADRAO_CALL = { ativo: false, cargos: [], canais: [] };
export const NOMES_BARRINHAS = { icons: 'Icons', passtime: 'Passtime' };
export const PADRAO_BARRINHAS = Object.fromEntries(Object.keys(NOMES_BARRINHAS).map(nome => [nome, { ativo: false, idCanal: null, arquivo: null }]));
const PADROES = { antirraid: PADRAO_ANTIRRAID, acessos: PADRAO_ACESSOS, blacklist: PADRAO_BLACKLIST, call: PADRAO_CALL, barrinhas: PADRAO_BARRINHAS };
export const LIMITES_ANTIRRAID = { limite: [2, 200], janela: [2, 600], quarentenaMinutos: [1, 10_080] };

const idOuNulo = valor => valor === null || (typeof valor === 'string' && /^\d{17,20}$/.test(valor));
const inteiroEntre = (valor, [minimo, maximo]) => Number.isInteger(valor) && valor >= minimo && valor <= maximo;

function conferir(opcoes) {
  const exigir = (condicao, campo) => { if (!condicao) throw new Error(`Configuração inválida: ${campo}.`); };
  exigir(prefixoValido(opcoes.prefixo), 'prefixo');
  for (const nome of Object.keys(VARIAVEIS_RECURSOS)) exigir(typeof opcoes.recursos?.[nome] === 'boolean', `recursos.${nome}`);
  for (const nome of Object.keys(VARIAVEIS_CANAIS)) exigir(idOuNulo(opcoes.canais?.[nome]), `canais.${nome}`);
  for (const nome of ['idCargoMembro', 'idCanalInstagram', 'idCargoInstagram']) exigir(idOuNulo(opcoes[nome]), nome);
  const { antirraid } = opcoes;
  for (const nome of Object.keys(PADRAO_ANTIRRAID.modulos)) {
    const modulo = antirraid?.modulos?.[nome];
    exigir(typeof modulo?.ativo === 'boolean' && ['alertar', 'quarentena'].includes(modulo.acao)
      && inteiroEntre(modulo.limite, LIMITES_ANTIRRAID.limite) && inteiroEntre(modulo.janela, LIMITES_ANTIRRAID.janela), `antirraid.${nome}`);
  }
  exigir(inteiroEntre(antirraid.quarentenaMinutos, LIMITES_ANTIRRAID.quarentenaMinutos), 'antirraid.quarentenaMinutos');
  for (const nome of ['canais', 'cargos', 'usuarios']) {
    exigir(Array.isArray(antirraid.excecoes?.[nome]) && antirraid.excecoes[nome].every(id => id && idOuNulo(id)), `antirraid.excecoes.${nome}`);
  }
  const listaDeIds = lista => Array.isArray(lista) && lista.every(id => id && idOuNulo(id));
  const { acessos, blacklist, call, barrinhas } = opcoes;
  for (const nome of Object.keys(NOMES_ACESSOS)) exigir(idOuNulo(acessos?.[nome]), `acessos.${nome}`);
  exigir(acessos.whitelist && Object.entries(acessos.whitelist).every(([id, cargos]) => idOuNulo(id) && listaDeIds(cargos)), 'acessos.whitelist');
  exigir(Array.isArray(blacklist?.minutos) && blacklist.minutos.length > 0 && blacklist.minutos.length <= 10
    && blacklist.minutos.every(valor => inteiroEntre(valor, [1, 43_200])), 'blacklist.minutos');
  exigir(['decidir', 'repetir'].includes(blacklist.depois), 'blacklist.depois');
  exigir(['avisar', 'remover'].includes(blacklist.externos), 'blacklist.externos');
  exigir(['cargo', 'ban'].every(nome => typeof blacklist.gatilhos?.[nome] === 'boolean'), 'blacklist.gatilhos');
  exigir(typeof call?.ativo === 'boolean' && listaDeIds(call.cargos) && listaDeIds(call.canais), 'call');
  for (const nome of Object.keys(NOMES_BARRINHAS)) {
    const barrinha = barrinhas?.[nome];
    exigir(typeof barrinha?.ativo === 'boolean' && idOuNulo(barrinha.idCanal)
      && (barrinha.arquivo === null || /^[a-z0-9-]+\.(png|jpg|webp|gif)$/.test(barrinha.arquivo)), `barrinhas.${nome}`);
  }
  return opcoes;
}

const obter = (objeto, campo) => campo.split('.').reduce((atual, chave) => atual?.[chave], objeto);
function definir(objeto, campo, valor) {
  const chaves = campo.split('.');
  const ultima = chaves.pop();
  const alvo = chaves.reduce((atual, chave) => atual[chave], objeto);
  if (!alvo || !Object.hasOwn(alvo, ultima)) throw new Error(`Opção desconhecida: ${campo}.`);
  alvo[ultima] = valor;
}

// Opções editáveis pelo Discord. Na primeira vez usa o ambiente; depois o arquivo salvo prevalece.
// Quem recebe este objeto lê sempre o valor atual, então uma mudança no painel vale na hora.
export function criarConfiguracao({ ambiente, pasta = null, agora = Date.now }) {
  const caminho = pasta && join(pasta, 'configuracao.json');
  const salvas = caminho ? lerJson(caminho, 'O arquivo de configuração') : null;
  const iniciais = { ...structuredClone(ambiente.iniciais), ...structuredClone(PADROES) };
  // Um arquivo de uma versão anterior ganha as opções novas com o valor inicial; o que já foi escolhido não muda.
  let opcoes = conferir(salvas ? { ...iniciais, ...salvas, canais: { ...iniciais.canais, ...salvas.canais } } : iniciais);
  const ouvintes = [];
  if (!salvas && caminho) gravarJson(caminho, opcoes);

  // Alteração única e completa: ou tudo é gravado, ou nada muda.
  function alterar(campos, { idAutor = null, origem = 'painel' } = {}) {
    const proximas = structuredClone(opcoes);
    const mudancas = [];
    for (const [campo, valor] of Object.entries(campos)) {
      const antes = obter(proximas, campo);
      if (JSON.stringify(antes) === JSON.stringify(valor)) continue;
      definir(proximas, campo, structuredClone(valor));
      mudancas.push({ campo, de: antes, para: valor });
    }
    if (!mudancas.length) return [];
    conferir(proximas);
    if (caminho) gravarJson(caminho, proximas);
    opcoes = proximas;
    const registro = { quando: new Date(agora()).toISOString(), idAutor, origem, mudancas };
    for (const ouvir of ouvintes) ouvir(registro);
    return mudancas;
  }

  const ativo = nome => opcoes.recursos[nome];
  const categoriaAtiva = categoria => ativo('logs') && (categoria !== 'voz' || ativo('logsVoz')) && (categoria !== 'limpeza' || ativo('logsLimpeza'));
  return {
    idServidor: ambiente.idServidor,
    idsFalar: new Set(ambiente.idsFalar),
    // Donos do bot: só quem está em IDS_DONOS. Com a lista vazia, vale o dono do servidor.
    ehDono: (servidor, id) => ambiente.idsDonos.length ? ambiente.idsDonos.includes(id) : servidor.ownerId === id,
    get prefixo() { return opcoes.prefixo; },
    get recursos() { return { ...opcoes.recursos }; },
    // Todos os destinos escolhidos, mesmo com o recurso desligado.
    get canais() { return { ...opcoes.canais }; },
    // Só os destinos que podem receber logs agora.
    get idsCanaisLogs() {
      return Object.fromEntries(Object.entries(opcoes.canais).map(([categoria, id]) => [categoria, categoriaAtiva(categoria) ? id : null]));
    },
    get idCargoMembro() { return ativo('cargoAutomatico') ? opcoes.idCargoMembro : null; },
    get idCanalInstagram() { return ativo('instagram') ? opcoes.idCanalInstagram : null; },
    get idCargoInstagram() { return opcoes.idCargoInstagram; },
    get antirraid() { return opcoes.antirraid; },
    get acessos() { return opcoes.acessos; },
    get blacklist() { return opcoes.blacklist; },
    get call() { return opcoes.call; },
    get barrinhas() { return opcoes.barrinhas; },
    salvas: () => structuredClone(opcoes),
    categoriaAtiva,
    alterar,
    // Depois de um nuke: só os campos conhecidos que apontavam para o canal antigo passam para o novo.
    trocarCanal(antigo, novo, autoria) {
      const campos = {};
      for (const [categoria, id] of Object.entries(opcoes.canais)) if (id === antigo) campos[`canais.${categoria}`] = novo;
      if (opcoes.idCanalInstagram === antigo) campos.idCanalInstagram = novo;
      const { canais } = opcoes.antirraid.excecoes;
      if (canais.includes(antigo)) campos['antirraid.excecoes.canais'] = canais.map(id => id === antigo ? novo : id);
      if (opcoes.call.canais.includes(antigo)) campos['call.canais'] = opcoes.call.canais.map(id => id === antigo ? novo : id);
      for (const [nome, { idCanal }] of Object.entries(opcoes.barrinhas)) if (idCanal === antigo) campos[`barrinhas.${nome}.idCanal`] = novo;
      return alterar(campos, autoria);
    },
    aoAlterar: funcao => ouvintes.push(funcao),
    // Variáveis do ambiente que dizem outra coisa: o arquivo vale, mas quem hospeda precisa saber.
    divergencias() {
      if (!salvas) return [];
      const pares = [['PREFIXO', ambiente.iniciais.prefixo, opcoes.prefixo], ['ID_CARGO_MEMBRO', ambiente.iniciais.idCargoMembro, opcoes.idCargoMembro],
        ['ID_CANAL_INSTAGRAM', ambiente.iniciais.idCanalInstagram, opcoes.idCanalInstagram], ['ID_CARGO_INSTAGRAM', ambiente.iniciais.idCargoInstagram, opcoes.idCargoInstagram],
        ...Object.entries(VARIAVEIS_CANAIS).map(([nome, chave]) => [chave, ambiente.iniciais.canais[nome], opcoes.canais[nome]]),
        ...Object.entries(VARIAVEIS_RECURSOS).map(([nome, chave]) => [chave, ambiente.iniciais.recursos[nome], opcoes.recursos[nome]])];
      return pares.filter(([, inicial, atual]) => inicial !== null && inicial !== atual).map(([chave]) => chave);
    },
  };
}

// Trilha local de quem mudou o quê. Só há IDs e números nestes campos; o token nunca passa por aqui.
export function registrarHistorico({ pasta, registrarErro }) {
  return registro => {
    try { acrescentarLinha(join(pasta, 'configuracao-historico.jsonl'), registro); }
    catch (erro) { registrarErro('A configuração foi salva, mas não o histórico da mudança', erro); }
  };
}
