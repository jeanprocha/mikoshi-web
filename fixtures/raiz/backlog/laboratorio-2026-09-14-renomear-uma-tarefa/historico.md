
### Fase 1 · tentativa 1 (16:28)

**Instrução:** em `src/tarefas.js`, exporte `renomear(tarefa, titulo)`: `const t = String(titulo ?? '').trim()`; se vazio, lance `tarefa precisa de título`; devolva `{ ...tarefa, titulo: t }`. Não altere função existente. Em `testar.mjs`, importe `renomear` e acrescente na seção de domínio seis casos com `ok`/`lanca`: renomeia aberta; renomeia concluída mantendo `estado: 'concluida'`; apara espaços das pontas; título só de espaços lança; `undefined` lança; o original não muda e `prazo`/`prioridade`/`depende` ficam iguais na cópia.

**Evidência:**

```
node testar.mjs: todos os casos passaram (0); diff só acrescenta em tarefas.js e testar.mjs
```

**Resultado:** ✅ passou

### Fase 2 · tentativa 1 (16:29)

**Instrução:** em `bin/tarefa.js`, importe `renomear` e acrescente `case 'renomear'` no molde de `cancelar`: `const i = Number(args[0]) - 1`; sem tarefa nessa posição, lance `não existe a tarefa ${args[0]}`; `tarefas[i] = renomear(tarefas[i], args.slice(1).join(' '))`; `gravar(ARQUIVO, tarefas)`; imprima `renomeada: ${tarefas[i].titulo}`; `return 0`. No uso do `default`, inclua `renomear` depois de `reabrir`. Em `testar.mjs`, seção de CLI, quatro casos com arquivo temporário ("Comprar pão" aberta, "Pagar boleto" concluída): (a) `renomear 1 Comprar pão integral` sai 0 e grava o título novo com `estado` igual; (b) `renomear 2 Pagar o boleto` sai 0 e mantém `concluida`; (c) `renomear 1` sem título sai 1 com `tarefa precisa de título`, arquivo intacto; (d) `renomear 9 x` sai 1 com `não existe a tarefa 9`.

#### Fase 1 · tentativa 1 — o que aconteceu (16:29)

<!-- historiador: fase 1 tentativa 1 -->

Adicionada `renomear(tarefa, titulo)` em `src/tarefas.js` logo após `buscar`: apara título com `String(titulo ?? '').trim()`, lança `tarefa precisa de título` se vazio, devolve `{ ...tarefa, titulo: t }` sem mutar original. Nenhuma função existente tocada.

Testes adicionados em `testar.mjs` (seção domínio): 8 casos novos cobrindo renomeia aberta, renomeia concluída mantendo estado, apara espaços, título só de espaços lança, `undefined` lança, original intacto, e `prazo`/`prioridade`/`depende` preservados na cópia.

Evidência: `node testar.mjs` termina com `todos os casos passaram`, saída 0. `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`, ambos só acréscimo (7 linhas em tarefas.js, 25 em testar.mjs).

Nada deu errado.

**Evidência:**

```
node testar.mjs: todos os casos passaram (0); diff bin/tarefa.js confere com o plano (case renomear + uso atualizado)
```

**Resultado:** ✅ passou

### Fase 3 · tentativa 1 (16:30)

**Instrução:** em `README.md`, acrescente `node bin/tarefa.js renomear 1 "comprar pão integral"` à lista de "Rodar", logo depois de `reabrir 1`, e um parágrafo curto no tom dos existentes: `renomear N <novo título>` troca o título mantendo número, estado, prazo, prioridade e dependência; funciona em tarefa fechada também; título vazio é recusado com `erro: tarefa precisa de título` e código 1. Nada mais muda no arquivo.

#### Fase 2 · tentativa 1 — o que aconteceu (16:30)

<!-- historiador: fase 2 tentativa 1 -->

Revisor de fundo identificou que `renomear` existia no domínio (`src/tarefas.js`) e nos testes, mas faltava o comando na CLI (`bin/tarefa.js`). Implementação: (1) import atualizado com `renomear`; (2) `case 'renomear'` adicionado no switch/main, padrão de `cancelar`/`reabrir`, entre `reabrir` e `depender`; (3) mensagem de uso do `default` passou a listar `renomear`. Testes expandiram: quatro casos CLI em `testar.mjs` com arquivo temporário ("Comprar pão" aberta, "Pagar boleto" concluída) — (a) renomear aberta, título novo, estado igual; (b) renomear concluída, mantém estado; (c) renomear sem título, sai 1, arquivo intacto; (d) renomear posição inexistente, sai 1. Execução: `node testar.mjs` → `todos os casos passaram`, exit 0. Diff confirma exatamente: 12 linhas acrescidas/alteradas em `bin/tarefa.js`, 7 em `src/tarefas.js` (era esperado importar, não reescrever), 110 em `testar.mjs` (os

**Evidência:**

```
grep -c renomear README.md = 3; diff só acrescenta 7 linhas no README; node testar.mjs verde
```

**Resultado:** ✅ passou

#### Fase 3 · tentativa 1 — o que aconteceu (16:31)

<!-- historiador: fase 3 tentativa 1 -->

Documentado no README.md o comando `renomear N <novo título>`: adicionada a linha `node bin/tarefa.js renomear 1 "comprar pão integral"` na lista de "Rodar" (logo após `reabrir 1`) e um parágrafo explicativo após a seção `reabrir`, descrevendo que mantém número/estado/prazo/prioridade/dependência, funciona em tarefa fechada, e rejeita título vazio com `erro: tarefa precisa de título` e código 1. Nada mais alterado. README ganhou 7 linhas, contém "renomear" 3 vezes. Testes: exit code 0 (todos os casos passaram).

#### Review final — o que aconteceu (16:33)

<!-- historiador: review-final -->

Review validou os quatro critérios da SPEC — `renomear()` em `tarefas.js`, case na CLI, testes ponta a ponta e README documentado; `node testar.mjs` passou. Escopo correto (apenas 4 arquivos, `formatar.js` e numeração intactos). Três nits encontrados: (1) README.md linhas 60-61 não listam `renomear N` no enum de quem consome número — descartado, é clareza de leitura menor após commit já feito; (2) testar.mjs testa renomear concluída mas não cancelada (C2 cita ambas) — descartado, C2 atendido por inspeção do spread, cobertura assimétrica é nit; (3) backlog.md linha 18 diz "não há comando para editar título" — descartado, atualização de doc fica para quem fecha a atividade. Nenhum achado bloqueia. Código pronto para commit.

## Consolidação (16:33)

Commit 2436bff3a133 na branch mikoshi/laboratorio-2026-09-13-reabrir-tarefa-fechada: "Adiciona comando renomear N <novo título>", 4 arquivos (README.md, bin/tarefa.js, src/tarefas.js, testar.mjs), +133/-3. Suíte (node testar.mjs) rodou verde antes e depois do commit.

## Resultado (16:33)

Comando `renomear N <novo título>` implementado e testado: função de domínio `renomear(tarefa, titulo)` em src/tarefas.js (apara título, recusa vazio, não muta o original) e `case 'renomear'` em bin/tarefa.js no molde de cancelar/reabrir. Funciona em qualquer estado da tarefa, mantendo prazo/prioridade/depende. Título vazio e N inexistente são recusados com as mensagens combinadas e código 1. Os 4 critérios da SPEC (C1-C4) foram confirmados pelo review final com evidência de linha. README documentado. Suíte verde (node testar.mjs). 3 fases, todas ok de primeira.

**Não confirmado:** O revisor final não exercitou o CLI à mão (sessão só-leitura); C1-C4 foram confirmados via leitura de código + suíte automatizada, não invocação manual. Comportamento em tarefa cancelada não tem teste dedicado (só concluída), embora renomear() não olhe estado, por leitura de código.

**Deriva do plano:** nenhuma — as 3 fase(s) aprovadas foram as 3 executadas.

**Custo da atividade:** US$ 2.6110 — fases US$ 2.2291 + condução US$ 0.3819

## História da atividade

<!-- historiador: historia -->

A atividade pediu implementar um comando `renomear N <novo título>` em uma aplicação de lista de tarefas: uma função de domínio que apara o título, recusa vazio, devolve objeto novo sem mutar o original; um case na CLI que resolve o índice, grava e imprime confirmação; e documentação no README. Nenhuma função existente deveria ser alterada.

Três fases executadas, todas na primeira tentativa: (1) Fase de domínio — `renomear(tarefa, titulo)` adicionada em `src/tarefas.js` (linhas 188-193) com seis testes em `testar.mjs` cobrindo renomeação de tarefa aberta, concluída mantendo estado, aparação de espaços, rejeição de título só de espaços e `undefined`, preservação do original e dos campos prazo/prioridade/depende. `node testar.mjs` terminou exit 0. (2) Fase de CLI — `case 'renomear'` adicionado em `bin/tarefa.js` no molde de `cancelar`/`reabrir`, com tratamento de índice inválido e gravação; quatro casos CLI adicionados em `testar.mjs` (renomear aberta, renomear concluída, título vazio, índice inexistente), todos passaram. (3) Fase de documentação — linha `node bin/tarefa.js renomear 1 "comprar pão integral"` acrescida à lista de "Rodar" em README.md logo após `reabrir 1`, seguida de parágrafo explicativo descrevendo mantença de número/estado/prazo/prioridade/dependência, funcionamento em tarefa fechada e rejeição de título vazio.

Review final validou os quatro critérios da SPEC (C1-C4) por leitura de código integral e execução da suíte automatizada, encontrando três achados marcados `[nit]`: (1) README não lista `renomear N` no enum de comandos que consomem número, mas o parágrafo dedicado documenta o comportamento — descartado como cosmético; (2) suíte não testa renomear em tarefa cancelada (apenas concluída), mas renomear() não olha campo `estado` confirmado por leitura, comportamento idêntico por construção — descartado como lacuna de cobertura, não comportamento; (3) backlog.md ficou desatualizado (dizia "não há comando para editar título"), mas atualizar documentação de estado do projeto fica para próxima varredura, fora do escopo desta SPEC. Nenhum achado impediu consolidação. Commit 2436bff3a133 consolidou as mudanças em 4 arquivos (README.md, bin/tarefa.js, src/tarefas.js, testar.mjs) com mensagem "Adiciona comando renomear N <novo título>". Decisão crítica: aceitar cobertura de teste assimétrica (renomear concluída mas não cancelada) porque o comportamento é provado igual por construção (spread operator não filtra por estado). A atividade terminou verde e pronta para merge.
