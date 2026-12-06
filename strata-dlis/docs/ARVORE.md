# Árvore de poços

Rota `/tree` (menu "Árvore") e bloco "compacto" na tela de sucesso da publicação.

Hierarquia: Coleção → Campo → Poço → Run → Arquivo → Frame. Valores vazios aparecem como "Não informado".

- **Dados:** `GET /api/tree`, montado no servidor com a mesma visibilidade da biblioteca (visitante: validados e públicos; usuário: também os seus, inclusive rascunhos; administrador: tudo exceto rascunhos alheios). Não expõe `object_key`, `owner_id` nem e-mail. Máximo de 1.000 arquivos.
- **Interação:** expandir/recolher, busca que destaca e abre o caminho, três modos (vertical genealógico, horizontal, lista), zoom, centralizar, teclado (setas, Home/End, Enter) e `role="tree"`.
- **Sem dependências novas:** conectores em CSS puro (`styles/tree.css`). O prompt original sugeria React Flow; não foi adicionado para não alterar o lockfile.
