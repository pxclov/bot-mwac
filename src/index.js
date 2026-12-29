import { resolve } from 'node:path';
import { Events } from 'discord.js';
import { lerAmbiente } from './ambiente.js';
import { criarBot } from './bot.js';
import { criarCliente } from './cliente.js';
import { criarConfiguracao } from './configuracao.js';
import { criarRegistroErros, explicarFalhaInicial } from './diagnostico.js';

const registrarErro = criarRegistroErros({ segredos: [process.env.TOKEN_DISCORD?.trim()] });
let ambiente, cliente, bot;
try {
  ambiente = lerAmbiente();
  const pasta = resolve('dados', ambiente.idServidor);
  cliente = criarCliente();
  bot = criarBot({ cliente, pasta, registrarErro, configuracao: criarConfiguracao({ ambiente, pasta }) });
} catch (erro) {
  registrarErro('O bot não foi iniciado', erro);
  process.exit(1);
}

async function desistir(erro) {
  registrarErro(explicarFalhaInicial(erro), erro);
  bot.antirraid.encerrar();
  bot.blacklist.encerrar();
  bot.estadoLogs.encerrar();
  await cliente.destroy();
  process.exitCode = 1;
}
cliente.once(Events.ClientReady, () => bot.iniciar().catch(desistir));

let encerrando = false;
for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, async () => {
    if (encerrando) return;
    encerrando = true;
    const limite = setTimeout(() => process.exit(0), 5000);
    try { await bot.encerrar(); }
    catch (erro) { registrarErro('Falha no encerramento', erro); }
    await cliente.destroy();
    clearTimeout(limite);
  });
}

try { await cliente.login(ambiente.token); }
catch (erro) { await desistir(erro); }
