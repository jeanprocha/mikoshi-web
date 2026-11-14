---
version: 1
slug: "web-src-inicio-tsx"
primary_target: "web/src/Inicio.tsx"
related_targets: ["web/src/Pedido.tsx","web/src/Conversa.tsx","web/src/Leitores.tsx","web/src/App.tsx","prototipo/index.html"]
---

# Mikoshi no celular: Início, decisão, chat e leitor

Escopo: o mundo visual novo da mikoshi-web, começando pelo celular. Modo: Operate.

Quem usa: o Jean, sozinho, celular numa mão, na rua, um ou dois minutos por vez, às vezes no sol.
O que ele faz ali, nesta ordem: decidir quando a Arquiteta chama, conversar e pedir, ler a fundo.
Acompanhar ao vivo vira uma linha de estado. Documento abre pelo resumo.
Fica como está: o português, os nomes (Arquiteta, fase, SPEC, gate), o que cada tela faz, os contratos do
servidor e o texto de botão que é contrato (Executar, Não executar).
Ordem das telas: Início, decisão, chat, leitor; depois atividade, projeto, nova atividade; por último
Configuração, Régua, Terminal e Banco. O desktop deriva do celular.
Antes do React: protótipo estático com os dados de teste, em `prototipo/index.html`.

## Direction contract

THESIS: cada atividade é uma linha de transporte e o método é o trajeto dela. A tela responde a uma pergunta
só, em que parada a atividade está e se a vez é do Jean. Recusa o arranjo padrão da categoria: a caixa de
entrada escura de notificações iguais, com contadores no topo.

OWN-WORLD: sinalização de transporte. Painel branco, faixas de tinta preta, Overpass em pesos 400, 600 e 800,
Overpass Mono só para comando, sha, tempo e custo. Uma cor de linha por projeto na sigla e no trecho já
percorrido. Amarelo de sinal só para a vez do Jean, vermelho só para parada por erro. Cantos de 6 a 8 px,
contorno de 2 px em tinta, nenhuma sombra. A assinatura é o trajeto: seis paradas (PEDIDO, SPEC, PLANO, FASES,
QA, MERGE), trecho percorrido grosso e colorido, trecho por vir fino e cinza, anel grande de tinta na parada
onde a atividade espera.

STORY: o Jean abre, lê quantas esperam por ele, vê em que parada cada uma parou, decide a primeira com o
polegar e guarda o celular.

FIRST VIEWPORT: faixa preta no topo com a frase "3 esperam você" em 30 px e a linha de estado das em curso;
abaixo, a primeira parada aberta, com sigla, título em 22 px, trajeto, fatos e os dois botões de 52 px na
largura inteira; as outras duas recolhidas com o trajeto sem rótulos; quatro abas de texto no pé (Decidir,
Conversar, Pedir, Ler), a ativa em amarelo de sinal. A ação principal fica no terço de baixo da primeira parada.
Interação com assinatura: ao decidir, o anel anda para a parada seguinte e a resposta espera cinco segundos
com Desfazer antes de sair.

FORM: sinalização de linha de transporte (wayfinding), posição 1 da minha lista de sete, escolhida pelo Jean
no lugar do sorteio. seed:5c6b1226a2ea0dcd

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Em aberto

- Aviso no celular quando a Arquiteta chama (push): fora do visual, sem decisão.
- Tema escuro para uso à noite: os sinais e as linhas têm par claro e escuro; a cena principal é o sol.
- Fontes: no protótipo vêm do Google Fonts; no React, hospedadas no próprio servidor.
