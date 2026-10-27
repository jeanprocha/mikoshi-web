import assert from 'node:assert/strict'
import { appendFileSync, cpSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { abrirSse, DEMO, EM_FECHAMENTO, EM_QA, EM_TRIAGEM, esperar, LAB, raizTemporaria, subirServidor, VENCIDAS } from './apoio.ts'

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
  assert.equal(corpo.emCurso.length, 7, 'as 3 de antes, as 3 vivas dos agentes (G.29) e a registrada que uma pendência virou')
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

test('detalhe de atividade registrada de cadeia longa traz o aviso; cadeia curta e outros estados, não', async () => {
  // Raiz à parte: as pastas novas não mexem nas contagens das fixtures dos testes acima.
  const r = raizTemporaria()
  const grava = (onde: 'atividades' | 'backlog', slug: string, estado: string, origem?: { slug: string; titulo: string }) => {
    const pasta = join(r, onde, slug)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo: slug, estado, fases: [], criadaEm: '2026-10-24T10:00:00Z', ...(origem ? { origem } : {}) }))
  }
  grava('backlog', 'c-raiz', 'concluida')
  grava('backlog', 'c-filha', 'concluida', { slug: 'c-raiz', titulo: 'Primeira' })
  grava('atividades', 'c-neta', 'registrada', { slug: 'c-filha', titulo: 'Segunda' })
  grava('atividades', 'c-curta', 'registrada', { slug: 'c-raiz', titulo: 'Primeira' })
  grava('atividades', 'c-neta-rodando', 'executando', { slug: 'c-filha', titulo: 'Segunda' })
  const b = await subirServidor(r)
  const ler = async (slug: string) => (await (await fetch(`${b}/api/atividades/${slug}`)).json()) as any
  // Mesmo texto do Traço: a neta é a 3ª atividade da cadeia.
  assert.equal((await ler('c-neta')).alertaDeCadeia, 'Esta é a 3ª atividade de uma cadeia nascida de achados de review (origem: c-raiz). Considere parar e registrar o resto para depois.')
  assert.equal('alertaDeCadeia' in (await ler('c-curta')), false, 'a 2ª da cadeia ainda não avisa')
  assert.equal('alertaDeCadeia' in (await ler('c-neta-rodando')), false, 'fora de "registrada" a resposta não muda')
})

test('G.29: GET da atividade traz o agente, a QA, a triagem e as pendências no corpo', async () => {
  const qa = (await get(`/api/atividades/${EM_QA}`)).corpo
  assert.deepEqual([qa.resumo.agente, qa.qa.veredito, qa.qa.provados, qa.qa.total, qa.triagem, qa.pendencias], ['qa', 'reprovado', 3, 4, null, null])
  assert.deepEqual(qa.documentos.map((d: any) => d.caminho).slice(0, 4), ['SPEC.md', 'PLAN.md', 'QA.md', 'qa.json'])
  const fecha = (await get(`/api/atividades/${EM_FECHAMENTO}`)).corpo
  assert.equal(fecha.pendencias.length, 2)
  assert.equal(fecha.resumo.agente, 'arquiteta')
  const tri = (await get(`/api/atividades/${EM_TRIAGEM}`)).corpo
  assert.equal(tri.triagem.resposta, null)
  // O QA.md e o qa.json se leem pela rota de documentos, como qualquer outro.
  const doc = await get(`/api/atividades/${EM_QA}/documentos/qa.json`)
  assert.equal(doc.corpo.tipo, 'json')
  assert.equal(JSON.parse(doc.corpo.conteudo).veredito, 'reprovado')
  assert.equal((await get(`/api/atividades/${EM_QA}/documentos/QA.md`)).corpo.tipo, 'markdown')
})

test('G.29: SSE reenvia "atividade" quando qa.json, triagem.json ou pendencias.json mudam, mesmo com o atividade.json parado', async () => {
  const pasta = join(raiz, 'atividades', EM_TRIAGEM)
  const sse = await abrirSse(`${base}/api/atividades/${EM_TRIAGEM}/eventos`)
  const primeiro = await sse.esperar((m) => m.evento === 'atividade')
  assert.deepEqual([primeiro.dados.triagem.resposta, primeiro.dados.qa, primeiro.dados.pendencias], [null, null, null])
  const paradoEm = statSync(join(pasta, 'atividade.json')).mtimeMs

  // A Arquiteta responde a triagem, no mesmo arquivo.
  const t = JSON.parse(readFileSync(join(pasta, 'triagem.json'), 'utf8'))
  await esperar(20)
  writeFileSync(join(pasta, 'triagem.json'), JSON.stringify({ ...t, resposta: { em: '2026-10-27T10:20:00.000Z', decisao: 'fase', fases: [7], pendencias: [], texto: 'Abri a fase 7.' } }))
  const respondida = await sse.esperar((m) => m.evento === 'atividade' && m.dados.triagem?.resposta?.decisao === 'fase')
  assert.equal(respondida.dados.modificadoEm, paradoEm, 'o atividade.json não mudou: foi só a marca dos agentes')

  // A QA grava o veredito.
  await esperar(20)
  writeFileSync(join(pasta, 'qa.json'), JSON.stringify({ rodada: 1, veredito: 'aprovado', criterios: [{ id: 'C1', resultado: 'passou' }] }))
  const qa = await sse.esperar((m) => m.evento === 'atividade' && m.dados.qa?.veredito === 'aprovado')
  assert.deepEqual([qa.dados.qa.provados, qa.dados.qa.total], [1, 1])

  // O fechamento registra as pendências.
  await esperar(20)
  writeFileSync(join(pasta, 'pendencias.json'), JSON.stringify({ pendencias: [{ id: 'p-1', titulo: 'Depois', motivo: 'm', nivel: 'nit' }] }))
  await sse.esperar((m) => m.evento === 'atividade' && m.dados.pendencias?.[0]?.titulo === 'Depois')

  // E o que some da pasta some da tela: o detalhe seguinte traz null.
  await esperar(20)
  rmSync(join(pasta, 'triagem.json'))
  await sse.esperar((m) => m.evento === 'atividade' && m.dados.triagem === null && m.dados.qa?.veredito === 'aprovado')
  sse.fechar()
})
