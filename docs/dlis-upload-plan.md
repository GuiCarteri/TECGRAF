# Plano do visualizador DLIS

Base `feat/redesign-dlis` em `dd4ec30`. A aplicação usa React 19, TypeScript, Vinext/Vite, um parser RP66 V1 no próprio projeto, Canvas 2D e redução LTTB. Os dicionários estão em `strata-dlis/lib/i18n`. O CSS usa tokens semânticos como `--card`, `--foreground` e `--border`.

## Etapas

1. Documentar comandos e estado inicial.
2. Em `lib/vendor/dlis-parser`, `lib/dlis` e `workers/dlis.worker.ts`, preservar SUL, conjuntos de objetos e estatísticas por frame. Distinguir LF, frame, canal e componente.
3. Em `components/strata/viewer.tsx`, integrar leitura, progresso, troca e seleção de LF/frame às entradas existentes. Preservar a galeria e o modo combinado de cimentação.
4. Criar componentes de inspeção em `components/strata` para resumo, objetos, canais e amostras originais com janela virtual e exportações.
5. Compartilhar a profundidade de inspeção com o Canvas e ampliar os controles de escala.
6. Usar o editor de rascunhos autenticado e encaminhar o arquivo escolhido ao formulário de publicação somente por ação explícita.
7. Completar dicionários, tokens, teclado e estilos das tabelas.
8. Adicionar fixture sintética, testes de parser e de navegador, documentar comandos e limitações no README.

## Decisões e riscos

O eixo comum usa metros internamente. Exibir a unidade registrada quando solicitada. Nulos e representações não suportadas devem ser identificados; nunca substituir medições por zeros ou valores simulados. O cursor de profundidade é uma linha horizontal, pois o eixo de profundidade é vertical. Preservar valores multidimensionais e limitar o número de linhas montadas no DOM. Classificação de cimentação depende de calibração e continua opcional. Evitar que os objetos brutos adicionais aumentem os pedidos enviados ao catálogo.

## Estado inicial do ambiente

Os 61 testes unitários passaram. Lint, TypeScript, controles de interface em DOM e testes de banco passaram. A instalação padrão em modo offline retornou `ENOTCACHED` e o pnpm offline informou falta de metadados no espelho. Os testes usaram dependências já instaladas da mesma aplicação. A tentativa inicial da suíte científica com `/usr/bin/chromium` encontrou apenas o lançador, sem o executável em `/usr/lib/chromium/chromium`. A CI da base passou incluindo o navegador.
