import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { pedidoDeAssumir } from '../compartilhado/sinal.ts'
import { cancelarRegistrada, MOTIVO_CANCELADA_NA_TELA } from '../servidor/cancelamento.ts'
import { criarServidor } from '../servidor/http.ts'
import { DEMO, DKT, raizTemporaria } from './apoio.ts'

async function servidor(raiz: string, autorizado = true) {
  const lancadas: string[] = []
  const s = criarServidor(
    { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null },
    { intervaloMs: 100, pingMs: 60000, checarSessao: async () => false, autorizar: () => autorizado, lancar: async (chave) => void lancadas.push(chave), despachoMs: 0 }
  )
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return { base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, lancadas }
}
const post = (base: string, caminho: string, corpo: unknown = {}) => fetch(`${base}${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
const lerJson = (raiz: string, onde: string, slug: string) => JSON.parse(readFileSync(join(raiz, onde, slug, 'atividade.json'), 'utf8'))
type Lista = { emCurso: { slug: string; estado: string; perguntaAberta: unknown }[]; backlog: { slug: string; estado: string; local: string }[] }

test('cancelar registrada: estado, motivo, história e a pasta vai para o backlog', async () => {
  const raiz = raizTemporaria()
  const { base } = await servidor(raiz)
  const r = await post(base, `/api/atividades/${DKT}/cancelar`)
  assert.equal(r.status, 200)
  assert.equal(existsSync(join(raiz, 'atividades', DKT)), false)
  const a = lerJson(raiz, 'backlog', DKT)
  assert.equal(a.estado, 'cancelada')
  assert.equal(a.motivoCancelamento, MOTIVO_CANCELADA_NA_TELA)
  assert.equal(a.motivoCancelamento, 'cancelada pelo Jean na tela')
  assert.equal(typeof a.canceladaEm, 'string')
  assert.equal(a.concluidaEm, a.canceladaEm)
  assert.equal(a.pasta, join(raiz, 'backlog', DKT))
  assert.match(readFileSync(join(raiz, 'backlog', DKT, 'historico.md'), 'utf8'), /## Cancelada/)
  // A lista já a mostra no backlog, cancelada, e a tira das em curso.
  const lista = (await (await fetch(`${base}/api/atividades`)).json()) as Lista
  assert.equal(lista.emCurso.some((x) => x.slug === DKT), false)
  const noBacklog = lista.backlog.find((x) => x.slug === DKT)
  assert.deepEqual({ estado: noBacklog?.estado, local: noBacklog?.local }, { estado: 'cancelada', local: 'backlog' })
  // Cancelar de novo: já não é uma registrada em curso.
  assert.equal((await post(base, `/api/atividades/${DKT}/cancelar`)).status, 409)
})

test('cancelar registrada: só a registrada; o resto fica intacto', async () => {
  const raiz = raizTemporaria()
  const { base } = await servidor(raiz)
  const r = await post(base, `/api/atividades/${DEMO}/cancelar`)
  assert.equal(r.status, 409)
  assert.equal(((await r.json()) as { erro: string }).erro, 'nao-e-registrada')
  assert.equal(lerJson(raiz, 'atividades', DEMO).estado, 'aguardando-ok')
  assert.equal((await post(base, '/api/atividades/nao-existe/cancelar')).status, 404)
  assert.equal(cancelarRegistrada(raiz, 'laboratorio-2026-09-14-renomear-uma-tarefa').ok, false, 'a do backlog também não')
})

test('cancelar registrada: sem a chave do navegador é 401 e nada muda', async () => {
  const raiz = raizTemporaria()
  const { base } = await servidor(raiz, false)
  assert.equal((await post(base, `/api/atividades/${DKT}/cancelar`)).status, 401)
  assert.equal(lerJson(raiz, 'atividades', DKT).estado, 'registrada')
})

test('assumir agora: sai pelo mesmo caminho da Nova atividade, com o texto exato', async () => {
  const raiz = raizTemporaria()
  const { base, lancadas } = await servidor(raiz)
  const pedido = pedidoDeAssumir('Exemplo "registrado" sem fases')
  assert.equal(pedido, 'Assuma a atividade registrada "Exemplo "registrado" sem fases"')
  const r = await post(base, '/api/projetos/sandbox/atividades', { pedido })
  assert.equal(r.status, 202)
  const { slug } = (await r.json()) as { slug: string }
  const a = lerJson(raiz, 'atividades', slug)
  assert.equal(a.estado, 'recebida')
  assert.equal(a.objetivo, pedido)
  const abertura = JSON.parse(readFileSync(join(raiz, 'mikoshi-ponte/sessoes/arq-sandbox.pedido.json'), 'utf8'))
  assert.equal(Buffer.from(abertura.pedidoBase64, 'base64').toString('utf8'), pedido)
  assert.deepEqual(lancadas, ['arq-sandbox'])
})

test('selo: aguardando-ok sem pergunta não conta como "esperando você"', async () => {
  const raiz = raizTemporaria()
  const { base } = await servidor(raiz)
  const lista = async () => (await (await fetch(`${base}/api/atividades`)).json()) as Lista
  const antes = (await lista()).emCurso.find((x) => x.slug === DEMO)!
  assert.equal(antes.estado, 'aguardando-ok')
  assert.ok(antes.perguntaAberta, 'a fixture tem o ok do plano aberto')
  // O Jean devolve; a ponte apaga a pergunta e a atividade segue aguardando-ok enquanto a Arquiteta refaz o plano.
  rmSync(join(raiz, 'mikoshi-ponte/sessoes/arq-demo.pergunta.json'))
  const depois = (await lista()).emCurso.find((x) => x.slug === DEMO)!
  assert.equal(depois.estado, 'aguardando-ok')
  assert.equal(depois.perguntaAberta, null)
  const d = (await (await fetch(`${base}/api/atividades/${DEMO}`)).json()) as { pergunta: unknown }
  assert.equal(d.pergunta, null)
})
