
## Polimento (nits guardados) (2026-09-15 04:00)

- README.md:39-40 — lista os filtros que `--ordem prazo` combina e omite `--vencidas`, justamente a combinação coberta em testar.mjs:1812.
- bin/tarefa.js:47 — `listar --ordem` sem valor cai em `null` e lista sem ordenar, calado; é o mesmo comportamento de `opcao()` para `--estado`, então é consistência da casa, não defeito.

## O que a Arquiteta decidiu com cada achado (04:00)

[bloqueia] README.md:33-34 (afirma que --vencidas combina com --todas, contradizendo C3 e o código) — correção simples, uma edição localizada num arquivo só, sem decisão de produto: vira fase 7 (acrescentar_fase), mesmo objetivo desta atividade (documentar corretamente o que foi entregue).
[nit] README.md:39-40 (omite --vencidas na lista de combinações de --ordem prazo) — guardado no REVIEW.md, não vira fase nem pergunta.
[nit] bin/tarefa.js:47 (--ordem sem valor cai em null, calado) — comportamento consistente com --estado hoje; guardado no REVIEW.md, não vira fase nem pergunta.

<!-- review-final -->
# Review final — Tarefas vencidas na listagem (2026-09-15 04:01)

**Modelo do revisor:** síntese dos parciais, sem nova leitura (G.25 §9)
**Tipo:** final — a atividade inteira, antes de propor commit (item 5 do contrato)

## O que ela deveria ter feito

Mesma atividade "Tarefas vencidas na listagem" — o review anterior encontrou um [bloqueia] no README (afirmava que --vencidas combina com --todas, contradizendo o código e C3); a fase 7 corrigiu essa frase e ajustou o parágrafo de --ordem prazo para incluir --vencidas entre os filtros compatíveis. Conferir se a correção do README agora está coerente com o código e com os 6 critérios (C1-C6), e se não sobrou mais nenhuma divergência entre documentação e comportamento real.

## Caminhos declarados como tocados

`src/tarefas.js`, `src/formatar.js`, `bin/tarefa.js`, `testar.mjs`, `README.md`

## Veredito — síntese dos parciais

- (fase 7) No dependências novas, escopo dos arquivos bate com a atividade (README, bin/tarefa.js, src/formatar.js, src/tarefas.js, testar.mjs). Já rodei `node testar.mjs` e passou (`todos os casos passaram`). Conferi a numeração por identidade (`lista(ordenadas, tarefas)` sempre recebe o array original como `todas`, nunca o array ordenado) contra o invariante documentado em `.IA/architecture/camadas.md`, e está respeitado — `ordenarPorPrazo` ordena cópia (`[...tarefas].sort`), nunca in-place.

sem achados

**Veredito:** Revisei via `git diff` + leitura completa de `bin/tarefa.js`, `src/tarefas.js`, `src/formatar.js`, README e `.IA/` (architecture/standards/state), e rodei `node testar.mjs` (todos os casos passaram). O código faz o que a `state/session.md` e o README descrevem: `vencida`/`vencidas`/`ordenarPorPrazo` no domínio, sufixo `, vencida` na formatação, `--vencidas` como filtro exclusivo e `--ordem prazo` ortogonal aos filtros. O ponto mais sensível do projeto — numeração por identidade (`todas.indexOf`) não pode receber array ordenado — está respeitado: `ordenarPorPrazo` sempre devolve cópia, e todo `lista(ordenadas, tarefas)`/`listaPadrao(ordenadas, tarefas)` passa `tarefas` original (não ordenado) como base. Nenhum arquivo fora do esperado foi tocado, nenhuma dependência nova. Não consegui verificar nada além disso — não há mais nada pendente de checar nesta fase.

<!-- /review-final -->
