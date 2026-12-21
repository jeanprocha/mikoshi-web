// O card do Azure que uma atividade trata, gravado na casca dela (`atividade.json`, campo `card`). Fica em módulo à parte (só `node:fs`):
// `projetos.ts` precisa dele e `tasks-do-azure.ts` já importa `projetos.ts`.

import { existsSync } from 'node:fs'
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
