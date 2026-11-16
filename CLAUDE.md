# mikoshi-web

A plataforma web da Mikoshi v2: mostra ao vivo o trabalho da Arquiteta (fases, histórico, documentos) e deixa o Jean decidir, pedir e conversar. Lê o que o repositório irmão `mikoshi` (a ponte, em `~/mikoshi-ponte` na VPS) grava; não roda a Arquiteta.

## Comandos
- Requer Node 22.18 ou mais novo: roda TypeScript direto, sem build do servidor. O front (`web/`) é React + Vite.
- Testes: `npm test` (`node:test`, em série; cerca de 2 min). Um arquivo só: `node --test testes/gate.test.ts` (1 s).
- Tipos: `npm run typecheck` (servidor e front; cerca de 15 s).
- Tela: `npm run test:tela` (Playwright + axe, sobre o front compilado e as fixtures). Referências de imagem só valem nesta máquina: em outra, ou ao mudar a tela de propósito, `npm run test:tela:atualizar`.
- Verificação antes de commitar: `npm run typecheck` e `npm test`; `npm run test:tela` se mexeu em tela.
- Servidor contra fixtures: `npm run servidor:fixtures` (porta 47840). Com atividade viva simulada e front com recarga: `npm run dev`. Envs e rotas: README.
- Implantar: `bash scripts/implantar.sh --seco` antes de `npm run implantar` (ver Armadilhas).

## Regras de ouro
- Há duas cascas, escolhidas pela largura: até 860 px a do celular (`web/src/celular/`), acima disso a mesa. As duas usam os mesmos componentes de conteúdo, então mexer num componente compartilhado muda as duas. Mudança de celular não pode alterar a mesa; as referências do projeto `desktop` em `testes-tela/` pegam essa regressão.
- O que a ponte grava e a web lê é um contrato: os tipos e o normalizador do diário ficam em `compartilhado/` (`tipos.ts`, `linhas.ts`). Evento novo da ponte precisa de linha nova em `compartilhado/linhas.ts`, com teste (`testes/linhas.test.ts`); sem isso a tela o ignora.
- `compartilhado/` não depende de Node nem de DOM: roda no servidor, no navegador e nos testes.
- Botão de "próximo passo" (recomendação, ver cartão, respostas prontas) só envia texto ao chat. Nenhum botão ou rótulo pode fingir uma ação da plataforma ("Aprovei", "Disparei"): os oks são cliques do Jean nos controles próprios.
- A web é o único foco: nenhum texto, recusa ou fluxo pode mandar o Jean para o app desktop da v1.
- Toda escrita (responder, abrir atividade) exige a chave de um navegador liberado (`servidor/chaves.ts`), JSON e mesma origem. Rota nova que escreve segue o mesmo.
- Cores e tipografia vêm dos tokens de `DESIGN.md`: amarelo é só "a vez do Jean", vermelho é só erro; nunca como cor de texto ou enfeite.

## Armadilhas que mais pegam
- Implantar não é inofensivo: o `implantar.sh` pode regravar os scripts de VPN e de git em `~/acessos/bin` da VPS. Uma versão antiga já derrubou a VPN de uma atividade viva. Rode `--seco`, leia a linha "VPN:" e, se disser "mudaria", descubra quem instalou a versão que está lá antes de seguir.
- A implantação é do commit `HEAD`, não da árvore de trabalho: recusa mudança sem commit nos caminhos que vão ao ar. O arquivo `COMMIT` em `~/mikoshi-web` diz o que está no ar; a pasta anterior fica em `~/mikoshi-web-backup-*`.
- O servidor escuta só em 127.0.0.1 (`MIKOSHI_HOST`; não mudar). Acesso de fora é por túnel ou pelo domínio atrás do Access.
- `npm run servidor:fixtures` usa a porta 47840 e o `npm run dev` também a 5173; processo de teste ou túnel `ssh` esquecido em segundo plano segura a porta.
- Os testes de tela usam a porta 47861 e geram `testes-tela/resultado/` (fora do git). Fonte e sistema mudam o desenho: diferença de pixel em outra máquina não é defeito.
- Fixtures reais vêm da VPS por `scripts/trazer-fixtures.sh` (só lê, confere segredo); as "vivas" se regeneram com `node scripts/montar-vivas.mjs`. Não edite à mão.
- Windows: o PATH do shell pode estar velho, então prefixe `C:\Program Files\nodejs`. Heredoc grande no Bash quebra; escreva arquivos com a ferramenta de escrita. O repositório é LF (`.gitattributes`); no Windows alguns arquivos aparecem em CRLF, então não faça `replace` de duas linhas sem tolerar `\r`.
## Onde está o conhecimento
- `README.md`: rodar, implantar, liberar escrita num navegador, API (rotas), fixtures.
- `PRODUCT.md`: para quem é, o que a plataforma é e não é. `DESIGN.md`: tokens, componentes e as Regras do visual (celular e mesa).
- `docs/`: hoje só `PLANO-V1.md`, `PESQUISA-FRONT-2026-10.md`, `DIRECOES-FASE-2.md`, `INTERACOES.md` e `docs/direcoes/`. Não há `docs/README.md` nem `docs/.IA`: este repositório ainda não tem as duas bases no padrão. O contrato com a ponte está no código de `compartilhado/`; as instruções do repositório irmão, em `mikoshi/CLAUDE.md`.
- Plano de atividade, diário e relatório de review nunca ficam no repositório.
- Comente o PORQUÊ no código (regra, decisão, armadilha), não o "o quê".
