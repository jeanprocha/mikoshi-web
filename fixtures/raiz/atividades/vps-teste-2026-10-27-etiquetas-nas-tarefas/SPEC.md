# Etiquetas nas tarefas

> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.

## Objetivo

Permitir marcar tarefas com etiquetas curtas (`#casa`, `#trabalho`), na criação e depois, mostrá-las na listagem e filtrar por uma etiqueta, para que uma lista longa possa ser vista por assunto sem depender do título.

## SPEC (00:59)

### Objetivo
Permitir marcar tarefas com etiquetas curtas (`#casa`, `#trabalho`), na criação e depois, mostrá-las na listagem e filtrar por uma etiqueta, para que uma lista longa possa ser vista por assunto sem depender do título.
### O pedido
"Quero marcar as tarefas por assunto e ver só as de um assunto."
### Escopo
#### Dentro
- campo `etiquetas` na tarefa (lista de strings, sempre presente nas tarefas novas), com leitura tolerante para arquivo antigo
- `nova --etiqueta a,b` e o comando `etiquetar N +a -b`
- `listar --etiqueta x`
- as etiquetas na linha da listagem, depois do título
- casos novos em `testar.mjs` e um parágrafo no `README.md`
#### Fora
- etiquetas em `buscar`, contagem por etiqueta, renomear etiqueta em lote
- qualquer mudança na numeração, em `listaPadrao()` ou no aviso de escondidas
### Decisões já tomadas
- etiqueta válida: só letras minúsculas sem acento, dígitos e hífen, de 1 a 20 caracteres (`/^[a-z0-9-]{1,20}$/`); a entrada é normalizada com `trim().toLowerCase()` antes de validar, e inválida lança `etiqueta inválida: <valor>`
- a lista fica sem repetição e em ordem alfabética, sempre; `etiquetas: []` é o valor de "sem etiqueta"
- arquivo antigo sem o campo é lido como `[]` por `etiquetasDe(tarefa)`, tolerante como `prioridadeDe`
- `etiquetar` aceita `+a` para acrescentar e `-a` para tirar; tirar uma que não existe não é erro; sem nenhuma mudança é erro de uso; vale em qualquer estado da tarefa
- `listar --etiqueta x` é filtro explícito, sem aviso de escondidas, como `--estado`; combina com `--todas`; com `--estado` junto é erro `use --estado ou --etiqueta, nao os dois`
- na linha, as etiquetas aparecem como ` #a #b` logo depois do título e antes de `(prioridade …)`
- a regra mora no domínio; `formatar.js` só mostra; a porta só traduz argumentos
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando `nova "x" --etiqueta Casa,urgente` for chamado, a tarefa deve nascer com `etiquetas: ["casa", "urgente"]`
- C2: quando `nova "x" --etiqueta "a b"` for chamado, deve sair 1 com `erro: etiqueta inválida: a b`
- C3: quando `etiquetar N +lazer -casa` for chamado, a tarefa N deve ganhar `lazer` e perder `casa`, imprimindo `etiquetas de <título>: #lazer #urgente` e saindo 0
- C4: quando `etiquetar N` for chamado sem `+`/`-`, deve sair 1 com `erro: uso: tarefa etiquetar <N> [+a] [-b]`
- C5: quando `listar --etiqueta casa` for chamado, só as tarefas abertas com `casa` devem aparecer, com o número real e sem aviso de escondidas; com `--todas`, as fechadas também
- C6: quando `listar --etiqueta casa --estado aberta` for chamado, deve sair 1 com `erro: use --estado ou --etiqueta, nao os dois`
- C7: quando uma tarefa tiver etiquetas, `listar` deve mostrar ` #a #b` depois do título e antes de `(prioridade …)`; sem etiquetas, a linha fica igual à de hoje
