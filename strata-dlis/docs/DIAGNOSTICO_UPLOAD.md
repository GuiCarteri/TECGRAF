# Diagnóstico: DLIS não abria / não era enviado

Sintoma relatado (GitHub Codespaces, Visualizador e Publicação): ao escolher o arquivo a tela ficava parada, sem erro.

## Causa principal (corrigida)
`DlisClient` criava o Web Worker no construtor. Se o worker falhava ao iniciar, o `onerror` disparava antes de existir qualquer requisição pendente e o erro se perdia. Em seguida `parse()` enviava o arquivo a um worker morto e a promessa nunca resolvia. **Não pude reproduzir no Codespaces do usuário** (sem navegador nem credenciais aqui); a correção torna a falha visível e elimina a espera infinita.

Mudanças em `lib/dlis/client.ts` e `workers/dlis.worker.ts`:
- worker criado com `new Worker(new URL(...), { type: "module" })` (o build emite `dlis.worker-*.js`);
- handshake `{ ready: true }` com limite de 15 s;
- falha do worker rejeita todas as requisições, atuais e futuras, com mensagem traduzida;
- limite de tempo por leitura, proporcional ao tamanho;
- detalhes do erro do worker no console (`message`, `filename`, `lineno`).

## Outras causas tratadas
| Causa | Correção |
|---|---|
| `/viewer` exigia login para arquivos locais | Só `?file=<id>` exige login (`app/viewer/page.tsx`) |
| Conta `user` em Publicar via tela sem informação | Mostra papel e ID com botão copiar; `scripts/promote-admin.mjs` promove explicitamente |
| `sameOrigin` falhava atrás de proxy (Codespaces) | `ALLOWED_ORIGINS` opcional; em host local aceita `X-Forwarded-Host` e `Sec-Fetch-Site: same-origin`; `Origin: null` sempre recusado |
| Validação decodificava todos os canais (VDL/USIT) | Decodifica só o canal de profundidade; progresso por frame |
| SHA-256 em JavaScript puro no Worker | `crypto.DigestStream` nativo |
| Seletor da publicação desabilitado em silêncio | Aviso "Verificando sua conta…", erro com "Tentar de novo" e timeout de 10 s |
| Reescolher o mesmo arquivo não disparava `onChange` | `value` do input é limpo; `accept` removido (validação pelo cabeçalho RP66) |
| Erros 503 genéricos | `requestId` em toda resposta de erro e no log do servidor |
| Metadados grandes estourando a linha do D1 | Cliente envia metadados enxutos; servidor recusa > 1,5 MB |

## Como conferir no Codespace
1. `pnpm dev`, abra `/viewer`, escolha um DLIS. Se o leitor não iniciar, agora aparece o aviso e o console (F12) mostra o motivo.
2. Para publicar/entrar no Codespaces, defina `ALLOWED_ORIGINS` em `.dev.vars` (apenas você edita esse arquivo; ele nunca vai ao Git) com a URL pública da porta 5173.
3. Para virar publicador: `node scripts/promote-admin.mjs <uuid-do-supabase> admin`.
