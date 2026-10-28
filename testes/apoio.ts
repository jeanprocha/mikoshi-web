import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after } from 'node:test'
import type { Config } from '../servidor/config.ts'
import { criarServidor } from '../servidor/http.ts'

export const LAB = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
export const DEMO = 'demo-2026-10-16-renomear-uma-tarefa'
export const DKT = 'dkt-2026-10-15-exemplo-registrado-sem-fases'
export const VENCIDAS = 'laboratorio-2026-09-15-tarefas-vencidas-na-listagem'
export const RENOMEAR = 'laboratorio-2026-09-14-renomear-uma-tarefa'
export const ETIQUETAS = 'laboratorio-2026-09-15-etiquetas-nas-tarefas-2'
// G.29: as vivas dos agentes (scripts/montar-vivas.mjs): a QA com o veredito reprovado, o techlead com a triagem aberta,
// o fechamento com as pendências, e a atividade registrada que uma dessas pendências virou.
export const EM_QA = 'ctrle2-2026-10-27-renomear-uma-tarefa'
export const EM_TRIAGEM = 'vps-teste-2026-10-27-etiquetas-nas-tarefas'
export const EM_FECHAMENTO = 'rein-2026-10-27-tarefas-vencidas-na-listagem'
export const DA_PENDENCIA = 'rein-2026-10-27-readme-vencidas-e-todas'
// G30: a viva `vps-teste` (a mesma da triagem) é uma rodada de teste: tem `teste` no atividade.json, o dublê e o evento `duble` no histórico.
export const EM_TESTE = EM_TRIAGEM
export const REFERENCIA = 'rein-pendencia-na-os'

/** Cópia descartável das fixtures: cada arquivo de teste pode mexer na sua. */
export function raizTemporaria(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mikoshi-web-'))
  cpSync('fixtures/raiz', dir, { recursive: true })
  after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/**
 * `extra`: o que um teste quer mudar na configuração. Por padrão as referências e a régua são as das fixtures (G30,
 * `fixtures/referencias` e `fixtures/regua`), só de leitura; o teste que escreve numa delas passa a sua cópia.
 */
export async function subirServidor(raiz: string, extra: Partial<Config> = {}): Promise<string> {
  const cfg: Config = { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null, referencias: resolve('fixtures/referencias'), regua: resolve('fixtures/regua'), ...extra }
  const s = criarServidor(cfg, { intervaloMs: 100, pingMs: 60000 })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}

export type MensagemSse = { evento: string; id: string | null; dados: any }

/** Cliente SSE mínimo para teste: guarda as mensagens e espera por uma que satisfaça a condição. */
export async function abrirSse(url: string, cabecalhos: Record<string, string> = {}) {
  const controle = new AbortController()
  const resp = await fetch(url, { headers: cabecalhos, signal: controle.signal })
  const mensagens: MensagemSse[] = []
  let esperando: Array<{ cond: (m: MensagemSse) => boolean; ok: (m: MensagemSse) => void }> = []
  const leitor = resp.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  ;(async () => {
    try {
      for (;;) {
        const { value, done } = await leitor.read()
        if (done) return
        buffer += value
        let i: number
        while ((i = buffer.indexOf('\n\n')) !== -1) {
          const bloco = buffer.slice(0, i)
          buffer = buffer.slice(i + 2)
          let evento = 'message'
          let id: string | null = null
          const dados: string[] = []
          for (const l of bloco.split('\n')) {
            if (l.startsWith('event: ')) evento = l.slice(7)
            else if (l.startsWith('id: ')) id = l.slice(4)
            else if (l.startsWith('data: ')) dados.push(l.slice(6))
          }
          if (!dados.length) continue
          const m = { evento, id, dados: JSON.parse(dados.join('\n')) }
          mensagens.push(m)
          esperando = esperando.filter((w) => (w.cond(m) ? (w.ok(m), false) : true))
        }
      }
    } catch {
      // abortado
    }
  })()
  after(() => controle.abort())
  return {
    status: resp.status,
    mensagens,
    esperar(cond: (m: MensagemSse) => boolean, ms = 3000): Promise<MensagemSse> {
      const ja = mensagens.find(cond)
      if (ja) return Promise.resolve(ja)
      return new Promise((ok, falha) => {
        const t = setTimeout(() => falha(new Error(`SSE: nada em ${ms} ms`)), ms)
        esperando.push({ cond, ok: (m) => (clearTimeout(t), ok(m)) })
      })
    },
    fechar: () => controle.abort()
  }
}

export const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
