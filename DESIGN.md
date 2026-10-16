---
name: Mikoshi
description: A janela para o método da Arquiteta, em fichas de progresso de voo sem cor sobre grafite.
colors:
  fundo: "oklch(0.155 0 0)"
  baia: "oklch(0.18 0 0)"
  gaveta: "oklch(0.19 0 0)"
  superficie: "oklch(0.205 0 0)"
  linha: "oklch(0.27 0 0)"
  linha-forte: "oklch(0.38 0 0)"
  tracejado: "oklch(0.44 0 0)"
  texto: "oklch(0.95 0 0)"
  texto-2: "oklch(0.76 0 0)"
  texto-3: "oklch(0.60 0 0)"
  ficha: "oklch(0.25 0 0)"
  ficha-tinta: "oklch(0.86 0 0)"
  ficha-tinta-2: "oklch(0.64 0 0)"
  ficha-regua: "oklch(1 0 0 / 0.09)"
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
  pede-acao: "oklch(0.10 0 0)"
  pede-acao-tinta: "oklch(0.99 0 0)"
  marca-mais: "oklch(1 0 0 / 0.07)"
  veu: "oklch(0 0 0 / 0.5)"
  selecao: "oklch(0.90 0 0)"
  selecao-tinta: "oklch(0.12 0 0)"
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
  numeral-agora:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: "26px"
    fontWeight: 400
    lineHeight: 1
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
    rounded: "{rounded.none}"
    padding: "8px 10px"
    height: "60px"
  ficha-executando:
    backgroundColor: "{colors.vivo}"
    textColor: "{colors.vivo-tinta}"
    typography: "{typography.title}"
    rounded: "{rounded.none}"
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
    rounded: "{rounded.none}"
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
    rounded: "{rounded.none}"
    padding: "8px 10px"
    height: "60px"
  ficha-grande:
    backgroundColor: "{colors.vivo}"
    textColor: "{colors.vivo-tinta}"
    typography: "{typography.display}"
    rounded: "{rounded.none}"
    padding: "14px 18px"
  agora:
    backgroundColor: "transparent"
    textColor: "{colors.texto}"
    typography: "{typography.headline}"
    padding: "14px 0"
  agora-compacta:
    backgroundColor: "transparent"
    textColor: "{colors.texto}"
    padding: "8px 0"
  pedido:
    backgroundColor: "{colors.pede}"
    textColor: "{colors.pede-tinta}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "16px 18px"
  botao-principal:
    backgroundColor: "{colors.pede-acao}"
    textColor: "{colors.pede-acao-tinta}"
    typography: "{typography.label-button}"
    rounded: "{rounded.none}"
    padding: "10px 14px"
  botao:
    backgroundColor: "transparent"
    textColor: "{colors.pede-tinta}"
    typography: "{typography.label-button}"
    rounded: "{rounded.none}"
    padding: "10px 14px"
  comentario:
    backgroundColor: "transparent"
    textColor: "{colors.pede-tinta}"
    rounded: "{rounded.none}"
    padding: "8px 10px"
    height: "60px"
  chamar-pasta:
    backgroundColor: "transparent"
    textColor: "{colors.texto}"
    rounded: "{rounded.none}"
    padding: "0 18px"
    width: "132px"
  chamar-pasta-hover:
    backgroundColor: "{colors.texto}"
    textColor: "{colors.fundo}"
  fixo:
    backgroundColor: "transparent"
    textColor: "{colors.texto}"
    rounded: "{rounded.none}"
    padding: "10px 12px 12px"
    width: "124px"
  fixo-ativo:
    backgroundColor: "{colors.texto}"
    textColor: "{colors.fundo}"
  indice-item:
    backgroundColor: "transparent"
    textColor: "{colors.texto-2}"
    rounded: "{rounded.none}"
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

A Mikoshi é a mesa de um controlador de tráfego aéreo, só que os voos são as atividades da Arquiteta. Cada atividade é uma ficha de progresso de voo numa baia à esquerda; a atividade aberta vira uma ficha grande no topo da mesa; abaixo dela, a faixa AGORA diz o que está acontecendo neste instante, a rota de fases mostra os fixos do plano, e a frequência (o histórico) corre como uma escuta de rádio até o fim da tela. O vocabulário do código é o da mesa: baia, ficha, rota, fixo, frequência, gaveta.

Não existe cor. Todo estado se diz em tom, contorno e inversão sobre uma escala de cinza pura em OKLCH (croma 0), num fundo grafite quase preto. A urgência sobe do contorno tracejado (registrada) à ficha baixa e apagada (concluída), à ficha clara com bloco indicador preto (executando), até a única coisa branca pura da tela: a ficha que pede o Jean, deslocada para fora da baia. A densidade é de instrumento, não de painel: linhas finas de 1px, zero cantos arredondados, nenhum card flutuando, números em mono tabular.

A tela fica aberta o dia inteiro num segundo monitor, então a mesa é calma por padrão: o único movimento em laço é o pulso lento do ponto do AGORA; o resto só se move quando algo mudou. Os documentos não ocupam coluna fixa: ficam numa gaveta que desliza sobre a mesa quando chamada. O sistema recusa o painel de cards com sidebar e a coluna fixa de documentos.

A folha de estilos também carrega um tema claro "papel" (`data-tema="papel"`), de uma variação que não foi escolhida; ele não faz parte deste sistema.

**Key Characteristics:**
- Escala de cinza pura (croma 0) em OKLCH; o estado é tom, contorno e inversão.
- Branco puro só para o que espera o Jean.
- Fichas retangulares de cantos vivos, divididas por réguas de 1px.
- Três vozes tipográficas: Barlow Condensed (rótulos, títulos, fichas), Barlow (prosa), JetBrains Mono (tempo, dinheiro, slugs, código, diff).
- Mesa plana; a única sombra é a da gaveta.
- Um só movimento em laço (o ponto do AGORA); destaque único quando chega linha nova.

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
- **Ficha Baixa** (ficha, ficha-tinta, ficha-tinta-2, ficha-regua): a ficha concluída; fundo pouco acima da baia, tinta apagada, régua de branco a 9%.
- **Régua** (linha): divisórias de 1px entre seções, fixos da rota, pistas da frequência.
- **Régua Forte** (linha-forte): contorno de botões secundários na mesa (Documentos, Fechar, ver diff), da pergunta já aberta copiada na frequência, do boletim de conclusão, e hover de ficha.
- **Tracejado** (tracejado): o contorno tracejado da ficha registrada.
- **Tinta** (texto, texto-2, texto-3): texto principal, secundário e terciário (horas, rótulos de grupo, metadados) sobre o grafite.
- **Marca de Acréscimo** (marca-mais): branco a 7%, para hover de fixo, a linha que entrou no diff e o destaque único da linha nova na frequência.
- **Véu** (veu): preto a 50% atrás da gaveta aberta.
- **Seleção** (selecao, selecao-tinta): seleção de texto, cinza claro com tinta escura.

### Named Rules
**A Regra do Croma Zero.** Toda cor do sistema é `oklch(L 0 0)`, com ou sem alfa. Nenhum matiz entra, nem para sucesso, erro, diff ou seleção; se um estado precisa de cor para ser lido, ele está mal desenhado.

**A Regra do Branco que Age.** O branco puro (pede, pede-acao-tinta) pertence só ao que espera uma ação do Jean: a ficha que pede você, o bloco de pergunta ou gate e o botão principal dentro dele. A cópia de uma pergunta aberta no histórico é contornada (linha-forte), nunca branca.

**A Regra da Escala de Urgência.** Do mais quieto ao mais alto: registrada é só contorno tracejado, sem preenchimento; concluída é ficha baixa de tinta apagada; executando é ficha clara com bloco indicador cheio; pede você é ficha branca pura, com o bloco indicador invertido, deslocada para fora da baia. Nenhum outro recurso (cor, ícone, selo colorido) entra nessa escala.

## Typography

**Display Font:** Barlow Condensed (com Arial Narrow, sans-serif)
**Body Font:** Barlow (com system-ui, sans-serif)
**Label/Mono Font:** JetBrains Mono (com ui-monospace, monospace)

**Character:** A condensada é a voz da ficha: títulos curtos, rótulos em caixa alta espaçada, a sigla do projeto, como o impresso de uma ficha de voo. A Barlow carrega a prosa da Arquiteta e dos documentos; a mono carrega tudo que é medido ou endereçado.

### Hierarchy
- **Display** (600, 28px, 1.05): o título da atividade na ficha grande, com `text-wrap: balance`. Cai para 24px abaixo de 1100px e 22px abaixo de 860px.
- **Headline** (600, 20px, 1.2): o que está acontecendo AGORA (fase e nome), e o número do fixo na rota (700). Na faixa compacta, 16px.
- **Title** (600, 15px, 1.15, 0.01em): o nome da atividade dentro da ficha da baia, cortado em duas linhas. Títulos da gaveta e dos documentos usam a mesma família em 18–26px.
- **Body** (400, 15px, 1.45, números tabulares): prosa da frequência e da interface. Textos auxiliares descem para 14px e 13px.
- **Body-doc** (400, 15px, 1.6): o leitor de documentos da gaveta, com medida máxima de 72ch.
- **Label** (600, 11px, 0.18em, caixa alta): títulos de grupo da baia, rótulo AGORA, cabeçalho da frequência, quem fala em cada linha. Rótulos de campo (Tempo, Custo, Critérios) usam 10.5px a 0.16em.
- **Label-button** (600, 13px, 0.1em, caixa alta): botões do bloco de chamada; Documentos e Fechar usam a mesma voz em 15px e 12px.
- **Marca** (700, 17px, 0.2em): a palavra MIKOSHI no topo da baia.
- **Numeral-agora** (mono 400, 26px): o relógio da fase em curso na faixa AGORA (18px na compacta).
- **Numeral** (mono 400, 19px): os valores de Tempo, Custo e Critérios na ficha grande.
- **Data** (mono 400, 11.5px): horas, durações, custos, slugs e contagens nas fichas, na rota e na frequência.
- **Code** (mono 400, 12.5px): código inline na prosa; blocos de código e o diff a 12px.

### Named Rules
**A Regra das Três Vozes.** Barlow Condensed para rótulos, títulos e fichas; Barlow para prosa; JetBrains Mono para tempo, dinheiro, slugs, código e diff. Um número medido nunca aparece em Barlow, e uma frase da Arquiteta nunca aparece em mono.

**A Regra da Caixa Alta Condensada.** Caixa alta com espaçamento (0.08em a 0.2em) só existe na Barlow Condensed e só em rótulos e botões; prosa e títulos ficam em caixa normal.

## Layout

A mesa é uma grade de duas colunas em altura de tela cheia: a baia de fichas à esquerda (312px; 276px abaixo de 1180px) e a mesa de trabalho fluida à direita. Não há terceira coluna. A mesa empilha, de cima para baixo: o cabeçalho (ficha grande + botão Documentos ao lado), o foco (faixa AGORA e, quando houver, o bloco de chamada), a rota de fases em faixa horizontal rolável, o cabeçalho da frequência e a frequência, que ocupa todo o resto da altura e rola sozinha.

O respiro lateral da mesa é de 32px (24px abaixo de 1100px, 16px abaixo de 860px). O ritmo vertical entre blocos usa 14px, 18px e 22px; dentro das fichas, 8px a 18px. A frequência é uma grade de três colunas (hora 68px, pistas 46px, conteúdo), com conteúdo até 1180px. Abaixo de 860px a mesa vira uma coluna só: a baia sobe para o topo com no máximo 46% da altura, e a página passa a rolar inteira.

### Named Rules
**A Regra do Agora Sempre Presente.** Enquanto uma atividade executa, a faixa AGORA está na tela. Quando há pergunta ou gate aberto, ela encolhe para a versão compacta logo acima do bloco de chamada, mas não some.

**A Regra da Ordem do Relógio.** A frequência está sempre em ordem cronológica; uma linha nova entra no lugar do seu horário, nunca no topo. Clicar numa fase da rota só filtra a frequência para aquela fase (e clicar de novo, ou em "ver tudo", desfaz); não reordena nem abre nada.

**A Regra da Gaveta Chamada.** Os documentos só aparecem quando chamados: pelo botão Documentos, pela tecla D ou por "ver diff" numa fase. A gaveta desliza da direita sobre a mesa, com véu; fecha com Esc, com o botão Fechar ou com clique no véu, e devolve o foco a quem a abriu.

## Elevation & Depth

A mesa é plana. A profundidade vem de degraus de luminosidade, não de sombra: fundo (0.155) abaixo da baia (0.18), da gaveta (0.19), da superfície (0.205) e da ficha baixa (0.25); acima disso, a ficha acesa (0.90) e o branco de chamada (0.99) saltam por contraste, não por altura. A única sombra do sistema é a da gaveta, que precisa se descolar da mesa que ela cobre.

### Shadow Vocabulary
- **Sombra da Gaveta** (`box-shadow: -28px 0 60px -24px oklch(0 0 0 / 0.9)`): só na borda esquerda da gaveta aberta, junto com o véu a 50%.

### Named Rules
**A Regra da Mesa Plana.** Fichas, faixas, blocos e botões não têm sombra. Um elemento que precisa se destacar sobe na escala de tom ou se inverte; nunca ganha sombra.

**A Regra do Deslocamento.** A ficha que pede o Jean é a única que sai do alinhamento da baia: desliza 14px para a direita (8px abaixo de 860px). O deslocamento é parte da urgência, não decoração, e nenhum outro elemento o usa.

## Shapes

Tudo é retângulo de canto vivo (0px). As formas são as de um impresso técnico: réguas de 1px dividem as células de uma ficha (indicador, nome, números), as seções da mesa e os fixos da rota; a faixa AGORA abre com uma régua superior na cor do texto, mais forte que as outras. O contorno tracejado é exclusivo da ficha registrada. Os pequenos sinais também são geométricos: o ponto do AGORA é um quadrado de 7px; as fases na ficha da baia são retângulos de 10×4px (cheio quando ok ou em curso, só contorno quando pendentes); nas pistas da frequência, a Arquiteta é um quadrado cheio, o executor um quadrado contornado e o revisor um losango contornado (quadrado girado 45°). A fase em curso na rota é marcada por uma régua inferior de 2px.

## Components

### Ficha (baia)
Ficha de progresso de voo: a unidade do sistema.
- **Forma:** grade de três células (indicador de 44px, nome, números com mínimo de 80px), altura mínima de 60px, cantos vivos, régua de 1px em volta e entre as células.
- **Indicador:** sigla do projeto em Condensed 700 12px (LAB, CTE, DKT) e fases ok/total em mono 10px.
- **Estados:** a Regra da Escala de Urgência. Na ficha em execução, o indicador é o bloco cheio preto; na que pede você, o indicador inverte (preto sobre o branco de chamada) e a ficha se desloca para fora da baia.
- **Hover / atual:** hover só troca a régua para linha-forte; a ficha aberta ganha contorno de 2px na cor do texto, afastado 2px.
- **Grupos:** Esperam você, Em execução, Registradas, Concluídas, cada um com rótulo e contagem em mono.

### Ficha grande
A ficha da atividade aberta no topo da mesa, com a mesma gramática da ficha da baia em escala maior: indicador de 72px (sigla 700 20px, nome do projeto em mono), título em Display, estado e slug em mono, e três campos (Tempo, Custo, Critérios) com rótulo condensado e valor em Numeral. Segue a mesma Escala de Urgência, sem o deslocamento.

### Faixa AGORA
- **Forma:** grade de três colunas (rótulo 104px, o que está acontecendo, relógio), régua superior na cor do texto e régua inferior fina.
- **Conteúdo:** "Fase N · nome" em Headline; abaixo, o último passo (quem fez e o alvo em código), numa linha cortada com reticências; à direita, o relógio da fase em Numeral-agora.
- **Compacta:** quando há pergunta ou gate, a faixa encolhe (preenchimento de 8px, título 16px em linha com o passo, relógio 18px) e fica logo acima do bloco de chamada.
- **Movimento:** o ponto quadrado pulsa (opacidade até 0.3, 2.4s, ease-in-out, em laço). É o único laço do sistema. O conteúdo é `aria-live="polite"`, então o estado existe em texto, não só no pulso.

### Bloco de chamada (pergunta e gate)
O único bloco branco puro da mesa.
- **Forma:** grade de rótulo (104px, Condensed 700 em caixa alta, régua preta à direita) e corpo; abaixo de 1100px o rótulo sobe para cima do corpo.
- **Gate:** texto do plano, lista "Decidiu sem você" (marcadores de traço de 6px), campo de comentário e dois botões: Aprovar plano (principal) e Devolver com comentário (desabilitado até haver comentário).
- **Pergunta:** texto e uma fila de opções; a recomendada é o botão principal e leva a marca "recomendada" em mono.

### Buttons
- **Forma:** cantos vivos (0px), régua de 1px na cor do texto corrente, Label-button em caixa alta.
- **Principal:** invertido dentro do bloco de chamada (preto com tinta branca pura); preenchimento de 10px 14px.
- **Secundário (no bloco de chamada):** transparente com contorno; hover pinta o fundo com a régua preta a 18%.
- **Ativo:** desce 1px. **Desabilitado:** opacidade 0.4, cursor proibido.
- **Botões da mesa (Documentos, Fechar, ver diff):** contorno linha-forte; hover inverte para fundo na cor do texto e tinta no grafite. O atalho de teclado aparece num `kbd` com contorno fino em mono 10px.

### Inputs / Fields
- **Comentário do gate:** fundo transparente sobre o branco de chamada, régua preta a 18%, Barlow 14px, altura mínima de 60px, redimensionável na vertical; placeholder em pede-tinta-2.
- **Foco:** o anel global de 2px na cor do texto, afastado 2px, igual em todo elemento focável.

### Navigation
- **Rota de fases:** faixa horizontal rolável entre duas réguas; cada fixo tem no mínimo 124px, com número em Condensed 700 20px, nome em Barlow 13px (duas linhas), estado e duração em mono. Tags de tentativa (T2) e de fase acrescentada (+) são caixinhas contornadas em mono 10px. A fase em curso leva régua inferior de 2px; a fase pendente fica em texto-3; a fase filtrada inverte (fundo na cor do texto). Um fixo "Total" fecha a faixa. "ver diff" é um botão pequeno dentro do fixo.
- **Índice da gaveta:** fila de botões em mono 12px com régua fina; o documento aberto inverte.

### Frequência (histórico)
A escuta da atividade, "como o chat".
- **Linha:** hora em mono, pistas (três trilhos de 1px com o sinal de quem fala), conteúdo com rótulo de quem fala em Label e a fala em Body. Marcos ficam em 600.
- **Passos de ferramenta:** recolhidos num `details`, com seta de duas réguas que gira ao abrir; dentro, nome e alvo em mono.
- **Separador de fase:** rótulo condensado em caixa alta seguido de régua até a borda, com tentativa e hora em mono.
- **Resultado de teste:** selo PASSOU invertido (fundo na cor do texto), FALHOU só contornado e riscado, em mono 10.5px.
- **Review:** contagem de achados (bloqueia, corrige, nit) em mono 500.
- **Pergunta no histórico:** contornada em linha-forte, em texto-2, com a nota "aberta, responda acima" enquanto o bloco de chamada estiver aberto.
- **Boletim de conclusão:** caixa contornada em linha-forte com o custo final em mono.
- **Chegada:** a linha nova entra com fade e subida de 8px (240ms) e um destaque único de marca-mais que se apaga em 1.6s. Não se repete.

### Gaveta de documentos
- **Forma:** painel fixo à direita, largura `min(900px, 62vw)` (88vw abaixo de 1100px, tela inteira abaixo de 860px), régua forte à esquerda e a Sombra da Gaveta.
- **Movimento:** desliza de 100% para 0 em 300ms com `cubic-bezier(0.16, 1, 0.3, 1)`; o véu aparece junto. Com a gaveta aberta, a mesa fica inerte.
- **Conteúdo:** cabeçalho (Documentos + título da atividade em mono, botão Fechar com `Esc`), índice, e o leitor (markdown em Body-doc, tabelas com régua fina, citações com régua à esquerda). A troca de documento usa View Transition (sai em 120ms subindo, entra em 220ms descendo).
- **Diff:** mono 12px, nome do arquivo fixo no topo em Condensed sobre régua na cor do texto; linha acrescentada com fundo marca-mais e sinal +; linha removida riscada em texto-3 com sinal −; número de linha em texto-3, não selecionável.

### Movimento (comum a todos)
Três durações (150ms para cor e borda, 240ms para deslocamentos e view transitions, 300ms para a gaveta) e uma curva de saída, `cubic-bezier(0.16, 1, 0.3, 1)`. Trocar de atividade, filtrar fase e responder usam View Transition. Com `prefers-reduced-motion`, toda animação e transição é desligada; o estado continua dito em texto.

**A Regra do Pulso Único.** Só o ponto do AGORA se move em laço. Toda outra animação é resposta a uma mudança real (linha nova, troca de documento, gaveta chamada) e acontece uma vez.

## Do's and Don'ts

### Do:
- **Do** escrever toda cor nova como `oklch(L 0 0)`, escolhendo a luminosidade pela posição na Escala de Urgência.
- **Do** reservar o branco puro (0.99) para a ficha que pede você, o bloco de pergunta ou gate e o botão principal dentro dele.
- **Do** dizer estado com tom, contorno, tracejado, inversão e deslocamento, e sempre também em texto.
- **Do** dividir fichas e seções com réguas de 1px e manter todos os cantos em 0px.
- **Do** usar Barlow Condensed para rótulos, títulos e fichas, Barlow para prosa e JetBrains Mono para tempo, dinheiro, slugs, código e diff.
- **Do** manter a faixa AGORA na tela enquanto a atividade executa, compacta acima do bloco de chamada quando houver um.
- **Do** abrir a gaveta só quando chamada (botão, D, ver diff), fechar com Esc, botão ou véu, e devolver o foco.
- **Do** inserir linhas novas da frequência na posição do seu horário.

### Don't:
- **Don't** usar matiz nenhum: nem verde para passou, nem vermelho para falhou ou para linha removida no diff.
- **Don't** pintar de branco a cópia de uma pergunta no histórico; ela é contornada.
- **Don't** pôr sombra em ficha, faixa, bloco ou botão; a única sombra é a da gaveta.
- **Don't** criar animação em laço além do pulso do ponto do AGORA.
- **Don't** abrir a gaveta sozinha nem ao clicar numa fase; clicar numa fase só filtra a frequência.
- **Don't** reordenar a frequência por fase, por tipo ou com o mais novo no topo.
- **Don't** voltar ao painel de cards com sidebar nem fixar uma coluna de documentos ao lado da mesa.
- **Don't** arredondar cantos.
