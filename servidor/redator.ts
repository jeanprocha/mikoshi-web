// 06/11 (S3 de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md, repositório mikoshi): o redator do diário. Quem chama o modelo é o
// script da ponte (`~/mikoshi-ponte/redator.mjs`, Agent SDK, um turno, sem ferramentas), como o uso do plano: aqui só se manda
// o lote pelo stdin e se lê a resposta. Sem o script (fora da VPS) ou com erro, devolve nada — o diário fica com o título de
// regra, que já é legível; o redator só melhora.

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export type ItemDoRedator = { id: string; tipo: 'fato' | 'fase'; texto: string }
export type Redator = (itens: readonly ItemDoRedator[]) => Promise<Record<string, string>>

export const scriptDoRedator = (raiz: string) => join(raiz, 'mikoshi-ponte', 'redator.mjs')

/**
 * 15/11 (avaliação de 14/11, item G-redator): o redator exagerava ou invertia. Um achado [endurece] virou "não bloqueia a entrega
 * agora" (a Arquiteta abriu a fase 3 por causa dele) e "publicação NÃO PROVADA" virou "não funciona". A regra vai junto de cada
 * item de risco (achado, alarme, triagem): as INSTRUCOES do script da ponte (ponte/redator.mjs, repositório mikoshi) levam a mesma.
 */
export const REGRA_DE_GRAVIDADE =
  '[Regra: não julgue gravidade nem consequência que o texto não diz; [bloqueia], [corrige], [endurece] e [nit] são nomes de nível, não querem dizer "não bloqueia" nem "bloqueia"; ' +
  '"não provado" não é "não funciona"; se o texto traz a decisão da Arquiteta (fase acrescentada, pendência), diga a decisão; na dúvida, repita o fato do título.]'

/** Até quantos itens vão numa chamada. */
export const LOTE_DO_REDATOR = 30

/** O redator de verdade: roda o script da ponte com o lote no stdin. `null` sem o script. */
export function redatorDaPonte(raiz: string, timeoutMs = 120_000): Redator | null {
  const script = scriptDoRedator(raiz)
  if (!existsSync(script)) return null
  return (itens) =>
    new Promise((ok) => {
      if (!itens.length) return ok({})
      const filho = spawn(process.execPath, [script], { cwd: join(raiz, 'mikoshi-ponte'), stdio: ['pipe', 'pipe', 'ignore'] })
      let saida = ''
      const relogio = setTimeout(() => filho.kill('SIGTERM'), timeoutMs)
      filho.stdout.on('data', (d: Buffer) => (saida += d.toString('utf8')))
      filho.on('error', () => {
        clearTimeout(relogio)
        ok({})
      })
      filho.on('close', () => {
        clearTimeout(relogio)
        try {
          const r = JSON.parse(saida) as { ok?: boolean; frases?: Record<string, unknown>; custoUsd?: number }
          if (!r.ok || !r.frases) return ok({})
          if (typeof r.custoUsd === 'number') console.log(`[mikoshi-web] redator: ${itens.length} itens, US$ ${r.custoUsd.toFixed(4)}`)
          ok(Object.fromEntries(Object.entries(r.frases).filter((e): e is [string, string] => typeof e[1] === 'string')))
        } catch {
          ok({})
        }
      })
      filho.stdin.end(JSON.stringify({ itens }))
    })
}
