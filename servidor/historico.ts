// O histórico de uma atividade: os eventos que a ponte escreve no JSONL.
//
// Duas fontes. Atividade fechada: `backlog/<slug>/sessao.jsonl`, arquivado na
// conclusão. Atividade viva: `mikoshi-ponte/sessoes/<chave>.jsonl`, em que
// `rodar-arquiteta.sh` acrescenta (`>>`) cada rodada. A chave é `arq-<apelido>` (UM arquivo por projeto) ou, no projeto com executor,
// `at-<slug>` (um por atividade: `servidor/sessao-chave.ts`). No arquivo por projeto o arquivo vivo pode ter eventos de outra atividade
// do mesmo projeto, e o segmentador abaixo separa (no `at-` ele só tem o que sobrou de antes da atividade): cada evento pertence ao slug do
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
import { chaveDaSessao } from './sessao-chave.ts'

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
export function parsearLinha(linha: string, seq: number, opcoes: { inteiros?: readonly string[] } = {}): Evento | null {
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
  // `inteiros`: campos do topo que não se cortam. 03/11: a resposta do chat que passava de 4000 caracteres chegava cortada
  // na tela, e o Jean colou na Nova atividade um pedido sem o fim.
  for (const campo of opcoes.inteiros ?? []) {
    const original = (bruto as Record<string, unknown>)[campo]
    if (typeof original !== 'string' || original.length <= LIMITE_TEXTO) continue
    ev[campo] = original
    cortados.splice(cortados.indexOf(campo), 1)
  }
  return { ...ev, seq, ...(cortados.length ? { _cortado: cortados } : {}) } as Evento
}

function slugDoEvento(ev: Evento): string | null {
  if (ev.event !== 'atividade') return null
  const resumo = ev.resumo as { slug?: unknown } | undefined
  return typeof resumo?.slug === 'string' ? resumo.slug : null
}

/**
 * Os eventos que a ponte de 28/10 grava ao ABRIR uma perna, ANTES do `sessao` dela. Mesma lista de `ABERTURA_DE_PERNA` em
 * `scripts/medir-atividade.mjs` (mikoshi) — se uma mudar, a outra muda junto.
 */
const ABERTURA_DE_PERNA = new Set(['agente', 'hooks-da-perna', 'sessao-nova'])
/** A abertura só conta como "desta sessão" se estiver a menos disto do `sessao`: mais longe é de outra coisa. */
const JANELA_DA_ABERTURA_MS = 30_000

const tempoDe = (ev: Evento): number | null => {
  const t = typeof ev.em === 'string' ? Date.parse(ev.em) : NaN
  return Number.isFinite(t) ? t : null
}

/** `a` está a menos de 30 s de `b`. Sem hora num dos dois, não está: sem prova de que são da mesma abertura, não recua. */
function pertoDe(a: Evento, b: Evento): boolean {
  const ta = tempoDe(a)
  const tb = tempoDe(b)
  return ta !== null && tb !== null && Math.abs(ta - tb) <= JANELA_DA_ABERTURA_MS
}

/**
 * Separa os eventos por atividade, um de cada vez — o mesmo objeto serve à
 * leitura inteira e ao SSE, que recebe linha a linha.
 *
 * A abertura da perna (28/10): a ponte grava `agente`, `hooks-da-perna` e `sessao-nova` ANTES do `sessao`. Na PO que abre
 * a atividade (`agente` com `motivo: 'inicio'`) esses eventos ainda não sabem o slug, e o `sessao` costumava jogar fora tudo
 * o que estava pendente — a 1ª perna da PO da atividade de teste da REIN (15 min, US$ 1,56) sumiu do histórico. Agora os
 * eventos de abertura esperam num buffer até saber o que vem depois: se for o `sessao`, os que estão a menos de 30 s dele
 * são a abertura da perna e, quando ela ainda não tem dono (início do arquivo, ou perna que começa a atividade), vão com o
 * `sessao` para os pendentes e saem para o slug que o `atividade` seguinte disser; retomada e troca de papel continuam no
 * slug atual. Qualquer outro evento solta o buffer para o slug atual. Mesma regra de `eventosDoSlug` em
 * `scripts/medir-atividade.mjs`.
 */
export class Segmentador {
  atual: string | null = null
  pendentes: Evento[] = []
  /** A abertura de perna que ainda não sabe se vem um `sessao` logo depois. */
  private abertura: Evento[] = []

  /** Dá aos eventos o dono de agora: o slug atual, ou os pendentes enquanto não há slug. */
  private soltar(evs: Evento[]): { slug: string; ev: Evento }[] {
    const saida: { slug: string; ev: Evento }[] = []
    for (const ev of evs) {
      if (this.atual === null) this.pendentes.push(ev)
      else saida.push({ slug: this.atual, ev })
    }
    return saida
  }

  /** Devolve os eventos que AGORA têm dono, cada um com o slug dele. */
  empurrar(ev: Evento): { slug: string; ev: Evento }[] {
    if (ABERTURA_DE_PERNA.has(ev.event)) {
      this.abertura.push(ev)
      return []
    }
    if (ev.event === 'sessao') {
      // Os últimos eventos de abertura, colados no `sessao`, são a abertura DESTA sessão; o que sobrar antes é de outra coisa.
      let k = this.abertura.length
      while (k > 0 && pertoDe(this.abertura[k - 1]!, ev)) k--
      const antigos = this.abertura.slice(0, k)
      const daSessao = this.abertura.slice(k)
      this.abertura = []
      const saida = this.soltar(antigos)
      const semDono = daSessao.length > 0 && (this.atual === null || daSessao.some((x) => x.motivo === 'inicio'))
      if (!semDono) saida.push(...this.soltar(daSessao))
      this.atual = null
      this.pendentes = semDono ? [...daSessao, ev] : [ev]
      return saida
    }
    const saida = this.soltar(this.abertura)
    this.abertura = []
    const slug = slugDoEvento(ev)
    if (slug) {
      this.atual = slug
      saida.push(...[...this.pendentes, ev].map((e) => ({ slug, ev: e })))
      this.pendentes = []
      return saida
    }
    if (this.atual === null) {
      this.pendentes.push(ev)
      return saida
    }
    saida.push({ slug: this.atual, ev })
    return saida
  }

  /**
   * O arquivo acabou: a abertura que ficou no buffer (uma perna que abriu e não chegou a escrever o `sessao`) é do slug
   * atual. Na leitura inteira basta chamar uma vez no fim; no SSE o buffer sai com o próximo evento, que vem em segundos.
   */
  fim(): { slug: string; ev: Evento }[] {
    const saida = this.soltar(this.abertura)
    this.abertura = []
    return saida
  }
}

export type FonteHistorico = { arquivo: string; vivo: boolean }

export function fonteDoHistorico(raiz: string, slug: string): FonteHistorico | null {
  const onde = localizar(raiz, slug)
  if (!onde) return null
  if (onde.local === 'backlog') return { arquivo: join(onde.pasta, 'sessao.jsonl'), vivo: false }
  const a = lerAtividade(onde.pasta)
  if (!a) return null
  return { arquivo: join(caminhos(raiz).sessoes, `${chaveDaSessao(raiz, a.apelido, slug)}.jsonl`), vivo: true }
}

/**
 * A janela de uma atividade, de `criadaEm` até o fechamento, com uma folga: a PO abre a perna (`agente`, `sessao`) poucos segundos
 * ANTES do `iniciar_atividade` que cria a atividade. 15/11 (rodada 4 da REIN): sem janela, o "PO assumiu" das rodadas 0, 1 e 2 (mesmo
 * título, slug sem sufixo até o renome) aparecia no diário da rodada 4.
 */
export type JanelaDaAtividade = { desde: number | null; ate: number | null }
const FOLGA_DA_JANELA_MS = 2 * 60_000

export function janelaDaAtividade(a: { criadaEm?: unknown; concluidaEm?: unknown } | null | undefined): JanelaDaAtividade | undefined {
  if (!a) return undefined
  const ini = typeof a.criadaEm === 'string' ? Date.parse(a.criadaEm) : NaN
  const fim = typeof a.concluidaEm === 'string' ? Date.parse(a.concluidaEm) : NaN
  if (!Number.isFinite(ini) && !Number.isFinite(fim)) return undefined
  return { desde: Number.isFinite(ini) ? ini - FOLGA_DA_JANELA_MS : null, ate: Number.isFinite(fim) ? fim + FOLGA_DA_JANELA_MS : null }
}

/**
 * Todos os eventos do arquivo que pertencem a `slug`, em ordem. `janela` vale só para o slug SEM o sufixo `-teste-N` (o renome da
 * rodada de teste): o evento sem hora, ou a atividade sem janela, seguem como antes.
 */
export function eventosDe(conteudo: string, slug: string, janela?: JanelaDaAtividade): Evento[] {
  const seg = new Segmentador()
  const r: Evento[] = []
  // Rodada de teste (AE, 28/10): a PO abre a atividade com o slug comum e `marcarTeste` o renomeia para `-teste-N` logo
  // depois — os eventos com o slug sem sufixo são da mesma atividade (mesma regra de `eventosDoSlug` no `medir`).
  // O mesmo slug base serve a todas as rodadas do mesmo título (até o renome): só entra o que cai na janela desta atividade.
  const naJanela = (ev: Evento): boolean => {
    const t = tempoDe(ev)
    if (!janela || t === null) return true
    return (janela.desde === null || t >= janela.desde) && (janela.ate === null || t <= janela.ate)
  }
  const mesmo = (s: string | null, ev: Evento): boolean => s === slug || (typeof s === 'string' && slug.startsWith(s) && /^-teste-\d+$/.test(slug.slice(s.length)) && naJanela(ev))
  conteudo.split('\n').forEach((linha, seq) => {
    const ev = parsearLinha(linha, seq)
    if (!ev) return
    for (const x of seg.empurrar(ev)) if (mesmo(x.slug, x.ev)) r.push(x.ev)
  })
  for (const x of seg.fim()) if (mesmo(x.slug, x.ev)) r.push(x.ev)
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
  const onde = localizar(raiz, slug)
  let todos = eventosDe(conteudo, slug, janelaDaAtividade(onde ? lerAtividade(onde.pasta) : null))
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
