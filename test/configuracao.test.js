import testar from 'node:test';
import verificar from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerAmbiente } from '../src/ambiente.js';
import { criarConfiguracao } from '../src/configuracao.js';
import { criarRegistroErros, explicarFalhaInicial } from '../src/diagnostico.js';

const ID = '110000000000000001', OUTRO = '110000000000000002';
const base = { TOKEN_DISCORD: 'segredo', ID_SERVIDOR: '100000000000000001' };
function pastaDe(contexto) {
  const pasta = mkdtempSync(join(tmpdir(), 'mwac-config-'));
  contexto.after(() => rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

testar('ambiente vazio liga sem IDs e diz qual variável está errada', () => {
  const { iniciais } = lerAmbiente(base);
  verificar.equal(iniciais.prefixo, 'm!');
  verificar.ok(Object.values(iniciais.canais).every(id => id === null));
  for (const [chave, valor] of [['ID_SERVIDOR', ''], ['TOKEN_DISCORD', ' '], ['ID_CANAL_STATUS', 'abc'], ['ATIVAR_LOGS', 'talvez'], ['PREFIXO', 'com espaco'], ['IDS_AUTORIZADOS_FALAR', '1,x'], ['IDS_DONOS', 'fulano']]) {
    verificar.throws(() => lerAmbiente({ ...base, [chave]: valor }), new RegExp(chave));
  }
});

testar('o que foi salvo sobrevive ao reinício e não é trocado pelo ambiente', contexto => {
  const pasta = pastaDe(contexto);
  const primeira = criarConfiguracao({ pasta, ambiente: lerAmbiente({ ...base, ID_CANAL_ENTRADA: ID }) });
  verificar.equal(primeira.idsCanaisLogs.entrada, ID);
  primeira.alterar({ 'canais.entrada': OUTRO, prefixo: '!' }, { idAutor: '1' });
  const segunda = criarConfiguracao({ pasta, ambiente: lerAmbiente({ ...base, ID_CANAL_ENTRADA: ID }) });
  verificar.deepEqual([segunda.canais.entrada, segunda.prefixo], [OUTRO, '!']);
  verificar.deepEqual(segunda.divergencias(), ['PREFIXO', 'ID_CANAL_ENTRADA']);
  verificar.doesNotMatch(readFileSync(join(pasta, 'configuracao.json'), 'utf8'), /segredo/);
});

testar('arquivo corrompido impede a inicialização e não é sobrescrito', contexto => {
  const pasta = pastaDe(contexto);
  writeFileSync(join(pasta, 'configuracao.json'), '{"prefixo":');
  verificar.throws(() => criarConfiguracao({ pasta, ambiente: lerAmbiente(base) }), /corrompido/);
  verificar.equal(readFileSync(join(pasta, 'configuracao.json'), 'utf8'), '{"prefixo":');
});

testar('alteração inválida não muda nada; recurso desligado preserva o destino', () => {
  const c = criarConfiguracao({ ambiente: lerAmbiente({ ...base, ID_CANAL_VOZ: ID }) });
  const registros = [];
  c.aoAlterar(registro => registros.push(registro));
  verificar.throws(() => c.alterar({ prefixo: '!', 'canais.voz': 'x' }), /inválida/);
  verificar.throws(() => c.alterar({ 'canais.inexistente': ID }), /desconhecida/);
  verificar.equal(c.prefixo, 'm!');
  c.alterar({ 'recursos.logsVoz': false }, { idAutor: '7' });
  verificar.deepEqual([c.idsCanaisLogs.voz, c.canais.voz], [null, ID]);
  verificar.deepEqual(registros.map(({ idAutor, mudancas }) => [idAutor, mudancas]), [['7', [{ campo: 'recursos.logsVoz', de: true, para: false }]]]);
  verificar.deepEqual(c.alterar({ prefixo: 'm!' }), []);
});

testar('erros não mostram token nem links assinados e separam falha temporária de configuração', () => {
  const linhas = [];
  criarRegistroErros({ segredos: ['segredo'], escrever: texto => linhas.push(texto) })('x', Object.assign(new Error('segredo em https://cdn.discordapp.com/a/b.png?hm=abc fim'), { code: 50001 }));
  verificar.match(linhas[0], /\[OCULTO\] em https:\/\/cdn\.discordapp\.com\/\[…\] fim \[código 50001\]/);
  verificar.match(explicarFalhaInicial({ code: 'TokenInvalid', message: '' }), /TOKEN_DISCORD/);
  verificar.match(explicarFalhaInicial({ code: 'ECONNRESET', message: '' }), /temporária/);
});

testar('arquivo salvo por uma versão anterior ganha as opções novas e mantém as escolhas', contexto => {
  const pasta = pastaDe(contexto);
  const primeira = criarConfiguracao({ pasta, ambiente: lerAmbiente(base) });
  primeira.alterar({ prefixo: '!', 'canais.entrada': ID });
  const caminho = join(pasta, 'configuracao.json');
  const antigo = JSON.parse(readFileSync(caminho, 'utf8'));
  for (const chave of ['acessos', 'blacklist', 'call', 'barrinhas']) delete antigo[chave];
  for (const chave of ['cargos', 'blacklist']) delete antigo.canais[chave];
  writeFileSync(caminho, JSON.stringify(antigo));
  const depois = criarConfiguracao({ pasta, ambiente: lerAmbiente(base) });
  verificar.deepEqual([depois.prefixo, depois.canais.entrada, depois.canais.cargos, depois.blacklist.minutos], ['!', ID, null, [15, 30, 60, 720, 1440]]);
  depois.alterar({ 'call.ativo': true });
  verificar.throws(() => depois.alterar({ 'blacklist.minutos': [] }));
  verificar.throws(() => depois.alterar({ 'barrinhas.icons.arquivo': '../../segredo.png' }));
});
