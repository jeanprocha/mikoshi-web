

<!-- review-final -->
# Review final — Renomear uma tarefa (2026-09-14 16:33)

**Modelo do revisor:** claude-opus-5
**Tipo:** final — a atividade inteira, antes de propor commit (item 5 do contrato)

## O que ela deveria ter feito

Comando `renomear N <novo título>`: função de domínio renomear(tarefa, titulo) que apara e valida título vazio, devolve objeto novo sem mutar; case 'renomear' no CLI no molde de cancelar/reabrir, resolvendo índice e deixando erro subir; deve manter estado/prazo/prioridade/depende intactos, funcionar em tarefa concluída/cancelada, recusar título vazio e N inexistente. Conferir os 4 critérios da SPEC (C1-C4) e que nada em criar/linha()/lista()/listaPadrao()/numeração foi tocado.

## Caminhos declarados como tocados

`src/tarefas.js`, `bin/tarefa.js`, `testar.mjs`, `README.md`

## Cobertura medida pelo git

O git enxerga todos os caminhos declarados — o revisor partiu do diff de verdade.

## Veredito do revisor

Rodei a suíte e li os quatro arquivos por inteiro. Veredito:

---

**Escopo:** só os 4 arquivos declarados (`git status --short`). `src/formatar.js` intocado; o diff de `src/tarefas.js` é puramente aditivo (linhas 188-193) e o de `testar.mjs` só acrescenta — `criar`/`linha()`/`lista()`/`listaPadrao()`/numeração não foram tocados.

**Critérios:**
- **C1 ATENDIDO** — `bin/tarefa.js:86-92` imprime `renomeada: <título>` e retorna 0; string exata em `testar.mjs:768`; estado preservado em `:771`; prazo/prioridade/depende em `:882-885`.
- **C2 ATENDIDO** — `src/tarefas.js:189-193` não olha `estado`; concluída coberta em `testar.mjs:783-786` e `:872-873`. Cancelada não é testada (ver achado).
- **C3 ATENDIDO** — `src/tarefas.js:190-191`; `testar.mjs:808-810` cobre código 1, mensagem e arquivo intacto.
- **C4 ATENDIDO** — `bin/tarefa.js:88`; `testar.mjs:825-826`.

`node testar.mjs` → **"todos os casos passaram"**. O achado da fase 1 (falta de `case` na CLI) está **resolvido**: `bin/tarefa.js:86-92`, no molde de `cancelar`/`reabrir`, com o erro subindo ao `try/catch` de `:130-135`.

**Achados** (nenhum bloqueia):
- `[nit] README.md:60-61` — a frase que enumera quem consome o número (`concluir N`, `cancelar N`, `reabrir N`, `depender N M`, `prioridade N`) não ganhou `renomear N` — é a lista onde o leitor confere o contrato da numeração.
- `[nit] testar.mjs:865-885` — C2 cita cancelada, e nenhum teste renomeia uma; `motivo`/`fechadaEm` sobrevivem ao spread por inspeção, não por medição. Confirma o parcial da fase 1.
- `[nit] .IA/state/backlog.md:18` — "Não há comando para editar o título de uma tarefa já criada" ficou falso. As features anteriores (`reabrir`, `buscar`, `--todas`) também não tocaram `.IA/`, então parece passo de quem fecha a atividade, não desta fase.

**Como olhei:** `git status --short` + `git diff`, leitura integral de `bin/tarefa.js`, `src/tarefas.js` e `README.md`, `.IA/standards/estilo.md` e `architecture/camadas.md`, `git show --numstat` das 4 features anteriores para inferir o padrão de arquivos por commit, e `node testar.mjs`.

**Não consegui verificar:** a SPEC/PLAN em si não está no repo — trabalhei com os 4 critérios do enunciado; e, sendo sessão só-leitura, não exercitei o CLI à mão, então C1-C4 vêm dos testes ponta a ponta, não de invocação minha.

<!-- /review-final -->

## O que a Arquiteta decidiu com cada achado (16:33)

Os 3 achados do review final vieram todos [nit] — nenhum [bloqueia] ou [corrige]. Não geram fase nem pergunta ao Jean, por definição do método (nit fica guardado). Registro a leitura de cada um:

1. README.md:60-61 não lista `renomear N` junto de concluir/cancelar/reabrir/depender/prioridade na frase sobre quem consome o número — cosmético, o parágrafo dedicado a renomear já existe e documenta o comportamento. Fica como está.
2. testar.mjs não tem caso de renomear em tarefa cancelada (só concluída) — C2 da SPEC fala "concluída ou cancelada", e o código de renomear() não olha `estado` (confirmado por leitura), então o comportamento é idêntico por construção; a lacuna é de cobertura de teste, não de comportamento. Aceitável, não bloqueia.
3. .IA/state/backlog.md:18 ficou desatualizado ("não há comando para editar título") — é acerto de documentação de estado do projeto, fora do escopo desta SPEC (que não incluía tocar .IA/), e o padrão observado é outras features também não tocarem .IA/. Fica para quem fizer a próxima varredura de estado, não vira sub-atividade por ser trivial e não ter dono natural agora.

Todos os C1-C4 confirmados ATENDIDOS pelo revisor com evidência de linha. Nenhum achado impede consolidação.
