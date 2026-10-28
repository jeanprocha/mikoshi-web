// O modo teste, do lado do servidor (G30): as referências que a tela oferece para abrir uma rodada, e a régua das rodadas que
// já rodaram. As duas pastas são da plataforma de fora do repositório (decisão do Jean, 28/10: a régua só na VPS, em ~/regua/):
//
//   <referencias>/<referencia>/{pedido.md, gabarito.json}            ← o que a rodada envia como pedido e o que ela confere
//   <regua>/<referencia>/REGUA.md                                    ← a tabela, uma linha por rodada
//   <regua>/<referencia>/rodada-N/{medicao.json, MEDICAO.md, JUIZ.md, juiz.json, instantaneos/}
//
// Tudo aqui é LEITURA, com a mesma cautela do resto da plataforma: os arquivos são escritos por outro programa (a ponte e o
// `medir`), então um campo ausente vira `null` e um arquivo torto vira "rodada sem medição" — nunca derruba a página.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { type ConferenciaDoGabarito, type JuizDaRodada, type MedidasDaRodada, REFERENCIA_VALIDA, type Referencia, type ReguaDaReferencia, type ResumoDaRegua, type RodadaDaRegua } from '../compartilhado/teste.ts'

const objeto = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const texto = (v: unknown): string => (typeof v === 'string' ? v : '')

function lerJson(arquivo: string): unknown {
  try {
    return JSON.parse(readFileSync(arquivo, 'utf8'))
  } catch {
    return null
  }
}

/** Pastas com nome seguro: o nome vem do disco, mas vai para um caminho e para a tela. */
function subpastas(dir: string, valido: (nome: string) => boolean): string[] {
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && valido(d.name))
      .map((d) => d.name)
  } catch {
    return []
  }
}

// ------------------------------------------------------------------ referências

/** A referência `id`, ou `null` sem `pedido.md` legível (sem pedido não há o que enviar). */
export function lerReferencia(dir: string, id: string): Referencia | null {
  if (!REFERENCIA_VALIDA.test(id)) return null
  let pedido: string
  try {
    pedido = readFileSync(join(dir, id, 'pedido.md'), 'utf8').trim()
  } catch {
    return null
  }
  if (!pedido) return null
  const g = objeto(lerJson(join(dir, id, 'gabarito.json')))
  return { id, pedido, conferencias: Array.isArray(g?.conferencias) ? g.conferencias.length : null }
}

/** As referências disponíveis, pela ordem do nome. */
export function listarReferencias(dir: string): Referencia[] {
  return subpastas(dir, (n) => REFERENCIA_VALIDA.test(n))
    .sort()
    .map((id) => lerReferencia(dir, id))
    .filter((r): r is Referencia => r !== null)
}

// ------------------------------------------------------------------ régua

const RODADA = /^rodada-(\d{1,4})$/
const DOCUMENTOS = ['MEDICAO.md', 'JUIZ.md'] as const
const TETO_DO_DOCUMENTO = 512 * 1024
const TETO_DAS_CONFERENCIAS = 300

/** As medidas que a tabela da régua compara, do `medicao.json` (a saída `--json` do medir). `null` sem `cabecalho`: não é uma medição. */
export function medidasDe(cru: unknown): MedidasDaRodada | null {
  const raiz = objeto(cru)
  const c = objeto(raiz?.cabecalho)
  if (!raiz || !c) return null
  const custo = objeto(c.custo)
  const cartoes = objeto(c.cartoesAoJean)
  const obs = objeto(c.observacoes)
  const fases = objeto(c.fases)
  const tentativas = objeto(c.tentativas)
  const qa = objeto(c.qa)
  const reviews = objeto(c.reviews)
  const gabarito = objeto(raiz.gabarito)
  const placar = objeto(gabarito?.placar)
  const porMomento: Record<string, number> = {}
  for (const [momento, n] of Object.entries(objeto(obs?.porMomento) ?? {})) if (numero(n) !== null) porMomento[momento] = n as number
  const conferencias: ConferenciaDoGabarito[] = []
  for (const x of Array.isArray(gabarito?.conferencias) ? gabarito.conferencias.slice(0, TETO_DAS_CONFERENCIAS) : []) {
    const k = objeto(x)
    if (!k || !texto(k.id)) continue
    conferencias.push({ id: texto(k.id), ok: k.ok === true, veio: typeof k.veio === 'string' ? k.veio : k.veio === undefined || k.veio === null ? '' : JSON.stringify(k.veio), texto: texto(k.texto) })
  }
  const ok = numero(placar?.ok)
  const total = numero(placar?.total)
  return {
    duracaoSemEsperaMs: numero(c.duracaoSemEsperaMs),
    custoUsd: numero(custo?.totalUsd),
    conducaoPct: numero(custo?.conducaoPct),
    cartoes: numero(cartoes?.total),
    // O total das observações; sem ele, a soma dos momentos (um medicao.json mais velho).
    observacoes: numero(obs?.total) ?? (Object.keys(porMomento).length ? Object.values(porMomento).reduce((s, n) => s + n, 0) : null),
    observacoesPorMomento: porMomento,
    fases: numero(fases?.total),
    fasesAcrescentadas: numero(fases?.acrescentadas),
    tentativas: numero(tentativas?.total),
    qaRodadas: numero(qa?.rodadas),
    qaProvados: numero(qa?.provados),
    qaTotal: numero(qa?.total),
    reviews: numero(reviews?.finais),
    reviewsParciais: numero(reviews?.parciais),
    placar: ok !== null && total !== null ? { ok, total } : null,
    conferencias
  }
}

/**
 * O `juiz.json` (ponte/juiz.mjs): a nota é a média das notas por agente quando o juiz teve o gabarito, senão a das dimensões
 * (`nota`). `null` quando o arquivo não traz nenhuma — a rodada ainda não foi julgada, ou o juiz falhou.
 */
export function juizDe(cru: unknown): JuizDaRodada | null {
  const j = objeto(cru)
  if (!j) return null
  const agentes: Record<string, number | null> = {}
  for (const [chave, v] of Object.entries(objeto(j.agentes) ?? {})) agentes[chave] = numero(objeto(v)?.nota)
  const nota = numero(j.mediaAgentes) ?? numero(j.nota)
  const naoCumpridos = (Array.isArray(j.naoCumpridos) ? j.naoCumpridos : []).filter((x): x is string => typeof x === 'string')
  if (nota === null && !Object.keys(agentes).length) return null
  return { nota, agentes, naoCumpridos, resumo: texto(j.resumo) }
}

function lerRodada(dir: string, n: number): RodadaDaRegua {
  const pasta = join(dir, `rodada-${n}`)
  const arquivoMedicao = join(pasta, 'medicao.json')
  let em: string | null = null
  try {
    em = statSync(arquivoMedicao).mtime.toISOString()
  } catch {
    em = null
  }
  return {
    n,
    em,
    medidas: medidasDe(lerJson(arquivoMedicao)),
    juiz: juizDe(lerJson(join(pasta, 'juiz.json'))),
    documentos: DOCUMENTOS.filter((d) => existsSync(join(pasta, d))),
    instantaneos: subpastas(join(pasta, 'instantaneos'), (nome) => /^[a-z0-9][a-z0-9._-]{0,60}$/i.test(nome)).sort()
  }
}

/** A régua de uma referência: o `REGUA.md` e as rodadas, da primeira à última. `null` quando a pasta não existe. */
export function lerRegua(raiz: string, referencia: string): ReguaDaReferencia | null {
  if (!REFERENCIA_VALIDA.test(referencia)) return null
  const dir = join(raiz, referencia)
  if (!existsSync(dir)) return null
  const numeros = subpastas(dir, (n) => RODADA.test(n))
    .map((n) => Number(RODADA.exec(n)![1]))
    .sort((a, b) => a - b)
  let reguaMd: string | null = null
  try {
    reguaMd = readFileSync(join(dir, 'REGUA.md'), 'utf8').slice(0, TETO_DO_DOCUMENTO)
  } catch {
    reguaMd = null
  }
  return { referencia, reguaMd, rodadas: numeros.map((n) => lerRodada(dir, n)) }
}

/** Todas as referências que têm régua (rodada ou `REGUA.md`), com a última rodada de cada uma. */
export function listarRegua(raiz: string): ResumoDaRegua[] {
  const saida: ResumoDaRegua[] = []
  for (const referencia of subpastas(raiz, (n) => REFERENCIA_VALIDA.test(n)).sort()) {
    const r = lerRegua(raiz, referencia)
    if (!r || (!r.rodadas.length && !r.reguaMd)) continue
    saida.push({ referencia, rodadas: r.rodadas.length, ultima: r.rodadas.at(-1) ?? null })
  }
  return saida
}

/** `MEDICAO.md` ou `JUIZ.md` de uma rodada, para o leitor. Só estes dois nomes: o resto da pasta (instantâneos, JSON) não sai por aqui. */
export function lerDocumentoDaRodada(raiz: string, referencia: string, n: number, nome: string): { nome: string; conteudo: string; cortado: boolean } | null {
  if (!REFERENCIA_VALIDA.test(referencia) || !Number.isInteger(n) || n < 1) return null
  const doc = DOCUMENTOS.find((d) => d === nome)
  if (!doc) return null
  try {
    const t = readFileSync(join(raiz, referencia, `rodada-${n}`, doc), 'utf8')
    return { nome: doc, conteudo: t.slice(0, TETO_DO_DOCUMENTO), cortado: t.length > TETO_DO_DOCUMENTO }
  } catch {
    return null
  }
}
