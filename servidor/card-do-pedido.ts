// O card do Azure que uma atividade trata, gravado na casca dela (`atividade.json`, campo `card`). Fica em módulo à parte (só `node:fs`):
// `projetos.ts` precisa dele e `tasks-do-azure.ts` já importa `projetos.ts`.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** A pasta (dentro de `tasks/<apelido>/`) dos retratos dos cards que não são task. */
export const PASTA_DA_REFERENCIA = 'referencia-do-azure'

/** O `card` do corpo: ausente ou `null` vale "sem card"; só inteiro de 3 a 9 dígitos é valor (qualquer outro é erro do cliente). */
export function cardDoCorpo(dados: Record<string, unknown>): { ok: true; card: number | null } | { ok: false; mensagem: string } {
  const c = dados.card
  if (c === undefined || c === null) return { ok: true, card: null }
  if (typeof c === 'number' && Number.isInteger(c) && c >= 100 && c <= 999_999_999) return { ok: true, card: c }
  return { ok: false, mensagem: 'O campo "card" é o número do card do Azure: um inteiro de 3 a 9 dígitos.' }
}

/** Há retrato desse card no disco do projeto: o de referência ou o da task de antes de 02/12. */
export const temRetratoDoCard = (raiz: string, apelido: string, n: number) =>
  existsSync(join(raiz, 'tasks', apelido, PASTA_DA_REFERENCIA, `${n}.md`)) || existsSync(join(raiz, 'tasks', apelido, String(n), 'azure.md'))

/**
 * Quando o corpo não traz `card`: acha-o na primeira linha do pedido (o título), um número de 5 a 9 dígitos depois de `task`, `tasks`,
 * `tarefa`, `card` ou `#`. Só vale o que tem retrato em disco (um número qualquer do título não é card), e só se for UM: com dois, a
 * plataforma não adivinha.
 */
export function cardDoTitulo(raiz: string, apelido: string, pedido: string): number | null {
  const titulo = pedido.trim().split('\n')[0] ?? ''
  const achados = new Set<number>()
  for (const m of titulo.matchAll(/(?:\b(?:tasks?|tarefa|card)\b[\s:]*#?\s*|#\s*)(\d{5,9})(?!\d)/gi)) {
    const n = Number(m[1])
    if (temRetratoDoCard(raiz, apelido, n)) achados.add(n)
  }
  return achados.size === 1 ? [...achados][0]! : null
}

/** O mesmo critério do corpo (`cardDoCorpo`) para um número que já está gravado num `atividade.json`. */
const ehCardValido = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 100 && n <= 999_999_999

/**
 * O card de uma atividade `registrada` que vai começar (22/12/2026). A registrada de uma pendência nasce do card da atividade onde o achado apareceu (a ponte o
 * copia ao registrá-la); a de antes dessa regra não o tem, e abria sem o card e sem as decisões do time. Ordem: o campo `card` dela; o da atividade de ORIGEM
 * (`origem.slug`, viva ou já no backlog); só então o número no título (`cardDoTitulo`, que exige o retrato em disco). Sem nenhum dos três: `null`, e nada se inventa.
 */
export function cardDaRegistrada(raiz: string, apelido: string, registrada: Record<string, unknown>, titulo: string, pastas: { atividades: string; backlog: string }): number | null {
  if (ehCardValido(registrada.card)) return registrada.card
  const origem = registrada.origem && typeof registrada.origem === 'object' ? (registrada.origem as Record<string, unknown>).slug : undefined
  // O slug vem de um arquivo: só nome de pasta, nunca um caminho.
  if (typeof origem === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(origem) && !origem.includes('..')) {
    for (const pasta of [pastas.atividades, pastas.backlog]) {
      try {
        const a: unknown = JSON.parse(readFileSync(join(pasta, origem, 'atividade.json'), 'utf8'))
        const card = a && typeof a === 'object' ? (a as Record<string, unknown>).card : undefined
        if (ehCardValido(card)) return card
      } catch {
        // origem sem pasta ou sem atividade.json legível: segue para o título
      }
    }
  }
  return cardDoTitulo(raiz, apelido, titulo)
}
