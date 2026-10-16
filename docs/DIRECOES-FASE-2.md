# Fase 2 — as três direções visuais

> Rodada de 2026-10-16. Três protótipos navegáveis da mesma tela (lista de atividades, workspace com fases, histórico ao vivo, documentos ao lado, ok do plano e resposta à pergunta), todos sobre os dados reais das fixtures. O Jean escolhe uma; ela vira o `DESIGN.md` e o front React da fase 3. Feito com o guia de design `impeccable` (contexto em `PRODUCT.md`, construção direto no código, sorteio de direção `c7d205d6`).

## Como abrir

```bash
npm run direcoes
```

Abre em `http://127.0.0.1:47841/`, com uma página que leva às três. A atividade em execução recebe eventos novos a cada ~2,6 s (o resto real da fase 4, tocado em sequência); responder à pergunta ou dar o ok do plano muda a tela como mudaria de verdade, sem escrever nada em lugar nenhum. `?sem-transicao` no endereço desliga animações (para capturas).

Os dados vêm de `docs/direcoes/dados.js`, gerado por `npm run direcoes:dados` com os mesmos módulos do servidor; `docs/direcoes/modelo.js` normaliza o histórico em linhas legíveis (quem falou, em que fase, que marco), e o front React vai herdar essa normalização.

## As três

### Strips — a direção sorteada
Cada atividade é uma ficha de progresso de voo numa baia de controle de tráfego aéreo, e o Jean é o controlador. Baia grafite com grade de régua; fichas de papel na cor de estoque do estado (azul executando, âmbar pedindo você, cinza concluída); a ficha que pede o Jean fica **armada**, deslocada para fora da baia, como um controlador faz para lembrar de uma ficha. Abrir uma atividade puxa a ficha para o topo da mesa (a transição liga a ficha da lista ao cabeçalho). Abaixo: a faixa AGORA, a rota de fases em células com o tempo de cada uma à direita e o TOTAL no fim, a frequência (o histórico) com três pistas finas marcando quem fala, e a pasta de documentos à direita. Barlow Condensed, Barlow, JetBrains Mono nos números.
- **Elevações aceitas de desafiantes recusados:** do cartão de fita cassete, o tempo de cada fase alinhado à direita somando no total; do espécime de grade de Crouwel, a grade de régua visível na baia; da notação de dança Labanotation, as pistas paralelas por ator no histórico.
- **Risco honesto:** a metáfora de aviação pede uma linha de aprendizado (ficha armada, baia); a cor de estoque precisa ficar estável para virar leitura de canto de olho.

### Referência — desafiante competitivo
A atividade é uma página de referência impressa: o histórico e o documento correm em duas colunas em volta de um trilho central de fases, como uma edição de margem larga. Osso, tinta de ferro e uma única rubrica vermelhão; tudo é fio de um pixel, sem raio. As chaves das fases no trilho se alinham sozinhas ao começo de cada fase no histórico (um "motor de régua" redesenha os fios ao redimensionar); clicar numa chave abre o diff da fase na coluna do documento e desenha um colchete na faixa da fase. A lista de atividades fica na margem, com chaves A, B, C. Decisões são caixas de fio com detentes quadrados. Source Serif 4 com versaletes, Source Code Pro só no código.
- **Por que é competitiva:** é a melhor das três para a sessão de leitura (SPEC, plano e diff lado a lado com a história), e a mais calma no segundo monitor.
- **Risco honesto:** clara e serifada, ela é a mais distante de "tecnológico" no sentido comum; e o histórico denso numa coluna estreita alonga a rolagem.

### Console — a minha escolha, fora do sorteio
A Mikoshi é o console de um diretor de voo: as fases são uma enquete de GO em lâmpadas de legenda (verde quando passou, branca acesa na fase em curso, apagada quando pendente), o histórico é uma alça de voz, e o ok do plano é literalmente GO / NO-GO. Pintura de console verde-acinzentada em tom médio, vidros de CRT azul-ardósia com texto fósforo; as lâmpadas acendem por preenchimento, nunca por brilho. Assinatura: as chaves de alça (Arquiteta, Executor, Revisor) escolhem quem você está ouvindo no histórico. Archivo com eixo de largura, Martian Mono nos vidros.
- **Por que está aqui:** era a primeira da minha lista (fases, enquete de GO e alça de voz batem com o método da Arquiteta quase termo a termo).
- **Risco honesto:** é a mais familiar das três (painel de controle é um caminho comum para ferramentas de agente) e a mais carregada de material; precisa de disciplina para não virar fantasia.

### O que ficou fora da mão
- **Painel de partidas split-flap** (desafiante competitivo): fica na reserva do próximo sorteio; caía na mesma família de transporte da Strips.
- **O padrão da categoria** (escala neutra com um acento, estilo Linear/Vercel): a saída permanente, se nenhuma das três servir.

## Segunda rodada: a Strips em escala de cinza (2026-10-16)

O Jean escolheu a **Strips** e pediu outras duas versões dela com três mudanças: mais minimalista, preto no branco ou escala de cinza, e a pasta de documentos virando um botão que abre uma gaveta lateral sobre a tela. A Strips original fica como está (`strips.html`).

As duas versões compartilham `strips-cinza.css` e `strips-cinza.js`; só o tema muda (`data-tema` no `<html>`).

- **Strips Mono** (`strips-mono.html`): fundo grafite quase preto, escala de cinza pura (croma zero).
- **Strips Papel** (`strips-papel.html`): preto no branco, folha branca e fichas de fio fino.

**Sem cor, o estado da ficha vira tom, contorno e inversão**, nesta ordem de urgência:

| Estado | Mono | Papel |
|---|---|---|
| Registrada | contorno tracejado, sem preenchimento | contorno tracejado, sem preenchimento |
| Concluída | ficha baixa, tinta apagada | ficha branca de fio fino, tinta cinza |
| Executando | ficha clara, bloco indicador preto | ficha branca, bloco indicador preto |
| Pede você | branca pura, armada para fora da baia | invertida em preto, armada para fora da baia |

No histórico, as três pistas de quem fala passam a se distinguir por forma (quadrado cheio para a Arquiteta, vazado para o Executor, losango para o Revisor). O teste que passou é um selo invertido; o que falhou, um selo riscado. No diff, a linha acrescentada ganha um fundo levíssimo e a removida fica riscada.

**A gaveta:** sem coluna fixa à direita, a mesa ganha a largura toda. O botão **Documentos** fica ao lado da ficha grande, com a contagem de arquivos. A gaveta desliza da direita sobre a tela com um véu atrás; abre também pela tecla **D** e ao clicar numa fase (já no diff dela). Fecha por Esc, pelo botão ou clicando no véu, e o foco volta para quem abriu.

**Mais minimalista:** sem grade de régua na baia, sem sombras nas fichas, menos fios. O AGORA virou uma faixa entre dois fios em vez de uma caixa, e a rota de fases é uma régua aberta em vez de um painel.

**Verificado:** as duas em 1680×1000 e 1024×768, com a atividade executando, a pergunta, o ok do plano, a gaveta pelo botão, pela fase e pela tecla D, e o Esc. Defeito achado e corrigido na rodada: a linha da pergunta no histórico ficava com texto da cor do fundo invertido. Detector de design: nenhum achado.

## A escolha

**Strips Mono**, decidido pelo Jean em 2026-10-16. É a direção que vira o `DESIGN.md` e o front React da fase 3. As outras ficam em `docs/direcoes/` como registro da rodada.

## O que vem depois da escolha

1. A direção escolhida passa pela revisão final do guia (`impeccable`, finish reviewer) e vira `DESIGN.md` com os tokens.
2. A fase 3 do `PLANO-V1.md` constrói o front React nela, sobre a API da fase 1.
3. A resposta ao gate e à pergunta continua sendo a da fase 5: escrever `.resposta.json`.

## Verificação feita

- As três em 1680×1000 e 1024×768 (tablet), com a atividade executando, com a pergunta aberta e com o ok do plano; navegação entre atividades e fases; pasta de documentos com markdown e diff.
- Detector de design do guia: nenhum achado nas três (depois de trocar o brilho colorido das lâmpadas do Console por gradiente de preenchimento). O detector rodou em modo degradado, por regex, então é um piso, não um aval.
- **Achado de ambiente:** com o painel do navegador oculto, uma View Transition fica presa na foto antiga; a primeira renderização agora é direta e aba invisível não anima.

## Revisão final e DESIGN.md (2026-10-16)

A Strips Mono passou pela revisão final do guia, feita por um agente separado, sem o histórico da conversa, sobre capturas em 1680×1000, 1024×768, 375×812 e com a gaveta aberta.

- **Primeira rodada:** `fix`, com oito correções. Todas foram aplicadas: o AGORA sempre presente, compacto acima da pergunta; a gaveta só quando chamada (Documentos, D ou "ver diff"), mais larga; o tablet com o cabeçalho numa linha; branco puro só no que se aciona; nenhuma animação em laço além do ponto do AGORA; sem sobretítulo na gaveta; o histórico sempre em ordem de hora; os cortes do celular. De quebra, a ficha passou a viajar de baia quando a atividade muda de grupo.
- **Segunda rodada (veredito):** sete resolvidas e uma parcial. Duas regressões das correções (nomes cortados no tablet e o relógio do AGORA sem rótulo no celular) foram desfeitas em seguida.
- **Aberto, decisão do Jean:** no tablet 1024×768, com uma pergunta aberta, o histórico fica com cerca de um quarto da altura (AGORA, pergunta e rota ocupam o resto).

O `DESIGN.md` da raiz foi escrito depois, por um agente documentador separado, a partir do código construído (`.impeccable/design.json` é o espelho legível por máquina). Ele registra só o tema Mono.
