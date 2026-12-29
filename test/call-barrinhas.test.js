import testar from 'node:test';
import verificar from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IDS, anexoBruto } from './apoio/discord-falso.js';
import { ABERTO, CHAT, ate, esperar, ligarBot } from './apoio/bot-falso.js';

const L1 = '500000000000000051', L2 = '500000000000000052', ALTO = '500000000000000053';
const CALL = '110000000000000051', OUTRA = '110000000000000052';
const cargosExtras = [{ id: L1, position: 1 }, { id: L2, position: 1 }, { id: ALTO, position: 6 }];
const canais = [{ id: CALL, name: 'call', type: 2 }, { id: OUTRA, name: 'outra', type: 2 }];
const mudancas = c => c.requisicoes.filter(({ method, rota }) => ['PUT', 'DELETE'].includes(method) && rota.includes('/roles/')).length;

testar('cargo de call entra e sai com a pessoa, sem mexer nos outros nem repetir na troca de canal', async contexto => {
  const c = await ligarBot(contexto, { cargosExtras, canais, opcoes: { 'call.ativo': true, 'call.cargos': [L1, L2] } });
  const roles = () => [...c.remoto.membro(IDS.comum).roles].sort();
  const mover = async canal => { c.eventos.voz(IDS.comum, canal); await esperar(80); };
  await mover(CALL);
  verificar.deepEqual(roles(), [IDS.cargoComum, L1, L2]);
  const antes = mudancas(c);
  await mover(OUTRA);
  verificar.equal(mudancas(c), antes, 'trocar de call não tira nem dá de novo');
  await mover(null);
  verificar.deepEqual(roles(), [IDS.cargoComum]);
  c.eventos.voz(IDS.comum, CALL); c.eventos.voz(IDS.comum, null);
  await esperar(150);
  verificar.deepEqual(roles(), [IDS.cargoComum], 'entrar e sair rápido termina sem o cargo');
  c.configuracao.alterar({ 'call.canais': [CALL] });
  await mover(OUTRA);
  verificar.deepEqual(roles(), [IDS.cargoComum], 'fora dos canais escolhidos não vale');
  await mover(CALL);
  verificar.deepEqual(roles(), [IDS.cargoComum, L1, L2]);
  c.configuracao.alterar({ 'call.cargos': [L1] });
  await ate(() => !roles().includes(L2));
  c.configuracao.alterar({ 'call.ativo': false });
  await ate(() => !roles().includes(L1));
  verificar.deepEqual(c.erros, []);
});

testar('cargo que o bot não alcança gera um aviso só, sem ficar tentando', async contexto => {
  const c = await ligarBot(contexto, { cargosExtras, canais, opcoes: { 'call.ativo': true, 'call.cargos': [ALTO] } });
  for (const canal of [CALL, OUTRA, null, CALL]) { c.eventos.voz(IDS.comum, canal); await esperar(50); }
  verificar.equal(mudancas(c), 0);
  verificar.equal(c.erros.filter(texto => texto.includes(ALTO)).length, 1);
});

testar('ao ligar e ao reconectar, acerta quem mudou de call sem o bot ver', async contexto => {
  const c = await ligarBot(contexto, { cargosExtras, canais, iniciar: false, opcoes: { 'call.ativo': true, 'call.cargos': [L1] } });
  c.remoto.cargosDoMembro(IDS.comum, [IDS.cargoComum, L1]); // Ficou com o cargo de antes.
  c.eventos.voz(IDS.admin, CALL);
  await c.bot.iniciar();
  verificar.deepEqual([c.remoto.membro(IDS.comum).roles, c.remoto.membro(IDS.admin).roles], [[IDS.cargoComum], [IDS.cargoAdmin, L1]]);
  c.eventos.servidorFora();
  c.eventos.servidorDeVolta({ voice_states: [{ user_id: IDS.comum, channel_id: CALL, session_id: 'y' }] });
  await ate(() => c.remoto.membro(IDS.comum).roles.includes(L1) && !c.remoto.membro(IDS.admin).roles.includes(L1));
});

const imagens = quantidade => Array.from({ length: quantidade }, (_, indice) => anexoBruto(`6000000000000000${10 + indice}`, `i${indice}.png`));
async function comIcons(contexto) {
  const c = await ligarBot(contexto, { opcoes: { 'barrinhas.icons': { ativo: true, idCanal: ABERTO, arquivo: 'icons-1.png' } } });
  mkdirSync(join(c.pasta, 'barrinhas'), { recursive: true });
  writeFileSync(join(c.pasta, 'barrinhas', 'icons-1.png'), 'BARRA');
  c.barras = canal => c.requisicoes.filter(({ method, rota, arquivos }) => method === 'POST' && rota === `/channels/${canal}/messages` && arquivos?.length);
  c.postar = (quantidade, extra) => c.digitar('', { canal: ABERTO, autor: IDS.comum, attachments: imagens(quantidade), ...extra });
  return c;
}

testar('nove imagens na mesma mensagem geram uma barrinha; menos que isso só explica', async contexto => {
  const c = await comIcons(contexto);
  const mensagem = await c.postar(9);
  verificar.equal(c.barras(ABERTO).length, 1);
  verificar.equal(c.barras(ABERTO)[0].arquivos[0].texto, 'BARRA');
  c.eventos.mensagemCriada(mensagem);
  await esperar();
  verificar.equal(c.barras(ABERTO).length, 1, 'evento repetido não duplica');
  for (let i = 0; i < 3; i++) await c.postar(3);
  verificar.equal(c.barras(ABERTO).length, 1, 'mensagens soltas não são somadas');
  verificar.match(c.textos(ABERTO).at(-1), /9 imagens na mesma mensagem; esta tem 3/);
  const falas = c.falas(ABERTO).length;
  await c.digitar('só texto', { canal: ABERTO, autor: IDS.comum });
  await c.postar(9, { autor: IDS.bot });
  await c.digitar('', { canal: CHAT, autor: IDS.comum, attachments: imagens(9) });
  verificar.equal(c.falas(ABERTO).length, falas, 'texto, mensagens do bot e outros canais não contam');
  verificar.ok(!c.requisicoes.some(({ method, rota }) => method === 'DELETE' && rota.includes('/messages/')), 'nada é apagado');
  await Promise.all([c.postar(9), c.postar(9)]);
  verificar.equal(c.barras(ABERTO).length, 3, 'uma para cada postagem');
});

testar('passtime fica pendente e não aplica a regra de icons', async contexto => {
  const c = await comIcons(contexto);
  c.configuracao.alterar({ 'barrinhas.icons.idCanal': CHAT, 'barrinhas.passtime': { ativo: true, idCanal: ABERTO, arquivo: 'icons-1.png' } });
  await c.postar(9);
  verificar.equal(c.falas(ABERTO).length, 0);
  await c.digitar('m!config');
  const p = c.painel();
  await p.escolher('ir|barrinha|passtime');
  verificar.match(p.texto(), /falta o modelo da postagem/);
});

testar('barrinha é enviada, trocada e removida pelo painel, com o arquivo guardado no bot', async contexto => {
  const c = await ligarBot(contexto);
  const real = globalThis.fetch;
  contexto.after(() => { globalThis.fetch = real; });
  let conteudo = 'PRIMEIRA';
  globalThis.fetch = async () => new Response(conteudo);
  await c.digitar('m!config');
  const p = c.painel();
  await p.escolher('ir|barrinha|icons');
  await p.escolher('alternar');
  verificar.match(p.texto(), /Escolha antes o canal e a imagem/);
  await p.selecionar('canal', ABERTO);
  const mandar = async extra => { const { modal } = await p.escolher('arquivo'); await p.enviarArquivo(modal, 'arquivo', anexoBruto('600000000000000001', 'b.gif', { size: conteudo.length, content_type: 'image/gif', ...extra })); };
  await mandar({ content_type: 'application/pdf' });
  verificar.match(p.texto(), /Envie uma imagem/);
  await mandar({ url: 'https://exemplo.com/b.gif' });
  verificar.match(p.texto(), /Não consegui concluir/);
  verificar.equal(c.configuracao.barrinhas.icons.arquivo, null);
  await mandar();
  const pasta = join(c.pasta, 'barrinhas');
  const primeiro = c.configuracao.barrinhas.icons.arquivo;
  verificar.equal(readFileSync(join(pasta, primeiro), 'utf8'), 'PRIMEIRA');
  await p.escolher('alternar');
  verificar.equal(c.configuracao.barrinhas.icons.ativo, true);
  conteudo = 'SEGUNDA';
  await mandar();
  verificar.deepEqual(readdirSync(pasta), [c.configuracao.barrinhas.icons.arquivo], 'a antiga sai depois da troca');
  verificar.ok(!existsSync(join(pasta, primeiro)));
  await p.escolher('remover');
  verificar.deepEqual([c.configuracao.barrinhas.icons, readdirSync(pasta)], [{ ativo: false, idCanal: null, arquivo: null }, []]);
});

testar('depois de um nuke, barrinhas e canais de call apontam para o canal novo', async contexto => {
  const c = await comIcons(contexto);
  c.configuracao.alterar({ 'call.canais': [ABERTO] });
  await c.digitar('m!nuke', { canal: ABERTO, pausa: 300 });
  await ate(() => c.configuracao.barrinhas.icons.idCanal !== ABERTO);
  const novo = c.configuracao.barrinhas.icons.idCanal;
  verificar.deepEqual(c.configuracao.call.canais, [novo]);
  verificar.deepEqual(c.falas(novo).map(({ content }) => content), [`Canal recriado por <@${IDS.admin}>.`]);
});
