# Tarefas vencidas na listagem

> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.

## Objetivo

Fazer a listagem denunciar prazo vencido: marcar na linha a tarefa aberta cujo prazo já passou, permitir ver só as vencidas com `listar --vencidas` e ordenar a listagem por prazo com `listar --ordem prazo`, para que um prazo perdido não fique escondido no meio de uma lista longa.

## SPEC (03:46)

### Objetivo
Fazer a listagem denunciar prazo vencido: marcar na linha a tarefa aberta cujo prazo já passou, permitir ver só as vencidas com `listar --vencidas` e ordenar a listagem por prazo com `listar --ordem prazo`, para que um prazo perdido não fique escondido no meio de uma lista longa.
### O pedido
"Quero ver de cara o que já venceu, e conseguir listar por prazo."
### Escopo
#### Dentro
- funções de domínio `hojeIso()`, `vencida(tarefa, hoje)`, `vencidas(tarefas, hoje)` e `ordenarPorPrazo(tarefas)` em `src/tarefas.js`
- a marca `, vencida` dentro do sufixo de prazo em `linha()` (`src/formatar.js`)
- `listar --vencidas` e `listar --ordem prazo` em `bin/tarefa.js`
- casos novos em `testar.mjs` e um parágrafo no `README.md`
#### Fora
- validar o prazo em `nova --prazo` (continua aceitando qualquer texto)
- aviso de "N vencidas" ao fim da listagem padrão, ordenação por outro campo, vencidas em `buscar`
- qualquer mudança na numeração, em `lista()`, em `listaPadrao()` ou no aviso de escondidas
### Decisões já tomadas
- "hoje" é a data UTC `new Date().toISOString().slice(0, 10)`, em `hojeIso()`; as funções de domínio recebem `hoje` como parâmetro (padrão `hojeIso()`) para o teste não depender do relógio; a porta nunca passa `hoje`
- vencida = tarefa com `estado === 'aberta'`, `prazo` que casa `PRAZO_RE` e `prazo < hoje` (comparação de string, já que o formato é `AAAA-MM-DD`); prazo igual a hoje NÃO é vencida; fechada nunca é vencida
- prazo em formato inválido (arquivo antigo, `nova --prazo` livre) não é vencido e, na ordenação, conta como sem prazo — leitura tolerante, como `prioridadeDe`; nada lança
- a marca vai no sufixo de prazo: ` (até 2026-09-01, vencida)` no lugar de ` (até 2026-09-01)`; nada mais muda na linha, e a regra de "vencida" mora no domínio — `formatar.js` só traduz
- `--vencidas` é filtro explícito, sem aviso de escondidas, só abertas (fechada nunca é vencida); com `--todas`, `--estado` ou `--etiqueta` é erro `--vencidas nao combina com outro filtro`; sem nenhuma vencida imprime `nenhuma tarefa vencida.` e sai 0
- `--ordem prazo` ordena as tarefas EXIBIDAS por prazo crescente, sem prazo (ou prazo inválido) por último na ordem original; empate mantém a ordem original (`Array.prototype.sort` é estável); devolve as mesmas referências, nunca clones, porque a numeração depende da identidade; combina com `--todas`, `--estado`, `--etiqueta` e `--vencidas`; valor diferente de `prazo` é erro `ordem desconhecida: <valor>`
- a ordem das checagens em `listar`: conflitos de flag primeiro, valor de `--ordem` depois, como hoje (`--todas --estado` antes de `estado desconhecido`)
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando `listar` mostrar uma tarefa aberta com prazo anterior a hoje, a linha dela deve terminar com ` (até <prazo>, vencida)`; com prazo de hoje ou futuro, ou tarefa fechada, a linha fica igual à de hoje
- C2: quando `listar --vencidas` for chamado, só as tarefas abertas com prazo vencido devem aparecer, com o número real e sem aviso de escondidas; sem nenhuma, deve imprimir `nenhuma tarefa vencida.` e sair 0
- C3: quando `listar --vencidas` vier junto de `--todas`, `--estado` ou `--etiqueta`, deve sair 1 com `erro: --vencidas nao combina com outro filtro`
- C4: quando `listar --ordem prazo` for chamado, as tarefas exibidas devem sair em ordem crescente de prazo, as sem prazo por último na ordem original, cada uma com o seu número real; com `--todas`, `--estado`, `--etiqueta` e `--vencidas`, a ordenação se aplica ao resultado do filtro
- C5: quando `--ordem` vier com valor diferente de `prazo`, deve sair 1 com `erro: ordem desconhecida: <valor>`
- C6: quando uma tarefa tiver prazo em formato inválido, `listar` não deve marcá-la como vencida nem lançar, e `--ordem prazo` deve tratá-la como sem prazo
