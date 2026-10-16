// Os documentos da pasta da atividade, para a dock lateral.
//
// Só arquivos do topo da pasta e de `fases/`, só extensões de texto conhecidas,
// e o caminho é validado por forma ANTES de tocar o disco: nenhum `..`, nenhuma
// barra fora do `fases/`, nenhum absoluto. O `sessao.jsonl` fica de fora — é o
// histórico, servido paginado pela rota própria.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

export type TipoDocumento = 'markdown' | 'diff' | 'json' | 'jsonl' | 'texto'

export type Documento = {
  caminho: string
  tipo: TipoDocumento
  bytes: number
  modificadoEm: number
  /** Número da fase quando o arquivo é `fases/fase-N.diff` ou `fases/review-N.md`. */
  fase: number | null
}

const TIPOS: Record<string, TipoDocumento> = { '.md': 'markdown', '.diff': 'diff', '.json': 'json', '.jsonl': 'jsonl', '.txt': 'texto' }
const CAMINHO_RE = /^(?:fases\/)?[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/
const FORA = new Set(['sessao.jsonl'])
export const LIMITE_BYTES = 2 * 1024 * 1024

/** A ordem em que a dock mostra: os quatro documentos do método primeiro. */
const ORDEM = ['SPEC.md', 'PLAN.md', 'REVIEW.md', 'historico.md', 'JUIZ.md', 'atividade.json']

function tipoDe(nome: string): TipoDocumento | null {
  const i = nome.lastIndexOf('.')
  return i === -1 ? null : (TIPOS[nome.slice(i).toLowerCase()] ?? null)
}

function faseDe(caminho: string): number | null {
  const m = /^fases\/(?:fase|review)-(\d+)\./.exec(caminho)
  return m ? Number(m[1]) : null
}

export function caminhoValido(caminho: string): boolean {
  if (!CAMINHO_RE.test(caminho) || caminho.includes('..')) return false
  const nome = caminho.split('/').pop() ?? ''
  return !FORA.has(caminho) && tipoDe(nome) !== null
}

function descrever(pasta: string, caminho: string): Documento | null {
  const st = statSync(join(pasta, caminho), { throwIfNoEntry: false })
  const tipo = tipoDe(caminho)
  if (!st || !st.isFile() || !tipo) return null
  return { caminho, tipo, bytes: st.size, modificadoEm: st.mtimeMs, fase: faseDe(caminho) }
}

export function listarDocumentos(pasta: string): Documento[] {
  const topo = readdirSync(pasta).filter((n) => caminhoValido(n))
  const fases = existsSync(join(pasta, 'fases'))
    ? readdirSync(join(pasta, 'fases'))
        .map((n) => `fases/${n}`)
        .filter((c) => caminhoValido(c))
    : []
  const docs = [...topo, ...fases].map((c) => descrever(pasta, c)).filter((d): d is Documento => d !== null)
  const peso = (d: Documento) => {
    const i = ORDEM.indexOf(d.caminho)
    if (i !== -1) return i
    return d.caminho.startsWith('fases/') ? 1000 + (d.fase ?? 999) : 100
  }
  return docs.sort((a, b) => peso(a) - peso(b) || a.caminho.localeCompare(b.caminho, 'pt-BR', { numeric: true }))
}

export type Conteudo = Documento & { conteudo: string; cortado: boolean }

/** `null` quando o caminho é inválido ou o arquivo não existe — a rota responde 404 nos dois casos. */
export function lerDocumento(pasta: string, caminho: string): Conteudo | null {
  if (!caminhoValido(caminho)) return null
  const absoluto = resolve(pasta, caminho)
  const rel = relative(resolve(pasta), absoluto)
  if (rel.startsWith('..') || rel.includes(`..${sep}`)) return null
  const doc = descrever(pasta, caminho)
  if (!doc) return null
  const buf = readFileSync(absoluto)
  const cortado = buf.length > LIMITE_BYTES
  return { ...doc, conteudo: (cortado ? buf.subarray(0, LIMITE_BYTES) : buf).toString('utf8'), cortado }
}
