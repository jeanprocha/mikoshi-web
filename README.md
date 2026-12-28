# mikoshi-web

A plataforma web da Mikoshi v2: mostra ao vivo tudo o que a Arquiteta faz numa atividade (fases, histórico, documentos) e deixa o Jean decidir o gate do plano e responder às perguntas dela. A Arquiteta é a da v1 e não muda; esta plataforma só lê as pastas dela e escreve a resposta no mesmo arquivo que o app da v1 escreve.

Plano: [`docs/PLANO-V1.md`](docs/PLANO-V1.md). Pesquisa de front: [`docs/PESQUISA-FRONT-2026-10.md`](docs/PESQUISA-FRONT-2026-10.md).

## Rodar

Requer Node 22.18 ou mais novo (roda TypeScript direto, sem build). No Windows, se o shell não achar o `node`, prefixar o PATH com `C:\Program Files\nodejs`.

```bash
npm install
npm test
npm run typecheck
```

Servidor contra as fixtures, em `http://127.0.0.1:47840`:

```bash
MIKOSHI_RAIZ=fixtures/raiz npm run servidor
```

Na VPS, contra os dados reais (padrão: o HOME do usuário):

```bash
npm run servidor
```

Variáveis: `MIKOSHI_RAIZ` (onde estão `atividades/`, `backlog/` e `mikoshi-ponte/sessoes/`), `MIKOSHI_PORTA` (47840), `MIKOSHI_HOST` (127.0.0.1; não mudar: o acesso de fora é por túnel SSH), `MIKOSHI_WEB` (pasta do front compilado; padrão `web/dist`).

Do PC, com o servidor rodando na VPS:

```bash
ssh -N -o ServerAliveInterval=30 -L 47840:127.0.0.1:47840 mikoshi
```

## Implantar na VPS

```bash
npm run implantar
```

Compila o front, copia o necessário para `~/mikoshi-web` na VPS `mikoshi` (ou `MIKOSHI_SSH`), instala a unidade `systemd --user` `mikoshi-web` e reinicia. Na VPS: `systemctl --user status mikoshi-web` e `journalctl --user -u mikoshi-web -f`.

Para abrir do PC, o túnel e depois `http://127.0.0.1:47840` (se a 47840 do PC estiver ocupada pelo `npm run dev`, use `-L 47841:127.0.0.1:47840` e abra a 47841):

```bash
ssh -N -o ServerAliveInterval=30 -L 47840:127.0.0.1:47840 mikoshi
```

### Liberar a escrita num navegador

Toda escrita (responder à Arquiteta, abrir atividade) exige a chave de um navegador liberado (`servidor/chaves.ts`). Na tela, "Liberar escrita" mostra o comando com o hash da chave deste navegador; rode no seu terminal e digite `sim`:

```bash
ssh -t mikoshi node --no-warnings mikoshi-web/servidor/chave.ts autorizar <hash> "PC"
```

`listar` mostra os liberados e `revogar "<nome>"` tira um. Os dois que mudam algo exigem terminal interativo.

## Front (fase 3)

React 19 + Vite + TypeScript em `web/`, no visual Strips Mono (`DESIGN.md`). Lista de atividades à esquerda; ao abrir, a ficha grande, a rota de fases (clicar filtra a frequência) e a frequência ao vivo pelo SSE. O endereço é `/a/<slug>`.

### A Frequência por perna (item 22 das pendências da v2)

Desde os agentes (G.29) a atividade muda de mãos várias vezes, e a lista plana ficou ilegível. Cada evento `agente` do JSONL abre uma **perna**, uma seção com cabeçalho fixo ao rolar: o papel (PO, Arquiteta · plano/triagem/fechamento, Techlead, QA), o modelo curto, a hora de início, a duração (até a próxima perna, até a conclusão ou, em curso, um relógio vivo), o custo da perna (a soma dos `uso` daquele papel no trecho; o do dev fica no fim da fase) e, quando o evento traz `sessao`, como a sessão nasceu (`sessão nova`, `retomada`, `fork`). Dentro da seção os **marcos** ficam à vista (falas de quem conduz, perguntas, gates, fases com o selo passou/falhou, triagem, veredito da QA, review com contagens, documentação, pendências, conclusão); cada corrida de linhas **mecânicas** (ferramentas, verificação do projeto, observação recusada, narração do dev e do revisor) recolhe numa linha "N passos mecânicos · ver". A fase em curso mostra um contador vivo no separador. JSONL sem `agente` (a Arquiteta de antes do G.29) cai numa seção única "Arquiteta".

Acima da rolagem, a barra **AGORA** (só com a atividade viva) diz a perna em curso, o que ela está fazendo (última ferramenta ou marco), há quanto tempo, e o que espera de você quando há pedido aberto. No cabeçalho da Frequência, os chips por papel (PO, Arq, Tech, QA, Dev, Revisor, Jean; só os que falam na atividade) filtram as linhas, e o botão "tudo / só marcos" mostra o mecânico em linha ou recolhido. A lógica (agrupar, duração, custo, filtro, blocos, o "agora") mora em `compartilhado/pernas.ts`, sem DOM, com testes em `testes/pernas.test.ts`.

### O ok da SPEC com as perguntas da PO (item 15)

Quando o `gate-spec` traz `spec.perguntas` (`[{ id, texto, opcoes: [{ rotulo, porque }], recomendacao? }]`), o cartão mostra cada pergunta com as opções em rádio (a recomendada já marcada) e um campo "outra resposta" (até 400 caracteres, vale mais que a opção). Aprovar ou devolver manda as respostas junto, em `respostas: { [id]: texto }`, e o servidor as grava no `.resposta.json` como `respostas` depois de conferir que o `id` existe na SPEC aberta. Sem `perguntas`, nada muda.

Desenvolvimento, com a atividade das fixtures acontecendo agora (um evento real a cada 2,5 s, pelo SSE de verdade):

```bash
npm run dev
```

Abre em `http://127.0.0.1:5173/`. `SIMULAR_INTERVALO_MS=400 npm run dev` acelera. Para produção, `npm run web:build` gera `web/dist`, que o servidor serve sozinho.

## API

| Rota | O que devolve |
|---|---|
| `GET /api/saude` | `{ ok, versao }` |
| `GET /api/atividades` | `{ emCurso, backlog }`, cada item um resumo (estado, fases, custo, pergunta aberta) |
| `GET /api/perguntas` | perguntas abertas de todos os projetos, com a atividade dona |
| `GET /api/atividades/:slug` | `{ resumo, atividade, pergunta, documentos, qa, pendencias, triagem }`; os três últimos são os arquivos dos agentes (G.29: `qa.json`, `pendencias.json`, `triagem.json`) já lidos e validados, `null` sem o arquivo. `resumo.agente` é o papel com a bola (`po`, `arquiteta`, `techlead` ou `qa`) |
| `GET /api/atividades/:slug/documentos` | a lista da gaveta: `SPEC.md`, `PLAN.md`, `REVIEW.md`, `QA.md`, `qa.json`, `pendencias.json`, `triagem.json`, `historico.md`, `JUIZ.md`, `atividade.json`, depois `fases/fase-N.diff`, `fases/review-N.md` e `fases/verificacao-fase-N.<antes\|depois>.json` (a verificação mecânica do projeto, G.29 bloco 1) por fase, depois `fases/doc-N.diff` (o snapshot de cada documentação que a Arquiteta fez por `documentar`, sem fase, G.29 bloco 1b; `documentacao: N` no item), e por fim `prompts/*.md` (item 19: o system prompt e o prompt de abertura de cada perna — `NN-<papel>[-<momento>].md`, `dev-fase-N[-tN].md`, `revisor-N.md`, `qa.md` —, um nível só, em ordem de nome). Fica fora `sessao.jsonl` (rota própria) e `provas/` |
| `GET /api/atividades/:slug/documentos/:caminho` | conteúdo de `SPEC.md`, `PLAN.md`, `fases/fase-N.diff`, `fases/doc-N.diff`, `prompts/02-arquiteta-plano.md` etc. Na gaveta, um prompt abre em texto mono com as seções `## System prompt` e `## Prompt de abertura` recolhíveis, e o nome dele diz a perna ("Prompt 02 · Arquiteta · plano", "Pacote do dev · fase 3 · t1") |
| `GET /api/atividades/:slug/historico?desde=&limite=` | eventos do JSONL da atividade, paginados por `seq` |
| `GET /api/atividades/:slug/eventos` | SSE: `atividade` (estado; reenviado também quando muda o `qa.json`, a `triagem.json` ou a `pendencias.json`), `evento` (com `id` = `seq`), `reiniciar`; retoma com `Last-Event-ID` |
| `GET /api/projetos` | os projetos de `~/mikoshi-web/projetos.json` (ou das pastas de `~/projetos/`), cada um com `arquiteta` (`livre`, `trabalhando`, `espera-voce`), contagens e as três atividades mais recentes |
| `POST /api/projetos/:apelido/atividades` | abre uma atividade nova sem o app da v1. Corpo `{ pedido }` (até 20 mil caracteres). Grava `sessoes/arq-<apelido>.pedido.json` no formato da v1, limpa a sessão anterior, zera o `.jsonl` e sobe a Arquiteta no tmux por `systemd-run --user --scope`. Exige a chave de um navegador liberado, JSON e mesma origem; recusa (409) com a Arquiteta já de pé no projeto. |
| `GET /api/chave` | `{ liberado, nome }`: se a chave que este navegador manda em `x-mikoshi-chave` está liberada |
| `GET /api/projetos/:apelido/configuracao` | a ficha de acessos (`~/acessos/<apelido>/ACESSOS.md`), a política do bloco JSON e os **nomes** das variáveis da conta e dos segredos do projeto, nunca os valores |
| `GET /api/projetos/:apelido/qa` | a ficha de QA: o `docs/.IA/environment/navegador.json` do projeto (o que `testar_na_tela` e `chamar_api` leem) já lido, mais os nomes dos ambientes do `ambientes.json` e os **nomes** das variáveis do `segredos.env`. Leitura livre, como as decisões |
| `POST /api/projetos/:apelido/qa` | grava a ficha inteira: `{ hosts, logins: [{ nome, url?, segredos?: { url?, usuario?, senha? }, passos, entrouQuando, hosts? }], ambienteDeTeste?, podeCriarDados?, dadosDeTeste?: { criar, limpar }, observacoes? }`. `hosts` e `logins` seguem o esquema da ponte (um login sem `passos` ou `entrouQuando` é recusado, porque a ponte recusaria a ficha inteira); `segredos` são nomes de variáveis, nunca valores. Campo que a tela não conhece é preservado. Exige a chave de um navegador liberado; recusa (409) projeto sem pasta nesta máquina e arquivo que não abre como JSON |
| `POST /api/projetos/<apelido>/tasks-azure/cards/<id>/ler` | lê um card do Azure agora: todos os comentários, imagens e anexos (baixados para `referencia-do-azure/anexos/<id>/`). Mesma autorização das rotas que escrevem: a chave de um navegador liberado |
| `POST /api/projetos/:apelido/console-banco/lote` | até 20 escritas numa transação só, tudo ou nada (só MariaDB, só onde o console já escreve). Corpo `{ prefixo, comandos: [{ sql, linhasEsperadas }], gravar?, porque, card?, origem? }`. A prévia roda sempre; com `gravar: true` só grava se cada instrução mudar exatamente as linhas esperadas. UPDATE/DELETE sem WHERE é recusado; cada instrução vai para `consultas/<projeto>.jsonl`. `gravacao-incerta` (502) é o único erro que não garante que nada ficou. Exige a chave de um navegador liberado, JSON e mesma origem. |
| `POST /api/atividades/:slug/responder` | grava `sessoes/arq-<apelido>.resposta.json` no formato da v1. Corpo `{ tipo: "gate", perguntaId, decisao, comentario, respostas? }` ou `{ tipo: "pergunta", perguntaId, opcao?, texto? }`. `respostas` (item 15) é `{ [id]: texto }` para as `spec.perguntas` do `gate-spec`: id que não existe ou texto acima de 400 caracteres é recusa (400); o que sobra vai no arquivo como `respostas`. Exige a chave de um navegador liberado (401 `sem-chave`), JSON e mesma origem; recusa (409) pergunta que mudou, resposta ainda não lida e sessão tmux parada. `MIKOSHI_CHECAR_SESSAO=0` pula a conferência do tmux fora da VPS. |

A seção **QA** da Configuração (G.29, melhorias por agente §5 item 1) preenche a ficha de QA por projeto: hosts de tela e de API, o login de teste (usuário e senha pelo NOME da variável do `segredos.env`), o ambiente de teste, se pode criar dados e como, e observações. É o `navegador.json` que a ponte já lê; os campos novos (`ambienteDeTeste`, `podeCriarDados`, `dadosDeTeste`, `observacoes`) ela passa a ler nos próximos passos.

## Fixtures

`fixtures/raiz` imita o HOME da VPS (com `mikoshi-web/projetos.json`: laboratorio, demo e sandbox, este livre para abrir atividade na simulação): três atividades reais do projeto laboratorio trazidas do backlog, e três "vivas" montadas a partir delas (uma executando com pergunta aberta, uma esperando o ok do plano, uma registrada). Desde o G.29 há mais três vivas, uma por agente, cada uma num projeto próprio (o JSONL vivo é um por projeto): `ctrle2` em `qa` com o veredito reprovado e a fase de correção que ele abriu, `vps-teste` com o techlead e uma triagem aberta (e, dos blocos 1 e 1b do G.29, a fase 7 que o techlead abriu por conta própria — `origem: techlead`, com `padroes` e a verificação do projeto com falha nova — mais os eventos `correcao-do-techlead` e `verificacao-da-fase` no JSONL), `rein` em `revisao` com a QA aprovada, duas pendências (uma virou a registrada `rein-2026-10-27-readme-vencidas-e-todas`), a documentação `d-1` que a Arquiteta fez por `documentar` (`documentacoes` no atividade.json, `fases/doc-1.diff`, e os eventos `observacao-recusada` e `documentacao-feita` no JSONL) e os prompts das duas primeiras pernas em `prompts/` (item 19). Nas três, os eventos `agente` trazem `momento` (na Arquiteta) e `sessao` (`nova`, `fork` para o techlead, `retomada`), e há eventos `uso` por perna, para a Frequência por perna (item 22) mostrar duração, custo e como a sessão nasceu. Na simulação (`npm run dev`) a `rein` pede o ok do merge 12 s depois de subir, para ver o cartão com a QA e o bloco "Documentação escrita pela arquiteta". Para regenerar as vivas: `node scripts/montar-vivas.mjs`. Para atualizar as atividades reais: `bash scripts/trazer-fixtures.sh` (só lê a VPS; confere segredos antes de terminar).

## Estrutura

```
servidor/      config, atividades, documentos, historico, seguidor (tail do JSONL), http (rotas + SSE), principal
compartilhado/ tipos que o servidor entrega e o front lê; linhas.ts, o normalizador do histórico; pernas.ts, a Frequência por perna (item 22); agentes.ts, a leitura do papel e dos arquivos dos agentes (G.29)
web/           o front React (src/) e o build (dist/)
testes/     node:test contra cópias temporárias das fixtures
scripts/    trazer-fixtures.sh, montar-vivas.mjs, simular-ao-vivo.ts, dev.ts, implantar.sh
implantacao/ a unidade systemd --user da VPS
docs/       plano e pesquisa
```
