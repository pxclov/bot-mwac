import testar from 'node:test';
import verificar from 'node:assert/strict';
import { IDS } from './apoio/discord-falso.js';
import { ABERTO, CHAT, PERMISSOES, PRIVADO, esperar, ligarBot } from './apoio/bot-falso.js';

const BANS = '110000000000000050';
const bans = c => c.requisicoes.filter(({ method, rota }) => method === 'PUT' && rota.includes('/bans/'));
const ultima = c => c.falas(CHAT).at(-1).content;

testar('ban registra solicitante e motivo na auditoria, não apaga mensagens e gera um log só', async contexto => {
  const c = await ligarBot(contexto, { canais: [{ id: BANS, name: 'bans', permission_overwrites: PRIVADO }], ambiente: { ID_CANAL_MODERACAO: BANS } });
  let motivo;
  c.remoto.aoReceber(({ rota, method }) => { if (method === 'PUT' && rota.includes('/bans/')) motivo = rota; });
  await Promise.all([c.digitar(`m!ban <@${IDS.comum}> flood no chat`), c.digitar(`m!ban ${IDS.comum} de novo`)]);
  verificar.equal(bans(c).length, 1, 'sem ban duplicado');
  verificar.ok(motivo.endsWith(IDS.comum));
  verificar.equal(bans(c)[0].body.delete_message_seconds, 0);
  verificar.ok(c.falas(CHAT).some(({ content }) => content.includes(`<@${IDS.comum}> foi banido por <@${IDS.admin}>`)));
  const registro = { id: '500000000000000001', guild_id: IDS.servidor, user_id: IDS.bot, target_id: IDS.comum, action_type: 22, reason: 'Pedido por x' };
  c.eventos.receber('GUILD_AUDIT_LOG_ENTRY_CREATE', registro);
  c.eventos.receber('GUILD_AUDIT_LOG_ENTRY_CREATE', registro);
  await esperar();
  verificar.equal(c.falas(BANS).length, 1);
  verificar.match(c.textos(BANS)[0], /Membro banido/);
});

testar('ban respeita permissão, hierarquia e alvos protegidos', async contexto => {
  const c = await ligarBot(contexto);
  for (const [texto, autor, resposta] of [[`m!ban <@${IDS.admin}>`, IDS.comum, /precisa da permissão Banir/], [`m!ban <@${IDS.admin}>`, IDS.admin, /você mesmo/],
    [`m!ban <@${IDS.dono}>`, IDS.admin, /o dono/], [`m!ban <@${IDS.bot}>`, IDS.admin, /este bot/], ['m!ban <@100000000000000099>', IDS.admin, /não está no servidor/],
    ['m!ban fulano', IDS.admin, /Mencione a pessoa/], [`m!ban <@${IDS.comum}> ${'x'.repeat(401)}`, IDS.admin, /400/]]) {
    await c.digitar(texto, { autor });
    verificar.match(ultima(c), resposta, texto);
  }
  c.remoto.cargosDoMembro(IDS.comum, [IDS.cargoAdmin]);
  await c.digitar(`m!ban <@${IDS.comum}>`);
  verificar.match(ultima(c), /cargo abaixo do seu/);
  verificar.equal(bans(c).length, 0);
  await c.digitar(`m!ban <@${IDS.comum}>`, { autor: IDS.dono });
  verificar.equal(bans(c).length, 1, 'o dono supera a própria hierarquia');
});

testar('nem o dono supera a hierarquia do bot, e falha no ban não é dada como feita', async contexto => {
  const c = await ligarBot(contexto);
  c.remoto.cargosDoMembro(IDS.comum, [IDS.cargoBot]);
  await c.digitar(`m!ban <@${IDS.comum}>`, { autor: IDS.dono });
  verificar.match(ultima(c), /cargo do bot precisa estar acima/);
  c.remoto.cargosDoMembro(IDS.comum, []);
  c.remoto.aoReceber(({ rota }) => { if (rota.includes('/bans/')) throw Object.assign(new Error('x'), { status: 500 }); });
  await c.digitar(`m!ban <@${IDS.comum}>`);
  verificar.match(ultima(c), /Não consegui confirmar/);
  const semPermissao = await ligarBot(contexto, { permissoesBot: PERMISSOES.filter(nome => nome !== 'BanMembers') });
  await semPermissao.digitar(`m!ban <@${IDS.comum}>`);
  verificar.match(ultima(semPermissao), /bot precisa da permissão Banir/);
});

testar('m!falar só aceita os IDs do ambiente, nem administradores entram', async contexto => {
  const c = await ligarBot(contexto, { ambiente: { IDS_AUTORIZADOS_FALAR: IDS.comum } });
  await c.digitar(`m!falar <#${ABERTO}> oi`);
  verificar.match(ultima(c), /não tem autorização/);
  verificar.equal(c.falas(ABERTO).length, 0);
  await c.digitar(`m!falar <#${ABERTO}> oi  @everyone\nlinha`, { autor: IDS.comum });
  const [enviada] = c.falas(ABERTO);
  verificar.equal(enviada.content, 'oi  @everyone\nlinha');
  verificar.deepEqual(enviada.allowed_mentions.parse, []);
  await c.digitar('m!falar <#100000000000000099> oi', { autor: IDS.comum });
  verificar.match(ultima(c), /Escolha um canal de texto/);
  verificar.equal(c.falas(ABERTO).length, 1);
});
