// A fase dispensada e a atividade encerrada sem código (16/11, commit 299f211 da mikoshi, rodada 7 da REIN). A ponte grava a fase
// dispensada com `estado: 'ok'` DE PROPÓSITO (para não quebrar quem só conhece pendente | em-curso | ok) e diz o resto em
// `fase.dispensada`: sem olhar este campo, a tela mostra "feita" uma fase que nunca rodou. Tudo o que decide rótulo, contagem e frase
// dessas duas coisas mora aqui, sem Node nem DOM, para a mesa, o celular e os testes lerem o mesmo texto.

import type { Atividade, Fase } from './tipos.ts'

export type Dispensa = { motivo: string; triagem: string; em: string }
export type EncerradaSemCodigo = { triagem: string; motivo: string; evidencia: string; fases: number[]; em: string }

const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** O campo vem de um arquivo que outro programa escreve: só vale com a forma que a ponte grava (motivo em texto). */
export function dispensaDe(f: Pick<Fase, 'dispensada'> | null | undefined): Dispensa | null {
  const d = f?.dispensada
  if (!d || typeof d !== 'object') return null
  const o = d as Record<string, unknown>
  return { motivo: texto(o.motivo), triagem: texto(o.triagem), em: texto(o.em) }
}

export const estaDispensada = (f: Pick<Fase, 'dispensada'> | null | undefined): boolean => dispensaDe(f) !== null

/** As fases que trocaram esta, na ordem e sem repetir. */
export function substituidaPorDe(f: Pick<Fase, 'substituidaPor'> | null | undefined): number[] {
  const v = f?.substituidaPor
  return Array.isArray(v) ? [...new Set(v.filter((n): n is number => typeof n === 'number' && Number.isInteger(n)))] : []
}

/** "pela fase 5" / "pelas fases 5 e 6" / "pelas fases 5, 6 e 7". */
export function listaDeFases(numeros: readonly number[]): string {
  if (numeros.length === 0) return ''
  if (numeros.length === 1) return `${numeros[0]}`
  return `${numeros.slice(0, -1).join(', ')} e ${numeros[numeros.length - 1]}`
}

export function frasePelas(numeros: readonly number[]): string {
  return `${numeros.length === 1 ? 'pela fase' : 'pelas fases'} ${listaDeFases(numeros)}`
}

/** "Substituída pela fase 5", ou `null` quando a fase não foi trocada por outras. */
export function fraseDaSubstituicao(f: Pick<Fase, 'substituidaPor'> | null | undefined): string | null {
  const por = substituidaPorDe(f)
  return por.length ? `Substituída ${frasePelas(por)}` : null
}

/** Uma linha para onde o espaço é curto: a substituição quando há, senão o motivo cortado. */
export function resumoDaDispensa(f: Pick<Fase, 'dispensada' | 'substituidaPor'> | null | undefined, limite = 90): string {
  const d = dispensaDe(f)
  if (!d) return ''
  const subst = fraseDaSubstituicao(f)
  const base = subst ?? (d.motivo || 'Não rodou: a triagem a dispensou.')
  return base.length > limite ? `${base.slice(0, Math.max(0, limite - 1)).trimEnd()}…` : base
}

/** O motivo inteiro, para o detalhe: a substituição (quando há) e o que a triagem escreveu. */
export function detalheDaDispensa(f: Pick<Fase, 'dispensada' | 'substituidaPor'> | null | undefined): string {
  const d = dispensaDe(f)
  if (!d) return ''
  const subst = fraseDaSubstituicao(f)
  // O motivo da substituição que a ponte grava ("substituída pela(s) fase(s) N da triagem t-X") repete a frase acima: fica só uma.
  const motivoRepete = !!subst && /^substituída/i.test(d.motivo)
  const partes = [subst, motivoRepete ? '' : d.motivo].filter((p): p is string => !!p)
  const origem = d.triagem ? ` (triagem ${d.triagem})` : ''
  return `${partes.join('. ') || 'Não rodou: a triagem a dispensou.'}${origem}`
}

export type ContagemDeFases = { total: number; feitas: number; dispensadas: number }

/** Feita é `ok` e NÃO dispensada: a dispensada não foi entregue. */
export function contagemDeFases(fases: readonly Pick<Fase, 'estado' | 'dispensada'>[]): ContagemDeFases {
  const dispensadas = fases.filter((f) => estaDispensada(f)).length
  const feitas = fases.filter((f) => f.estado === 'ok' && !estaDispensada(f)).length
  return { total: fases.length, feitas, dispensadas }
}

/** "2/2 fases" ou, com dispensadas, "2/4 fases, 2 dispensadas". Os dois lados da conta são fases que valia rodar mais as dispensadas. */
export function fraseDasFases(c: ContagemDeFases): string {
  const base = `${c.feitas}/${c.total} fases`
  return c.dispensadas > 0 ? `${base}, ${c.dispensadas} ${c.dispensadas === 1 ? 'dispensada' : 'dispensadas'}` : base
}

/** O mesmo, a partir do `resumo.fases` que o servidor entrega (`ok` já não conta as dispensadas). */
export function fraseDoResumoDeFases(f: { total: number; ok: number; dispensadas?: number }): string {
  return fraseDasFases({ total: f.total, feitas: f.ok, dispensadas: f.dispensadas ?? 0 })
}

/** O que uma atividade fechada pela triagem diz no lugar de "Concluída". */
export const ROTULO_ENCERRADA = 'Encerrada sem código'

export function encerradaSemCodigoDe(a: Pick<Atividade, 'encerradaSemCodigo'> | null | undefined): EncerradaSemCodigo | null {
  const e = a?.encerradaSemCodigo
  if (!e || typeof e !== 'object') return null
  const o = e as Record<string, unknown>
  return { triagem: texto(o.triagem), motivo: texto(o.motivo), evidencia: texto(o.evidencia), fases: Array.isArray(o.fases) ? o.fases.filter((n): n is number => typeof n === 'number') : [], em: texto(o.em) }
}

/** "A triagem encerrou a atividade sem código: fases 3 e 4 dispensadas". */
export function fraseDoEncerramento(fases: readonly number[]): string {
  if (fases.length === 0) return 'A triagem encerrou a atividade sem código.'
  return `A triagem encerrou a atividade sem código: ${fases.length === 1 ? 'fase' : 'fases'} ${listaDeFases(fases)} ${fases.length === 1 ? 'dispensada' : 'dispensadas'}`
}

/** O rótulo da decisão da triagem. Só "encerrar" ganha rótulo próprio; as outras seguem como a tela já as dizia (o valor cru). */
export function rotuloDaDecisao(decisao: string): string {
  return decisao === 'encerrar' ? 'Encerrar sem código' : decisao
}
