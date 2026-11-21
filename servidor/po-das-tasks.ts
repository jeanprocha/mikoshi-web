// 21/11/2026: a PO das tasks em segundo plano. Quem escreve a SPEC (e quem chama o modelo) é o script da ponte
// `<raiz>/mikoshi-ponte/po-das-tasks.mjs`; a web só o DISPARA, uma rodada por vez, e nunca grava `task.json`.
//
// Contrato: `proxima --home <raiz>` roda no máximo uma task e devolve, na última linha do stdout, um JSON:
//   { ok: true, rodou: false, porque }  ou  { ok: true, rodou: true, apelido, id, resultado, custoUsd, duracaoMs }.

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { RodarTasks } from './tasks-do-azure.ts'

export const scriptDaPo = (raiz: string) => join(raiz, 'mikoshi-ponte', 'po-das-tasks.mjs')
/** A PO só roda com este arquivo: é o interruptor do dono, e a web não o cria nem o apaga. */
export const arquivoPoLigada = (raiz: string) => join(raiz, 'mikoshi-ponte', 'po-das-tasks.ligada')

/** Mesmo formato do comando das tasks (a resposta é o JSON da última linha). */
export type RodarPo = RodarTasks

/**
 * Igual ao `tasksDaPonte`, com o tempo limite de uma rodada inteira: a PO lê a task, chama o modelo e grava, o que leva minutos
 * (o do comando das tasks, 30 s, mataria a rodada no meio). `null` sem o script.
 */
export function poDaPonte(raiz: string, timeoutMs = 15 * 60_000): RodarPo | null {
  const script = scriptDaPo(raiz)
  if (!existsSync(script)) return null
  return (args) =>
    new Promise((fim) => {
      const filho = spawn(process.execPath, [script, ...args], { cwd: join(raiz, 'mikoshi-ponte'), stdio: ['ignore', 'pipe', 'ignore'] })
      let saida = ''
      let estourou = false
      const relogio = setTimeout(() => {
        estourou = true
        filho.kill('SIGTERM')
      }, timeoutMs)
      filho.stdout.on('data', (d: Buffer) => (saida += d.toString('utf8')))
      filho.on('error', () => {
        clearTimeout(relogio)
        fim({ ok: false, erro: 'não consegui rodar a PO das tasks' })
      })
      filho.on('close', (codigo) => {
        clearTimeout(relogio)
        if (estourou) return fim({ ok: false, erro: 'a PO das tasks demorou demais' })
        const linha = saida.split('\n').map((l) => l.trim()).filter(Boolean).pop()
        try {
          const r = JSON.parse(linha ?? '') as Record<string, unknown>
          if (r && typeof r === 'object' && typeof r.ok === 'boolean') {
            const { erro, ...resto } = r
            return fim({ ...resto, ok: r.ok && codigo === 0, ...(typeof erro === 'string' ? { erro } : {}) })
          }
        } catch {
          // cai na mensagem abaixo
        }
        fim({ ok: false, erro: `a PO das tasks não devolveu um JSON (saiu com ${codigo ?? 'sinal'})` })
      })
    })
}

/**
 * Um tique da fila: chama `proxima` se a PO está ligada. Devolve a linha de log (ou `null` quando não há o que dizer). Quem chama
 * guarda a sobreposição, porque a rodada dura mais que o intervalo. Separada do `http.ts` para o teste não subir servidor.
 */
export async function tiqueDaPo(raiz: string, rodar: RodarPo | null, ultimaFalha: { msg: string | null }): Promise<string | null> {
  if (!rodar || !existsSync(arquivoPoLigada(raiz))) return null
  let r: Awaited<ReturnType<RodarPo>>
  try {
    r = await rodar(['proxima', '--home', raiz])
  } catch (err) {
    r = { ok: false, erro: err instanceof Error ? err.message : String(err) }
  }
  if (!r.ok) {
    // Só uma vez por mensagem: a PO falha igual a cada 2 minutos e encheria o log.
    const msg = typeof r.erro === 'string' && r.erro ? r.erro : 'a PO das tasks falhou sem mensagem'
    if (ultimaFalha.msg === msg) return null
    ultimaFalha.msg = msg
    return `[mikoshi-web] PO das tasks: ${msg}`
  }
  ultimaFalha.msg = null
  if (r.rodou !== true) return null
  // A API recusou a sessão: não é resultado da task, é a fila que parou. A ponte pausa sozinha, então esta linha sai uma vez por pausa.
  if (r.resultado === 'sem-modelo') return `[mikoshi-web] PO das tasks parada: ${typeof r.detalhe === 'string' && r.detalhe ? r.detalhe : 'a API recusou a sessão'}`
  const custo = typeof r.custoUsd === 'number' ? r.custoUsd.toFixed(2) : '?'
  return `[mikoshi-web] PO das tasks (${String(r.apelido ?? '?')} ${String(r.id ?? '?')}): ${String(r.resultado ?? '?')}, US$ ${custo}`
}
