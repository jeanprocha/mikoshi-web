# QA · rodada 1: reprovado (3 de 4 critérios)

| Critério | Resultado | O que a QA viu |
|---|---|---|
| C1 | passou | renomear 1 "Pagar o boleto" imprimiu "renomeada: Pagar o boleto" |
| C2 | **falhou** | numa tarefa concluída saiu 1 com "erro: tarefa concluída não pode ser renomeada"; a SPEC pede que funcione igual |
| C3 | passou | título vazio saiu 1 com "erro: tarefa precisa de título" |
| C4 | passou | tarefa inexistente saiu 1 com "erro: não existe a tarefa 99" |

## Notas fora dos critérios

- nit · a mensagem de uso de renomear não aparece em `tarefa ajuda` (bin/tarefa.js)

A fase 4 (correção, origem QA) foi aberta para o C2.
