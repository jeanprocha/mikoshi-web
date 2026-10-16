
## Plano (03:46)

1. [ ] **vencida() no domínio**
   - instrução: em `src/tarefas.js`, exporte `hojeIso()` (`new Date().toISOString().slice(0, 10)`), `vencida(tarefa, hoje = hojeIso())`: `true` só se `tarefa.estado === 'aberta'`, `typeof tarefa.prazo === 'string'`, `PRAZO_RE.test(tarefa.prazo)` e `tarefa.prazo < hoje`; e `vencidas(tarefas, hoje = hojeIso())`: `tarefas.filter((t) => vencida(t, hoje))`, preservando as referências. Não altere função existente. Em `testar.mjs`, seção de domínio, sete casos com `hoje = '2026-09-15'`: prazo anterior é vencida; prazo igual não é; prazo futuro não é; concluída com prazo anterior não é; sem prazo não é; prazo `01/09/2026` não é e não lança; `vencidas` devolve as mesmas referências das vencidas, na ordem original.
   - **teste:** `node testar.mjs` sai 0 com os sete casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`; `git diff src/tarefas.js` só acrescenta linhas.
   - depende de: _nada, pode rodar em paralelo_
   - atende: nada
2. [ ] **ordenarPorPrazo() no domínio**
   - instrução: em `src/tarefas.js`, exporte `ordenarPorPrazo(tarefas)`: chave de cada tarefa é `tarefa.prazo` quando for string que casa `PRAZO_RE`, senão `null`; devolva `[...tarefas].sort(...)` com as com chave antes das sem chave, chaves em ordem crescente de string, e empate (inclusive entre duas sem chave) mantendo a ordem original — `sort` é estável, então basta o comparador devolver 0 no empate. Nunca clone as tarefas: o array é novo, os objetos são os mesmos. Não altere função existente. Em `testar.mjs`, seção de domínio, cinco casos: ordena três prazos fora de ordem; sem prazo vai para o fim; prazo inválido vai para o fim junto das sem prazo, na ordem original; empate mantém ordem; o array original não muda e os elementos são as mesmas referências.
   - **teste:** `node testar.mjs` sai 0 com os cinco casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: 1
   - atende: nada
3. [ ] **marca "vencida" na linha**
   - instrução: em `src/formatar.js`, importe `vencida` de `./tarefas.js` e, em `linha()`, troque a montagem de `prazo` por: sem `tarefa.prazo`, vazio; com prazo, o texto ` (até <prazo>, vencida)` quando `vencida(tarefa)` e ` (até <prazo>)` quando não. Nada mais muda em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, seção de formatação, quatro casos usando prazos fixos longe do relógio: aberta com prazo `2000-01-01` termina com ` (até 2000-01-01, vencida)`; aberta com prazo `2999-12-31` termina com ` (até 2999-12-31)`; concluída com prazo `2000-01-01` sem `, vencida`; aberta com prazo `01/01/2000` mostra ` (até 01/01/2000)` sem `, vencida` e sem lançar.
   - **teste:** `node testar.mjs` sai 0 com os quatro casos; `git diff --stat` mostra só `src/formatar.js` e `testar.mjs`.
   - depende de: 1
   - atende: C1, C6
4. [ ] **listar --vencidas na porta**
   - instrução: em `bin/tarefa.js`, importe `vencidas` e, no `case 'listar'`, leia `const soVencidas = args.includes('--vencidas')` (flag sem valor, como `--todas`); após as checagens de conflito existentes, se `soVencidas` e (`todas` ou `estado` ou `etiqueta`) lance `--vencidas nao combina com outro filtro`; com `soVencidas`, `const v = vencidas(tarefas)`, imprima `v.length ? lista(v, tarefas) : 'nenhuma tarefa vencida.'` e `return 0`, antes do `console.log` atual, que não muda. Em `testar.mjs`, seção CLI, arquivo temporário com três tarefas (aberta `2000-01-01`, aberta `2999-12-31`, concluída `2000-01-01`): `--vencidas` mostra só ` 1.` sem aviso; arquivo sem vencidas imprime `nenhuma tarefa vencida.` e sai 0; `--vencidas` com `--todas`, `--estado aberta` e `--etiqueta x` sai 1 com a mensagem.
   - **teste:** `node testar.mjs` sai 0 com os casos novos; `git diff --stat` mostra só `bin/tarefa.js` e `testar.mjs`.
   - depende de: 1, 3
   - atende: C2, C3
5. [ ] **listar --ordem prazo na porta**
   - instrução: em `bin/tarefa.js`, importe `ordenarPorPrazo` e, no `case 'listar'`, leia `const ordem = opcao(args, 'ordem')`; depois das checagens de conflito (incluindo a de `--vencidas`), se `ordem !== null && ordem !== 'prazo'` lance `ordem desconhecida: ${ordem}`; guarde as exibidas de cada ramo numa variável e, se `ordem === 'prazo'`, aplique `ordenarPorPrazo` antes de imprimir — no padrão, `listaPadrao(ordenarPorPrazo(semFechadas(tarefas)), tarefas)`. Em `testar.mjs`, seção CLI, cinco casos (prazos `2026-03-01`, nenhum, `2026-01-01`, `01/02/2026`): `--ordem prazo` sai 3, 1, 2, 4 com números reais; com `--todas` inclui uma concluída no lugar certo; com `--vencidas` só as vencidas ordenadas; `--ordem data` sai 1 com `ordem desconhecida: data`; sem `--todas` mantém o aviso.
   - **teste:** `node testar.mjs` sai 0 com os cinco casos; `git diff --stat` mostra só `bin/tarefa.js` e `testar.mjs`.
   - depende de: 2, 4
   - atende: C4, C5, C6
6. [ ] **README documenta vencidas e ordem**
   - instrução: em `README.md`, acrescente à lista de "Rodar", depois de `listar --etiqueta casa`, as linhas `node bin/tarefa.js listar --vencidas` e `node bin/tarefa.js listar --ordem prazo`, e um parágrafo no tom dos existentes: o que é vencida (aberta, prazo `AAAA-MM-DD` anterior a hoje em UTC; hoje não conta; fechada nunca), a marca `, vencida` no sufixo de prazo, que `--vencidas` é filtro explícito sem aviso e não combina com `--todas`, `--estado` nem `--etiqueta`, e que `--ordem prazo` ordena as exibidas por prazo com as sem prazo (ou inválido) por último, combinando com os outros filtros, mantendo os números reais. Nada mais muda no arquivo.
   - **teste:** `grep -c "vencida" README.md` devolve pelo menos 3 e `grep -c "ordem prazo" README.md` pelo menos 2; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 5
   - atende: nada

## Teste final

`node testar.mjs` verde. À mão, num arquivo temporário com "Boleto" (aberta, prazo `2000-01-01`), "Relatório" (aberta, prazo `2999-12-31`), "Bolo" (aberta, sem prazo), "Antiga" (concluída, prazo `2000-01-01`) e "Torta" (aberta, prazo `01/01/2000`): `listar` mostra a 1 com ` (até 2000-01-01, vencida)`, a 2 com ` (até 2999-12-31)`, a 5 com ` (até 01/01/2000)` sem marca, e o aviso de 1 escondida (C1, C6); `listar --vencidas` mostra só ` 1.` sem aviso (C2); `listar --vencidas --todas` sai 1 com `erro: --vencidas nao combina com outro filtro` (C3); `listar --ordem prazo` sai na ordem 1, 2, 3, 5 com esses números e o aviso (C4); `listar --ordem data` sai 1 com `erro: ordem desconhecida: data` (C5); num arquivo sem vencidas, `listar --vencidas` imprime `nenhuma tarefa vencida.` e sai 0 (C2); `listar` sem prazos vencidos é idêntico ao de hoje.

## Critérios de aceite

Vencida é decidida pelo domínio com `hoje` injetável e nunca inclui fechada, hoje ou prazo inválido; a linha marca `, vencida` só dentro do sufixo de prazo; `--vencidas` filtra sem aviso e recusa outros filtros; `--ordem prazo` ordena as exibidas sem clonar e sem mudar os números, com sem-prazo por último; valor de ordem desconhecido é recusado; arquivo antigo continua lendo sem lançar; a numeração, `lista()`, `listaPadrao()` e o aviso de escondidas não mudaram; a suíte está verde; o README documenta; nenhuma dependência nova.

## Plano aprovado pelo Jean (03:46)

### Fase 3 · instrução trocada no disparo (03:50)

O plano aprovado dizia:

em `src/formatar.js`, importe `vencida` de `./tarefas.js` e, em `linha()`, troque a montagem de `prazo` por: sem `tarefa.prazo`, vazio; com prazo, o texto ` (até <prazo>, vencida)` quando `vencida(tarefa)` e ` (até <prazo>)` quando não. Nada mais muda em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, seção de formatação, quatro casos usando prazos fixos longe do relógio: aberta com prazo `2000-01-01` termina com ` (até 2000-01-01, vencida)`; aberta com prazo `2999-12-31` termina com ` (até 2999-12-31)`; concluída com prazo `2000-01-01` sem `, vencida`; aberta com prazo `01/01/2000` mostra ` (até 01/01/2000)` sem `, vencida` e sem lançar.

O que de fato rodou:

em `src/formatar.js`, importe `vencida` de `./tarefas.js` e, em `linha()`, troque a montagem de `prazo` por: sem `tarefa.prazo`, vazio; com prazo, o texto ` (até <prazo>, vencida)` quando `vencida(tarefa)` e ` (até <prazo>)` quando não. Nada mais muda em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, seção de formatação, quatro casos usando prazos fixos longe do relógio: aberta com prazo `2000-01-01` termina com ` (até 2000-01-01, vencida)`; aberta com prazo `2999-12-31` termina com ` (até 2999-12-31)`; concluída com prazo `2000-01-01` sem `, vencida`; aberta com prazo `01/01/2000` mostra ` (até 01/01/2000)` sem `, vencida` e sem lançar. ALÉM DISSO: há um teste pré-existente em testar.mjs (por volta da linha 274-275, "linha de tarefa alta com prazo: prioridade vem antes do prazo, string exata") que usa um prazo fixo `2026-09-10` — como essa data já passou (hoje é 2026-09-15), a nova marca ", vencida" quebra a comparação de string exata desse teste. Troque esse prazo fixo por um prazo futuro bem distante (ex.: `2999-12-31`), ajustando a string esperada de acordo, para que o teste continue validando a mesma coisa (prioridade antes do prazo) sem ficar frágil com o avanço do tempo. Não altere mais nada nesse teste além do prazo e da string esperada.

## Fase acrescentada durante a execução (04:00)

**Por que é o mesmo objetivo desta atividade:** Review final encontrou [bloqueia]: README afirma que --vencidas combina com --todas, contradizendo C3 e o código. Correção simples, mesmo objetivo (documentar corretamente esta atividade).

7. [ ] **corrigir README sobre --vencidas + --todas**
   - instrução: em `README.md`, no parágrafo sobre `--vencidas` (linhas ~33-34), corrija a frase que diz que `--vencidas` combina com `--todas` para listar todas as vencidas — isso está errado: pelo código (`bin/tarefa.js`) e pela SPEC (C3), `--vencidas` junto de `--todas`, `--estado` ou `--etiqueta` é erro `--vencidas nao combina com outro filtro`, saída 1. Reescreva a frase deixando claro que `--vencidas` é filtro exclusivo e não combina com nenhum dos três. Aproveite e, no parágrafo sobre `--ordem prazo` (linhas ~39-40), inclua `--vencidas` na lista de filtros com os quais ele combina (hoje só cita `--todas`, `--estado` e `--etiqueta`, mas o código e o teste cobrem `--ordem prazo --vencidas` também). Nada mais muda no arquivo.
   - **teste:** `grep -A2 "vencidas" README.md` não contém mais afirmação de que --vencidas combina com --todas; `grep -B1 -A3 "ordem prazo" README.md` cita --vencidas entre os filtros compatíveis; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 6

**Checklist completo agora** (na ordem de execução; os números são identidade, não posição):

1. [x] **vencida() no domínio**
   - instrução: em `src/tarefas.js`, exporte `hojeIso()` (`new Date().toISOString().slice(0, 10)`), `vencida(tarefa, hoje = hojeIso())`: `true` só se `tarefa.estado === 'aberta'`, `typeof tarefa.prazo === 'string'`, `PRAZO_RE.test(tarefa.prazo)` e `tarefa.prazo < hoje`; e `vencidas(tarefas, hoje = hojeIso())`: `tarefas.filter((t) => vencida(t, hoje))`, preservando as referências. Não altere função existente. Em `testar.mjs`, seção de domínio, sete casos com `hoje = '2026-09-15'`: prazo anterior é vencida; prazo igual não é; prazo futuro não é; concluída com prazo anterior não é; sem prazo não é; prazo `01/09/2026` não é e não lança; `vencidas` devolve as mesmas referências das vencidas, na ordem original.
   - **teste:** `node testar.mjs` sai 0 com os sete casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`; `git diff src/tarefas.js` só acrescenta linhas.
   - depende de: _nada, pode rodar em paralelo_
   - atende: nada
2. [x] **ordenarPorPrazo() no domínio**
   - instrução: em `src/tarefas.js`, exporte `ordenarPorPrazo(tarefas)`: chave de cada tarefa é `tarefa.prazo` quando for string que casa `PRAZO_RE`, senão `null`; devolva `[...tarefas].sort(...)` com as com chave antes das sem chave, chaves em ordem crescente de string, e empate (inclusive entre duas sem chave) mantendo a ordem original — `sort` é estável, então basta o comparador devolver 0 no empate. Nunca clone as tarefas: o array é novo, os objetos são os mesmos. Não altere função existente. Em `testar.mjs`, seção de domínio, cinco casos: ordena três prazos fora de ordem; sem prazo vai para o fim; prazo inválido vai para o fim junto das sem prazo, na ordem original; empate mantém ordem; o array original não muda e os elementos são as mesmas referências.
   - **teste:** `node testar.mjs` sai 0 com os cinco casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: 1
   - atende: nada
3. [x] **marca "vencida" na linha**
   - instrução: em `src/formatar.js`, importe `vencida` de `./tarefas.js` e, em `linha()`, troque a montagem de `prazo` por: sem `tarefa.prazo`, vazio; com prazo, o texto ` (até <prazo>, vencida)` quando `vencida(tarefa)` e ` (até <prazo>)` quando não. Nada mais muda em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, seção de formatação, quatro casos usando prazos fixos longe do relógio: aberta com prazo `2000-01-01` termina com ` (até 2000-01-01, vencida)`; aberta com prazo `2999-12-31` termina com ` (até 2999-12-31)`; concluída com prazo `2000-01-01` sem `, vencida`; aberta com prazo `01/01/2000` mostra ` (até 01/01/2000)` sem `, vencida` e sem lançar. ALÉM DISSO: há um teste pré-existente em testar.mjs (por volta da linha 274-275, "linha de tarefa alta com prazo: prioridade vem antes do prazo, string exata") que usa um prazo fixo `2026-09-10` — como essa data já passou (hoje é 2026-09-15), a nova marca ", vencida" quebra a comparação de string exata desse teste. Troque esse prazo fixo por um prazo futuro bem distante (ex.: `2999-12-31`), ajustando a string esperada de acordo, para que o teste continue validando a mesma coisa (prioridade antes do prazo) sem ficar frágil com o avanço do tempo. Não altere mais nada nesse teste além do prazo e da string esperada.
   - **teste:** `node testar.mjs` sai 0 com os quatro casos; `git diff --stat` mostra só `src/formatar.js` e `testar.mjs`.
   - depende de: 1
   - atende: C1, C6
4. [x] **listar --vencidas na porta**
   - instrução: em `bin/tarefa.js`, importe `vencidas` e, no `case 'listar'`, leia `const soVencidas = args.includes('--vencidas')` (flag sem valor, como `--todas`); após as checagens de conflito existentes, se `soVencidas` e (`todas` ou `estado` ou `etiqueta`) lance `--vencidas nao combina com outro filtro`; com `soVencidas`, `const v = vencidas(tarefas)`, imprima `v.length ? lista(v, tarefas) : 'nenhuma tarefa vencida.'` e `return 0`, antes do `console.log` atual, que não muda. Em `testar.mjs`, seção CLI, arquivo temporário com três tarefas (aberta `2000-01-01`, aberta `2999-12-31`, concluída `2000-01-01`): `--vencidas` mostra só ` 1.` sem aviso; arquivo sem vencidas imprime `nenhuma tarefa vencida.` e sai 0; `--vencidas` com `--todas`, `--estado aberta` e `--etiqueta x` sai 1 com a mensagem.
   - **teste:** `node testar.mjs` sai 0 com os casos novos; `git diff --stat` mostra só `bin/tarefa.js` e `testar.mjs`.
   - depende de: 1, 3
   - atende: C2, C3
5. [x] **listar --ordem prazo na porta**
   - instrução: em `bin/tarefa.js`, importe `ordenarPorPrazo` e, no `case 'listar'`, leia `const ordem = opcao(args, 'ordem')`; depois das checagens de conflito (incluindo a de `--vencidas`), se `ordem !== null && ordem !== 'prazo'` lance `ordem desconhecida: ${ordem}`; guarde as exibidas de cada ramo numa variável e, se `ordem === 'prazo'`, aplique `ordenarPorPrazo` antes de imprimir — no padrão, `listaPadrao(ordenarPorPrazo(semFechadas(tarefas)), tarefas)`. Em `testar.mjs`, seção CLI, cinco casos (prazos `2026-03-01`, nenhum, `2026-01-01`, `01/02/2026`): `--ordem prazo` sai 3, 1, 2, 4 com números reais; com `--todas` inclui uma concluída no lugar certo; com `--vencidas` só as vencidas ordenadas; `--ordem data` sai 1 com `ordem desconhecida: data`; sem `--todas` mantém o aviso.
   - **teste:** `node testar.mjs` sai 0 com os cinco casos; `git diff --stat` mostra só `bin/tarefa.js` e `testar.mjs`.
   - depende de: 2, 4
   - atende: C4, C5, C6
6. [x] **README documenta vencidas e ordem**
   - instrução: em `README.md`, acrescente à lista de "Rodar", depois de `listar --etiqueta casa`, as linhas `node bin/tarefa.js listar --vencidas` e `node bin/tarefa.js listar --ordem prazo`, e um parágrafo no tom dos existentes: o que é vencida (aberta, prazo `AAAA-MM-DD` anterior a hoje em UTC; hoje não conta; fechada nunca), a marca `, vencida` no sufixo de prazo, que `--vencidas` é filtro explícito sem aviso e não combina com `--todas`, `--estado` nem `--etiqueta`, e que `--ordem prazo` ordena as exibidas por prazo com as sem prazo (ou inválido) por último, combinando com os outros filtros, mantendo os números reais. Nada mais muda no arquivo.
   - **teste:** `grep -c "vencida" README.md` devolve pelo menos 3 e `grep -c "ordem prazo" README.md` pelo menos 2; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 5
   - atende: nada
7. [ ] **corrigir README sobre --vencidas + --todas**
   - instrução: em `README.md`, no parágrafo sobre `--vencidas` (linhas ~33-34), corrija a frase que diz que `--vencidas` combina com `--todas` para listar todas as vencidas — isso está errado: pelo código (`bin/tarefa.js`) e pela SPEC (C3), `--vencidas` junto de `--todas`, `--estado` ou `--etiqueta` é erro `--vencidas nao combina com outro filtro`, saída 1. Reescreva a frase deixando claro que `--vencidas` é filtro exclusivo e não combina com nenhum dos três. Aproveite e, no parágrafo sobre `--ordem prazo` (linhas ~39-40), inclua `--vencidas` na lista de filtros com os quais ele combina (hoje só cita `--todas`, `--estado` e `--etiqueta`, mas o código e o teste cobrem `--ordem prazo --vencidas` também). Nada mais muda no arquivo.
   - **teste:** `grep -A2 "vencidas" README.md` não contém mais afirmação de que --vencidas combina com --todas; `grep -B1 -A3 "ordem prazo" README.md` cita --vencidas entre os filtros compatíveis; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 6
   - atende: nada
