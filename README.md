# mwac

Bot de Discord para um servidor: logs, cargos, moderação, blacklist de cargos, limpeza com cópia em TXT, backups, antirraid, Instagram interno e match. Comandos por mensagem, com prefixo inicial `m!`.

## Primeira configuração

1. No [portal de desenvolvedores](https://discord.com/developers/applications), crie uma aplicação nova para o mwac. Em **Bot**, ligue **Server Members Intent** e **Message Content Intent**.
2. Convide o bot com o escopo `bot` e estas permissões: Ver Canais, Enviar Mensagens, Inserir Links, Anexar Arquivos, Ler Histórico, Gerenciar Mensagens, Gerenciar Canais (também libera o log de convites), Gerenciar Cargos, Ver Registro de Auditoria, Banir Membros e Castigar Membros.
3. No servidor, coloque o cargo do bot acima de todos os cargos que ele vai dar ou tirar e de quem ele pode banir ou castigar.
4. Instale o Node.js 22.12 ou mais novo e rode `npm ci`.
5. Copie `.env.example` para `.env` e preencha `TOKEN_DISCORD`, `ID_SERVIDOR` e, se quiser, `IDS_AUTORIZADOS_FALAR`.
6. Rode `npm start`.
7. No Discord, como administrador: `m!canais` cria os canais de logs que faltam; `m!config` define cargo automático, Instagram, cargos de call, barrinhas e o resto.
8. Um **dono do bot** abre `m!config` e preenche **Posse, panela e whitelist**. Os donos do bot são os IDs em `IDS_DONOS`, no `.env`; sem nenhum, vale o dono do servidor. Ninguém mais consegue, nem administradores. Até lá, só os donos conseguem dar cargos pelo bot.

`npm test` roda os testes com um Discord simulado: não precisa de token e não acessa a rede.

## Comandos

| Comando | Quem usa | O que faz |
|---|---|---|
| `cl`, `tomalerda`, `m!cl 20` | todos | Apaga as próprias mensagens do canal. Com número, só as mais recentes |
| `m!match @pessoa` | todos | Compatibilidade do par, igual o dia todo |
| `m!ig` | cargo de influenciadora | Abre o painel para postar |
| `m!panela` | cargo de acesso à panela | Dá PD, Antiban ou o cargo inferior a um ID. A whitelist decide cada cargo |
| `m!addinfluencer @pessoa` | quem tem esse cargo na whitelist | Libera a pessoa para postar no Instagram |
| `m!bl @pessoa motivo`, `ver`, `liberar`, `anular` | donos do bot e Posse | Blacklist de cargos. `liberar` encerra; `anular` também tira a ocorrência da contagem |
| `m!restringir @pessoa motivo`, `ver`, `liberar` | donos do bot e Posse | Impede a pessoa de usar o mwac |
| `m!falar #canal texto` | `IDS_AUTORIZADOS_FALAR` | Escreve pelo bot |
| `m!ban @pessoa motivo` | Banir Membros | Bane sem apagar mensagens. Quem tem Antiban, só Posse ou um dono do bot |
| `m!nuke` | administradores | Recria o canal na hora, **sem pedir confirmação** |
| `m!backup`, `m!backup #canal true` | administradores | Painel de backups, ou guarda um canal |
| `m!backupgeral ID_CATEGORIA` | administradores | Guarda uma categoria e os canais atuais dela |
| `m!recuperar`, `m!recuperar ID` | administradores | Recria um canal apagado |
| `m!config` (ou `m!painel`), `m!canais` | administradores | Configuração e canais de logs |
| `m!raid` (ou `m!proteger`), `m!raid status`, `ativar`, `desativar` | administradores | Antirraid |

`cl` e `tomalerda` funcionam com e sem prefixo.

## Onde fica cada configuração

- O `.env` guarda o token, o servidor, os donos do bot e quem usa `m!falar`. Isso só muda na hospedagem.
- O resto do `.env` é valor inicial. Depois do primeiro início vale o que está salvo em `dados/<ID_SERVIDOR>/configuracao.json`, alterado por `m!config`. Se os dois divergirem, o bot avisa no terminal.
- `configuracao-historico.jsonl`, na mesma pasta, registra quem mudou o quê e quando.

## Como cada parte se comporta

- **Logs:** cada assunto tem o próprio canal. Se o canal não existir ou for visível para quem não é administrador, o log é descartado, não vai para outro lugar, e volta sozinho quando o canal for corrigido.
- **Limpeza:** o TXT precisa chegar inteiro ao canal de mensagens antes da primeira exclusão. Se falhar, nada é apagado.
- **Whitelist:** diz quais cargos cada responsável (cargo ou pessoa) pode dar, e é conferida a cada pedido. Ter um cargo alto não autoriza nada. Posse, o acesso à panela e os cargos responsáveis só um dono do bot pode dar.
- **Antiban:** protege só do `m!ban`. Um ban feito direto no Discord não é impedido nem desfeito; aparece no log de moderação com um aviso.
- **Blacklist:** 15 min, 30 min, 1 h, 12 h e 24 h, em ordem. O bot tira os cargos que alcança, não deixa a pessoa dar nem receber cargos pelos comandos e devolve no fim. Depois da quinta, só registra e espera um dono do bot escolher a regra em `m!config`. Quem sai e volta continua na blacklist, e os cargos antigos ficam **para revisar**: `m!bl liberar` devolve.
- **Blacklist automática:** desligada. Um dono do bot pode ligar para cargo fora da whitelist e para ban sem autorização. Erro de digitação não conta.
- **Cargos de call:** entram e saem com a pessoa. O bot confere todo mundo ao ligar e ao reconectar.
- **Barrinhas:** em icons, uma mensagem com nove imagens recebe uma barrinha; com menos, o bot explica e não apaga nada. O passtime já tem canal e imagem, mas só funciona depois que o modelo da postagem for definido.
- **Antirraid:** começa só alertando. A quarentena é ligada por módulo em `m!raid` e usa o castigo do próprio Discord: tem prazo, é reversível e não esconde canais. O bot nunca bane sozinho.
- **Painéis:** só quem abriu usa. Expiram em 10 minutos parados e não funcionam depois de um reinício.

## Hospedagem

- Comando de início: `npm start`. Instalação: `npm ci`.
- A pasta `dados/` precisa estar em **disco persistente**. Sem isso, cada reinício perde configuração, backups e postagens. Ela contém conversas e anexos: restrinja o acesso e faça cópia dela.
- Rode **uma única instância**. Duas ao mesmo tempo repetem respostas e estragam os arquivos.
- Os backups guardam os anexos inteiros e não têm limite de espaço. Acompanhe o tamanho em `m!backup`.

## Limitações

- Tirar PD, Antiban ou influenciadora é feito direto no Discord: não há comando para isso.
- O bot não vê o que aconteceu enquanto estava desligado. Uma mensagem apagada que ele não tinha em memória aparece no log sem o conteúdo.
- O log de mensagem apagada não diz quem apagou, porque o Discord não informa.
- Um canal recuperado tem outro ID, e as mensagens são reenviadas pelo bot, com autor e data no texto.
- O nuke troca o ID do canal. O bot atualiza as próprias referências, mas links antigos, webhooks e outros bots que apontavam para ele deixam de funcionar.
- Os links de anexos no TXT da limpeza podem expirar. Os anexos em si só ficam guardados nos canais com backup.
