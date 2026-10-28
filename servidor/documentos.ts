// Os documentos da pasta da atividade, para a dock lateral.
//
// Só arquivos do topo da pasta, de `fases/` e de `prompts/` (item 19: os prompts
// de cada perna, um nível só), só extensões de texto conhecidas, e o caminho é
// validado por forma ANTES de tocar o disco: nenhum `..`, nenhuma barra fora
// dessas duas subpastas, nenhum absoluto. O `sessao.jsonl` fica de fora — é o
// histórico, servido paginado pela rota própria.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import type { Conteudo, Documento, TipoDocumento } from '../compartilhado/tipos.ts'

export type { Conteudo, Documento, TipoDocumento } from '../compartilhado/tipos.ts'

const TIPOS: Record<string, TipoDocumento> = { '.md': 'markdown', '.diff': 'diff', '.json': 'json', '.jsonl': 'jsonl', '.txt': 'texto' }
const CAMINHO_RE = /^(?:fases\/|prompts\/)?[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/
/** As subpastas que a gaveta lista, na ordem em que entram depois do topo. */
const SUBPASTAS = ['fases', 'prompts'] as const
const FORA = new Set(['sessao.jsonl'])
export const LIMITE_BYTES = 2 * 1024 * 1024

/**
 * A ordem em que a dock mostra: os documentos do método primeiro. G.29: os arquivos dos agentes (a prova da QA, as
 * pendências do fechamento e a triagem) entram logo depois do REVIEW, que é onde o Jean lê o fechamento. `provas/qa/`
 * fica fora (CAMINHO_RE não lista subpasta além de `fases/`): a prova se abre pelo QA.md. 28/10: `plano.json` (o plano em dados: teste
 * decidido por fase, modelo da QA) vem logo depois do PLAN.md, e `preview-ativo.json` (o preview que a QA usa) junto dos arquivos da QA.
 */
const ORDEM = ['SPEC.md', 'PLAN.md', 'plano.json', 'REVIEW.md', 'QA.md', 'qa.json', 'pendencias.json', 'triagem.json', 'preview-ativo.json', 'historico.md', 'JUIZ.md', 'atividade.json']

function tipoDe(nome: string): TipoDocumento | null {
  const i = nome.lastIndexOf('.')
  return i === -1 ? null : (TIPOS[nome.slice(i).toLowerCase()] ?? null)
}

/** O número da fase: `fase-N.diff`, `review-N.md` e (G.29 bloco 1) `verificacao-fase-N.antes.json` / `.depois.json`. */
function faseDe(caminho: string): number | null {
  const m = /^fases\/(?:fase|review|verificacao-fase)-(\d+)\./.exec(caminho)
  return m ? Number(m[1]) : null
}

/** G.29 bloco 1b: o `N` de `fases/doc-N.diff`, o snapshot de uma documentação feita por `documentar` (sem fase). */
function documentacaoDe(caminho: string): number | null {
  const m = /^fases\/doc-(\d+)\.diff$/.exec(caminho)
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
  return { caminho, tipo, bytes: st.size, modificadoEm: st.mtimeMs, fase: faseDe(caminho), documentacao: documentacaoDe(caminho) }
}

export function listarDocumentos(pasta: string): Documento[] {
  const topo = readdirSync(pasta).filter((n) => caminhoValido(n))
  const dasSubpastas = SUBPASTAS.flatMap((sub) =>
    existsSync(join(pasta, sub))
      ? readdirSync(join(pasta, sub))
          .map((n) => `${sub}/${n}`)
          .filter((c) => caminhoValido(c))
      : []
  )
  const docs = [...topo, ...dasSubpastas].map((c) => descrever(pasta, c)).filter((d): d is Documento => d !== null)
  const peso = (d: Documento) => {
    const i = ORDEM.indexOf(d.caminho)
    if (i !== -1) return i
    // Os prompts (item 19) fecham a lista: são o bastidor das pernas, lidos depois do que elas produziram.
    if (d.caminho.startsWith('prompts/')) return 3000
    // As documentações da Arquiteta (doc-N.diff) vêm depois de todas as fases: são o fechamento, não a execução.
    if (d.documentacao !== null) return 2000 + d.documentacao
    return d.caminho.startsWith('fases/') ? 1000 + (d.fase ?? 999) : 100
  }
  return docs.sort((a, b) => peso(a) - peso(b) || a.caminho.localeCompare(b.caminho, 'pt-BR', { numeric: true }))
}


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
