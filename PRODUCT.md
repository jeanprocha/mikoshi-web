# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React + TypeScript no front (decidido em 2026-10-16, `mikoshi/docs/V2-DECISOES.md` item 8); servidor Node 22 sem framework na VPS, em `servidor/`.

É um aplicativo só, com um build e um endereço, e duas cascas escolhidas pela largura da tela: até 860 px entra a casca do celular (`web/src/celular/`), acima disso a mesa. As duas usam os mesmos componentes de conteúdo (cartão do pedido, chat, leitor de documentos, Configuração, Régua, Terminal, Banco); a navegação é de cada uma. O protótipo estático `prototipo/index.html` é a origem visual da casca do celular.

## Users

**Jean**, usuário único, desenvolvedor, fala português brasileiro. Usa a plataforma de quatro jeitos:

- **Celular numa mão, um ou dois minutos por vez**, na rua, às vezes no sol (confirmado em 2026-11-14). Nesta ordem: decidir quando a Arquiteta chama, conversar e pedir, ler a fundo. Acompanhar ao vivo vira uma linha de estado.
- **Segundo monitor, aberta o tempo todo**, ao lado do que ele está fazendo, olhada de canto de olho enquanto a Arquiteta trabalha.
- **Sessão de leitura**: senta para ler uma atividade inteira (SPEC, plano, diffs, review, histórico) com calma.
- **Tablet ao lado**, mais para acompanhar do que para ler código. Em pé, com até 860 px de largura, ele recebe a casca do celular.

Os três últimos foram confirmados por ele em 2026-10-16.

## Product Purpose

Tornar visual tudo o que a **Arquiteta** faz e deixar o Jean conduzir daqui: pedir, decidir e conversar. A Arquiteta é um agente de IA que roda numa VPS e executa atividades de programação nos projetos do Jean seguindo um método fixo: pedido → SPEC → plano → fases executadas pelo Claude Code, cada uma com teste → QA → review → merge → conclusão, com o ok do Jean na SPEC, no plano, no merge e na conclusão. Na v1 ela foi "super autônoma" e o Jean ficou sem enxergar o trabalho; esta plataforma existe para ele **ver e acompanhar** a atividade.

Sucesso, na mesa: com a tela aberta no segundo monitor, o Jean sabe a qualquer momento o que a Arquiteta está fazendo agora, e quando ela precisa dele, decide ali mesmo.

Sucesso, no celular: o Jean abre, lê quantas atividades esperam por ele, vê em que ponto do método cada uma parou, decide a primeira com o polegar e guarda o celular.

## Positioning

Não é um chat com um agente nem um painel de CI. É a janela para o método de uma Arquiteta específica: as fases são as dela, os documentos são os que ela escreve (SPEC, PLAN, REVIEW, histórico, juízo), o histórico é o JSONL que a ponte dela grava, e as decisões do Jean (os oks e as respostas) escrevem no mesmo arquivo que ela lê.

Há conversa com o Claude Code, mas ela acompanha e explica; quem conduz a atividade é a Arquiteta, pelo método.

## Operating Context

- **O que mais importa ao abrir, na mesa:** o que a atividade está fazendo agora: a fase em curso e o último passo, ao vivo (resposta do Jean, 2026-10-16).
- **O que mais importa ao abrir, no celular:** quantas atividades esperam por ele e em que ponto do método cada uma está (2026-11-14).
- Estrutura da mesa, pedida pelo Jean em 2026-10-16: lista de atividades à esquerda; ao abrir, o workspace da atividade com as fases navegáveis, o andamento acompanhado como um histórico "como o chat", e os documentos numa dock lateral.
- Estrutura do celular: quatro abas no pé, na ordem do uso: Decidir, Conversar, Pedir, Ler.
- Três conversas com o Claude Code: a principal (geral), a principal com a etiqueta de um projeto, e uma por atividade, que nasce com ela.
- Atividade típica, medida em novembro de 2026: de 20 minutos a algumas horas, a maior com 31 fases, custo de US$ 3 a US$ 50. Na semana de 09 a 14/11, cerca de metade do tempo de relógio das atividades foi espera pelo ok do Jean.
- Estados da atividade: registrada, recebida, spec, plano, aguardando-ok, executando, qa, revisao, aguardando-merge, concluida, cancelada. Fase: pendente, em-curso, ok, com tentativas (uma fase pode ser refeita) e fases acrescentadas depois do plano.
- Projetos: sete, entre pessoais, de trabalho e de teste. A autonomia de deploy e de integrações é definida por projeto.
- Acesso pela internet desde 2026-10-31, por domínio próprio, atrás de um túnel e de um login de terceiro com dois fatores; nenhuma porta aberta na VPS. Toda escrita exige um navegador liberado por chave.
- O desenho parte do celular desde 2026-11-14. A mesa deriva dele depois; por ora ela não mudou.

## Capabilities and Constraints

- Esta versão: **acompanhar, decidir, pedir e conversar**.
  - Acompanhar: lista, atividade com fases, histórico ao vivo (SSE), documentos (markdown, diff, JSON).
  - Decidir: aprovar ou devolver os oks com comentário, responder pergunta com opções e recomendação, autorizar ou negar um comando no servidor.
  - Pedir: abrir uma atividade nova num projeto e mandar recado a uma atividade em curso.
  - Conversar: as três conversas com o Claude Code.
  - Ferramentas: Configuração do projeto, Régua das rodadas de teste, Terminal na VPS e console do Banco.
- A plataforma pode ser instalada no celular como aplicativo (manifesto e ícone); não tem uso sem conexão.
- No celular, toda resposta espera cinco segundos com Desfazer antes de sair.
- Fora desta versão: assumir a fase no terminal; login próprio (senha e segundo fator) como segunda camada.
- Sem decisão: aviso no celular quando a Arquiteta chama (push).
- A plataforma fala com a Arquiteta pelos arquivos dela: lê as pastas, grava a resposta (`.resposta.json`) e o pedido de uma atividade nova (`.pedido.json`) no formato que ela já lia.
- Terminologia fixa: Arquiteta, atividade, fase, SPEC, PLAN, gate (o ok), QA, review, merge, achado (`bloqueia`, `corrige`, `nit`), backlog, juiz.

## Brand Commitments

- **Nome:** Mikoshi.
- **Português brasileiro sempre**: interface, rótulos, mensagens. O único compromisso que o Jean classificou como inviolável.
- O `DESIGN.md` da v1 (painel de máquina, Rajdhani, Share Tech Mono) não é herdado (decisão de 2026-10-16). A direção visual vigente está no `DESIGN.md` deste repositório: até 860 px, a escolhida pelo Jean em 2026-11-14; acima disso, a da mesa, para a qual ele pediu em 2026-10-16 algo "bem minimalista, tecnológico, com animação e transição".
- Texto de botão que é contrato com o servidor não muda: Executar, Não executar.

## Evidence on Hand

- Fixtures reais em `fixtures/raiz/`: atividades concluídas do laboratório e vivas simuladas a partir delas. Todo protótipo e todo teste de tela usa esses dados, nunca texto inventado.
- Testes de tela em `testes-tela/`, com imagens de referência da mesa e do celular.
- Protótipo da casca do celular: `prototipo/index.html`.
- Pesquisa de front: `docs/PESQUISA-FRONT-2026-10.md`.
- Ausências: não há outros usuários, métricas de uso desta plataforma, nem logo; o ícone do aplicativo é a parada do trajeto (`web/public/icone.svg`).

## Product Principles

1. **O agora primeiro.** O que a Arquiteta está fazendo neste instante é a informação de maior hierarquia em qualquer tela.
2. **Calma no canto do olho.** Na mesa, a tela fica aberta o dia inteiro num segundo monitor: movimento e cor só quando algo mudou de fato.
3. **O documento é a verdade.** Tudo que aparece vem de um arquivo da Arquiteta e leva até ele; nada é resumo inventado pela tela.
4. **Decidir sem sair.** Quando ela precisa do Jean, o contexto para decidir está na mesma tela.
5. **Um minuto, uma mão.** No celular, o que espera o Jean vem primeiro e decidir cabe no polegar; o resto fica a um toque.

## Accessibility & Inclusion

- Respeitar `prefers-reduced-motion`: a tela fica aberta horas, e todo estado ao vivo precisa existir em texto, não só em animação.
- No celular: legível no sol (contraste alto) e com par escuro para a noite; alvos de toque de pelo menos 40 px; estado nunca só por cor, sempre com texto ou forma junto.
