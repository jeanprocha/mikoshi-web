// 02/11 (pedido do Jean): a conversa da atividade acompanha a atividade. A cada tique o servidor lê o histórico de cada
// atividade acompanhada, tira os fatos (compartilhado/avisos.ts: um ok pedido, uma pergunta, algo que deu errado, uma decisão,
// o andamento) e, quando é hora, grava UM aviso na fila da conversa (`entrada.jsonl`, com `origem: 'acompanhamento'`) — o
// Claude da atividade lê, avalia e responde com a ação recomendada. Ele não responde os cartões: diz ao Jean o que fazer.
//
// Só é acompanhada a conversa que tem `conversas/ca-<slug>/acompanhamento.json` (o estado do tique), gravado quando ela nasce
// com a atividade: as conversas de antes ficam como estavam. Quando a atividade sai de `atividades/` e não sobra nada a avisar,
// o estado ganha `encerrado` e o tique a esquece.

import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { type EstadoDoAcompanhamento, type Fato, fatoDaPergunta, fatosDasLinhas, fatosDoDetalhe, SEPARADOR_DA_ABERTURA, textoDaAnotacao, textoDoAviso, tique } from '../compartilhado/avisos.ts'
import { type AcaoDoChat, DEVOLVER, separarAcoes } from '../compartilhado/cartao.ts'
import { linhasDe } from '../compartilhado/linhas.ts'
import { ehGate, type Pergunta } from '../compartilhado/tipos.ts'
import { detalhe, lerAtividade } from './atividades.ts'
import { caminhos } from './config.ts'
import { arquivosDaConversa, type ExecutorSystemd, tirarAbertura, unidadeDaConversa } from './conversa.ts'
import { eventosDaAtividade, fonteDoHistorico } from './historico.ts'
import { paraConferirDoMerge } from './para-conferir.ts'
import { gravarResposta } from './respostas.ts'

export const ARQUIVO_DO_ACOMPANHAMENTO = 'acompanhamento.json'
export const ORIGEM_DO_AVISO = 'acompanhamento'

// 12/11: `cartaoAvisado` — o cartão que o último aviso levou ao chat. Se o Jean responde enquanto o chat ainda avalia, o turno é cortado.
type Estado = EstadoDoAcompanhamento & { encerrado?: boolean; cartaoAvisado?: { id: string; em: string } | null }

const arquivoDoEstado = (raiz: string, chave: string) => join(arquivosDaConversa(raiz, chave).base, ARQUIVO_DO_ACOMPANHAMENTO)

function lerEstado(raiz: string, chave: string): Estado | null {
  try {
    const e = JSON.parse(readFileSync(arquivoDoEstado(raiz, chave), 'utf8')) as Estado
    return typeof e.desde === 'string' && Array.isArray(e.vistos) && Array.isArray(e.pendentes) ? e : null
  } catch {
    return null
  }
}

function gravarEstado(raiz: string, chave: string, e: Estado) {
  writeFileSync(arquivoDoEstado(raiz, chave), JSON.stringify(e), 'utf8')
}

/** 12/11: o Jean pôs mensagem na fila da conversa depois de `desde` (aí o turno em curso pode ser a resposta a ele — não se corta). */
export function jeanEscreveuDepois(entrada: string, desde: string): boolean {
  try {
    return readFileSync(entrada, 'utf8')
      .split('\n')
      .filter(Boolean)
      .some((l) => {
        try {
          const x = JSON.parse(l) as { em?: string; origem?: string }
          return x.origem !== ORIGEM_DO_AVISO && typeof x.em === 'string' && x.em > desde
        } catch {
          return false
        }
      })
  } catch {
    return false
  }
}

/**
 * 12/11 (pedido do Jean): o cartão novo só aparece na tela junto com a recomendação do chat. Até lá ele fica retido: o servidor o
 * leva à conversa no aviso (o arquivo do cartão acorda o acompanhamento na hora) e a tela só o mostra quando o turno que leu esse
 * aviso termina. Conversa sem acompanhamento não segura nada; o chat que não responde em `ESPERA_MAXIMA_DO_CARTAO_MS` (fora do ar,
 * travado) também não: o cartão aparece sozinho, para o Jean nunca ficar sem ele.
 */
export const ESPERA_MAXIMA_DO_CARTAO_MS = 3 * 60_000

/** O que a retenção e a conferência leem do cartão aberto. */
export type CartaoDaConferencia = { id: string; em?: string; tipo?: string; conferencia?: Pergunta['conferencia'] }

export function cartaoRetido(raiz: string, slug: string, p: CartaoDaConferencia, agora = Date.now()): boolean {
  const chave = `ca-${slug}`
  const estado = lerEstado(raiz, chave)
  if (!estado || estado.encerrado) return false
  const nasceu = p.em ? Date.parse(p.em) : Number.NaN
  if (Number.isNaN(nasceu)) return false
  const transcrito = arquivosDaConversa(raiz, chave).jsonl
  // 14/11 (ponto 3, mudança 1): o chat devolveu o cartão na conferência — ele segue escondido até o tique gravar a devolução e a ponte
  // tirar o cartão (o Jean não vê um cartão que já voltou ao emissor).
  if (devolucaoDaConferencia(transcrito, p, agora)) return true
  if (agora - nasceu >= ESPERA_MAXIMA_DO_CARTAO_MS) return false
  return !turnoDoCartaoTerminou(transcrito, p.id)
}

/** Quanto do fim do transcrito ler: o aviso do cartão e o turno dele são as últimas linhas. */
const CAUDA_DO_TRANSCRITO = 256 * 1024

function caudaDoTranscrito(transcrito: string): string | null {
  try {
    const fd = openSync(transcrito, 'r')
    try {
      const tamanho = fstatSync(fd).size
      const ler = Math.min(tamanho, CAUDA_DO_TRANSCRITO)
      const buf = Buffer.alloc(ler)
      readSync(fd, buf, 0, ler, tamanho - ler)
      return buf.toString('utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}

/** As linhas do turno que leu o aviso do cartão `id` (do aviso ao `turno-fim`), e se ele terminou. `null` sem o aviso no transcrito. */
function turnoDoCartao(transcrito: string, id: string): { linhas: string[]; terminou: boolean } | null {
  const texto = caudaDoTranscrito(transcrito)
  if (texto === null) return null
  const marca = JSON.stringify(`Cartão aberto: id \`${id}\``).slice(1, -1)
  const linhas = texto.split('\n')
  let avisoEm = -1
  for (let i = linhas.length - 1; i >= 0; i--) {
    const l = linhas[i]!
    if (l.includes('"event":"texto"') && l.includes(marca)) {
      avisoEm = i
      break
    }
  }
  if (avisoEm < 0) return null
  const depois = linhas.slice(avisoEm + 1)
  const fim = depois.findIndex((l) => l.includes('"event":"turno-fim"'))
  return { linhas: fim < 0 ? depois : depois.slice(0, fim), terminou: fim >= 0 }
}

/**
 * No transcrito da conversa, o aviso que levou o cartão (`Cartão aberto: id \`<id>\``) já entrou e um turno terminou depois dele.
 * Conta a ordem do arquivo, não a hora: se o chat estava respondendo o Jean quando o cartão nasceu, o fim DESSE turno não libera.
 */
export function turnoDoCartaoTerminou(transcrito: string, id: string): boolean {
  return turnoDoCartao(transcrito, id)?.terminou === true
}

/** A última ação (`acao`) que o chat recomendou para o cartão `id` no turno que leu o aviso dele, já terminado. `null` sem ela. */
export function acaoDoChatNoCartao(transcrito: string, id: string): AcaoDoChat | null {
  const t = turnoDoCartao(transcrito, id)
  if (!t?.terminou) return null
  let ultima: AcaoDoChat | null = null
  for (const l of t.linhas) {
    if (!l.includes('"event":"texto"')) continue
    try {
      const e = JSON.parse(l) as { event?: string; texto?: unknown; ator?: unknown; subagente?: unknown }
      // A fala do chat: `ator: 'claude'` (ou sem ator, nas linhas antigas) e fora de subagente; o aviso e a mensagem do Jean têm
      // `ator: 'jean'`. Até 14/11 só valia sem ator, e a devolução da conferência nunca saiu (2ª atividade de teste da REIN).
      if (e.event !== 'texto' || (e.ator !== undefined && e.ator !== 'claude') || e.subagente || typeof e.texto !== 'string') continue
      for (const a of separarAcoes(e.texto).acoes) if (a.cartao === id) ultima = a
    } catch {
      // linha cortada no começo da cauda: ignora
    }
  }
  return ultima
}

/**
 * A conferência vale só enquanto o cartão está escondido: aos `ESPERA_MAXIMA_DO_CARTAO_MS` ele aparece ao Jean e não se tira mais da tela.
 * 15/11 (avaliação de 14/11, E6): era esta espera + 90 s, e um cartão já visível podia sumir; agora a recomendação de devolver vai ao Jean.
 */
export const JANELA_DA_CONFERENCIA_MS = ESPERA_MAXIMA_DO_CARTAO_MS

/**
 * 14/11 (ponto 3 da avaliação da semana, mudança 1; repositório mikoshi, docs/AVALIACAO-PONTO-3-CARTAO.md): o comentário com que o chat
 * devolve um ok em conferência — o cartão `pedir`, recente, cujo turno terminou recomendando "Devolver com comentário" com texto. `null`
 * em qualquer outro caso (aí o cartão vai ao Jean com a recomendação, como sempre).
 */
export function devolucaoDaConferencia(transcrito: string, p: CartaoDaConferencia, agora = Date.now()): string | null {
  if (p.conferencia !== 'pedir' || !ehGate(p.tipo)) return null
  const nasceu = p.em ? Date.parse(p.em) : Number.NaN
  if (Number.isNaN(nasceu) || agora - nasceu >= JANELA_DA_CONFERENCIA_MS) return null
  const a = acaoDoChatNoCartao(transcrito, p.id)
  return a && a.resposta === DEVOLVER && a.comentario.trim() ? a.comentario.trim() : null
}

/** Liga o acompanhamento da conversa `ca-<slug>` a partir de agora (o que aconteceu antes não é notícia). Chamado quando ela nasce. */
export function ligarAcompanhamento(raiz: string, slug: string, agora = new Date()) {
  const chave = `ca-${slug}`
  mkdirSync(arquivosDaConversa(raiz, chave).base, { recursive: true })
  if (!lerEstado(raiz, chave)) gravarEstado(raiz, chave, { desde: agora.toISOString(), vistos: [], pendentes: [], ultimoEnvio: null })
}

/** O acompanhamento ainda tem o que fazer nesta conversa (a varredura não a para enquanto for assim). */
export function acompanhamentoAberto(raiz: string, chave: string): boolean {
  const e = lerEstado(raiz, chave)
  return !!e && !e.encerrado
}

/** Os fatos das linhas, guardados pela marca do arquivo de histórico: reler o jsonl do projeto a cada tique, só quando ele cresceu. */
const cache = new Map<string, { marca: string; fatos: Fato[] }>()

function fatosDaAtividade(raiz: string, slug: string, desde: string, pasta: string | null): { fatos: Fato[]; viva: boolean } | null {
  const fonte = fonteDoHistorico(raiz, slug)
  if (!fonte) return null
  let marca = fonte.arquivo
  try {
    const s = statSync(fonte.arquivo)
    marca = `${fonte.arquivo}:${s.size}:${s.mtimeMs}`
  } catch {
    // sem arquivo ainda: nenhum fato
  }
  const guardado = cache.get(slug)
  if (guardado && guardado.marca === marca) return { fatos: guardado.fatos, viva: fonte.vivo }
  const t = eventosDaAtividade(raiz, slug)
  const fases = pasta ? (lerAtividade(pasta)?.fases ?? []) : []
  const fatos = fatosDasLinhas(linhasDe(t?.eventos ?? [], new Map(fases.map((f) => [f.numero, f.nome]))), desde)
  cache.set(slug, { marca, fatos })
  return { fatos, viva: fonte.vivo }
}

/**
 * Um tique em todas as conversas acompanhadas. Devolve as chaves que receberam aviso. Sem executor (fora da VPS) não faz nada:
 * o aviso ficaria na fila sem ninguém para lê-lo.
 */
export async function acompanharAtividades(raiz: string, executor: ExecutorSystemd | null, agora = () => new Date()): Promise<string[]> {
  if (!executor) return []
  const pasta = join(raiz, 'mikoshi-ponte', 'conversas')
  if (!existsSync(pasta)) return []
  const chaves = readdirSync(pasta).filter((n) => n.startsWith('ca-') && acompanhamentoAberto(raiz, n))
  if (!chaves.length) return []

  const avisadas: string[] = []
  for (const chave of chaves) {
    const slug = chave.slice(3)
    const estado = lerEstado(raiz, chave)!
    const ondeMora = [join(raiz, 'atividades', slug), join(raiz, 'backlog', slug)].find((p) => existsSync(join(p, 'atividade.json'))) ?? null
    const lido = ondeMora ? fatosDaAtividade(raiz, slug, estado.desde, ondeMora) : null
    if (!lido) {
      // A atividade sumiu (apagada à mão): nada mais a acompanhar.
      gravarEstado(raiz, chave, { ...estado, encerrado: true })
      continue
    }
    // C2: o veredito da QA, as fases acrescentadas e a triagem vêm dos arquivos da atividade; a pergunta aberta também.
    const d = detalhe(raiz, slug)
    const pergunta = lido.viva ? (d?.pergunta ?? null) : null
    const fatos = [...lido.fatos, ...(d ? fatosDoDetalhe({ fases: d.atividade.fases, qa: d.qa, triagem: d.triagem }, estado.desde) : []), ...(pergunta ? [fatoDaPergunta(pergunta, pergunta.tipo === 'gate-merge' ? paraConferirDoMerge(ondeMora) : null)] : [])]
    const r = tique(estado, fatos, pergunta?.id ?? null, agora())
    const arq = arquivosDaConversa(raiz, chave)
    // 14/11 (ponto 3, mudança 1): o chat devolveu o ok em conferência — a devolução vai ao emissor sem o Jean ver (a ponte a marca como do
    // chat pelo `respondidoPor`). Só com a sessão viva (alguém espera o arquivo) e sem resposta já esperando.
    if (pergunta && d?.atividade.apelido) {
      const devolucao = devolucaoDaConferencia(arq.jsonl, pergunta, agora().getTime())
      const arquivo = join(caminhos(raiz).sessoes, `arq-${d.atividade.apelido}.resposta.json`)
      if (devolucao && !existsSync(arquivo)) {
        gravarResposta(arquivo, { id: pergunta.id, texto: devolucao, aprovado: false, respondidoPor: 'chat' })
        avisadas.push(chave)
      }
    }
    // 12/11 (7.7a da REIN): o aviso do cartão de merge abriu um turno de 125 s e US$ 0,85; o Jean aprovou 50 s depois e o chat seguiu
    // lendo até concluir que "este cartão não pede mais nada". Cartão respondido com o turno dele ainda aberto: corta o turno — só se
    // nada do Jean entrou na fila depois do aviso (o turno pode já ser a resposta a uma mensagem dele).
    let cartaoAvisado = estado.cartaoAvisado ?? null
    if (cartaoAvisado && pergunta?.id !== cartaoAvisado.id) {
      if (!jeanEscreveuDepois(arq.entrada, cartaoAvisado.em)) {
        mkdirSync(dirname(arq.interromper), { recursive: true })
        writeFileSync(arq.interromper, '', 'utf8')
      }
      cartaoAvisado = null
    }
    if (r.enviar) {
      // 06/11 (lote B): o primeiro aviso leva o contexto da atividade junto — a abertura não abre turno própria.
      const abertura = tirarAbertura(raiz, chave)
      const texto = textoDoAviso(r.enviar.fatos, r.enviar.anotados) + (abertura ? `${SEPARADOR_DA_ABERTURA}${abertura.texto}` : '')
      appendFileSync(arq.entrada, JSON.stringify({ em: agora().toISOString(), texto, origem: ORIGEM_DO_AVISO, ...(abertura?.contexto ? { contexto: abertura.contexto } : {}) }) + '\n', 'utf8')
      if (pergunta?.id) cartaoAvisado = { id: pergunta.id, em: agora().toISOString() }
      if (!(await executor('is-active', unidadeDaConversa(chave)))) await executor('start', unidadeDaConversa(chave))
      avisadas.push(chave)
    }
    // C3: nada pede avaliação — a anotação vai direto ao transcrito da conversa (uma linha de sistema que a tela mostra), sem
    // passar pela fila: o modelo não acorda. Uma linha por append, como a ponte escreve (O_APPEND não intercala linhas).
    if (r.anotar) {
      mkdirSync(dirname(arq.jsonl), { recursive: true })
      appendFileSync(arq.jsonl, JSON.stringify({ em: agora().toISOString(), event: 'anotacao', origem: ORIGEM_DO_AVISO, texto: textoDaAnotacao(r.anotar) }) + '\n', 'utf8')
      avisadas.push(chave)
    }
    // Fechada e sem nada na fila: o último aviso (a conclusão) já saiu.
    gravarEstado(raiz, chave, { ...r.estado, cartaoAvisado, ...(!lido.viva && !r.estado.pendentes.length ? { encerrado: true } : {}) })
  }
  return avisadas
}
