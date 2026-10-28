// A SPEC no pedido de ok (docs/PLANO-GATE-SPEC.md da v1): o `spec` do
// `.pergunta.json` lido com cuidado, porque vem de um arquivo que outro
// programa escreve. O que não tem a forma esperada vira vazio, não erro.

import { opcoesDe } from './opcoes.ts'
import type { ContratoDaSpec, PerguntaDaSpec, ProvaPor, SpecDoGate } from './tipos.ts'

/** Até onde vai uma resposta a uma pergunta da SPEC (item 15): é um clique ou uma frase, não um comentário. */
export const LIMITE_RESPOSTA_DA_SPEC = 400

const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim()) : [])

const provaPorDe = (v: unknown): ProvaPor | undefined => (v === 'tela' || v === 'api' || v === 'codigo' ? v : undefined)

/** O `spec` da pergunta, ou `null` sem objetivo e sem critério nenhum (aí não há SPEC para mostrar). */
export function specDe(cru: unknown): SpecDoGate | null {
  if (!cru || typeof cru !== 'object') return null
  const s = cru as Record<string, unknown>
  const criterios = Array.isArray(s.criterios)
    ? s.criterios
        .filter((c): c is { id: unknown; texto: unknown; provaPor?: unknown } => !!c && typeof c === 'object')
        .map((c) => ({ id: String(c.id ?? '').trim(), texto: String(c.texto ?? '').trim(), provaPor: provaPorDe(c.provaPor) }))
        .filter((c) => c.id && c.texto)
        // `provaPor` é opcional (ponte antiga, SPEC sem PO): a chave nem existe quando não veio ou não tem a forma esperada.
        .map(({ provaPor, ...c }) => (provaPor ? { ...c, provaPor } : c))
    : []
  const objetivo = typeof s.objetivo === 'string' ? s.objetivo.trim() : ''
  if (!objetivo && criterios.length === 0) return null
  const contrato = contratoDe(s.contrato)
  const perguntas = perguntasDe(s.perguntas)
  return {
    objetivo,
    dentro: textos(s.dentro),
    fora: textos(s.fora),
    criterios,
    decisoes: textos(s.decisoes),
    lido: textos(s.lido),
    naoVerificado: textos(s.naoVerificado),
    ...(contrato ? { contrato } : {}),
    ...(perguntas.length ? { perguntas } : {})
  }
}

/**
 * As perguntas da SPEC (item 15). Pergunta sem `id` ou sem `texto` sai (não há como responder nem o que ler); opções
 * seguem a forma das perguntas da Arquiteta (`opcoesDe`); a recomendação só vale se for o rótulo de uma opção.
 */
function perguntasDe(cru: unknown): PerguntaDaSpec[] {
  if (!Array.isArray(cru)) return []
  const saida: PerguntaDaSpec[] = []
  for (const p of cru) {
    if (!p || typeof p !== 'object') continue
    const x = p as Record<string, unknown>
    const id = umTexto(x.id)
    const texto = umTexto(x.texto)
    if (!id || !texto || saida.some((q) => q.id === id)) continue
    const opcoes = opcoesDe(x.opcoes)
    const recomendacao = umTexto(x.recomendacao)
    saida.push({ id, texto, opcoes, ...(recomendacao && opcoes.some((o) => o.rotulo === recomendacao) ? { recomendacao } : {}) })
  }
  return saida
}

/** O que o Jean escolheu em cada pergunta da SPEC no cartão: a opção marcada e o campo "outra resposta". */
export type EscolhaDaSpec = { opcao: string | null; outra: string }

/** O estado inicial do cartão: a recomendada marcada, o campo vazio. */
export function escolhasIniciais(perguntas: PerguntaDaSpec[]): Record<string, EscolhaDaSpec> {
  const r: Record<string, EscolhaDaSpec> = {}
  for (const p of perguntas) r[p.id] = { opcao: p.recomendacao ?? null, outra: '' }
  return r
}

/**
 * As respostas que vão no `POST /responder` (`respostas: { [id]: texto }`): o texto livre vale mais que a opção (é o
 * Jean corrigindo a lista); sem nenhum dos dois a pergunta fica sem resposta e não entra — a PO decide sozinha.
 */
export function respostasDaSpec(escolhas: Record<string, EscolhaDaSpec>): Record<string, string> {
  const r: Record<string, string> = {}
  for (const [id, e] of Object.entries(escolhas)) {
    const texto = e.outra.trim() || e.opcao?.trim() || ''
    if (texto) r[id] = texto
  }
  return r
}

/**
 * O servidor confere as `respostas` do pedido contra as perguntas da SPEC aberta: id que não existe e texto acima do
 * limite são recusa (400); texto vazio sai. `null` quando não veio nada útil — o `.resposta.json` fica como sempre foi.
 */
export function validarRespostasDaSpec(perguntas: PerguntaDaSpec[], cru: unknown): { ok: true; respostas: Record<string, string> | null } | { ok: false; mensagem: string } {
  if (cru === undefined || cru === null) return { ok: true, respostas: null }
  if (typeof cru !== 'object' || Array.isArray(cru)) return { ok: false, mensagem: 'As respostas às perguntas da SPEC precisam ser um objeto { id: texto }.' }
  const r: Record<string, string> = {}
  for (const [id, texto] of Object.entries(cru as Record<string, unknown>)) {
    if (!perguntas.some((p) => p.id === id)) return { ok: false, mensagem: `"${id}" não é uma das perguntas desta SPEC.` }
    if (typeof texto !== 'string') return { ok: false, mensagem: `A resposta a "${id}" precisa ser texto.` }
    if (texto.length > LIMITE_RESPOSTA_DA_SPEC) return { ok: false, mensagem: `A resposta a "${id}" vai até ${LIMITE_RESPOSTA_DA_SPEC} caracteres.` }
    if (texto.trim()) r[id] = texto.trim()
  }
  return { ok: true, respostas: Object.keys(r).length ? r : null }
}

const umTexto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** A declaração de contrato da SPEC, ou `null` quando a ponte não mandou (projeto de uma pasta só, ou atividade que não é de desenvolvimento). */
function contratoDe(cru: unknown): ContratoDaSpec | null {
  if (!cru || typeof cru !== 'object') return null
  const c = cru as Record<string, unknown>
  if (typeof c.muda !== 'boolean') return null
  const consumidores = Array.isArray(c.consumidores)
    ? c.consumidores
        .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        .map((x) => ({ repositorio: umTexto(x.repositorio), onde: umTexto(x.onde), comoProcurei: umTexto(x.comoProcurei) }))
        .filter((x) => x.repositorio)
    : []
  return { muda: c.muda, ...(umTexto(c.oQue) ? { oQue: umTexto(c.oQue) } : {}), ...(umTexto(c.nasceEm) ? { nasceEm: umTexto(c.nasceEm) } : {}), consumidores }
}

/** O pedido do Jean, literal, que a ponte gruda no fim do texto do gate — ou `''`. */
export function pedidoDoJean(texto: string): string {
  const i = texto.indexOf('**O pedido, como o Jean escreveu:**')
  return i >= 0 ? texto.slice(i) : ''
}

/**
 * No ok do plano com a SPEC junto, a ponte abre o texto com a SPEC em prosa
 * (para quem lê por outro canal). O cartão mostra a SPEC estruturada, então
 * tira esse começo, até a primeira régua.
 */
export function semSpecJunto(texto: string): string {
  if (!texto.startsWith('**A SPEC vai junto')) return texto
  const i = texto.indexOf('\n\n---\n\n')
  return i >= 0 ? texto.slice(i + 7) : texto
}
