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

**Fase 6 feita em 2026-10-16** (sem commit, esperando o teste do Jean com uma atividade real).

- `npm run implantar` (`scripts/implantar.sh`): compila o front, manda `servidor/`, `compartilhado/`, `web/dist`, `package.json` e a unidade por tar sobre ssh para `~/mikoshi-web` (sem `npm install` na VPS: zero dependência de execução), instala `~/.config/systemd/user/mikoshi-web.service`, reinicia e confere `/api/saude`. Só escreve nesses dois lugares.
- Unidade `implantacao/mikoshi-web.service`: Node 22.23 da VPS, `MIKOSHI_RAIZ=%h`, 127.0.0.1:47840, `Restart=on-failure`, habilitada (linger do jean já ligado, sobe sozinha no boot). Conferência do tmux real: o serviço divide o `/tmp` com as sessões `mikoshi-arq-*` (`PrivateTmp=no`).
- Conferido na VPS: 5 em curso e 28 no backlog, front e fallback de rota servidos, nada gravado em `sessoes/`. Pelo túnel (porta local 47841, a 47840 do PC estava com o `npm run dev`): lista, uma concluída com histórico, fases e documentos.
- O que só o teste real mostra: uma pergunta e um gate de verdade respondidos pela tela, lidos pela ponte e o histórico andando ao vivo.

**Fase 7, a home (pedida pelo Jean em 2026-10-16), feita no mesmo dia** (sem commit, esperando o teste dele). Ver os projetos e abrir uma atividade nova sem o app da v1.

- `/` virou a home (`web/src/Inicio.tsx`): números gerais, o bloco "Nova atividade" (escolher o projeto, escrever o pedido, Entregar à Arquiteta; Ctrl+Enter também entrega) e um cartão por projeto com o estado da Arquiteta (livre, trabalhando, espera você), contagens e as três atividades mais recentes. Depois de entregar, a tela abre sozinha na atividade quando a Arquiteta a registra. A baia ganhou o botão "Nova atividade" no topo, e a marca MIKOSHI também volta para a home. Sem atividade no endereço, a tela não abre mais a primeira da lista.
- Projetos: `~/mikoshi-web/projetos.json` na VPS, semeado em 2026-10-16 a partir do registro da v1 no PC (`~/Mikoshi/projetos/*/projeto.json`, só os de host VPS: ctrle2, dkt, laboratorio, vps-teste; só apelido, pasta e notas, nada do `.env`). Sem o arquivo, cada pasta de `~/projetos/` vira um projeto. Cadastrar projeto novo pela tela fica para depois.
- `servidor/projetos.ts` + `GET /api/projetos` e `POST /api/projetos/:apelido/atividades`: faz o que `trabalho.ts#entregarAArquiteta` e `executarDestacado` da v1 fazem por ssh, na mesma ordem: recusa com a sessão tmux de pé, grava `arq-<apelido>.pedido.json` (a abertura `iniciar`, com o pedido também como mensagem literal), apaga os sentinelas da sessão anterior (o `.aviso.json` fica: é o outbox), zera o `.jsonl` e sobe `rodar-arquiteta.sh` no tmux com o mesmo modelo da v1 (`claude-opus-5`).
- O tmux sobe por `systemd-run --user --scope`: sem isso, o servidor do tmux nasceria dentro do serviço e cada `npm run implantar` mataria a Arquiteta. Provado na VPS com uma sessão descartável. O `vigia.mjs` da v1 já sobe a Arquiteta fora do ssh, pelo cron, com o mesmo PATH.
- O que a v1 fazia e esta abertura não faz: redigir o pedido com o roteador (aqui vai o texto do Jean), copiar a `ponte/` para a VPS a cada conexão (vale a versão que está lá), e `/exec-spec` e `/exec-plan`.
- `npm run dev` faz o papel da Arquiteta na abertura (projeto `sandbox` das fixtures): registra a atividade, escreve a SPEC e pede o ok do plano em alguns segundos.
- 68 testes. Conferido no navegador (simulação, desktop e 375 px) e na VPS pelo túnel, sem abrir atividade de verdade.
- **Workstations e abas** (conceito do Jean no mesmo dia, depois de duas versões intermediárias da baia): cada projeto é uma workstation, como uma área de trabalho, e só uma aparece por vez; cada atividade é uma aba dentro dela, como no navegador.
  - A baia lista só as workstations: sigla, nome, contagens, o ponto que pulsa quando a Arquiteta trabalha, a linha clara e deslocada quando algo espera você, e o "+" no fim da linha. A marca MIKOSHI leva à home. O botão do topo (ou a tecla `[`) recolhe a baia numa faixa de 64 px só com as siglas e os mesmos sinais; a escolha fica lembrada no navegador. No celular, recolher esconde a lista.
  - Endereços: `/p/<apelido>` é a aba Visão geral (ficha do projeto, notas, todas as atividades agrupadas pelo que pedem você), `/p/<apelido>/nova` é a aba "+" (o pedido já no projeto, com o cursor nele), `/a/<slug>` é a aba da atividade.
  - Quais abas aparecem (`web/src/abas.ts`): as atividades em curso entram sozinhas; abrir uma concluída pela Visão geral cria a aba dela no fim; × ou o botão do meio fecha. Uma aba fechada de atividade em curso volta sozinha quando ela passa a pedir você de um jeito novo (outra pergunta ou o ok do plano). Fechar a aba ativa vai para a vizinha.
  - Cada workstation lembra no navegador as abas e a última vista; clicar no projeto na baia volta para ela. Depois de entregar um pedido na aba "+", a aba da atividade nova abre sozinha quando a Arquiteta a registra.
- **C6 muda:** a plataforma passa a escrever também o `.pedido.json`, os sentinelas da sessão e o `.jsonl` do projeto ao abrir uma atividade, e a subir o tmux.

**Fase 8, trava das escritas e aba Configuração (2026-10-16)** (sem commit, esperando o teste do Jean).

- **O buraco:** a conferência de mesma origem só barrava outra página do navegador; um processo na própria VPS, sem cabeçalho `Origin`, passava. O envelope dos agentes barra `curl`/`wget` com POST, mas não um `node -e` com `fetch`. Um agente podia, em tese, aprovar o próprio plano.
- **A trava** (`servidor/chaves.ts`): toda escrita exige o cabeçalho `x-mikoshi-chave` com a chave de um navegador liberado. O navegador gera a chave e guarda só para ele. Na VPS fica só o sha256, em `~/acessos/_web/chaves.json` (600), dentro do cofre que o envelope já recusa tocar; ler o arquivo não basta, porque o hash não é a chave. Sem o arquivo, nenhuma escrita passa (401 `sem-chave`).
- **Liberar** (`servidor/chave.ts`, rodado pelo Jean): `autorizar <hash> "<nome>"`, `listar`, `revogar "<nome>"`. `autorizar` e `revogar` exigem terminal interativo e um "sim" digitado, que a ferramenta de shell dos agentes não tem (conferido: com `sim` por pipe, recusa e não grava). Na tela, o aviso "Só leitura · Liberar escrita" abre o diálogo com o comando (só o hash) e percebe sozinho quando a liberação chega. Cada aparelho (PC, tablet, celular) é liberado à parte e pode ser revogado à parte.
- **O limite:** agentes e plataforma são o mesmo usuário Unix; a trava põe a escrita atrás do mesmo piso que protege os tokens do cofre. Isolamento completo pede rodar os agentes com outro usuário.
- **Aba Configuração** (`/p/<apelido>/config`, `servidor/configuracao.ts`, `GET /api/projetos/:apelido/configuracao`), só leitura: a ficha `~/acessos/<apelido>/ACESSOS.md` do G.22, a política do bloco JSON como tabela (tipo, deploy, criar recursos, integrações e seus níveis), a conta apontada e os segredos do projeto **só pelos nomes das variáveis**, o registro (pasta, notas) e o documento da ficha. Sem ficha, a tela diz as regras que valem. Na VPS hoje só o ctrle2 tem ficha. Conferido lá: os valores dos tokens da conta não aparecem na resposta.
- `npm run dev` deixa a escrita aberta; `SIMULAR_COM_CHAVE=1` liga a trava de verdade na pasta temporária. 74 testes.
- **Próximo:** editar a ficha pela tela (campos sem segredo), depois segredos só de escrita, depois N repositórios (mexe na Arquiteta).

**Fase 9, git do projeto pela tela (2026-10-16)** (sem commit, esperando o teste do Jean). O caminho combinado com ele, passo a passo: criar o projeto só com o nome; na Configuração, conectar o GitHub; depois os repositórios; e o nível de permissão de git do Claude.

- **Novo projeto** (última linha da baia, `POST /api/projetos`): só o nome; o apelido sai dele (`Loja da Ana` → `loja-da-ana`, sem repetir), a pasta nasce vazia em `~/projetos/<apelido>`, o registro guarda o nome, e a tela abre na aba Configuração.
- **Conectar o GitHub** (`POST /api/projetos/:apelido/git`, `servidor/gitprojeto.ts`): token num campo só de escrita, testado no GitHub (`GET /user`) antes de guardar. Cada projeto criado pela tela vira a sua própria conta: `~/acessos/_contas/<apelido>.env` com `GITHUB_PAT` (600), e a ficha `~/acessos/<apelido>/ACESSOS.md` passa a apontar `"conta": "<apelido>"`. É a ideia de conta que a ponte já entende, então o GitHub MCP do projeto usa esse token sem mudar a ponte. Identidade dos commits (nome e e-mail) também por projeto.
- **Nível de git** (padrão "Branch da atividade"), gravado na política que a ponte já lê, sem mudar a ponte: `branch-da-atividade` → github `leitura` + deploy `jean`; `abre-pr` → github `total` + deploy `jean` (a ponte libera `create_pull_request` e nega o merge); `merge-autonomo` → github `total` + deploy `autonomo`. "Só local" aparece como ainda não disponível: a conclusão da atividade sempre faz push (`arquiteta.ts`, `concluir_atividade`), então precisa de mudança na ponte. A tela mexe só no bloco JSON da ficha e mantém o resto do documento.
- **Repositórios** (`GET /api/projetos/:apelido/github/repositorios` com a chave, `POST …/repositorios`): a lista vem do GitHub com o token do projeto; o clone vai para `~/projetos/<apelido>/<repo>` em segundo plano, com o helper `~/acessos/bin/git-credencial-conta.sh <apelido>` (instalado pela implantação, 700) ligado no clone **na frente** do helper global da conta pessoal (provado na VPS: `credential.helper` vazio no local zera a lista) e a identidade do projeto. O primeiro é o principal e vira a pasta do projeto no registro, onde a Arquiteta trabalha; com mais de um, ela trabalha só no principal por enquanto.
- **Fichas à mão** com outra conta (o ctrle2, conta `pessoal` com Vercel e Railway) ficam só para ler: trocar a conta quebraria as outras integrações. Projeto antigo cuja pasta já é um repositório (laboratório, DKT, vps-teste) pode conectar o token e escolher o nível, mas não recebe repositórios novos, e o push dele continua com a credencial que já tinha.
- `npm run dev` traz um GitHub de mentira (qualquer `ghp_…`/`github_pat_…`, dois repositórios locais). 80 testes, entre eles um clone de verdade de um repositório local conferindo a ordem dos helpers e a identidade.
- **Achado, ainda aberto:** `~/mikoshi-web` (o código da plataforma) não está no piso do envelope; um agente poderia, em tese, mudar o código e esperar a próxima reinicialização para passar por cima da trava. Fechar isso é pôr `~/mikoshi-web` no piso, no envelope da v1.

**Fase 10, onboarding automático (2026-10-16)** (sem commit, esperando o teste do Jean). Decisões dele: atividade própria antes do pedido, com o ok do plano por enquanto, e a `.IA` fora do repositório como na v1.

- **O vazio que preenche:** o onboarding e o discovery da v1 eram ferramentas da Mikoshi local; sem o app, ninguém fazia. A metodologia não tem passo que confira a documentação antes da SPEC.
- **Quem detecta é a plataforma** (`servidor/onboarding.ts`), por arquivo: projeto criado pela tela sem `~/projetos/<apelido>/.IA/index.md` (a `.IA` do projeto, nova) ou com algum repositório clonado sem `<repo>/.IA/index.md`. Projetos antigos não entram.
- **Quem faz é a Arquiteta**, numa atividade própria ("Onboarding de <nome>"), pelo fluxo de sempre e com o ok do plano. O pedido de onboarding traz as instruções fixas: ler cada repositório sem mudar código, escrever a `.IA` de cada um no esqueleto v3 (com `environment/ambientes.json` no formato que `lerAmbientes` valida e só comandos de teste confirmados), escrever a `.IA` do projeto (o que é, os repositórios e como se ligam, as regras da ficha), não fazer commit nem push. Vai sem a mensagem literal do Jean, para o gate não mostrar o pedido dele como se fosse este. A ponte não muda.
- **A fila** (`~/mikoshi-web/fila/<apelido>.json`): o pedido do Jean espera; o despacho, a cada 5 s no servidor, sobe o primeiro pedido quando a Arquiteta está parada, sem pergunta aberta, sem atividade em curso e com a `.IA` pronta. Onboarding que terminou sem a `.IA` **bloqueia** a fila com o motivo, em vez de repetir em laço.
- **A `.IA` fora do git:** cada clone ganha `.IA/` no `.git/info/exclude` (nunca no `.gitignore`), como na v1. O clone do projeto Pessoal, anterior a esta fase, recebeu a linha à mão na implantação.
- **Na tela:** o bloco Documentação da Configuração mostra a `.IA` do projeto e de cada repositório (pronta ou falta), os pedidos na fila, o bloqueio, "Fazer/Refazer o onboarding" e "Tirar da fila" (`POST /api/projetos/:apelido/onboarding`). A Visão geral avisa quando falta documentação ou há pedido esperando, e a entrega diz que o pedido foi para a fila.
- `npm run dev`: a Arquiteta de mentira faz o onboarding depois do ok (escreve a `.IA`, conclui e libera a sessão), e o despacho sobe o pedido que esperava. Conferido no navegador de ponta a ponta. 87 testes.
- **Teste real no projeto Pessoal (2026-10-16), concluído às 17:55:** 12 arquivos (8 na `.IA` do `jean-pierre`, 4 na do projeto), `git status` vazio, `main` intacta, nenhuma branch nova publicada, dois comandos de teste provados (`node --check main.js`, `python3 -m json.tool vercel.json`), 12/12 fases com revisão final, US$ 9,04. O caminho com pedido na fila ainda não rodou de verdade (o onboarding foi disparado pelo botão).
- **O que o teste real trouxe, corrigido no mesmo dia:**
  - **Sessão que cai sem aviso:** o login do Claude Code na VPS tinha expirado; a sessão caiu em um segundo e a tela dizia "entregue". Agora `ultimaFalha` (`servidor/projetos.ts`) lê o fim do `.jsonl` e a Visão geral, a Configuração e a entrega mostram que a última sessão caiu, com o erro; erro de login vem com o que fazer (`ssh -t mikoshi claude`, `/login`).
  - **A semente:** `iniciar_atividade` recusa repositório sem `.IA/`, e criar a `.IA` é o trabalho do onboarding. A plataforma agora planta as pastas vazias do esqueleto v3 antes de cada onboarding (`plantarSemente`), como o onboarding da v1 fazia; só pastas, então a detecção (pelo `index.md`) continua dizendo "falta".
  - **Pergunta solta:** a Arquiteta perguntou antes de existir atividade, e a tela só mostrava perguntas dentro de uma. A Visão geral da workstation agora mostra a pergunta solta com o mesmo bloco de resposta (`POST /api/projetos/:apelido/responder`).
  - **Decisões como texto:** na ponte de verdade o `decisoes` do pedido de ok vem como um texto só, não lista; a página da atividade quebrava (tela preta). O bloco aceita os dois formatos.
  - A sessão da Arquiteta sobreviveu a três reimplantações seguidas: o `systemd-run --scope` funcionou como desenhado.
- **Aberto:** o bloco automático da v1 no `state/session.md` do projeto continua dizendo "executando" depois da conclusão (a v1 não limpa).
- **Regra de custo, validada no mesmo dia:** o pedido de onboarding passou a dizer quantos arquivos cada repositório versiona; em projeto pequeno (um repositório, até 40 arquivos) pede no máximo 3 fases, fases de documentação em Sonnet/Haiku, Opus só no review final, e que a Arquiteta leia o código uma vez e passe às fases o que elas precisam. Também passou a dizer se há pedido na fila só quando há (a frase fixa tinha feito a Arquiteta escrever um pedido inexistente no `session.md`). Refeito no Pessoal com a `.IA` antiga guardada em `~/mikoshi-web/backup/onboarding-pessoal-20261016-191640/`:

  | | 1º onboarding | 2º onboarding |
  |---|---|---|
  | Custo | US$ 9,04 | US$ 6,19 |
  | Fases (executor) | US$ 3,86 | US$ 2,91 |
  | Condução (Opus) | US$ 5,18 | US$ 3,29 |
  | Fases | 12 | 4 |
  | Arquivos repo / projeto | 8 / 4 | 10 / 4 |

  As fases já eram Sonnet no primeiro: a economia veio de menos fases e menos releitura. Mais da metade do custo que sobra é a condução, sempre em Opus. O segundo `ambientes.json` saiu com um campo `deploy` fora do formato da v1 e um `state/backlog.md`, que não é "só o presente".
- **Botão de onboarding:** só manda o modo "refazer" quando a `.IA` já existe; faltando, é o primeiro onboarding (no reteste, o modo refazer com a `.IA` vazia fez a Arquiteta estranhar o pedido).
- **Túnel:** os comandos de túnel do README e da implantação ganharam `ServerAliveInterval=30` (o túnel caiu parado uma vez).
- **Do teste do "Abre PR":** a atividade do README publicou a branch `chore/readme-data-curriculo` e tentou abrir o PR, mas o GitHub recusou com 403: o token do Pessoal não tem "Pull requests: Read and write". A tela pede essa permissão para o nível, mas não consegue conferir sozinha num token fine-grained. Sem merge; `main` intacta.

**Fase 11, variáveis de ambiente do projeto (2026-10-16)** (sem commit, esperando o teste do Jean). Pedido dele: na Configuração, um lugar para usuário e senha de banco, login da plataforma, servidor/SSH e VPN, por ambiente, tudo a nível de projeto.

- **Onde fica** (`servidor/variaveis.ts`): os valores em `~/acessos/<apelido>/segredos.env` (600, o arquivo que o G.22 já previa, no formato que os wrappers da ponte leem com `set -a; . arquivo`, valores entre aspas simples do shell); a organização (ambiente, grupo, descrição, se é segredo) em `~/acessos/<apelido>/variaveis.json`, sem valor nenhum. Variável que já estava no arquivo, escrita à mão, aparece como segredo, sem valor.
- **Na tela** (`web/src/ConfigVariaveis.tsx`): abas Desenvolvimento, Homologação, Produção e Geral; modelos Banco de dados (host, porta, base, usuário, senha), Login da plataforma (endereço, usuário, senha), Servidor e SSH, VPN e Variável avulsa; nomes gerados com o prefixo do ambiente e um identificador opcional (`PROD_ERP_DB_SENHA`); editar e remover. **Segredo é só de escrita**: a leitura nunca devolve o valor, só "definida"; deixar de ser segredo exige informar o valor de novo. Valor que não é segredo (host, porta, usuário, URL) aparece, para conferir.
- **A trava vale para ler e gravar** (`GET` e `POST /api/projetos/:apelido/variaveis`): a leitura traz valores que não são segredo, então também exige a chave do navegador.
- **Na ficha:** quando a ficha é da tela (conta `web-…`), ela ganha a seção "Variáveis de ambiente" com os nomes e as descrições, sem valores, entre marcas que a tela troca; a ponte põe a ficha no prompt, e a Arquiteta fica sabendo que existem. Ficha escrita à mão não é tocada.
- **O limite:** guardar não é usar. A ponte ainda não entrega o `segredos.env` às sessões; fazer o executor receber os valores (para rodar contra um banco, por exemplo) é uma mudança na ponte. Valor de uma linha só: chave privada SSH e arquivo de VPN ficam para depois.
- 96 testes; conferido na simulação (criar banco com identificador, editar só a descrição mantendo a senha, remover).

**Fase 12, repositórios sem principal, branch base e testes de navegador (2026-10-17)** (sem commit, esperando o teste do Jean).

- **Sem repositório principal:** o clone não marca principal. A pasta que a Arquiteta recebe é calculada (`atualizarPastaDoProjeto`): o próprio repositório quando há um só (é o que a Arquiteta de hoje sabe usar) e a pasta do projeto, acima deles, quando há vários. Com vários, a atividade comum leva a lista de repositórios à Arquiteta (`repositoriosDaArquiteta`: nome da pasta, base, só leitura e protegidos). Cada fase trabalha num repositório e cada repositório tocado ganha a sua branch. É a mudança na Arquiteta da v1 descrita em `docs/PLANO-MULTI-REPO.md` de lá, fases 1 a 7, feitas em 2026-10-18. O onboarding segue sem a lista, porque a .IA do projeto mora acima dos repositórios.
- **Branch base por repositório:** começa na branch padrão do remoto (`origin/HEAD`); a tela lista as branches do remoto (`git ls-remote` com a credencial do projeto, rota com a trava) e salva a escolhida na ficha e no `branchBase` de todos os ambientes do `ambientes.json` da `.IA` do repositório, que é de onde a Arquiteta de hoje lê (`criarBranchDaAtividade`). O pedido de onboarding manda usar essa base.
- **Testes de navegador:** a plataforma detecta Playwright ou Cypress em cada repositório, por arquivo (dependência no `package.json` ou arquivo de configuração, e o script que os roda). O pedido de onboarding manda rodá-los numa fase e registrar o comando exato em `comandosDeTeste` só se passarem — sem o registro a revisão não pode rodá-los, porque não estão entre os corredores que a v1 aceita por padrão — e anotar o que falta quando dependem de algo de fora (a aplicação rodando, homologação, VPN, login). A Configuração mostra "testes de navegador: Playwright" no repositório. A navegação de verdade pela Arquiteta, com a Cabine do G.9 (Chromium com Playwright e noVNC, que já roda na VPS) e um "entrar no ambiente" que lê as variáveis do projeto sem expor a senha ao modelo, fica para quando a ponte mudar.
- 99 testes; branch base e vários repositórios conferidos na simulação.
- **Azure DevOps (fase 13):** o bloco Git ganha o Azure DevOps ao lado do GitHub — organização mais token pessoal (PAT, escopo Code: Read & write), testado na API da organização e guardado como `AZURE_DEVOPS_PAT` na conta do projeto. A lista de repositórios junta os dois provedores; o clone do Azure sai pelo id do repositório na organização, nunca por um endereço vindo da tela. O helper de credencial (`git-credencial-conta.sh`) escolhe o token pelo servidor do git: `github.com` usa `GITHUB_PAT`, `dev.azure.com` e `*.visualstudio.com` usam `AZURE_DEVOPS_PAT`. Push e branch da atividade funcionam; abrir PR e merge no Azure pedem uma integração nova na ponte.
- **Vercel e Railway por projeto (fase 13):** um bloco por serviço na Configuração — token testado no serviço e guardado na conta do projeto (`VERCEL_TOKEN`, `RAILWAY_API_TOKEN`), nível (desligada, só leitura, total) e, na Vercel, os projetos liberados (nenhum marcado: todos os que o token enxerga), gravados em `integracoes.<serviço>` da ficha, no formato que a ponte já lê. Na Railway a ponte não aplica lista: o limite é o próprio token. Ficha feita à mão aparece como está e não muda pela tela. 105 testes.
- **VPN da REIN na VPS (2026-10-17):** openvpn3 v27.1 (repositório oficial da OpenVPN) e `mariadb-client` instalados na VPS; o perfil ReinVPN veio do host linux por cano direto (`~/acessos/rein/vpn/rein.ovpn`, 600, conferido por hash) e foi importado no openvpn3. `implantacao/vpn-openvpn3.sh` (subir, descer, estado, testar host:porta) sobe, opera e derruba, arma um desligamento em 5 min por timer do systemd e derruba na hora se o servidor mandar desviar todo o tráfego; `vpn-rein` é o atalho, com os alvos em `~/acessos/rein/vpn/alvos`. A VPN da REIN é dividida (10.11.0.0/24, 192.168.2.0/24, 192.168.8.0/24) e, pela regra da REIN, quem liga é o Jean.
- **VPN e banco na tela (2026-10-17):**
  - A seção VPN tem o bloco Conexão: o tipo (nenhuma, openvpn3 com o perfil importado na VPS, ou snx-rs pelo `vpn.sh` da ponte) e os host:porta a conferir, em `~/acessos/<apelido>/vpn/config.json`.
  - O **Testar conexão** sobe a VPN, confere cada endereço e derruba; se a VPN já estava de pé, deixa como estava.
  - A seção Base de dados monta um banco por prefixo das variáveis `<prefixo>DB_*`. O **Testar conexão** dele sobe a VPN do projeto, entra só lendo (versão e número de tabelas) e guarda o tipo em `<prefixo>DB_TIPO`. Os tipos são MariaDB/MySQL, pelo `mariadb-client`, e SQL Server, pelo `pdo_sqlsrv`.
  - A senha vai por arquivo de opções 600 ou pelo ambiente do processo, nunca na linha de comando nem na tela.
  - Um teste por vez em cada projeto, tudo atrás da trava: quem liga a VPN é quem aperta o botão.
- **Repositório só leitura e checkout da base (2026-10-17, `servidor/protecao.ts`):**
  - Trocar a branch base leva o clone para ela (fetch, checkout e avanço rápido), só sem mudança local.
  - **Só leitura:** o push vai para um endereço que não existe, e os ganchos `pre-commit` e `pre-push` recusam com o motivo.
  - **Arquivos protegidos:** ficam com permissão 000 no disco, saem do pedido do onboarding e entram na ficha como "não leia".
  - Na REIN, Ctrle e Core são só leitura; no Core ficam protegidos `app/config/config.php` e `app/config/integracao.php`.
- **A `.IA` em `docs/.IA`, no padrão da REIN (decisão do Jean, 2026-10-17):**
  - **Formato:** README, CONTEXTO, ARQUITETURA, PADROES, REGRAS-NEGOCIO, ANDAMENTO, decisoes/, atividades/, revisoes/, historico/ e rascunho/, em todos os projetos.
  - **Git:** versionada nos repositórios que podem commitar; `environment/`, `state/` e `rascunho/` são só desta máquina, no `.git/info/exclude`, porque o ambientes.json tem caminhos e host da VPS. Nos repositórios só leitura, a `docs/.IA` inteira é local.
  - **Formato antigo:** a `.IA` da raiz ainda vale onde existe e a nova não.
  - **Ponte da v1:** passa a resolver o caminho por `src/main/pastaIA.ts`. A worktree de cada fase recebe só as partes locais, e o que a fase escreve na parte versionada entra no diff dela.
  - **Rein:** a `.IA` do projeto veio do host linux para `~/projetos/rein/docs/.IA`.
- **Pedidos do Jean ainda abertos, com desenho proposto:** VPN por projeto por tipos conhecidos (`snx-rs`, `openvpn3`), nunca comando livre, pelo padrão do `vpn.sh` da v1 (sobe, faz uma operação, derruba); "Testar conexão" do banco com as credenciais salvas (o PHP da VPS tem o driver de SQL Server; Postgres e MySQL precisam de driver).

## 5. Critérios de aceite da versão

- **C1** Quando abro a plataforma pelo túnel, vejo todas as atividades em curso da VPS e o backlog, sem nenhuma chamada SSH do navegador.
- **C2** Quando abro uma atividade do backlog, vejo as fases com estado, tentativa, modelo e custo, o histórico completo e consigo abrir SPEC, PLAN, REVIEW, histórico e o diff de cada fase.
- **C3** Quando uma atividade está rodando no laboratório, o histórico e a trilha de fases mudam na tela em até 2 s do evento no JSONL, sem recarregar.
- **C4** Quando a Arquiteta pede o ok do plano, o workspace mostra SPEC, plano e decisões; ao aprovar, ela segue em até 5 s; ao reprovar com comentário, ela refaz o plano e a versão anterior continua visível.
- **C5** Quando a Arquiteta pergunta com opções, escolher uma opção ou escrever outra resposta chega a ela; reprovar ou responder vazio não envia.
- **C6** Nada na plataforma escreve na VPS além do `.resposta.json` e, ao abrir uma atividade pela home (fase 7), do pedido e dos arquivos da sessão daquele projeto em `sessoes/`; o repositório não contém nenhum segredo nem caminho de rede.
- **C8** (fase 8) Um processo na VPS que não tem a chave de um navegador liberado não consegue escrever nada pela plataforma; a aba Configuração mostra a ficha de acessos sem nenhum valor de segredo.
- **C7** (fase 7) Quando escrevo um pedido na home e entrego, a Arquiteta do projeto começa sem o app da v1, a atividade aparece na baia e a tela abre nela; com a Arquiteta ocupada no projeto, a home recusa e diz por quê.

## 6. Riscos e o que depende do Jean

- **Formato da pergunta pode mudar** se a ponte mudar: o servidor valida o JSON e mostra o cartão mesmo sem `opcoes` (como a ponte já tolera bundles antigos).
- **Duas telas respondendo** (app da v1 e web): a ponte resolve, a primeira vence; a web precisa tratar "pergunta já não existe" sem erro.
- **JSONL grande** (255 KB numa atividade de 16 min): o histórico é paginado por evento, nunca enviado inteiro de uma vez.
- **Do Jean:** escolher a direção visual (fase 2); rodar uma atividade real no laboratório para o teste da fase 6; decidir depois se a plataforma vai para domínio (fora desta versão).

## 7. O que esta versão prepara

A simplificação da comunicação Arquiteta × Claude Code (decisão 5) fica para depois, com a tela mostrando onde o custo e o tempo estão. Criar atividade pela tela, recado e assumir são a segunda versão e só precisam de endpoints novos sobre o mesmo servidor.
