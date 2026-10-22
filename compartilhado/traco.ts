// O traço de uma atividade: cada ação em ordem, com quem agiu, por quê, quanto
// tempo levou, com qual modelo e quanto custou (2026-10-22). Sai dos mesmos
// eventos do jsonl que a Frequência lê; a ponte passou a gravar `porque`,
// `modelo` e `ator` em cada ferramenta, `ms` no fim, e um evento `uso` por
// chamada ao modelo.
//
// O custo de uma chamada ao modelo vai para a AÇÃO que ela decidiu (a próxima
// ferramenta do mesmo ator). A chamada que não decidiu ferramenta nenhuma vira
// um passo "respondeu" — é a fala final de um turno.
//
// Dois números de custo, de propósito: o ESTIMADO (soma dos `uso`, pela tabela
// de preço) e o REAL (o que a API cobrou: `turno-fim` da Arquiteta e `fase-fim`
// de executor e revisor). Se divergirem, é a tabela que precisa de ajuste.

import type { EventoCru } from './linhas.ts'

export type TipoDePasso = 'ferramenta' | 'resposta' | 'fase' | 'espera' | 'review' | 'teste'

export type Passo = {
  seq: number
  em: string | null
  tipo: TipoDePasso
  /** arquiteta, executor, revisor, observador ou jean. */
  ator: string
  acao: string
  porque: string | null
  ms: number | null
  modelo: string | null
  /** Estimado pela tabela de preço; o real fica nos totais. */
  custoUsd: number | null
  tokens: { entrada: number; saida: number; cache: number } | null
  fase: number | null
}

export type SomaPorChave = Record<string, { passos: number; ms: number; custoUsd: number }>

export type Traco = {
  passos: Passo[]
  totais: {
    custoEstimadoUsd: number
    custoRealUsd: number
    porAtor: SomaPorChave
    porModelo: SomaPorChave
    /** Tempo que a atividade passou esperando o Jean responder. */
    esperaDoJeanMs: number
    inicio: string | null
    fim: string | null
  }
}

const curto = (nome: unknown) => String(nome ?? '').replace(/^mcp__.*?__/, '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Quem agiu, quando o evento não diz (jsonl de antes da instrumentação). */
function atorDe(e: EventoCru): string {
  if (typeof e.ator === 'string') return e.ator
  if (e.observador) return 'observador'
  if (e.revisorFundo) return 'revisor'
  if (typeof e.fase === 'number') return 'executor'
  return String(e.nome ?? '').startsWith('mcp__arquiteta__') ? 'arquiteta' : 'executor'
}

type UsoPendente = { modelo: string | null; custoUsd: number; entrada: number; saida: number; cache: number; em: string | null; seq: number; fase: number | null }

export function montarTraco(eventos: EventoCru[]): Traco {
  const passos: Passo[] = []
  const porToolUseId = new Map<string, Passo>()
  const usoPendente = new Map<string, UsoPendente>()
  const perguntas = new Map<string, EventoCru>()
  let custoRealUsd = 0
  // O total da conclusão (fases + condução) vale quando a cópia arquivada da sessão não tem os turno-fim.
  let custoFinalUsd: number | null = null
  let esperaDoJeanMs = 0

  const consumirUso = (ator: string): UsoPendente | null => {
    const u = usoPendente.get(ator) ?? null
    usoPendente.delete(ator)
    return u
  }
  /** O uso que ficou sem ferramenta vira o passo "respondeu" daquele ator. */
  const fecharUso = (ator: string) => {
    const u = consumirUso(ator)
    if (!u) return
    passos.push({ seq: u.seq, em: u.em, tipo: 'resposta', ator, acao: 'respondeu', porque: null, ms: null, modelo: u.modelo, custoUsd: u.custoUsd, tokens: { entrada: u.entrada, saida: u.saida, cache: u.cache }, fase: u.fase })
  }

  for (const e of eventos) {
    const em = typeof e.em === 'string' ? e.em : null
    const fase = num(e.fase)
    switch (e.event) {
      case 'uso': {
        const ator = atorDe(e)
        const anterior = usoPendente.get(ator)
        // Duas chamadas seguidas sem ferramenta no meio: a primeira já respondeu.
        if (anterior) fecharUso(ator)
        usoPendente.set(ator, {
          modelo: typeof e.modelo === 'string' ? e.modelo : null,
          custoUsd: num(e.custoEstimadoUsd) ?? 0,
          entrada: num(e.entrada) ?? 0,
          saida: num(e.saida) ?? 0,
          cache: (num(e.cacheLeitura) ?? 0) + (num(e.cacheEscrita) ?? 0),
          em,
          seq: e.seq,
          fase
        })
        break
      }
      case 'ferramenta-inicio': {
        // O eco do handler repete uma chamada que o stream do SDK já registrou.
        if (e.detalhe === true) break
        const ator = atorDe(e)
        const u = consumirUso(ator)
        const p: Passo = {
          seq: e.seq,
          em,
          tipo: 'ferramenta',
          ator,
          acao: curto(e.nome),
          porque: typeof e.porque === 'string' ? e.porque : null,
          ms: null,
          modelo: typeof e.modelo === 'string' ? e.modelo : (u?.modelo ?? null),
          custoUsd: u ? u.custoUsd : null,
          tokens: u ? { entrada: u.entrada, saida: u.saida, cache: u.cache } : null,
          fase
        }
        passos.push(p)
        if (typeof e.toolUseId === 'string') porToolUseId.set(e.toolUseId, p)
        break
      }
      case 'ferramenta-resultado':
      case 'ferramenta-fim': {
        if (e.detalhe === true) break
        const p = typeof e.toolUseId === 'string' ? porToolUseId.get(e.toolUseId) : undefined
        if (p && num(e.ms) !== null) p.ms = num(e.ms)
        break
      }
      case 'fase-fim': {
        const ator = atorDe(e)
        fecharUso(ator)
        custoRealUsd += num(e.custoUsd) ?? 0
        passos.push({
          seq: e.seq,
          em,
          tipo: 'fase',
          ator,
          acao: fase !== null ? `fase ${fase} terminou` : e.revisorFundo ? 'review de fundo terminou' : 'sessão terminou',
          porque: null,
          ms: num(e.ms),
          modelo: typeof e.modelo === 'string' ? e.modelo : null,
          custoUsd: num(e.custoUsd),
          tokens: null,
          fase
        })
        break
      }
      case 'custo-final':
        custoFinalUsd = num(e.total)
        break
      case 'turno-fim':
        fecharUso('arquiteta')
        custoRealUsd += num(e.custoUsd) ?? 0
        break
      case 'pergunta':
        if (typeof e.id === 'string') perguntas.set(e.id, e)
        break
      case 'resposta': {
        const p = typeof e.id === 'string' ? perguntas.get(e.id) : undefined
        const ms = p && typeof p.em === 'string' && em ? Date.parse(em) - Date.parse(p.em) : null
        if (ms !== null && e.previa !== true) esperaDoJeanMs += ms
        passos.push({ seq: e.seq, em, tipo: 'espera', ator: 'jean', acao: `respondeu ${String(e.tipo ?? 'pergunta')}`, porque: null, ms, modelo: null, custoUsd: null, tokens: null, fase: null })
        break
      }
      case 'teste-da-fase':
        passos.push({ seq: e.seq, em, tipo: 'teste', ator: 'arquiteta', acao: `teste da fase ${String(e.numero ?? '?')} (código ${String(e.codigo ?? '?')})`, porque: null, ms: num(e.ms), modelo: null, custoUsd: null, tokens: null, fase: num(e.numero) })
        break
      case 'review-veredito':
        passos.push({ seq: e.seq, em, tipo: 'review', ator: 'revisor', acao: `review ${String(e.tipo ?? '')}${e.sintese ? ' (síntese)' : ''}`.trim(), porque: null, ms: num(e.ms), modelo: null, custoUsd: null, tokens: null, fase: num(e.fase) })
        break
    }
  }
  for (const ator of [...usoPendente.keys()]) fecharUso(ator)
  passos.sort((a, b) => a.seq - b.seq)

  const porAtor: SomaPorChave = {}
  const porModelo: SomaPorChave = {}
  const somar = (alvo: SomaPorChave, chave: string, p: Passo) => {
    const s = (alvo[chave] ??= { passos: 0, ms: 0, custoUsd: 0 })
    s.passos++
    s.ms += p.ms ?? 0
    // O custo do fase-fim é o REAL da sessão inteira daquele ator: somá-lo de novo aos usos contaria duas vezes.
    if (p.tipo !== 'fase') s.custoUsd += p.custoUsd ?? 0
  }
  for (const p of passos) {
    somar(porAtor, p.ator, p)
    if (p.modelo) somar(porModelo, p.modelo, p)
  }
  const ems = eventos.map((e) => (typeof e.em === 'string' ? e.em : null)).filter((x): x is string => x !== null)
  return {
    passos,
    totais: {
      custoEstimadoUsd: passos.filter((p) => p.tipo !== 'fase').reduce((t, p) => t + (p.custoUsd ?? 0), 0),
      custoRealUsd: Math.max(custoRealUsd, custoFinalUsd ?? 0),
      porAtor,
      porModelo,
      esperaDoJeanMs,
      inicio: ems[0] ?? null,
      fim: ems[ems.length - 1] ?? null
    }
  }
}
