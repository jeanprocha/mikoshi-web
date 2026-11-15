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

import { TEXTO_SEM_VEREDITO, type EventoCru } from './linhas.ts'

export type TipoDePasso = 'ferramenta' | 'resposta' | 'fase' | 'espera' | 'review' | 'teste' | 'agente'

export type Passo = {
  seq: number
  em: string | null
  tipo: TipoDePasso
  /** Quem agiu: po, arquiteta, techlead, executor (o dev), qa, revisor, observador ou jean. */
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
    /** G.29: `ator` é o papel (po, arquiteta, techlead, executor, qa, revisor…), então esta soma é a soma por papel. */
    porAtor: SomaPorChave
    porModelo: SomaPorChave
    /** Tempo que a atividade passou esperando o Jean responder. */
    esperaDoJeanMs: number
    inicio: string | null
    fim: string | null
  }
  /** O resumo que antes se fazia à mão para entender uma atividade lenta ou cara (2026-10-23). */
  resumo: {
    porFase: Array<{ fase: number; tentativas: number; ms: number; custoUsd: number }>
    /** Fases do plano aprovado (o último definir_fases), quando o evento traz a entrada. */
    fasesDoPlano: number | null
    fasesAcrescentadas: number
    reviews: { fase: number; final: number; ms: number }
  }
  /** Sinais de que a atividade saiu do normal — fase longa, review por fase, plano que cresceu, custo acima do teto. */
  alertas: string[]
}

/** O teto de custo por porte da atividade; passou, vira alerta. Sem porte (atividade antiga), o do médio. */
export const TETO_DE_CUSTO_USD: Record<string, number> = { pequeno: 5, medio: 15, grande: 30 }
/** A atividade com tantos ancestrais (por `origem.slug`) ou mais dispara o alerta de cadeia longa. */
export const CADEIA_LONGA_ANCESTRAIS = 2
/** Fase de executor acima disto vira alerta. */
export const FASE_LONGA_MS = 15 * 60_000

const curto = (nome: unknown) => String(nome ?? '').replace(/^mcp__.*?__/, '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Quem agiu, quando o evento não diz (jsonl de antes da instrumentação). G.29: `dev` é o `executor` com o nome novo
 * (a soma por papel não pode abrir uma linha a mais para o mesmo agente); os demais papéis passam como vêm.
 */
function atorDe(e: EventoCru): string {
  if (typeof e.ator === 'string') return e.ator === 'dev' ? 'executor' : e.ator
  if (e.observador) return 'observador'
  if (e.revisorFundo) return 'revisor'
  if (typeof e.fase === 'number') return 'executor'
  return String(e.nome ?? '').startsWith('mcp__arquiteta__') ? 'arquiteta' : 'executor'
}

type UsoPendente = { modelo: string | null; custoUsd: number; entrada: number; saida: number; cache: number; em: string | null; seq: number; fase: number | null }

/**
 * O aviso de cadeia longa, ou null quando a cadeia ainda é curta. Fica numa função própria porque o texto
 * aparece em dois lugares — no Traço (montarTraco) e na página da atividade registrada, onde o Jean decide
 * se vale assumi-la — e não pode divergir entre os dois.
 */
export function alertaDeCadeia(cadeia?: { profundidade: number; primeira?: string }): string | null {
  if (!cadeia || cadeia.profundidade < CADEIA_LONGA_ANCESTRAIS) return null
  return `Esta é a ${cadeia.profundidade + 1}ª atividade de uma cadeia nascida de achados de review${cadeia.primeira ? ` (origem: ${cadeia.primeira})` : ''}. Considere parar e registrar o resto para depois.`
}

export function montarTraco(eventos: EventoCru[], contexto: { porte?: string; custoArquivadoUsd?: number; cadeia?: { profundidade: number; primeira?: string } } = {}): Traco {
  const passos: Passo[] = []
  const porToolUseId = new Map<string, Passo>()
  const usoPendente = new Map<string, UsoPendente>()
  const perguntas = new Map<string, EventoCru>()
  let custoRealUsd = 0
  // O turno-fim é o custo REAL do processo da Arquiteta inteiro, que atravessa várias atividades seguidas. Ele só serve de
  // total da atividade enquanto ela não tem o custo-final (a conclusão grava o que a condução gastou DELA, a partir de
  // 2026-10-25); com ele, somar o turno-fim jogaria o processo todo na última atividade da cadeia (24/10: US$ 15 de
  // processo contra ~US$ 1 da atividade).
  let turnoFimUsd = 0
  // O total da conclusão (fases + condução) vale quando a cópia arquivada da sessão não tem os turno-fim.
  let custoFinalUsd: number | null = null
  let esperaDoJeanMs = 0
  const porFase = new Map<number, { fase: number; tentativas: number; ms: number; custoUsd: number }>()
  let fasesDoPlano: number | null = null
  let fasesAcrescentadas = 0
  const reviews = { fase: 0, final: 0, ms: 0 }
  let semVeredito = 0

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
        const entrada = (e.input ?? e.entrada) as { fases?: unknown[] } | undefined
        if (p.acao === 'definir_fases' && Array.isArray(entrada?.fases)) fasesDoPlano = entrada.fases.length
        if (p.acao === 'acrescentar_fase') fasesAcrescentadas += Array.isArray(entrada?.fases) ? entrada.fases.length : 1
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
        if (fase !== null && ator === 'executor') {
          const f = porFase.get(fase) ?? { fase, tentativas: 0, ms: 0, custoUsd: 0 }
          f.tentativas++
          f.ms += num(e.ms) ?? 0
          f.custoUsd += num(e.custoUsd) ?? 0
          porFase.set(fase, f)
        }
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
        // G.29: cada perna (PO, Arquiteta, techlead, QA) fecha o turno dela; sem `ator` o turno é o da Arquiteta, como sempre foi.
        fecharUso(typeof e.ator === 'string' ? atorDe(e) : 'arquiteta')
        turnoFimUsd += num(e.custoUsd) ?? 0
        break
      case 'agente': {
        // G.29: a bola passou. Fica no traço como um passo sem custo (a soma por papel não o conta), para ler a troca entre os passos dos dois lados.
        const papel = typeof e.papel === 'string' ? (e.papel === 'dev' ? 'executor' : e.papel) : 'arquiteta'
        const modelo = typeof e.modelo === 'string' && e.modelo ? e.modelo : null
        passos.push({ seq: e.seq, em, tipo: 'agente', ator: papel, acao: `a bola passou para ${papel}`, porque: typeof e.motivo === 'string' && e.motivo ? e.motivo : null, ms: null, modelo, custoUsd: null, tokens: null, fase: null })
        break
      }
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
        // 15/11: o review sem veredito não valeu — não conta como review feito, e o alerta o diz.
        if (e.semVeredito === true) semVeredito++
        else if (e.tipo === 'fase') reviews.fase++
        else if (e.tipo === 'final') reviews.final++
        reviews.ms += num(e.ms) ?? 0
        passos.push({ seq: e.seq, em, tipo: 'review', ator: 'revisor', acao: e.semVeredito === true ? TEXTO_SEM_VEREDITO(e.tipo === 'final') : `review ${String(e.tipo ?? '')}${e.sintese ? ' (síntese)' : ''}`.trim(), porque: null, ms: num(e.ms), modelo: null, custoUsd: null, tokens: null, fase: num(e.fase) })
        break
    }
  }
  for (const ator of [...usoPendente.keys()]) fecharUso(ator)
  passos.sort((a, b) => a.seq - b.seq)

  const porAtor: SomaPorChave = {}
  const porModelo: SomaPorChave = {}
  const somar = (alvo: SomaPorChave, chave: string, p: Passo) => {
    // A troca de agente é um marco, não trabalho: não entra na contagem de passos nem de modelo.
    if (p.tipo === 'agente') return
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
  // A cópia arquivada da sessão pode não ter turno-fim nem custo-final; o total da conclusão vem do atividade.json.
  const custoReal = custoFinalUsd !== null ? Math.max(custoRealUsd, custoFinalUsd, contexto.custoArquivadoUsd ?? 0) : Math.max(custoRealUsd + turnoFimUsd, contexto.custoArquivadoUsd ?? 0)
  const fases = [...porFase.values()].sort((a, b) => a.fase - b.fase)
  const alertas: string[] = []
  for (const f of fases) {
    if (f.ms > FASE_LONGA_MS) alertas.push(`A fase ${f.fase} levou ${Math.round(f.ms / 60_000)} min de executor${f.tentativas > 1 ? ` em ${f.tentativas} tentativas` : ''}.`)
  }
  if (semVeredito > 0) alertas.push(`${semVeredito} review(s) sem veredito: não valeram, a Arquiteta precisou pedir de novo.`)
  if (reviews.fase > 0) alertas.push(`${reviews.fase} review(s) de fase — desde 22/10 o review é só o final.`)
  if (fasesDoPlano !== null && fasesAcrescentadas > fasesDoPlano) alertas.push(`O plano tinha ${fasesDoPlano} fase(s) e já ganhou mais ${fasesAcrescentadas}.`)
  const teto = TETO_DE_CUSTO_USD[contexto.porte ?? 'medio'] ?? 15
  if (custoReal > teto) alertas.push(`Custo de US$ ${custoReal.toFixed(2).replace('.', ',')}, acima do teto de US$ ${teto} para o porte ${contexto.porte ?? 'médio'}.`)
  // Cadeia longa (2026-10-24): a 3ª atividade seguida nascida de achados de review é sinal de laço. A profundidade
  // vem do servidor (que lê as pastas); aqui só se decide o aviso, para o montarTraco seguir puro.
  const avisoDaCadeia = alertaDeCadeia(contexto.cadeia)
  if (avisoDaCadeia) alertas.push(avisoDaCadeia)
  return {
    passos,
    totais: {
      custoEstimadoUsd: passos.filter((p) => p.tipo !== 'fase').reduce((t, p) => t + (p.custoUsd ?? 0), 0),
      custoRealUsd: custoReal,
      porAtor,
      porModelo,
      esperaDoJeanMs,
      inicio: ems[0] ?? null,
      fim: ems[ems.length - 1] ?? null
    },
    resumo: { porFase: fases, fasesDoPlano, fasesAcrescentadas, reviews },
    alertas
  }
}
