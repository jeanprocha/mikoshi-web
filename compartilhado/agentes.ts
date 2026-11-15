// Os agentes da atividade (G.29, docs/PLANO-G29.md): o papel que tem a bola e os arquivos de passagem que a tela lê
// (`qa.json`, `pendencias.json`, `triagem.json`). Os arquivos são escritos por outro programa (a ponte), então são
// lidos com cuidado, no molde de spec.ts: o que não tem a forma esperada vira vazio (`null`), nunca erro — um arquivo
// torto não pode derrubar a ficha da atividade.
//
// Sem Node e sem DOM: o servidor lê o arquivo e passa o JSON; a tela e os testes importam daqui.

import type { CriterioQa, DocumentacaoFeita, EstadoDoAmbiente, ModeloDaQaNaTela, NotaQa, OrigemDaFase, Papel, Pendencia, PreviewAtivo, Qa, ResultadoQa, TesteDecidido, Triagem, VerificacaoDaFase } from './tipos.ts'

const PAPEIS: readonly string[] = ['po', 'arquiteta', 'techlead', 'qa']

/** O papel com a bola. Ausente ou desconhecido é a Arquiteta: atividade antiga não tem o campo, e é ela quem conduzia tudo. */
export function papelDe(cru: unknown): Papel {
  return typeof cru === 'string' && PAPEIS.includes(cru) ? (cru as Papel) : 'arquiteta'
}

const ORIGENS: readonly string[] = ['plano', 'qa', 'review', 'triagem', 'techlead']

/**
 * De onde a fase nasceu, ou `null`. `plano` também é `null` na tela: a fase que veio do plano é o normal e não ganha
 * etiqueta; só as que nasceram DEPOIS dele (QA, review, triagem, techlead) são marcadas.
 */
export function origemDaFase(cru: unknown): Exclude<OrigemDaFase, 'plano'> | null {
  return typeof cru === 'string' && ORIGENS.includes(cru) && cru !== 'plano' ? (cru as Exclude<OrigemDaFase, 'plano'>) : null
}

/**
 * Quantas fases de correção o techlead pode abrir sozinho numa atividade (G.29 bloco 1b): acima disto é triagem. Cópia do
 * `TETO_DE_CORRECOES_DO_TECHLEAD` da ponte (mikoshi, src/main/atividades.ts) — a tela escreve "N de 3" e o evento não traz o teto.
 */
export const TETO_DE_CORRECOES_DO_TECHLEAD = 3
/**
 * Quantas `observar_projeto` a Arquiteta faz numa perna de triagem ou de fechamento; a seguinte é recusada (G.29 item 10).
 * Cópia do `TETO_OBSERVACOES_POR_PERNA` da ponte (mikoshi, ponte/ponte-arquiteta.mjs): o evento `observacao-recusada` traz
 * só a chamada (`n`), e a frase da Frequência diz o teto.
 */
export const TETO_DE_OBSERVACOES_POR_PERNA = 2

const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const objeto = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const textos = (v: unknown): string[] => lista(v).map(texto).filter(Boolean)

/** `correcoesDoTechlead` do atividade.json: um inteiro de 0 para cima, ou `null` (ausente: a ficha não mostra o campo). */
export function correcoesDoTechleadDe(cru: unknown): number | null {
  return typeof cru === 'number' && Number.isInteger(cru) && cru >= 0 ? cru : null
}

/** Os `padroes` de uma fase: só os textos não vazios. Lista vazia quando a fase não os tem (plano de antes do G.29). */
export function padroesDaFase(cru: unknown): string[] {
  return textos(cru)
}

const falhas = (v: unknown): { comando: string; codigo: number }[] =>
  lista(v)
    .map(objeto)
    .filter((x): x is Record<string, unknown> => x !== null && texto(x.comando) !== '')
    .map((x) => ({ comando: texto(x.comando), codigo: typeof x.codigo === 'number' ? x.codigo : 1 }))

/**
 * A `verificacao` de uma fase. `null` sem `resumo`: sem a linha não há o que mostrar. `nova_falha` só é verdade quando o
 * arquivo diz `true` (um valor torto não pode pintar a fase de vermelho por engano).
 */
export function verificacaoDaFase(cru: unknown): VerificacaoDaFase | null {
  const v = objeto(cru)
  if (!v || !texto(v.resumo)) return null
  return { nova_falha: v.nova_falha === true, resumo: texto(v.resumo), novas: falhas(v.novas), antigas: falhas(v.antigas) }
}

const SITUACOES_DO_TESTE: readonly string[] = ['novo', 'estendido', 'ja-coberto']

/**
 * O `testeDecidido` de uma fase (28/10). `null` sem `arquivo` ou sem `caso`: sem eles não há o que dizer na linha da fase. A
 * situação fora dos três valores não derruba a linha (vira `null` e a linha sai sem ela): o arquivo é escrito por outro programa.
 */
export function testeDecididoDe(cru: unknown): TesteDecidido | null {
  const t = objeto(cru)
  if (!t || !texto(t.arquivo) || !texto(t.caso)) return null
  return {
    arquivo: texto(t.arquivo),
    caso: texto(t.caso),
    situacao: SITUACOES_DO_TESTE.includes(t.situacao as string) ? (t.situacao as TesteDecidido['situacao']) : null,
    redundancia: texto(t.redundancia),
    ...(texto(t.comando) ? { comando: texto(t.comando) } : {}),
    ...(texto(t.em) ? { em: texto(t.em) } : {}),
    ...(typeof t.tentativa === 'number' && Number.isInteger(t.tentativa) && t.tentativa > 0 ? { tentativa: t.tentativa } : {})
  }
}

/**
 * O bloco `qa` de `plano.json` ou de `atividade.json` (28/10): o modelo da QA e, no Haiku, o motivo. `null` quando o bloco não
 * diz o modelo, ou diz que a QA não é exigida — plano gravado antes da decisão nem declara o modelo, e a tela não inventa "Sonnet"
 * por ele: só mostra o que a Arquiteta decidiu.
 */
export function modeloDaQaDe(cru: unknown): ModeloDaQaNaTela | null {
  const q = objeto(cru)
  if (!q || q.exigida === false || !texto(q.modelo)) return null
  return { modelo: texto(q.modelo), motivo: texto(q.motivoDoModelo) || null }
}

/**
 * O `preview-ativo.json`. `null` sem `entrada` (a URL de demonstração completa): sem ela não há o que abrir. `dePe` é o que o
 * servidor conferiu no processo do preview (ver `PreviewAtivo`).
 */
export function previewAtivoDe(cru: unknown, dePe: boolean | null = null): PreviewAtivo | null {
  const p = objeto(cru)
  if (!p || !texto(p.entrada)) return null
  return {
    url: texto(p.url),
    entrada: texto(p.entrada),
    login: texto(p.login) || 'preview',
    subidoEm: texto(p.subidoEm) || null,
    ...(texto(p.repositorio) ? { repositorio: texto(p.repositorio) } : {}),
    dePe,
    ...(ESTADOS_DO_AMBIENTE.includes(texto(p.estado)) ? { estado: texto(p.estado) as EstadoDoAmbiente } : {}),
    ...(texto(p.motivo) ? { motivo: texto(p.motivo) } : {}),
    ...(texto(p.em) ? { em: texto(p.em) } : {}),
    ...(fotoDe(p.foto) ? { foto: fotoDe(p.foto) } : {}),
    ...(entregaDe(p.entrega) ? { entrega: entregaDe(p.entrega) } : {})
  }
}

const ESTADOS_DO_AMBIENTE: readonly string[] = ['subindo', 'de-pe', 'reiniciando', 'caiu', 'encerrado']

/** repositório → sha; o que não é texto sai, e sem nada útil é `null`. */
function fotoDe(cru: unknown): Record<string, string> | null {
  const o = objeto(cru)
  if (!o) return null
  const f = Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''))
  return Object.keys(f).length ? f : null
}

function entregaDe(cru: unknown): { em: string; foto: Record<string, string> } | null {
  const o = objeto(cru)
  const foto = fotoDe(o?.foto)
  return o && foto && texto(o.em) ? { em: texto(o.em), foto } : null
}

/** O que a tela diz do ambiente da atividade. `link`: há o que abrir agora (só de pé). */
export type VistaDoAmbiente = { estado: EstadoDoAmbiente; rotulo: string; tom: 'verde' | 'amarelo' | 'vermelho' | 'neutro'; link: boolean; motivo: string | null; em: string | null }

/**
 * 15/11 (ambiente por atividade): do `preview-ativo.json` + o processo conferido pelo servidor à frase da tela. `de-pe` com o processo morto
 * (`dePe === false`: o prazo do preview, ou uma queda) é "caiu" — o arquivo ainda diz que está de pé, mas não está. O registro antigo, sem
 * estado, vale pelo processo; sem estado e sem como conferir (`dePe === null`), a tela não afirma nada (`null`).
 */
export function vistaDoAmbiente(p: PreviewAtivo | null | undefined): VistaDoAmbiente | null {
  if (!p) return null
  let estado: EstadoDoAmbiente | null = p.estado ?? null
  let motivo = p.motivo ?? null
  if (estado === null) estado = p.dePe === true ? 'de-pe' : p.dePe === false ? 'caiu' : null
  if (estado === 'de-pe' && p.dePe === false) {
    estado = 'caiu'
    motivo = motivo ?? 'o processo do ambiente saiu (o prazo dele ou uma queda)'
  }
  if (estado === null) return null
  const rotulos: Record<EstadoDoAmbiente, [string, VistaDoAmbiente['tom']]> = {
    subindo: ['Ambiente subindo', 'amarelo'],
    'de-pe': ['Ambiente de pé', 'verde'],
    reiniciando: ['Ambiente reiniciando', 'amarelo'],
    caiu: ['Ambiente caiu', 'vermelho'],
    encerrado: ['Ambiente encerrado', 'neutro']
  }
  const [rotulo, tom] = rotulos[estado]
  return { estado, rotulo, tom, link: estado === 'de-pe' && !!p.entrada, motivo: estado === 'caiu' ? motivo : null, em: p.em ?? null }
}

/**
 * As `documentacoes` do atividade.json (G.29 bloco 1b). `null` sem lista útil. Item sem `id` ou sem arquivo sai: sem eles não
 * há o que mostrar nem diff para abrir. A base fora dos dois valores vira `conhecimento`, que é a que não passa pelo ok do
 * Jean — o contrário (chamar de "verdade" o que não é) daria a ele uma aprovação que não existe.
 */
export function documentacoesDe(cru: unknown): DocumentacaoFeita[] | null {
  const itens: DocumentacaoFeita[] = []
  for (const d of lista(cru)) {
    const x = objeto(d)
    if (!x || !texto(x.id)) continue
    const arquivos = textos(x.arquivos)
    if (!arquivos.length) continue
    itens.push({
      id: texto(x.id),
      ...(texto(x.em) ? { em: texto(x.em) } : {}),
      arquivos,
      motivo: texto(x.motivo),
      base: x.base === 'verdade' ? 'verdade' : 'conhecimento',
      custoUsd: typeof x.custoUsd === 'number' && Number.isFinite(x.custoUsd) ? x.custoUsd : null,
      ...(texto(x.modelo) ? { modelo: texto(x.modelo) } : {}),
      ...(x.origem === 'agente' ? { origem: 'agente' as const } : {})
    })
  }
  return itens.length ? itens : null
}

/** O número de `d-N` (o `N` de `fases/doc-N.diff`), ou `null` quando o id não tem essa forma. */
export function numeroDaDocumentacao(id: string): number | null {
  const m = /^d-(\d+)$/.exec(id)
  return m ? Number(m[1]) : null
}
/** Número de fase: aceita `9` e `"9"` (a Arquiteta escreve a decisão à mão, em JSON). */
const numeros = (v: unknown): number[] =>
  lista(v)
    .map((n) => (typeof n === 'number' ? n : Number(texto(n))))
    .filter((n) => Number.isInteger(n) && n > 0)

// 15/11 (rodada 2 da REIN): a QA grava `nao-provado` no critério que ela não chegou a provar; sem ele aqui o critério sumia da lista e
// o total encolhia ("9 de 9" numa rodada que deixou 4 sem prova).
const RESULTADOS: readonly string[] = ['passou', 'falhou', 'nao-testavel-aqui', 'nao-provado']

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
