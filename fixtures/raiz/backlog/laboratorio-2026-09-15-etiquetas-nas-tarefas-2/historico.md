
### Fase 1 · tentativa 1 (01:00)

**Instrução:** em `src/tarefas.js`, exporte `ETIQUETA_RE = /^[a-z0-9-]{1,20}$/` e `normalizarEtiquetas(lista)`: recebe array ou string separada por vírgula, aplica `trim().toLowerCase()` a cada uma, ignora vazias, lança `etiqueta inválida: ${valor}` na primeira que não casar com `ETIQUETA_RE`, e devolve sem repetição e em ordem alfabética. `criar` ganha a opção `etiquetas = []` e grava `etiquetas: normalizarEtiquetas(etiquetas)`. Exporte `etiquetasDe(tarefa)`: devolve `tarefa.etiquetas` se for array, senão `[]`. Não altere outras funções. Em `testar.mjs`, seção de domínio, sete casos: normaliza maiúscula e espaço; ordena e deduplica; string com vírgula; inválida lança; `criar` sem etiquetas grava `[]`; `criar` com etiquetas grava normalizado; `etiquetasDe({})` devolve `[]`.

**Evidência:**

```
git diff --stat: só tarefas.js e testar.mjs (+110/-2); node testar.mjs saiu 0 "todos os casos passaram"
```

**Resultado:** ✅ passou

**Revelou além do veredito:** working tree já continha etiquetar() e comEtiqueta() com testes (conteúdo das fases 2/3), de execução anterior não concluída — mesmo objetivo desta atividade, não descartar

### Fase 2 · tentativa 1 (01:01)

**Instrução:** em `src/tarefas.js`, exporte `etiquetar(tarefa, mudancas)`: `mudancas` é uma lista de strings `+a`/`-b`; separe adições e remoções pelo primeiro caractere, lance `uso: tarefa etiquetar <N> [+a] [-b]` se a lista estiver vazia ou algum item não começar com `+` ou `-`; normalize com `normalizarEtiquetas`; parta de `etiquetasDe(tarefa)`, acrescente as adições, tire as remoções (tirar inexistente não é erro), e devolva `{ ...tarefa, etiquetas }` ordenado e sem repetição, em qualquer estado. Em `testar.mjs`, seção de domínio, seis casos: adiciona; remove; remove inexistente sem erro; lista vazia lança; item sem sinal lança; o original não muda.

#### Fase 1 · tentativa 1 — o que aconteceu (01:01)

<!-- historiador: fase 1 tentativa 1 -->

Implementação completa das funções de domínio da fase 1 (`ETIQUETA_RE`, `normalizarEtiquetas`, `criar` com etiquetas, `etiquetasDe`) já estava presente no working tree junto aos sete casos de teste especificados. Suite passou: `node testar.mjs` saiu 0 com "todos os casos passaram". `git diff --stat` mostra apenas `src/tarefas.js` e `testar.mjs` alterados (110 insertions/2 deletions). Achado: o working tree continha também as funções `etiquetar()` e `comEtiqueta()` com seus testes (conteúdo das fases 2 e 3), indicando execução anterior que avançou além desta fase — não descartar, é trabalho dentro do objetivo da atividade.

**Evidência:**

```
git diff --stat inalterado (mesmo diff da fase 1); node testar.mjs saiu 0 "todos os casos passaram", inclui os 6 casos de etiquetar()
```

**Resultado:** ✅ passou

**Revelou além do veredito:** nada além do já registrado na fase 1 (trabalho desta fase já estava no diff adiantado)

### Fase 3 · tentativa 1 (01:01)

**Instrução:** em `src/tarefas.js`, exporte `comEtiqueta(tarefas, etiqueta)`: normaliza a etiqueta com `normalizarEtiquetas([etiqueta])[0]` (inválida lança como sempre) e devolve `tarefas.filter(...)` das que a contêm em `etiquetasDe`, preservando as referências (nunca clonar, a numeração depende da identidade). Em `testar.mjs`, seção de domínio, quatro casos: filtra; normaliza a etiqueta pedida (`Casa` acha `casa`); devolve as mesmas referências; inválida lança.

#### Fase 2 · tentativa 1 — o que aconteceu (01:02)

<!-- historiador: fase 2 tentativa 1 -->

O código pedido nesta fase — `etiquetar(tarefa, mudancas)` em `src/tarefas.js` e os seis casos em `testar.mjs` — já estava implementado no working tree adiantado da fase anterior. Nenhuma alteração foi feita. `git diff --stat` continua com o mesmo diff de antes: 65 linhas em `src/tarefas.js`, 47 em `testar.mjs`. `node testar.mjs` rodou e saiu 0 com "todos os casos passaram", cobrindo adição, remoção, remoção de inexistente, lista vazia, item sem sinal, e imutabilidade do original. Confirmado que a função separa `+`/`-` pelo primeiro caractere, normaliza, lança no formato errado, e devolve a tarefa com etiquetas ordenadas e sem repetição. Instruções da fase cumpridas pelo código já presente.

**Evidência:**

```
git diff --stat inalterado; node testar.mjs saiu 0, inclui os 4 casos de comEtiqueta()
```

**Resultado:** ✅ passou

**Revelou além do veredito:** nada além do já registrado; fases 1-3 vieram do mesmo diff adiantado de sessão anterior

### Fase 4 · tentativa 1 (01:02)

**Instrução:** em `src/formatar.js`, importe `etiquetasDe` e, em `linha()`, monte `const etiquetas = etiquetasDe(tarefa).map((e) => ' #' + e).join('')` e insira logo depois de `${tarefa.titulo}` e antes de `${sufixoPrioridade}`. Nada mais muda em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, seção de formatação, três casos: tarefa com `["casa", "urgente"]` mostra ` #casa #urgente` entre o título e `(prioridade`; sem etiquetas a linha é idêntica à de antes; tarefa antiga sem o campo também.

#### Fase 3 · tentativa 1 — o que aconteceu (01:02)

<!-- historiador: fase 3 tentativa 1 -->

`comEtiqueta(tarefas, etiqueta)` já estava exportada em `src/tarefas.js` normaliza a etiqueta com `normalizarEtiquetas([etiqueta])[0]` e filtra via `tarefas.filter((tarefa) => etiquetasDe(tarefa).includes(alvo))`, preservando referências sem clone. `testar.mjs` continha os quatro casos pedidos: filtra; normaliza (`Casa` acha `casa`); devolve mesmas referências; inválida lança. Nenhuma edição foi feita — conteúdo já presente do diff adiantado de tentativa anterior. `git diff --stat` continuou idêntico (src/tarefas.js e testar.mjs com 110 inserções/2 remoções). `node testar.mjs` saiu 0: "todos os casos passaram". Técnicamente sem falhas; observação: domínio completo (fases 1–3) chegou ao working tree fora da sequência de instruções — cabe confirmação antes de prosseguir.

**Evidência:**

```
git diff --stat: formatar.js +3/-2, testar.mjs cresceu; node testar.mjs saiu 0 "todos os casos passaram"
```

**Resultado:** ✅ passou

### Fase 5 · tentativa 1 (01:03)

**Instrução:** em `bin/tarefa.js`: `nova` passa `etiquetas: opcao(args, 'etiqueta') ?? []` a `criar`; novo `case 'etiquetar'`: `[n, ...mudancas] = args`, resolve o índice (`não existe a tarefa ${n}`), `tarefas[i] = etiquetar(tarefas[i], mudancas)`, `gravar`, imprime `etiquetas de ${titulo}: ` + as etiquetas como ` #a #b` (ou `nenhuma`), `return 0`; em `listar`, leia `--etiqueta`; com `--estado` junto lance `use --estado ou --etiqueta, nao os dois`; com etiqueta, a base é `todas ? tarefas : semFechadas(tarefas)` filtrada por `comEtiqueta`, impressa com `lista(filtradas, tarefas)` sem aviso. Uso do `default` ganha `etiquetar`. Em `testar.mjs`, seção CLI, seis casos cobrindo C1 a C6 com arquivo temporário.

#### Fase 4 · tentativa 1 — o que aconteceu (01:03)

<!-- historiador: fase 4 tentativa 1 -->

Importou `etiquetasDe` em `src/formatar.js` e, em `linha()`, adicionou `const etiquetas = etiquetasDe(tarefa).map((e) => ' #' + e).join('')` logo após `${tarefa.titulo}` e antes de `${sufixoPrioridade}`. Nada mais alterado em `linha()`, `lista()` ou `listaPadrao()`. Em `testar.mjs`, adicionou três casos na seção de formatação: tarefa com `["casa", "urgente"]` produzindo string exata ` 1. [ ] lavar roupa #casa #urgente (prioridade media)`; tarefa sem etiquetas idêntica à de antes; tarefa antiga sem o campo `etiquetas` também idêntica.

**Evidência:**

```
git diff --stat: formatar.js +3/-2, testar.mjs +64/-1; node testar.mjs saiu 0 "todos os casos passaram"
```

**Resultado:** ✅ passou

**Revelou além do veredito:** nada

**Evidência:**

```
git diff --stat: bin/tarefa.js +30/-8; node testar.mjs saiu 0 "todos os casos passaram", cobre C1-C6
```

**Resultado:** ✅ passou

### Fase 6 · tentativa 1 (01:05)

**Instrução:** em `README.md`, acrescente à lista de "Rodar" as linhas `node bin/tarefa.js nova "lavar roupa" --etiqueta casa,urgente`, `node bin/tarefa.js etiquetar 1 +lazer -urgente` e `node bin/tarefa.js listar --etiqueta casa`, e um parágrafo no tom dos existentes: o que é etiqueta válida, que a lista fica ordenada e sem repetição, que `listar --etiqueta` é filtro explícito sem aviso, combina com `--todas` e não com `--estado`, e como aparece na linha. Nada mais muda no arquivo.

#### Fase 5 · tentativa 1 — o que aconteceu (01:05)

<!-- historiador: fase 5 tentativa 1 -->

Editou `bin/tarefa.js`: importou `etiquetar` e `comEtiqueta`; em `nova`, passou `etiquetas: opcao(args, 'etiqueta') ?? []` a `criar`; adicionou `case 'etiquetar'` (resolve índice, lança `não existe a tarefa ${n}`, chama `etiquetar`, grava, imprime etiquetas como ` #a #b` ou ` nenhuma`); em `listar`, leu `--etiqueta`, lançou `use --estado ou --etiqueta, nao os dois` quando ambos aparecem, filtrou com `comEtiqueta(todas ? tarefas : semFechadas(tarefas), etiqueta)`, imprimiu sem aviso. Adicionou seis testes CLI em `testar.mjs` cobrindo C1–C6 (nova --etiqueta normaliza e grava; inválida sai 1; etiquetar modifica e imprime; sem mudanças sai 1; listar --etiqueta esconde fechadas por padrão; conflito com --estado lança). **Evidência:** `node testar.mjs` sai 0 com "todos os casos passaram"; teste manual `nova "Lavar" --etiqueta casa` + `etiquetar 1 +urgente` + `listar --etiqueta casa` produziu `

**Evidência:**

```
git diff --stat: README.md +12; grep -c etiqueta README.md = 8; node testar.mjs verde
```

**Resultado:** ✅ passou

#### Fase 6 · tentativa 1 — o que aconteceu (01:06)

<!-- historiador: fase 6 tentativa 1 -->

Adicionado ao README.md três linhas exemplares na seção "Rodar" (`nova --etiqueta casa,urgente`, `etiquetar N +lazer -urgente`, `listar --etiqueta casa`) e um parágrafo explicativo (entre prioridade e reabrir) descrevendo etiquetas como organizador por tópicos/contextos, sua criação na nova e modificação com `etiquetar`, ordem alfabética e sem repetição, que `listar --etiqueta` é filtro explícito sem aviso e combina com `--todas` mas não com `--estado`. Nenhuma outra alteração no arquivo.

**Evidência:** git diff mostra +12 linhas no README; grep encontra 8 ocorrências de "etiqueta"; teste `node testar.mjs` passou com código 0.

Sem problemas.

#### Review final — o que aconteceu (01:08)

<!-- historiador: review-final -->

Revise completou com seis achados, sendo um de documentação e cinco nits. **Veredito:** atende C1–C4, C6–C7 (etiquetas normalizadas no domínio, comandos na porta traduzem corretamente, formatar mostra, suíte verde). C5 parcial mas suportado pela cobertura (`bin/tarefa.js:47` passa lista completa a `lista()`, identidade preservada). **Achados:** (1) README não documenta o formato válido (`/^[a-z0-9-]{1,20}$/`) nem erro `etiqueta inválida: <valor>`/código 1 — levantado para o Jean corrigir antes de fechar a atividade; (2–5) nits menores (opcao lê `--todas` como valor silenciosamente em `--etiqueta`, ramo sem teste, `delete` no-op, `etiquetar` com `['+']` silent) — descartados (herança de design já no backlog, não regressão, cobertura existe). Escopo confirmado (5 arquivos só), `package.json` intacto, regra no domínio. Viu: `git diff`, leitura integral, SPEC/PLAN, `.IA` (camadas/estilo), su

### Fase 7 · tentativa 1 (01:09)

**Instrução:** em `README.md`, no parágrafo de etiquetas (linhas ~33-40), acrescente a frase informando o formato válido (`/^[a-z0-9-]{1,20}$/`: letras minúsculas sem acento, dígitos e hífen, 1 a 20 caracteres) e que uma etiqueta fora disso falha com `erro: etiqueta inválida: <valor>` e código 1 — no mesmo tom do parágrafo de prioridade que já documenta isso. Nada mais muda no README. Em `testar.mjs`, no caso de `listar --etiqueta casa` (C5), acrescente uma asserção explícita de que o número exibido na linha é o índice REAL da tarefa no arquivo (não um índice recalculado da lista filtrada) — crie duas tarefas, filtre por etiqueta de forma que a segunda apareça sozinha, e confira que a linha mostra o número 2, não 1.

**Evidência:**

```
git diff --stat README.md +15, testar.mjs +184; grep etiqueta inválida = 1; node testar.mjs saiu 0 verde
```

**Resultado:** ✅ passou

#### Fase 7 · tentativa 1 — o que aconteceu (01:11)

<!-- historiador: fase 7 tentativa 1 -->

Adicionado ao README.md, no parágrafo de etiquetas (linhas 33–40), a documentação do formato válido: etiqueta válida casa com `/^[a-z0-9-]{1,20}$/` (letras minúsculas sem acento, dígitos e hífen, 1–20 caracteres); fora disso, o comando falha com `erro: etiqueta inválida: <valor>` e código 1. Nada mais mudou no README.

Em testar.mjs, bloco C5 (listar --etiqueta com duas tarefas, a segunda sendo a única com a etiqueta pedida e no índice 2), acrescentada asserção explícita: a saída de `listar --etiqueta trabalho --todas` contém `' 2.'` (índice real no arquivo) e não `' 1.'` (o que seria se o número fosse recalculado pela posição dentro da lista filtrada).

**Testes:** `node testar.mjs` saiu 0 com "todos os casos passaram". `grep -c "etiqueta inválida" README.md` devolveu 1. `git diff --stat` mostra README.md +15 linhas e testar.mjs +184 linhas.

Nenhuma falha.

## Consolidação (01:11)

Commit 158071d "feat: etiquetas nas tarefas" na branch mikoshi/laboratorio-2026-09-13-reabrir-tarefa-fechada (nome herdado de atividade anterior — não criei branch nova nesta atividade porque não passei `ambiente`/`branch` em iniciar_atividade; o clone já estava nesta branch, que continha trabalho de fases 1-3 adiantado de uma tentativa anterior desta mesma atividade). 5 arquivos: README.md, bin/tarefa.js, src/formatar.js, src/tarefas.js, testar.mjs — 291 inserções, 8 deleções. node testar.mjs verde antes do commit.

## Resultado (01:11)

Etiquetas nas tarefas implementadas de ponta a ponta: domínio (normalizarEtiquetas, etiquetar, comEtiqueta, etiquetasDe) em src/tarefas.js; exibição " #a #b" na linha (src/formatar.js); porta com `nova --etiqueta`, comando `etiquetar` e `listar --etiqueta` exclusivo com `--estado` (bin/tarefa.js); testes cobrindo C1-C7 e README documentando formato válido, erro e uso. Suíte verde em todas as 7 fases. Review final apontou um achado [corrige] simples (README sem documentar formato/erro) — corrigido em fase extra (7), junto com reforço de teste para C5 (número real na saída filtrada). Segunda síntese confirmou a correção, sem achados novos; 1 nit ficou guardado em REVIEW.md sem necessidade de ação.

**Não confirmado:** A nota do 2º review final sobre "bin/tarefa.js não existe" era de um parcial obsoleto (anterior à fase 5) — confirmei manualmente que o arquivo existe e foi revisado no 1º review final, que já validou C1-C6 nele; tratei como stale, não como achado real. O nome da branch usada para o commit não corresponde ao slug desta atividade (é de uma atividade anterior) — o conteúdo commitado está correto e completo, mas não investiguei a fundo por que o branch não nasceu com o slug desta atividade.

**Deriva do plano:** 6 fase(s) no plano aprovado, 1 acrescentada(s) depois do gate.

**Custo da atividade:** US$ 4.4788 — fases US$ 3.6974 + condução US$ 0.7814

## História da atividade

<!-- historiador: historia -->

Implementação de sistema de etiquetas para o gerenciador de tarefas, de ponta a ponta: domínio, formatação, porta CLI e testes.

**O que foi pedido:** etiquetas como organizador de tarefas por tópicos/contextos, validadas em formato minúsculo (`/^[a-z0-9-]{1,20}$/`), criadas via `nova --etiqueta` normalizado, modificáveis com comando `etiquetar +tag -outratag`, filtráveis por `listar --etiqueta` exclusivo com `--estado`, exibidas na linha como `#casa #urgente` entre título e prioridade.

**Caminho:** sete fases sequenciais. Fases 1–3 (domínio) chegaram ao working tree pré-implementadas de uma tentativa anterior — `normalizarEtiquetas()`, `etiquetar()`, `comEtiqueta()`, `etiquetasDe()` já em `src/tarefas.js`, com quatro testes passando (`node testar.mjs` sai 0 imediato). Fase 4 adicionou exibição em `formatar.js` via `linha()`: importou `etiquetasDe()` e inseriu map+join para `#etiqueta`, com testes de três casos (com etiquetas, sem, compatibilidade com tarefas antigas). Fase 5 implementou a porta em `bin/tarefa.js`: import de `etiquetar` e `comEtiqueta`, `nova` passa `etiquetas: opcao(...) ?? []` a `criar()`, novo case `etiquetar` (resolve índice, valida, imprime `#a #b` ou `nenhuma`), `listar` lê `--etiqueta` com conflito de erro contra `--estado`, filtra via `comEtiqueta(todas ? tarefas : semFechadas(...))` sem aviso — seis testes CLI cobrindo C1–C6 passaram. Fase 6 expandiu README: três linhas exemplares (nova, etiquetar, listar) e parágrafo descritivo. Fase 7 adicionou documentação do formato (`/^[a-z0-9-]{1,20}$/`), erro (`etiqueta inválida: <valor>` código 1) e fortaleceu teste C5 com asserção de índice real na saída filtrada (linha mostra 2, não 1, quando segunda tarefa é a única com etiqueta).

**Achados e correções:** review final após fase 6 levantou um achado simples — README não documentava formato válido nem mensagem de erro. Corrigido imediatamente na fase 7 (extra). Segundo review (após fase 7) confirmou sem achados novos; um nit sobre comportamento de `opcao()` com `--todas` ficou marcado em REVIEW.md sem necessidade de ação (herança de design já conhecida).

**Consolidação:** commit 158071d "feat: etiquetas nas tarefas" em branch existente (herdada de atividade anterior, nome não corresponde ao slug desta, mas conteúdo correto). 5 arquivos: README.md, bin/tarefa.js, src/formatar.js, src/tarefas.js, testar.mjs — 291 inserções, 8 deleções. `node testar.mjs` sai verde código 0 antes e depois do commit.

**Sem bloqueios.** Etiquetas nas tarefas operacional e coberta.
