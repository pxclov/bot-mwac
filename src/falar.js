import { ChannelType } from 'discord.js';
import { ErroUso, lerCanal, primeiraPalavra } from './comandos.js';
import { buscarCanal, permissoesAusentes } from './permissoes.js';

// Só para quem o dono listou em IDS_AUTORIZADOS_FALAR; ser administrador não basta.
export function criarComandoFalar({ configuracao, registrarErro }) {
  return async function aoFalar(comando) {
    if (!configuracao.idsFalar.has(comando.user.id)) { await comando.responder('Você não tem autorização para usar este comando.'); return; }
    const [mencao, texto] = primeiraPalavra(comando.texto);
    const idCanal = lerCanal(mencao);
    if (!idCanal) throw new ErroUso('Informe o canal.');
    if (!texto.trim()) throw new ErroUso('Falta o texto.');
    if (texto.length > 2000) throw new ErroUso('O texto pode ter até 2.000 caracteres.');
    const canal = await buscarCanal(comando.guild, idCanal);
    if (canal?.type !== ChannelType.GuildText) { await comando.responder('Escolha um canal de texto deste servidor.'); return; }
    const faltam = permissoesAusentes(canal, await comando.guild.members.fetchMe(), ['ViewChannel', 'SendMessages']);
    if (faltam.length) { await comando.responder(`Falta ao bot nesse canal: ${faltam.join(', ')}.`); return; }
    try {
      // O nonce faz o Discord devolver a mesma mensagem se a resposta do primeiro envio se perder.
      await canal.send({ content: texto, allowedMentions: { parse: [] }, nonce: comando.id, enforceNonce: true });
    } catch (erro) {
      registrarErro('Falha no envio do comando falar', erro);
      await comando.responder('Não consegui confirmar o envio. Confira o canal antes de tentar de novo.');
      return;
    }
    await comando.responder(`Mensagem enviada em <#${canal.id}>.`);
  };
}
