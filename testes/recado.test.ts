import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { fraseDoCancelamento } from '../servidor/recado.ts'
import { DEMO, DKT, LAB, VENCIDAS, raizTemporaria } from './apoio.ts'

// O recado do Jean e o pedido de cancelamento pela tela (2026-10-25). O formato é o que a ponte lê:
// `ponte/ponte-arquiteta.mjs#recadoPendente` faz JSON.parse do `<chave>.recado.json` e usa `r.texto` (linhas 1193-1208).

type Lancamento = [string, string, string]

async function servidor(raiz: string, { viva = true, autorizar = true }: { viva?: boolean; autorizar?: boolean } = {}) {
  const lancados: Lancamento[] = []
  const s = criarServidor(
    { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null },
    { intervaloMs: 100, pingMs: 60000, checarSessao: async () => viva, autorizar: () => autorizar, lancar: async (chave, modelo, sessao = '') => void lancados.push([chave, modelo, sessao]) }
  )
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return { base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, lancados }
}

const sessoes = (raiz: string) => join(raiz, 'mikoshi-ponte/sessoes')
const recadoDe = (raiz: string, apelido: string) => join(sessoes(raiz), `arq-${apelido}.recado.json`)
const semPergunta = (raiz: string, apelido: string) => rmSync(join(sessoes(raiz), `arq-${apelido}.pergunta.json`), { force: true })

const postar = (base: string, slug: string, rota: 'recado' | 'pedir-cancelamento', corpo: unknown) =>
  fetch(`${base}/api/atividades/${slug}/${rota}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })

/** Reproduz o que a ponte faz com o arquivo (ponte-arquiteta.mjs:1193-1208): lê, usa `texto`, apaga. */
function comoAPonteLe(arquivo: string): string | null {
  const r = JSON.parse(readFileSync(arquivo, 'utf8'))
  rmSync(arquivo, { force: true })
  return String(r?.texto ?? '').trim() || null
}

test('recado com a sessão de pé: grava {texto, em} no arquivo que a ponte lê, e diz que ela lê na próxima volta', async () => {
  const raiz = raizTemporaria()
  semPergunta(raiz, 'laboratorio')
  const { base, lancados } = await servidor(raiz)
  const r = await postar(base, LAB, 'recado', { texto: '  use a fase 2 para o teste  ' })
  assert.equal(r.status, 202)
  const j = (await r.json()) as { ok: boolean; entrega: string; esperaResposta: boolean; mensagem: string }
  assert.equal(j.entrega, 'gravado')
  assert.equal(j.esperaResposta, false)
  assert.match(j.mensagem, /ela lê na próxima volta/)
  const bruto = readFileSync(recadoDe(raiz, 'laboratorio'), 'utf8')
  assert.ok(bruto.endsWith('\n'), 'uma linha de JSON, como o app da v1 grava')
  const gravado = JSON.parse(bruto)
  assert.deepEqual(Object.keys(gravado), ['texto', 'em'])
  assert.equal(gravado.texto, 'use a fase 2 para o teste')
  assert.ok(Number.isFinite(Date.parse(gravado.em)))
  assert.equal(comoAPonteLe(recadoDe(raiz, 'laboratorio')), 'use a fase 2 para o teste')
  assert.deepEqual(lancados, [], 'sessão de pé: nada relançado')
})

test('recado com a Arquiteta esperando uma resposta: entrega e avisa que ela lê depois da resposta', async () => {
  const raiz = raizTemporaria() // a pergunta da fixture está aberta
  const { base } = await servidor(raiz)
  const j = (await (await postar(base, LAB, 'recado', { texto: 'ao responder, lembre da fase 2' })).json()) as { esperaResposta: boolean; mensagem: string }
  assert.equal(j.esperaResposta, true)
  assert.match(j.mensagem, /depois que você responder/)
  assert.ok(existsSync(recadoDe(raiz, 'laboratorio')))
})

test('cancelar: o pedido vai pelo caminho do recado, com a frase que manda chamar cancelar_atividade', async () => {
  const raiz = raizTemporaria()
  semPergunta(raiz, 'laboratorio')
  const { base } = await servidor(raiz)
  const r = await postar(base, LAB, 'pedir-cancelamento', { motivo: 'mudou a prioridade.' })
  assert.equal(r.status, 202)
  assert.match(((await r.json()) as { mensagem: string }).mensagem, /^Pedido de cancelamento entregue/)
  assert.equal(comoAPonteLe(recadoDe(raiz, 'laboratorio')), 'O Jean pediu para cancelar esta atividade: mudou a prioridade. Chame cancelar_atividade.')
  assert.equal(fraseDoCancelamento('sem ponto'), 'O Jean pediu para cancelar esta atividade: sem ponto. Chame cancelar_atividade.')
})

test('recusas: texto vazio ou grande, motivo vazio, recado ainda não lido, atividade que não está em andamento, sem chave', async () => {
  const raiz = raizTemporaria()
  semPergunta(raiz, 'laboratorio')
  const { base } = await servidor(raiz)
  const erro = async (r: Response) => ({ status: r.status, erro: ((await r.json()) as { erro: string }).erro })

  assert.deepEqual(await erro(await postar(base, LAB, 'recado', { texto: '   ' })), { status: 400, erro: 'recado-invalido' })
  assert.deepEqual(await erro(await postar(base, LAB, 'recado', {})), { status: 400, erro: 'recado-invalido' })
  assert.deepEqual(await erro(await postar(base, LAB, 'recado', { texto: 'x'.repeat(4001) })), { status: 400, erro: 'recado-invalido' })
  assert.deepEqual(await erro(await postar(base, LAB, 'pedir-cancelamento', { motivo: ' ' })), { status: 400, erro: 'motivo-invalido' })
  assert.equal(existsSync(recadoDe(raiz, 'laboratorio')), false, 'nada gravado nas recusas')

  // Dois recados seguidos: o arquivo é um só, e o segundo apagaria o primeiro antes de a ponte lê-lo.
  assert.equal((await postar(base, LAB, 'recado', { texto: 'primeiro' })).status, 202)
  assert.deepEqual(await erro(await postar(base, LAB, 'recado', { texto: 'segundo' })), { status: 409, erro: 'recado-pendente' })
  assert.equal(JSON.parse(readFileSync(recadoDe(raiz, 'laboratorio'), 'utf8')).texto, 'primeiro')

  assert.deepEqual(await erro(await postar(base, DKT, 'recado', { texto: 'oi' })), { status: 409, erro: 'atividade-parada' }) // registrada
  assert.deepEqual(await erro(await postar(base, VENCIDAS, 'recado', { texto: 'oi' })), { status: 409, erro: 'atividade-parada' }) // backlog
  assert.deepEqual(await erro(await postar(base, 'nao-existe', 'recado', { texto: 'oi' })), { status: 404, erro: 'atividade-inexistente' })

  const sem = await servidor(raiz, { autorizar: false })
  assert.equal((await postar(sem.base, DEMO, 'recado', { texto: 'oi' })).status, 401, 'navegador sem a chave não escreve')
})

test('sessão parada: relança a Arquiteta com o recado como pedido, sem arquivo de recado e sem resposta prévia velha', async () => {
  const raiz = raizTemporaria()
  semPergunta(raiz, 'laboratorio')
  const pedido = join(sessoes(raiz), 'arq-laboratorio.pedido.json')
  // A relançada anterior deixou uma respostaPrevia no pedido: a ponte a entregaria na 1ª pergunta se ela ficasse.
  writeFileSync(pedido, JSON.stringify({ cmd: 'iniciar', projeto: { apelido: 'laboratorio', pasta: '/x' }, home: '/home/x', pedidoBase64: '', respostaPrevia: { tipo: 'gate-plano', texto: 'velha', aprovado: true } }))
  writeFileSync(join(sessoes(raiz), 'arq-laboratorio.jsonl'), `${JSON.stringify({ event: 'sessao', sessionId: 'sess-9', modelo: 'claude-sonnet-5' })}\n`)
  const { base, lancados } = await servidor(raiz, { viva: false })
  const r = await postar(base, LAB, 'recado', { texto: 'pare com essa abordagem' })
  assert.equal(r.status, 202)
  const j = (await r.json()) as { entrega: string; mensagem: string }
  assert.equal(j.entrega, 'relancada')
  assert.match(j.mensagem, /^A sessão estava parada: relancei a Arquiteta com o recado/)
  assert.deepEqual(lancados, [['arq-laboratorio', 'claude-sonnet-5', 'sess-9']], 'executando: segue no modelo em que a sessão estava')
  const novo = JSON.parse(readFileSync(pedido, 'utf8'))
  assert.equal(novo.respostaPrevia, undefined)
  assert.equal(novo.projeto.apelido, 'laboratorio', 'o resto do pedido anterior fica')
  const texto = Buffer.from(novo.pedidoBase64, 'base64').toString('utf8')
  assert.ok(texto.includes('pare com essa abordagem') && texto.includes('mandou um recado'))
  assert.equal(existsSync(recadoDe(raiz, 'laboratorio')), false, 'o recado vai no pedido, não em arquivo (a sessão nova começaria lendo-o duas vezes)')
})

test('sessão parada com pergunta aberta: recusa, nada é relançado e a pergunta fica', async () => {
  const raiz = raizTemporaria() // a pergunta da fixture está aberta
  writeFileSync(join(sessoes(raiz), 'arq-laboratorio.pedido.json'), JSON.stringify({ projeto: { apelido: 'laboratorio' } }))
  const { base, lancados } = await servidor(raiz, { viva: false })
  const r = await postar(base, LAB, 'pedir-cancelamento', { motivo: 'desisti' })
  assert.equal(r.status, 409)
  assert.equal(((await r.json()) as { erro: string }).erro, 'sessao-parada-com-pergunta')
  assert.deepEqual(lancados, [])
  assert.ok(existsSync(join(sessoes(raiz), 'arq-laboratorio.pergunta.json')))
})

// 25/10, sobras: a queda da VPS deixou bytes nulos no jsonl; a relançada ainda tem de achar a sessão a retomar.
test('sessão parada com bytes nulos no jsonl: relança retomando a última sessão, mesmo a colada atrás dos nulos', async () => {
  const raiz = raizTemporaria()
  semPergunta(raiz, 'laboratorio')
  writeFileSync(join(sessoes(raiz), 'arq-laboratorio.pedido.json'), JSON.stringify({ cmd: 'iniciar', projeto: { apelido: 'laboratorio', pasta: '/x' }, home: '/home/x', pedidoBase64: '' }))
  const nulos = '\0'.repeat(64)
  writeFileSync(
    join(sessoes(raiz), 'arq-laboratorio.jsonl'),
    [JSON.stringify({ event: 'sessao', sessionId: 'sess-velha', modelo: 'claude-opus-5' }), nulos, `${nulos}${JSON.stringify({ event: 'sessao', sessionId: 'sess-nova', modelo: 'claude-sonnet-5' })}`, nulos, ''].join('\n')
  )
  const { base, lancados } = await servidor(raiz, { viva: false })
  const r = await postar(base, LAB, 'recado', { texto: 'segue' })
  assert.equal(r.status, 202)
  assert.deepEqual(lancados, [['arq-laboratorio', 'claude-sonnet-5', 'sess-nova']])
})
