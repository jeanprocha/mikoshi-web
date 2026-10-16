# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React + TypeScript no front (decidido em 2026-10-16, `mikoshi/docs/V2-DECISOES.md` item 8); servidor Node 22 sem framework na VPS, já construído em `servidor/`. As direções visuais da fase 2 são protótipos em HTML estático, antes do front React.

## Users

**Jean**, usuário único, desenvolvedor, fala português brasileiro. Usa a plataforma de três jeitos, todos confirmados por ele em 2026-10-16:

- **Segundo monitor, aberta o tempo todo**, ao lado do que ele está fazendo, olhada de canto de olho enquanto a Arquiteta trabalha.
- **Sessão de leitura**: senta para ler uma atividade inteira (SPEC, plano, diffs, review, histórico) com calma.
- **Tablet ao lado**, mais para acompanhar do que para ler código.

## Product Purpose

Tornar visual tudo o que a **Arquiteta** faz. A Arquiteta é um agente de IA que roda numa VPS e executa atividades de programação nos projetos do Jean seguindo um método fixo: pedido → SPEC → plano → gate (o ok do Jean) → fases executadas pelo Claude Code, cada uma com teste → review → consolidação → conclusão. Na v1 ela foi "super autônoma" e o Jean ficou sem enxergar o trabalho; esta plataforma existe para ele **ver e acompanhar** a atividade.

Sucesso: com a tela aberta no segundo monitor, o Jean sabe a qualquer momento o que a Arquiteta está fazendo agora, e quando ela precisa dele, decide ali mesmo.

## Positioning

Não é um chat com um agente nem um painel de CI. É a janela para o método de uma Arquiteta específica: as fases são as dela, os documentos são os que ela escreve (SPEC, PLAN, REVIEW, histórico, juízo), o histórico é o JSONL que a ponte dela grava, e as duas únicas ações (aprovar o plano, responder a uma pergunta) escrevem no mesmo arquivo que ela lê.

## Operating Context

- **O que mais importa ao abrir uma atividade:** o que ela está fazendo agora: a fase em curso e o último passo, ao vivo (resposta do Jean, 2026-10-16).
- Estrutura pedida pelo Jean: lista de atividades à esquerda; ao abrir, o workspace da atividade com as fases navegáveis, o andamento acompanhado como um histórico "como o chat", e os documentos numa dock lateral.
- Atividade típica: 3 a 7 fases (até 15 na maior medida), 10 a 30 minutos, centenas de eventos no histórico (675 linhas numa atividade de 16 minutos), custo de US$ 2 a 6.
- Estados da atividade: registrada, spec, aguardando-ok, executando, concluida, cancelada. Fase: pendente, em-curso, ok, com tentativas (uma fase pode ser refeita) e fases acrescentadas depois do plano.
- Projetos atuais: laboratorio (brinquedo de testes), ctrle2 (pessoal, deploy autônomo), dkt (trabalho, regras estritas).
- Acesso por túnel SSH à VPS até haver domínio; desktop primeiro, tablet e Android depois.

## Capabilities and Constraints

- Esta versão: **acompanhar + decidir**. Lista, workspace, fases, histórico ao vivo (SSE), dock de documentos (markdown, diff, JSON), aprovar ou reprovar o gate com comentário, responder pergunta com opções e recomendação.
- Fora desta versão: criar atividade, mandar recado, assumir a fase no terminal, login.
- A Arquiteta não muda; a plataforma só lê as pastas dela e escreve `.resposta.json`.
- Terminologia fixa: Arquiteta, atividade, fase, SPEC, PLAN, gate (o ok do plano), review, achado (`bloqueia`, `corrige`, `nit`), backlog, juiz.

## Brand Commitments

- **Nome:** Mikoshi.
- **Português brasileiro sempre**: interface, rótulos, mensagens. O único compromisso que o Jean classificou como inviolável.
- O visual é **novo, do zero**: o `DESIGN.md` da v1 (painel de máquina, Rajdhani, Share Tech Mono) não é herdado (decisão de 2026-10-16). O Jean pediu algo "bem minimalista, tecnológico, com animação e transição".

## Evidence on Hand

- Fixtures reais em `fixtures/raiz/`: três atividades concluídas do laboratorio e três vivas simuladas a partir delas. Todo protótipo usa esses dados, nunca texto inventado.
- Pesquisa de front: `docs/PESQUISA-FRONT-2026-10.md`.
- Ausências: não há outros usuários, métricas de uso desta plataforma, nem marca gráfica (logo).

## Product Principles

1. **O agora primeiro.** O que a Arquiteta está fazendo neste instante é a informação de maior hierarquia em qualquer tela.
2. **Calma no canto do olho.** A tela fica aberta o dia inteiro num segundo monitor: movimento e cor só quando algo mudou de fato.
3. **O documento é a verdade.** Tudo que aparece vem de um arquivo da Arquiteta e leva até ele; nada é resumo inventado pela tela.
4. **Decidir sem sair.** Quando ela precisa do Jean, o contexto para decidir está na mesma tela.

## Accessibility & Inclusion

Respeitar `prefers-reduced-motion`: a tela fica aberta horas, e todo estado ao vivo precisa existir em texto, não só em animação.
