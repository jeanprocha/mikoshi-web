import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { enfileirar, estadoOnboarding, lerFila, removerDaFila } from '../servidor/onboarding.ts'
import { raizTemporaria } from './apoio.ts'

// 21/10: a cópia velha de um pedido ficou na fila do onboarding e a única saída era limpar a fila inteira.
// O projeto das fixtures não é "da tela" (não tem onboarding), mas a fila é a mesma coisa para ele.

const arquivo = (raiz: string) => join(raiz, 'mikoshi-web', 'fila', 'laboratorio.json')

function filaComTres(raiz: string) {
  enfileirar(raiz, 'laboratorio', 'pedido A (a cópia velha)')
  enfileirar(raiz, 'laboratorio', 'pedido B')
  enfileirar(raiz, 'laboratorio', 'pedido C')
  const { pedidos } = lerFila(raiz, 'laboratorio')
  // Horas distintas: o relógio pode devolver o mesmo milissegundo para dois `enfileirar` seguidos.
  pedidos.forEach((p, i) => (p.em = `2026-10-21T10:0${i}:00.000Z`))
  writeFileSync(arquivo(raiz), JSON.stringify({ pedidos, onboardingEm: '2026-10-21T09:00:00.000Z', bloqueio: null }))
  return pedidos.map((p) => p.em)
}

test('removerDaFila tira só o pedido escolhido, na ordem em que estavam, e guarda o resto da fila', () => {
  const raiz = raizTemporaria()
  const [a, b, c] = filaComTres(raiz)
  assert.equal(removerDaFila(raiz, 'laboratorio', a!), true)
  const f = lerFila(raiz, 'laboratorio')
  assert.deepEqual(f.pedidos.map((p) => p.pedido), ['pedido B', 'pedido C'])
  assert.equal(f.onboardingEm, '2026-10-21T09:00:00.000Z', 'ainda há pedido esperando: o onboarding em andamento continua anotado')
  assert.equal(removerDaFila(raiz, 'laboratorio', a!), false, 'já saiu: segunda vez não acha')
  assert.equal(removerDaFila(raiz, 'laboratorio', 'nunca-entrou'), false)
  assert.equal(removerDaFila(raiz, 'laboratorio', b!), true)
  assert.equal(removerDaFila(raiz, 'laboratorio', c!), true)
  assert.deepEqual(JSON.parse(readFileSync(arquivo(raiz), 'utf8')), { pedidos: [], onboardingEm: null, bloqueio: null }, 'fila vazia volta ao estado de limpar')
})

test('a rota do onboarding: remover-da-fila tira um pedido; limpar-fila continua tirando todos', async () => {
  const raiz = raizTemporaria()
  const [a, , c] = filaComTres(raiz)
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => true, checarSessao: async () => false, despachoMs: 0 })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const acao = (corpo: unknown) => fetch(`${base}/api/projetos/laboratorio/onboarding`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  const erro = async (r: Response) => ({ status: r.status, erro: ((await r.json()) as { erro: string }).erro })

  assert.equal((await acao({ acao: 'remover-da-fila', em: a })).status, 202)
  assert.deepEqual(lerFila(raiz, 'laboratorio').pedidos.map((p) => p.pedido), ['pedido B', 'pedido C'])
  assert.deepEqual(await erro(await acao({ acao: 'remover-da-fila', em: a })), { status: 409, erro: 'fora-da-fila' })
  assert.deepEqual(await erro(await acao({ acao: 'remover-da-fila' })), { status: 400, erro: 'pedido-invalido' })
  assert.equal(lerFila(raiz, 'laboratorio').pedidos.length, 2, 'as recusas não mexem na fila')

  // A tela mostra a fila pelo `em` de cada pedido: é a chave para tirá-lo.
  assert.deepEqual(estadoOnboarding(raiz, 'laboratorio').fila.pedidos.map((p) => p.em), ['2026-10-21T10:01:00.000Z', c])

  assert.equal((await acao({ acao: 'limpar-fila' })).status, 202)
  assert.deepEqual(lerFila(raiz, 'laboratorio').pedidos, [])
})
