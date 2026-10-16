
## Plano (01:00)

1. [ ] **etiquetas no domínio: criar e ler**
   - instrução: em `src/tarefas.js`, exporte `ETIQUETA_RE = /^[a-z0-9-]{1,20}$/` e `normalizarEtiquetas(lista)`: recebe array ou string separada por vírgula, aplica `trim().toLowerCase()` a cada uma, ignora vazias, lança `etiqueta inválida: ${valor}` na primeira que não casar com `ETIQUETA_RE`, e devolve sem repetição e em ordem alfabética. `criar` ganha a opção `etiquetas = []` e grava `etiquetas: normalizarEtiquetas(etiquetas)`. Exporte `etiquetasDe(tarefa)`: devolve `tarefa.etiquetas` se for array, senão `[]`. Não altere outras funções. Em `testar.mjs`, seção de domínio, sete casos: normaliza maiúscula e espaço; ordena e deduplica; string com vírgula; inválida lança; `criar` sem etiquetas grava `[]`; `criar` com etiquetas grava normalizado; `etiquetasDe({})` devolve `[]`.
   - **teste:** `node testar.mjs` sai 0 com os sete casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: _nada, pode rodar em paralelo_
   - atende: nada
2. [ ] **etiquetar() no domínio**
   - instrução: em `src/tarefas.js`, exporte `etiquetar(tarefa, mudancas)`: `mudancas` é uma lista de strings `+a`/`-b`; separe adições e remoções pelo primeiro caractere, lance `uso: tarefa etiquetar <N> [+a] [-b]` se a lista estiver vazia ou algum item não começar com `+` ou `-`; normalize com `normalizarEtiquetas`; parta de `etiquetasDe(tarefa)`, acrescente as adições, tire as remoções (tirar inexistente não é erro), e devolva `{ ...tarefa, etiquetas }` ordenado e sem repetição, em qualquer estado. Em `testar.mjs`, seção de domínio, seis casos: adiciona; remove; remove inexistente sem erro; lista vazia lança; item sem sinal lança; o original não muda.
   - **teste:** `node testar.mjs` sai 0 com os seis casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: 1
   - atende: nada
3. [ ] **filtro comEtiqueta() no domínio**
   - instrução: em `src/tarefas.js`, exporte `comEtiqueta(tarefas, etiqueta)`: normaliza a etiqueta com `normalizarEtiquetas([etiqueta])[0]` (inválida lança como sempre) e devolve `tarefas.filter(...)` das que a contêm em `etiquetasDe`, preservando as referências (nunca clonar, a numeração depende da identidade). Em `testar.mjs`, seção de domínio, quatro casos: filtra; normaliza a etiqueta pedida (`Casa` acha `casa`); devolve as mesmas referências; inválida lança.
   - **teste:** `node testar.mjs` sai 0 com os quatro casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: 2
   - atende: nada
4. [ ] **etiquetas na linha da listagem**
   - instrução: em `src/formatar.js`, importe `etiquetasDe` e, em `linha()`, monte `const etiquetas = etiquetasDe(tarefa).map((e) => ' #' + e).join('')` e insira logo depois de `${tarefa.titulo}` e antes de `${sufixoPrioridade}`. Nada mais muda em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, seção de formatação, três casos: tarefa com `["casa", "urgente"]` mostra ` #casa #urgente` entre o título e `(prioridade`; sem etiquetas a linha é idêntica à de antes; tarefa antiga sem o campo também.
   - **teste:** `node testar.mjs` sai 0 com os três casos; `git diff --stat` mostra só `src/formatar.js` e `testar.mjs`.
   - depende de: 1
   - atende: C7
5. [ ] **porta: nova --etiqueta, etiquetar e listar --etiqueta**
   - instrução: em `bin/tarefa.js`: `nova` passa `etiquetas: opcao(args, 'etiqueta') ?? []` a `criar`; novo `case 'etiquetar'`: `[n, ...mudancas] = args`, resolve o índice (`não existe a tarefa ${n}`), `tarefas[i] = etiquetar(tarefas[i], mudancas)`, `gravar`, imprime `etiquetas de ${titulo}: ` + as etiquetas como ` #a #b` (ou `nenhuma`), `return 0`; em `listar`, leia `--etiqueta`; com `--estado` junto lance `use --estado ou --etiqueta, nao os dois`; com etiqueta, a base é `todas ? tarefas : semFechadas(tarefas)` filtrada por `comEtiqueta`, impressa com `lista(filtradas, tarefas)` sem aviso. Uso do `default` ganha `etiquetar`. Em `testar.mjs`, seção CLI, seis casos cobrindo C1 a C6 com arquivo temporário.
   - **teste:** `node testar.mjs` sai 0 com os seis casos; à mão, `nova "Lavar" --etiqueta casa`, `etiquetar 1 +urgente`, `listar --etiqueta casa` mostra ` 1. [ ] Lavar #casa #urgente (prioridade media)`.
   - depende de: 2, 3, 4
   - atende: C1, C2, C3, C4, C5, C6
6. [ ] **README documenta etiquetas**
   - instrução: em `README.md`, acrescente à lista de "Rodar" as linhas `node bin/tarefa.js nova "lavar roupa" --etiqueta casa,urgente`, `node bin/tarefa.js etiquetar 1 +lazer -urgente` e `node bin/tarefa.js listar --etiqueta casa`, e um parágrafo no tom dos existentes: o que é etiqueta válida, que a lista fica ordenada e sem repetição, que `listar --etiqueta` é filtro explícito sem aviso, combina com `--todas` e não com `--estado`, e como aparece na linha. Nada mais muda no arquivo.
   - **teste:** `grep -c "etiqueta" README.md` devolve pelo menos 5; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 5
   - atende: nada

## Teste final

`node testar.mjs` verde. À mão, num arquivo temporário: `nova "Lavar roupa" --etiqueta Casa,urgente` grava `["casa","urgente"]` (C1); `nova "x" --etiqueta "a b"` sai 1 com `etiqueta inválida` (C2); `etiquetar 1 +lazer -casa` imprime `etiquetas de Lavar roupa: #lazer #urgente` (C3); `etiquetar 1` sai 1 com o uso (C4); `nova "Relatório" --etiqueta trabalho`, `concluir 2`, `listar --etiqueta trabalho` não mostra nada e `listar --etiqueta trabalho --todas` mostra a 2 com `[x]`, sem aviso (C5); `listar --etiqueta casa --estado aberta` sai 1 (C6); `listar` mostra ` 1. [ ] Lavar roupa #lazer #urgente (prioridade media)` (C7); `listar` sem etiquetas em nenhuma tarefa é idêntico ao de hoje.

## Critérios de aceite

Etiquetas nascem normalizadas, ordenadas e sem repetição; `etiquetar` acrescenta e tira em qualquer estado; `listar --etiqueta` filtra sem aviso, combina com `--todas` e recusa `--estado`; a linha mostra ` #a #b` no lugar combinado e fica idêntica sem etiquetas; arquivo antigo continua lendo; a numeração, `listaPadrao()` e o aviso de escondidas não mudaram; a suíte está verde; o README documenta; nenhuma dependência nova.

## Plano aprovado pelo Jean (01:00)

## Fase acrescentada durante a execução (01:09)

**Por que é o mesmo objetivo desta atividade:** Review final apontou [corrige] simples: README nao documenta formato/erro de etiqueta invalida. Aproveitei a mesma fase para reforcar C5 (PARCIAL no review) com asserção explícita do número real na saída filtrada, mesmo objetivo desta atividade.

7. [ ] **README: formato válido e erro de etiqueta invalida; teste: numero real em listar --etiqueta**
   - instrução: em `README.md`, no parágrafo de etiquetas (linhas ~33-40), acrescente a frase informando o formato válido (`/^[a-z0-9-]{1,20}$/`: letras minúsculas sem acento, dígitos e hífen, 1 a 20 caracteres) e que uma etiqueta fora disso falha com `erro: etiqueta inválida: <valor>` e código 1 — no mesmo tom do parágrafo de prioridade que já documenta isso. Nada mais muda no README. Em `testar.mjs`, no caso de `listar --etiqueta casa` (C5), acrescente uma asserção explícita de que o número exibido na linha é o índice REAL da tarefa no arquivo (não um índice recalculado da lista filtrada) — crie duas tarefas, filtre por etiqueta de forma que a segunda apareça sozinha, e confira que a linha mostra o número 2, não 1.
   - **teste:** `grep -c "etiqueta inválida" README.md` devolve pelo menos 1; `node testar.mjs` sai 0 com o novo caso; `git diff --stat` mostra só `README.md` e `testar.mjs`.
   - depende de: 6

**Checklist completo agora** (na ordem de execução; os números são identidade, não posição):

1. [x] **etiquetas no domínio: criar e ler**
   - instrução: em `src/tarefas.js`, exporte `ETIQUETA_RE = /^[a-z0-9-]{1,20}$/` e `normalizarEtiquetas(lista)`: recebe array ou string separada por vírgula, aplica `trim().toLowerCase()` a cada uma, ignora vazias, lança `etiqueta inválida: ${valor}` na primeira que não casar com `ETIQUETA_RE`, e devolve sem repetição e em ordem alfabética. `criar` ganha a opção `etiquetas = []` e grava `etiquetas: normalizarEtiquetas(etiquetas)`. Exporte `etiquetasDe(tarefa)`: devolve `tarefa.etiquetas` se for array, senão `[]`. Não altere outras funções. Em `testar.mjs`, seção de domínio, sete casos: normaliza maiúscula e espaço; ordena e deduplica; string com vírgula; inválida lança; `criar` sem etiquetas grava `[]`; `criar` com etiquetas grava normalizado; `etiquetasDe({})` devolve `[]`.
   - **teste:** `node testar.mjs` sai 0 com os sete casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: _nada, pode rodar em paralelo_
   - atende: nada
2. [x] **etiquetar() no domínio**
   - instrução: em `src/tarefas.js`, exporte `etiquetar(tarefa, mudancas)`: `mudancas` é uma lista de strings `+a`/`-b`; separe adições e remoções pelo primeiro caractere, lance `uso: tarefa etiquetar <N> [+a] [-b]` se a lista estiver vazia ou algum item não começar com `+` ou `-`; normalize com `normalizarEtiquetas`; parta de `etiquetasDe(tarefa)`, acrescente as adições, tire as remoções (tirar inexistente não é erro), e devolva `{ ...tarefa, etiquetas }` ordenado e sem repetição, em qualquer estado. Em `testar.mjs`, seção de domínio, seis casos: adiciona; remove; remove inexistente sem erro; lista vazia lança; item sem sinal lança; o original não muda.
   - **teste:** `node testar.mjs` sai 0 com os seis casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: 1
   - atende: nada
3. [x] **filtro comEtiqueta() no domínio**
   - instrução: em `src/tarefas.js`, exporte `comEtiqueta(tarefas, etiqueta)`: normaliza a etiqueta com `normalizarEtiquetas([etiqueta])[0]` (inválida lança como sempre) e devolve `tarefas.filter(...)` das que a contêm em `etiquetasDe`, preservando as referências (nunca clonar, a numeração depende da identidade). Em `testar.mjs`, seção de domínio, quatro casos: filtra; normaliza a etiqueta pedida (`Casa` acha `casa`); devolve as mesmas referências; inválida lança.
   - **teste:** `node testar.mjs` sai 0 com os quatro casos; `git diff --stat` mostra só `src/tarefas.js` e `testar.mjs`.
   - depende de: 2
   - atende: nada
4. [x] **etiquetas na linha da listagem**
   - instrução: em `src/formatar.js`, importe `etiquetasDe` e, em `linha()`, monte `const etiquetas = etiquetasDe(tarefa).map((e) => ' #' + e).join('')` e insira logo depois de `${tarefa.titulo}` e antes de `${sufixoPrioridade}`. Nada mais muda em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, seção de formatação, três casos: tarefa com `["casa", "urgente"]` mostra ` #casa #urgente` entre o título e `(prioridade`; sem etiquetas a linha é idêntica à de antes; tarefa antiga sem o campo também.
   - **teste:** `node testar.mjs` sai 0 com os três casos; `git diff --stat` mostra só `src/formatar.js` e `testar.mjs`.
   - depende de: 1
   - atende: C7
5. [x] **porta: nova --etiqueta, etiquetar e listar --etiqueta**
   - instrução: em `bin/tarefa.js`: `nova` passa `etiquetas: opcao(args, 'etiqueta') ?? []` a `criar`; novo `case 'etiquetar'`: `[n, ...mudancas] = args`, resolve o índice (`não existe a tarefa ${n}`), `tarefas[i] = etiquetar(tarefas[i], mudancas)`, `gravar`, imprime `etiquetas de ${titulo}: ` + as etiquetas como ` #a #b` (ou `nenhuma`), `return 0`; em `listar`, leia `--etiqueta`; com `--estado` junto lance `use --estado ou --etiqueta, nao os dois`; com etiqueta, a base é `todas ? tarefas : semFechadas(tarefas)` filtrada por `comEtiqueta`, impressa com `lista(filtradas, tarefas)` sem aviso. Uso do `default` ganha `etiquetar`. Em `testar.mjs`, seção CLI, seis casos cobrindo C1 a C6 com arquivo temporário.
   - **teste:** `node testar.mjs` sai 0 com os seis casos; à mão, `nova "Lavar" --etiqueta casa`, `etiquetar 1 +urgente`, `listar --etiqueta casa` mostra ` 1. [ ] Lavar #casa #urgente (prioridade media)`.
   - depende de: 2, 3, 4
   - atende: C1, C2, C3, C4, C5, C6
6. [x] **README documenta etiquetas**
   - instrução: em `README.md`, acrescente à lista de "Rodar" as linhas `node bin/tarefa.js nova "lavar roupa" --etiqueta casa,urgente`, `node bin/tarefa.js etiquetar 1 +lazer -urgente` e `node bin/tarefa.js listar --etiqueta casa`, e um parágrafo no tom dos existentes: o que é etiqueta válida, que a lista fica ordenada e sem repetição, que `listar --etiqueta` é filtro explícito sem aviso, combina com `--todas` e não com `--estado`, e como aparece na linha. Nada mais muda no arquivo.
   - **teste:** `grep -c "etiqueta" README.md` devolve pelo menos 5; `git diff --stat` mostra só `README.md`; `node testar.mjs` continua verde.
   - depende de: 5
   - atende: nada
7. [ ] **README: formato válido e erro de etiqueta invalida; teste: numero real em listar --etiqueta**
   - instrução: em `README.md`, no parágrafo de etiquetas (linhas ~33-40), acrescente a frase informando o formato válido (`/^[a-z0-9-]{1,20}$/`: letras minúsculas sem acento, dígitos e hífen, 1 a 20 caracteres) e que uma etiqueta fora disso falha com `erro: etiqueta inválida: <valor>` e código 1 — no mesmo tom do parágrafo de prioridade que já documenta isso. Nada mais muda no README. Em `testar.mjs`, no caso de `listar --etiqueta casa` (C5), acrescente uma asserção explícita de que o número exibido na linha é o índice REAL da tarefa no arquivo (não um índice recalculado da lista filtrada) — crie duas tarefas, filtre por etiqueta de forma que a segunda apareça sozinha, e confira que a linha mostra o número 2, não 1.
   - **teste:** `grep -c "etiqueta inválida" README.md` devolve pelo menos 1; `node testar.mjs` sai 0 com o novo caso; `git diff --stat` mostra só `README.md` e `testar.mjs`.
   - depende de: 6
   - atende: C5
