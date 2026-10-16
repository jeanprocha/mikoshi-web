
## Polimento (nits guardados) (2026-09-15 01:08)

- bin/tarefa.js:30 — `listar --etiqueta --todas` (opção sem valor): `opcao` devolve `--todas`, que casa a regex (hífen permitido) e sai `nenhuma tarefa.` em silêncio; `--estado` no mesmo erro grita "estado desconhecido". Família do `opcao` já no backlog.
- bin/tarefa.js:131 — ramo ` nenhuma` (remover a última etiqueta) sem nenhum caso, e o formato ` #x` fica duplicado com src/formatar.js:23.
- testar.mjs:275 — `delete tarefaAntigaSemEtiquetas.etiquetas` é no-op (o literal nunca teve o campo); sugere garantia que não existe.

## Review final — o que a Arquiteta decidiu com cada achado (01:08)

[corrige] README.md:33-40 não documenta o formato válido da etiqueta nem a mensagem de erro — simples, edição localizada só no README, sem decisão de produto → vira fase nova (acrescentar_fase), no mesmo objetivo desta atividade.

Nota "C5 PARCIAL" (sem tag de achado): a asserção de "número real" no teste de listar --etiqueta é só por leitura de código, não por asserção direta na suíte — não é achado formal do revisor (não veio com [bloqueia]/[corrige]), mas decido reforçar na mesma fase de correção do README, acrescentando uma asserção explícita do número na saída de listar --etiqueta, já que a fase é barata e evita reabrir depois.

3 [nit] ficam guardados em REVIEW.md, seção Polimento — não viram fase nem pergunta.

## Polimento (nits guardados) (2026-09-15 01:11)

- `src/tarefas.js:98-117` — `etiquetar` com `mudancas: ['+']` (sinal sem etiqueta) não lança, cai em `normalizarEtiquetas([''])` que ignora string vazia e devolve no-op silencioso — comportamento herdado de `normalizarEtiquetas`, não é regressão desta fase, só registro.

<!-- review-final -->
# Review final — Etiquetas nas tarefas (2026-09-15 01:11)

**Modelo do revisor:** síntese dos parciais, sem nova leitura (G.25 §9)
**Tipo:** final — a atividade inteira, antes de propor commit (item 5 do contrato)

## O que ela deveria ter feito

Delta pós-correção: README.md documenta formato válido e erro de etiqueta inválida (achado [corrige] do review anterior); testar.mjs ganhou asserção explícita de que listar --etiqueta mostra o número REAL da tarefa (reforço de C5). Confirmar que o achado foi corrigido e que nada mais quebrou.

## Caminhos declarados como tocados

`src/tarefas.js`, `src/formatar.js`, `bin/tarefa.js`, `testar.mjs`, `README.md`

## Veredito — síntese dos parciais

- (fase 1, src/tarefas.js:98) `src/tarefas.js:98-117` — `etiquetar` com `mudancas: ['+']` (sinal sem etiqueta) não lança, cai em `normalizarEtiquetas([''])` que ignora string vazia e devolve no-op silencioso — comportamento herdado de `normalizarEtiquetas`, não é regressão desta fase, só registro.
- (fase 2) Vi: `git diff` acumulado, arquivo inteiro de `src/formatar.js` (`linha()`/`lista()`/`listaPadrao()`) e `src/tarefas.js` para contexto de `etiquetasDe`, `.IA/architecture/camadas.md` e `.IA/standards/estilo.md` para convenções, e rodei `node testar.mjs` (comando de teste do projeto) — saída "todos os casos passaram", cobrindo as três asserções novas de `linha()` com/sem etiquetas e a de campo `etiquetas` ausente (compatibilidade com arquivo antigo).
- (fase 2, formatar.js:24) A ordem título→etiquetas→sufixo de prioridade em `formatar.js:24` bate exatamente com as strings esperadas nos três testes novos de `testar.mjs`, e a leitura via `etiquetasDe` (tolerante, `Array.isArray`) segue o mesmo padrão de `bloqueada`/`prioridadeDe` já usado nessa camada — nenhuma regra de negócio migrou para `formatar.js`.
- (fase 2) Não consegui verificar: integração com uma porta CLI (`bin/tarefa.js`) para os comandos `etiquetar`/`comEtiqueta`, porque esse arquivo não existe no projeto ainda — não é escopo de `src/formatar.js`/`testar.mjs`, mas fica registrado como não coberto por esta revisão.
- (fase 3) sem achados

<!-- /review-final -->

## Review final (2ª rodada) — o que a Arquiteta decidiu com cada achado (01:11)

Síntese pós-fase-7 confirmou node testar.mjs verde e a correção do achado anterior (README + asserção de número real em C5). O bloco retornado sob o rótulo "[corrige] (4)" continha apenas notas de método ("Vi:", "Não consegui verificar: integração com bin/tarefa.js — arquivo não existe" — nota obsoleta de um parcial anterior à fase 5, quando bin/tarefa.js ainda não tinha as mudanças desta atividade) e terminava explicitamente em "sem achados"; não havia item concreto de correção listado. Decisão: nenhuma ação necessária — a nota sobre bin/tarefa.js é stale (arquivo existe e foi revisado no primeiro review final, que já confirmou C1-C6 nele). 1 nit permanece guardado em "Polimento", sem ação.
