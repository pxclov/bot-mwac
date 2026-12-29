# Ícones das mensagens do bot

SVGs exportados pelo usuário do Icon Finder do Discord Canary. PNGs transparentes de 128 × 128 usados como emojis da aplicação. As cópias duplicadas recebidas não foram incluídas.

- DoorEnterIcon e DoorExitIcon identificam entradas e saídas de membros.
- MicrophoneIcon e VoiceXIcon identificam entradas e saídas de call.
- ModerationIcon identifica bans, expulsões e castigos.
- TrashIcon identifica limpezas.
- CloudUploadIcon e RetryIcon identificam backups e recuperações.
- CircleCheckIcon e CircleXIcon identificam o bot online e offline.
- WarningIcon identifica avisos e falhas.
- LinkIcon (`convite`) identifica convites criados; UserIcon (`usuario`) e ListBulletsIcon (`detalhes`) marcam as seções.
- Nos painéis: PencilIcon (`editar`), UndoIcon (`voltar`), ShieldIcon (`protecao`), CrownIcon (`coroa`), MedalIcon (`medalha`), KeyIcon (`chave`), DenyIcon (`desativado`), ClockWarningIcon (`pendente`), ClockIcon (`tempo`), FolderIcon (`pasta`), FolderPlusIcon (`pasta_mais`), CirclePlusIcon (`adicionar`), AttachmentIcon (`anexo`), ImageIcon (`imagem`), EyeIcon (`olho`), EyeSlashIcon (`olho_cortado`), LockIcon (`trancado`), LockUnlockedIcon (`destrancado`), BellIcon (`sino`) e VoiceNormalIcon (`som`).

O carregamento em `src/icones.js` reutiliza emojis existentes pelo nome. Se um ícone falhar, a mensagem sai só com o texto, sem impedir os comandos. Nos embeds de log, o desenho aparece junto ao cabeçalho. Respostas de comandos usam emojis personalizados no texto. Mensagens históricas republicadas pelo backup preservam seu conteúdo.

Os SVGs originais estão preservados. Os PNGs, inclusive os do Instagram, são todos rosa claro (`#FFB3D9`), a mesma cor dos embeds e painéis (`ROSA` em `src/icones.js`). O uso não reativa recursos desativados.
