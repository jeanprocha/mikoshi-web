// O onboarding automático de um projeto novo: antes da primeira atividade (ou
// quando um repositório entra sem `.IA`), a Arquiteta escreve a documentação
// canônica do projeto, numa atividade própria. O pedido do Jean espera numa
// fila e sobe sozinho quando o onboarding termina.
//
// Quem DETECTA é a plataforma, por arquivo (não esquece); quem FAZ é a
// Arquiteta, pelo fluxo de sempre, com o ok do plano. A ponte não muda: o
// onboarding chega como um pedido com instruções fixas.
//
//   ~/projetos/<apelido>/.IA/             a .IA do projeto (nova): o que ele é e como os repositórios se ligam
//   ~/projetos/<apelido>/<repo>/.IA/      a .IA de cada repositório, no esqueleto v3 da v1
//   ~/mikoshi-web/fila/<apelido>.json     os pedidos esperando o onboarding
//
// Vale só para projeto criado pela tela; os antigos seguem como estão.
// A .IA fica fora do git, como na v1 (`.git/info/exclude` de cada clone).

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { EstadoOnboarding, NivelGit, Projeto } from '../compartilhado/tipos.ts'
import { listar } from './atividades.ts'
import { caminhos } from './config.ts'
import { estadoGit, quantosRepositorios } from './gitprojeto.ts'
import { chaveDe, type Lancar, lancarArquiteta, lerProjetos } from './projetos.ts'
import type { ChecarSessao } from './respostas.ts'

type Fila = { pedidos: { pedido: string; em: string }[]; onboardingEm: string | null; bloqueio: string | null }

const caminhoFila = (raiz: string, apelido: string) => join(raiz, 'mikoshi-web', 'fila', `${apelido}.json`)
export const iaDoProjeto = (raiz: string, apelido: string) => join(raiz, 'projetos', apelido, '.IA')
const pronta = (pastaIA: string) => existsSync(join(pastaIA, 'index.md'))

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
          return { url: r.url, pasta: r.pasta, pronta: pronta(join(r.pasta, '.IA')), ...(r.branchBase ? { branchBase: r.branchBase } : {}), ...(nav ? { navegador: nav } : {}) }
        })
    : []
  const fila = lerFila(raiz, apelido)
  return {
    aplica,
    projeto: { pasta: iaProjeto, pronta: aplica && pronta(iaProjeto) },
    repositorios,
    falta: aplica && (!pronta(iaProjeto) || repositorios.some((r) => !r.pronta)),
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
        .map((r, i) => `- ${r.url.replace(/\.git$/, '')}, em \`${r.pasta}\`${tamanhos[i] !== null ? `, ${tamanhos[i]} ${tamanhos[i] === 1 ? 'arquivo versionado' : 'arquivos versionados'}` : ''}${r.branchBase ? `, branch base \`${r.branchBase}\` (de onde nascem as branches das atividades: use essa como branchBase em todos os ambientes do ambientes.json)` : ''}: ${r.pronta ? (refazer ? '.IA existe, revise e atualize' : '.IA já existe, não refaça') : 'SEM .IA'}`)
        .join('\n')
    : '- nenhum repositório ainda (escreva só a .IA do projeto, dizendo isso)'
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
  const custo = pequeno
    ? `Este projeto é pequeno (${total} ${total === 1 ? 'arquivo versionado' : 'arquivos versionados'}). Faça NO MÁXIMO 3 fases: (1) ambiente.md e ambientes.json, rodando os comandos candidatos; (2) o resto da .IA do repositório; (3) a .IA do projeto e os dois index.md.`
    : 'Agrupe o trabalho em poucas fases, por domínio da .IA, e não em uma fase por arquivo.'
  return `Onboarding do projeto ${nome} (apelido \`${projeto.apelido}\`). ${refazer ? 'O Jean pediu para refazer o onboarding: revise a .IA que existe e atualize o que o código mostrar diferente.' : 'É a primeira vez da Arquiteta neste projeto, ou entrou um repositório sem documentação.'}

Esta atividade NÃO muda código, não faz commit e não faz push. Ela escreve a documentação canônica que as próximas atividades vão ler. ${fila}

Custo: documentação não precisa do modelo mais caro. ${custo} As fases que só escrevem documentação vão em Sonnet (Haiku para os arquivos curtos, como session.md e profile.yml); Opus só no review final, que é regra do método. Leia você mesma o código antes de planejar, com observar_projeto, e passe a cada fase o que ela precisa saber, para as fases não relerem o repositório inteiro.

Título da atividade: "Onboarding de ${nome}".

Repositórios do projeto:
${repos}

O que fazer:

1. Conheça cada repositório lendo o código (pode usar fases só de leitura): stack e versões, como instalar, como rodar, como testar, estrutura de pastas, convenções que o código já segue, integrações externas e o que parece inacabado.

2. Para cada repositório SEM .IA, crie \`<pasta do repositório>/.IA/\` no esqueleto v3 da Mikoshi:
   - \`index.md\`: o mapa da .IA, com o que existe em cada pasta;
   - \`state/session.md\`: o que está vivo agora (e só isso);
   - \`contract/profile.yml\`: \`project\`, \`seed_version: "3.0"\`, \`execution_host: mikoshi\`, \`repositories\` com o caminho e a stack;
   - \`architecture/overview.md\`: como o código está organizado e por quê;
   - \`environment/ambientes.json\`: no formato que \`lerAmbientes\` valida (\`host\`, \`pasta\` e \`branchBase\` obrigatórios; \`comandosDeTeste\` com os comandos EXATOS, sem \`cd\`, pipe, \`timeout\` ou \`2>&1\`, e só os que você confirmou rodando numa fase);
   - \`standards/\`: as convenções que o código já segue (não invente regra nova);
   - \`decisions/\`, \`system/\`, \`prompts/\` e \`runbooks/\`: crie as pastas; escreva só o que o código já deixa claro.

3. Crie a .IA DO PROJETO em \`${e.projeto.pasta}/\` (é nova, fica acima dos repositórios):
   - \`index.md\`: o que é o projeto, para quem, quais são os repositórios e como eles se ligam (não existe repositório principal);
   - \`contract/profile.yml\`: com todos os repositórios;
   - \`standards/regras.md\`: as regras do projeto. Hoje: nível de git do Claude = ${NIVEL_TEXTO[git.nivel ?? 'branch-da-atividade']}; a ficha de acessos é \`~/acessos/${projeto.apelido}/ACESSOS.md\` (leia, nunca escreva; não abra nenhum .env);
   - \`state/session.md\`: o estado do projeto como um todo.

4. A .IA fica FORA do git (cada clone já tem \`.IA/\` em \`.git/info/exclude\`). Não a adicione ao repositório.

${navegador}${navegador ? '6' : '5'}. Ao concluir, resuma em poucas linhas o que aprendeu e liste o que ficou em aberto para o Jean decidir (por exemplo, um comando de teste que não roda ou uma configuração que falta).`
}

/** As pastas do esqueleto v3 (`criarEsqueleto` da v1, `src/main/projetos.ts`). */
const PASTAS_V3 = ['system', 'architecture', 'environment', 'standards', 'decisions', 'state', 'prompts', 'runbooks', 'contract']

/**
 * Planta a semente: as pastas vazias do esqueleto v3, na .IA do projeto e na de
 * cada repositório que ainda não tem. Sem ela, `iniciar_atividade` recusa abrir
 * a atividade ("ainda não existe .IA … o onboarding precisa ter rodado antes"),
 * e criar a .IA é justamente o trabalho do onboarding: foi o que travou o
 * primeiro onboarding de verdade, em 2026-10-16. Na v1, o onboarding da Mikoshi
 * local plantava o esqueleto antes de a Arquiteta entrar.
 *
 * Só pastas, nenhum arquivo: a detecção olha o `index.md`, então a .IA continua
 * "faltando" até a Arquiteta escrever o conteúdo.
 */
export function plantarSemente(raiz: string, apelido: string) {
  const e = estadoOnboarding(raiz, apelido)
  for (const pastaIA of [e.projeto.pasta, ...e.repositorios.map((r) => join(r.pasta, '.IA'))])
    for (const p of PASTAS_V3) mkdirSync(join(pastaIA, p), { recursive: true })
}

/** Sobe o onboarding agora. Quem chama já conferiu que a Arquiteta está livre. */
export async function lancarOnboarding(raiz: string, projeto: Projeto, lancar: Lancar, refazer = false) {
  plantarSemente(raiz, projeto.apelido)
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
 * O despacho, a cada poucos segundos: projeto com pedido na fila, Arquiteta
 * parada, nenhuma pergunta aberta e nenhuma atividade em curso → se a .IA está
 * pronta, sobe o primeiro pedido; se ainda falta depois de um onboarding, para
 * e diz por quê (nada de onboarding em laço).
 */
export async function despachar(raiz: string, checar: ChecarSessao, lancar: Lancar): Promise<string[]> {
  const feitos: string[] = []
  const emCurso = new Set(listar(raiz).emCurso.map((a) => a.apelido))
  for (const projeto of lerProjetos(raiz)) {
    const apelido = projeto.apelido
    const f = lerFila(raiz, apelido)
    if (!f.pedidos.length || f.bloqueio) continue
    if (emCurso.has(apelido)) continue
    if (existsSync(join(caminhos(raiz).sessoes, `${chaveDe(apelido)}.pergunta.json`))) continue
    if (await checar(apelido)) continue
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
    if (quantosRepositorios(raiz, apelido) > 1) {
      gravarFila(raiz, apelido, { ...f, bloqueio: 'O onboarding terminou, mas o projeto tem mais de um repositório, e a Arquiteta de hoje trabalha num só. O pedido fica na fila até ela aprender a trabalhar em vários.' })
      feitos.push(`${apelido}: bloqueado (vários repositórios)`)
      continue
    }
    const [primeiro, ...resto] = f.pedidos
    await lancarArquiteta(raiz, projeto, primeiro!.pedido, primeiro!.pedido, lancar)
    gravarFila(raiz, apelido, { pedidos: resto, onboardingEm: null, bloqueio: null })
    feitos.push(`${apelido}: pedido da fila`)
  }
  return feitos
}
