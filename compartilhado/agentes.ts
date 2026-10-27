// Os agentes da atividade (G.29, docs/PLANO-G29.md): o papel que tem a bola e os arquivos de passagem que a tela lê
// (`qa.json`, `pendencias.json`, `triagem.json`). Os arquivos são escritos por outro programa (a ponte), então são
// lidos com cuidado, no molde de spec.ts: o que não tem a forma esperada vira vazio (`null`), nunca erro — um arquivo
// torto não pode derrubar a ficha da atividade.
//
// Sem Node e sem DOM: o servidor lê o arquivo e passa o JSON; a tela e os testes importam daqui.

import type { CriterioQa, NotaQa, OrigemDaFase, Papel, Pendencia, Qa, ResultadoQa, Triagem } from './tipos.ts'

const PAPEIS: readonly string[] = ['po', 'arquiteta', 'techlead', 'qa']

/** O papel com a bola. Ausente ou desconhecido é a Arquiteta: atividade antiga não tem o campo, e é ela quem conduzia tudo. */
export function papelDe(cru: unknown): Papel {
  return typeof cru === 'string' && PAPEIS.includes(cru) ? (cru as Papel) : 'arquiteta'
}

const ORIGENS: readonly string[] = ['plano', 'qa', 'review', 'triagem']

/**
 * De onde a fase nasceu, ou `null`. `plano` também é `null` na tela: a fase que veio do plano é o normal e não ganha
 * etiqueta; só as que nasceram DEPOIS dele (QA, review, triagem) são marcadas.
 */
export function origemDaFase(cru: unknown): Exclude<OrigemDaFase, 'plano'> | null {
  return typeof cru === 'string' && ORIGENS.includes(cru) && cru !== 'plano' ? (cru as Exclude<OrigemDaFase, 'plano'>) : null
}

const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const objeto = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const textos = (v: unknown): string[] => lista(v).map(texto).filter(Boolean)
/** Número de fase: aceita `9` e `"9"` (a Arquiteta escreve a decisão à mão, em JSON). */
const numeros = (v: unknown): number[] =>
  lista(v)
    .map((n) => (typeof n === 'number' ? n : Number(texto(n))))
    .filter((n) => Number.isInteger(n) && n > 0)

const RESULTADOS: readonly string[] = ['passou', 'falhou', 'nao-testavel-aqui']

/**
 * O `qa.json`. `null` sem veredito válido ou sem critério nenhum (aí não há o que mostrar). Critério de forma torta
 * (sem `id`, ou com resultado que não é um dos três) sai da lista em vez de virar "passou" por engano.
 */
export function qaDe(cru: unknown): Qa | null {
  const q = objeto(cru)
  if (!q) return null
  if (q.veredito !== 'aprovado' && q.veredito !== 'reprovado') return null
  const criterios: CriterioQa[] = []
  for (const c of lista(q.criterios)) {
    const x = objeto(c)
    if (!x || !texto(x.id) || !RESULTADOS.includes(x.resultado as string)) continue
    criterios.push({
      id: texto(x.id),
      resultado: x.resultado as ResultadoQa,
      ...(texto(x.prova) ? { prova: texto(x.prova) } : {}),
      ...(texto(x.como) ? { como: texto(x.como) } : {}),
      ...(texto(x.oQueVi) ? { oQueVi: texto(x.oQueVi) } : {}),
      ...(texto(x.esperava) ? { esperava: texto(x.esperava) } : {}),
      ...(texto(x.porque) ? { porque: texto(x.porque) } : {})
    })
  }
  if (criterios.length === 0) return null
  const notas: NotaQa[] = []
  for (const n of lista(q.notas)) {
    const x = objeto(n)
    if (!x || !texto(x.oQue)) continue
    notas.push({ nivel: texto(x.nivel) || 'nit', oQue: texto(x.oQue), ...(texto(x.onde) ? { onde: texto(x.onde) } : {}), ...(texto(x.prova) ? { prova: texto(x.prova) } : {}) })
  }
  const rodada = typeof q.rodada === 'number' && Number.isInteger(q.rodada) && q.rodada > 0 ? q.rodada : 1
  return {
    rodada,
    ...(texto(q.em) ? { em: texto(q.em) } : {}),
    veredito: q.veredito,
    criterios,
    notas,
    provados: criterios.filter((c) => c.resultado === 'passou').length,
    total: criterios.length
  }
}

/** O `pendencias.json` (`{ pendencias: [...] }`). `null` sem arquivo útil; lista vazia também é `null`: não há o que mostrar. */
export function pendenciasDe(cru: unknown): Pendencia[] | null {
  const raiz = objeto(cru)
  if (!raiz) return null
  const itens: Pendencia[] = []
  for (const p of lista(raiz.pendencias)) {
    const x = objeto(p)
    if (!x || !texto(x.titulo)) continue
    itens.push({
      id: texto(x.id) || `p-${itens.length + 1}`,
      titulo: texto(x.titulo),
      motivo: texto(x.motivo),
      nivel: texto(x.nivel) || 'corrige',
      achados: textos(x.achados),
      subAtividade: texto(x.subAtividade) || null
    })
  }
  return itens.length ? itens : null
}

/** Quantas pendências um evento `aviso` de conclusão traz (campo opcional `pendencias`: número, ou a lista). */
export function contagemDePendencias(cru: unknown): number | null {
  if (typeof cru === 'number' && Number.isInteger(cru) && cru >= 0) return cru
  if (Array.isArray(cru)) return cru.length
  return null
}

/** O `triagem.json`. `null` sem `id` ou sem `motivo`: sem eles não há pergunta para mostrar. */
export function triagemDe(cru: unknown): Triagem | null {
  const t = objeto(cru)
  if (!t || !texto(t.motivo)) return null
  const r = objeto(t.resposta)
  const fase = typeof t.fase === 'number' && Number.isInteger(t.fase) ? t.fase : null
  return {
    id: texto(t.id) || 't-1',
    ...(texto(t.em) ? { em: texto(t.em) } : {}),
    motivo: texto(t.motivo),
    fase,
    bloqueia: t.bloqueia === true,
    achados: textos(t.achados),
    // `resposta` vazia ou sem decisão é como não ter: a triagem segue aberta até a Arquiteta decidir.
    resposta: r && texto(r.decisao) ? { ...(texto(r.em) ? { em: texto(r.em) } : {}), decisao: texto(r.decisao), fases: numeros(r.fases), pendencias: textos(r.pendencias), texto: texto(r.texto) } : null
  }
}
