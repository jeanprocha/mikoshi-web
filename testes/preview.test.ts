// O preview da atividade (docs/PLANO-PREVIEW-DA-ATIVIDADE.md da v1): a plataforma
// serve o build e faz proxy da API que a ponte deixou de pé, a partir do
// `preview.json` da pasta da atividade.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { esperar, LAB, raizTemporaria, subirServidor } from './apoio.ts'

const raiz = raizTemporaria()
const pastaAtividade = join(raiz, 'atividades', LAB)
const base = await subirServidor(raiz)

// O build falso e a API falsa do preview.
const dist = mkdtempSync(join(tmpdir(), 'mikoshi-web-dist-'))
mkdirSync(join(dist, 'assets'))
writeFileSync(join(dist, 'index.html'), '<!doctype html><script src="/preview/x/assets/app.js"></script>')
writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)')
writeFileSync(join(raiz, 'segredo.txt'), 'não sai')
const recebidas: { metodo?: string; caminho?: string; cabecalhos: IncomingHttpHeaders; corpo: string }[] = []
const api = createServer((req, res) => {
  let corpo = ''
  req.on('data', (c) => (corpo += c)).on('end', () => {
    recebidas.push({ metodo: req.method, caminho: req.url, cabecalhos: req.headers, corpo })
    res.writeHead(201, { 'content-type': 'application/json' })
    res.end('{"data":{"ok":true}}')
  })
})
await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok))
after(() => api.close())
const portaApi = (api.address() as AddressInfo).port

const registrar = (pid: number) =>
  writeFileSync(join(pastaAtividade, 'preview.json'), JSON.stringify({ pid, base: `/preview/${LAB}/`, rotas: [{ prefixo: 'api/', porta: portaApi }, { prefixo: '', pasta: dist }] }))

test('preview: sem a barra final, redireciona mantendo a busca', async () => {
  registrar(process.pid)
  const r = await fetch(`${base}/preview/${LAB}?cliente=demo`, { redirect: 'manual' })
  assert.equal(r.status, 302)
  assert.equal(r.headers.get('location'), `/preview/${LAB}/?cliente=demo`)
})

test('preview: index, asset e rota do front (volta ao index.html)', async () => {
  registrar(process.pid)
  const index = await fetch(`${base}/preview/${LAB}/`)
  assert.equal(index.status, 200)
  assert.match(await index.text(), /assets\/app\.js/)
  const js = await fetch(`${base}/preview/${LAB}/assets/app.js`)
  assert.equal(js.headers.get('content-type'), 'text/javascript; charset=utf-8')
  assert.equal(await js.text(), 'console.log(1)')
  const rota = await fetch(`${base}/preview/${LAB}/configuracoes?aba=sobre`)
  assert.match(await rota.text(), /<!doctype html>/)
})

test('preview: caminho que tenta sair do build não sai', async () => {
  registrar(process.pid)
  for (const p of [`/preview/${LAB}/..%2F..%2F..%2Fsegredo.txt`, `/preview/${LAB}/%2e%2e/%2e%2e/segredo.txt`]) {
    const r = await fetch(base + p)
    assert.doesNotMatch(await r.text(), /não sai/, p)
  }
})

test('preview: a API vai por proxy, sem o caminho do preview na frente, com o host que o navegador vê', async () => {
  registrar(process.pid)
  recebidas.length = 0
  const get = await fetch(`${base}/preview/${LAB}/api/v1/inicio?x=1`)
  assert.equal(get.status, 201)
  const post = await fetch(`${base}/preview/${LAB}/api/v1/sessao/handoff`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"cliente":"demo"}' })
  assert.deepEqual(await post.json(), { data: { ok: true } })
  assert.equal(recebidas[0]?.caminho, '/api/v1/inicio?x=1')
  assert.equal(recebidas[0]?.cabecalhos['x-forwarded-host'], new URL(base).host)
  assert.equal(recebidas[1]?.metodo, 'POST')
  assert.equal(recebidas[1]?.corpo, '{"cliente":"demo"}')
})

test('preview: registro de processo morto, ou sem registro, é 404', async () => {
  const morto = spawn(process.execPath, ['-e', ''])
  await new Promise((ok) => morto.on('exit', ok))
  registrar(morto.pid!)
  assert.equal((await fetch(`${base}/preview/${LAB}/`)).status, 404)
  assert.equal((await fetch(`${base}/preview/nao-existe-2026/`)).status, 404)
})

test('derrubar: sem a chave, recusa', async () => {
  registrar(process.pid)
  const r = await fetch(`${base}/api/atividades/${LAB}/preview/derrubar`, { method: 'POST', body: '{}' })
  assert.equal(r.status, 401)
  assert.ok(existsSync(join(pastaAtividade, 'preview.json')))
})

test('derrubar: com a chave, o processo cai e o registro some', async () => {
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { autorizar: () => true, despachoMs: 0, intervaloMs: 100, pingMs: 60000 })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const liberado = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const filho = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform !== 'win32' })
  const saiu = new Promise((ok) => filho.on('exit', ok))
  registrar(filho.pid!)
  const r = await fetch(`${liberado}/api/atividades/${LAB}/preview/derrubar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { ok: true, derrubado: true })
  await Promise.race([saiu, esperar(5000)])
  assert.notEqual(filho.exitCode ?? filho.signalCode, null, 'o processo do preview caiu')
  assert.equal(existsSync(join(pastaAtividade, 'preview.json')), false)
  assert.equal((await fetch(`${liberado}/preview/${LAB}/`)).status, 404)
})
