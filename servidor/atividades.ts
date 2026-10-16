// Leitura das atividades da Arquiteta direto do disco.
//
// A fonte de verdade é o `atividade.json` de cada pasta (escrito pela v1 em
// `src/main/atividades.ts`). Os tipos aqui são deliberadamente frouxos: a
// plataforma só LÊ, e um campo novo ou ausente no lado da Arquiteta não pode
// derrubar a tela. Tudo que a tela precisa e pode faltar é opcional.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { caminhos } from './config.ts'

export type EstadoAtividade = 'registrada' | 'spec' | 'aguardando-ok' | 'executando' | 'concluida' | 'cancelada'
export type EstadoFase = 'pendente' | 'em-curso' | 'ok'

export type Fase = {
  numero: number
  nome: string
  instrucao?: string
  teste?: string
  depende?: number[]
  atende?: string[]
  estado: EstadoFase
  tentativa?: number
  modelo?: string
  evidencia?: string
  emCursoDesde?: string
  concluidaEm?: string
  origem?: string
  acrescentadaEm?: string
  [campo: string]: unknown
}

export type Atividade = {
  apelido: string
  slug: string
  titulo: string
  objetivo?: string
  estado: EstadoAtividade
  fases: Fase[]
  criadaEm: string
  concluidaEm?: string
  criterios?: { id: string; texto: string }[]
  custoFasesUsd?: number
  custoConducaoUsd?: number
  custoTotalUsd?: number
  [campo: string]: unknown
}

/** O `.pergunta.json` que a ponte grava (`ponte/ponte-arquiteta.mjs#perguntar`). */
export type Pergunta = {
  id: string
  tipo: 'gate-plano' | 'pergunta' | string
  texto: string
  frase?: string
  opcoes?: string[]
  recomendacao?: string
  fases?: unknown[]
  decisoes?: unknown[]
  em?: string
}

export type Local = 'atividades' | 'backlog'

export type Resumo = {
  slug: string
  apelido: string
  titulo: string
  estado: EstadoAtividade
  local: Local
  criadaEm: string
  concluidaEm: string | null
  fases: { total: number; ok: number; emCurso: number; acrescentadas: number }
  criterios: number
  custo: { fasesUsd: number; conducaoUsd: number; totalUsd: number }
  perguntaAberta: { id: string; tipo: string } | null
}

export const ESTADOS_ATIVOS: readonly EstadoAtividade[] = ['spec', 'aguardando-ok', 'executando']

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,159}$/
const APELIDO_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

export const slugValido = (s: string) => SLUG_RE.test(s)
export const apelidoValido = (s: string) => APELIDO_RE.test(s)

function lerJson<T>(arquivo: string): T | null {
  try {
    return JSON.parse(readFileSync(arquivo, 'utf8')) as T
  } catch {
    return null
  }
}

function pastasEm(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && slugValido(d.name))
    .map((d) => d.name)
}

/** Um `atividade.json` que não tem o mínimo para virar linha na lista é ignorado, não quebra a lista. */
function valida(a: unknown): a is Atividade {
  if (!a || typeof a !== 'object') return false
  const x = a as Record<string, unknown>
  return typeof x.slug === 'string' && typeof x.apelido === 'string' && typeof x.titulo === 'string' && typeof x.estado === 'string' && Array.isArray(x.fases)
}

/**
 * Onde está a pasta da atividade. Procura primeiro em `atividades/` porque a
 * pasta MIGRA para `backlog/` quando ela conclui: um slug que estava vivo há
 * um segundo pode já estar no backlog.
 */
export function localizar(raiz: string, slug: string): { pasta: string; local: Local } | null {
  if (!slugValido(slug)) return null
  const c = caminhos(raiz)
  for (const local of ['atividades', 'backlog'] as const) {
    const pasta = join(c[local], slug)
    if (existsSync(join(pasta, 'atividade.json'))) return { pasta, local }
  }
  return null
}

export function lerAtividade(pasta: string): Atividade | null {
  const a = lerJson<unknown>(join(pasta, 'atividade.json'))
  return valida(a) ? a : null
}

/**
 * Custo em três números, com a migração que a v1 faz na leitura: atividade
 * gravada antes da rodada 4e (G.25 §11) só tem `custoTotalUsd`, e ali ele
 * significava SÓ as fases.
 */
export function custo(a: Atividade): Resumo['custo'] {
  const conducaoUsd = a.custoConducaoUsd ?? 0
  if (typeof a.custoFasesUsd === 'number') {
    const fasesUsd = a.custoFasesUsd
    return { fasesUsd, conducaoUsd, totalUsd: a.custoTotalUsd ?? fasesUsd + conducaoUsd }
  }
  const fasesUsd = a.custoTotalUsd ?? 0
  return { fasesUsd, conducaoUsd, totalUsd: fasesUsd + conducaoUsd }
}

export function lerPergunta(raiz: string, apelido: string): Pergunta | null {
  if (!apelidoValido(apelido)) return null
  const p = lerJson<Pergunta>(join(caminhos(raiz).sessoes, `arq-${apelido}.pergunta.json`))
  if (!p || typeof p.id !== 'string' || typeof p.texto !== 'string') return null
  return p
}

/**
 * A pergunta é por projeto (`arq-<apelido>.pergunta.json`), não por atividade.
 * Ela pertence à atividade ATIVA daquele projeto — a v1 trava uma ativa por
 * projeto; se por acaso houver mais de uma, vale a mais recente.
 */
function donasDasPerguntas(raiz: string, vivas: Atividade[]): Map<string, Pergunta> {
  const porApelido = new Map<string, Atividade>()
  for (const a of vivas) {
    if (!ESTADOS_ATIVOS.includes(a.estado)) continue
    const atual = porApelido.get(a.apelido)
    if (!atual || a.criadaEm > atual.criadaEm) porApelido.set(a.apelido, a)
  }
  const dona = new Map<string, Pergunta>()
  for (const [apelido, a] of porApelido) {
    const p = lerPergunta(raiz, apelido)
    if (p) dona.set(a.slug, p)
  }
  return dona
}

export function resumir(a: Atividade, local: Local, pergunta: Pergunta | null): Resumo {
  return {
    slug: a.slug,
    apelido: a.apelido,
    titulo: a.titulo,
    estado: a.estado,
    local,
    criadaEm: a.criadaEm,
    concluidaEm: typeof a.concluidaEm === 'string' ? a.concluidaEm : null,
    fases: {
      total: a.fases.length,
      ok: a.fases.filter((f) => f.estado === 'ok').length,
      emCurso: a.fases.filter((f) => f.estado === 'em-curso').length,
      acrescentadas: a.fases.filter((f) => typeof f.acrescentadaEm === 'string').length
    },
    criterios: Array.isArray(a.criterios) ? a.criterios.length : 0,
    custo: custo(a),
    perguntaAberta: pergunta ? { id: pergunta.id, tipo: pergunta.tipo } : null
  }
}

/** Ordem da lista em curso: o que espera o Jean primeiro, depois o que está rodando, depois o resto. */
function prioridade(r: Resumo): number {
  if (r.perguntaAberta) return 0
  if (r.estado === 'executando') return 1
  if (r.estado === 'spec') return 2
  if (r.estado === 'aguardando-ok') return 0
  return 3
}

export function listar(raiz: string): { emCurso: Resumo[]; backlog: Resumo[] } {
  const c = caminhos(raiz)
  const vivas = pastasEm(c.atividades)
    .map((s) => lerAtividade(join(c.atividades, s)))
    .filter((a): a is Atividade => a !== null)
  const perguntas = donasDasPerguntas(raiz, vivas)
  const emCurso = vivas
    .map((a) => resumir(a, 'atividades', perguntas.get(a.slug) ?? null))
    .sort((x, y) => prioridade(x) - prioridade(y) || y.criadaEm.localeCompare(x.criadaEm))
  const backlog = pastasEm(c.backlog)
    .map((s) => lerAtividade(join(c.backlog, s)))
    .filter((a): a is Atividade => a !== null)
    .map((a) => resumir(a, 'backlog', null))
    .sort((x, y) => (y.concluidaEm ?? y.criadaEm).localeCompare(x.concluidaEm ?? x.criadaEm))
  return { emCurso, backlog }
}

export type Detalhe = { resumo: Resumo; atividade: Atividade; pergunta: Pergunta | null; modificadoEm: number }

export function detalhe(raiz: string, slug: string): Detalhe | null {
  const onde = localizar(raiz, slug)
  if (!onde) return null
  const a = lerAtividade(onde.pasta)
  if (!a) return null
  const pergunta = onde.local === 'atividades' ? (donasDasPerguntas(raiz, [a]).get(a.slug) ?? null) : null
  return {
    resumo: resumir(a, onde.local, pergunta),
    atividade: a,
    pergunta,
    modificadoEm: statSync(join(onde.pasta, 'atividade.json')).mtimeMs
  }
}

/** Perguntas abertas de todos os projetos, cada uma com a atividade dona. */
export function perguntasAbertas(raiz: string): { slug: string; titulo: string; apelido: string; pergunta: Pergunta }[] {
  const { emCurso } = listar(raiz)
  const r: { slug: string; titulo: string; apelido: string; pergunta: Pergunta }[] = []
  for (const a of emCurso) {
    if (!a.perguntaAberta) continue
    const p = lerPergunta(raiz, a.apelido)
    if (p) r.push({ slug: a.slug, titulo: a.titulo, apelido: a.apelido, pergunta: p })
  }
  return r
}
