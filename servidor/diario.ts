// 06/11 (S1 de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md, repositório mikoshi): o tique do diário. A cada volta, para cada
// atividade viva (e a que fechou há pouco), junta os fatos de todas as fontes (compartilhado/diario.ts), passa pelo redator o
// texto técnico que ainda não tem frase, e ACRESCENTA ao `diario.jsonl` da pasta só o que é novo. O arquivo vai junto quando a
// pasta é arquivada no backlog. Também mantém o `resumo-do-plano.json`: uma frase por fase, no jeito do Jean.
//
// Quem acompanha de fora (o Claude da sessão local do Jean) segue o arquivo com `tail -F`: um fato por linha, já com o nível.

import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type CabecalhoDoPlano, cabecalhosDoPlano, type DecisaoDaQa, type EntradaDoDiario, entradasDasLinhas, entradasDoChat, entradasDoDetalhe, entradasDoPlano, type EventoDoChat, haFimEsperandoTeste, juntarEntradas, type MensagemDaFila } from '../compartilhado/diario.ts'
import { documentacoesDe } from '../compartilhado/agentes.ts'
import { linhasDe } from '../compartilhado/linhas.ts'
import { cartaoRetido } from './acompanhamento.ts'
import { detalhe } from './atividades.ts'
import { arquivosDaConversa } from './conversa.ts'
import { caminhos } from './config.ts'
import { arquivoDoDiario, arquivoDoResumoDoPlano, chaveDaFase, lerDiario, lerResumoBruto, lerResumoCru, textoDaFaseParaORedator } from './diarioArquivo.ts'
import { eventosDaAtividade, fonteDoHistorico } from './historico.ts'
import { type ItemDoRedator, LOTE_DO_REDATOR, REGRA_DE_GRAVIDADE, type Redator } from './redator.ts'

/** Quem fez, para o redator pôr o sujeito certo na frase (no teste real de 06/11 ele escreveu "Você pediu" pelo techlead). */
const QUEM_NO_REDATOR: Record<string, string> = { arquiteta: 'Arquiteta', po: 'PO', techlead: 'Techlead', qa: 'QA', executor: 'Dev', revisor: 'Revisor', jean: 'Você', claude: 'Chat', duble: 'Dublê', review: 'Review', triagem: 'Triagem', documentador: 'Agente de documentação' }
const quemNoRedator = (p: string | null) => (p ? (QUEM_NO_REDATOR[p] ?? p) : 'Mikoshi')

/** Os fatos em que o modelo pequeno julgou o que o texto não dizia: achado do review, alarme, triagem e fase que o review abriu. */
const DE_RISCO = /^(review:|mecanica:|triagem:|fase-acrescentada:)|\[(?:bloqueia|corrige|endurece|nit)\]/i

/**
 * O pedido de UM fato ao redator: quem fez, o texto e, nos de risco, o título de regra (o fato que a plataforma afirma) e a regra de
 * não julgar gravidade. Sem o título o modelo só via o texto cru do achado e concluía por conta própria.
 */
export function itemDoFatoParaORedator(e: EntradaDoDiario): ItemDoRedator {
  const quem = `[${quemNoRedator(e.papel)}]`
  const cru = e.texto ?? e.titulo
  const risco = DE_RISCO.test(e.id) || DE_RISCO.test(e.texto ?? '')
  // O colchete de quem fez continua na frente (o redator o espera); a regra e o título vêm ANTES do texto cru, que o script da ponte corta em 1.800 caracteres.
  const texto = risco ? `${quem} ${REGRA_DE_GRAVIDADE}
Título (o fato): ${e.titulo}
Texto: ${cru}` : `${quem} ${cru}`
  return { id: e.id, tipo: 'fato', texto }
}

/** O destino dos achados do review final: a baixa que a Arquiteta deu e as fases que o review abriu. Vazio quando nada foi decidido. */
export function decisaoDoReviewFinal(atividade: { achadosDoFinal?: unknown; fases?: readonly { numero: number; nome: string; origem?: unknown; acrescentadaEm?: unknown }[] } | undefined): string {
  if (!atividade) return ''
  const partes: string[] = []
  const achados = Array.isArray(atividade.achadosDoFinal) ? (atividade.achadosDoFinal as { resolvido?: { tipo?: unknown; como?: unknown } }[]) : []
  for (const a of achados) if (a?.resolvido && typeof a.resolvido.como === 'string' && a.resolvido.como.trim()) partes.push(`baixa por ${String(a.resolvido.tipo ?? 'decisão')}: ${a.resolvido.como.trim().slice(0, 160)}`)
  for (const f of atividade.fases ?? []) if (f.origem === 'review' && f.acrescentadaEm) partes.push(`acrescentou a fase ${f.numero} (${f.nome.slice(0, 80)})`)
  return partes.join('; ')
}

/** A atividade que fechou continua no tique por este tempo: a conclusão e o que veio junto entram no diário dela. */
export const JANELA_DO_BACKLOG_MS = 3 * 60 * 60_000

function jsonl<T>(arquivo: string): T[] {
  if (!existsSync(arquivo)) return []
  const r: T[] = []
  for (const l of readFileSync(arquivo, 'utf8').split('\n')) {
    if (!l.trim()) continue
    try {
      r.push(JSON.parse(l) as T)
    } catch {
      // linha cortada
    }
  }
  return r
}

const marcaDe = (arquivos: readonly string[]): string =>
  arquivos
    .map((a) => {
      try {
        const s = statSync(a)
        return `${s.size}:${s.mtimeMs}`
      } catch {
        return '-'
      }
    })
    .join('|')

/** As fontes de uma atividade; a marca delas diz se algo mudou desde o último tique. */
function fontes(raiz: string, slug: string, pasta: string) {
  const conversa = arquivosDaConversa(raiz, `ca-${slug}`)
  const historico = fonteDoHistorico(raiz, slug)?.arquivo ?? ''
  return [historico, conversa.jsonl, conversa.entrada, join(pasta, 'atividade.json'), join(pasta, 'qa.json'), join(pasta, 'triagem.json'), join(pasta, 'PLAN.md')]
}

/**
 * 06/11 (segunda atividade teste): a fase acrescentada ia ao redator como fato, e ele escrevia "O revisor reescreve o comentário…"
 * — quem acrescenta é o review, quem faz é o dev. Ela vai como FASE (o que entrega, começando pelo verbo) e o título guarda quem
 * acrescentou: "O review acrescentou a fase 3: reescreve o comentário…".
 */
const ehFaseAcrescentada = (e: EntradaDoDiario) => e.id.startsWith('fase-acrescentada:')

function tituloRedigido(e: EntradaDoDiario, frase: string): string {
  if (!ehFaseAcrescentada(e)) return frase
  let faz = frase
  if (frase.startsWith('{')) {
    try {
      const o = JSON.parse(frase) as { faz?: unknown }
      if (typeof o.faz === 'string' && o.faz) faz = o.faz
    } catch {
      // não era JSON: é a frase
    }
  }
  const prefixo = e.titulo.slice(0, e.titulo.indexOf(': ') + 2)
  return prefixo.length > 2 ? `${prefixo}${faz.charAt(0).toLowerCase()}${faz.slice(1)}` : faz
}

/** Todos os fatos da atividade agora, de todas as fontes, sem repetidos e em ordem. */
export function fatosDaAtividade(raiz: string, slug: string, pasta: string, agora?: number): EntradaDoDiario[] {
  return coletar(raiz, slug, pasta, agora).fatos
}

function coletar(raiz: string, slug: string, pasta: string, agora?: number): { fatos: EntradaDoDiario[]; esperandoTeste: boolean } {
  const d = detalhe(raiz, slug)
  const atividade = d?.atividade
  const fases = atividade?.fases ?? []
  const t = eventosDaAtividade(raiz, slug)
  const linhas = linhasDe(t?.eventos ?? [], new Map(fases.map((f) => [f.numero, f.nome])))
  const achadosDoReviewFinal = Array.isArray(atividade?.achadosDoFinal) ? (atividade.achadosDoFinal as { texto?: unknown }[]).map((x) => (typeof x?.texto === 'string' ? x.texto : '')).filter(Boolean) : []
  const conversa = arquivosDaConversa(raiz, `ca-${slug}`)
  const plano = join(pasta, 'PLAN.md')
  let cabecalhos: CabecalhoDoPlano[] = []
  try {
    cabecalhos = cabecalhosDoPlano(readFileSync(plano, 'utf8'), new Date(statSync(plano).mtimeMs).toISOString())
  } catch {
    // sem plano ainda
  }
  const detalheDaAtividade = d
    ? entradasDoDetalhe({
        fases,
        qa: d.qa,
        triagem: d.triagem,
        decisaoDaQa: atividade?.qa && typeof atividade.qa === 'object' ? (atividade.qa as DecisaoDaQa) : null,
        criterios: Array.isArray(atividade?.criterios) ? atividade.criterios.length : 0,
        reviewFinalEm: typeof atividade?.ultimoReviewFinalEm === 'string' ? atividade.ultimoReviewFinalEm : null
      })
    : []
  return {
    fatos: juntarEntradas(entradasDasLinhas(linhas, new Map(), { agora, cartaoRetido: (p) => cartaoRetido(raiz, slug, p, agora), achadosDoReviewFinal, decisaoDoReviewFinal: decisaoDoReviewFinal(atividade), documentacoesDoAgente: (documentacoesDe(atividade?.documentacoes) ?? []).filter((x) => x.origem === 'agente').map((x) => x.id) }), detalheDaAtividade, entradasDoChat(jsonl<EventoDoChat>(conversa.jsonl), jsonl<MensagemDaFila>(conversa.entrada)), entradasDoPlano(cabecalhos)),
    esperandoTeste: agora !== undefined && haFimEsperandoTeste(linhas, agora)
  }
}

type EstadoDaAtividade = { marca: string; ids: Set<string>; tentativas: Map<string, number>; /** Fatos que esperam o redator na próxima volta. */ esperando: number; /** Quantas vezes cada fase foi ao redator sem voltar frase. */ tentativasDaFase: Map<string, number>; /** Um fim de fase espera o teste dele. */ esperandoTeste: boolean }
const estados = new Map<string, EstadoDaAtividade>()
/** Uma fase que o redator não resumiu em duas voltas fica com o nome dela. */
const TENTATIVAS_DA_FASE = 2

function estadoDe(pasta: string): EstadoDaAtividade {
  const e = estados.get(pasta)
  if (e) return e
  const novo = { marca: '', ids: new Set(lerDiario(pasta).map((x) => x.id)), tentativas: new Map<string, number>(), esperando: 0, tentativasDaFase: new Map<string, number>(), esperandoTeste: false }
  estados.set(pasta, novo)
  return novo
}

/**
 * Uma volta numa atividade. Devolve quantas linhas entraram no diário. O texto técnico (`redigir`) espera UMA tentativa do
 * redator: sem frase depois dela, entra com o título de regra (nada fica preso por causa do modelo).
 */
export async function atualizarDiario(raiz: string, slug: string, pasta: string, redator: Redator | null): Promise<number> {
  const estado = estadoDe(pasta)
  const marca = marcaDe(fontes(raiz, slug, pasta))
  const fases = detalhe(raiz, slug)?.atividade.fases ?? []
  const resumoCru = lerResumoCru(pasta)
  const fasesSemFrase = redator ? fases.filter((f) => !resumoCru[chaveDaFase(f)] && (estado.tentativasDaFase.get(chaveDaFase(f)) ?? 0) < TENTATIVAS_DA_FASE) : []
  if (marca === estado.marca && !fasesSemFrase.length && !estado.tentativas.size && !estado.esperando && !estado.esperandoTeste) return 0
  estado.marca = marca

  const coletado = coletar(raiz, slug, pasta, Date.now())
  // Um fim de fase esperando o resultado do teste: a próxima volta olha de novo, mesmo sem mudança nas fontes.
  estado.esperandoTeste = coletado.esperandoTeste
  const novos = coletado.fatos.filter((e) => !estado.ids.has(e.id))
  // O que o redator pode melhorar nesta volta: as fases sem frase e os fatos técnicos mais novos, até o lote.
  const paraRedigir = redator ? novos.filter((e) => e.redigir && (estado.tentativas.get(e.id) ?? 0) < 1).slice(-LOTE_DO_REDATOR) : []
  const fasesNoLote = redator ? fasesSemFrase.slice(0, Math.max(0, LOTE_DO_REDATOR - paraRedigir.length)) : []
  let frases: Record<string, string> = {}
  if (redator && (paraRedigir.length || fasesNoLote.length)) {
    const itens: ItemDoRedator[] = [...fasesNoLote.map((f) => ({ id: `fase:${chaveDaFase(f)}`, tipo: 'fase' as const, texto: textoDaFaseParaORedator(f) })), ...paraRedigir.map((e) => (ehFaseAcrescentada(e) ? { id: e.id, tipo: 'fase' as const, texto: `${e.titulo}
${(e.texto ?? '').slice(0, 400)}` } : itemDoFatoParaORedator(e)))]
    frases = await redator(itens)
    for (const e of paraRedigir) estado.tentativas.set(e.id, (estado.tentativas.get(e.id) ?? 0) + 1)
    for (const f of fasesNoLote) if (!frases[`fase:${chaveDaFase(f)}`]) estado.tentativasDaFase.set(chaveDaFase(f), (estado.tentativasDaFase.get(chaveDaFase(f)) ?? 0) + 1)
    const doPlano = Object.fromEntries(Object.entries(frases).filter(([id]) => id.startsWith('fase:')).map(([id, f]) => [id.slice(5), f]))
    if (Object.keys(doPlano).length) writeFileSync(arquivoDoResumoDoPlano(pasta), JSON.stringify({ ...lerResumoBruto(pasta), ...doPlano }), 'utf8')
  }

  const prontos: EntradaDoDiario[] = []
  let esperando = 0
  for (const e of novos) {
    const frase = frases[e.id]
    // O técnico que o redator ainda não viu espera a próxima volta (só quando há redator e a tentativa não foi feita).
    if (e.redigir && redator && !frase && (estado.tentativas.get(e.id) ?? 0) < 1) {
      esperando++
      continue
    }
    prontos.push(frase ? { ...e, titulo: tituloRedigido(e, frase), texto: e.texto ?? e.titulo, redigido: true } : e)
  }
  estado.esperando = esperando
  if (!prontos.length) return 0
  appendFileSync(arquivoDoDiario(pasta), prontos.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')
  for (const e of prontos) {
    estado.ids.add(e.id)
    estado.tentativas.delete(e.id)
  }
  return prontos.length
}

/** As pastas que o tique cobre: as vivas e as que foram para o backlog há pouco. */
export function atividadesDoDiario(raiz: string, agora = Date.now()): { slug: string; pasta: string }[] {
  const r: { slug: string; pasta: string }[] = []
  const { atividades, backlog } = caminhos(raiz)
  for (const [base, viva] of [
    [atividades, true],
    [backlog, false]
  ] as const) {
    if (!existsSync(base)) continue
    for (const slug of readdirSync(base)) {
      const pasta = join(base, slug)
      try {
        const s = statSync(join(pasta, 'atividade.json'))
        if (!viva && agora - s.mtimeMs > JANELA_DO_BACKLOG_MS) continue
        // A registrada ainda não começou: não há fato, e o resumo do plano dela gastaria o redator à toa.
        if ((JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8')) as { estado?: unknown }).estado === 'registrada') continue
        r.push({ slug, pasta })
      } catch {
        // sem atividade.json: não é atividade
      }
    }
  }
  return r
}

/** Uma volta em todas. Erro numa atividade não para as outras. */
export async function atualizarDiarios(raiz: string, redator: Redator | null): Promise<number> {
  let total = 0
  for (const { slug, pasta } of atividadesDoDiario(raiz)) {
    try {
      total += await atualizarDiario(raiz, slug, pasta, redator)
    } catch (err) {
      console.error(`[mikoshi-web] diário de ${slug} falhou`, err)
    }
  }
  return total
}
