import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { antesDoGate, fechadaPorPrazo, responderNoProjeto, textoDaPergunta, textoDoGate } from '../servidor/respostas.ts'
import { abrirSse, DEMO, esperar, LAB, raizTemporaria, VENCIDAS } from './apoio.ts'

// ------------------------------------------------------------------ regras de texto (as da v1)

test('gate: aprovar sem comentário vira o texto da v1', () => {
  assert.deepEqual(textoDoGate('aprovar', ''), { ok: true, aprovado: true, texto: 'Aprovado pela tela.' })
  assert.deepEqual(textoDoGate('aprovar', '  ok, segue  '), { ok: true, aprovado: true, texto: 'ok, segue' })
})

test('gate: devolver exige comentário', () => {
  assert.equal(textoDoGate('reprovar', '   ').ok, false)
  assert.deepEqual(textoDoGate('reprovar', 'junte as fases 2 e 3'), { ok: true, aprovado: false, texto: 'junte as fases 2 e 3' })
  assert.equal(textoDoGate('talvez', '').ok, false)
})

const OPCOES = [{ rotulo: 'Permitir', porque: 'flags independentes' }, { rotulo: 'Recusar' }, 'Texto antigo']

test('pergunta: opção vira "rótulo — porquê", com o "outro" depois', () => {
  assert.deepEqual(textoDaPergunta(OPCOES, 'Permitir', ''), { ok: true, texto: 'Permitir — flags independentes' })
  assert.deepEqual(textoDaPergunta(OPCOES, 'Permitir', 'mas documente no README'), { ok: true, texto: 'Permitir — flags independentes. mas documente no README' })
  assert.deepEqual(textoDaPergunta(OPCOES, 'Recusar', undefined), { ok: true, texto: 'Recusar' })
  assert.deepEqual(textoDaPergunta(OPCOES, 'Texto antigo', ''), { ok: true, texto: 'Texto antigo' })
})

test('pergunta: porquê terminado em ponto não vira ponto duplo', () => {
  assert.deepEqual(textoDaPergunta([{ rotulo: 'A', porque: 'porque sim.' }], 'A', 'e mais'), { ok: true, texto: 'A — porque sim. e mais' })
})

test('pergunta: texto livre que recusa as opções vale sozinho, sem o botão (7.4 da REIN, 11/11)', () => {
  const texto = 'Nenhuma das três. O card continua mostrando o e-mail do cadastro.'
  assert.deepEqual(textoDaPergunta(OPCOES, 'Permitir', texto), { ok: true, texto })
  assert.deepEqual(textoDaPergunta(OPCOES, 'Recusar', 'Outro: faça as duas'), { ok: true, texto: 'Outro: faça as duas' })
  // um "nenhum" no meio do texto não é recusa das opções: o botão continua valendo
  assert.deepEqual(textoDaPergunta(OPCOES, 'Recusar', 'sem nenhuma pressa'), { ok: true, texto: 'Recusar. sem nenhuma pressa' })
})

test('pergunta: só o "outro", opção inexistente e resposta vazia', () => {
  assert.deepEqual(textoDaPergunta(OPCOES, undefined, ' faça as duas '), { ok: true, texto: 'faça as duas' })
  assert.equal(textoDaPergunta(OPCOES, 'Inventada', '').ok, false)
  assert.equal(textoDaPergunta(OPCOES, undefined, '').ok, false)
  assert.equal(textoDaPergunta(OPCOES, undefined, 'x'.repeat(4001)).ok, false)
})

// ------------------------------------------------------------------ rota

async function servidor(raiz: string, sessaoViva = true) {
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, checarSessao: async () => sessaoViva, autorizar: () => true })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}

const perguntaDe = (raiz: string, apelido: string) => JSON.parse(readFileSync(join(raiz, 'mikoshi-ponte/sessoes', `arq-${apelido}.pergunta.json`), 'utf8'))
const respostaDe = (raiz: string, apelido: string) => join(raiz, 'mikoshi-ponte/sessoes', `arq-${apelido}.resposta.json`)

function postar(base: string, slug: string, corpo: unknown, cabecalhos: Record<string, string> = {}) {
  return fetch(`${base}/api/atividades/${slug}/responder`, { method: 'POST', headers: { 'content-type': 'application/json', ...cabecalhos }, body: JSON.stringify(corpo) })
}

test('aprovar o plano grava exatamente o que a v1 grava', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const p = perguntaDe(raiz, 'demo')
  const r = await postar(base, DEMO, { tipo: 'gate', perguntaId: p.id, decisao: 'aprovar', comentario: '' })
  assert.equal(r.status, 202)
  assert.equal(readFileSync(respostaDe(raiz, 'demo'), 'utf8'), JSON.stringify({ id: p.id, texto: 'Aprovado pela tela.', aprovado: true }) + '\n')
})

test('ok do merge (gate-merge): responde como gate, aprovar ou devolver com o que falta', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const arquivo = join(raiz, 'mikoshi-ponte/sessoes', 'arq-demo.pergunta.json')
  const p = { id: '777', tipo: 'gate-merge', texto: '**Merge na base**', repositorios: [{ nome: 'api', branch: 'feat/x', base: 'homolog', commits: [{ sha: 'abc1234', assunto: 'feat: x' }] }] }
  writeFileSync(arquivo, JSON.stringify(p))
  const erro = async (r: Response) => ({ status: r.status, corpo: (await r.json()) as { erro: string; mensagem: string } })

  const comoPergunta = await erro(await postar(base, DEMO, { tipo: 'pergunta', perguntaId: '777', texto: 'pode' }))
  assert.equal(comoPergunta.corpo.erro, 'tipo-errado')
  assert.match(comoPergunta.corpo.mensagem, /ok do merge/)
  const semDizer = await erro(await postar(base, DEMO, { tipo: 'gate', perguntaId: '777', decisao: 'reprovar', comentario: '' }))
  assert.equal(semDizer.status, 400)
  assert.match(semDizer.corpo.mensagem, /devolver o merge/)

  const r = await postar(base, DEMO, { tipo: 'gate', perguntaId: '777', decisao: 'aprovar', comentario: 'pode mergear' })
  assert.equal(r.status, 202)
  assert.equal(readFileSync(respostaDe(raiz, 'demo'), 'utf8'), JSON.stringify({ id: '777', texto: 'pode mergear', aprovado: true }) + '\n')
})

test('ok da SPEC (gate-spec): responde como gate; devolver pede o que está errado ou faltando', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const arquivo = join(raiz, 'mikoshi-ponte/sessoes', 'arq-demo.pergunta.json')
  const spec = { objetivo: 'mostrar a versão', dentro: ['a tela de configurações'], fora: [], criterios: [{ id: 'C1', texto: 'quando abro, vejo a versão' }], decisoes: ['rota autenticada'], lido: ['web/src/'], naoVerificado: [] }
  writeFileSync(arquivo, JSON.stringify({ id: '888', tipo: 'gate-spec', texto: '**Objetivo:** mostrar a versão', spec }))
  const erro = async (r: Response) => ({ status: r.status, corpo: (await r.json()) as { erro: string; mensagem: string } })

  const comoPergunta = await erro(await postar(base, DEMO, { tipo: 'pergunta', perguntaId: '888', texto: 'pode' }))
  assert.equal(comoPergunta.corpo.erro, 'tipo-errado')
  assert.match(comoPergunta.corpo.mensagem, /ok da SPEC/)
  const semDizer = await erro(await postar(base, DEMO, { tipo: 'gate', perguntaId: '888', decisao: 'reprovar', comentario: '  ' }))
  assert.equal(semDizer.status, 400)
  assert.match(semDizer.corpo.mensagem, /devolver a SPEC/)

  const r = await postar(base, DEMO, { tipo: 'gate', perguntaId: '888', decisao: 'reprovar', comentario: 'a rota é pública' })
  assert.equal(r.status, 202)
  assert.equal(readFileSync(respostaDe(raiz, 'demo'), 'utf8'), JSON.stringify({ id: '888', texto: 'a rota é pública', aprovado: false }) + '\n')
})

test('textoDoGate: cada alvo pede o seu motivo para devolver', () => {
  const msg = (alvo: 'spec' | 'plano' | 'merge') => {
    const v = textoDoGate('reprovar', '', alvo)
    return v.ok ? '' : v.mensagem
  }
  assert.match(msg('spec'), /SPEC/)
  assert.match(msg('plano'), /plano/)
  assert.match(msg('merge'), /merge/)
  assert.deepEqual(textoDoGate('aprovar', undefined, 'spec'), { ok: true, aprovado: true, texto: 'Aprovado pela tela.' })
})

test('responder a pergunta com opção grava id e texto, sem aprovado', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const p = perguntaDe(raiz, 'laboratorio')
  const r = await postar(base, LAB, { tipo: 'pergunta', perguntaId: p.id, opcao: p.opcoes[0].rotulo, texto: '' })
  assert.equal(r.status, 202)
  const gravado = JSON.parse(readFileSync(respostaDe(raiz, 'laboratorio'), 'utf8'))
  assert.deepEqual(Object.keys(gravado), ['id', 'texto'])
  assert.equal(gravado.texto, `${p.opcoes[0].rotulo} — ${p.opcoes[0].porque}`)
})

test('recusas: pergunta errada, resposta pendente, sessão parada, tipo trocado, atividade sem pergunta', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const p = perguntaDe(raiz, 'laboratorio')
  const erro = async (r: Response) => ({ status: r.status, erro: ((await r.json()) as { erro: string }).erro })

  assert.deepEqual(await erro(await postar(base, LAB, { tipo: 'pergunta', perguntaId: 'velha', opcao: p.opcoes[0].rotulo })), { status: 409, erro: 'pergunta-mudou' })
  assert.deepEqual(await erro(await postar(base, LAB, { tipo: 'gate', perguntaId: p.id, decisao: 'aprovar' })), { status: 400, erro: 'tipo-errado' })
  assert.deepEqual(await erro(await postar(base, VENCIDAS, { tipo: 'pergunta', perguntaId: p.id, texto: 'x' })), { status: 409, erro: 'sem-pergunta' })
  assert.deepEqual(await erro(await postar(base, 'nao-existe', { tipo: 'pergunta', perguntaId: p.id, texto: 'x' })), { status: 404, erro: 'atividade-inexistente' })

  writeFileSync(respostaDe(raiz, 'laboratorio'), '{"id":"outra"}\n')
  assert.deepEqual(await erro(await postar(base, LAB, { tipo: 'pergunta', perguntaId: p.id, texto: 'x' })), { status: 409, erro: 'resposta-pendente' })
  rmSync(respostaDe(raiz, 'laboratorio'))

  const parada = await servidor(raiz, false)
  assert.deepEqual(await erro(await postar(parada, LAB, { tipo: 'pergunta', perguntaId: p.id, texto: 'x' })), { status: 409, erro: 'sessao-parada' })
  assert.equal(existsSync(respostaDe(raiz, 'laboratorio')), false, 'nada gravado quando a sessão está parada')
})

test('escrita protegida: outra origem e corpo que não é JSON', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const p = perguntaDe(raiz, 'laboratorio')
  const outra = await postar(base, LAB, { tipo: 'pergunta', perguntaId: p.id, texto: 'x' }, { origin: 'https://site-qualquer.example' })
  assert.equal(outra.status, 403)
  const texto = await fetch(`${base}/api/atividades/${LAB}/responder`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })
  assert.equal(texto.status, 415)
  assert.equal(existsSync(respostaDe(raiz, 'laboratorio')), false)
  const mesma = await postar(base, LAB, { tipo: 'pergunta', perguntaId: p.id, texto: 'x' }, { origin: base })
  assert.equal(mesma.status, 202)
})

// ------------------------------------------------------------------ com uma ponte falsa

/**
 * Faz o que `ponte-arquiteta.mjs#perguntar` faz ao esperar a resposta: observa
 * a pasta, lê o `.resposta.json`, confere o id, apaga resposta e pergunta, e
 * escreve o evento `resposta` no JSONL.
 */
function ponteFalsa(raiz: string, apelido: string) {
  const sessoes = join(raiz, 'mikoshi-ponte/sessoes')
  const pergunta = JSON.parse(readFileSync(join(sessoes, `arq-${apelido}.pergunta.json`), 'utf8'))
  let resolvida: { texto: string; aprovado: boolean } | null = null
  const w = watch(sessoes, () => {
    const arq = join(sessoes, `arq-${apelido}.resposta.json`)
    if (resolvida || !existsSync(arq)) return
    let r: { id?: string; texto?: string; aprovado?: boolean }
    try {
      r = JSON.parse(readFileSync(arq, 'utf8'))
    } catch {
      return
    }
    if (r.id && r.id !== pergunta.id) return
    resolvida = { texto: String(r.texto ?? ''), aprovado: r.aprovado === true }
    rmSync(arq, { force: true })
    rmSync(join(sessoes, `arq-${apelido}.pergunta.json`), { force: true })
    appendFileSync(join(sessoes, `arq-${apelido}.jsonl`), JSON.stringify({ em: new Date().toISOString(), event: 'resposta', id: pergunta.id, tipo: pergunta.tipo, ...resolvida }) + '\n')
  })
  after(() => w.close())
  return { resolvida: () => resolvida }
}

test('ponta a ponta: a tela responde, a ponte lê, e o SSE mostra a resposta e a pergunta fechada', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const ponte = ponteFalsa(raiz, 'laboratorio')
  const sse = await abrirSse(`${base}/api/atividades/${LAB}/eventos`)
  await sse.esperar((m) => m.evento === 'atividade' && m.dados.pergunta !== null)
  const p = perguntaDe(raiz, 'laboratorio')

  const r = await postar(base, LAB, { tipo: 'pergunta', perguntaId: p.id, opcao: p.opcoes[1].rotulo, texto: 'e avise no README' })
  assert.equal(r.status, 202)
  const ev = await sse.esperar((m) => m.evento === 'evento' && m.dados.event === 'resposta' && m.dados.id === p.id)
  assert.equal(ev.dados.texto, `${p.opcoes[1].rotulo} — ${p.opcoes[1].porque.replace(/.$/, '')}. e avise no README`)
  await sse.esperar((m) => m.evento === 'atividade' && m.dados.pergunta === null)
  assert.equal(ponte.resolvida()?.aprovado, false)
  await esperar(50)
  sse.fechar()
})

test('sessão parada: a resposta relança a Arquiteta, retomando a sessão, com a resposta no pedido (2026-10-23)', async () => {
  const raiz = raizTemporaria()
  const sessoes = join(raiz, 'mikoshi-ponte/sessoes')
  const p = perguntaDe(raiz, 'laboratorio')
  writeFileSync(join(sessoes, 'arq-laboratorio.pedido.json'), JSON.stringify({ cmd: 'iniciar', projeto: { apelido: 'laboratorio', pasta: '/x' }, home: '/home/x', pedidoBase64: '' }))
  appendFileSync(join(sessoes, 'arq-laboratorio.jsonl'), `${JSON.stringify({ event: 'sessao', sessionId: 'sess-123', modelo: 'claude-sonnet-5' })}\n`)
  const lancados: string[][] = []
  const s = criarServidor(
    { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null },
    { intervaloMs: 100, pingMs: 60000, checarSessao: async () => false, autorizar: () => true, lancar: async (chave, modelo, sessao = '') => void lancados.push([chave, modelo, sessao]) }
  )
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const r = await postar(base, LAB, { tipo: 'pergunta', perguntaId: p.id, texto: 'pode seguir' })
  assert.equal(r.status, 202)
  assert.deepEqual(lancados, [['arq-laboratorio', 'claude-sonnet-5', 'sess-123']])
  const pedido = JSON.parse(readFileSync(join(sessoes, 'arq-laboratorio.pedido.json'), 'utf8'))
  assert.equal(pedido.respostaPrevia.texto, 'pode seguir')
  assert.equal(pedido.projeto.apelido, 'laboratorio', 'o resto do pedido anterior fica')
  assert.ok(Buffer.from(pedido.pedidoBase64, 'base64').toString('utf8').includes('relançada com a resposta'))
  assert.equal(existsSync(join(sessoes, 'arq-laboratorio.pergunta.json')), false, 'a pergunta sai: quem ouve é a sessão nova')
  assert.equal(existsSync(respostaDe(raiz, 'laboratorio')), false)
})

// ------------------------------------------------------------------ G.29: o modelo da relançada

test('G.29: a relançada é Opus em tudo o que vem antes do ok do plano — inclusive `plano` — e não depois', () => {
  for (const e of ['recebida', 'spec', 'plano', 'aguardando-ok', 'registrada', undefined]) assert.equal(antesDoGate(e), true, String(e))
  // Executando é do techlead (Sonnet); qa é da QA (Sonnet); revisão e merge retomam a sessão em que estavam.
  for (const e of ['executando', 'qa', 'revisao', 'aguardando-merge', 'concluida']) assert.equal(antesDoGate(e), false, e)
})

// ------------------------------------------------------------------ item 15: as perguntas da PO no ok da SPEC

test('item 15: as respostas às perguntas da SPEC vão junto no ok e caem no .resposta.json; id inexistente e texto longo são recusa', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const arquivo = join(raiz, 'mikoshi-ponte/sessoes', 'arq-demo.pergunta.json')
  const spec = {
    objetivo: 'listar vencidas',
    criterios: [{ id: 'C1', texto: 'listar --vencidas mostra só as vencidas' }],
    perguntas: [{ id: 'q1', texto: 'Vale também com --todas?', opcoes: [{ rotulo: 'Sim', porque: 'caso útil' }, { rotulo: 'Não' }], recomendacao: 'Sim' }, { id: 'q2', texto: 'Marca na linha?' }]
  }
  writeFileSync(arquivo, JSON.stringify({ id: '999', tipo: 'gate-spec', texto: '**Objetivo:** listar vencidas', spec }))
  const erro = async (r: Response) => ({ status: r.status, corpo: (await r.json()) as { erro: string; mensagem: string } })

  const idErrado = await erro(await postar(base, DEMO, { tipo: 'gate', perguntaId: '999', decisao: 'aprovar', comentario: '', respostas: { q9: 'x' } }))
  assert.equal(idErrado.status, 400)
  assert.match(idErrado.corpo.mensagem, /q9/)
  const longo = await erro(await postar(base, DEMO, { tipo: 'gate', perguntaId: '999', decisao: 'aprovar', comentario: '', respostas: { q1: 'x'.repeat(401) } }))
  assert.equal(longo.status, 400)
  assert.match(longo.corpo.mensagem, /400/)
  assert.equal(existsSync(respostaDe(raiz, 'demo')), false, 'nada gravado na recusa')

  const r = await postar(base, DEMO, { tipo: 'gate', perguntaId: '999', decisao: 'aprovar', comentario: '', respostas: { q1: 'Sim', q2: '  uma marca "vencida" no fim  ' } })
  assert.equal(r.status, 202)
  assert.equal(readFileSync(respostaDe(raiz, 'demo'), 'utf8'), JSON.stringify({ id: '999', texto: 'Aprovado pela tela.', aprovado: true, respostas: { q1: 'Sim', q2: 'uma marca "vencida" no fim' } }) + '\n')
  rmSync(respostaDe(raiz, 'demo'))

  // Sem respostas (ou só vazias), o arquivo é o de sempre: a ponte velha não vê nada diferente.
  const sem = await postar(base, DEMO, { tipo: 'gate', perguntaId: '999', decisao: 'reprovar', comentario: 'falta o C2', respostas: { q2: '' } })
  assert.equal(sem.status, 202)
  assert.equal(readFileSync(respostaDe(raiz, 'demo'), 'utf8'), JSON.stringify({ id: '999', texto: 'falta o C2', aprovado: false }) + '\n')
})

// ------------------------------------------------------------------ o cartão que o prazo fechou (14/12)

test('o Jean responde tarde a um cartão que o prazo fechou: o 409 diz o que aconteceu e como mudar', async () => {
  const raiz = raizTemporaria()
  const sessoes = join(raiz, 'mikoshi-ponte', 'sessoes')
  const jsonl = join(sessoes, 'arq-semcartao.jsonl')
  const linha = (e: Record<string, unknown>) => JSON.stringify({ em: '2026-12-14T10:15:00.000Z', ...e }) + '\n'
  writeFileSync(jsonl, linha({ event: 'pergunta', id: '111', tipo: 'pergunta', texto: 'Qual?' }) + linha({ event: 'resposta', id: '111', tipo: 'pergunta', texto: 'prazo', respondidoPor: 'prazo' }) + linha({ event: 'pergunta', id: '222', tipo: 'pergunta', texto: 'Outra?' }) + linha({ event: 'resposta', id: '222', tipo: 'pergunta', texto: 'Opção A' }))
  assert.equal(fechadaPorPrazo(raiz, 'semcartao', '111'), true)
  assert.equal(fechadaPorPrazo(raiz, 'semcartao', '222'), false, 'o Jean respondeu essa')
  assert.equal(fechadaPorPrazo(raiz, 'semcartao', '999'), false, 'id que não está no jsonl')
  assert.equal(fechadaPorPrazo(raiz, 'sem-jsonl', '111'), false, 'sem jsonl legível, a recusa de sempre')
  const r = await responderNoProjeto(raiz, 'semcartao', { tipo: 'pergunta', perguntaId: '111', texto: 'Quero a outra opção' }, async () => true)
  assert.ok(!r.ok && r.status === 409 && r.codigo === 'fechada-por-prazo')
  assert.match(r.mensagem, /prazo venceu e a Arquiteta seguiu a recomendação/)
  assert.match(r.mensagem, /recado à atividade ou devolva o merge/)
  const outro = await responderNoProjeto(raiz, 'semcartao', { tipo: 'pergunta', perguntaId: '222', texto: 'x' }, async () => true)
  assert.ok(!outro.ok && outro.codigo === 'sem-pergunta', 'cartão que o Jean mesmo respondeu: a recusa de sempre')
})
