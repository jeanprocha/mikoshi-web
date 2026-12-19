// O preview da atividade (docs/PLANO-PREVIEW-DA-ATIVIDADE.md da v1): a plataforma
// serve o build e faz proxy da API que a ponte deixou de pé, a partir do
// `preview.json` da pasta da atividade.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { DEMO, esperar, LAB, raizTemporaria, subirServidor } from './apoio.ts'

const raiz = raizTemporaria()
const pastaAtividade = join(raiz, 'atividades', LAB)
const pastaDemo = join(raiz, 'atividades', DEMO)

// 19/12: o preview só serve o que é do PROJETO da atividade (ou dela). O projeto de teste mora na raiz temporária, e o build falso dentro dele.
const projeto = join(raiz, 'proj')
const gravarProjetos = (...extras: object[]) =>
  writeFileSync(join(raiz, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: 'laboratorio', pasta: projeto }, { apelido: 'demo', pasta: projeto }, ...extras]))
mkdirSync(projeto)
gravarProjetos()
const base = await subirServidor(raiz)

// O build falso e a API falsa do preview.
const dist = join(projeto, 'dist')
mkdirSync(dist)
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

// O processo "do preview": um filho com o diretório de trabalho DENTRO do projeto, como o `sh -c` do comando do preview (cwd = o repositório).
const tmpdirDeTeste = () => tmpdir()
const filhos: ReturnType<typeof spawn>[] = []
const filho = (cwd: string) => {
  const f = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', cwd, detached: process.platform !== 'win32' })
  filhos.push(f)
  return f
}
after(() => filhos.forEach((f) => f.exitCode === null && f.kill('SIGKILL')))
const doProjeto = filho(projeto)
await esperar(150) // o /proc/<pid>/cwd só aparece depois do exec

const registrar = (pid: number, rotas: object[] = [{ prefixo: 'api/', porta: portaApi }, { prefixo: '', pasta: dist }], pasta = pastaAtividade) =>
  writeFileSync(join(pasta, 'preview.json'), JSON.stringify({ pid, base: `/preview/${LAB}/`, rotas }))

test('preview: sem a barra final, redireciona mantendo a busca', async () => {
  registrar(doProjeto.pid!)
  const r = await fetch(`${base}/preview/${LAB}?cliente=demo`, { redirect: 'manual' })
  assert.equal(r.status, 302)
  assert.equal(r.headers.get('location'), `/preview/${LAB}/?cliente=demo`)
})

test('preview: index, asset e rota do front (volta ao index.html)', async () => {
  registrar(doProjeto.pid!)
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
  registrar(doProjeto.pid!)
  for (const p of [`/preview/${LAB}/..%2F..%2F..%2Fsegredo.txt`, `/preview/${LAB}/%2e%2e/%2e%2e/segredo.txt`]) {
    const r = await fetch(base + p)
    assert.doesNotMatch(await r.text(), /não sai/, p)
  }
})

test('preview: a API vai por proxy, sem o caminho do preview na frente, com o host que o navegador vê', async () => {
  registrar(doProjeto.pid!)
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
  registrar(doProjeto.pid!)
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
  const alvo = filho(projeto)
  await esperar(150)
  const saiu = new Promise((ok) => alvo.on('exit', ok))
  registrar(alvo.pid!)
  const r = await fetch(`${liberado}/api/atividades/${LAB}/preview/derrubar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { ok: true, derrubado: true })
  await Promise.race([saiu, esperar(5000)])
  assert.notEqual(alvo.exitCode ?? alvo.signalCode, null, 'o processo do preview caiu')
  assert.equal(existsSync(join(pastaAtividade, 'preview.json')), false)
  assert.equal((await fetch(`${liberado}/preview/${LAB}/`)).status, 404)
})

// ---- 19/12: o `preview.json` é dado não confiável ----

const liberado = async () => {
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { autorizar: () => true, despachoMs: 0, intervaloMs: 100, pingMs: 60000 })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}
const derrubar = async (url: string, slug: string) =>
  fetch(`${url}/api/atividades/${slug}/preview/derrubar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
const get = (slug: string, caminho: string) => fetch(`${base}/preview/${slug}/${caminho}`)
const viva = (f: ReturnType<typeof spawn>) => f.exitCode === null && f.signalCode === null

test('preview: pasta fora do projeto (mesmo com pid vivo) é 404', async () => {
  const fora = join(raiz, 'fora')
  mkdirSync(fora)
  writeFileSync(join(fora, 'index.html'), 'FORA')
  registrar(doProjeto.pid!, [{ prefixo: '', pasta: fora }])
  const r = await get(LAB, '')
  assert.equal(r.status, 404)
  assert.doesNotMatch(await r.text(), /FORA/)
  // nem a raiz inteira, nem uma pasta relativa
  for (const pasta of [raiz, '/', 'dist']) {
    registrar(doProjeto.pid!, [{ prefixo: '', pasta }])
    assert.equal((await get(LAB, 'segredo.txt')).status, 404, pasta)
  }
})

test('preview: a própria pasta da atividade também vale como raiz', async () => {
  const pasta = join(pastaAtividade, 'build')
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'index.html'), 'DA ATIVIDADE')
  registrar(doProjeto.pid!, [{ prefixo: '', pasta }])
  assert.equal(await (await get(LAB, '')).text(), 'DA ATIVIDADE')
})

test('preview: link dentro do build que sai da pasta não serve o alvo', async () => {
  symlinkSync(join(raiz, 'segredo.txt'), join(dist, 'atalho.txt'))
  symlinkSync(raiz, join(dist, 'raiz'))
  registrar(doProjeto.pid!)
  for (const p of ['atalho.txt', 'raiz/segredo.txt']) {
    const r = await get(LAB, p)
    assert.doesNotMatch(await r.text(), /não sai/, p)
  }
  // `..` no caminho pedido, de todas as formas
  for (const p of ['..%2Fsegredo.txt', '%2e%2e%2f%2e%2e%2fsegredo.txt', '..%5c..%5csegredo.txt', 'assets/..%2f..%2f..%2fsegredo.txt']) {
    assert.doesNotMatch(await (await get(LAB, p)).text(), /não sai/, p)
  }
})

test('preview: pasta de segredos da casa nunca é servida, nem por link nem como raiz, mesmo com o projeto sendo a casa', async () => {
  mkdirSync(join(raiz, 'acessos'), { recursive: true })
  writeFileSync(join(raiz, 'acessos', 'chave.txt'), 'SEGREDO-DA-CASA')
  mkdirSync(join(raiz, 'proj2', 'dist'), { recursive: true })
  writeFileSync(join(raiz, 'proj2', 'dist', 'index.html'), 'BUILD')
  symlinkSync(join(raiz, 'acessos'), join(raiz, 'proj2', 'dist', 'ac'))
  // o projeto da DEMO é a casa inteira: tudo é "dentro do projeto", e só a lista de pastas proibidas protege
  gravarProjetos()
  writeFileSync(join(raiz, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: 'laboratorio', pasta: raiz }, { apelido: 'demo', pasta: projeto }]))
  try {
    registrar(doProjeto.pid!, [{ prefixo: '', pasta: join(raiz, 'acessos') }])
    const direto = await get(LAB, 'chave.txt')
    assert.equal(direto.status, 404)
    registrar(doProjeto.pid!, [{ prefixo: '', pasta: join(raiz, 'proj2', 'dist') }])
    assert.equal(await (await get(LAB, '')).text(), 'BUILD')
    const porLink = await (await get(LAB, 'ac/chave.txt')).text()
    assert.doesNotMatch(porLink, /SEGREDO-DA-CASA/)
  } finally {
    gravarProjetos()
  }
})

// 19/12 (ajuste): na REIN a ponte liga `<atividade>/preview-cache/build` por link ao `build/` do cache comum, e a rota estática nomeia
// a pasta por esse link; o real fica fora do projeto. Só a FICHA do projeto (não o preview.json da atividade) abre essa raiz extra.
test('preview: pasta no build/ do cache comum só vale com a ficha do projeto, e nunca a raiz do cache', async () => {
  const cache = join(raiz, 'cache-comum')
  const outro = join(raiz, 'cache-outro')
  for (const c of [cache, outro]) {
    mkdirSync(join(c, 'build', 'x', 'dist'), { recursive: true })
    writeFileSync(join(c, 'build', 'x', 'dist', 'index.html'), `BUILD ${c === cache ? 'COMUM' : 'OUTRO'}`)
    writeFileSync(join(c, 'copia.segredo'), 'SEGREDO-DA-COPIA')
    writeFileSync(join(c, 'copia.json'), '{}')
  }
  // a rota nominal passa pelo link da atividade, como na ponte
  const ligar = (c: string) => {
    rmSync(join(pastaAtividade, 'preview-cache'), { recursive: true, force: true })
    mkdirSync(join(pastaAtividade, 'preview-cache'), { recursive: true })
    symlinkSync(join(c, 'build'), join(pastaAtividade, 'preview-cache', 'build'))
  }
  const nominal = join(pastaAtividade, 'preview-cache', 'build', 'x', 'dist')
  const ficha = join(projeto, 'docs', '.IA', 'environment', 'preview.json')
  const gravarFicha = (conteudo: string) => {
    mkdirSync(join(projeto, 'docs', '.IA', 'environment'), { recursive: true })
    writeFileSync(ficha, conteudo)
  }
  const antes = process.env.PREVIEW_CACHE_DIR
  process.env.PREVIEW_CACHE_DIR = cache // o "padrão" deste teste, no lugar do ~/.cache do usuário
  try {
    ligar(cache)
    registrar(doProjeto.pid!, [{ prefixo: '', pasta: nominal }])
    // c. sem ficha: nada muda, 404
    assert.equal((await get(LAB, '')).status, 404)
    // a. com ficha (sem env): vale o cache da plataforma
    gravarFicha(JSON.stringify({ comando: 'x' }))
    const a = await get(LAB, '')
    assert.equal(a.status, 200)
    assert.equal(await a.text(), 'BUILD COMUM')
    // ficha ilegível não abre nada
    gravarFicha('{ não é json')
    assert.equal((await get(LAB, '')).status, 404)
    // b. env da ficha aponta outro cache
    gravarFicha(JSON.stringify({ comando: 'x', env: { PREVIEW_CACHE_DIR: outro } }))
    ligar(outro)
    assert.equal(await (await get(LAB, '')).text(), 'BUILD OUTRO')
    // b. valor relativo ou que não é texto cai no padrão (o da plataforma): o link ainda é do "outro", então 404; ligando ao comum, 200
    for (const valor of ['cache-outro', 7, null, ['x'], '']) {
      gravarFicha(JSON.stringify({ comando: 'x', env: { PREVIEW_CACHE_DIR: valor } }))
      ligar(outro)
      assert.equal((await get(LAB, '')).status, 404, `outro com ${JSON.stringify(valor)}`)
      ligar(cache)
      assert.equal(await (await get(LAB, '')).text(), 'BUILD COMUM', `padrão com ${JSON.stringify(valor)}`)
    }
    // d. a raiz do cache e uma pasta com o segredo da cópia, fora de build/, nunca
    gravarFicha(JSON.stringify({ comando: 'x' }))
    for (const pasta of [cache, join(cache, 'copia.segredo'), join(cache, 'build', '..'), join(raiz, 'cache-comum')]) {
      registrar(doProjeto.pid!, [{ prefixo: '', pasta }])
      for (const p of ['', 'copia.segredo', 'copia.json']) assert.equal((await get(LAB, p)).status, 404, `${pasta} ${p}`)
    }
    // d. link no projeto/atividade para a raiz do cache: o real é a raiz, recusada
    symlinkSync(cache, join(pastaAtividade, 'raiz-do-cache'))
    registrar(doProjeto.pid!, [{ prefixo: '', pasta: join(pastaAtividade, 'raiz-do-cache') }])
    assert.equal((await get(LAB, 'copia.segredo')).status, 404)
    // f. link dentro do build/ que sai: o arquivo não serve (nem o segredo da cópia, que mora ao lado do build/)
    symlinkSync(join(cache, 'copia.segredo'), join(cache, 'build', 'x', 'dist', 'segredo-da-copia'))
    symlinkSync(join(raiz, 'segredo.txt'), join(cache, 'build', 'x', 'dist', 'atalho.txt'))
    symlinkSync(cache, join(cache, 'build', 'x', 'dist', 'cache'))
    registrar(doProjeto.pid!, [{ prefixo: '', pasta: nominal }])
    for (const p of ['segredo-da-copia', 'atalho.txt', 'cache/copia.segredo', '..%2F..%2F..%2Fcopia.segredo']) {
      const t = await (await get(LAB, p)).text()
      assert.doesNotMatch(t, /SEGREDO-DA-COPIA|não sai/, p)
    }
    // o pid continua conferido só contra projeto e atividade: um processo com cwd no cache não é "do projeto"
    const noCache = filho(join(cache, 'build'))
    await esperar(150)
    registrar(noCache.pid!, [{ prefixo: '', pasta: nominal }])
    assert.equal((await get(LAB, '')).status, 404)
    // e) cache da ficha dentro de pasta proibida: a proibição vale por cima
    const proibida = join(raiz, '.config', 'cache-x')
    mkdirSync(join(proibida, 'build', 'x', 'dist'), { recursive: true })
    writeFileSync(join(proibida, 'build', 'x', 'dist', 'index.html'), 'EM-CONFIG')
    gravarFicha(JSON.stringify({ comando: 'x', env: { PREVIEW_CACHE_DIR: proibida } }))
    ligar(proibida)
    registrar(doProjeto.pid!, [{ prefixo: '', pasta: nominal }])
    const e = await get(LAB, '')
    assert.equal(e.status, 404)
    assert.doesNotMatch(await e.text(), /EM-CONFIG/)
  } finally {
    if (antes === undefined) delete process.env.PREVIEW_CACHE_DIR
    else process.env.PREVIEW_CACHE_DIR = antes
    rmSync(join(projeto, 'docs'), { recursive: true, force: true })
    rmSync(join(pastaAtividade, 'preview-cache'), { recursive: true, force: true })
    rmSync(join(pastaAtividade, 'raiz-do-cache'), { force: true })
  }
})

test('preview: porta abaixo de 1024, fora da faixa, não inteira e a da própria web são recusadas; a legítima passa', async () => {
  const portaDaWeb = Number(new URL(base).port)
  for (const porta of [80, 1023, 0, 65536, 12.5, '8080', null, portaDaWeb]) {
    registrar(doProjeto.pid!, [{ prefixo: '', porta }])
    assert.equal((await get(LAB, 'x')).status, 404, String(porta))
  }
  recebidas.length = 0
  registrar(doProjeto.pid!)
  assert.equal((await get(LAB, 'api/v1/inicio')).status, 201)
  assert.equal(recebidas.length, 1)
})

test('preview: pid vivo que não é de um processo do projeto não é um preview de pé', async () => {
  const alheio = filho(tmpdirDeTeste())
  await esperar(150)
  registrar(alheio.pid!)
  assert.equal((await get(LAB, '')).status, 404)
  const det = (await (await fetch(`${base}/api/atividades/${LAB}`)).json()) as { preview?: { dePe?: unknown } }
  assert.notEqual(det.preview?.dePe, true)
})

test('preview: atividade de instância dá 404 sem ler o registro, e derrubar não mata nada', async () => {
  // a DEMO passa a ter executor: sem `pista`, vale "instancia" (o preview dela está no notebook, não nesta VPS)
  writeFileSync(join(raiz, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: 'laboratorio', pasta: projeto }, { apelido: 'demo', pasta: projeto, executor: 'notebook' }]))
  const alvo = filho(projeto)
  await esperar(150)
  try {
    registrar(alvo.pid!, [{ prefixo: '', pasta: dist }], pastaDemo)
    assert.equal((await get(DEMO, '')).status, 404)
    const url = await liberado()
    const r = await derrubar(url, DEMO)
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { ok: true, derrubado: false })
    await esperar(300)
    assert.ok(viva(alvo), 'o processo de outra máquina não é tocado')
    assert.ok(existsSync(join(pastaDemo, 'preview.json')), 'o espelho fica como está')
    // a pista `vps` da mesma atividade volta a valer o preview de sempre
    const a = JSON.parse(readFileSync(join(pastaDemo, 'atividade.json'), 'utf8'))
    writeFileSync(join(pastaDemo, 'atividade.json'), JSON.stringify({ ...a, pista: 'vps' }))
    assert.equal((await get(DEMO, '')).status, 200)
  } finally {
    gravarProjetos()
  }
})

test('derrubar: pid cujo diretório de trabalho está fora do projeto, o da web e o init não são mortos', async () => {
  const url = await liberado()
  const alheio = filho(tmpdirDeTeste())
  await esperar(150)
  for (const pid of [alheio.pid!, process.pid, process.ppid]) {
    registrar(pid)
    const r = await derrubar(url, LAB)
    assert.equal(r.status, 409, String(pid))
    assert.equal(((await r.json()) as { erro?: string }).erro, 'preview-nao-conferido')
  }
  assert.ok(viva(alheio), 'o processo alheio segue vivo')
  assert.ok(existsSync(join(pastaAtividade, 'preview.json')))
  // pid 1: sem permissão para sequer sondá-lo (`kill(1, 0)` dá EPERM), então vale "sem preview de pé" e nada é morto
  registrar(1)
  const r = await derrubar(url, LAB)
  assert.deepEqual(await r.json(), { ok: true, derrubado: false })
})
