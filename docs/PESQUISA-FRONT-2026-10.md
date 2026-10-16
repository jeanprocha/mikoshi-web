# Pesquisa: front-end moderno para a mikoshi-web

> Feita em 2026-10-16 por um subagente, a pedido do Jean: "pesquise por tecnologias front-end mais modernas para fazer o nosso visual; quero criar algo bem minimalista, tecnológico, animação, transição." Fontes de maio de 2026 em diante sempre que possível; versões e datas do registro npm consultado nesse dia. Alimenta a fase 2 do `PLANO-V1.md` (direções visuais). Nada aqui está decidido.

## Recomendação de stack

Vite + React + TypeScript continua. O React 19.3 resolve transições de forma nativa.

**Animação: CSS primeiro, Motion só onde precisa.**
- **`<ViewTransition>` do React 19.3**, estável desde 2026-09-09: anima entrada, saída e mudança de elementos e faz o "morph" de um elemento compartilhado entre telas, sobre a View Transitions API do navegador. Só dispara em updates dentro de `startTransition`, `useDeferredValue` ou troca de `<Suspense>`. `addTransitionType` dá direção (fase seguinte desliza de um lado, anterior do outro).
- View Transition na mesma página é Baseline desde outubro de 2025 (Chrome 111, Safari 18, Firefox 144).
- Usar só a do React e deixar desligada a `viewTransition` do roteador, para não haver duas chamadas a `startViewTransition` (inferência, não documentado).
- **CSS nativo** cobre o resto: `@starting-style` para entrada de itens e da dock, `linear()` para curvas de mola sem JS, `transition-behavior: allow-discrete` para animar `display`.
- **Motion 14.3** (2026-10-15, MIT) só para: animação de layout na lista do histórico, `AnimatePresence`, e arrastar a dock no tablet. `m` + `LazyMotion`: ~5 kB, mais ~24 kB com `domAnimation`. `animateView` (12.41) e `AnimateView` (13.4) põem molas sobre a View Transition.

**Estilo: Tailwind CSS v4.3 com tokens próprios em OKLCH no `@theme`.** Tokens viram variáveis CSS; plugin oficial do Vite; a 4.3 (2026-05-08) trouxe utilitários de scrollbar, `@container-size` e `tab-*`. Junto com `light-dark()`, `color-mix()`, `@layer`, nesting, container queries e `@scope`, todos Baseline. Sistema sugerido: ~12 tokens de cor, 1 de raio, 3 de duração, 2 curvas.

**Componentes: Base UI 1.9** (MIT, 2026-10-09), dos autores de Radix e Floating UI, padrão do shadcn/ui desde julho de 2026. shadcn como fonte para copiar peças, não como tema; olhar o **Trace** (passos de um agente com estados em execução, erro e pendente) e o **Code Block**, de outubro de 2026.

**Peças da tela:**
- Markdown: react-markdown + remark-gfm para documentos; **Streamdown 2.7** se o texto chegar em pedaços pelo SSE.
- Realce: **Shiki 4.5**, sob demanda.
- Diffs: **@pierre/diffs 1.5** (sobre o Shiki, lado a lado ou empilhado, virtualizado, tem React).
- Histórico longo: **TanStack Virtual 3.14**, alturas dinâmicas.
- Ícones: **Lucide**.

**Fora, e por quê:** GSAP (gratuito desde 2025, mas licença própria, imperativo, força em vitrine); React Spring (repete o Motion); AutoAnimate (a View Transition cobre); vanilla-extract, Panda, StyleX (cerimônia de build demais para um usuário); React Aria (~273 kB gz inteiro; plano B do Base UI); Monaco (megabytes; se um dia houver edição, `@codemirror/merge`); diff2html (não é React, visual datado); three.js (pesado para fundo).

## Bibliotecas

| Biblioteca | Versão | Último release | Tamanho (gz) | Papel |
|---|---|---|---|---|
| react / react-dom | 19.3.1 | 2026-10-14 | — | base, `<ViewTransition>` |
| vite | 8.3.4 | 2026-10-08 | — | build |
| tailwindcss | 4.3.3 | 2026-07-16 | só CSS | tokens e utilitários |
| motion | 14.3.0 | 2026-10-15 | ~5 kB (+24 kB com `domAnimation`) | layout, presença, gestos |
| @base-ui/react | 1.9.0 | 2026-10-09 | por componente | primitivas acessíveis |
| @tanstack/react-router | 1.170.44 | 2026-10-12 | — | rotas tipadas (alternativa: react-router 8.4.0) |
| shiki | 4.5.0 | 2026-10-01 | sob demanda | realce |
| @pierre/diffs | 1.5.2 | 2026-10-05 | não medido | diffs, Apache-2.0 |
| react-markdown | 10.1.0 | 2025-03-07 | ~33 kB | markdown |
| streamdown | 2.7.0 | 2026-09-30 | ~150 kB (menos com plugins sob demanda) | markdown em pedaços |
| @tanstack/react-virtual | 3.14.20 | 2026-10-15 | ~10 kB | lista virtualizada |
| lucide-react | 1.57.0 | 2026-10-14 | por ícone | ícones |
| geist (fonte) | 1.7.2 | 2026-06-01 | — | Sans + Mono, OFL |
| ogl (opcional) | 1.0.11 | 2025-01-27 | ~33 kB | um shader de fundo |

Outros: Radix (`radix-ui` 1.8.1) e Ark UI (5.39) ativos; Headless UI mais lento (2.2.10, abril de 2026); Phosphor parado desde maio de 2025, Tabler (3.49) é a alternativa ativa ao Lucide.

**Tipografia:** Geist e Geist Mono (OFL; Geist Pixel para títulos desde fevereiro de 2026); Inter 4 com eixo `opsz` + JetBrains Mono; IBM Plex Sans/Mono para um ar de engenharia; Martian Mono com eixo de largura, bom para animar a fase ativa; Berkeley Mono é paga. `text-wrap: balance` nos três motores; `pretty` no Chrome e Safari 26+.

## Três direções visuais

1. **Terminal quieto.** Grafite quase preto, uma cor de destaque só (verde-fósforo ou âmbar, OKLCH), linhas de 1 px em vez de cartões. Geist Mono para quase tudo, Geist Sans na prosa. Movimento seco, 120–180 ms, sem mola; texto em fluxo, cursor na fase viva, pulso sutil na fase ativa.
2. **Papel técnico.** Claro, papel quebrado (~`oklch(0.98 0.005 90)`), tinta azul-petróleo, papel milimetrado em CSS com máscara. IBM Plex Sans + Plex Mono. O "morph" da View Transition é o protagonista (o item da lista vira o cabeçalho do workspace); dock com mola curta. A mais calma e a mais leve no tablet.
3. **Instrumento.** Azul-violeta profundo com claro/escuro automático por `light-dark()`. Brilho só na fase em execução; ruído (OGL ou SVG estático) a 4–6% só atrás do cabeçalho. Inter Display + Martian Mono. Peso da fonte animado na fase ativa, molas do Motion na lista. A mais "tecnológica" e a mais cara: precisa de orçamento de bateria e de alternativa sem movimento.

## Riscos

- **Safari/iPad:** View Transition exige iPadOS 18+; fixar React ≥ 19.3 (corrigiu falha no Safari móvel); `interpolate-size`/`calc-size()` não funcionam no Safari nem no Firefox, usar `grid-template-rows: 0fr → 1fr` ou o layout do Motion.
- **Firefox:** animação guiada por scroll ainda não estável; anchor positioning Baseline desde o 147 mas em correção no Interop 2026, deixar popovers com o Base UI.
- **Chrome Android:** acompanha o desktop; não depender de WebGPU.
- **Tablet:** `backdrop-filter: blur` e WebGL contínuo gastam bateria; nomear poucos elementos com `view-transition-name`; virtualizar o histórico desde o primeiro dia.
- **Movimento:** `prefers-reduced-motion` zera `::view-transition-group(*)` e fundos animados; `<MotionConfig reducedMotion="user">`; status ao vivo sempre com texto e ícone, nunca só animação.

## Referências de produto

Linear (revisão visual de 2026: barra lateral mais apagada, menos ícones; tema em LCH), Vercel (Geist), shadcn (Trace, Code Block, AI Elements, outubro de 2026). Zed, Warp e Raycast são nativos: referência estética, não de stack.

## Fontes

- React 19.3 — https://react.dev/blog/2026/09/09/react-19-3 (2026-09-09)
- Motion changelog — https://motion.dev/changelog?lib=motion; bundle — https://motion.dev/docs/react-reduce-bundle-size; animateView — https://motion.dev/docs/animate-view
- Tailwind v4.3 — https://tailwindcss.com/blog/tailwindcss-v4-3 (2026-05-08)
- shadcn, Base UI padrão — https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default (2026-07); AI Elements — https://ui.shadcn.com/docs/changelog/2026-10-ai-elements (2026-10)
- Base UI v1 — https://infoq.com/news/2026/02/baseui-v1-accessible/ (2026-02)
- View Transitions Baseline — https://web.dev/blog/same-document-view-transitions-are-now-baseline-newly-available (2025-10-16)
- Interop 2026 — https://web.dev/blog/interop-2026 · https://webkit.org/blog/17818/announcing-interop-2026/
- Safari 26.0/26.4/26.5/27.0 — https://webkit.org/blog/17333/ · https://webkit.org/blog/17862/ · https://webkit.org/blog/17938/ · https://webkit.org/blog/18325/
- Firefox 147 — https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/147 (2026-01-13)
- web.dev, setembro de 2026 — https://web.dev/blog/web-platform-09-2026 (2026-10-02)
- Animar até `height: auto` — https://developer.chrome.com/docs/css-ui/animate-to-height-auto
- TanStack Router view transitions — https://tanstack.com/router/latest/docs/framework/react/guide/navigation
- @pierre/diffs — https://diffs.com/
- Streamdown — https://vercel.com/changelog/streamdown-2-3
- Geist — https://vercel.com/font · Inter — https://github.com/rsms/inter/releases
- Linear — https://linear.app/blog/behind-the-latest-design-refresh (2026)

Ressalvas do pesquisador: tamanhos de `@pierre/diffs`, `react-diff-view` e `markdown-it` não medidos (bundlephobia bloqueou); suporte do Firefox a scroll-driven e `text-wrap: pretty` vem do caniuse, sem nota oficial de release.
