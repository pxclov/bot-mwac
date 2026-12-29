import testar from 'node:test';
import verificar from 'node:assert/strict';
import { Collection, EmbedBuilder } from 'discord.js';
import sharp from 'sharp';
import { readFileSync, readdirSync } from 'node:fs';
import { ARQUIVOS_ICONES, emojiDe, prepararIconesBot, mensagemComIcone, logComIcone } from '../src/icones.js';

testar('ícones reutilizam emojis existentes, toleram falhas e preservam conteúdo e limites', async () => {
 const existentes = new Collection([['1', {id:'1',name:'mwac_entrada_v1'}]]);
 const criados=[],erros=[];
 const cliente={application:{emojis:{fetch:async()=>existentes,create:async dados=>{
  criados.push(dados);if(dados.name==='mwac_aviso_v1')throw new Error('limite');
  const imagem=await sharp(dados.attachment).metadata();verificar.equal(imagem.width,128);verificar.equal(imagem.hasAlpha,true);
  return {id:String(criados.length+1),name:dados.name};
 }}}};
 await prepararIconesBot(cliente,(...erro)=>erros.push(erro));
 verificar.equal(criados.length,Object.keys(ARQUIVOS_ICONES).length-1);verificar.equal(erros.length,1);
 verificar.match(mensagemComIcone('Backup ativado','backup'),/^<:mwac_backup_v1:/);
 verificar.equal(mensagemComIcone('Falha','aviso'),'Falha');verificar.equal(emojiDe('aviso'),undefined);
 const texto='x'.repeat(2000);verificar.equal(mensagemComIcone(texto,'backup'),texto);
 const dados={title:'Membro entrou',color:123,fields:[{name:'Membro',value:'teste'}]};
 const log=logComIcone(dados,'entrada');
 verificar.equal(log.author.name,dados.title);verificar.match(log.author.icon_url,/\/1.png$/);
 verificar.deepEqual(log.fields,dados.fields);verificar.equal(dados.title,'Membro entrou');
 verificar.doesNotThrow(()=>new EmbedBuilder(log).toJSON());
 verificar.match(logComIcone({title:'Bot offline'},'status').author.icon_url,/\.png$/);
 await prepararIconesBot(cliente,(...erro)=>erros.push(erro));verificar.equal(criados.filter(c=>c.name==='mwac_entrada_v1').length,0);
 await prepararIconesBot({application:{emojis:{fetch:async()=>{throw new Error('offline');}}}},()=>{});
 verificar.equal(mensagemComIcone('Backup','backup'),'Backup');
 verificar.equal(logComIcone(dados,'entrada').title,'Membro entrou');
});

testar('o código não usa emoji padrão e todo ícone citado existe', () => {
  const pasta = new URL('../src/', import.meta.url);
  const citados = new Set();
  for (const nome of readdirSync(pasta)) {
    const texto = readFileSync(new URL(nome, pasta), 'utf8');
    verificar.doesNotMatch(texto, /\p{Extended_Pictographic}|\u{FE0F}/u, nome);
    for (const [, tipo] of texto.matchAll(/(?:iconeEmTexto|emojiDe)\('(\w+)'\)/g)) citados.add(tipo);
    for (const [, valor] of texto.matchAll(/\bicone: ([^,}\n]+)/g)) for (const [, tipo] of valor.replace(/=== '\w+'/, '').matchAll(/'(\w+)'/g)) citados.add(tipo);
  }
  verificar.ok(citados.size > 25);
  verificar.deepEqual([...citados].filter(tipo => !Object.hasOwn(ARQUIVOS_ICONES, tipo)), []);
});
