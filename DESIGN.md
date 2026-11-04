---
name: Mikoshi
description: A janela para o método da Arquiteta, em fichas de progresso de voo sem cor sobre grafite.
colors:
  fundo: "oklch(0.155 0 0)"
  baia: "oklch(0.18 0 0)"
  gaveta: "oklch(0.19 0 0)"
  superficie: "oklch(0.205 0 0)"
  linha: "oklch(0.27 0 0)"
  linha-media: "oklch(0.36 0 0)"
  linha-forte: "oklch(0.51 0 0)"
  tracejado: "oklch(0.52 0 0)"
  texto: "oklch(0.95 0 0)"
  texto-2: "oklch(0.76 0 0)"
  texto-3: "oklch(0.60 0 0)"
  ficha: "oklch(0.25 0 0)"
  ficha-tinta: "oklch(0.86 0 0)"
  ficha-tinta-2: "oklch(0.64 0 0)"
  ficha-regua: "oklch(1 0 0 / 0.14)"
  vivo: "oklch(0.90 0 0)"
  vivo-tinta: "oklch(0.14 0 0)"
  vivo-tinta-2: "oklch(0.40 0 0)"
  vivo-regua: "oklch(0 0 0 / 0.16)"
  vivo-ind: "oklch(0.14 0 0)"
  vivo-ind-tinta: "oklch(0.97 0 0)"
  pede: "oklch(0.99 0 0)"
  pede-tinta: "oklch(0.10 0 0)"
  pede-tinta-2: "oklch(0.38 0 0)"
  pede-regua: "oklch(0 0 0 / 0.18)"
  pede-contorno: "oklch(0.62 0 0)"
  pede-acao: "oklch(0.10 0 0)"
  pede-acao-tinta: "oklch(0.99 0 0)"
  marca-mais: "oklch(1 0 0 / 0.07)"
  veu: "oklch(0 0 0 / 0.5)"
  selecao: "oklch(0.90 0 0)"
  selecao-tinta: "oklch(0.12 0 0)"
  sinal-verde: "oklch(0.78 0.17 152)"
  sinal-amarelo: "oklch(0.86 0.15 88)"
  sinal-vermelho: "oklch(0.68 0.2 27)"
  sinal-neutro: "oklch(0.60 0 0)"
  chat-claude: "oklch(0.195 0 0)"
  chat-jean: "oklch(0.265 0 0)"
  chat-poco: "oklch(0.125 0 0)"
  chat-fio: "oklch(1 0 0 / 0.07)"
  chat-fio-forte: "oklch(1 0 0 / 0.13)"
typography:
  display:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.05
  headline:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.2
  title:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "0.01em"
  body:
    fontFamily: "'Barlow', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "tnum"
  body-doc:
    fontFamily: "'Barlow', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.18em"
  label-button:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.1em"
  marca:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.2em"
  numeral:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: 1
  data:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: "11.5px"
    fontWeight: 400
  code:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: "12.5px"
    fontWeight: 400
rounded:
  none: "0px"
  marca: "2px"
  etiqueta: "4px"
  controle: "6px"
  bloco: "8px"
  cartao: "12px"
  pilula: "999px"
  circulo: "50%"
spacing:
  hair: "2px"
  xs: "4px"
  sm: "8px"
  md: "14px"
  lg: "18px"
  xl: "22px"
  gutter: "32px"
  gutter-tablet: "24px"
  gutter-mobile: "16px"
components:
  ficha-concluida:
    backgroundColor: "{colors.ficha}"
    textColor: "{colors.ficha-tinta}"
    typography: "{typography.title}"
    rounded: "{rounded.bloco}"
    padding: "8px 10px"
    height: "60px"
  ficha-executando:
    backgroundColor: "{colors.vivo}"
    textColor: "{colors.vivo-tinta}"
    typography: "{typography.title}"
    rounded: "{rounded.bloco}"
    padding: "8px 10px"
    height: "60px"
  ficha-executando-indicador:
    backgroundColor: "{colors.vivo-ind}"
    textColor: "{colors.vivo-ind-tinta}"
    width: "44px"
  ficha-pede:
    backgroundColor: "{colors.pede}"
    textColor: "{colors.pede-tinta}"
    typography: "{typography.title}"
    rounded: "{rounded.bloco}"
    padding: "8px 10px"
    height: "60px"
  ficha-pede-indicador:
    backgroundColor: "{colors.pede-tinta}"
    textColor: "{colors.pede}"
    width: "44px"
  ficha-registrada:
    backgroundColor: "transparent"
    textColor: "{colors.texto-2}"
    typography: "{typography.title}"
    rounded: "{rounded.bloco}"
    padding: "8px 10px"
    height: "60px"
  ficha-grande:
    backgroundColor: "{colors.vivo}"
    textColor: "{colors.vivo-tinta}"
    typography: "{typography.display}"
    rounded: "{rounded.cartao}"
    padding: "14px 18px"
  pedido:
    backgroundColor: "{colors.pede}"
    textColor: "{colors.pede-tinta}"
    typography: "{typography.body}"
    rounded: "{rounded.cartao}"
    padding: "16px 18px"
  botao-principal:
    backgroundColor: "{colors.pede-acao}"
    textColor: "{colors.pede-acao-tinta}"
    typography: "{typography.label-button}"
    rounded: "{rounded.controle}"
    padding: "10px 14px"
  botao:
    backgroundColor: "transparent"
    textColor: "{colors.pede-tinta}"
    typography: "{typography.label-button}"
    rounded: "{rounded.controle}"
    padding: "10px 14px"
  comentario:
    backgroundColor: "transparent"
    textColor: "{colors.pede-tinta}"
    rounded: "{rounded.controle}"
    padding: "8px 10px"
    height: "60px"
  chamar-pasta:
    backgroundColor: "transparent"
    textColor: "{colors.texto}"
    rounded: "{rounded.bloco}"
    padding: "0 18px"
    width: "132px"
  chamar-pasta-hover:
    backgroundColor: "{colors.texto}"
    textColor: "{colors.fundo}"
  indice-item:
    backgroundColor: "transparent"
    textColor: "{colors.texto-2}"
    rounded: "{rounded.controle}"
    padding: "6px 8px"
  indice-item-ativo:
    backgroundColor: "{colors.texto}"
    textColor: "{colors.fundo}"
  selo-passou:
    backgroundColor: "{colors.texto}"
    textColor: "{colors.fundo}"
    padding: "3px 6px"
  gaveta:
    backgroundColor: "{colors.gaveta}"
    textColor: "{colors.texto}"
    rounded: "{rounded.none}"
    width: "min(900px, 62vw)"
---

# Design System: Mikoshi

## Overview

**Creative North Star: "A Mesa de Fichas em Grafite"**

A Mikoshi é a mesa de um controlador de tráfego aéreo, só que os voos são as atividades da Arquiteta. Os projetos são fichas numa baia à esquerda; cada projeto tem as suas abas; a tela se divide entre o chat, à esquerda, e o trabalho, à direita. Na atividade, a direita é a Linha de passos: o que aconteceu, perna a perna e fase a fase. O vocabulário do código é o da mesa: baia, ficha, frequência, gaveta.

A cor é quase toda tom. A rampa é de cinzas puros em OKLCH sobre um grafite quase preto, e o estado se diz em tom, contorno e inversão. A urgência sobe do contorno tracejado (registrada) à ficha baixa (concluída), à ficha clara com bloco indicador (executando), até a única coisa branca pura da tela: o que pede o Jean. Três matizes de sinal dizem status (trabalhando, esperando, erro), sempre com uma palavra junto.

Há dois mundos. **A mesa** tem densidade de instrumento: réguas de 1px, contorno que se enxerga em quem é clicável e cantos em quatro degraus. **O chat** é macio, a pedido do Jean em 03/11: mensagens em superfícies cheias, cantos suaves, sem contorno claro. As três vozes tipográficas e os rótulos condensados valem nos dois.

A tela fica aberta o dia inteiro num segundo monitor, então a mesa é calma por padrão: só pontos pequenos de status se movem em laço; o resto só se move quando algo mudou. Os documentos, o terminal e o banco ficam em gavetas que deslizam quando chamadas.

Este documento é a referência; o styleguide navegável (https://claude.ai/artifact/LNANQZJMVgNVCMNiSkkuqb) mostra tokens e componentes renderizados.

**Key Characteristics:**
- Cinzas puros em OKLCH; o estado é tom, contorno e inversão, e três matizes de sinal dizem status.
- Branco puro só para o que espera o Jean.
- Mesa densa, de cantos moderados e contorno de 3:1 no que se clica; chat de superfícies cheias, sem contorno claro em volta da mensagem.
- Três vozes tipográficas: Barlow Condensed (rótulos, títulos, fichas), Barlow (prosa), JetBrains Mono (tempo, dinheiro, slugs, código, diff).
- Mesa plana; a sombra só aparece na gaveta e nos elementos do chat.
- Movimento só quando algo mudou, além dos pontos de status.

## Colors

Uma rampa de cinzas neutros sem nenhum matiz, do grafite quase preto ao branco puro, onde a luminosidade é a hierarquia.

### Primary
- **Branco de Chamada** (pede): a ficha que pede o Jean, o bloco de pergunta ou de gate e nada mais. É o ponto mais claro da tela e o único branco puro.
- **Tinta de Chamada** (pede-tinta, pede-tinta-2, pede-regua): texto, texto secundário e réguas pretas sobre o Branco de Chamada.
- **Botão de Chamada** (pede-acao, pede-acao-tinta): o botão principal dentro do bloco branco, invertido em preto com tinta branca pura (Aprovar plano, a opção recomendada).

### Secondary
- **Ficha Acesa** (vivo): a atividade em execução (ou em SPEC), na baia e na ficha grande. Clara, mas um passo abaixo do branco de chamada.
- **Tinta Acesa** (vivo-tinta, vivo-tinta-2, vivo-regua): texto e réguas escuras sobre a Ficha Acesa.
- **Bloco Indicador** (vivo-ind, vivo-ind-tinta): o bloco cheio preto à esquerda da ficha em execução, com a sigla do projeto em branco. É o que distingue "executando" de "concluída" de longe.

### Neutral
- **Grafite de Mesa** (fundo): o fundo da mesa de trabalho.
- **Grafite de Baia** (baia): a coluna das fichas, um passo acima do fundo.
- **Grafite de Gaveta** (gaveta): o fundo da gaveta de documentos.
- **Superfície** (superficie): blocos de código dentro da frequência.
- **Ficha Baixa** (ficha, ficha-tinta, ficha-tinta-2, ficha-regua): a ficha concluída; fundo pouco acima da baia, tinta apagada, régua de branco a 14%.
- **Régua** (linha): divisórias de 1px entre seções, fixos da rota, pistas da frequência.
- **Régua Forte** (linha-forte): contorno de tudo que se clica ou se preenche: botões secundários, índice, campos, a caixa de escrever e o seletor de modelo. Dá 3,4:1 sobre fundo e 3,1:1 sobre superfície.
- **Régua Média** (linha-media): contorno do bloco que só mostra (boletim, pergunta copiada, blocos da Configuração), réguas de estrutura, a borda da gaveta e a barra de rolagem.
- **Tracejado** (tracejado): o contorno tracejado da ficha registrada e do Novo projeto; 3,5:1 sobre fundo.
- **Tinta** (texto, texto-2, texto-3): texto principal, secundário e terciário (horas, rótulos de grupo, metadados) sobre o grafite.
- **Marca de Acréscimo** (marca-mais): branco a 7%, para hover de fixo, a linha que entrou no diff e o destaque único da linha nova na frequência.
- **Véu** (veu): preto a 50% atrás da gaveta aberta.
- **Seleção** (selecao, selecao-tinta): seleção de texto, cinza claro com tinta escura.

### Sinal
- **Sinal Verde, Amarelo e Vermelho** (sinal-verde, sinal-amarelo, sinal-vermelho): trabalhando, esperando o Jean e erro. Pedido do Jean em 20/10. O diff usa o verde e o vermelho para o que entrou e saiu, sempre com o sinal + ou −.
- **Sinal Neutro** (sinal-neutro): parada ou concluída.

### Chat
- **Superfícies** (chat-claude, chat-jean): a mensagem do Claude, um degrau acima do fundo, e a do Jean, mais clara.
- **Poço** (chat-poco): bloco de código, abaixo do fundo.
- **Fios** (chat-fio, chat-fio-forte): o contorno sutil da mensagem e o da etiqueta de contexto. A caixa de escrever e o seletor usam a Régua Forte, porque são controles.
- **Cartões tingidos:** `color-mix` de 9% do sinal sobre chat-claude, para o aviso que pede o Jean e o de erro, e para a ação recomendada.

### Named Rules
**A Regra dos Três Sinais.** Fora dos cinzas, só existem sinal-verde, sinal-amarelo e sinal-vermelho, e cada um quer dizer uma coisa. Nenhum outro matiz entra, nem azul para link. Um sinal nunca fala sozinho: vem com uma palavra, ou com o + e o − no diff.

**A Regra do Branco que Age.** O branco puro (pede, pede-acao-tinta) pertence só ao que espera uma ação do Jean: a ficha que pede você, o cartão do pedido, a faixa Esperando você, a faixa de login expirado e o botão principal dentro deles. Em fundo `pede`, o hover é `pede-regua` por cima do branco; sozinha, ela é translúcida e deixa ver a página.

**A Regra da Escala de Urgência.** Do mais quieto ao mais alto: registrada é só contorno tracejado, sem preenchimento; concluída é ficha baixa de tinta apagada; executando é ficha clara com bloco indicador cheio; pede você é ficha branca pura, com o bloco indicador invertido, deslocada para fora da baia.

**A Regra do Texto-3.** `texto-3` serve sobre fundo, baia, superficie e chat-claude. Numa superfície que clareia (passo aberto, cartão de limites), ele é redefinido para 0.67 dentro dela. Sobre ficha e chat-jean, use `texto-2`: ali `texto-3` fica abaixo de 4,5:1.

## Typography

**Display Font:** Barlow Condensed (com Arial Narrow, sans-serif)
**Body Font:** Barlow (com system-ui, sans-serif)
**Label/Mono Font:** JetBrains Mono (com ui-monospace, monospace)

**Character:** A condensada é a voz da ficha: títulos curtos, rótulos em caixa alta espaçada, a sigla do projeto, como o impresso de uma ficha de voo. A Barlow carrega a prosa da Arquiteta e dos documentos; a mono carrega tudo que é medido ou endereçado.

**A escala passa por `--tipo`.** Todo tamanho é `calc(<base>px * var(--tipo))`, com `--tipo` em 0.89 (pedido do Jean em 24/10): os valores abaixo são bases, e mudar esse número muda a tela toda. Os de 11px ou menos usam `max(var(--tipo-min), …)`, com piso de 9px.

### Hierarchy
- **Display** (600, 28px, 1.05): o título da atividade na ficha grande, com `text-wrap: balance`. Cai para 24px abaixo de 1100px e 22px abaixo de 860px.
- **Headline** (600, 20px, 1.2): títulos de seção e de gaveta.
- **Title** (600, 15px, 1.15, 0.01em): o nome da atividade dentro da ficha da baia, cortado em duas linhas. Títulos da gaveta e dos documentos usam a mesma família em 18–26px.
- **Body** (400, 15px, 1.45, números tabulares): prosa da frequência e da interface. Textos auxiliares descem para 14px e 13px.
- **Body-doc** (400, 15px, 1.6): o leitor de documentos da gaveta, com medida máxima de 72ch.
- **Label** (600, 11px, 0.18em, caixa alta): títulos de grupo da baia, cabeçalho da Linha de passos, seções da resposta no chat, quem fala em cada linha. Rótulos de campo (Tempo, Custo, Critérios) usam 10.5px a 0.16em.
- **Label-button** (600, 13px, 0.1em, caixa alta): botões do bloco de chamada; Documentos e Fechar usam a mesma voz em 15px e 12px.
- **Marca** (700, 17px, 0.2em): a palavra MIKOSHI no topo da baia.
- **Numeral** (mono 400, 19px): os valores de Tempo, Custo e Critérios na ficha grande.
- **Data** (mono 400, 11.5px): horas, durações, custos, slugs e contagens nas fichas, na rota e na frequência.
- **Code** (mono 400, 12.5px): código inline na prosa; blocos de código e o diff a 12px.

### Named Rules
**A Regra das Três Vozes.** Barlow Condensed para rótulos, títulos e fichas; Barlow para prosa; JetBrains Mono para tempo, dinheiro, slugs, código e diff. Um número medido nunca aparece em Barlow, e uma frase da Arquiteta nunca aparece em mono.

**A Regra do Tempo Escrito.** Duração sempre com unidade (`44 s`, `3 min 32 s`, `1 h 25 min`), para não se confundir com a hora do relógio (`19:33:27`). Dinheiro como `US$ 5,14`.

**A Regra da Caixa Alta Condensada.** Caixa alta com espaçamento (0.08em a 0.2em) só existe na Barlow Condensed e só em rótulos e botões; prosa e títulos ficam em caixa normal.

## Layout

Toda tela é a mesma estrutura em altura cheia: a **baia** à esquerda (312px, recolhível para 64px com as siglas), as **abas** do projeto no topo e a **tela dividida**: o chat na metade esquerda e o conteúdo na direita, com divisor arrastável. Na atividade, o conteúdo é a ficha da mesa com as ações e a Linha de passos.

A margem lateral é de 32px (24px abaixo de 1100px, 16px abaixo de 860px). O ritmo usa 4, 8, 10, 14, 18 e 22px. Abaixo de 1100px a tela dividida empilha. Abaixo de 860px vira uma coluna: a baia vira menu, e chat e conteúdo ficam em duas abas no pé da tela.

A largura útil do conteúdo depende do divisor, e não da janela. Por isso tela que precisa se reorganizar usa container query, como a Configuração (`container: cfg`), em vez de `@media`.

### Named Rules
**A Regra da Mesma Largura.** Na página do projeto, o cartão, os botões e as listas começam e terminam na mesma vertical.

**A Regra da Ordem do Relógio.** O histórico está sempre em ordem cronológica; uma linha nova entra no lugar do seu horário, nunca no topo.

**A Regra do Nascer Recolhido.** Os passos da Linha de passos nascem fechados, inclusive o que está em curso; só o Jean abre. O que está em curso ganha a marca e a rolagem.

**A Regra da Gaveta Chamada.** Documentos, Terminal e Banco só aparecem quando chamados: pelo botão, pela tecla D ou por "ver diff". A gaveta desliza da direita sobre a mesa, com véu; fecha com Esc, com o botão Fechar ou com clique no véu, e devolve o foco a quem a abriu. A exceção é um pedido aberto, que abre a gaveta no cartão.

## Elevation & Depth

A mesa é plana. A profundidade vem de degraus de luminosidade: fundo (0.155) abaixo da baia (0.18), da gaveta (0.19), da superfície (0.205) e da ficha baixa (0.25); acima disso, a ficha acesa (0.90) e o branco de chamada (0.99) saltam por contraste.

### Shadow Vocabulary
- **Fio de Luz** (`inset 0 1px 0 oklch(1 0 0 / 0.05)`): a borda de cima das superfícies da mesa (ficha, ficha grande, projeto, Nova atividade, blocos da Configuração).
- **Sombra de Resposta** (`0 8px 18px -12px oklch(0 0 0 / 0.9)`): só no hover da ficha e do cartão de projeto, junto com a régua mais clara.
- **Sombra da Gaveta** (`-28px 0 60px -24px oklch(0 0 0 / 0.9)`): na borda esquerda da gaveta aberta, junto com o véu a 50%.
- **Sombra da Mensagem** (`0 1px 2px oklch(0 0 0 / 0.25)`): a mensagem do chat.
- **Sombra do Cartão** (`0 12px 32px oklch(0 0 0 / 0.45), 0 2px 6px oklch(0 0 0 / 0.3)`): o cartão de limites do uso do plano, que flutua sobre o chat.
- **Anel da Caixa** (`0 0 0 3px oklch(1 0 0 / 0.05)`): o foco da caixa de escrever.

### Named Rules
**A Regra da Mesa Plana.** Em repouso, a mesa não tem sombra projetada: só o Fio de Luz. A Sombra de Resposta aparece no hover de quem é clicável. Um elemento que precisa se destacar sobe na escala de tom ou se inverte.

**A Regra do Deslocamento.** A ficha que pede o Jean é a única que sai do alinhamento da baia: desliza 14px para a direita (8px abaixo de 860px). O deslocamento é parte da urgência, e nenhum outro elemento o usa.

## Shapes

**A mesa tem quatro degraus de canto**, os mesmos do chat: 12px no cartão (bloco de chamada, ficha grande, Nova atividade, bloco da Configuração, janelas e menus flutuantes), 8px no bloco (ficha, cartão de projeto, opção, aviso), 6px no controle (botão, índice, campo) e 4px na etiqueta (selo, `tag`, código em linha). Marcadores pequenos ficam em 2px. Ficam retos só o que encosta na borda ou corre junto dela: gaveta, abas, a faixa da Régua na baia, linhas da Linha de passos e tabelas. O contorno tracejado é exclusivo da ficha registrada, do Novo projeto e da anotação do chat.

**No chat:** 12px na mensagem, no aviso, na caixa e no cartão de limites; 8px no bloco de código, na tabela e na ação recomendada; 6px nos controles; 4px no código em linha e no canto do lado de quem fala. A etiqueta de contexto e a barra de uso são pílulas. Pontos de status são círculos.

Destaque se faz com fio e tom em volta do bloco, nunca com barra colorida à esquerda.

## Components

### Ficha (baia)
Ficha de progresso de voo: a unidade do sistema.
- **Forma:** grade de três células (indicador de 44px, nome, números com mínimo de 80px), altura mínima de 60px, canto de 8px, régua de 1px em volta e entre as células.
- **Indicador:** sigla do projeto em Condensed 700 12px (LAB, CTE, DKT) e fases ok/total em mono 10px.
- **Estados:** a Regra da Escala de Urgência. Na ficha em execução, o indicador é o bloco cheio preto; na que pede você, o indicador inverte (preto sobre o branco de chamada) e a ficha se desloca para fora da baia.
- **Hover / atual:** hover clareia a régua e aparece a Sombra de Resposta; a ficha aberta ganha contorno de 2px na cor do texto, afastado 2px.
- **Grupos:** Esperam você, Em execução, Registradas, Concluídas, cada um com rótulo e contagem em mono.

### Ficha grande
A ficha da atividade aberta no topo da mesa, com a mesma gramática da ficha da baia em escala maior: indicador de 72px (sigla 700 20px, nome do projeto em mono), título em Display, estado e slug em mono, e três campos (Tempo, Custo, Critérios) com rótulo condensado e valor em Numeral. Segue a mesma Escala de Urgência, sem o deslocamento.

### Linha de passos
A coluna do que aconteceu, no lugar da antiga faixa AGORA e da rota de fases.
- **Topo:** o status da atividade (ponto de sinal, palavra, motivo, tempo) e a faixa branca Esperando você, que leva ao cartão.
- **Linha fechada:** etapa (SPEC, PLAN, DEV 1, QA) · agente · descrição · duração.
- **Linha aberta:** repositório, modelo, estado, tentativa e, à direita, TEMPO e CUSTO rotulados; depois teste, ver diff e os subitens.
- **Subitens:** recuados por um fio, agente · o quê · hora. Passos seguidos do mesmo agente viram "N passos". Só abre o que tem mais do que o título.
- **Movimento:** o quadradinho da etapa em curso pulsa; o estado também está em texto.

### Chat
- **Mensagens:** a do Claude à esquerda, a do Jean à direita, com copiar e hora ao passar o mouse. Seções `##` viram rótulos em `texto-3`.
- **Código:** bloco num poço, com rolagem própria alcançável pelo teclado e copiar fantasma; código em linha numa etiqueta.
- **Ação recomendada:** cartão âmbar; o marcador `acao` vira botão dentro dele.
- **Avisos do acompanhamento:** cartão de largura inteira com ponto no rótulo: âmbar pede, vermelho erro, tracejado anotado.
- **Caixa:** anexos, texto, Anexar e Enviar. No rodapé, à direita embaixo do Enviar, o anel do uso e o modelo; à esquerda, Parar quando há turno.

### Uso do plano
O anel mostra "Semanal · todos os modelos", âmbar em aviso e vermelho em crítico. Passar o mouse abre o cartão; o clique o deixa fixo. Sem dado, não aparece.

### Cartão do pedido (pergunta e gate)
O bloco branco da decisão, na gaveta. Mostra quem pede e o quê, um corpo compacto com "Ver completo" e o pé fixo com comentário e botões. Aprovar com comentário pede confirmação.
- **Forma:** grade de rótulo (104px, Condensed 700 em caixa alta, régua preta à direita) e corpo; abaixo de 1100px o rótulo sobe para cima do corpo.
- **Gate:** texto do plano, lista "Decidiu sem você" (marcadores de traço de 6px), campo de comentário e dois botões: Aprovar plano (principal) e Devolver com comentário (desabilitado até haver comentário).
- **Pergunta:** texto e uma fila de opções; a recomendada é o botão principal e leva a marca "recomendada" em mono.

### Buttons
- **Forma:** canto de 6px, régua de 1px na cor do texto corrente, Label-button em caixa alta.
- **Principal:** invertido dentro do bloco de chamada (preto com tinta branca pura); preenchimento de 10px 14px.
- **Secundário (no bloco de chamada):** transparente com contorno; hover pinta o fundo com a régua preta a 18%.
- **Ativo:** desce 1px. **Desabilitado:** opacidade 0.4, cursor proibido.
- **Botões da mesa (Documentos, Fechar, ver diff):** contorno linha-forte; hover inverte para fundo na cor do texto e tinta no grafite. O atalho de teclado aparece num `kbd` com contorno fino em mono 10px.

### Inputs / Fields
- **Comentário do gate:** fundo transparente sobre o branco de chamada, contorno `pede-contorno` (3,5:1), canto de 6px, Barlow 14px, altura mínima de 60px, redimensionável na vertical; placeholder em pede-tinta-2.
- **Foco:** o anel global de 2px na cor do texto, afastado 2px, igual em todo elemento focável.

### Navigation
- **Abas:** navegação entre telas, com `aria-current`. A atual ganha a régua superior clara; a de atividade mostra o ponto de status; o × fica ao lado do botão.
- **Índice da gaveta:** fila de botões em mono 12px com régua fina; o documento aberto inverte. Um grupo aberto (Fases, Dados, Prompts) mostra os itens numa faixa, por fase.

### Frequência (histórico)
O que aparece ao abrir um subitem da Linha de passos, e a base do chat.
- **Linha:** hora em mono, pistas (três trilhos de 1px com o sinal de quem fala), conteúdo com rótulo de quem fala em Label e a fala em Body. Marcos ficam em 600.
- **Passos de ferramenta:** recolhidos num `details`, com seta de duas réguas que gira ao abrir; dentro, nome e alvo em mono.
- **Separador de fase:** rótulo condensado em caixa alta seguido de régua até a borda, com tentativa e hora em mono.
- **Resultado de teste:** selo PASSOU invertido (fundo na cor do texto), FALHOU só contornado e riscado, em mono 10.5px.
- **Review:** contagem de achados (bloqueia, corrige, nit) em mono 500.
- **Pergunta no histórico:** contornada em linha-media, em texto-2, com a nota "aberta, responda acima" enquanto o bloco de chamada estiver aberto.
- **Boletim de conclusão:** caixa contornada em linha-media com o custo final em mono.
- **Chegada:** a linha nova entra com fade e subida de 8px (240ms) e um destaque único de marca-mais que se apaga em 1.6s. Não se repete.

### Gaveta de documentos
- **Forma:** painel fixo à direita, largura `min(900px, 62vw)` (88vw abaixo de 1100px, tela inteira abaixo de 860px), régua média à esquerda e a Sombra da Gaveta. É o único painel que fica reto: encosta na tela.
- **Movimento:** desliza de 100% para 0 em 300ms com `cubic-bezier(0.16, 1, 0.3, 1)`; o véu aparece junto. Com a gaveta aberta, a mesa fica inerte.
- **Conteúdo:** cabeçalho (Documentos + título da atividade em mono, botão Fechar com `Esc`), índice, e o leitor (markdown em Body-doc, tabelas com régua fina, citações com régua à esquerda). A troca de documento usa View Transition (sai em 120ms subindo, entra em 220ms descendo).
- **Diff:** mono 12px, nome do arquivo fixo no topo em Condensed sobre régua na cor do texto; linha acrescentada com fundo marca-mais e sinal +; linha removida riscada em texto-3 com sinal −; número de linha em texto-3, não selecionável.

### Movimento (comum a todos)
Três durações (150ms para cor e borda, 240ms para deslocamentos e view transitions, 300ms para a gaveta) e uma curva de saída, `cubic-bezier(0.16, 1, 0.3, 1)`. Trocar de atividade, filtrar fase e responder usam View Transition. Com `prefers-reduced-motion`, toda animação e transição é desligada; o estado continua dito em texto.

**A Regra do Pulso Pequeno.** Em laço, só pontos pequenos de status (trabalhando, esperando, mudando), e devagar. Texto, ficha e cartão nunca pulsam. Toda outra animação é resposta a uma mudança real (linha nova, troca de documento, gaveta chamada) e acontece uma vez.

## Do's and Don'ts

### Do:
- **Do** escrever cor nova como `oklch(L 0 0)`, escolhendo a luminosidade pela posição na Escala de Urgência; matiz, só os três sinais.
- **Do** reservar o branco puro (0.99) para o que espera o Jean.
- **Do** dizer estado com tom, contorno, tracejado, inversão e deslocamento, e sempre também em texto.
- **Do** escrever todo tamanho de fonte por `--tipo`.
- **Do** usar Barlow Condensed para rótulos, títulos e fichas, Barlow para prosa e JetBrains Mono para tempo, dinheiro, slugs, código e diff.
- **Do** escrever duração com unidade.
- **Do** rodar `npm run test:tela` depois de mexer na folha: ela é uma só, e uma regra pode vazar para outra tela. Mudança de propósito se aprova gerando a referência de novo e olhando a imagem.
- **Do** abrir a gaveta só quando chamada, fechar com Esc, botão ou véu, e devolver o foco.
- **Do** inserir linhas novas do histórico na posição do seu horário.

### Don't:
- **Don't** usar outro matiz além dos três sinais, nem deixar um sinal falar sozinho.
- **Don't** usar `pede-regua` como fundo fora de um fundo `pede`.
- **Don't** pintar de branco a cópia de uma pergunta no histórico; ela é contornada.
- **Don't** pôr sombra projetada em repouso na mesa; ela só responde ao hover de quem é clicável.
- **Don't** escrever raio solto: use um dos quatro degraus. Nem arredondar o que encosta na borda da tela.
- **Don't** deixar controle com contorno abaixo de 3:1, nem subir bloco que só mostra para a Régua Forte.
- **Don't** usar barra colorida grossa à esquerda de um bloco.
- **Don't** usar borda clara em volta da mensagem do chat.
- **Don't** abrir um passo sozinho, nem mostrar custo na linha fechada.
- **Don't** criar animação em laço fora dos pontos de status.
- **Don't** reordenar o histórico por fase, por tipo ou com o mais novo no topo.
- **Don't** usar `role="tab"` em quem navega entre telas ou tem o × junto: é `aria-current`.
