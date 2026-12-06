# QA do redesign STRATA DLIS

Validação em Chromium, com o Worker local, D1 e R2 emulados. O fluxo de cadastro no navegador usou uma conta fictícia com confirmação pela caixa local. A suíte de integração simulou o provedor externo. As capturas mostram o perfil sintético da página inicial.

| Verificação | Resultado local |
| --- | --- |
| Build, TypeScript, ESLint e i18n | Build de produção gerado. 637 chaves nos quatro idiomas. |
| Testes unitários | 61 passaram, zero falhas. |
| Conta e publicação | Cadastro, confirmação, login válido e inválido, renovação, expiração, upload de DLIS, duplicado, revisão e atualização do catálogo passaram no Chromium. |
| Rascunhos | Outra conta recebeu 404 ao ler e 403 ao escrever com o identificador de dono alheio. Histórico com três revisões. Uma revisão privada retornou 404 no link público, a publicada retornou 200 e a revogada voltou a 404. O navegador sincronizou uma nota editada offline. |
| Galeria local | Miniatura de uma curva medida, abertura do DLIS no visualizador e zero escritas à API durante o fluxo. O teste automatizado usa seleção de arquivos. O diálogo nativo de permissão de pasta depende do navegador. |
| Landing | Zoom, arraste, teclado, navegação até o catálogo, três idiomas, temas claro e escuro e largura de 390 px passaram. |
| Perfis | 11 trilhas e três formatos de exportação verificados. Ensaio separado com dois milhões de linhas sintéticas. |
| Banco e SSR | Migrações e isolamento passaram. Idioma e preferências presentes no primeiro HTML. |
| Lighthouse | 100 desempenho, 100 acessibilidade, 100 boas práticas, 100 SEO. Lighthouse 13.6.0, perfil móvel, build de produção em localhost, catálogo vazio. |

## Capturas do build de produção

| Idioma | Claro | Escuro |
| --- | --- | --- |
| Português | [PT claro](strata-dlis/docs/qa/pt-BR-light.jpg) | [PT escuro](strata-dlis/docs/qa/pt-BR-dark.jpg) |
| English | [EN light](strata-dlis/docs/qa/en-light.jpg) | [EN dark](strata-dlis/docs/qa/en-dark.jpg) |
| Español | [ES claro](strata-dlis/docs/qa/es-light.jpg) | [ES oscuro](strata-dlis/docs/qa/es-dark.jpg) |

## Reproduzir

Na raiz, execute `npm run setup`. Em `strata-dlis/`, execute `npm run build`, `npm run test:integration` e `npm run test:phase2`. Para regenerar as capturas, defina `PHASE7_EVIDENCE` como caminho absoluto de saída ao rodar a suíte da fase 2. A suíte usa uma base temporária e mantém as credenciais de teste isoladas. Para temas e gráficos execute também `npm run test:phase3` e `npm run test:phase4`.

## Limites e acompanhamento

O maior DLIS disponibilizado tinha 98.426.012 bytes. O ensaio com arquivo real de 500 MB ou mais depende de uma amostra desse porte. A comparação independente dos cinco arquivos distintos está no [relatório científico](strata-dlis/docs/FASE_4.md). Restam homologação de entrega de e-mail no Supabase institucional, revisão manual com leitor de tela e repetição das medições no domínio de produção.

## Árvore de poços

Em **Biblioteca pública → Árvore de poços**, entre na conta e selecione o poço. A aba **Relações** conecta poço, arquivos, arquivos lógicos, frames e curvas em cinco colunas. O seletor de poço, a tabela de curvas e os painéis de interpretações e relatórios usam os mesmos arquivos. No celular, deslize o diagrama para ver as colunas à direita. **Adicionar DLIS ou modelo JSON** importa metadados no navegador. A mesma conta pode reabri-los nesse navegador. A árvore também lista publicações públicas aprovadas e os arquivos da própria conta.

A suíte `test:phase2` verifica um arquivo publicado, um arquivo local, a unidade da curva, recolhimento e expansão, deduplicação e persistência. Para comparar os arquivos originais com uma leitura independente, execute em `strata-dlis` com Python 3.11+ e `dlisio` instalado:

```bash
python tests/well-tree-reference.py /pasta/dlis /tmp/modelo.json
STRATA_TREE_REFERENCE=/tmp/modelo.json STRATA_TREE_SAMPLES=/pasta/dlis npm run test:phase2
```

No teste com três poços de cimentação, cinco DLIS distintos continham cinco arquivos lógicos, 18 frames e 1.395 ocorrências de canais. O Playwright comparou os nomes e unidades exibidos em cada frame com a referência, tanto ao abrir os DLIS quanto ao importar o JSON em outro contexto de navegador.
