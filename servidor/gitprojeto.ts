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
import { dirname, join } from 'node:path'
import type { EstadoGit, NivelGit, Projeto, RepositorioDoProjeto } from '../compartilhado/tipos.ts'
import type { ClienteGitHub } from './github.ts'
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
  git?: { nivel?: NivelGit; usuario?: string; identidade?: { nome: string; email: string }; repositorios?: RepositorioDoProjeto[] }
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
    estado: existsSync(join(r.pasta, '.git')) ? 'pronto' : 'faltando'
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
  const ocupado = (a: string) => existentes.some((p) => p.apelido === a) || existsSync(join(raiz, 'projetos', a)) || existsSync(join(raiz, 'acessos', a)) || RESERVADOS.has(a)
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

export async function salvarGit(raiz: string, apelido: string, corpo: unknown, github: ClienteGitHub): Promise<{ ok: true } | Recusa> {
  const p = projetoOuRecusa(raiz, apelido)
  if ('ok' in p) return p
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const mudancas: ((pol: Politica) => Politica)[] = []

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
    // Só escreve numa conta que a própria tela criou para este projeto.
    const arquivo = caminhoConta(raiz, contaWeb(apelido))
    if (existsSync(arquivo) && lerFicha(raiz, apelido)?.politica?.conta !== contaWeb(apelido))
      return recusa(409, 'conta-alheia', `Já existe uma conta ${contaWeb(apelido)} que não foi criada por esta tela. Nada foi gravado.`)
    gravarVariavel(arquivo, 'GITHUB_PAT', token)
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

export async function listarRepositorios(raiz: string, apelido: string, github: ClienteGitHub) {
  const p = projetoOuRecusa(raiz, apelido)
  if ('ok' in p) return p
  const token = lerVariavel(caminhoConta(raiz, contaWeb(apelido)), 'GITHUB_PAT')
  if (!token) return recusa(409, 'sem-github', 'Conecte o GitHub do projeto primeiro.')
  try {
    return { ok: true as const, repositorios: await github.repositorios(token) }
  } catch (e) {
    return recusa(500, 'github-fora', String((e as Error).message).slice(0, 200))
  }
}

// ------------------------------------------------------------------ clonar

const rodarGit = (args: string[], cwd?: string, timeout = 10 * 60_000) =>
  new Promise<void>((ok, falha) =>
    execFile('git', args, { cwd, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (erro, _o, stderr) =>
      erro ? falha(new Error(String(stderr).trim().split('\n').slice(-3).join(' ') || erro.message)) : ok()
    )
  )

/** Liga o helper da conta do projeto no clone (passando na frente do helper global) e a identidade. */
async function configurarClone(raiz: string, pasta: string, conta: string, identidade: { nome: string; email: string } | null) {
  // A .IA do repositório fica fora do git, como na v1: `.git/info/exclude`, nunca o .gitignore.
  const exclude = join(pasta, '.git', 'info', 'exclude')
  const atual = existsSync(exclude) ? readFileSync(exclude, 'utf8') : ''
  if (!/^\/?\.IA\/?$/m.test(atual)) {
    mkdirSync(dirname(exclude), { recursive: true })
    const quebra = atual && !atual.endsWith('\n') ? '\n' : ''
    writeFileSync(exclude, `${atual}${quebra}# a .IA da Mikoshi (documentação canônica) não é versionada\n.IA/\n`)
  }
  await rodarGit(['config', '--local', '--unset-all', 'credential.helper'], pasta).catch(() => {})
  await rodarGit(['config', '--local', '--add', 'credential.helper', ''], pasta)
  await rodarGit(['config', '--local', '--add', 'credential.helper', `${caminhoHelper(raiz)} ${conta}`], pasta)
  if (identidade) {
    await rodarGit(['config', '--local', 'user.name', identidade.nome], pasta)
    await rodarGit(['config', '--local', 'user.email', identidade.email], pasta)
  }
}

export function clonar(raiz: string, apelido: string, corpo: unknown, github: ClienteGitHub): { ok: true; repo: RepositorioDoProjeto } | Recusa {
  const p = projetoOuRecusa(raiz, apelido)
  if ('ok' in p) return p
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  if (typeof c.dono !== 'string' || typeof c.nome !== 'string' || !NOME_GH.test(c.dono) || !NOME_GH.test(c.nome) || c.nome.startsWith('.'))
    return recusa(400, 'repositorio-invalido', 'Repositório inválido.')
  if (!lerVariavel(caminhoConta(raiz, contaWeb(apelido)), 'GITHUB_PAT')) return recusa(409, 'sem-github', 'Conecte o GitHub do projeto primeiro.')
  const estado = estadoGit(raiz, apelido)
  if (estado.pastaEhRepositorio && !estado.repositorios.length)
    return recusa(409, 'pasta-ja-e-repositorio', 'A pasta deste projeto já é um repositório. Vários repositórios num projeto assim ficam para depois.')
  const url = github.urlDeClone(c.dono, c.nome)
  if (estado.repositorios.some((r) => r.url === url)) return recusa(409, 'ja-esta-no-projeto', 'Este repositório já está no projeto.')

  const pasta = join(raiz, 'projetos', apelido, c.nome)
  if (existsSync(pasta) && readdirSync(pasta).length) return recusa(409, 'pasta-ocupada', `Já existe uma pasta ${c.nome} no projeto.`)
  const principal = c.principal === true || !estado.repositorios.some((r) => r.principal)
  const repo: RepositorioDoProjeto = { url, pasta, principal }
  const chave = `${raiz}|${apelido}/${c.nome}`
  clones.set(chave, { estado: 'clonando', repo })
  const helper = `${caminhoHelper(raiz)} ${contaWeb(apelido)}`

  void (async () => {
    try {
      // O helper do projeto vale já no clone, na frente de qualquer helper global.
      await rodarGit(['-c', 'credential.helper=', '-c', `credential.helper=${helper}`, 'clone', '--quiet', url, pasta])
      await configurarClone(raiz, pasta, contaWeb(apelido), estadoGit(raiz, apelido).identidade)
      gravarPolitica(raiz, apelido, p.nome ?? apelido, (pol) => {
        const lista = (pol.git?.repositorios ?? []).map((r) => (principal ? { ...r, principal: false } : r))
        return { ...pol, git: { ...(pol.git ?? {}), repositorios: [...lista, repo] } }
      })
      // O principal é onde a Arquiteta trabalha: vira a pasta do projeto no registro.
      if (principal) gravarRegistro(raiz, lerProjetos(raiz).map((x) => (x.apelido === apelido ? { ...x, pasta } : x)))
      clones.delete(chave)
      console.log(`[mikoshi-web] ${apelido}: clonado ${c.dono}/${c.nome}${principal ? ' (principal)' : ''}`)
    } catch (e) {
      clones.set(chave, { estado: 'erro', erro: String((e as Error).message).slice(0, 300), repo })
      console.error(`[mikoshi-web] ${apelido}: o clone de ${c.dono}/${c.nome} falhou`)
    }
  })()
  return { ok: true, repo }
}

/** Para os testes: espera os clones em andamento. */
export async function esperarClones(ms = 20_000) {
  const ate = Date.now() + ms
  while ([...clones.values()].some((c) => c.estado === 'clonando') && Date.now() < ate) await new Promise((r) => setTimeout(r, 50))
}
