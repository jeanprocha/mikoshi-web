# Produtos: buscar por código

## Objetivo
Buscar um produto pelo código na api/v1 do Ctrl-e, para a OS deixar de ler a tabela de produtos direto. Hoje a OS lê a tabela do legado, e cada mudança de coluna lá quebra a tela aqui.

## O pedido
"Agora o foco é pôr produtos e serviços pela api/v1."

## Escopo
### Dentro
- a rota que devolve um produto pelo código
- a OS mostrando a descrição que veio da rota
### Fora
- a listagem de produtos
- qualquer mudança na tabela do legado

## Decisões já tomadas
- produto que não existe responde 404, com a mensagem em português
- a OS não guarda cópia da descrição: lê da rota a cada abertura

## Como saber que ficou certo
- C1: quando o código existe, a rota deve devolver descrição, unidade e preço (prova: api)
- C2: quando o código não existe, a rota deve devolver 404 com a mensagem "produto não encontrado" (prova: api)
- C3: quando a OS abre, o item deve mostrar a descrição que veio da rota (prova: tela)

## Experiência
Fluxo: 1. O técnico abre a OS. 2. A tela busca cada item pelo código. 3. Ele vê a descrição, a unidade e o preço de cada item.
O que ela lê: "produto não encontrado"
O que muda em cada tela: OS — a descrição do item passa a vir da rota
Cenários: C1: quando a rota é chamada com um código que existe, então a resposta traz descrição, unidade e preço. C2: quando a rota é chamada com um código que não existe, então a resposta é 404 com "produto não encontrado". C3: quando o técnico abre a OS, então ele vê no item a descrição que veio da rota.

## Ambiente
tipo: desenvolvimento
porte: pequeno
