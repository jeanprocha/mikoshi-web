# SPEC — Produtos: buscar por código

## Objetivo
Buscar um produto pelo código na api/v1 do Ctrl-e, para a OS deixar de ler a tabela de produtos direto.

## Como saber que ficou certo
- C1: quando o código existe, a rota devolve descrição, unidade e preço (prova: api)
- C2: quando o código não existe, devolve 404 com "produto não encontrado" (prova: api)
- C3: quando a OS abre, o item mostra a descrição que veio da rota (prova: tela)
