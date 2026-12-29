import { join } from 'node:path';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { gravarJson, lerJson } from './armazenamento.js';
import { buscarCanal, ehAdministrador, permissoesAusentes } from './permissoes.js';

const SEM_MENCOES = { allowedMentions: { parse: [] } };

// Nukes que não chegaram ao fim ficam em disco, para alguém conferir o que realmente aconteceu.
export function criarDiarioNuke({ pasta = null } = {}) {
  const caminho = pasta && join(pasta, 'nukes-pendentes.json');
  const pendentes = (caminho && lerJson(caminho, 'O diário de nukes')) ?? {};
  const gravar = () => { if (caminho) gravarJson(caminho, pendentes); };
  return {
    anotar(id, dados) { pendentes[id] = { ...pendentes[id], ...dados, quando: new Date().toISOString() }; gravar(); },
    concluir(id) { delete pendentes[id]; gravar(); },
    listar: () => Object.entries(pendentes).map(([antigo, dados]) => ({ antigo, ...dados })),
  };
}

export function criarComandoNuke({ configuracao, estadoLogs, enviarLog, registrarErro, diario = criarDiarioNuke(), backup = null, aoTrocarCanal = async () => {} }) {
  const emAndamento = new Set();

  async function conferir(comando) {
    const servidor = comando.guild;
    if (!await ehAdministrador(servidor, comando.user.id)) return { recusa: `Somente administradores podem usar \`${comando.prefixo}nuke\`.` };
    const canal = await buscarCanal(servidor, comando.channel.id);
    if (canal?.type !== ChannelType.GuildText) return { recusa: 'Use o nuke em um canal de texto comum.' };
    if (backup?.ocupado(canal.id)) return { recusa: 'Este canal está sendo recuperado de um backup. Aguarde.' };
    const bot = await servidor.members.fetchMe({ force: true });
    if (!bot.permissions.has(PermissionFlagsBits.ManageChannels)) return { recusa: 'O bot precisa de Gerenciar Canais.' };
    const faltam = permissoesAusentes(canal, bot, ['ManageChannels', 'ViewChannel', 'SendMessages']);
    return faltam.length ? { recusa: `Falta ao bot neste canal: ${faltam.join(', ')}.` } : { canal };
  }

  // Tudo o que o bot sabia sobre o canal antigo passa para o novo; devolve o que não deu certo.
  async function atualizarDestinos(canal, novo, idAutor) {
    const falhas = [];
    const tentar = async (nome, tarefa) => {
      try { return await tarefa(); }
      catch (erro) { registrarErro(`Nuke ${canal.id} → ${novo.id}: falha ao atualizar ${nome}`, erro); falhas.push(nome); return []; }
    };
    const mudancas = await tentar('os destinos', () => configuracao.trocarCanal(canal.id, novo.id, { idAutor, origem: 'nuke' }));
    await tentar('o backup', () => backup?.acompanharNovo(canal.id, novo));
    await tentar('os recursos ligados ao canal', () => aoTrocarCanal(canal, novo));
    // Nada sai para o canal novo antes desta conferência de privacidade.
    if (mudancas.length) await tentar('a conferência de privacidade', () => estadoLogs.validarTudo());
    return { falhas, mudancas };
  }

  return async function aoNuke(comando) {
    const { user } = comando;
    const idCanal = comando.channel.id;
    if (emAndamento.has(idCanal)) { await comando.responder('Já existe um nuke em andamento neste canal.'); return; }
    emAndamento.add(idCanal);
    let novo;
    let etapa = 'criar';
    try {
      const { canal, recusa } = await conferir(comando);
      if (recusa) { await comando.responder(recusa); return; }
      const motivo = `Nuke pedido por ${user.id}`;
      // clone mantém nome, categoria, permissões e configurações. O original só sai depois da cópia pronta.
      novo = await canal.clone({ reason: motivo });
      etapa = 'posicionar';
      await novo.setPosition(canal.rawPosition);
      etapa = 'excluir';
      diario.anotar(idCanal, { novo: novo.id, idAutor: user.id, etapa: 'excluindo o canal antigo' });
      try { await canal.delete(motivo); }
      catch (erro) {
        // Erro com resultado incerto: só consulta se o canal ainda existe, sem tentar apagar de novo.
        if (await buscarCanal(comando.guild, idCanal).catch(() => canal)) throw erro;
        registrarErro(`Nuke do canal ${idCanal}: a exclusão deu erro, mas o canal já não existe`, erro);
      }
      etapa = 'atualizar';
      const { falhas, mudancas } = await atualizarDestinos(canal, novo, user.id);
      try {
        if (falhas.length) diario.anotar(idCanal, { etapa: `canal recriado, mas faltou atualizar ${falhas.join(' e ')}` });
        else diario.concluir(idCanal);
      } catch (erro) { registrarErro('Falha ao gravar o diário de nukes', erro); }
      await enviarLog({ title: falhas.length ? 'Nuke concluído com pendências' : 'Nuke concluído', color: 0xed4245, responsavel: { id: user.id, user },
        fields: [{ name: 'Canal antigo', value: `${canal.name} (${idCanal})` }, { name: 'Canal novo', value: `<#${novo.id}> (${novo.id})` },
          { name: 'Destinos atualizados', value: mudancas.map(({ campo }) => campo).join(', ') || 'nenhum' },
          ...(falhas.length ? [{ name: 'Não atualizado', value: falhas.join(', ') }] : [])] }, 'nuke');
      etapa = 'avisar';
      await novo.send({ content: `Canal recriado por <@${user.id}>.${falhas.length ? `\nNão consegui atualizar ${falhas.join(' e ')}. Confira em \`${configuracao.prefixo}config\`.` : ''}`, ...SEM_MENCOES });
    } catch (erro) {
      registrarErro(`Nuke do canal ${idCanal} parou ao ${etapa}${novo ? ` (cópia ${novo.id})` : ''}`, erro);
      if (['avisar', 'atualizar'].includes(etapa)) return;
      const content = {
        criar: 'Não consegui criar a cópia do canal. O original não foi apagado. Confira se sobrou alguma cópia antes de tentar de novo.',
        posicionar: `Criei a cópia <#${novo?.id}>, mas não consegui posicioná-la. O original não foi apagado. Confira os dois.`,
        excluir: `Criei a cópia <#${novo?.id}>, mas não consegui confirmar se o canal antigo foi apagado. Confira os dois.`,
      }[etapa];
      try { await comando.responder(content); }
      catch (falha) {
        // Sem o canal antigo, a cópia é o único lugar que resta para contar o que houve.
        try { if (!novo) throw falha; await novo.send({ content, ...SEM_MENCOES }); }
        catch (ultima) { registrarErro('Falha ao responder ao nuke', ultima); }
      }
    } finally { emAndamento.delete(idCanal); }
  };
}
