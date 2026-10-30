// A ficha de QA de um projeto: o que a QA (e a Arquiteta, por `testar_na_tela`
// e `chamar_api`) precisa para provar na tela e pela API — os hosts
// permitidos, os logins declarados por NOME de variável do segredos.env, o
// ambiente de teste, se pode criar dados e como, e o que ela deve saber
// (G29 melhorias por agente, §5 item 1).
//
//   <pasta do projeto>/docs/.IA/environment/navegador.json
//
// É o arquivo que a ponte JÁ lê (mikoshi, src/main/navegador.ts,
// `lerConfigNavegador`): por isso mora na .IA do projeto, não em ~/acessos, e
// por isso `hosts` e `logins` seguem o esquema de lá à letra — um login sem
// `passos` ou sem `entrouQuando` faria a ponte recusar a ficha INTEIRA, e a
// prova de tela ficaria sem host nenhum. Os campos novos (`ambienteDeTeste`,
// `podeCriarDados`, `dadosDeTeste`, `observacoes`) a ponte passa a ler nos
// próximos passos; hoje ela os ignora sem reclamar.
//
// A ficha é da ponte; a tela só a preenche. Campo que a tela não conhece,
// no topo ou dentro de um login, é preservado como está. Segredo nunca passa
// por aqui: a ficha nomeia as CHAVES do segredos.env, e quem lê os valores é
// o processo filho da ponte.

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { EstadoQa, FichaQa, LoginQa, PassoDeTelaQa, RoteiroDeTelaQa } from '../compartilhado/tipos.ts'
import { nomesDoEnv } from './configuracao.ts'
import { lerProjetos } from './projetos.ts'

export type Recusa = { ok: false; status: 400 | 404 | 409; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

// As regras da ponte (navegador.ts), copiadas e não "parecidas": o que passa aqui tem de passar lá.
/** `exemplo.com`, `*.exemplo.com`, `127.0.0.1:8080/pasta/` — sem `http://`. */
const RE_HOST = /^(\*\.)?[A-Za-z0-9.-]+(:\d+)?(\/[\w./-]*)?$/
/** O nome de uma chave do segredos.env. */
const RE_VARIAVEL = /^[A-Z][A-Z0-9_]*$/
const RE_NOME_LOGIN = /^[a-z0-9][a-z0-9_-]{0,40}$/i
const RE_TECLA = /^[A-Za-z0-9+_ -]{1,40}$/
const RE_NOME_FOTO = /^[a-z0-9][a-z0-9_-]{0,60}$/i
const ACOES = ['abrir', 'clicar', 'digitar', 'teclar', 'esperar', 'ler', 'foto', 'conferir']
export const MAX_PASSOS_DE_LOGIN = 15
/** O teto da ponte (navegador.ts `MAX_ROTEIROS_DA_FICHA`): a ficha da QA lista os roteiros inteiros no estado da atividade. */
export const MAX_ROTEIROS = 30
const MAX_ESPERA_MS = 30_000

const RE_AMBIENTE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/
export const MAX_HOSTS = 40
export const MAX_LOGINS = 10
export const MAX_LINHAS_DE_DADOS = 20
export const LIMITE_LINHA = 300
export const LIMITE_TEXTO = 300
export const LIMITE_OBSERVACOES = 600

/** Os campos que a tela escreve; o resto do arquivo (e de cada login) é da ponte e fica como está. */
const CAMPOS_DA_FICHA = ['hosts', 'logins', 'ambienteDeTeste', 'podeCriarDados', 'dadosDeTeste', 'observacoes'] as const
const CAMPOS_DO_LOGIN = ['descricao', 'url', 'segredos', 'passos', 'entrouQuando', 'hosts'] as const

/**
 * Onde a .IA do projeto mora, como a ponte resolve (mikoshi, src/main/pastaIA.ts): `docs/.IA`; a `.IA` da raiz só quando
 * ela existe e a nova não. A do onboarding desta web testa `.IA/index.md`; aqui o que importa é ler/escrever o MESMO
 * arquivo que a ponte, então a regra é a dela.
 */
function pastaIAComoAPonte(pastaProjeto: string): string {
  const nova = join(pastaProjeto, 'docs', '.IA')
  if (existsSync(nova)) return nova
  const antiga = join(pastaProjeto, '.IA')
  return existsSync(antiga) ? antiga : nova
}

const arquivoDaFicha = (pastaProjeto: string) => join(pastaIAComoAPonte(pastaProjeto), 'environment', 'navegador.json')
const arquivoDeAmbientes = (pastaProjeto: string) => join(pastaIAComoAPonte(pastaProjeto), 'environment', 'ambientes.json')

/** O caminho como a tela mostra: o HOME vira `~`, como nos outros caminhos da Configuração. */
const caminhoCurto = (c: string) => c.replace(/\\/g, '/').replace(/^\/home\/[^/]+/, '~')

/** Os nomes dos ambientes declarados (as chaves do ambientes.json). Arquivo torto ou ausente: nenhum. */
function nomesDosAmbientes(pastaProjeto: string): string[] {
  try {
    const j: unknown = JSON.parse(readFileSync(arquivoDeAmbientes(pastaProjeto), 'utf8'))
    return j && typeof j === 'object' && !Array.isArray(j) ? Object.keys(j as object).filter((n) => RE_AMBIENTE.test(n)) : []
  } catch {
    return []
  }
}

/** Lê o arquivo cru. `null` sem arquivo; `{ erro }` quando não abre. */
function lerCru(arquivo: string): { bruto: Record<string, unknown> } | { erro: string } | null {
  if (!existsSync(arquivo)) return null
  try {
    const j: unknown = JSON.parse(readFileSync(arquivo, 'utf8'))
    if (!j || typeof j !== 'object' || Array.isArray(j)) return { erro: 'O navegador.json não é um objeto { hosts, logins }.' }
    return { bruto: j as Record<string, unknown> }
  } catch (e) {
    return { erro: `O navegador.json não abre como JSON (${String((e as Error).message).slice(0, 120)}).` }
  }
}

const listaDeTextos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/**
 * A ficha como a tela a recebe, lida com tolerância: o que estiver torto aparece como está, para o Jean ver e corrigir
 * (a escrita é que valida). `logins` vira lista, com o nome dentro.
 */
function montarFicha(bruto: Record<string, unknown>): FichaQa {
  const logins: LoginQa[] = []
  const brutoLogins = bruto.logins
  if (brutoLogins && typeof brutoLogins === 'object' && !Array.isArray(brutoLogins)) {
    for (const [nome, v] of Object.entries(brutoLogins as Record<string, unknown>)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue
      const l = v as Record<string, unknown>
      const s = l.segredos && typeof l.segredos === 'object' ? (l.segredos as Record<string, unknown>) : {}
      const q = l.entrouQuando && typeof l.entrouQuando === 'object' ? (l.entrouQuando as Record<string, unknown>) : {}
      const segredos = Object.fromEntries(['url', 'usuario', 'senha'].filter((k) => typeof s[k] === 'string').map((k) => [k, s[k] as string]))
      logins.push({
        nome,
        ...(typeof l.descricao === 'string' ? { descricao: l.descricao } : {}),
        ...(typeof l.url === 'string' ? { url: l.url } : {}),
        ...(Object.keys(segredos).length ? { segredos } : {}),
        passos: Array.isArray(l.passos) ? (l.passos.filter((p) => p && typeof p === 'object') as PassoDeTelaQa[]) : [],
        entrouQuando: { ...(typeof q.texto === 'string' ? { texto: q.texto } : {}), ...(typeof q.urlContem === 'string' ? { urlContem: q.urlContem } : {}) },
        ...(Array.isArray(l.hosts) ? { hosts: listaDeTextos(l.hosts) } : {})
      })
    }
  }
  const d = bruto.dadosDeTeste && typeof bruto.dadosDeTeste === 'object' ? (bruto.dadosDeTeste as Record<string, unknown>) : null
  // Roteiros (FLUXO-V3 F7): a ponte os lê do mesmo arquivo para a QA. Aqui, leitura tolerante — o que não tem forma de roteiro some da
  // lista mostrada, mas continua no arquivo (a escrita só troca `roteiros` quando o corpo os traz).
  const roteiros: RoteiroDeTelaQa[] = Array.isArray(bruto.roteiros)
    ? (bruto.roteiros as unknown[]).flatMap((r): RoteiroDeTelaQa[] => {
        if (!r || typeof r !== 'object' || Array.isArray(r)) return []
        const o = r as Record<string, unknown>
        if (typeof o.nome !== 'string' || typeof o.para !== 'string' || !Array.isArray(o.passos)) return []
        return [{ nome: o.nome, para: o.para, passos: o.passos.filter((p) => p && typeof p === 'object') as PassoDeTelaQa[], ...(typeof o.nota === 'string' && o.nota ? { nota: o.nota } : {}) }]
      })
    : []
  return {
    hosts: listaDeTextos(bruto.hosts),
    logins,
    ...(typeof bruto.ambienteDeTeste === 'string' ? { ambienteDeTeste: bruto.ambienteDeTeste } : {}),
    ...(typeof bruto.podeCriarDados === 'boolean' ? { podeCriarDados: bruto.podeCriarDados } : {}),
    ...(d ? { dadosDeTeste: { criar: listaDeTextos(d.criar), limpar: listaDeTextos(d.limpar) } } : {}),
    ...(roteiros.length ? { roteiros } : {}),
    ...(typeof bruto.observacoes === 'string' ? { observacoes: bruto.observacoes } : {})
  }
}

/** O que a tela mostra. Quem chama já conferiu que o projeto existe. */
export function lerQa(raiz: string, apelido: string): EstadoQa {
  const projeto = lerProjetos(raiz).find((p) => p.apelido === apelido)
  const pasta = projeto?.pasta ?? join(raiz, 'projetos', apelido)
  const arquivo = arquivoDaFicha(pasta)
  const cru = lerCru(arquivo)
  return {
    caminho: caminhoCurto(arquivo),
    existe: cru !== null,
    modificadoEm: cru ? statSync(arquivo).mtimeMs : null,
    ficha: cru && 'bruto' in cru ? montarFicha(cru.bruto) : null,
    erro: cru && 'erro' in cru ? cru.erro : null,
    ambientes: nomesDosAmbientes(pasta),
    variaveis: nomesDoEnv(join(raiz, 'acessos', apelido, 'segredos.env')) ?? []
  }
}

// ------------------------------------------------------------------ validação da escrita

type Validado<T> = { ok: true; valor: T } | Recusa
const invalido = (codigo: string, mensagem: string): Recusa => recusa(400, codigo, mensagem)

/**
 * Uma entrada de host como a ponte a quer. Endereço completo (`https://cdn.exemplo.com/ctrle7/`) vira
 * `cdn.exemplo.com/ctrle7/` — COM porta e prefixo quando houver, como `chamar_api` faz com as URLs do ambientes.json: o
 * ambiente é "esta máquina, esta porta, esta pasta". Só http(s); o resto é recusado.
 */
export function normalizarHost(entrada: string): string | null {
  const t = entrada.trim()
  if (!t) return null
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) {
    let u: URL
    try {
      u = new URL(t)
    } catch {
      return null
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const h = `${u.hostname.toLowerCase()}${u.port ? `:${u.port}` : ''}${u.pathname && u.pathname !== '/' ? u.pathname : ''}`
    return RE_HOST.test(h) ? h : null
  }
  return RE_HOST.test(t) ? t : null
}

function validarHosts(v: unknown, onde: string, max = MAX_HOSTS): Validado<string[]> {
  if (v === undefined) return { ok: true, valor: [] }
  if (!Array.isArray(v) || v.some((h) => typeof h !== 'string')) return invalido('hosts-invalidos', `${onde}: precisa ser uma lista de hosts.`)
  const saida: string[] = []
  for (const h of v as string[]) {
    if (!h.trim()) continue
    const n = normalizarHost(h)
    if (!n) return invalido('host-invalido', `${onde}: "${h.trim().slice(0, 80)}" não é um host válido. Use o nome da máquina (cdn.exemplo.com, *.exemplo.com, 127.0.0.1:8080/pasta/) ou um endereço http(s) completo.`)
    if (!saida.includes(n)) saida.push(n)
  }
  if (saida.length > max) return invalido('hosts-demais', `${onde}: são no máximo ${max} hosts.`)
  return { ok: true, valor: saida }
}

/** A validação de passos da ponte (`validarPassos` com placeholders), no que decide aceitar ou recusar. */
export function validarPassos(entrada: unknown, onde: string): Validado<PassoDeTelaQa[]> {
  if (!Array.isArray(entrada)) return invalido('passos-invalidos', `${onde}: os passos precisam ser uma lista JSON de objetos { "acao": ... }.`)
  if (entrada.length === 0) return invalido('passos-vazios', `${onde}: declare pelo menos um passo (digitar o usuário, a senha e clicar em entrar).`)
  if (entrada.length > MAX_PASSOS_DE_LOGIN) return invalido('passos-demais', `${onde}: o login vai até ${MAX_PASSOS_DE_LOGIN} passos.`)
  const passos: PassoDeTelaQa[] = []
  for (const [i, bruto] of entrada.entries()) {
    const n = i + 1
    if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return invalido('passo-invalido', `${onde}, passo ${n}: precisa ser um objeto { "acao": ... }.`)
    const p = bruto as Record<string, unknown>
    const acao = p.acao
    if (typeof acao !== 'string' || !ACOES.includes(acao)) return invalido('passo-invalido', `${onde}, passo ${n}: a ação "${String(acao).slice(0, 30)}" não existe — as ações são ${ACOES.join(', ')}.`)
    const falta = (campo: string) => invalido('passo-invalido', `${onde}, passo ${n} (${acao}): falta "${campo}".`)
    const texto = (campo: string, teto: number) => (typeof p[campo] === 'string' && (p[campo] as string).length > 0 && (p[campo] as string).length <= teto ? (p[campo] as string) : null)
    const limpo: PassoDeTelaQa = { acao }
    switch (acao) {
      case 'abrir': {
        const url = texto('url', 2000)
        if (!url) return falta('url')
        limpo.url = url
        break
      }
      case 'clicar': {
        const alvo = texto('alvo', 300)
        if (!alvo) return falta('alvo')
        limpo.alvo = alvo
        break
      }
      case 'digitar': {
        const alvo = texto('alvo', 300)
        if (!alvo) return falta('alvo')
        if (typeof p.texto !== 'string' || p.texto.length > 2000) return falta('texto')
        limpo.alvo = alvo
        limpo.texto = p.texto
        break
      }
      case 'teclar': {
        const tecla = texto('tecla', 40)
        if (!tecla || !RE_TECLA.test(tecla)) return invalido('passo-invalido', `${onde}, passo ${n} (teclar): "tecla" precisa ser um nome como Enter, Tab, Escape ou Control+A.`)
        limpo.tecla = tecla
        break
      }
      case 'esperar': {
        const alvo = typeof p.alvo === 'string' && p.alvo.length > 0 ? p.alvo.slice(0, 300) : undefined
        if (!alvo && p.ms === undefined) return invalido('passo-invalido', `${onde}, passo ${n} (esperar): informe "alvo" (o que esperar aparecer) ou "ms" (uma pausa).`)
        if (alvo) limpo.alvo = alvo
        break
      }
      case 'ler': {
        if (typeof p.alvo === 'string' && p.alvo.length > 0) limpo.alvo = p.alvo.slice(0, 300)
        break
      }
      case 'foto': {
        if (p.nome !== undefined) {
          if (typeof p.nome !== 'string' || !RE_NOME_FOTO.test(p.nome)) return invalido('passo-invalido', `${onde}, passo ${n} (foto): "nome" só aceita letras, números, "-" e "_" (até 60), sem extensão.`)
          limpo.nome = p.nome
        }
        break
      }
      case 'conferir': {
        const t = texto('texto', 300)
        if (!t) return falta('texto')
        limpo.texto = t
        if (typeof p.alvo === 'string' && p.alvo.length > 0) limpo.alvo = p.alvo.slice(0, 300)
        if (p.exato !== undefined) {
          if (typeof p.exato !== 'boolean') return invalido('passo-invalido', `${onde}, passo ${n} (conferir): "exato" precisa ser true ou false.`)
          if (p.exato) limpo.exato = true
        }
        break
      }
    }
    if (p.ms !== undefined) {
      if (typeof p.ms !== 'number' || !Number.isFinite(p.ms) || p.ms < 0 || p.ms > MAX_ESPERA_MS) return invalido('passo-invalido', `${onde}, passo ${n} (${acao}): "ms" precisa ser um número entre 0 e ${MAX_ESPERA_MS}.`)
      if (acao === 'esperar' || acao === 'conferir') limpo.ms = Math.round(p.ms)
    }
    passos.push(limpo)
  }
  return { ok: true, valor: passos }
}

/** Um login validado, sem o nome (o nome é a chave do mapa no arquivo). */
type LoginNoArquivo = Omit<LoginQa, 'nome'>

function validarLogin(bruto: unknown, i: number): Validado<{ nome: string; login: LoginNoArquivo }> {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return invalido('login-invalido', `Login ${i + 1}: precisa ser um objeto.`)
  const l = bruto as Record<string, unknown>
  const nome = typeof l.nome === 'string' ? l.nome.trim() : ''
  if (!RE_NOME_LOGIN.test(nome)) return invalido('login-nome-invalido', `Login ${i + 1}: o nome só aceita letras, números, "-" e "_" (até 41), ex.: suporte.`)
  const onde = `Login "${nome}"`
  const login: LoginNoArquivo = { passos: [], entrouQuando: {} }

  if (l.descricao !== undefined && l.descricao !== '') {
    if (typeof l.descricao !== 'string' || l.descricao.length > LIMITE_TEXTO) return invalido('login-invalido', `${onde}: a descrição vai até ${LIMITE_TEXTO} caracteres.`)
    login.descricao = l.descricao.trim()
  }
  if (l.url !== undefined && l.url !== '') {
    const u = typeof l.url === 'string' ? l.url.trim() : ''
    let ok = false
    try {
      const p = new URL(u).protocol
      ok = p === 'http:' || p === 'https:'
    } catch {
      ok = false
    }
    if (!ok || u.length > 2000) return invalido('login-url-invalida', `${onde}: a URL da tela de login precisa ser um endereço http(s) completo.`)
    login.url = u
  }
  if (l.segredos !== undefined) {
    if (!l.segredos || typeof l.segredos !== 'object' || Array.isArray(l.segredos)) return invalido('login-invalido', `${onde}: "segredos" precisa ser um objeto { url?, usuario?, senha? }.`)
    const s = l.segredos as Record<string, unknown>
    const segredos: NonNullable<LoginQa['segredos']> = {}
    for (const campo of ['url', 'usuario', 'senha'] as const) {
      if (s[campo] === undefined || s[campo] === '') continue
      const v = typeof s[campo] === 'string' ? (s[campo] as string).trim().toUpperCase() : ''
      if (!RE_VARIAVEL.test(v) || v.length > 64) return invalido('variavel-invalida', `${onde}: ${campo} precisa ser o NOME de uma variável do segredos.env (maiúsculas, números e "_", começando por letra), nunca o valor.`)
      segredos[campo] = v
    }
    if (Object.keys(segredos).length) login.segredos = segredos
  }
  const passos = validarPassos(l.passos, onde)
  if (!passos.ok) return passos
  login.passos = passos.valor
  const q = l.entrouQuando && typeof l.entrouQuando === 'object' && !Array.isArray(l.entrouQuando) ? (l.entrouQuando as Record<string, unknown>) : {}
  for (const campo of ['texto', 'urlContem'] as const) {
    if (q[campo] === undefined || q[campo] === '') continue
    if (typeof q[campo] !== 'string' || (q[campo] as string).length > LIMITE_TEXTO) return invalido('login-invalido', `${onde}: "${campo}" de entrouQuando vai até ${LIMITE_TEXTO} caracteres.`)
    login.entrouQuando[campo] = (q[campo] as string).trim()
  }
  if (!login.entrouQuando.texto && !login.entrouQuando.urlContem) return invalido('login-sem-entrou-quando', `${onde}: diga como saber que entrou — um texto que aparece depois do login e/ou um pedaço da URL. Sem isso a ponte recusa a ficha.`)
  const hosts = validarHosts(l.hosts, `${onde}, hosts`)
  if (!hosts.ok) return hosts
  if (hosts.valor.length) login.hosts = hosts.valor
  return { ok: true, valor: { nome, login } }
}

/** Os roteiros como a ponte os quer (`validarConfigNavegador`): nome único até 80, "para" até 300, passos válidos, nota até 600. */
function validarRoteiros(v: unknown): Validado<RoteiroDeTelaQa[]> {
  if (!Array.isArray(v)) return invalido('roteiros-invalidos', 'Os roteiros precisam ser uma lista de { nome, para, passos, nota? }.')
  if (v.length > MAX_ROTEIROS) return invalido('roteiros-demais', `São no máximo ${MAX_ROTEIROS} roteiros.`)
  const saida: RoteiroDeTelaQa[] = []
  for (const [i, bruto] of v.entries()) {
    if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return invalido('roteiro-invalido', `Roteiro ${i + 1}: precisa ser um objeto { nome, para, passos }.`)
    const r = bruto as Record<string, unknown>
    const nome = typeof r.nome === 'string' ? r.nome.trim() : ''
    if (!nome || nome.length > 80) return invalido('roteiro-invalido', `Roteiro ${i + 1}: falta "nome" (até 80 caracteres).`)
    if (saida.some((x) => x.nome.toLowerCase() === nome.toLowerCase())) return invalido('roteiro-repetido', `Roteiro "${nome}": o nome está repetido.`)
    const para = typeof r.para === 'string' ? r.para.trim() : ''
    if (!para || para.length > 300) return invalido('roteiro-invalido', `Roteiro "${nome}": falta "para" (o que ele faz, em uma frase de até 300 caracteres).`)
    const passos = validarPassos(r.passos, `Roteiro "${nome}"`)
    if (!passos.ok) return passos
    const nota = typeof r.nota === 'string' && r.nota.trim() ? r.nota.trim().slice(0, 600) : undefined
    saida.push({ nome, para, passos: passos.valor, ...(nota ? { nota } : {}) })
  }
  return { ok: true, valor: saida }
}

function validarLinhas(v: unknown, onde: string): Validado<string[]> {
  if (v === undefined) return { ok: true, valor: [] }
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) return invalido('dados-invalidos', `${onde}: precisa ser uma lista de linhas.`)
  const linhas = (v as string[]).map((x) => x.trim()).filter(Boolean)
  if (linhas.length > MAX_LINHAS_DE_DADOS) return invalido('dados-demais', `${onde}: são no máximo ${MAX_LINHAS_DE_DADOS} linhas.`)
  const longa = linhas.find((x) => x.length > LIMITE_LINHA)
  if (longa) return invalido('dados-invalidos', `${onde}: cada linha vai até ${LIMITE_LINHA} caracteres.`)
  return { ok: true, valor: linhas }
}

/** O corpo do POST, validado: a ficha como vai para o arquivo (logins em mapa), sem os campos vazios. */
function validarFicha(corpo: unknown): Validado<Record<string, unknown>> {
  const c = (corpo && typeof corpo === 'object' && !Array.isArray(corpo) ? corpo : {}) as Record<string, unknown>
  const hosts = validarHosts(c.hosts, 'Hosts')
  if (!hosts.ok) return hosts
  const logins: Record<string, LoginNoArquivo> = {}
  if (c.logins !== undefined) {
    if (!Array.isArray(c.logins)) return invalido('logins-invalidos', 'Os logins precisam ser uma lista.')
    if (c.logins.length > MAX_LOGINS) return invalido('logins-demais', `São no máximo ${MAX_LOGINS} logins.`)
    for (const [i, l] of c.logins.entries()) {
      const v = validarLogin(l, i)
      if (!v.ok) return v
      if (logins[v.valor.nome]) return invalido('login-repetido', `Há dois logins chamados "${v.valor.nome}".`)
      logins[v.valor.nome] = v.valor.login
    }
  }
  const ficha: Record<string, unknown> = { hosts: hosts.valor, logins }
  if (c.ambienteDeTeste !== undefined && c.ambienteDeTeste !== '') {
    const a = typeof c.ambienteDeTeste === 'string' ? c.ambienteDeTeste.trim() : ''
    if (!RE_AMBIENTE.test(a)) return invalido('ambiente-invalido', 'O ambiente de teste é o nome de um ambiente do ambientes.json (ex.: teste05): letras, números, ".", "-" e "_".')
    ficha.ambienteDeTeste = a
  }
  if (c.podeCriarDados !== undefined) {
    if (typeof c.podeCriarDados !== 'boolean') return invalido('pode-criar-invalido', '"Pode criar dados" é sim ou não.')
    ficha.podeCriarDados = c.podeCriarDados
  }
  if (c.dadosDeTeste !== undefined) {
    if (!c.dadosDeTeste || typeof c.dadosDeTeste !== 'object' || Array.isArray(c.dadosDeTeste)) return invalido('dados-invalidos', 'Os dados de teste precisam ser { criar: [...], limpar: [...] }.')
    const d = c.dadosDeTeste as Record<string, unknown>
    const criar = validarLinhas(d.criar, 'Criar dados')
    if (!criar.ok) return criar
    const limpar = validarLinhas(d.limpar, 'Limpar dados')
    if (!limpar.ok) return limpar
    if (criar.valor.length || limpar.valor.length) ficha.dadosDeTeste = { criar: criar.valor, limpar: limpar.valor }
  }
  // Roteiros: passthrough tipado. Corpo SEM `roteiros` = a tela não os conhece, e eles ficam como estão no arquivo; COM (inclusive `[]`) troca.
  if (c.roteiros !== undefined) {
    const r = validarRoteiros(c.roteiros)
    if (!r.ok) return r
    ficha.roteiros = r.valor
  }
  if (c.observacoes !== undefined && c.observacoes !== '') {
    if (typeof c.observacoes !== 'string' || c.observacoes.length > LIMITE_OBSERVACOES) return invalido('observacoes-longas', `As observações vão até ${LIMITE_OBSERVACOES} caracteres: o que a QA precisa saber, não um manual.`)
    ficha.observacoes = c.observacoes.trim()
  }
  return { ok: true, valor: ficha }
}

// ------------------------------------------------------------------ escrita

/** Tudo do objeto menos os campos listados: o que é de outro dono e fica. */
function semOsCampos(o: Record<string, unknown>, campos: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([k]) => !campos.includes(k)))
}

function gravar(arquivo: string, ficha: Record<string, unknown>) {
  mkdirSync(dirname(arquivo), { recursive: true })
  const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, JSON.stringify(ficha, null, 2) + '\n', { mode: 0o600 })
  renameSync(temporario, arquivo)
}

/**
 * Grava a ficha inteira (a tela manda tudo de uma vez). O que já estava no arquivo e a tela não conhece — um campo no
 * topo, um campo dentro de um login — continua lá; o que a tela conhece é trocado pelo que veio (campo esvaziado some).
 * Login que saiu da lista sai do arquivo.
 */
export function salvarQa(raiz: string, apelido: string, corpo: unknown): ({ ok: true } & EstadoQa) | Recusa {
  const projeto = lerProjetos(raiz).find((p) => p.apelido === apelido)
  if (!projeto) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  // A ficha mora dentro da pasta do projeto; sem a pasta nesta máquina, não há onde a ponte ler.
  if (!existsSync(projeto.pasta)) return recusa(409, 'pasta-inexistente', `A pasta do projeto (${caminhoCurto(projeto.pasta)}) não existe nesta máquina; a ficha mora dentro dela, em docs/.IA/environment/.`)
  const v = validarFicha(corpo)
  if (!v.ok) return v

  const arquivo = arquivoDaFicha(projeto.pasta)
  const cru = lerCru(arquivo)
  // Arquivo que não abre: salvar por cima apagaria o que a ponte tinha lá e a tela não consegue ler.
  if (cru && 'erro' in cru) return recusa(409, 'ficha-ilegivel', `${cru.erro} Conserte o arquivo à mão antes de salvar pela tela.`)
  const antes = cru?.bruto ?? {}
  const loginsAntes = antes.logins && typeof antes.logins === 'object' && !Array.isArray(antes.logins) ? (antes.logins as Record<string, unknown>) : {}
  const logins: Record<string, unknown> = {}
  for (const [nome, login] of Object.entries(v.valor.logins as Record<string, LoginNoArquivo>)) {
    const anterior = loginsAntes[nome]
    const resto = anterior && typeof anterior === 'object' && !Array.isArray(anterior) ? semOsCampos(anterior as Record<string, unknown>, CAMPOS_DO_LOGIN) : {}
    logins[nome] = { ...login, ...resto }
  }
  // `roteiros` só é "da tela" quando o corpo os trouxe; `[]` os apaga do arquivo.
  const trouxeRoteiros = Array.isArray(v.valor.roteiros)
  const { roteiros: _roteiros, ...resto } = v.valor
  const roteirosNovos = trouxeRoteiros && (v.valor.roteiros as unknown[]).length ? { roteiros: v.valor.roteiros } : {}
  gravar(arquivo, { ...resto, logins, ...roteirosNovos, ...semOsCampos(antes, trouxeRoteiros ? [...CAMPOS_DA_FICHA, 'roteiros'] : CAMPOS_DA_FICHA) })
  return { ok: true, ...lerQa(raiz, apelido) }
}
