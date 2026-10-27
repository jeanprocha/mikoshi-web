// A SPEC no pedido de ok (docs/PLANO-GATE-SPEC.md da v1): o `spec` do
// `.pergunta.json` lido com cuidado, porque vem de um arquivo que outro
// programa escreve. O que não tem a forma esperada vira vazio, não erro.

import type { ContratoDaSpec, ProvaPor, SpecDoGate } from './tipos.ts'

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
  return {
    objetivo,
    dentro: textos(s.dentro),
    fora: textos(s.fora),
    criterios,
    decisoes: textos(s.decisoes),
    lido: textos(s.lido),
    naoVerificado: textos(s.naoVerificado),
    ...(contrato ? { contrato } : {})
  }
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
