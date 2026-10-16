import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { caminhoChaves, chaveValida, gravarChaves, hashDe, lerChaves } from '../servidor/chaves.ts'
import { criarServidor } from '../servidor/http.ts'
import { DEMO, raizTemporaria } from './apoio.ts'

const token = () => randomBytes(32).toString('hex')

test('chaves: só o hash fica no arquivo, e só o token certo vale', () => {
  const raiz = raizTemporaria()
  const t = token()
  assert.deepEqual(lerChaves(raiz), [], 'sem arquivo, nenhuma')
  gravarChaves(raiz, [{ nome: 'PC', hash: hashDe(t), criadaEm: '2026-10-16T12:00:00.000Z' }])
  const gravado = readFileSync(caminhoChaves(raiz), 'utf8')
  assert.ok(!gravado.includes(t), 'o token não vai para o disco')
  assert.equal(chaveValida(raiz, t)?.nome, 'PC')
  assert.equal(chaveValida(raiz, hashDe(t)), null, 'o hash não serve de chave')
  assert.equal(chaveValida(raiz, token()), null)
  assert.equal(chaveValida(raiz, 'curta'), null)
  assert.equal(chaveValida(raiz, undefined), null)
  writeFileSync(caminhoChaves(raiz), 'não é json')
  assert.equal(chaveValida(raiz, t), null, 'arquivo estragado não libera nada')
})

async function servidor(raiz: string) {
  // Sem `autorizar`: a trava de verdade, lendo ~/acessos/_web/chaves.json da raiz.
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, checarSessao: async () => false, lancar: async () => {} })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}

const postar = (url: string, corpo: unknown, chave?: string) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(chave ? { 'x-mikoshi-chave': chave } : {}) }, body: JSON.stringify(corpo) })

test('trava: sem chave liberada, nenhuma escrita passa e nada é gravado', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const p = JSON.parse(readFileSync(join(raiz, 'mikoshi-ponte/sessoes/arq-demo.pergunta.json'), 'utf8'))
  const gate = { tipo: 'gate', perguntaId: p.id, decisao: 'aprovar', comentario: '' }

  // Um processo local sem cabeçalho de origem (o caso de um agente na VPS).
  const semNada = await postar(`${base}/api/atividades/${DEMO}/responder`, gate)
  assert.equal(semNada.status, 401)
  assert.equal(((await semNada.json()) as { erro: string }).erro, 'sem-chave')
  assert.equal((await postar(`${base}/api/atividades/${DEMO}/responder`, gate, token())).status, 401, 'chave inventada')
  assert.equal((await postar(`${base}/api/projetos/sandbox/atividades`, { pedido: 'x' })).status, 401)
  assert.equal(existsSync(join(raiz, 'mikoshi-ponte/sessoes/arq-demo.resposta.json')), false)
  assert.equal(existsSync(join(raiz, 'mikoshi-ponte/sessoes/arq-sandbox.pedido.json')), false)

  const estado = (await (await fetch(`${base}/api/chave`)).json()) as { liberado: boolean }
  assert.equal(estado.liberado, false)
})

test('trava: com o navegador liberado, escreve; revogado, para de novo', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const t = token()
  gravarChaves(raiz, [{ nome: 'PC do Jean', hash: hashDe(t), criadaEm: new Date().toISOString() }])

  const estado = (await (await fetch(`${base}/api/chave`, { headers: { 'x-mikoshi-chave': t } })).json()) as { liberado: boolean; nome: string }
  assert.deepEqual(estado, { liberado: true, nome: 'PC do Jean' })
  assert.equal((await postar(`${base}/api/projetos/sandbox/atividades`, { pedido: 'duplicar' }, t)).status, 202)

  gravarChaves(raiz, [])
  assert.equal((await postar(`${base}/api/projetos/sandbox/atividades`, { pedido: 'duplicar' }, t)).status, 401, 'revogada vale na hora')
})
