# STRATA DLIS

Execute na raiz do repositório com Node.js 22.18 ou superior.

| Tarefa | Comando |
| --- | --- |
| Instalar as dependências fixadas | `npm run setup` |
| Iniciar manualmente na porta 5173 | `npm run dev` |
| Lint e tipos | `npm run lint` e `npm run typecheck` |
| Testes unitários | `npm test` |
| Testar controles e banco | `npm --prefix strata-dlis run test:ui-controls` e `npm --prefix strata-dlis run test:database` |
| Validar idiomas | `npm run i18n:check` |
| Build de produção | `npm run build` |

As rotas ficam em `strata-dlis/app`. Use o parser e o Web Worker locais para dados DLIS e Canvas para os perfis. Mantenha a identidade de cada amostra por arquivo lógico, frame, canal e índice de origem. Traduza textos da interface nos quatro dicionários existentes. Respeite as permissões de publicação e o início manual do Codespaces. Use apenas amostras sintéticas em testes versionados. Dados de campo e arquivos de ambiente devem ficar fora do Git.
