# Renomear uma tarefa

> SPEC — o que precisa ser feito e por quê. Complete interrogando antes de planejar.

## Objetivo

Permitir trocar o título de uma tarefa já criada com `renomear N <novo título>`, para que um erro de digitação ou uma mudança de nome não obrigue a cancelar e recriar a tarefa, perdendo prazo, prioridade, dependência e a posição na lista.

## SPEC (16:28)

### Objetivo
Permitir trocar o título de uma tarefa já criada com `renomear N <novo título>`, para que um erro de digitação ou uma mudança de nome não obrigue a cancelar e recriar a tarefa, perdendo prazo, prioridade, dependência e a posição na lista.
### O pedido
"Errei o nome da tarefa e quero corrigir sem perder o número dela."
### Escopo
#### Dentro
- função de domínio `renomear(tarefa, titulo)` em `src/tarefas.js`
- comando `renomear <N> <novo título>` em `bin/tarefa.js`, com a linha de uso atualizada
- casos novos em `testar.mjs`, do domínio e do CLI
- um parágrafo no `README.md`
#### Fora
- histórico de nomes anteriores
- renomear em lote ou por busca
- qualquer mudança em `criar`, `linha()`, `lista()`, `listaPadrao()` ou na numeração
### Decisões já tomadas
- o título novo passa pela mesma régua de `criar`: `String(titulo ?? '').trim()`, e vazio lança `tarefa precisa de título`
- qualquer estado pode ser renomeado, inclusive concluída e cancelada: renomear não muda o que a tarefa é, só como se chama
- `renomear` devolve objeto novo, sem mutar o original, como `concluir`, `cancelar`, `reabrir` e `priorizar`
- o título é o resto dos argumentos juntado por espaço (`args.slice(1).join(' ')`), como `cancelar` faz com o motivo, para aceitar nomes com espaços sem aspas
- a regra mora no domínio; a porta só resolve o índice e deixa o erro subir
- nenhuma dependência nova no `package.json`
### Como saber que ficou certo
- C1: quando `renomear N Pagar o boleto` for chamado numa tarefa existente, a tarefa N deve ficar com `titulo: "Pagar o boleto"`, mantendo estado, prazo, prioridade e `depende`, e o comando deve imprimir `renomeada: Pagar o boleto` e sair 0
- C2: quando `renomear N` for chamado numa tarefa concluída ou cancelada, deve funcionar igual, sem mudar o estado
- C3: quando o título novo for vazio ou só espaços, o comando deve imprimir `erro: tarefa precisa de título` e sair 1, sem alterar a tarefa
- C4: quando N não existir, o comando deve imprimir `erro: não existe a tarefa N` e sair 1
