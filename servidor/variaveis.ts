// As variáveis de ambiente de um projeto: usuário e senha de banco, login da
// plataforma, servidor/SSH, VPN, por ambiente (desenvolvimento, homologação,
// produção). Tudo a nível de projeto.
//
//   ~/acessos/<apelido>/segredos.env     os VALORES (600), num lugar só, no
//                                        formato que os wrappers da ponte já
//                                        leem com `set -a; . arquivo`
//   ~/acessos/<apelido>/variaveis.json   o que a tela precisa para organizar:
//                                        ambiente, grupo, descrição e se é
//                                        segredo. Nenhum valor aqui.
//
// Segredo (senha, token, chave) é só de escrita: a tela grava e nunca mais
// recebe o valor de volta, só "definida em …". Valor que não é segredo (host,
// porta, usuário, URL) a tela mostra, para dar para conferir.
//
// Guardar não é usar: a ponte ainda não entrega o segredos.env às sessões. A
// ficha (quando a tela cuida dela) passa a listar os NOMES e as descrições,
// para a Arquiteta saber que existem.

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AmbienteVar, EstadoVariaveis, Variavel } from '../compartilhado/tipos.ts'
import { lerProjetos } from './projetos.ts'

export const AMBIENTES: AmbienteVar[] = ['dev', 'hml', 'prod', 'geral']
const NOME = /^[A-Z][A-Z0-9_]{0,63}$/
const LIMITE_VALOR = 4000
const LIMITE_DESCRICAO = 200

type Meta = { nome: string; ambiente: AmbienteVar; grupo: string; descricao: string; segredo: boolean; atualizadaEm: string }

const pasta = (raiz: string, apelido: string) => join(raiz, 'acessos', apelido)
const arqEnv = (raiz: string, apelido: string) => join(pasta(raiz, apelido), 'segredos.env')
const arqMeta = (raiz: string, apelido: string) => join(pasta(raiz, apelido), 'variaveis.json')

export type Recusa = { ok: false; status: 400 | 404 | 409; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

function gravar600(arquivo: string, conteudo: string) {
  mkdirSync(dirname(arquivo), { recursive: true, mode: 0o700 })
  const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, conteudo, { mode: 0o600 })
  renameSync(temporario, arquivo)
}

/** Aspa simples no estilo do shell: o arquivo é lido com `set -a; . arquivo`. */
const citar = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`

function descitar(v: string): string {
  const t = v.trim()
  if (t.startsWith("'") && t.endsWith("'") && t.length >= 2) return t.slice(1, -1).replace(/'\\''/g, "'")
  if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) return t.slice(1, -1)
  return t
}

/** Os valores do `.env`, por nome. Linhas que não são variável (comentários) ficam de fora. */
function lerEnv(raiz: string, apelido: string): Map<string, string> {
  const arq = arqEnv(raiz, apelido)
  const m = new Map<string, string>()
  if (!existsSync(arq)) return m
  for (const linha of readFileSync(arq, 'utf8').split('\n')) {
    const r = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(linha)
    if (r) m.set(r[1]!, descitar(r[2]!))
  }
  return m
}

/** Reescreve o `.env` trocando, acrescentando ou tirando uma variável e mantendo as outras linhas como estão. */
function mudarEnv(raiz: string, apelido: string, nome: string, valor: string | null) {
  const arq = arqEnv(raiz, apelido)
  const linhas = existsSync(arq) ? readFileSync(arq, 'utf8').split('\n') : []
  const re = new RegExp(`^\\s*(?:export\\s+)?${nome}\\s*=`)
  const sem = linhas.filter((l) => !re.test(l))
  while (sem.length && sem[sem.length - 1] === '') sem.pop()
  if (valor !== null) sem.push(`${nome}=${citar(valor)}`)
  gravar600(arq, sem.length ? sem.join('\n') + '\n' : '')
}

function lerMeta(raiz: string, apelido: string): Meta[] {
  try {
    const j: unknown = JSON.parse(readFileSync(arqMeta(raiz, apelido), 'utf8'))
    return Array.isArray(j) ? (j as Meta[]).filter((m) => m && typeof m.nome === 'string' && NOME.test(m.nome)) : []
  } catch {
    return []
  }
}

const gravarMeta = (raiz: string, apelido: string, metas: Meta[]) => gravar600(arqMeta(raiz, apelido), JSON.stringify(metas, null, 2) + '\n')

/** O que a tela mostra. Valor de segredo NUNCA sai daqui. */
export function lerVariaveis(raiz: string, apelido: string): EstadoVariaveis {
  const env = lerEnv(raiz, apelido)
  const metas = lerMeta(raiz, apelido)
  const conhecidas = new Set(metas.map((m) => m.nome))
  const itens: Variavel[] = metas.map((m) => ({
    nome: m.nome,
    ambiente: m.ambiente,
    grupo: m.grupo,
    descricao: m.descricao,
    segredo: m.segredo,
    definida: env.has(m.nome) && env.get(m.nome) !== '',
    atualizadaEm: m.atualizadaEm,
    ...(m.segredo ? {} : { valor: env.get(m.nome) ?? '' })
  }))
  // Variáveis que já estavam no arquivo (escritas à mão): aparecem como segredo, sem valor.
  for (const nome of env.keys())
    if (!conhecidas.has(nome)) itens.push({ nome, ambiente: 'geral', grupo: 'avulsa', descricao: 'Já estava no arquivo, escrita à mão.', segredo: true, definida: true, atualizadaEm: null })
  const arq = arqEnv(raiz, apelido)
  return { caminho: `~/acessos/${apelido}/segredos.env`, existe: existsSync(arq), modificadoEm: existsSync(arq) ? statSync(arq).mtimeMs : null, itens }
}

export function salvarVariavel(raiz: string, apelido: string, corpo: unknown): { ok: true } | Recusa {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const acao = c.acao
  const nome = typeof c.nome === 'string' ? c.nome.trim().toUpperCase() : ''
  if (!NOME.test(nome)) return recusa(400, 'nome-invalido', 'O nome da variável vai em maiúsculas, com letras, números e "_", começando por letra (ex.: PROD_DB_SENHA).')
  const metas = lerMeta(raiz, apelido)

  if (acao === 'remover') {
    mudarEnv(raiz, apelido, nome, null)
    gravarMeta(raiz, apelido, metas.filter((m) => m.nome !== nome))
    sincronizarFicha(raiz, apelido)
    return { ok: true }
  }
  if (acao !== 'salvar') return recusa(400, 'acao-invalida', 'Ação desconhecida.')

  const ambiente = AMBIENTES.includes(c.ambiente as AmbienteVar) ? (c.ambiente as AmbienteVar) : 'geral'
  const grupo = typeof c.grupo === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(c.grupo) ? c.grupo : 'avulsa'
  const descricao = typeof c.descricao === 'string' ? c.descricao.trim().slice(0, LIMITE_DESCRICAO) : ''
  const anterior = metas.find((m) => m.nome === nome)
  const segredo = typeof c.segredo === 'boolean' ? c.segredo : (anterior?.segredo ?? true)
  if (c.valor !== undefined) {
    if (typeof c.valor !== 'string' || c.valor.length > LIMITE_VALOR) return recusa(400, 'valor-invalido', `O valor vai até ${LIMITE_VALOR} caracteres.`)
    if (/[\r\n]/.test(c.valor)) return recusa(400, 'valor-invalido', 'O valor precisa ser de uma linha só (chave privada e arquivo de VPN ficam para depois).')
    mudarEnv(raiz, apelido, nome, c.valor)
  } else if (!anterior && !lerEnv(raiz, apelido).has(nome)) {
    return recusa(400, 'valor-faltando', 'Informe o valor da variável.')
  }
  // Um segredo que vira "não segredo" passaria a mostrar o valor: só com valor novo junto.
  if (anterior?.segredo && !segredo && c.valor === undefined)
    return recusa(400, 'deixar-de-ser-segredo', 'Para deixar de tratar como segredo, informe o valor de novo.')
  const nova: Meta = { nome, ambiente, grupo, descricao, segredo, atualizadaEm: new Date().toISOString() }
  gravarMeta(raiz, apelido, anterior ? metas.map((m) => (m.nome === nome ? nova : m)) : [...metas, nova])
  sincronizarFicha(raiz, apelido)
  return { ok: true }
}

// ------------------------------------------------------------------ a ficha

const MARCA_INICIO = '<!-- variaveis:inicio (mantido pela mikoshi-web; não edite à mão) -->'
const MARCA_FIM = '<!-- variaveis:fim -->'
const NOME_AMBIENTE: Record<AmbienteVar, string> = { dev: 'Desenvolvimento', hml: 'Homologação', prod: 'Produção', geral: 'Geral' }

/**
 * Na ficha que a tela cuida (conta web-<apelido>), a seção "Variáveis de
 * ambiente" lista os nomes e as descrições, sem valor nenhum. A ponte põe a
 * ficha no prompt da Arquiteta: é assim que ela fica sabendo que existem.
 * Ficha escrita à mão não é tocada.
 */
function sincronizarFicha(raiz: string, apelido: string) {
  const arq = join(pasta(raiz, apelido), 'ACESSOS.md')
  if (!existsSync(arq)) return
  const texto = readFileSync(arq, 'utf8')
  if (!/"conta":\s*"web-/.test(texto)) return
  const metas = lerMeta(raiz, apelido)
  const blocos = AMBIENTES.filter((a) => metas.some((m) => m.ambiente === a)).map((a) => {
    const linhas = metas.filter((m) => m.ambiente === a).map((m) => `- \`${m.nome}\`${m.segredo ? ' (segredo)' : ''}${m.descricao ? ` — ${m.descricao}` : ''}`)
    return `### ${NOME_AMBIENTE[a]}\n\n${linhas.join('\n')}`
  })
  const secao = `${MARCA_INICIO}\n## Variáveis de ambiente\n\nOs valores ficam em \`~/acessos/${apelido}/segredos.env\` (600). Nunca abra esse arquivo nem copie um valor para texto, registro ou documento.\n\n${blocos.length ? blocos.join('\n\n') : 'Nenhuma ainda.'}\n${MARCA_FIM}`
  const i = texto.indexOf(MARCA_INICIO)
  const f = texto.indexOf(MARCA_FIM)
  const novo = i >= 0 && f > i ? texto.slice(0, i) + secao + texto.slice(f + MARCA_FIM.length) : `${texto.trimEnd()}\n\n${secao}\n`
  gravar600(arq, novo)
}

// ------------------------------------------------------------------ para o servidor

/** Os valores, por nome, para uso do servidor (o teste do banco). Nunca vão para a tela. */
export const valoresDoProjeto = (raiz: string, apelido: string) => lerEnv(raiz, apelido)
/** O ambiente e o grupo de cada variável conhecida. */
export const metasDoProjeto = (raiz: string, apelido: string) => lerMeta(raiz, apelido).map(({ nome, ambiente, grupo }) => ({ nome, ambiente, grupo }))
