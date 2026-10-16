# mikoshi-web — plano da primeira versão

> Escrito em 2026-10-16. A plataforma web da Mikoshi v2: torna visual tudo o que a Arquiteta faz. A Arquiteta da v1 (ponte na VPS, metodologia, ferramentas) **não muda**. Decisões que levaram até aqui: `mikoshi/docs/V2-DECISOES.md` (itens 1, 2, 4, 7 e 8) e o feedback de engenharia em `mikoshi/docs/V2-FEEDBACK-FLUXO.md`.
>
> Escopo desta versão: **acompanhar + decidir**. Visual novo, do zero. Backend na VPS lendo as pastas. Repositório `mikoshi-web`.

## 1. O que o Jean vê e faz

**À esquerda, a lista de atividades.** Em curso primeiro, agrupadas por estado (esperando o seu ok, executando, escrevendo SPEC, registrada), depois o backlog por projeto e dia. Cada linha: projeto, título, estado, há quanto tempo, custo. Uma marca quando há pergunta aberta esperando ele.

**Ao abrir uma, o workspace da atividade.**
- Cabeçalho: projeto, título, estado, tempo decorrido, custo (fases + condução), critérios cobertos.
- **Fases**, navegáveis: número, nome, estado (pendente, em curso, ok), tentativa, modelo, duração, custo, critérios que atende, origem (plano ou acrescentada). Clicar numa fase filtra o histórico e abre o diff dela na dock.
- **Histórico**, como um chat: a linha do tempo da atividade montada a partir do `sessao.jsonl`. Marcos, perguntas e respostas, fase iniciada e concluída (com a saída do teste), review com achados por nível, aviso de conclusão, custo final. Narração da Arquiteta recolhida por padrão. Ao vivo quando a atividade está rodando.
- **Dock lateral de documentos:** `SPEC.md`, `PLAN.md`, `REVIEW.md`, `historico.md`, `JUIZ.md`, `fases/fase-N.diff`, `fases/review-N.md`, `fases/achados.jsonl`, `atividade.json`. Markdown renderizado, diff colorido, JSON legível.

**Decidir.**
- **Gate do plano:** quando a atividade está em `aguardando-ok`, o workspace abre com a SPEC, o plano e a lista `decisoes` (o que ela escolheu sem ele) e dois botões: aprovar, ou reprovar com comentário (reprovar sem comentário não envia).
- **Pergunta da Arquiteta:** cartão com o texto, as opções e a recomendação quando houver, mais "outro" com campo livre. Uma decisão por pergunta.
- As duas escrevem o mesmo arquivo que o app da v1 escreve hoje; a Arquiteta não percebe diferença.

**Fora desta versão:** criar atividade pela tela, mandar recado, assumir a fase no terminal, login e domínio, Telegram, análises de custo além do básico.

## 2. Arquitetura

```
PC do Jean ── navegador ── túnel SSH (ssh -L 47840:127.0.0.1:47840 mikoshi) ──┐
                                                                               ▼
VPS "mikoshi"                                                     127.0.0.1:47840
~/mikoshi-web/  servidor Node 22 (TypeScript, ESM)  ── serve o front estático + API + SSE
     lê   ~/atividades/<slug>/           atividade.json, SPEC, PLAN, fases/…   (em curso)
     lê   ~/backlog/<slug>/              idem + sessao.jsonl + REVIEW, JUIZ    (fechadas)
     lê   ~/mikoshi-ponte/sessoes/arq-<apelido>.jsonl     eventos ao vivo (fs.watch + tail)
     lê   ~/mikoshi-ponte/sessoes/arq-<apelido>.pergunta.json   pergunta aberta
     lê   ~/mikoshi-ponte/indice.db      (node:sqlite, só leitura) listas, custos, placar
     ESCREVE  ~/mikoshi-ponte/sessoes/arq-<apelido>.resposta.json   { id, texto, aprovado }
```

- **Servidor:** Node 22 nativo da VPS (`node:sqlite`, `fs.watch`), TypeScript compilado com esbuild, Fastify para HTTP e SSE. Nenhum banco próprio: o disco da Arquiteta é a fonte de verdade, o índice SQLite é acelerador de lista. Uma pasta-raiz configurável (`MIKOSHI_RAIZ`, padrão `/home/jean`) para rodar no PC contra uma cópia de fixtures.
- **Front:** Vite + React + TypeScript. Sem Tailwind por enquanto: o visual nasce de uma rodada de direções (fase 2) e o CSS segue o que for escolhido. Sem biblioteca de componentes.
- **Ao vivo:** SSE por atividade. O servidor segue o JSONL vivo com `fs.watch` e repete cada linha nova; a reconexão reenvia a partir do último byte lido.
- **Escrita:** só os dois endpoints de decisão. O servidor escreve o `.resposta.json` com o mesmo contrato que a ponte espera (`id` da pergunta, `texto`, `aprovado`); a ponte apaga o arquivo depois de ler. Se o app da v1 responder primeiro, a ponte já apagou a pergunta e a tela recebe "já respondida".
- **Acesso:** só `127.0.0.1` na VPS, sem autenticação nesta versão, porque só o túnel SSH chega lá. Domínio, Caddy e passkey entram quando a decisão 1 da v2 for executada.
- **Serviço:** unidade `systemd --user` `mikoshi-web`, ao lado das que a v1 já tem (`mikoshi-conversa`, cabine). Deploy por `rsync` da pasta `dist/` para `~/mikoshi-web/`.

## 3. Mapeamento de dados (o que já existe, conferido na VPS em 2026-10-16)

| Na tela | De onde vem |
|---|---|
| Lista de atividades em curso | `~/atividades/*/atividade.json` (`estado`, `titulo`, `apelido`, `criadaEm`, `fases`, custos) |
| Backlog | `~/backlog/*/atividade.json` + índice `atividades` (slug, apelido, estado, custos, juizNota) |
| Pergunta aberta | `~/mikoshi-ponte/sessoes/arq-<apelido>.pergunta.json` (`id`, `tipo` = `gate-plano` ou `pergunta`, `texto`, `frase`, `opcoes`, `recomendacao`, `fases`, `decisoes`, `em`) |
| Histórico ao vivo | `~/mikoshi-ponte/sessoes/arq-<apelido>.jsonl`; eventos `atividade`, `texto` (tipo `narracao`/`marco`/`achado`), `pergunta`, `resposta`, `fase-fim`, `teste-da-fase`, `review-fundo`, `review-veredito`, `aviso`, `custo-final`, `ferramenta-*`, `pulso`, `turno-fim` |
| Histórico de atividade fechada | `~/backlog/<slug>/sessao.jsonl` (mesmo formato) |
| Fases | `atividade.json.fases[]`: `numero`, `nome`, `instrucao`, `teste`, `depende`, `atende`, `estado`, `tentativa`, `modelo`, `evidencia`, `emCursoDesde`, `concluidaEm`, `origem`; durações e custo por tentativa no índice `fases` |
| Documentos | arquivos da pasta da atividade |
| Custo | `custoFasesUsd`, `custoConducaoUsd`, `custoTotalUsd` em `atividade.json`; `custo-final` no JSONL |

Dois cuidados que o levantamento mostrou: o JSONL **vivo** fica em `sessoes/arq-<apelido>.jsonl` (um por projeto, sobrescrito a cada atividade nova), não na pasta da atividade; e a pasta sai de `~/atividades` para `~/backlog` ao concluir, então a tela resolve o slug nas duas.

## 4. Fases do plano

| # | Fase | Entrega verificável |
|---|---|---|
| 0 | **Esqueleto e fixtures** | Repositório com `servidor/`, `web/`, `fixtures/` (cópia só-leitura de 3 atividades do backlog, 1 em curso simulada e 1 pergunta aberta, trazidas da VPS), `npm test` verde, `README.md` com como rodar |
| 1 | **Servidor de leitura** | API: lista, atividade, documentos, histórico; SSE por atividade seguindo o JSONL. Testes contra as fixtures, inclusive "linha cortada no meio" e "pasta migrou para o backlog" |
| 2 | **Direções visuais** | Três propostas em HTML estático, cada uma com a lista, o workspace e a dock, usando dados reais das fixtures. O Jean escolhe uma; a escolha e o motivo ficam em `docs/DESIGN.md` |
| 3 | **Front: lista, workspace, fases, histórico** | Navegação entre atividades, fases filtrando o histórico, ao vivo por SSE, relógio da fase em curso |
| 4 | **Dock de documentos** | Markdown, diff e JSON; abrir pela fase ou pela lista de arquivos; o diff da fase selecionada abre direto |
| 5 | **Decisões** | Gate (aprovar / reprovar com comentário) e pergunta (opções, recomendação, outro) escrevendo `.resposta.json`; teste com uma ponte falsa que grava a pergunta e espera a resposta |
| 6 | **VPS** | Build, `rsync`, unidade `systemd --user`, túnel; roteiro de teste do Jean com uma atividade do laboratório rodando de verdade |

Ordem: 0 → 1 → 2 → 3 → 4 → 5 → 6. A fase 2 pode começar em paralelo com a 1, porque só precisa das fixtures.

### Estado

**Fases 0 e 1 feitas em 2026-10-16** (sem commit, esperando o ok do Jean).

- Desvios do plano, decididos na implementação: **sem Fastify** (`node:http` puro, zero dependência de execução na VPS) e **sem build no servidor** (Node 22.18+ roda TypeScript direto; `tsc` só para typecheck). O índice SQLite **não é usado**: listar as 41 pastas do backlog direto do disco levou 16 ms na VPS, então o acelerador não faz falta ainda.
- 44 testes (`npm test`) e typecheck limpos. O SSE entrega evento novo em ~20 ms nos testes (C3 pede 2 s).
- Conferido contra os dados reais da VPS, rodando por segundos numa pasta temporária em loopback, depois apagada: 5 atividades em curso (todas `registrada`), 28 no backlog, nenhuma pergunta aberta; detalhe, documentos, histórico e SSE (328 eventos em 2 s) responderam certo.
- **Achado:** 13 pastas antigas do DKT no backlog (julho e agosto, da era Setup-Boss) não têm `atividade.json` e ficam fora da lista. Decidir se aparecem (com outro formato) ou continuam fora.

**Fase 3 feita em 2026-10-16** (sem commit, esperando o teste do Jean).

- Front React 19.3 + Vite 8 + TypeScript em `web/`, no visual Strips Mono; CSS próprio portado do protótipo, sem biblioteca de componentes. Rotas `/a/<slug>`; a lista é relida a cada 4 s; cada atividade vem por SSE.
- `compartilhado/linhas.ts`: o normalizador do histórico (eventos crus para linhas legíveis), incremental, usado pelo front ao vivo e pelo gerador de dados. Achou e tratou o `custo-final` gravado antes do aviso de conclusão.
- `compartilhado/tipos.ts`: os tipos do servidor, sem código de Node, para o front importar.
- `npm run dev` sobe o servidor sobre uma cópia das fixtures com a atividade viva acontecendo agora (o resto real da fase 4, um evento por vez) e o Vite. Conferido: linhas novas chegando com destaque, AGORA acompanhando o passo, a fase 4 fechando e a 5 entrando em curso sozinhas pelo SSE.
- O pedido (pergunta e ok do plano) aparece inteiro, sem botões: responder pela tela é a fase 5. A pasta de documentos é a fase 4.
- Achado no caminho: juntar as atualizações por `requestAnimationFrame` represava as linhas com a aba em segundo plano; virou um temporizador de 50 ms.
- 51 testes, typecheck dos dois projetos, build de produção servido pelo servidor (raiz, `/a/<slug>`, assets imutáveis).

**Fase 4 feita em 2026-10-16**, junto da 3, porque o Jean sentiu falta da pasta no teste (sem commit).

- Gaveta de documentos (`web/src/Gaveta.tsx`) no desenho da Strips Mono: chamada pelo botão Documentos, pela tecla D ou por "ver diff" numa fase; com uma fase filtrada, o botão e a tecla abrem no diff dela. Fecha por Esc, pelo botão ou pelo véu, devolve o foco e deixa a mesa inerte enquanto aberta; trocar de atividade fecha.
- Lista de documentos relida a cada abertura; markdown com GFM, diff com numeração dos dois lados, JSON e JSONL formatados.
- O filtro de fase deixou de usar View Transition (só a troca de atividade usa); `?sem-transicao` desliga todas, para capturas.

**Fase 5 feita em 2026-10-16** (sem commit, esperando o teste do Jean).

- `servidor/respostas.ts` + `POST /api/atividades/:slug/responder`: grava `arq-<apelido>.resposta.json` exatamente como `trabalho.ts#responderArquiteta` da v1 (`{ id, texto, aprovado }` no gate, `{ id, texto }` na pergunta), com as regras de texto portadas de `validarDecisaoDoPlano` e `textoFinalDaRespostaPergunta`. Escrita atômica (temporário + rename). Uma diferença deliberada: o porquê terminado em ponto não vira ponto duplo ao emendar o "outro".
- Recusas: pergunta que não é a aberta, tipo trocado, atividade sem pergunta, resposta ainda não lida pela ponte, e **sessão tmux parada** (`mikoshi-arq-<apelido>`): a v1 relança a Arquiteta nesse caso, esta plataforma não; manda responder pelo app.
- Segurança: só JSON e só mesma origem (outra página aberta no navegador não consegue postar no localhost).
- Achado no caminho: as opções da pergunta na ponte real são `{ rotulo, porque }`, não texto; as fixtures estavam erradas e o front teria quebrado numa pergunta de verdade. `compartilhado/opcoes.ts` aceita os dois formatos.
- Front (`web/src/Pedido.tsx`): gate com aprovar e devolver (devolver só com comentário); pergunta com uma opção por botão, o porquê ao lado, a recomendada cheia, e o "outro" que responde livre ou completa a opção; estados enviando, entregue e recusado. A lista relê na hora em que a pergunta fecha.
- `npm run dev` agora faz também o papel da ponte na resposta (apaga a pergunta, grava o evento; no gate da demo, aprovar põe para executar e devolver faz o plano voltar refeito).
- 61 testes, entre eles um ponta a ponta com uma ponte falsa que reage ao arquivo como a real.

## 5. Critérios de aceite da versão

- **C1** Quando abro a plataforma pelo túnel, vejo todas as atividades em curso da VPS e o backlog, sem nenhuma chamada SSH do navegador.
- **C2** Quando abro uma atividade do backlog, vejo as fases com estado, tentativa, modelo e custo, o histórico completo e consigo abrir SPEC, PLAN, REVIEW, histórico e o diff de cada fase.
- **C3** Quando uma atividade está rodando no laboratório, o histórico e a trilha de fases mudam na tela em até 2 s do evento no JSONL, sem recarregar.
- **C4** Quando a Arquiteta pede o ok do plano, o workspace mostra SPEC, plano e decisões; ao aprovar, ela segue em até 5 s; ao reprovar com comentário, ela refaz o plano e a versão anterior continua visível.
- **C5** Quando a Arquiteta pergunta com opções, escolher uma opção ou escrever outra resposta chega a ela; reprovar ou responder vazio não envia.
- **C6** Nada na plataforma escreve na VPS além do `.resposta.json`; o repositório não contém nenhum segredo nem caminho de rede.

## 6. Riscos e o que depende do Jean

- **Formato da pergunta pode mudar** se a ponte mudar: o servidor valida o JSON e mostra o cartão mesmo sem `opcoes` (como a ponte já tolera bundles antigos).
- **Duas telas respondendo** (app da v1 e web): a ponte resolve, a primeira vence; a web precisa tratar "pergunta já não existe" sem erro.
- **JSONL grande** (255 KB numa atividade de 16 min): o histórico é paginado por evento, nunca enviado inteiro de uma vez.
- **Do Jean:** escolher a direção visual (fase 2); rodar uma atividade real no laboratório para o teste da fase 6; decidir depois se a plataforma vai para domínio (fora desta versão).

## 7. O que esta versão prepara

A simplificação da comunicação Arquiteta × Claude Code (decisão 5) fica para depois, com a tela mostrando onde o custo e o tempo estão. Criar atividade pela tela, recado e assumir são a segunda versão e só precisam de endpoints novos sobre o mesmo servidor.
