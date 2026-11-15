// 15/11 (avaliação de 14/11, item E2; repositório mikoshi, docs/AVALIACAO-FABLE-3-ATIVIDADES-1411.md, foco 2): no ok do merge o chat
// aprovou um REVIEW.md sem veredito e um "passou" que citava prova com passo falho. O que a web mede sozinha na pasta da atividade
// (`~/atividades/<slug>`) vai no aviso, na seção "Para conferir": o chat não precisa abrir três arquivos para descobrir o que um
// `grep` já diz, e a lista de leituras dele (regra no prompt, `ponte/conversa-projeto.mjs`) passa a ser a conferência do resto.
// Só mede; quem decide é o chat e, depois, o Jean. Qualquer arquivo ilegível vira "não consegui ler", nunca erro.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const ler = (arq: string): string | null => {
  try {
    return readFileSync(arq, 'utf8')
  } catch {
    return null
  }
}

/** O REVIEW.md tem a seção/linha "Veredito" com texto depois dela? Sem ela o review não valeu (o revisor não chegou a concluir). */
export function reviewSemVeredito(pasta: string): string | null {
  const t = ler(join(pasta, 'REVIEW.md'))
  if (t === null) return 'REVIEW.md não existe na pasta da atividade.'
  const linhas = t.split('\n')
  const i = linhas.findIndex((l) => /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*veredito\b/i.test(l))
  if (i < 0) return 'REVIEW.md sem a linha "Veredito": o review não valeu.'
  // O título "## Veredito do revisor" sozinho, sem nada depois, também é review sem veredito.
  const resto = linhas.slice(i + 1)
  const proximoTitulo = resto.findIndex((l) => /^#{1,6}\s/.test(l))
  const depois = (proximoTitulo < 0 ? resto : resto.slice(0, proximoTitulo)).join('\n').trim()
  const naMesmaLinha = linhas[i]!.replace(/^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*veredito[^:\n]*:?/i, '').trim()
  return depois || naMesmaLinha ? null : 'REVIEW.md tem o título "Veredito" mas nada escrito depois dele.'
}

/** As notas da QA (`fases/achados.jsonl`, origem qa) sem destino ou com destino `superada:rodada-N`. */
export function notasDaQaSemDestino(pasta: string): string[] {
  const t = ler(join(pasta, 'fases', 'achados.jsonl'))
  if (!t) return []
  const r: string[] = []
  for (const l of t.split('\n')) {
    if (!l.trim()) continue
    try {
      const a = JSON.parse(l) as { id?: unknown; origem?: unknown; nivel?: unknown; oQue?: unknown; destino?: unknown }
      if (a.origem !== 'qa' || typeof a.id !== 'string') continue
      const destino = typeof a.destino === 'string' ? a.destino : null
      if (destino !== null && !destino.startsWith('superada')) continue
      const oQue = typeof a.oQue === 'string' ? a.oQue.replace(/\s+/g, ' ').slice(0, 100) : ''
      r.push(`${a.id} [${typeof a.nivel === 'string' ? a.nivel : '?'}] ${destino ?? 'sem destino'}: ${oQue}`)
    } catch {
      // linha do revisor de fundo ou cortada: não é nota da QA
    }
  }
  return r
}

/** Onde mora a pasta de uma prova que o `qa.json` cita ("tela-…", "provas/tela-…", "rodada 1: tela-…"). */
function pastaDaProva(pasta: string, prova: string): string | null {
  const nome = prova.replace(/^rodada \d+:\s*/i, '').trim().split(/\s+/)[0] ?? ''
  if (!nome) return null
  const limpo = nome.replace(/[\\/]+$/, '')
  for (const c of [join(pasta, limpo), join(pasta, 'provas', limpo), join(pasta, 'provas', basename(limpo))]) if (existsSync(join(c, 'resumo.md'))) return c
  return null
}

/** Critérios "passou" cuja prova tem um passo (ou a prova inteira) "FALHOU" no `resumo.md`. */
export function passouComProvaQueFalhou(pasta: string): string[] {
  const qa = (() => {
    const t = ler(join(pasta, 'qa.json'))
    try {
      return t ? (JSON.parse(t) as { criterios?: Array<{ id?: unknown; resultado?: unknown; prova?: unknown }> }) : null
    } catch {
      return null
    }
  })()
  const r: string[] = []
  for (const c of qa?.criterios ?? []) {
    if (c.resultado !== 'passou' || typeof c.id !== 'string' || typeof c.prova !== 'string') continue
    const dir = pastaDaProva(pasta, c.prova)
    const resumo = dir ? ler(join(dir, 'resumo.md')) : null
    if (resumo === null) continue
    const falhas = resumo.split('\n').filter((l) => /\bFALHOU\b/.test(l))
    if (falhas.length) r.push(`${c.id} cita ${basename(dir!)}: "${falhas[0]!.trim().slice(0, 120)}"${falhas.length > 1 ? ` (+${falhas.length - 1})` : ''}`)
  }
  return r
}

/**
 * A seção "Para conferir" do aviso do ok do merge: sempre as três medidas, com o resultado ("nenhum" também é informação — diz ao chat que a
 * web já olhou). `null` quando a pasta da atividade não existe (nada a medir).
 */
export function paraConferirDoMerge(pasta: string | null): string | null {
  if (!pasta || !existsSync(pasta)) return null
  const review = reviewSemVeredito(pasta)
  const notas = notasDaQaSemDestino(pasta)
  const provas = passouComProvaQueFalhou(pasta)
  return [
    'Para conferir (medido pela web na pasta da atividade; é ponto de partida, não substitui a sua leitura):',
    `- Review: ${review ?? 'o REVIEW.md tem o veredito.'}`,
    `- Notas da QA sem destino ou "superada": ${notas.length ? notas.join(' | ') : 'nenhuma.'}`,
    `- Critério "passou" com prova que tem "FALHOU" no resumo.md: ${provas.length ? provas.join(' | ') : 'nenhum.'}`
  ].join('\n')
}
