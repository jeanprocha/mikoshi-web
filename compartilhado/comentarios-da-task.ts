// 22/11/2026: os comentários da task lidos em RODADAS de pergunta e resposta. A PO pergunta num comentário só ("Perguntas para o
// dono:" e uma linha numerada por pergunta) e o dono responde em outro ("N. pergunta — Resposta: …"); a tela mostrava os dois como
// blocos de texto corrido, e o dono pediu cada pergunta tratada sozinha. Aqui o par vira uma lista de perguntas, cada uma com a sua
// resposta. O que não tem essa forma continua comentário comum, na ordem do relógio.

import { opcoesDoTexto } from './opcoes-no-texto.ts'
import { COMECO_DAS_PERGUNTAS } from './tasks.ts'

export type PerguntaDaRodada = {
  n: number
  texto: string
  opcoes: string[]
  recomendacao?: string
  /** `undefined`: ninguém respondeu neste formato. `null`: o dono deixou a cargo da PO. Texto: a resposta. */
  resposta?: string | null
}

export type ItemDosComentarios<T> = { tipo: 'comentario'; c: T } | { tipo: 'rodada'; perguntou: T; respondeu: T | null; perguntas: PerguntaDaRodada[] }

/**
 * As entradas "1. …", "2. …" de um texto: só conta a linha cujo número é o próximo da sequência (e que `abre` aceita); as outras
 * continuam a entrada anterior.
 */
function entradasNumeradas(texto: string, abre: (resto: string) => boolean = () => true): string[] | null {
  const saida: string[] = []
  for (const linha of texto.replace(/\r\n?/gu, '\n').split('\n')) {
    const m = /^\s*(\d+)\.\s+(.*)$/u.exec(linha)
    if (m && Number(m[1]) === saida.length + 1 && abre(m[2]!)) saida.push(m[2]!)
    else if (saida.length === 0) {
      if (linha.trim()) return null
    } else saida[saida.length - 1] += `\n${linha}`
  }
  return saida.length > 0 ? saida.map((s) => s.trim()) : null
}

/** As perguntas de um comentário da PO ("Perguntas para o dono:" e a lista), ou `null` quando o comentário não é esse. */
export function perguntasDoComentario(texto: string): string[] | null {
  const t = texto.trimStart()
  return t.startsWith(COMECO_DAS_PERGUNTAS) ? entradasNumeradas(t.slice(COMECO_DAS_PERGUNTAS.length)) : null
}

const SEM_RESPOSTA = ' — Sem resposta: decida você.'
const RESPOSTA = ' — Resposta: '

/** As respostas de um comentário escrito pelo cartão da PO (`respostaDasPerguntasDaPo`), ou `null` quando alguma linha foge do formato. */
export function respostasDoComentario(texto: string): { pergunta: string; resposta: string | null }[] | null {
  // A pergunta vai sempre numa linha só, com a marca da resposta nela: a linha numerada sem a marca é a continuação de uma resposta
  // de várias linhas (o dono escreveu uma lista), não outra pergunta.
  const entradas = entradasNumeradas(texto, (resto) => resto.includes(RESPOSTA) || resto.trimEnd().endsWith(SEM_RESPOSTA))
  if (!entradas) return null
  const saida: { pergunta: string; resposta: string | null }[] = []
  for (const e of entradas) {
    const i = e.indexOf(RESPOSTA)
    if (i >= 0) saida.push({ pergunta: e.slice(0, i).trim(), resposta: e.slice(i + RESPOSTA.length).trim() })
    else if (e.endsWith(SEM_RESPOSTA)) saida.push({ pergunta: e.slice(0, -SEM_RESPOSTA.length).trim(), resposta: null })
    else return null
  }
  return saida
}

const LIMITES = { maxOpcoes: 4, maxRotulo: 120, maxPorque: 200 }
const semPonto = (t: string) => t.trim().replace(/\.$/u, '').trim()

/**
 * A pergunta do comentário separada das sugestões que a PO escreveu junto. Duas formas: a de hoje, que a ponte monta
 * (" Opções: a | b. Recomendo: a."), e a das tasks antigas, com a lista na frase ("Opções: (a) …; (b) …. Recomendo (a).").
 */
export function perguntaComSugestoes(texto: string): { texto: string; opcoes: string[]; recomendacao?: string } {
  const antiga = opcoesDoTexto(texto, LIMITES)
  if (antiga) return { texto: antiga.texto, opcoes: antiga.opcoes.map((o) => o.rotulo), ...(antiga.recomendacao ? { recomendacao: antiga.recomendacao } : {}) }
  const iRec = texto.lastIndexOf(' Recomendo: ')
  const iOp = texto.lastIndexOf(' Opções: ')
  const temOpcoes = iOp >= 0 && (iRec < 0 || iRec > iOp)
  if (!temOpcoes && iRec < 0) return { texto: texto.trim(), opcoes: [] }
  const opcoes = temOpcoes
    ? semPonto(texto.slice(iOp + ' Opções: '.length, iRec < 0 ? texto.length : iRec))
        .split(' | ')
        .map((o) => o.trim())
        .filter(Boolean)
    : []
  const recomendacao = iRec >= 0 ? semPonto(texto.slice(iRec + ' Recomendo: '.length)) : ''
  return { texto: texto.slice(0, temOpcoes ? iOp : iRec).trim(), opcoes, ...(recomendacao ? { recomendacao } : {}) }
}

/**
 * Os comentários, em ordem, com cada comentário de perguntas da PO virando uma rodada. A resposta da rodada é o primeiro comentário
 * de outra pessoa, depois dele e antes da próxima rodada, que tem o formato do cartão e não responde mais perguntas do que há; esse
 * comentário entra na rodada e não aparece de novo.
 */
export function comentariosEmRodadas<T extends { por?: string; texto?: string }>(comentarios: T[]): ItemDosComentarios<T>[] {
  const lidas = comentarios.map((c) => (c.por === 'po' && c.texto ? perguntasDoComentario(c.texto) : null))
  const usados = new Set<number>()
  const saida: ItemDosComentarios<T>[] = []
  comentarios.forEach((c, i) => {
    if (usados.has(i)) return
    const perguntas = lidas[i]
    if (!perguntas) return void saida.push({ tipo: 'comentario', c })
    let respondeu: T | null = null
    let respostas: { pergunta: string; resposta: string | null }[] = []
    for (let j = i + 1; j < comentarios.length && !lidas[j]; j++) {
      const r = comentarios[j]!.por !== 'po' && comentarios[j]!.texto ? respostasDoComentario(comentarios[j]!.texto!) : null
      if (r && r.length <= perguntas.length) {
        respondeu = comentarios[j]!
        respostas = r
        usados.add(j)
        break
      }
    }
    saida.push({
      tipo: 'rodada',
      perguntou: c,
      respondeu,
      perguntas: perguntas.map((p, k) => ({ n: k + 1, ...perguntaComSugestoes(p), ...(respondeu ? { resposta: respostas[k]?.resposta ?? null } : {}) }))
    })
  })
  return saida
}
