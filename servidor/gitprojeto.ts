// O git de um projeto, configurado pela tela: criar o projeto só com o nome,
// conectar o GitHub com um token do projeto, escolher o nível de permissão de
// git do Claude e clonar os repositórios.
//
// Tudo cai nos mesmos arquivos que a ponte da v1 já lê (G.22), sem mudar a ponte:
//   ~/acessos/_contas/web-<apelido>.env  GITHUB_PAT do projeto (600): cada projeto
//                                     configurado pela tela é a sua própria "conta".
//                                     O prefixo "web-" é obrigatório: em 2026-10-16 um
//                                     projeto chamado "Pessoal" ganhou o apelido
//                                     "pessoal", igual à conta feita à mão, e o token do
//                                     teste substituiu o da conta compartilhada. A tela
//                                     nunca escreve numa conta que não criou.
//   ~/acessos/<apelido>/ACESSOS.md     a ficha; a tela mexe só no bloco JSON
//   ~/acessos/bin/git-credencial-conta.sh   o helper do git, ligado em cada clone
//
// O nível de git vira a política que a ponte já entende:
//   branch-da-atividade  github "leitura", deploy "jean"      (a regra de hoje)
//   abre-pr              github "total",   deploy "jean"      (cria PR, merge negado)
//   merge-autonomo       github "total",   deploy "autonomo"  (merge depois da revisão)
//   so-local             precisa de mudança na ponte (a conclusão sempre faz push)
//
// Projetos com ficha escrita à mão apontando outra conta (o ctrle2 usa a
// "pessoal", com Vercel e Railway) ficam só para ler: trocar a conta deles
// quebraria as outras integrações.

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { EstadoGit, NivelGit, Projeto, RepositorioDoProjeto } from '../compartilhado/tipos.ts'
import { azureDeVerdade, type ClienteAzure, ORGANIZACAO } from './azure.ts'
import type { ClienteGitHub } from './github.ts'
import { acimaDoTeto, BRANCH_DA_PONTE, LIMITES_DA_FICHA, NOME_DO_REPOSITORIO } from './limites-da-ficha.ts'
import { lerProjetos } from './projetos.ts'

export const NIVEIS_GIT: NivelGit[] = ['so-local', 'branch-da-atividade', 'abre-pr', 'merge-autonomo']
/** Os níveis que a ponte de hoje já aplica. */
export const NIVEIS_DISPONIVEIS: NivelGit[] = ['branch-da-atividade', 'abre-pr', 'merge-autonomo']
export const NIVEL_PADRAO: NivelGit = 'branch-da-atividade'

const BLOCO_JSON = /```json\s*\n([\s\S]*?)\n```/
const APELIDO_NOVO = /^[a-z0-9][a-z0-9-]{0,39}$/
/** Nomes que já têm outro sentido em ~/acessos ou na ponte. */
const RESERVADOS = new Set(['geral', 'bin', 'web'])
const NOME_GH = /^[A-Za-z0-9._-]{1,100}$/
const TOKEN_GH = /^[A-Za-z0-9_]{20,255}$/

export type Recusa = { ok: false; status: 400 | 404 | 409 | 500; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

// ------------------------------------------------------------------ arquivos

const caminhoFicha = (raiz: string, apelido: string) => join(raiz, 'acessos', apelido, 'ACESSOS.md')
const caminhoConta = (raiz: string, conta: string) => join(raiz, 'acessos', '_contas', `${conta}.env`)
export const caminhoHelper = (raiz: string) => join(raiz, 'acessos', 'bin', 'git-credencial-conta.sh')
/** A conta de um projeto configurado pela tela. Nunca colide com uma conta feita à mão (pessoal, dkt…). */
export const contaWeb = (apelido: string) => `web-${apelido}`

/** Escrita atômica com permissão 600, criando as pastas com 700. */
function gravar600(arquivo: string, conteudo: string) {
  mkdirSync(dirname(arquivo), { recursive: true, mode: 0o700 })
  const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, conteudo, { mode: 0o600 })
  renameSync(temporario, arquivo)
}

type Politica = Record<string, unknown> & {
  conta?: unknown
  integracoes?: Record<string, { nivel?: string; projetos?: string[] }>
  deploy?: unknown
  git?: { nivel?: NivelGit; usuario?: string; identidade?: { nome: string; email: string }; repositorios?: RepositorioDoProjeto[]; azure?: { organizacao: string; usuario: string | null } }
}

function lerFicha(raiz: string, apelido: string): { texto: string; politica: Politica | null } | null {
  const arquivo = caminhoFicha(raiz, apelido)
  if (!existsSync(arquivo)) return null
  const texto = readFileSync(arquivo, 'utf8')
  const b = BLOCO_JSON.exec(texto)
  if (!b) return { texto, politica: null }
  try {
    const j: unknown = JSON.parse(b[1]!)
    return { texto, politica: j && typeof j === 'object' && !Array.isArray(j) ? (j as Politica) : null }
  } catch {
    return { texto, politica: null }
  }
}

/** A tela só mexe na ficha de projeto com conta própria (conta = apelido) ou ainda sem ficha. */
export function gerenciavel(raiz: string, apelido: string): boolean {
  const f = lerFicha(raiz, apelido)
  if (!f) return true
  return f.politica !== null && f.politica.conta === contaWeb(apelido)
}

/** O nível de git que a política diz, inclusive numa ficha escrita à mão. */
export function nivelDaPolitica(p: Politica | null): NivelGit | null {
  if (!p) return null
  const n = p.git?.nivel
  if (n && NIVEIS_GIT.includes(n)) return n
  const gh = p.integracoes?.github?.nivel
  if (gh === 'total') return p.deploy === 'autonomo' ? 'merge-autonomo' : 'abre-pr'
  return 'branch-da-atividade'
}

function aplicarNivel(p: Politica, nivel: NivelGit): Politica {
  const integracoes = { ...(p.integracoes ?? {}) }
  integracoes.github = { ...(integracoes.github ?? {}), nivel: nivel === 'abre-pr' || nivel === 'merge-autonomo' ? 'total' : 'leitura' }
  return { ...p, integracoes, deploy: nivel === 'merge-autonomo' ? 'autonomo' : 'jean', git: { ...(p.git ?? {}), nivel } }
}

/** Grava a política na ficha: troca só o bloco JSON e mantém o resto do documento. */
function gravarPolitica(raiz: string, apelido: string, nome: string, mudar: (p: Politica) => Politica) {
  const atual = lerFicha(raiz, apelido)
  // Projeto criado pela tela é pessoal; um que já existia (o DKT, por exemplo) nasce
  // como "trabalho", o rótulo mais conservador. O tipo não muda permissão nenhuma.
  const criadoPelaTela = !!lerProjetos(raiz).find((p) => p.apelido === apelido)?.criadoEm
  const base: Politica = atual?.politica ?? { tipo: criadoPelaTela ? 'pessoal' : 'trabalho', conta: contaWeb(apelido), integracoes: {}, deploy: 'jean', criar: false, git: { nivel: NIVEL_PADRAO } }
  const nova = mudar(base)
  const bloco = '```json\n' + JSON.stringify(nova, null, 2) + '\n```'
  const texto = atual
    ? BLOCO_JSON.test(atual.texto)
      ? atual.texto.replace(BLOCO_JSON, bloco)
      : `${atual.texto.trimEnd()}\n\n${bloco}\n`
    : `# ${nome} — acessos\n\nFicha mantida pela mikoshi-web, na aba Configuração do projeto. O bloco JSON é a política que a ponte lê ao abrir cada sessão da Arquiteta; o resto é documentação livre.\n\n${bloco}\n`
  gravar600(caminhoFicha(raiz, apelido), texto)
}

/** Se o `.env` tem a variável, com algum valor. */
function temVariavel(arquivo: string, nome: string): boolean {
  if (!existsSync(arquivo)) return false
  return readFileSync(arquivo, 'utf8')
    .split('\n')
    .some((l) => new RegExp(`^\\s*(?:export\\s+)?${nome}\\s*=\\s*\\S`).test(l))
}

function lerVariavel(arquivo: string, nome: string): string | null {
  if (!existsSync(arquivo)) return null
  for (const l of readFileSync(arquivo, 'utf8').split('\n')) {
    const m = new RegExp(`^\\s*(?:export\\s+)?${nome}\\s*=\\s*(.*)$`).exec(l)
    if (m) return m[1]!.trim().replace(/^["']|["']$/g, '') || null
  }
  return null
}

/** Troca (ou acrescenta) uma variável no `.env`, mantendo as outras linhas. */
function gravarVariavel(arquivo: string, nome: string, valor: string) {
  const linhas = existsSync(arquivo) ? readFileSync(arquivo, 'utf8').split('\n') : []
  const re = new RegExp(`^\\s*(?:export\\s+)?${nome}\\s*=`)
  const sem = linhas.filter((l) => !re.test(l) && l !== '')
  gravar600(arquivo, [...sem, `${nome}=${valor}`].join('\n') + '\n')
}

// ------------------------------------------------------------------ o estado que a tela mostra

/** A branch do clone, lida do HEAD. */
function branchDoHead(pasta: string): string | null {
  try {
    const m = /^ref: refs\/heads\/(.+)$/m.exec(readFileSync(join(pasta, '.git', 'HEAD'), 'utf8'))
    return m ? m[1]!.trim() : null
  } catch {
    return null
  }
}

const clones = new Map<string, { estado: 'clonando' | 'erro'; erro?: string; repo: RepositorioDoProjeto }>()

export function estadoGit(raiz: string, apelido: string): EstadoGit {
  const f = lerFicha(raiz, apelido)
  const pol = f?.politica ?? null
  const conta = typeof pol?.conta === 'string' ? pol.conta : null
  const projeto = lerProjetos(raiz).find((p) => p.apelido === apelido) ?? null
  const contaDoProjeto = conta ?? contaWeb(apelido)
  const registrados = pol?.git?.repositorios ?? []
  const repositorios: EstadoGit['repositorios'] = registrados.map((r) => ({
    ...r,
    estado: existsSync(join(r.pasta, '.git')) ? 'pronto' : 'faltando',
    branchAtual: branchDoHead(r.pasta)
  }))
  for (const [chave, c] of clones) {
    if (!chave.startsWith(`${raiz}|${apelido}/`)) continue
    const i = repositorios.findIndex((r) => r.url === c.repo.url)
    const item = { ...c.repo, estado: c.estado, ...(c.erro ? { erro: c.erro } : {}) }
    if (i >= 0) repositorios[i] = item
    else repositorios.push(item)
  }
  return {
    gerenciavel: gerenciavel(raiz, apelido),
    conta,
    conectado: temVariavel(caminhoConta(raiz, contaDoProjeto), 'GITHUB_PAT'),
    azure: pol?.git?.azure && temVariavel(caminhoConta(raiz, contaDoProjeto), 'AZURE_DEVOPS_PAT') ? { organizacao: pol.git.azure.organizacao, usuario: pol.git.azure.usuario } : null,
    usuario: pol?.git?.usuario ?? null,
    nivel: nivelDaPolitica(pol),
    identidade: pol?.git?.identidade ?? null,
    repositorios,
    pastaEhRepositorio: !!projeto && existsSync(join(projeto.pasta, '.git')),
    niveisDisponiveis: NIVEIS_DISPONIVEIS
  }
}

// ------------------------------------------------------------------ criar o projeto

export function apelidoDe(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
}

const caminhoRegistro = (raiz: string) => join(raiz, 'mikoshi-web', 'projetos.json')

function gravarRegistro(raiz: string, projetos: Projeto[]) {
  const arquivo = caminhoRegistro(raiz)
  mkdirSync(dirname(arquivo), { recursive: true })
  const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, JSON.stringify(projetos, null, 2) + '\n')
  renameSync(temporario, arquivo)
}

export function criarProjeto(raiz: string, corpo: unknown): { ok: true; projeto: Projeto } | Recusa {
  const nome = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).nome : undefined
  if (typeof nome !== 'string' || !nome.trim() || nome.trim().length > 60) return recusa(400, 'nome-invalido', 'Dê um nome ao projeto, com até 60 caracteres.')
  const limpo = nome.trim()
  const base = apelidoDe(limpo)
  if (!APELIDO_NOVO.test(base)) return recusa(400, 'nome-invalido', 'O nome precisa ter pelo menos uma letra ou número.')
  const existentes = lerProjetos(raiz)
  // Uma pasta em ~/acessos só ocupa o nome se for de um projeto (ficha ou segredos); só a vpn/ preparada antes não ocupa.
  const acessosDeProjeto = (a: string) => ['ACESSOS.md', 'segredos.env', 'variaveis.json'].some((f) => existsSync(join(raiz, 'acessos', a, f)))
  const ocupado = (a: string) => existentes.some((p) => p.apelido === a) || existsSync(join(raiz, 'projetos', a)) || acessosDeProjeto(a) || RESERVADOS.has(a)
  let apelido = base
  for (let n = 2; ocupado(apelido); n++) apelido = `${base.slice(0, 36)}-${n}`
  const pasta = join(raiz, 'projetos', apelido)
  mkdirSync(pasta, { recursive: true })
  const projeto: Projeto = { apelido, nome: limpo, pasta, criadoEm: new Date().toISOString() }
  // Sem registro ainda, ele nasce com os projetos que já estavam nas pastas.
  gravarRegistro(raiz, [...existentes, projeto])
  return { ok: true, projeto }
}

// ------------------------------------------------------------------ conectar o GitHub, identidade e nível

function projetoOuRecusa(raiz: string, apelido: string): Projeto | Recusa {
  const p = lerProjetos(raiz).find((x) => x.apelido === apelido)
  if (!p) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  if (!gerenciavel(raiz, apelido))
    return recusa(409, 'ficha-manual', 'A ficha deste projeto foi escrita à mão e usa uma conta compartilhada. Por enquanto, o git dele se ajusta na VPS, em ~/acessos.')
  if (!APELIDO_NOVO.test(apelido)) return recusa(409, 'apelido-antigo', 'O apelido deste projeto não serve de nome de conta (só letras minúsculas, dígitos e "-").')
  return p
}

export async function salvarGit(raiz: string, apelido: string, corpo: unknown, github: ClienteGitHub, azure: ClienteAzure = azureDeVerdade): Promise<{ ok: true } | Recusa> {
  const p = projetoOuRecusa(raiz, apelido)
  if ('ok' in p) return p
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const mudancas: ((pol: Politica) => Politica)[] = []

  // Só escreve numa conta que a própria tela criou para este projeto.
  const arquivoConta = caminhoConta(raiz, contaWeb(apelido))
  const contaAlheia = () => existsSync(arquivoConta) && lerFicha(raiz, apelido)?.politica?.conta !== contaWeb(apelido)

  if (c.provedor === 'azure') {
    const org = typeof c.organizacao === 'string' ? c.organizacao.trim() : ''
    const token = typeof c.token === 'string' ? c.token.trim() : ''
    if (!ORGANIZACAO.test(org)) return recusa(400, 'organizacao-invalida', 'Informe o nome da organização do Azure DevOps (o que vem depois de dev.azure.com/).')
    if (!/^[A-Za-z0-9]{20,100}$/.test(token)) return recusa(400, 'token-invalido', 'Isso não parece um token pessoal (PAT) do Azure DevOps.')
    let quem: Awaited<ReturnType<ClienteAzure['testar']>>
    try {
      quem = await azure.testar(token, org)
    } catch (e) {
      return recusa(500, 'azure-fora', `Não consegui falar com o Azure DevOps para testar o token: ${String((e as Error).message).slice(0, 160)}`)
    }
    if (!quem) return recusa(400, 'token-recusado', `O Azure DevOps recusou este token para a organização "${org}". Confira a organização, a validade do token e se ele tem o escopo Code (Read & write).`)
    if (contaAlheia()) return recusa(409, 'conta-alheia', `Já existe uma conta ${contaWeb(apelido)} que não foi criada por esta tela. Nada foi gravado.`)
    gravarVariavel(arquivoConta, 'AZURE_DEVOPS_PAT', token)
    gravarPolitica(raiz, apelido, p.nome ?? apelido, (pol) => ({ ...pol, conta: contaWeb(apelido), git: { ...(pol.git ?? {}), azure: { organizacao: org, usuario: quem!.usuario } } }))
    return { ok: true }
  }

  if (c.token !== undefined) {
    if (typeof c.token !== 'string' || !TOKEN_GH.test(c.token.trim())) return recusa(400, 'token-invalido', 'Isso não parece um token do GitHub.')
    const token = c.token.trim()
    let quem: Awaited<ReturnType<ClienteGitHub['usuario']>>
    try {
      quem = await github.usuario(token)
    } catch (e) {
      return recusa(500, 'github-fora', `Não consegui falar com o GitHub para testar o token: ${String((e as Error).message).slice(0, 160)}`)
    }
    if (!quem) return recusa(400, 'token-recusado', 'O GitHub recusou este token. Confira se ele não venceu e se foi copiado inteiro.')
    if (contaAlheia()) return recusa(409, 'conta-alheia', `Já existe uma conta ${contaWeb(apelido)} que não foi criada por esta tela. Nada foi gravado.`)
    gravarVariavel(arquivoConta, 'GITHUB_PAT', token)
    mudancas.push((pol) => ({ ...pol, conta: contaWeb(apelido), git: { ...(pol.git ?? {}), usuario: quem!.login } }))
  }
  if (c.identidade !== undefined) {
    const i = c.identidade as Record<string, unknown> | null
    const nome = typeof i?.nome === 'string' ? i.nome.trim() : ''
    const email = typeof i?.email === 'string' ? i.email.trim() : ''
    if (!nome || nome.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120)
      return recusa(400, 'identidade-invalida', 'Preencha o nome e um e-mail válido para os commits.')
    mudancas.push((pol) => ({ ...pol, git: { ...(pol.git ?? {}), identidade: { nome, email } } }))
    for (const r of estadoGit(raiz, apelido).repositorios) if (r.estado === 'pronto') await configurarClone(raiz, r.pasta, contaWeb(apelido), { nome, email })
  }
  if (c.nivel !== undefined) {
    if (typeof c.nivel !== 'string' || !NIVEIS_GIT.includes(c.nivel as NivelGit)) return recusa(400, 'nivel-invalido', 'Nível de git desconhecido.')
    if (!NIVEIS_DISPONIVEIS.includes(c.nivel as NivelGit))
      return recusa(400, 'nivel-indisponivel', '"Só local" ainda não vale: a Arquiteta sempre publica a branch ao concluir. Precisa de uma mudança na ponte.')
    mudancas.push((pol) => aplicarNivel(pol, c.nivel as NivelGit))
  }
  if (!mudancas.length) return recusa(400, 'nada-a-mudar', 'Nada para salvar.')
  gravarPolitica(raiz, apelido, p.nome ?? apelido, (pol) => mudancas.reduce<Politica>((acc, f) => f(acc), { ...pol, conta: contaWeb(apelido) }))
  return { ok: true }
}

/** Um repositório que dá para clonar, do GitHub ou do Azure DevOps. `id` é o que a tela devolve para clonar. */
export type RepositorioRemoto = { provedor: 'github' | 'azure'; id: string; dono: string; nome: string; privado: boolean; atualizadoEm: string | null }

/** Os repositórios do Azure DevOps da organização do projeto, ou `null` sem conexão. */
async function reposAzure(raiz: string, apelido: string, azure: ClienteAzure) {
  const token = lerVariavel(caminhoConta(raiz, contaWeb(apelido)), 'AZURE_DEVOPS_PAT')
  const org = lerFicha(raiz, apelido)?.politica?.git?.azure?.organizacao
  if (!token || !org) return null
  return (await azure.repositorios(token, org)).filter((r) => !r.desativado)
}

export async function listarRepositorios(raiz: string, apelido: string, github: ClienteGitHub, azure: ClienteAzure = azureDeVerdade) {
  const p = projetoOuRecusa(raiz, apelido)
  if ('ok' in p) return p
  const tokenGh = lerVariavel(caminhoConta(raiz, contaWeb(apelido)), 'GITHUB_PAT')
  const temAzure = !!lerFicha(raiz, apelido)?.politica?.git?.azure
  if (!tokenGh && !temAzure) return recusa(409, 'sem-git', 'Conecte o GitHub ou o Azure DevOps do projeto primeiro.')
  const lista: RepositorioRemoto[] = []
  try {
    if (tokenGh) for (const r of await github.repositorios(tokenGh)) lista.push({ provedor: 'github', id: `${r.dono}/${r.nome}`, dono: r.dono, nome: r.nome, privado: r.privado, atualizadoEm: r.atualizadoEm })
    const az = await reposAzure(raiz, apelido, azure)
    if (az) for (const r of az) lista.push({ provedor: 'azure', id: r.id, dono: r.projeto, nome: r.nome, privado: true, atualizadoEm: null })
  } catch (e) {
    return recusa(500, 'git-fora', String((e as Error).message).slice(0, 200))
  }
  return { ok: true as const, repositorios: lista }
}

// ------------------------------------------------------------------ clonar

const rodarGit = (args: string[], cwd?: string, timeout = 10 * 60_000) =>
  new Promise<void>((ok, falha) =>
    execFile('git', args, { cwd, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (erro, _o, stderr) =>
      erro ? falha(new Error(String(stderr).trim().split('\n').slice(-3).join(' ') || erro.message)) : ok()
    )
  )

/** Liga o helper da conta do projeto no clone (passando na frente do helper global) e a identidade. */
/**
 * A docs/.IA é versionada, menos o que é só da Mikoshi nesta máquina: environment/
 * (o ambientes.json tem caminhos e host da VPS), state/ e rascunho/. Vai no
 * `.git/info/exclude`, nunca no .gitignore. A `/.IA/` da raiz (formato antigo) também —
 * ancorada: sem a barra, `.IA/` casava com `docs/.IA/` e todo documento NOVO da .IA
 * versionada sumia do `git status` (achado no REIN em 2026-10-18). A linha antiga, sem
 * âncora, é trocada aqui.
 * Idempotente: o onboarding chama de novo em cada clone, para os que vieram antes da regra.
 */
export function garantirExcludeDaIA(pasta: string) {
  if (!existsSync(join(pasta, '.git'))) return
  const exclude = join(pasta, '.git', 'info', 'exclude')
  const lido = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
  const atual = lido
    .split('\n')
    .map((l) => (l === '.IA/' ? '/.IA/' : l))
    .join('\n')
  const faltam = ['/.IA/', 'docs/.IA/environment/', 'docs/.IA/state/', 'docs/.IA/rascunho/'].filter((l) => !atual.split('\n').includes(l))
  if (!faltam.length && atual === lido) return
  mkdirSync(dirname(exclude), { recursive: true })
  const quebra = atual && !atual.endsWith('\n') ? '\n' : ''
  writeFileSync(exclude, faltam.length ? `${atual}${quebra}# o que é só da Mikoshi nesta máquina não é versionado\n${faltam.join('\n')}\n` : atual)
}

async function configurarClone(raiz: string, pasta: string, conta: string, identidade: { nome: string; email: string } | null) {
  garantirExcludeDaIA(pasta)
  await rodarGit(['config', '--local', '--unset-all', 'credential.helper'], pasta).catch(() => {})
  await rodarGit(['config', '--local', '--add', 'credential.helper', ''], pasta)
  await rodarGit(['config', '--local', '--add', 'credential.helper', `${caminhoHelper(raiz)} ${conta}`], pasta)
  if (identidade) {
    await rodarGit(['config', '--local', 'user.name', identidade.nome], pasta)
    await rodarGit(['config', '--local', 'user.email', identidade.email], pasta)
  }
}

export async function clonar(raiz: string, apelido: string, corpo: unknown, github: ClienteGitHub, azure: ClienteAzure = azureDeVerdade): Promise<{ ok: true; repo: RepositorioDoProjeto } | Recusa> {
  const p = projetoOuRecusa(raiz, apelido)
  if ('ok' in p) return p
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const estado = estadoGit(raiz, apelido)
  if (estado.pastaEhRepositorio && !estado.repositorios.length)
    return recusa(409, 'pasta-ja-e-repositorio', 'A pasta deste projeto já é um repositório. Vários repositórios num projeto assim ficam para depois.')
  let url: string
  let nomePasta: string
  if (c.provedor === 'azure') {
    // Do Azure, clona só o que a própria lista da organização devolve: nada de endereço vindo da tela.
    if (typeof c.id !== 'string') return recusa(400, 'repositorio-invalido', 'Repositório inválido.')
    let az: Awaited<ReturnType<typeof reposAzure>>
    try {
      az = await reposAzure(raiz, apelido, azure)
    } catch (e) {
      return recusa(500, 'azure-fora', String((e as Error).message).slice(0, 200))
    }
    if (!az) return recusa(409, 'sem-azure', 'Conecte o Azure DevOps do projeto primeiro.')
    const r = az.find((x) => x.id === c.id)
    if (!r) return recusa(404, 'repositorio-inexistente', 'Esse repositório não está na organização do Azure DevOps do projeto.')
    url = r.urlClone
    nomePasta = r.nome.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '').slice(0, 100) || 'repositorio'
  } else {
    if (typeof c.dono !== 'string' || typeof c.nome !== 'string' || !NOME_GH.test(c.dono) || !NOME_GH.test(c.nome) || c.nome.startsWith('.'))
      return recusa(400, 'repositorio-invalido', 'Repositório inválido.')
    if (!lerVariavel(caminhoConta(raiz, contaWeb(apelido)), 'GITHUB_PAT')) return recusa(409, 'sem-github', 'Conecte o GitHub do projeto primeiro.')
    url = github.urlDeClone(c.dono, c.nome)
    nomePasta = c.nome
  }
  if (estado.repositorios.some((r) => r.url === url)) return recusa(409, 'ja-esta-no-projeto', 'Este repositório já está no projeto.')

  // Mesmas regras que a ponte aplica ao abrir a atividade (`validarRepositorios`): repositório a mais ou nome que ela recusa
  // faria TODA atividade seguinte falhar na abertura. Conta também os que estão clonando, que já entram na lista.
  const jaNaLista = estado.repositorios.length
  const demais = acimaDoTeto(jaNaLista + 1, LIMITES_DA_FICHA.repositorios, 'repositório', 'repositórios', 'no projeto')
  if (demais) return recusa(409, 'repositorios-demais', `${demais} Tire um da ficha antes de clonar outro.`)
  if (!NOME_DO_REPOSITORIO.test(nomePasta))
    return recusa(400, 'nome-invalido', `O nome "${nomePasta.slice(0, 80)}" tem ${nomePasta.length} caracteres ou símbolos que a plataforma não aceita; o teto é ${LIMITES_DA_FICHA.nome}, começando por letra ou número.`)
  const pasta = join(raiz, 'projetos', apelido, nomePasta)
  if (existsSync(pasta) && readdirSync(pasta).length) return recusa(409, 'pasta-ocupada', `Já existe uma pasta ${nomePasta} no projeto.`)
  const repo: RepositorioDoProjeto = { url, pasta }
  const chave = `${raiz}|${apelido}/${nomePasta}`
  clones.set(chave, { estado: 'clonando', repo })
  const helper = `${caminhoHelper(raiz)} ${contaWeb(apelido)}`

  void (async () => {
    try {
      // O helper do projeto vale já no clone, na frente de qualquer helper global.
      await rodarGit(['-c', 'credential.helper=', '-c', `credential.helper=${helper}`, 'clone', '--quiet', url, pasta])
      await configurarClone(raiz, pasta, contaWeb(apelido), estadoGit(raiz, apelido).identidade)
      // A base começa na branch padrão do remoto; o Jean troca na Configuração.
      const base = await branchPadrao(pasta)
      const comBase: RepositorioDoProjeto = { ...repo, ...(base ? { branchBase: base } : {}) }
      gravarPolitica(raiz, apelido, p.nome ?? apelido, (pol) => ({ ...pol, git: { ...(pol.git ?? {}), repositorios: [...(pol.git?.repositorios ?? []), comBase] } }))
      atualizarPastaDoProjeto(raiz, apelido)
      clones.delete(chave)
      console.log(`[mikoshi-web] ${apelido}: clonado ${nomePasta}${base ? `, base ${base}` : ''}`)
    } catch (e) {
      clones.set(chave, { estado: 'erro', erro: String((e as Error).message).slice(0, 300), repo })
      console.error(`[mikoshi-web] ${apelido}: o clone de ${nomePasta} falhou`)
    }
  })()
  return { ok: true, repo }
}

// ------------------------------------------------------------------ pasta do projeto e branch base

/**
 * Não existe repositório principal. A pasta que a Arquiteta recebe é o próprio
 * repositório quando o projeto tem um só, e a pasta do projeto, acima dos
 * repositórios, quando tem vários (aí a lista de `repositoriosDaArquiteta` diz
 * onde cada fase trabalha). Só para projeto criado pela tela.
 */
export function atualizarPastaDoProjeto(raiz: string, apelido: string) {
  const projetos = lerProjetos(raiz)
  const p = projetos.find((x) => x.apelido === apelido)
  if (!p?.criadoEm) return
  const repos = (lerFicha(raiz, apelido)?.politica?.git?.repositorios ?? []).filter((r) => existsSync(join(r.pasta, '.git')))
  const pasta = repos.length === 1 ? repos[0]!.pasta : join(raiz, 'projetos', apelido)
  if (pasta !== p.pasta) gravarRegistro(raiz, projetos.map((x) => (x.apelido === apelido ? { ...x, pasta } : x)))
}

/** Um repositório como a Arquiteta da v1 o recebe (`src/main/repositorios.ts` de lá). */
export type RepositorioDaArquiteta = { nome: string; pasta: string; branchBase?: string; somenteLeitura?: boolean; protegidos?: string[]; escritaSoEm?: string[]; mergeDoJean?: boolean; baseAndaSozinha?: boolean; baseDaVerdade?: boolean }

/**
 * A lista que vai à Arquiteta numa atividade comum (docs/PLANO-MULTI-REPO.md
 * da v1, fase 7): os repositórios clonados, com o nome da pasta, a base, o só
 * leitura e os protegidos da Configuração. Vazia com um só — aí a pasta do
 * projeto já é o repositório e tudo segue como sempre.
 */
export function repositoriosDaArquiteta(raiz: string, apelido: string): RepositorioDaArquiteta[] {
  const prontos = estadoGit(raiz, apelido).repositorios.filter((r) => r.estado === 'pronto')
  if (prontos.length < 2) return []
  return prontos.map(itemDaArquiteta)
}

/**
 * O repositório único do projeto, só para o EXECUTOR do notebook. Com um repositório só, `repositoriosDaArquiteta` devolve `[]` de
 * propósito (a ponte vê `projeto.pasta` como o próprio repositório e recusaria uma lista de um item cuja pasta é a do projeto), mas o
 * executor precisa saber onde fica o clone e qual é a base: sem isso ele supunha `projetos/<apelido>`, que não é repositório git, e
 * recusava todo o git da atividade. Daí um campo à parte no pedido (`repositoriosDoExecutor`), que só o executor lê. Com zero ou com
 * dois ou mais, `[]`: o que vale é a lista de `projeto.repositorios`, como sempre.
 */
export function repositoriosDoExecutor(raiz: string, apelido: string): RepositorioDaArquiteta[] {
  const prontos = estadoGit(raiz, apelido).repositorios.filter((r) => r.estado === 'pronto')
  return prontos.length === 1 ? prontos.map(itemDaArquiteta) : []
}

function itemDaArquiteta(r: EstadoGit['repositorios'][number]): RepositorioDaArquiteta {
  return {
    nome: basename(r.pasta),
    pasta: r.pasta,
    ...(r.branchBase ? { branchBase: r.branchBase } : {}),
    ...(r.somenteLeitura ? { somenteLeitura: true } : {}),
    ...(r.protegidos?.length ? { protegidos: r.protegidos } : {}),
    ...(r.escritaSoEm?.length ? { escritaSoEm: r.escritaSoEm } : {}),
    ...(r.mergeDoJean ? { mergeDoJean: true } : {}),
    // Sem repassar aqui a ponte nunca saberia que a base deste repositório anda sozinha (o merge seria recusado por não ser avanço rápido).
    ...(r.baseAndaSozinha ? { baseAndaSozinha: true } : {}),
    // A ponte aceita o campo (src/main/repositorios.ts); sem repassar aqui a Arquiteta nunca saberia onde mora a base da verdade.
    ...(r.baseDaVerdade ? { baseDaVerdade: true } : {})
  }
}

const BRANCH = /^(?!\/|.*\.\.|.*\/\/|.*\/$|.*\.lock$)[A-Za-z0-9._/-]{1,100}$/

async function saidaGit(args: string[], cwd: string): Promise<string> {
  return new Promise((ok, falha) =>
    execFile('git', args, { cwd, timeout: 30_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (erro, saida, stderr) =>
      erro ? falha(new Error(String(stderr).trim().split('\n').slice(-2).join(' ') || erro.message)) : ok(String(saida))
    )
  )
}

/** A branch padrão do remoto (`origin/HEAD`), ou `null`. */
async function branchPadrao(pasta: string): Promise<string | null> {
  try {
    return (await saidaGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], pasta)).trim().replace(/^origin\//, '') || null
  } catch {
    return null
  }
}

/** As branches do remoto de um repositório do projeto, perguntando ao GitHub com a credencial do projeto. */
export async function branchesDoRepositorio(raiz: string, apelido: string, nome: unknown): Promise<{ ok: true; branches: string[]; base: string | null } | Recusa> {
  const p = projetoOuRecusa(raiz, apelido)
  if ('ok' in p) return p
  const repo = (lerFicha(raiz, apelido)?.politica?.git?.repositorios ?? []).find((r) => basename(r.pasta) === nome)
  if (!repo || !existsSync(join(repo.pasta, '.git'))) return recusa(404, 'repositorio-inexistente', 'Repositório não encontrado neste projeto.')
  try {
    const saida = await saidaGit(['ls-remote', '--heads', 'origin'], repo.pasta)
    const branches = saida
      .split('\n')
      .map((l) => /refs\/heads\/(.+)$/.exec(l.trim())?.[1])
      .filter((b): b is string => !!b)
      .sort((a, b) => a.localeCompare(b))
    return { ok: true, branches, base: repo.branchBase ?? null }
  } catch (e) {
    return recusa(409, 'remoto-fora', `Não consegui listar as branches do remoto: ${String((e as Error).message).slice(0, 200)}`)
  }
}

/**
 * A branch de onde nascem as branches das atividades naquele repositório.
 * Vai para a ficha e também para o `ambientes.json` da `.IA` do repositório,
 * que é de onde a Arquiteta de hoje lê a base (`criarBranchDaAtividade`): em
 * todos os ambientes dele, porque a regra aqui é uma base por repositório.
 */
export async function salvarBranchBase(raiz: string, apelido: string, corpo: unknown): Promise<{ ok: true; ambientesAtualizados: number } | Recusa> {
  const p = projetoOuRecusa(raiz, apelido)
  if ('ok' in p) return p
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  // Além da regra da tela, a da ponte (não começa com "-", "/" nem "."; não termina em "." ): ela recusa a atividade se a base não passar.
  if (typeof c.branchBase !== 'string' || !BRANCH.test(c.branchBase) || !BRANCH_DA_PONTE.test(c.branchBase)) return recusa(400, 'branch-invalida', 'Nome de branch inválido.')
  const lista = await branchesDoRepositorio(raiz, apelido, c.repositorio)
  if (!lista.ok) return lista
  if (!lista.branches.includes(c.branchBase)) return recusa(400, 'branch-inexistente', `A branch "${c.branchBase}" não existe no remoto. As que existem: ${lista.branches.slice(0, 15).join(', ')}.`)
  const base = c.branchBase
  gravarPolitica(raiz, apelido, p.nome ?? apelido, (pol) => ({
    ...pol,
    git: { ...(pol.git ?? {}), repositorios: (pol.git?.repositorios ?? []).map((r) => (basename(r.pasta) === c.repositorio ? { ...r, branchBase: base } : r)) }
  }))
  // O ambientes.json do repositório, se o onboarding já o escreveu.
  const repo = (lerFicha(raiz, apelido)?.politica?.git?.repositorios ?? []).find((r) => basename(r.pasta) === c.repositorio)!
  const arq = join(existsSync(join(repo.pasta, 'docs', '.IA')) || !existsSync(join(repo.pasta, '.IA')) ? join(repo.pasta, 'docs', '.IA') : join(repo.pasta, '.IA'), 'environment', 'ambientes.json')
  let atualizados = 0
  if (existsSync(arq)) {
    try {
      const amb = JSON.parse(readFileSync(arq, 'utf8')) as Record<string, Record<string, unknown>>
      for (const k of Object.keys(amb)) if (amb[k] && typeof amb[k] === 'object') {
        amb[k]!.branchBase = base
        atualizados++
      }
      writeFileSync(arq, JSON.stringify(amb, null, 2) + '\n')
    } catch {
      /* ambientes.json estragado: a ficha já tem a base; o onboarding refeito acerta o arquivo */
    }
  }
  return { ok: true, ambientesAtualizados: atualizados }
}

/** Para os testes: espera os clones em andamento. */
export async function esperarClones(ms = 20_000) {
  const ate = Date.now() + ms
  while ([...clones.values()].some((c) => c.estado === 'clonando') && Date.now() < ate) await new Promise((r) => setTimeout(r, 50))
}

// ------------------------------------------------------------------ apoio às outras integrações (servidor/integracoes.ts)

/** A política da ficha, para quem precisa ler (as integrações). */
export const lerPoliticaDaTela = (raiz: string, apelido: string): Record<string, unknown> | null => lerFicha(raiz, apelido)?.politica ?? null

/** Grava na ficha que a tela cuida, mantendo o resto do documento. */
export function gravarPoliticaDaTela(raiz: string, apelido: string, nome: string, mudar: (p: Record<string, unknown> & { integracoes?: unknown }) => Record<string, unknown>) {
  gravarPolitica(raiz, apelido, nome, (pol) => mudar(pol) as Politica)
}

export const lerTokenDaConta = (raiz: string, apelido: string, variavel: string) => lerVariavel(caminhoConta(raiz, contaWeb(apelido)), variavel)
/** Na conta que a ficha usa (a compartilhada, nas fichas feitas à mão); sem ficha, na do projeto. */
export function temTokenNaConta(raiz: string, apelido: string, variavel: string): boolean {
  const conta = lerFicha(raiz, apelido)?.politica?.conta
  return temVariavel(caminhoConta(raiz, typeof conta === 'string' && /^[a-z0-9-]{1,40}$/.test(conta) ? conta : contaWeb(apelido)), variavel)
}

/** Grava um token na conta do projeto; nunca numa conta que a tela não criou. */
export function gravarTokenDaConta(raiz: string, apelido: string, variavel: string, valor: string): { ok: true } | { ok: false; mensagem: string } {
  const arquivo = caminhoConta(raiz, contaWeb(apelido))
  if (existsSync(arquivo) && lerFicha(raiz, apelido)?.politica?.conta !== contaWeb(apelido))
    return { ok: false, mensagem: `Já existe uma conta ${contaWeb(apelido)} que não foi criada por esta tela. Nada foi gravado.` }
  gravarVariavel(arquivo, variavel, valor)
  return { ok: true }
}
