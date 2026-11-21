import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { poDaPonte, type RodarPo, tiqueDaPo } from '../servidor/po-das-tasks.ts'
import { esperar, raizTemporaria } from './apoio.ts'

// A fila da PO das tasks (21/11): o tique da web só dispara `proxima`; quem decide e escreve é o script da ponte.

const ligar = (raiz: string) => {
  mkdirSync(join(raiz, 'mikoshi-ponte'), { recursive: true })
  writeFileSync(join(raiz, 'mikoshi-ponte', 'po-das-tasks.ligada'), '')
}

async function comTique(raiz: string, rodar: RodarPo | null, ms = 20) {
  const linhas: string[] = []
  const original = console.log
  console.log = (...a: unknown[]) => void linhas.push(a.join(' '))
  const s = criarServidor(
    { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null },
    { intervaloMs: 100, pingMs: 60000, despachoMs: 0, varreduraMs: 0, vpnConferenciaMs: 0, tasksAzureMs: 0, systemd: null, terminal: null, checarSessao: async () => false, rodarPo: () => rodar, poDasTasksMs: ms }
  )
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  const parar = () => {
    console.log = original
    s.closeAllConnections()
    s.close()
  }
  after(parar)
  return { linhas, parar, porta: (s.address() as AddressInfo).port }
}

test('tique: sem o arquivo ligada não chama a PO', async () => {
  const raiz = raizTemporaria()
  const chamadas: string[][] = []
  const t = await comTique(raiz, async (args) => (chamadas.push(args), { ok: true, rodou: false, porque: 'x' }))
  await esperar(120)
  t.parar()
  assert.equal(chamadas.length, 0)
})

test('tique: ligada, chama `proxima --home <raiz>`; rodou: false não loga; rodou: true loga o resultado e o custo com 2 casas', async () => {
  const raiz = raizTemporaria()
  ligar(raiz)
  const chamadas: string[][] = []
  let n = 0
  const t = await comTique(raiz, async (args) => {
    chamadas.push(args)
    n++
    return n === 1 ? { ok: true, rodou: false, porque: 'fila vazia' } : n === 2 ? { ok: true, rodou: true, apelido: 'rein', id: '22276.6', resultado: 'perguntas', custoUsd: 0.3, duracaoMs: 84000 } : { ok: true, rodou: false, porque: 'fila vazia' }
  })
  await esperar(250)
  t.parar()
  assert.ok(chamadas.length >= 3)
  assert.deepEqual(chamadas[0], ['proxima', '--home', raiz])
  assert.deepEqual(t.linhas, ['[mikoshi-web] PO das tasks (rein 22276.6): perguntas, US$ 0.30'])
})

test('tique: a API recusou a sessão (sem-modelo): o log diz que a fila parou e por quê, sem tratar como resultado da task', async () => {
  const raiz = raizTemporaria()
  ligar(raiz)
  let n = 0
  const t = await comTique(raiz, async () => {
    n++
    return n === 1
      ? { ok: true, rodou: true, apelido: 'rein', id: 'T1', resultado: 'sem-modelo', custoUsd: 0, duracaoMs: 1300, detalhe: 'o login do Claude Code expirou ou não existe (authentication_failed)', pausaAte: '2026-11-21T23:57:00.000Z' }
      : { ok: true, rodou: false, porque: 'pausada até 2026-11-21T23:57:00.000Z: o login do Claude Code expirou ou não existe' }
  })
  await esperar(200)
  t.parar()
  assert.ok(n >= 3, 'os tiques seguintes caem na pausa')
  assert.deepEqual(t.linhas, ['[mikoshi-web] PO das tasks parada: o login do Claude Code expirou ou não existe (authentication_failed)'])
})

test('tique: uma rodada lenta não é sobreposta pela seguinte', async () => {
  const raiz = raizTemporaria()
  ligar(raiz)
  let simultaneas = 0
  let maximo = 0
  let total = 0
  const t = await comTique(raiz, async () => {
    total++
    simultaneas++
    maximo = Math.max(maximo, simultaneas)
    await esperar(150)
    simultaneas--
    return { ok: true, rodou: false, porque: 'fila vazia' }
  })
  await esperar(400)
  t.parar()
  assert.equal(maximo, 1, 'o intervalo (20 ms) é bem menor que a rodada (150 ms)')
  assert.ok(total >= 2 && total <= 4, `rodou ${total} vezes`)
})

test('tique: a falha loga uma vez por mensagem; mensagem nova loga de novo; sucesso zera', async () => {
  const raiz = raizTemporaria()
  ligar(raiz)
  const rodar = (r: Record<string, unknown> | Error): RodarPo => async () => {
    if (r instanceof Error) throw r
    return { ok: false, ...r }
  }
  const ultima = { msg: null as string | null }
  assert.equal(await tiqueDaPo(raiz, rodar({ erro: 'caiu' }), ultima), '[mikoshi-web] PO das tasks: caiu')
  assert.equal(await tiqueDaPo(raiz, rodar({ erro: 'caiu' }), ultima), null)
  assert.equal(await tiqueDaPo(raiz, rodar({ erro: 'outra' }), ultima), '[mikoshi-web] PO das tasks: outra')
  assert.equal(await tiqueDaPo(raiz, rodar(new Error('estourou')), ultima), '[mikoshi-web] PO das tasks: estourou')
  assert.equal(await tiqueDaPo(raiz, async () => ({ ok: true, rodou: false }), ultima), null)
  assert.equal(await tiqueDaPo(raiz, rodar({ erro: 'outra' }), ultima), '[mikoshi-web] PO das tasks: outra', 'depois de um sucesso, a mesma falha volta a ser dita')
  assert.equal(await tiqueDaPo(raiz, null, ultima), null, 'sem o script: nada')
})

test('poDaPonte: null sem o script; com o script lê o JSON da última linha e entende saída ruim', async () => {
  const raiz = raizTemporaria()
  assert.equal(poDaPonte(raiz), null)
  const ponte = join(raiz, 'mikoshi-ponte')
  mkdirSync(ponte, { recursive: true })
  writeFileSync(join(ponte, 'po-das-tasks.mjs'), `console.log('ruído'); console.log(JSON.stringify({ ok: true, rodou: false, porque: process.argv.slice(2).join(' ') }))\n`)
  const rodar = poDaPonte(raiz)!
  assert.ok(rodar)
  assert.deepEqual(await rodar(['proxima', '--home', raiz]), { ok: true, rodou: false, porque: `proxima --home ${raiz}` })
  writeFileSync(join(ponte, 'po-das-tasks.mjs'), `console.log('não é json')\n`)
  const ruim = await rodar(['proxima'])
  assert.equal(ruim.ok, false)
  assert.match(String(ruim.erro), /não devolveu um JSON/)
  writeFileSync(join(ponte, 'po-das-tasks.mjs'), `setTimeout(() => {}, 5000)\n`)
  const lento = await poDaPonte(raiz, 100)!(['proxima'])
  assert.equal(lento.ok, false)
  assert.match(String(lento.erro), /demorou demais/)
})
