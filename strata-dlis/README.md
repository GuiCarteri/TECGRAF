# STRATA DLIS

Atualização de 06/11/2026: [cores e marcações por região](docs/MARCACOES.md). Inclui instruções de uso, testes e limitações desta revisão.

Biblioteca pública e análise de arquivos DLIS RP66 V1, com autenticação por e-mail/senha e interface em português, inglês, chinês simplificado e espanhol.

## Arquitetura

- React 19 + TypeScript. As rotas `app/` usam a API do App Router, executada por **Vinext sobre Vite**. Não execute `next build` neste projeto.
- Cloudflare Workers executa páginas e API. **D1 (`DB`)** mantém usuários, permissões, metadados, análises, pontos, histórico e registros de exportação. **R2 (`BUCKET`)** armazena arquivos publicados.
- No build de produção, Supabase Auth gerencia senhas, confirmação, recuperação e sessões. Não é necessário migrar os dados da aplicação para um banco Supabase.
- Arquivos locais são processados no navegador por Web Worker. O parser foi corrigido contra RP66 V1 e comparado com dlisio. Exportações de pontos e paleta foram preservadas; classificações continuam provisórias.
- Nenhum login por headers, identidade simulada ou infraestrutura de editor é utilizado pela aplicação. O ambiente de testes tem fixtures isoladas, que nunca entram no build de produção.

O processamento do arquivo é client-side; biblioteca, autenticação, publicação e sincronização requerem o backend. Esta aplicação completa não é um site estático nem oferece funcionamento integral offline. **GitHub Pages, isoladamente, não executa Workers, D1, R2 ou as rotas da API.** O GitHub pode armazenar o código; a execução proposta usa contas próprias Cloudflare e Supabase.

## Instalação local

Com Node.js 22.18 ou superior e npm, execute `npm run dev` na raiz do repositório ou em `strata-dlis/`. A primeira execução instala as dependências com pnpm 11.25.0 pelo npm e aplica as migrações no D1 local. O catálogo abre em **http://localhost:5173**. Python é opcional para rodar o site e necessário para os testes de banco e de ciência.

Em outro terminal, `npm run seed` importa os DLIS de `samples/` na raiz ou em `strata-dlis/`. Se essas pastas estiverem vazias ou ausentes, o comando cria os DLIS fictícios Aurora e Boreal em **Exemplos sintéticos**. O comando atua no banco e no bucket locais. Use `npm run doctor` antes de iniciar para verificar o ambiente. As mensagens explicam em português como corrigir porta ocupada ou configuração incompleta.

O arquivo `.env.example` contém os padrões do modo de desenvolvimento. O início manual cria `.dev.vars` apenas se o arquivo ainda não existir. O Git ignora as variáveis locais e o estado `.wrangler/`. Com ambas as variáveis Supabase vazias, o Vite habilita contas locais com senha Argon2id e confirmação por código de uso único. No cadastro e em “Esqueci minha senha”, consulte o código em outro terminal com `npm run local -- mail seu@email.test`. O código vale dez minutos. Após confirmar e abrir **Minha conta**, `npm run local -- role seu@email.test publisher` habilita o envio. Use `admin` no lugar de `publisher` para testar a revisão no seu banco local.

Quando as duas variáveis apontam para um projeto Supabase, o servidor usa esse provedor. Uma configuração parcial desabilita as contas. O build de produção requer a configuração do Supabase para autenticar usuários. O catálogo continua disponível para visitantes.

Em **Publicar DLIS**, selecione um ou mais arquivos. Cada arquivo tem leitura, confirmação e autorização próprias. A conta exibe o envio assim que o servidor confirma o hash. A biblioteca inclui arquivos públicos aprovados e atualiza ao voltar à aba e a cada 30 segundos enquanto visível. A aprovação em outra aba do mesmo navegador dispara uma atualização imediata entre abas que compartilham o canal. **Filtros técnicos** busca por poço, campo, curva, ferramenta e sobreposição de profundidades em metros.

A migração indexa os metadados disponíveis das publicações anteriores. Para recuperar uma miniatura, data, ferramenta ou intervalo ausente, abra **Administração → Revisar → Reindexar DLIS**. O Worker lê o objeto existente e a API confere seu hash antes de gravar o índice. A revisão e a visibilidade escolhidas continuam a valer.

O ID D1 zerado em `wrangler.json` serve apenas como placeholder local. `pnpm deploy` recusa esse ID. O Vite/Miniflare pode buscar informações auxiliares da Cloudflare; em um ambiente local sem essa conectividade, use `CLOUDFLARE_CF_FETCH_ENABLED=false`. Isso não substitui o provedor de autenticação nem altera permissões.

## Codespaces: início manual

Abrir o Codespace **não executa o site**. A configuração desativa restauração de terminais, tarefas automáticas e reabertura de portas antigas. Apenas a porta 5173 está configurada para encaminhamento; nenhum navegador é aberto automaticamente. A instalação de dependências em `postCreateCommand` não inicia o servidor.

Depois de atualizar o código, aplique a configuração do container com **Codespaces: Rebuild Container** uma vez. Isso encerra os processos antigos. Alterar o repositório não encerra um servidor que já esteja rodando; enquanto não reconstruir, pare o terminal antigo com `Ctrl+C`.

Para iniciar, execute `npm run dev` na raiz. Encerre com `Ctrl+C`. Esse comando prepara apenas o D1 local e inicia o Vite na porta 5173; se ela estiver ocupada, retorna erro em vez de abrir 5174, 5175 etc. Mantenha a porta privada na aba **Ports**. No ambiente Codespaces, o endereço HTTPS do próprio Codespace é autorizado e usado pelo WebSocket.

O container já instala pnpm; não é necessário executar `corepack enable` nele (isso pode causar EACCES). O comando `npm run dev` obtém a versão fixada do pnpm também fora do container.

Idioma muda imediatamente quando o JavaScript está disponível. **Aplicar** não recarrega a página nesse caso, preservando arquivo local e formulários. Sem JavaScript, **Aplicar** usa o formulário nativo e recarrega o idioma no servidor. O login também aceita envio nativo; senhas de contas existentes são validadas pelo provedor ativo, e a exigência de oito caracteres permanece para cadastro e nova senha.

Se aparecer **Autenticação indisponível**, preencha `SUPABASE_URL` e `SUPABASE_ANON_KEY` no `.dev.vars` do seu Codespace e reinicie `pnpm dev`. Não copie `.env.example` por cima de credenciais existentes e não envie chaves pelo chat.

## Variáveis do servidor

| Variável | Finalidade |
| --- | --- |
| `SUPABASE_URL` | URL HTTPS do projeto próprio, sem `/auth/v1` no final. |
| `SUPABASE_ANON_KEY` | Chave pública do projeto, enviada no header `apikey`. O nome da variável é histórico. Não use `service_role` ou chave secreta; homologue o tipo de chave com seu Supabase. |
| `ADMIN_USER_IDS` | Lista opcional de UUIDs Supabase confirmados, separados por vírgulas, para inicializar novos administradores. Nunca e-mails. |

Mesmo a chave pública deve ser configurada no ambiente, não embutida no repositório. Credenciais administrativas Cloudflare/Supabase, tokens de CI e evidências de titularidade não pertencem ao código.

## Supabase: e-mail e senha

1. Crie um projeto próprio e habilite o provedor Email, com **Confirm email** ativado. Configure senha mínima de 8 caracteres; o formulário limita a 200.
2. Configure o Site URL e as URLs permitidas para seus domínios locais e de produção. Configure SMTP e limites de envio adequados. A aplicação não solicita OAuth.
3. Em **Email Templates**, os modelos de **Confirm signup** e **Reset password** devem exibir o código `{{ .Token }}`. O fluxo implementado usa **código de seis dígitos**, digitado na aplicação. Configure o tamanho do OTP em seis dígitos e sua expiração no provedor. Não dependa somente do link padrão `{{ .ConfirmationURL }}`: este projeto não implementa callback por fragmento da URL.
4. Cadastre-se no STRATA; confirme o código enviado. Há opção para reenviar a confirmação, inclusive para um cadastro iniciado anteriormente.
5. A opção “Esqueci minha senha” envia código de recuperação. Após validá-lo, defina a nova senha. As respostas de cadastro/recuperação evitam confirmar publicamente se um endereço já possui conta.
6. O servidor valida o access token em `/auth/v1/user`, incluindo confirmação do e-mail. Tokens são mantidos em cookies `HttpOnly`, `SameSite=Lax` e `Secure` em HTTPS. Não são persistidos em `localStorage`.
7. A API tenta uma renovação quando recebe 401; chamadas simultâneas na mesma página compartilham a tentativa. As páginas protegidas possuem rota de renovação antes de redirecionar ao login. Refresh tokens inválidos limpam os cookies. O parâmetro `next` aceita somente destinos internos seguros.

A duração do access token, a política de rotação e a validade do refresh token são determinadas pelo Supabase. O cookie de refresh tem retenção máxima de 30 dias; ele não estende a validade da sessão no provedor. Uma sessão definitivamente expirada exige novo login. Para preservar um arquivo local aberto nesse caso, faça o login em outra aba do mesmo domínio e retome a operação.

### Permissões

Papéis D1: `user`, `publisher` e `admin`. Usuários visualizam arquivos autorizados e mantêm suas próprias análises. Publicadores enviam arquivos para revisão. Administradores revisam publicações e alteram papéis de outras contas. A API verifica os papéis e a titularidade no servidor; esconder um botão não concede nem revoga acesso.

Para inicializar o primeiro administrador, obtenha seu UUID confirmado em Supabase e configure `ADMIN_USER_IDS` **antes do primeiro login dessa identidade no STRATA**. O bootstrap só se aplica à criação da linha; não promove contas existentes a cada login e não restaura papéis revogados. Se a conta já existe, um operador autorizado pode atualizar explicitamente a linha `users` em D1, identificada por `supabase:<UUID>`. Remova a lista de bootstrap após a inicialização. Nunca promova automaticamente o primeiro visitante.

Identidades antigas não são associadas por e-mail. Veja [docs/MIGRACAO_IDENTIDADES.md](docs/MIGRACAO_IDENTIDADES.md).

## Apagar publicações

Em **Minha conta → Publicações**, o autor pode apagar sua publicação. Administradores também podem apagar pela lista de arquivos da administração. A confirmação informa que a exclusão é permanente: os bytes são removidos do R2 e a publicação do catálogo. Análises, pontos, relatórios e registros de exportação permanecem; links do histórico são desvinculados.

Uma exclusão interrompida fica como **Exclusão pendente**, bloqueada para download e aprovação. Clique novamente em **Apagar publicação** para concluir. A aplicação não pode revogar cópias já baixadas. Não é necessário alterar o esquema do banco.

Validação desta etapa: [docs/CODE_VALIDATION.md](docs/CODE_VALIDATION.md).

## Modelo de dados

A Etapa 2 adiciona poços e vínculos explícitos com arquivos, uma projeção tipada de curvas e relatórios privados com cópia da interpretação de origem. Análises e metadados existentes continuam sendo as fontes oficiais. As novas APIs e a migração `0001_data_model.sql` estão descritas em [docs/DATA_MODEL.md](docs/DATA_MODEL.md). A integração dessas informações às telas será realizada nas etapas seguintes.

## Banco e armazenamento

As migrações em `drizzle/` preservam o esquema existente. `pnpm db:migrate:local` aplica apenas na emulação local. Arquivos são enviados em partes ao R2 e têm seu SHA-256 conferido no servidor; a visibilidade pública depende de revisão e aprovação. Não habilite acesso público direto ao bucket: o download passa pela API autorizada.

Para desenvolvimento, D1/R2 são emulados localmente. Para recuperar dados existentes, faça backup D1 e inventário/cópia R2 antes de qualquer migração de infraestrutura. As chaves `object_key` e os bytes dos arquivos devem ser preservados. Esta entrega não contém registros, arquivos DLIS reais, credenciais ou cópias de banco de produção.

## Implantação em contas próprias

Os comandos abaixo são instruções para o operador. **Nenhum serviço foi provisionado ou publicado nesta entrega.**

1. Autentique o Wrangler na sua conta Cloudflare.
2. Crie D1 e R2 ou selecione recursos existentes autorizados:

```bash
pnpm exec wrangler login
pnpm exec wrangler d1 create strata-dlis-db
pnpm exec wrangler r2 bucket create strata-dlis-files
```

3. Edite `wrangler.json`: nome do Worker, `database_id`, `database_name`, `bucket_name` e, se necessário, `account_id`. Preserve os bindings `DB` e `BUCKET`.
4. Em banco novo, aplique as migrações. Em banco existente, faça backup e confira o histórico antes de aplicar:

```bash
pnpm exec wrangler d1 migrations apply DB --remote
pnpm exec wrangler secret put SUPABASE_URL
pnpm exec wrangler secret put SUPABASE_ANON_KEY
pnpm exec wrangler secret put ADMIN_USER_IDS
pnpm build
pnpm deploy
```

Use os comandos de secrets sem informar valores na linha de comando; o Wrangler solicita os valores. O deploy utiliza a configuração gerada em `dist/server/wrangler.json`. Alterações de bindings exigem novo build. `pnpm start` executa o build localmente; copie as variáveis para o ambiente que o Wrangler indicar se necessário. Para implantação, escolha um domínio HTTPS próprio e atualize Site URL, SMTP e a configuração do provedor.

Um ícone ou selo injetado por um editor ou hospedagem externa fica fora do DOM controlado por este projeto. A implantação no Worker da sua conta serve apenas o conteúdo deste código. Não há CSS para ocultar selos externos. Os ícones azuis do anexo são ícones do React, não uma afiliação comercial.

## Idiomas e integridade

O seletor compartilhado oferece Português (`pt-BR`, padrão), English (`en`), 简体中文 (`zh-CN`) e Español (`es`). A preferência fica em cookie por um ano. O servidor lê esse cookie para gerar `<html lang>` e a primeira renderização; o provedor React inicia com o mesmo valor. Mudanças atualizam o contexto sem navegação, recarregamento ou mudança da chave do visualizador.

`lib/i18n/` contém quatro dicionários separados, chaves tipadas, fallback português e mapeamento de mensagens/diagnósticos. O seletor nativo oferece teclado e foco visível. Títulos, formulários, menus, estados vazios, tabelas, diálogos, ajuda e mensagens são traduzidos. Datas e tamanhos usam o locale na apresentação. Diagnósticos não reconhecidos são preservados para evitar perder informações técnicas.

Nomes de arquivo, empresas, nomes dos canais, unidades, IDs, observações e dados brutos não são traduzidos. Classificações persistidas continuam com seus valores canônicos; somente seus rótulos mudam. CSV/XLSX/JSON mantêm cabeçalhos e esquema `strata-points-v1`, independentemente do idioma. Excel limita números a 15 dígitos significativos; prefira JSON para auditoria de precisão. A aplicação mantém as exportações existentes, sem acrescentar um importador de análises que não existia no original.

## Verificações

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:database
python3 tests/migration.py
pnpm build
pnpm test:integration
node tests/ssr.mjs
```

`tests/integration.mjs` executa o Worker compilado com D1/R2 isolados e um provedor simulado apenas no processo de teste. Não substitui a homologação com Supabase e e-mail reais. O teste de integridade confere as assinaturas revisadas do exportador e dos avisos de terceiros. O parser modificado é verificado por fixtures codificadas e comparação numérica independente.

Testes de navegador (cada comando inicia/encerra seu servidor isolado):

```bash
pnpm exec playwright install chromium
pnpm test:browser
pnpm test:browser:scientific
```

O primeiro usa respostas sintéticas de Worker para testar idiomas/estado. O segundo usa DLIS RP66 sintético codificado com parser/Worker reais, verifica os quatro gráficos, zoom, waveform, PNG/CSV, privacidade e tablet. APIs de autenticação são simuladas apenas nos testes. Integração/SSR exigem build atual.

Pode-se usar Chromium instalado com `PLAYWRIGHT_EXECUTABLE_PATH=/caminho/para/chrome` e runner externo com `PLAYWRIGHT_MODULE=/caminho/para/playwright`. Os testes desta entrega usaram Playwright 1.56.1/Chromium headless 141 devido à indisponibilidade da distribuição fixada no projeto.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r science/requirements.txt
.venv/bin/python -m unittest discover -s science -p test_science.py
.venv/bin/python scripts/verify-reference.py /caminho/autorizado/para/dlis
DLIS_TEST_DIR=/caminho/autorizado/para/dlis pnpm test:browser:real
```

No Windows use `.venv\Scripts\python.exe` e configure a variável no PowerShell. Arquivos de poços não acompanham o projeto. Veja [science/README.md](science/README.md).

## Usar os gráficos

Selecione um DLIS local e confira o resumo/avisos. Escolha LF/frame/canal nos menus ou em **Configurar tracks**. O índice declarado de profundidade tem precedência; canais ambíguos exigem seleção explícita. Ajuste profundidades/zoom, arraste ou use setas/+/- com Canvas focado. **Escala visual** controla CBL/GR/VDL; AGC é relativo, opcional e inicialmente desligado.

Inspecione/fixe pontos; VDL exibe a waveform original. Matrizes usam índice de componente, sem inferir tempo/azimute pela dimensão. Associações explícitas permitem ler coordenadas no painel. Exporte PNG do intervalo ou CSV/XLSX/JSON dos pontos. Os arrays originais não mudam; lacunas não são preenchidas silenciosamente.

Histórico/sincronização de arquivos locais começa desligado. Ativá-lo transmite metadados à API; **Salvar análise** transmite os pontos. **Publicar** é upload separado com autorização/revisão. Abrir localmente não publica os bytes. Cancelar/fechar encerra o Worker; pontos não salvos exigem confirmação de descarte.

Consulte [validação](docs/VALIDACAO.md), [segurança](docs/SEGURANCA.md) e [antes/depois](docs/COMPARACAO_VISUAL.md). A [auditoria mais recente](docs/AUDITORIA_FASE_1.md) registra o lint, as dependências e as regressões desta branch.

## Fontes oficiais consultadas

- [Supabase Auth REST](https://supabase.github.io/auth/): signup, verify, recover, user, logout e token.
- [Sessões Supabase](https://supabase.com/docs/guides/auth/sessions).
- [Verificação de OTP](https://supabase.com/docs/reference/javascript/auth-verifyotp).
- [Exemplo Cloudflare/Vinext](https://github.com/cloudflare/vinext/tree/main/examples/app-router-cloudflare).

A configuração segue as versões fixadas no lockfile. Exemplos upstream mais recentes podem usar outras versões do plugin Cloudflare; não migre automaticamente durante uma correção de autenticação.

## Licenças

Avisos de terceiros foram mantidos em `lib/vendor/dlis-parser/` e `vendor/`. Um aviso do plugin de infraestrutura anteriormente incluído foi preservado como registro legal, embora seu código não seja mais utilizado. Não foram criados créditos de autoria humana.

## Abrir e inspecionar um DLIS local

No Visualizador, use **Abrir DLIS**, **Selecionar arquivo DLIS** ou arraste o arquivo até a zona de seleção. Vários arquivos aparecem na **Galeria da pasta local**. Abra o perfil desejado. O Web Worker lê o conteúdo no navegador. A sincronização da conta precisa ser habilitada para cada arquivo local. Em **Meus rascunhos**, a opção **Novo rascunho** guarda uma revisão privada vinculada ao usuário e ao hash do arquivo. Usuários com permissão de publicação podem abrir **Publicar DLIS**, conferir o formulário preenchido e confirmar o envio para revisão.

O **Resumo do arquivo** apresenta as origens e o intervalo de profundidade medido. O modo inicial combina canais disponíveis e dá preferência ao mnemônico exato e à ordem registrada. Os seletores de arquivo lógico e frame isolam uma aquisição. A tabela de canais permite buscar e ordenar. Em **Amostras originais**, selecione um canal e um componente, clique na linha ou digite uma profundidade. O cursor acompanha a amostra e a tabela acompanha a leitura do gráfico. CSV preserva os indicadores de valor nulo encontrados no arquivo, JSON contém os metadados e o PNG registra o intervalo da faixa. A escala das curvas escalares é configurável. USIT mantém a paleta científica.

### Modelo e limites

`DlisFile → LogicalFile → Frame → Channel`. Cada arquivo físico tem um SUL e um SHA-256. Objetos explícitos e suas referências pertencem a um arquivo lógico. Um frame relaciona canais por origem, cópia e mnemônico. Um canal tem unidade, dimensões e valores na ordem de aquisição. Identificadores repetidos entre frames ou arquivos lógicos são independentes. Mnemônicos repetidos dentro do frame são qualificados na inspeção. As estatísticas contam linhas e componentes separadamente. A porcentagem de nulos usa como denominador o total de componentes. O gráfico mostra lacunas para valores não finitos ou sentinelas reconhecidas. O CSV mantém as sentinelas para auditoria.

- RP66 V1 com SUL e registros visíveis, até 512 MiB por arquivo. O consumo de memória depende das dimensões e dos canais abertos. Contêineres de fita externos, volumes que precisam ser concatenados e FDATA criptografado exigem tratamento prévio.
- A árvore preserva os conjuntos explícitos lidos, inclusive de fabricantes. Extensões proprietárias opacas podem gerar avisos. Canais sem profundidade identificável podem ser consultados na tabela. A geração de curvas exige medidas numéricas e uma unidade de profundidade conhecida.
- Profundidade no gráfico em metros, com unidade original ou metros na tabela. VDL usa tempo quando há um AXIS temporal com coordenadas e unidades declaradas ou quando o usuário associa um canal temporal compatível. Sem coordenadas físicas, o eixo indica os componentes na ordem de gravação. Matrizes com vários eixos são exibidas pela ordem linear dos componentes.
- A ausência de um canal de cimentação fica indicada na própria faixa. Uma referência de calibração precisa ser confirmada antes de interpretar os limiares.

### Verificação reproduzível

Na raiz do repositório, use Node.js 22.18 ou superior, execute `npm run setup` e depois `npm run dev`. Abra `http://localhost:5173/viewer` e entre com sua conta. O arquivo **strata-dlis/tests/fixtures/synthetic-inspector.dlis** é sintético, tem dois arquivos lógicos e pode ser usado sem dados de campo.

```sh
npm run lint
npm run typecheck
npm run i18n:check
npm test
npm run build
cd strata-dlis
./node_modules/.bin/playwright install chromium
npm run test:browser:inspector
npm run test:browser:scientific
npm run test:browser:publications
```

Para comparação opcional com arquivos autorizados, defina `DLIS_TEST_DIR` como o diretório local e `DLIS_REFERENCE_PYTHON` como o caminho do Python com `science/requirements.txt` instalado e execute `npm run test:browser:real`. Esta regressão espera quatro faixas nas amostras de campo. Pode-se indicar um Chromium já instalado com `PLAYWRIGHT_EXECUTABLE_PATH`.
