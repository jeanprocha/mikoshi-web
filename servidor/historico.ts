// O histórico de uma atividade: os eventos que a ponte escreve no JSONL.
//
// Duas fontes. Atividade fechada: `backlog/<slug>/sessao.jsonl`, arquivado na
// conclusão. Atividade viva: `mikoshi-ponte/sessoes/arq-<apelido>.jsonl`, UM
// arquivo por projeto, em que `rodar-arquiteta.sh` acrescenta (`>>`) cada
// rodada. Por isso o arquivo vivo pode ter eventos de outra atividade do mesmo
// projeto, e o segmentador abaixo separa: cada evento pertence ao slug do
// último evento `atividade` visto; o que vem antes do primeiro `atividade` de
// uma rodada (a abertura da sessão, o `estado_da_atividade`) pertence ao slug
// que aparecer logo depois.
//
// `seq` é o número da linha no arquivo (base 0). É estável enquanto o arquivo
// só cresce, e é o que o SSE usa como `id` para retomar.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { localizar, lerAtividade } from './atividades.ts'
import { caminhos } from './config.ts'

export type Evento = { seq: number; event: string; em?: string; [campo: string]: unknown }

/** Texto maior que isto é cortado na resposta (o `resultado` de um `fase-fim` passa de 20 KB). */
export const LIMITE_TEXTO = 4000

function cortar(valor: unknown, profundidade: number, cortados: string[], caminho: string): unknown {
  if (typeof valor === 'string') {
    if (valor.length <= LIMITE_TEXTO) return valor
    cortados.push(caminho)
    return valor.slice(0, LIMITE_TEXTO)
  }
  if (profundidade >= 4 || valor === null || typeof valor !== 'object') return valor
  if (Array.isArray(valor)) return valor.map((v, i) => cortar(v, profundidade + 1, cortados, `${caminho}[${i}]`))
  const r: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(valor)) r[k] = cortar(v, profundidade + 1, cortados, caminho ? `${caminho}.${k}` : k)
  return r
}

/**
 * Uma linha do JSONL vira evento; linha quebrada ou sem `event` vira `null` (e o `seq` dela fica sem dono).
 * 25/10, sobras: a queda da VPS deixou o `arq-rein.jsonl` com 332 linhas de bytes nulos (o arquivo estava em escrita). Nulo
 * não é espaço para o `trim()`, então tira os nulos antes: a linha só de nulos fica `null`, e o evento que veio colado
 * atrás deles é recuperado em vez de sumir da tela.
 */
export function parsearLinha(linha: string, seq: number): Evento | null {
  linha = linha.replace(/\0/g, '')
  if (!linha.trim()) return null
  let bruto: unknown
  try {
    bruto = JSON.parse(linha)
  } catch {
    return null
  }
  if (!bruto || typeof bruto !== 'object' || typeof (bruto as { event?: unknown }).event !== 'string') return null
  const cortados: string[] = []
  const ev = cortar(bruto, 0, cortados, '') as Record<string, unknown>
  return { ...ev, seq, ...(cortados.length ? { _cortado: cortados } : {}) } as Evento
}

function slugDoEvento(ev: Evento): string | null {
  if (ev.event !== 'atividade') return null
  const resumo = ev.resumo as { slug?: unknown } | undefined
  return typeof resumo?.slug === 'string' ? resumo.slug : null
}

/**
 * Separa os eventos por atividade, um de cada vez — o mesmo objeto serve à
 * leitura inteira e ao SSE, que recebe linha a linha.
 */
export class Segmentador {
  atual: string | null = null
  pendentes: Evento[] = []

  /** Devolve os eventos que AGORA têm dono, cada um com o slug dele. */
  empurrar(ev: Evento): { slug: string; ev: Evento }[] {
    if (ev.event === 'sessao') {
      this.atual = null
      this.pendentes = [ev]
      return []
    }
    const slug = slugDoEvento(ev)
    if (slug) {
      this.atual = slug
      const saida = [...this.pendentes, ev].map((e) => ({ slug, ev: e }))
      this.pendentes = []
      return saida
    }
    if (this.atual === null) {
      this.pendentes.push(ev)
      return []
    }
    return [{ slug: this.atual, ev }]
  }
}

export type FonteHistorico = { arquivo: string; vivo: boolean }

export function fonteDoHistorico(raiz: string, slug: string): FonteHistorico | null {
  const onde = localizar(raiz, slug)
  if (!onde) return null
  if (onde.local === 'backlog') return { arquivo: join(onde.pasta, 'sessao.jsonl'), vivo: false }
  const a = lerAtividade(onde.pasta)
  if (!a) return null
  return { arquivo: join(caminhos(raiz).sessoes, `arq-${a.apelido}.jsonl`), vivo: true }
}

/** Todos os eventos do arquivo que pertencem a `slug`, em ordem. */
export function eventosDe(conteudo: string, slug: string): Evento[] {
  const seg = new Segmentador()
  const r: Evento[] = []
  conteudo.split('\n').forEach((linha, seq) => {
    const ev = parsearLinha(linha, seq)
    if (!ev) return
    for (const x of seg.empurrar(ev)) if (x.slug === slug) r.push(x.ev)
  })
  // Arquivo de UMA atividade sem nenhum evento `atividade` (sessão que morreu
  // no começo): no backlog ele é dela de qualquer jeito.
  return r
}

export type PaginaHistorico = { eventos: Evento[]; proximo: number | null; vivo: boolean; total: number }

/** Todos os eventos da atividade, sem paginar (o traço precisa do conjunto inteiro). */
export function eventosDaAtividade(raiz: string, slug: string): { eventos: Evento[]; vivo: boolean } | null {
  const fonte = fonteDoHistorico(raiz, slug)
  if (!fonte) return null
  if (!existsSync(fonte.arquivo)) return { eventos: [], vivo: fonte.vivo }
  const conteudo = readFileSync(fonte.arquivo, 'utf8')
  let todos = eventosDe(conteudo, slug)
  if (todos.length === 0 && !fonte.vivo) {
    // Backlog sem marca de atividade: o arquivo inteiro é dela.
    todos = conteudo
      .split('\n')
      .map((l, seq) => parsearLinha(l, seq))
      .filter((e): e is Evento => e !== null)
  }
  return { eventos: todos, vivo: fonte.vivo }
}

export function lerHistorico(raiz: string, slug: string, desde = 0, limite = 500): PaginaHistorico | null {
  const fonte = fonteDoHistorico(raiz, slug)
  if (!fonte) return null
  const tudo = eventosDaAtividade(raiz, slug)
  if (!tudo) return null
  const todos = tudo.eventos
  const depois = todos.filter((e) => e.seq >= desde)
  const pagina = depois.slice(0, Math.max(1, Math.min(limite, 2000)))
  const ultimo = pagina[pagina.length - 1]
  return {
    eventos: pagina,
    proximo: depois.length > pagina.length && ultimo ? ultimo.seq + 1 : null,
    vivo: fonte.vivo,
    total: todos.length
  }
}
