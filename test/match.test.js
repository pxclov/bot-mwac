import testar from 'node:test';
import verificar from 'node:assert/strict';
import sharp from 'sharp';
import { calcularMatch, criarComandoMatch, criarImagemMatch, nomeLegivel } from '../src/match.js';

const A = '100000000000000001', B = '100000000000000002';
function cenario({ alvo = { id: B, displayName: 'Bia', bot: false }, texto = `<@${B}>`, ...opcoes } = {}) {
  const respostas = [], erros = [];
  const comando = { texto, guildId: 's', user: { id: A, displayName: 'Ana' }, guild: { client: { users: { fetch: async () => alvo } } },
    responder: async dados => respostas.push(typeof dados === 'string' ? { content: dados } : dados) };
  const executar = criarComandoMatch({ registrarErro: (...erro) => erros.push(erro), obterAvatar: async () => null, gerarImagem: async () => Buffer.from('png'), ...opcoes });
  return { respostas, erros, executar: () => executar(comando) };
}

testar('match é simétrico, estável no dia de São Paulo e fica entre 0 e 100, sem exceções', () => {
  const dia = new Date('2026-12-07T12:00:00Z');
  verificar.equal(calcularMatch('s', 'a', 'b', dia), calcularMatch('s', 'b', 'a', dia));
  // 02:59 e 03:01 UTC são dias diferentes em São Paulo.
  verificar.equal(calcularMatch('s', 'a', 'b', new Date('2026-12-08T02:59:00Z')), calcularMatch('s', 'a', 'b', dia));
  const mudou = [...Array(20).keys()].some(i => calcularMatch('s', 'a', String(i), dia) !== calcularMatch('s', 'a', String(i), new Date('2026-12-08T03:01:00Z')));
  verificar.ok(mudou);
  for (const [um, dois] of [['530971580780511244', '1338565354267607182'], ...[...Array(200).keys()].map(i => ['a', String(i)])]) {
    const total = calcularMatch('s', um, dois, dia);
    verificar.ok(total >= 0 && total <= 100);
  }
});

testar('imagem suporta XML, nomes decorados e extremos; o que a fonte não tem não vira quadrado', async () => {
  verificar.equal(nomeLegivel('𝓐𝓷𝓪 ✨'), 'Ana');
  verificar.equal(nomeLegivel('José çã'), 'José çã');
  verificar.equal(nomeLegivel('漢字'), 'Sem nome');
  for (const porcentagem of [0, 60, 100]) {
    const { format, width, height } = await sharp(await criarImagemMatch({ nomePrimeiro: 'A<&"', nomeSegundo: '🎉', porcentagem })).metadata();
    verificar.deepEqual([format, width, height], ['png', 800, 440]);
  }
  await verificar.rejects(criarImagemMatch({ porcentagem: 101 }), /inválida/);
});

testar('texto sai antes da imagem e continua quando ela falha ou trava', async () => {
  const certo = cenario();
  await certo.executar();
  verificar.equal(certo.respostas[1].files.length, 1);
  verificar.equal(certo.respostas[0].content, certo.respostas[1].content);
  for (const gerarImagem of [() => new Promise(() => {}), async () => { throw new Error('x'); }]) {
    const c = cenario({ gerarImagem, prazoImagem: 10 });
    await c.executar();
    verificar.equal(c.respostas.length, 1);
    verificar.match(c.respostas[0].content, /\*\*\d+%\*\*/);
    verificar.equal(c.erros.length, 1);
  }
});

testar('recusa bot, a própria pessoa e falta de menção', async () => {
  for (const alvo of [{ id: B, bot: true }, { id: A }]) {
    const c = cenario({ alvo });
    await c.executar();
    verificar.match(c.respostas[0].content, /Escolha outra pessoa/);
  }
  await verificar.rejects(cenario({ texto: 'fulano' }).executar(), /Mencione/);
});
