import assert from 'node:assert/strict'
import { appendFileSync, cpSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { abrirSse, DEMO, esperar, LAB, raizTemporaria, subirServidor, VENCIDAS } from './apoio.ts'

const raiz = raizTemporaria()
const base = await subirServidor(raiz)
const get = async (p: string) => {
  const r = await fetch(base + p)
  return { status: r.status, corpo: (await r.json()) as any }
}

test('saúde', async () => {
  assert.deepEqual((await get('/api/saude')).corpo, { ok: true, versao: '0.1.0' })
})

test('lista de atividades', async () => {
  const { status, corpo } = await get('/api/atividades')
  assert.equal(status, 200)
  assert.equal(corpo.emCurso.length, 3)
  assert.equal(corpo.backlog.length, 3)
})

test('detalhe traz atividade, pergunta e documentos', async () => {
  const { corpo } = await get(`/api/atividades/${LAB}`)
  assert.equal(corpo.atividade.fases.length, 6)
  assert.equal(corpo.pergunta.opcoes.length, 3)
  assert.equal(corpo.documentos[0].caminho, 'SPEC.md')
})

test('documento, inclusive dentro de fases/', async () => {
  const plan = await get(`/api/atividades/${VENCIDAS}/documentos/PLAN.md`)
  assert.equal(plan.status, 200)
  assert.equal(plan.corpo.tipo, 'markdown')
  const diff = await get(`/api/atividades/${VENCIDAS}/documentos/fases/fase-2.diff`)
  assert.equal(diff.corpo.fase, 2)
})

test('caminhos maliciosos dão 404', async () => {
  for (const p of [
    `/api/atividades/${VENCIDAS}/documentos/..%2F..%2Fatividades`,
    `/api/atividades/${VENCIDAS}/documentos/%2Fetc%2Fpasswd`,
    `/api/atividades/${VENCIDAS}/documentos/sessao.jsonl`,
    '/api/atividades/..%2Fbacklog',
    '/api/atividades/NAO-EXISTE',
    '/api/qualquer'
  ])
    assert.equal((await get(p)).status, 404, p)
})

test('POST fora da rota de resposta é 405', async () => {
  const r = await fetch(`${base}/api/atividades`, { method: 'POST' })
  assert.equal(r.status, 405)
})

test('histórico paginado', async () => {
  const { corpo } = await get(`/api/atividades/${VENCIDAS}/historico?limite=10`)
  assert.equal(corpo.eventos.length, 10)
  assert.equal(corpo.proximo, 10)
})

test('perguntas abertas', async () => {
  const { corpo } = await get('/api/perguntas')
  assert.deepEqual(corpo.map((p: any) => p.slug).sort(), [DEMO, LAB].sort())
})

test('SSE: estado, histórico e evento novo em menos de 2 s (C3)', async () => {
  const sse = await abrirSse(`${base}/api/atividades/${LAB}/eventos`)
  assert.equal(sse.status, 200)
  const primeiro = await sse.esperar(() => true)
  assert.equal(primeiro.evento, 'atividade')
  const pergunta = await sse.esperar((m) => m.evento === 'evento' && m.dados.event === 'pergunta')
  assert.equal(pergunta.id, String(pergunta.dados.seq))

  const t0 = Date.now()
  appendFileSync(join(raiz, 'mikoshi-ponte/sessoes/arq-laboratorio.jsonl'), JSON.stringify({ event: 'texto', tipo: 'marco', texto: 'ao vivo' }) + '\n')
  const novo = await sse.esperar((m) => m.dados?.texto === 'ao vivo', 2000)
  assert.ok(Date.now() - t0 < 2000)
  assert.equal(Number(novo.id), Number(pergunta.id) + 1)
  sse.fechar()
})

test('SSE: Last-Event-ID retoma sem repetir', async () => {
  const sse = await abrirSse(`${base}/api/atividades/${VENCIDAS}/eventos`, { 'last-event-id': '600' })
  const ev = await sse.esperar((m) => m.evento === 'evento')
  assert.equal(ev.dados.seq >= 601, true)
  await esperar(200)
  assert.ok(sse.mensagens.filter((m) => m.evento === 'evento').every((m) => m.dados.seq > 600))
  sse.fechar()
})

test('SSE: mudança no atividade.json e pergunta respondida chegam como "atividade"', async () => {
  const sse = await abrirSse(`${base}/api/atividades/${LAB}/eventos`)
  await sse.esperar((m) => m.evento === 'atividade')
  const arq = join(raiz, 'atividades', LAB, 'atividade.json')
  const a = JSON.parse(readFileSync(arq, 'utf8'))
  a.fases[3].estado = 'ok'
  await esperar(20)
  writeFileSync(arq, JSON.stringify(a))
  rmSync(join(raiz, 'mikoshi-ponte/sessoes/arq-laboratorio.pergunta.json'))
  const m = await sse.esperar((x) => x.evento === 'atividade' && x.dados.resumo.fases.ok === 4 && x.dados.pergunta === null)
  assert.equal(m.dados.resumo.perguntaAberta, null)
  sse.fechar()
})

test('SSE: pasta que migra para o backlog manda reiniciar e passa a seguir o sessao.jsonl', async () => {
  const sse = await abrirSse(`${base}/api/atividades/${DEMO}/eventos`)
  await sse.esperar((m) => m.evento === 'atividade')
  const de = join(raiz, 'atividades', DEMO)
  const para = join(raiz, 'backlog', DEMO)
  cpSync(join(raiz, 'mikoshi-ponte/sessoes/arq-demo.jsonl'), join(de, 'sessao.jsonl'))
  const a = JSON.parse(readFileSync(join(de, 'atividade.json'), 'utf8'))
  a.estado = 'concluida'
  writeFileSync(join(de, 'atividade.json'), JSON.stringify(a))
  renameSync(de, para)
  await sse.esperar((m) => m.evento === 'reiniciar' && m.dados.motivo === 'migrou-para-o-backlog')
  const d = await sse.esperar((m) => m.evento === 'atividade' && m.dados.resumo.local === 'backlog')
  assert.equal(d.dados.resumo.estado, 'concluida')
  sse.fechar()
})

test('SSE de atividade inexistente é 404', async () => {
  assert.equal((await fetch(`${base}/api/atividades/nao-existe/eventos`)).status, 404)
})
