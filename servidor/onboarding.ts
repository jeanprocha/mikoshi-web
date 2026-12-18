// O onboarding automático de um projeto novo: antes da primeira atividade (ou
// quando um repositório entra sem `.IA`), a Arquiteta escreve a documentação
// canônica do projeto, numa atividade própria. O pedido do Jean espera numa
// fila e sobe sozinho quando o onboarding termina.
//
// Quem DETECTA é a plataforma, por arquivo (não esquece); quem FAZ é a
// Arquiteta, pelo fluxo de sempre, com o ok do plano. A ponte não muda: o
// onboarding chega como um pedido com instruções fixas.
//
//   ~/projetos/<apelido>/docs/.IA/          a .IA do projeto: o que ele é e como os repositórios se ligam
//   ~/projetos/<apelido>/<repo>/docs/.IA/   a .IA de cada repositório
//   ~/mikoshi-web/fila/<apelido>.json       os pedidos esperando o onboarding
//
// Vale só para projeto criado pela tela; os antigos seguem como estão.
//
// As duas bases (skill padrao-ia): a da verdade é a `docs/` do repositório-dono e só entra com o ok de uma pessoa, então
// o onboarding não a escreve; a de conhecimento é o `CLAUDE.md` e a `docs/.IA` enxuta (README, ARMADILHAS, decisoes/) de
// cada repositório, e o PROJETO tem só o `CLAUDE.md` na raiz. A `.IA` é versionada nos
// repositórios que podem commitar; nos só leitura não há. O que é só da
// Mikoshi nesta máquina (`environment/`, `state/`, `rascunho/`) fica fora
// do git pelo `.git/info/exclude`: o ambientes.json tem caminhos e host da VPS.
// A `.IA` na raiz (formato antigo da v1) ainda é lida onde já existe.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { EstadoOnboarding, NivelGit, Projeto } from '../compartilhado/tipos.ts'
import { ESTADOS_ATIVOS, listar } from './atividades.ts'
import { caminhos } from './config.ts'
import { estadoGit, garantirExcludeDaIA } from './gitprojeto.ts'
import { aplicarRegras } from './protecao.ts'
import { chaveDe, criarRecebida, type Lancar, lancarArquiteta, lerProjetos } from './projetos.ts'
import { recusaDoExecutor } from './executor.ts'
import type { ChecarSessao } from './respostas.ts'

type Fila = { pedidos: { pedido: string; em: string }[]; onboardingEm: string | null; bloqueio: string | null }

const caminhoFila = (raiz: string, apelido: string) => join(raiz, 'mikoshi-web', 'fila', `${apelido}.json`)
/** Onde a .IA de uma pasta mora: `docs/.IA`; a `.IA` na raiz (formato antigo da v1) só quando já existe e a nova não. */
export function pastaIA(pasta: string): string {
  const nova = join(pasta, 'docs', '.IA')
  if (existsSync(nova)) return nova
  return existsSync(join(pasta, '.IA', 'index.md')) ? join(pasta, '.IA') : nova
}
export const iaDoProjeto = (raiz: string, apelido: string) => pastaIA(pastaDoProjeto(raiz, apelido))
/** README.md no padrão novo; index.md no formato antigo. */
const pronta = (ia: string) => existsSync(join(ia, 'README.md')) || existsSync(join(ia, 'index.md'))
/** A pasta do projeto, acima dos repositórios. */
export const pastaDoProjeto = (raiz: string, apelido: string) => join(raiz, 'projetos', apelido)
/**
 * O projeto está pronto com a .IA (README/index) OU só com o `CLAUDE.md` na raiz. Pelo padrão novo das duas bases o projeto
 * não tem README na .IA — a `.IA` da raiz pode ter só `environment/` e `state/` —, e exigi-lo mandaria refazer o onboarding
 * de um projeto que já tem o CLAUDE.md.
 */
const projetoPronto = (raiz: string, apelido: string) => pronta(iaDoProjeto(raiz, apelido)) || existsSync(join(pastaDoProjeto(raiz, apelido), 'CLAUDE.md'))
/** O que a Arquiteta precisa para trabalhar no repositório: os ambientes e os comandos de teste. */
const comAmbiente = (ia: string) => existsSync(join(ia, 'environment', 'ambientes.json'))

export function lerFila(raiz: string, apelido: string): Fila {
  try {
    const j = JSON.parse(readFileSync(caminhoFila(raiz, apelido), 'utf8')) as Partial<Fila>
    return { pedidos: Array.isArray(j.pedidos) ? j.pedidos : [], onboardingEm: j.onboardingEm ?? null, bloqueio: j.bloqueio ?? null }
  } catch {
    return { pedidos: [], onboardingEm: null, bloqueio: null }
  }
}

function gravarFila(raiz: string, apelido: string, f: Fila) {
  const arquivo = caminhoFila(raiz, apelido)
  mkdirSync(dirname(arquivo), { recursive: true })
  const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, JSON.stringify(f, null, 2) + '\n')
  renameSync(temporario, arquivo)
}

export function estadoOnboarding(raiz: string, apelido: string): EstadoOnboarding {
  const projeto = lerProjetos(raiz).find((p) => p.apelido === apelido) ?? null
  const aplica = !!projeto?.criadoEm
  const iaProjeto = iaDoProjeto(raiz, apelido)
  const repositorios = aplica
    ? estadoGit(raiz, apelido)
        .repositorios.filter((r) => r.estado === 'pronto')
        .map((r) => {
          const nav = testesDeNavegador(r.pasta)
          const ia = pastaIA(r.pasta)
          // Para o onboarding, o repositório em que só se escreve numa pasta (o Ctrl-e, em api/v1) é referência como
          // o só leitura: ele é de outra equipe e não ganha docs/.IA nossa. Sem isto, tirar o "só leitura" do Ctrl-e
          // (2026-10-22) disparou um onboarding da REIN e plantou docs/.IA nele.
          const referencia = r.somenteLeitura || (r.escritaSoEm?.length ?? 0) > 0
          return { url: r.url, pasta: r.pasta, ia, pronta: pronta(ia), ambiente: comAmbiente(ia), ...(r.branchBase ? { branchBase: r.branchBase } : {}), ...(referencia ? { somenteLeitura: true } : {}), ...(r.protegidos?.length ? { protegidos: r.protegidos } : {}), ...(nav ? { navegador: nav } : {}) }
        })
    : []
  const fila = lerFila(raiz, apelido)
  return {
    aplica,
    projeto: { pasta: iaProjeto, pronta: aplica && projetoPronto(raiz, apelido) },
    repositorios,
    // Repositório que pode commitar também precisa do environment/; só leitura, só da documentação.
    // Só leitura é referência (decisão do Jean, 2026-10-17): não exige docs/.IA própria.
    falta: aplica && (!projetoPronto(raiz, apelido) || repositorios.some((r) => !r.somenteLeitura && (!r.pronta || !r.ambiente))),
    fila: { pedidos: fila.pedidos.map((p) => ({ resumo: p.pedido.replace(/\s+/g, ' ').slice(0, 140), em: p.em })), onboardingEm: fila.onboardingEm, bloqueio: fila.bloqueio }
  }
}

const NIVEL_TEXTO: Record<NivelGit, string> = {
  'so-local': 'só local (commit sem push)',
  'branch-da-atividade': 'branch da atividade (push só da branch; PR e merge são do Jean)',
  'abre-pr': 'abre PR (publica a branch e abre o PR; o merge é do Jean)',
  'merge-autonomo': 'merge autônomo (PR e merge depois da revisão)'
}

/**
 * Os testes de navegador de um repositório, por arquivo: Playwright ou Cypress,
 * pela dependência no package.json ou pelo arquivo de configuração. Vai no
 * pedido de onboarding como pista certa (a Arquiteta não precisa adivinhar) e
 * aparece na Configuração. Nenhum dos dois está entre os corredores que a v1
 * aceita por padrão (`comandosDeTeste.ts`): o comando só roda na revisão se o
 * onboarding o registrar, exato, no ambientes.json.
 */
export function testesDeNavegador(pasta: string): { ferramenta: 'Playwright' | 'Cypress'; onde: string; script: string | null } | null {
  let pacote: { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts?: Record<string, string> } = {}
  try {
    pacote = JSON.parse(readFileSync(join(pasta, 'package.json'), 'utf8'))
  } catch {
    /* sem package.json: só os arquivos de configuração contam */
  }
  const deps = { ...(pacote.dependencies ?? {}), ...(pacote.devDependencies ?? {}) }
  const scripts = pacote.scripts ?? {}
  const scriptCom = (re: RegExp) => Object.entries(scripts).find(([, cmd]) => re.test(String(cmd)))?.[0] ?? null
  for (const [ferramenta, dep, configs, re] of [
    ['Playwright', ['@playwright/test', 'playwright'], ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs', 'playwright.config.cjs'], /\bplaywright\s+test\b/],
    ['Cypress', ['cypress'], ['cypress.config.ts', 'cypress.config.js', 'cypress.config.mjs', 'cypress.config.cjs', 'cypress.json'], /\bcypress\s+run\b/]
  ] as const) {
    const config = configs.find((c) => existsSync(join(pasta, c)))
    const temDep = dep.some((d) => d in deps)
    if (config || temDep) return { ferramenta, onde: config ?? 'package.json', script: scriptCom(re) }
  }
  return null
}

/** Até quantos arquivos versionados um projeto de um repositório conta como pequeno. */
const LIMITE_PEQUENO = 40

/** Quantos arquivos o git do repositório versiona; `null` se não deu para contar. */
function arquivosVersionados(pasta: string): number | null {
  try {
    return execFileSync('git', ['-C', pasta, 'ls-files'], { timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .split('\n')
      .filter(Boolean).length
  } catch {
    return null
  }
}

/** O pedido que a Arquiteta recebe para fazer o onboarding. US$ 9 no primeiro teste real, para um site de três arquivos: daí as regras de custo. */
export function pedidoDeOnboarding(raiz: string, projeto: Projeto, refazer = false): string {
  const e = estadoOnboarding(raiz, projeto.apelido)
  const git = estadoGit(raiz, projeto.apelido)
  const nome = projeto.nome ?? projeto.apelido
  const tamanhos = e.repositorios.map((r) => arquivosVersionados(r.pasta))
  const total = tamanhos.reduce<number>((s, n) => s + (n ?? 0), 0)
  const pequeno = e.repositorios.length <= 1 && total > 0 && total <= LIMITE_PEQUENO
  const repos = e.repositorios.length
    ? e.repositorios
        .map((r, i) => `- ${r.url.replace(/\.git$/, '')}, em \`${r.pasta}\`${tamanhos[i] !== null ? `, ${tamanhos[i]} ${tamanhos[i] === 1 ? 'arquivo versionado' : 'arquivos versionados'}` : ''}${r.branchBase && r.somenteLeitura ? `, na branch \`${r.branchBase}\`` : ''}${r.branchBase && !r.somenteLeitura ? `, branch base \`${r.branchBase}\` (de onde nascem as branches das atividades: use essa como branchBase em todos os ambientes do ambientes.json)` : ''}${r.somenteLeitura ? ', **SÓ LEITURA, só referência**: não documente, não crie docs/.IA nele e nenhuma fase faz commit, push, branch ou PR; consulte o código dele só se precisar entender uma integração (a .IA do projeto já diz o que ele é)' : ''}${r.protegidos?.length ? `, **arquivos protegidos — não leia, não abra, não cite e não tente mudar a permissão deles**: ${r.protegidos.map((x) => `\`${x}\``).join(', ')} (estão sem permissão de leitura de propósito; documente o que eles configuram pelo uso no código, nunca pelo conteúdo)` : ''}: ${r.somenteLeitura ? 'fica como está' : r.pronta ? `docs/.IA existe${refazer ? ' (revise e atualize)' : ' (não reescreva)'}${!r.somenteLeitura && !r.ambiente ? ', FALTA o environment/' : ''}` : 'SEM docs/.IA'}`)
        .join('\n')
    : '- nenhum repositório ainda (escreva só o CLAUDE.md do projeto, dizendo isso)'
  // Só diz que há pedido esperando quando há: no primeiro teste real, a frase
  // fixa fez a Arquiteta escrever no session.md um pedido que não existia.
  const naFila = lerFila(raiz, projeto.apelido).pedidos.length
  const fila = naFila
    ? `${naFila === 1 ? 'Um pedido do Jean espera' : `${naFila} pedidos do Jean esperam`} numa fila e ${naFila === 1 ? 'começa' : 'começam'} sozinho${naFila === 1 ? '' : 's'} quando você concluir esta.`
    : 'Não há pedido do Jean esperando por esta atividade: ela foi disparada direto.'
  // Testes de navegador: a plataforma já sabe quais repositórios têm; a regra é
  // só registrar o que passa de verdade, e anotar o que depende de fora.
  const comNavegador = e.repositorios.filter((r) => r.navegador)
  const navegador = comNavegador.length
    ? `5. Testes de navegador. ${comNavegador
        .map((r) => `\`${basename(r.pasta)}\` tem ${r.navegador!.ferramenta} (${r.navegador!.onde}${r.navegador!.script ? `, script \`npm run ${r.navegador!.script}\`` : ''})`)
        .join('; ')}. Numa fase, rode os testes de navegador de cada um (${comNavegador.some((r) => r.navegador!.ferramenta === 'Playwright') ? '`npx playwright test --reporter=line` para Playwright' : ''}${comNavegador.some((r) => r.navegador!.ferramenta === 'Cypress') ? '`npx cypress run` para Cypress' : ''}, ou o script do package.json). Se o navegador do Playwright faltar, a fase pode rodar \`npx playwright install chromium\` e anotar isso. Se passarem, registre o comando EXATO em \`comandosDeTeste\` do ambientes.json: sem isso a revisão não pode rodá-los, porque eles não estão entre os comandos de teste aceitos por padrão. Se dependerem de algo de fora (a aplicação rodando, homologação, VPN, um login), NÃO registre: escreva no ambiente.md o que falta para rodarem e ponha isso nos abertos.

`
    : ''
  const soAmbiente = e.projeto.pronta && e.repositorios.every((r) => r.somenteLeitura || r.pronta)
  const custo = soAmbiente && !refazer
    ? `A documentação já existe: o que falta é só o environment/ dos repositórios que podem commitar (${e.repositorios.filter((r) => !r.somenteLeitura && !r.ambiente).map((r) => basename(r.pasta)).join(', ') || 'nenhum'}). Faça NO MÁXIMO uma fase por repositório (podem ser paralelas), cada uma descobrindo e RODANDO os comandos de instalar, rodar e testar, e escrevendo ambiente.md e ambientes.json. Não reescreva nada da docs/.IA existente.`
    : pequeno
    ? `Este projeto é pequeno (${total} ${total === 1 ? 'arquivo versionado' : 'arquivos versionados'}). Faça NO MÁXIMO 3 fases: (1) environment/ (ambiente.md e ambientes.json), rodando os comandos candidatos; (2) o resto da docs/.IA e o CLAUDE.md do repositório; (3) o CLAUDE.md do projeto.`
    : 'Agrupe o trabalho em poucas fases, por domínio da .IA, e não em uma fase por arquivo.'
  return `Onboarding do projeto ${nome} (apelido \`${projeto.apelido}\`). ${refazer ? 'O Jean pediu para refazer o onboarding: revise a .IA que existe e atualize o que o código mostrar diferente.' : 'É a primeira vez da Arquiteta neste projeto, ou entrou um repositório sem documentação.'}

Esta atividade NÃO muda código, não faz commit e não faz push: a documentação nova fica na cópia de trabalho de cada repositório, para o Jean revisar e commitar. Ela destila, do que já existe e do código, a base de conhecimento (CLAUDE.md e docs/.IA) que as próximas atividades vão ler. ${fila}

Custo: documentação não precisa do modelo mais caro. ${custo} As fases que só escrevem documentação vão em Sonnet (Haiku para os arquivos curtos, como o README.md de índice e o ambiente.md); Opus só no review final, que é regra do método. Abra a atividade logo e conheça o código antes de planejar pelo observar_projeto: cada chamada é um observador Sonnet que devolve só o que você pediu, então junte até 10 comandos por objetivo. Passe a cada fase o que ela precisa saber, para as fases não relerem o repositório inteiro.

Título da atividade: "Onboarding de ${nome}".

Repositórios do projeto:
${repos}

O que fazer:

1. Conheça cada repositório que pode commitar lendo o código (pode usar fases só de leitura; nos que já têm docs/.IA, comece por ela): stack e versões, como instalar, como rodar, como testar, estrutura de pastas, convenções que o código já segue, integrações externas e o que parece inacabado.

2. Siga o padrão das duas bases (skill \`padrao-ia\`; docs/PADRAO-IA.md no repositório mikoshi), em português, e NADA gerado do zero: destile o que já existe (docs/, docs/.IA, README, comentários) e o que o código deixa claro. O que você não consegue afirmar com segurança não entra: vira "aberto" no resumo final.
   - BASE DA VERDADE (a \`docs/\` do repositório-dono do projeto: produto e regras de negócio, arquitetura, integrações, infra, decisões): esta atividade NÃO a escreve, porque ela só entra com o ok de uma pessoa, num merge. Se já existe, apenas aponte para ela. Se faltar, liste nos abertos o que você viu e mereceria entrar (regras de negócio, contratos com sistemas externos), sem criar o arquivo.
   - BASE DE CONHECIMENTO, em cada repositório que pode commitar: \`CLAUDE.md\` na raiz pelo molde do §8 do padrão (até 120 linhas: comandos exatos — instalar, testar, com o tempo que leva e como rodar um arquivo só, lint, build —; regras de ouro fora do padrão, cada uma com o teste ou hook que a garante; armadilhas que mais pegam, uma linha cada; onde está o conhecimento), e \`AGENTS.md\` com duas linhas apontando para ele. E \`docs/.IA/\` com \`README.md\` (até 40 linhas: o que é, para quem, o mapa da pasta e onde está a base da verdade), \`ARMADILHAS.md\` (o que já fez alguém errar: sintoma, causa, como evitar) e \`decisoes/\` (só decisões de desenvolvimento: ADR de uma página, AAAA-MM-DD-titulo.md, nunca editada). Regra de negócio NÃO mora na .IA (não crie REGRAS-NEGOCIO.md): é da base da verdade.
   - NÃO entram em nenhuma das duas: visão geral do código, mapa de pastas, inventário de rotas/telas/arquivos, contagens, cabeçalho "revisado contra o commit", ANDAMENTO, revisões, histórico, planos de atividade. Regra que precisa valer sempre vira teste ou lint (anote como aberto), não texto. Nenhum segredo, host real, IP interno ou dado de cliente.
   Repositório que JÁ TEM CLAUDE.md ou docs/.IA: não reescreva; acrescente só o que falta no molde. Repositório SEM eles: crie no molde, com o que o código deixa claro — pouco e certo vale mais que muito.
   Em todo repositório que pode commitar, crie também \`docs/.IA/environment/\`, que é só da Mikoshi e LOCAL (já está no \`.git/info/exclude\`; não versione): \`ambiente.md\` (como instalar, rodar e testar nesta VPS) e \`ambientes.json\` no formato que \`lerAmbientes\` valida (\`host\`, \`pasta\` e \`branchBase\` obrigatórios; \`comandosDeTeste\` com os comandos EXATOS, sem \`cd\`, pipe, \`timeout\` ou \`2>&1\`, e só os que você confirmou rodando numa fase).
   Toda fase que escreve na docs/.IA, no CLAUDE.md ou no AGENTS.md leva \`documentacao: true\` no definir_fases: só fase de documentação escreve ali (o envelope recusa nas outras).

3. O PROJETO (a pasta \`${pastaDoProjeto(raiz, projeto.apelido)}/\`, acima dos repositórios e fora de qualquer git) tem só o \`CLAUDE.md\` na raiz, pelo molde do §9 (até 80 linhas: os repositórios e o papel de cada um, qual é o repositório-dono da base da verdade, como se ligam, e o que vale para todos — VPN, banco, deploy, arquivos protegidos —, uma linha cada). Não crie README, REGRAS-NEGOCIO nem ARMADILHAS ali: o ambiente compartilhado entra na docs/.IA do repositório-dono. ${e.projeto.pronta ? 'O projeto JÁ TEM documentação (o Jean a trouxe): não reescreva nem reorganize; acrescente só o que faltar sobre como os repositórios se ligam.' : 'Ainda não existe.'} Registre nele as regras de hoje: nível de git do Claude = ${NIVEL_TEXTO[git.nivel ?? 'branch-da-atividade']}; a ficha de acessos é \`~/acessos/${projeto.apelido}/ACESSOS.md\` (leia, nunca escreva; não abra nenhum .env).

4. Git: nos repositórios que podem commitar, a docs/.IA é versionada (menos \`environment/\`, \`state/\` e \`rascunho/\`, que são locais), mas nada é commitado por esta atividade. Repositório SÓ LEITURA não tem base própria: não escreva nada nele; o que for preciso saber dele (o contrato, uma armadilha) entra em uma ou duas linhas na docs/.IA do repositório-dono.

${navegador}${navegador ? '6' : '5'}. Ao concluir, resuma em poucas linhas o que aprendeu e liste o que ficou em aberto para o Jean decidir (por exemplo, um comando de teste que não roda ou uma configuração que falta).`
}

/** As pastas da .IA enxuta (docs/PADRAO-IA.md da v1), mais o environment/ da Mikoshi, que é local. */
const PASTAS = ['decisoes', 'environment']

/**
 * Planta a semente: as pastas vazias da docs/.IA (decisoes/ e environment/), na do projeto e na de cada
 * repositório (só as que faltam; nada que exista é tocado). Sem ela, `iniciar_atividade` recusa abrir
 * a atividade ("ainda não existe .IA … o onboarding precisa ter rodado antes"),
 * e criar a .IA é justamente o trabalho do onboarding: foi o que travou o
 * primeiro onboarding de verdade, em 2026-10-16. Na v1, o onboarding da Mikoshi
 * local plantava o esqueleto antes de a Arquiteta entrar.
 *
 * Só pastas, nenhum arquivo: a detecção olha o `README.md` (e o
 * environment/ambientes.json), então a .IA continua "faltando" até a Arquiteta
 * escrever o conteúdo.
 */
export async function plantarSemente(raiz: string, apelido: string) {
  // Os clones de antes da regra da docs/.IA ganham o exclude e as proteções em dia.
  for (const r of estadoGit(raiz, apelido).repositorios.filter((x) => x.estado === 'pronto')) {
    garantirExcludeDaIA(r.pasta)
    await aplicarRegras(r)
  }
  const e = estadoOnboarding(raiz, apelido)
  for (const ia of [e.projeto.pasta, ...e.repositorios.filter((r) => !r.somenteLeitura).map((r) => r.ia)])
    for (const p of PASTAS) mkdirSync(join(ia, p), { recursive: true })
}

/** Sobe o onboarding agora. Quem chama já conferiu que a Arquiteta está livre. */
export async function lancarOnboarding(raiz: string, projeto: Projeto, lancar: Lancar, refazer = false) {
  await plantarSemente(raiz, projeto.apelido)
  // Sem mensagem literal do Jean: o gate não deve mostrar o pedido dele como se fosse este.
  await lancarArquiteta(raiz, projeto, pedidoDeOnboarding(raiz, projeto, refazer), null, lancar)
  const f = lerFila(raiz, projeto.apelido)
  gravarFila(raiz, projeto.apelido, { ...f, onboardingEm: new Date().toISOString(), bloqueio: null })
}

export function enfileirar(raiz: string, apelido: string, pedido: string) {
  const f = lerFila(raiz, apelido)
  gravarFila(raiz, apelido, { ...f, pedidos: [...f.pedidos, { pedido, em: new Date().toISOString() }] })
}

export function limparFila(raiz: string, apelido: string) {
  gravarFila(raiz, apelido, { pedidos: [], onboardingEm: null, bloqueio: null })
}

/**
 * Tira UM pedido da fila, achado pela hora em que entrou (`em`). `false` quando ele não está mais lá (o despacho pode
 * tê-lo subido entre a tela abrir e o clique). Esvaziada a fila, o estado volta ao de `limparFila`: sem pedido não há
 * onboarding esperando nem bloqueio a explicar.
 */
export function removerDaFila(raiz: string, apelido: string, em: string): boolean {
  const f = lerFila(raiz, apelido)
  const i = f.pedidos.findIndex((p) => p.em === em)
  if (i < 0) return false
  const pedidos = f.pedidos.filter((_, j) => j !== i)
  gravarFila(raiz, apelido, pedidos.length ? { ...f, pedidos } : { pedidos: [], onboardingEm: null, bloqueio: null })
  return true
}

/**
 * O despacho, a cada poucos segundos: projeto com pedido na fila, Arquiteta
 * parada, nenhuma pergunta aberta e nenhuma atividade em curso → se a .IA está
 * pronta, sobe o primeiro pedido; se ainda falta depois de um onboarding, para
 * e diz por quê (nada de onboarding em laço).
 */
export async function despachar(raiz: string, checar: ChecarSessao, lancar: Lancar): Promise<string[]> {
  const feitos: string[] = []
  // Sub-atividade só registrada não está em curso: contá-la travava a fila para sempre (REIN, 2026-10-21).
  const emCurso = new Set(listar(raiz).emCurso.filter((a) => ESTADOS_ATIVOS.includes(a.estado)).map((a) => a.apelido))
  for (const projeto of lerProjetos(raiz)) {
    const apelido = projeto.apelido
    const f = lerFila(raiz, apelido)
    if (!f.pedidos.length || f.bloqueio) continue
    if (emCurso.has(apelido)) continue
    if (existsSync(join(caminhos(raiz).sessoes, `${chaveDe(apelido)}.pergunta.json`))) continue
    // Executor fora do ar: o pedido continua na fila e sobe quando ele voltar. Sem isto, a cada 2 min (o prazo do pedido na fila
    // do executor) o despacho relançaria por cima, zerando o `.jsonl` de novo.
    if (recusaDoExecutor(raiz, projeto)) continue
    if (await checar(apelido)) continue
    // Com executor o onboarding roda na instância com a chave `arq-`, a mesma da pista `vps` na VPS: os dois não coexistem. (Uma atividade
    // da VPS ativa já travaria pelo `emCurso` acima; isto cobre o tmux de pé sem atividade que o explique.)
    if (projeto.executor && (await checar(apelido, undefined, 'vps'))) continue
    const e = estadoOnboarding(raiz, apelido)
    if (e.falta) {
      if (f.onboardingEm) {
        const faltando = [...(e.projeto.pronta ? [] : ['a do projeto']), ...e.repositorios.filter((r) => !r.pronta).map((r) => basename(r.pasta))]
        gravarFila(raiz, apelido, { ...f, bloqueio: `O onboarding terminou, mas ainda falta a .IA de: ${faltando.join(', ')}. Refaça o onboarding ou tire o pedido da fila.` })
        feitos.push(`${apelido}: bloqueado`)
      } else {
        await lancarOnboarding(raiz, projeto, lancar)
        feitos.push(`${apelido}: onboarding`)
      }
      continue
    }
    const [primeiro, ...resto] = f.pedidos
    // Com executor a atividade tem a sessão `at-<slug>` (marco 2), e quem a nomeia é a pasta: ela nasce aqui, como em `abrirAtividade`.
    // Sem executor a Arquiteta cria a atividade ao subir, como sempre. O `onboarding` em si segue na `arq-`: é sessão sem atividade.
    // O pedido da fila só guarda o texto: sobe na instância, que é onde o onboarding acabou de rodar.
    const recebida = projeto.executor ? criarRecebida(raiz, apelido, primeiro!.pedido, new Date(), 'instancia') : null
    try {
      await lancarArquiteta(raiz, projeto, primeiro!.pedido, primeiro!.pedido, lancar, { comRepositorios: true, ...(recebida ? { slug: recebida.slug } : {}) })
    } catch (err) {
      if (recebida) rmSync(recebida.pasta, { recursive: true, force: true })
      throw err
    }
    gravarFila(raiz, apelido, { pedidos: resto, onboardingEm: null, bloqueio: null })
    feitos.push(`${apelido}: pedido da fila`)
  }
  return feitos
}
