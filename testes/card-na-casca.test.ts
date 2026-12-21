import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { cardDoCorpo, cardDoTitulo } from '../servidor/card-do-pedido.ts'
import { criarServidor } from '../servidor/http.ts'
import { abrirAtividade } from '../servidor/projetos.ts'
import { raizTemporaria } from './apoio.ts'

// 21/12/2026: o número do card do Azure que a atividade trata vai para a casca (`atividade.json`), do corpo ou do título do pedido.

const comRetrato = (raiz: string, ...ids: number[]) => {
  const pasta = join(raiz, 'tasks', 'laboratorio', 'referencia-do-azure')
  mkdirSync(pasta, { recursive: true })
  for (const id of ids) writeFileSync(join(pasta, `${id}.md`), `# ${id}\n`)
}
const abrir = async (raiz: string, corpo: Record<string, unknown>) => {
  const r = await abrirAtividade(raiz, 'laboratorio', corpo, async () => false, async () => {})
  if (!r.ok) return { r, casca: null }
  const casca = JSON.parse(readFileSync(join(raiz, 'atividades', r.slug!, 'atividade.json'), 'utf8')) as Record<string, unknown>
  return { r, casca }
}

test('card: o corpo vale só com inteiro de 3 a 9 dígitos', () => {
  assert.deepEqual(cardDoCorpo({}), { ok: true, card: null })
  assert.deepEqual(cardDoCorpo({ card: null }), { ok: true, card: null })
  assert.deepEqual(cardDoCorpo({ card: 22143 }), { ok: true, card: 22143 })
  assert.deepEqual(cardDoCorpo({ card: 100 }), { ok: true, card: 100 })
  for (const ruim of [99, 1_000_000_000, 22143.5, '22143', -22143, true, {}, []]) assert.equal(cardDoCorpo({ card: ruim }).ok, false, JSON.stringify(ruim))
})

test('card na casca: explícito no corpo é gravado, mesmo sem retrato em disco', async () => {
  const raiz = raizTemporaria()
  const { r, casca } = await abrir(raiz, { pedido: 'Ajustar a tela de login.', card: 22143 })
  assert.ok(r.ok)
  assert.equal(casca!.card, 22143)
  assert.equal(casca!.estado, 'recebida')
})

test('card na casca: valor inválido é recusa 400 e nada é aberto', async () => {
  const raiz = raizTemporaria()
  for (const card of ['22143', 12, 22143.5, 1_000_000_000]) {
    const { r } = await abrir(raiz, { pedido: 'Ajustar.', card })
    assert.ok(!r.ok && r.status === 400 && r.codigo === 'card-invalido', JSON.stringify(card))
  }
})

test('card na casca: sem o campo, sai do título quando há retrato do card em disco (referência ou task de antes)', async () => {
  const raiz = raizTemporaria()
  comRetrato(raiz, 22143)
  mkdirSync(join(raiz, 'tasks', 'laboratorio', '22276'), { recursive: true })
  writeFileSync(join(raiz, 'tasks', 'laboratorio', '22276', 'azure.md'), '# 22276\n')
  assert.equal((await abrir(raiz, { pedido: 'Task 22143: tela de login\n\nDetalhes com 99999 no meio.' })).casca!.card, 22143)
  assert.equal((await abrir(raiz, { pedido: 'Corrigir o card #22276 da lista' })).casca!.card, 22276)
  assert.equal((await abrir(raiz, { pedido: 'TAREFA 22143' })).casca!.card, 22143)
  assert.equal(cardDoTitulo(raiz, 'laboratorio', '#22143 e depois task 22276'), null, 'dois cards no título: não adivinha')
})

test('card na casca: título sem retrato, sem prefixo, curto ou só no corpo do pedido não grava nada', async () => {
  const raiz = raizTemporaria()
  comRetrato(raiz, 22143)
  for (const pedido of ['Task 55555: sem retrato em disco', 'Login 22143 sem prefixo', 'task 2214: curto demais', 'Ajustar a tela\n\ncard 22143 só na segunda linha', 'Atividade sobre o item-22143']) {
    const { r, casca } = await abrir(raiz, { pedido })
    assert.ok(r.ok, pedido)
    assert.equal('card' in casca!, false, pedido)
  }
  // O corpo explícito ganha do título.
  assert.equal((await abrir(raiz, { pedido: 'Task 22143: x', card: 30000 })).casca!.card, 30000)
})

test('card na casca: a rota recusa o card torto com 400 e aceita o certo', async () => {
  const raiz = raizTemporaria()
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => true, checarSessao: async () => false, lancar: async () => {}, despachoMs: 0, acompanhamentoMs: 0, systemd: null })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const post = (corpo: unknown) => fetch(`${base}/api/projetos/laboratorio/atividades`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  const ruim = await post({ pedido: 'x', card: 'abc' })
  assert.deepEqual([ruim.status, ((await ruim.json()) as { erro: string }).erro], [400, 'card-invalido'])
  const ok = await post({ pedido: 'Ajustar.', card: 22143 })
  assert.equal(ok.status, 202)
  const { slug } = (await ok.json()) as { slug: string }
  assert.equal(JSON.parse(readFileSync(join(raiz, 'atividades', slug, 'atividade.json'), 'utf8')).card, 22143)
})
