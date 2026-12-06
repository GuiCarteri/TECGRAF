# Diagnóstico: DLIS não abria / não era enviado (dez/2026)

Sintoma relatado (GitHub Codespaces, Visualizador e Publicação): ao escolher o arquivo a tela ficava parada, sem erro.

**Limite desta análise:** não foi possível reproduzir no Codespaces do usuário (sem navegador nem credenciais no ambiente de desenvolvimento). As correções abaixo eliminam as esperas infinitas e tornam as falhas visíveis; a causa exata deve ser confirmada abrindo o console (F12).

## Mudanças
| Causa provável | Correção |
|---|---|
| O worker de leitura podia falhar ao iniciar ou travar sem avisar e a promessa nunca terminava | `lib/dlis/client.ts`: handshake `{ ready: true }` (limite de 15 s), limite de inatividade proporcional ao tamanho do arquivo, erro do worker registrado no console (`message`, `filename`, `lineno`) e mensagens traduzidas |
| `/viewer` exigia login mesmo para arquivo local | `app/viewer/page.tsx`: só `?file=<id>` exige login; com sessão válida o espaço de trabalho continua disponível |
| Checagem de origem recusava requisições atrás de proxy (Codespaces) | `lib/server/auth.ts`: `ALLOWED_ORIGINS` opcional; em host local aceita `X-Forwarded-Host` e `Sec-Fetch-Site: same-origin`; `Origin: null` sempre recusado |
| SHA-256 do arquivo inteiro em JavaScript dentro do Worker | `crypto.DigestStream` nativo em `lib/server/handlers.ts` |
| Conta `user` em Publicar via tela sem informação | A tela mostra papel e ID com botão copiar; `scripts/promote-admin.mjs` promove explicitamente |
| Erros 503 genéricos | `requestId` em toda resposta de erro (também no log do servidor) |
| Metadados enormes | Servidor recusa metadados acima de 1,5 MB |

## Como conferir no Codespace
1. `pnpm dev`, abra `/viewer` e escolha um DLIS. Se o leitor não iniciar, aparece o aviso e o console mostra o motivo.
2. Para entrar/publicar atrás do proxy, defina `ALLOWED_ORIGINS` no seu `.dev.vars` (arquivo local, fora do Git) com a URL pública da porta 5173.
3. Para virar publicador: `node scripts/promote-admin.mjs <uuid-do-supabase> admin`.
