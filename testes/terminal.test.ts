import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { type CriadorDePty, LIMITE_ENTRADA, MAX_TERMINAIS, type ProcessoPty } from '../servidor/terminal.ts'
import { esperar, raizTemporaria } from './apoio.ts'

// O terminal da web (31/10): as rotas, o buffer de reconexão, os limites e a chave. O shell é um dublê (o PTY de verdade é o
// ajudante em Python, que só existe na VPS).

type Falso = ProcessoPty & { pasta: string; colunas: number; linhas: number; recebido: string[]; tamanhos: [number, number][]; morto: boolean; emitir: (t: string) => void; terminar: (c: number | null) => void }

function ptyFalso() {
  const criados: Falso[] = []
  const criar: CriadorDePty = ({ pasta, colunas, linhas }) => {
    let saida: ((d: Buffer) => void) | null = null
    let fim: ((c: number | null) => void) | null = null
    const p: Falso = {
      pasta,
      colunas,
      linhas,
      recebido: [],
      tamanhos: [],
      morto: false,
      escrever(d) {
        this.recebido.push(d.toString('utf8'))
        saida?.(Buffer.from(`eco:${d.toString('utf8')}`))
      },
      redimensionar(c, l) {
        this.tamanhos.push([c, l])
      },
      matar() {
        this.morto = true
        fim?.(0)
      },
      aoSaida: (cb) => void (saida = cb),
      aoFim: (cb) => void (fim = cb),
      emitir: (t) => saida?.(Buffer.from(t)),
      terminar: (c) => fim?.(c)
    }
    criados.push(p)
    return p
  }
  return { criar, criados }
}

async function servidor(raiz: string, { autorizar = true, terminal = null as CriadorDePty | null, buffer = undefined as number | undefined } = {}) {
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, despachoMs: 0, varreduraMs: 0, checarSessao: async () => false, autorizar: () => autorizar, systemd: null, terminal, terminalBuffer: buffer })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return { base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, s }
}

const postar = (base: string, caminho: string, corpo: unknown = {}) => fetch(`${base}/api/terminais${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
const criarTerminal = async (base: string, corpo: unknown = {}) => (await (await postar(base, '', corpo)).json()) as { ok: boolean; terminal: { id: string; titulo: string; colunas: number; linhas: number; vivo: boolean } }

/** Lê o fluxo NDJSON de um terminal: junta as linhas à medida que chegam. */
async function fluxo(base: string, id: string, desde = 0) {
  const ac = new AbortController()
  const r = await fetch(`${base}/api/terminais/${id}/saida?desde=${desde}`, { signal: ac.signal })
  assert.equal(r.status, 200)
  assert.match(r.headers.get('content-type') ?? '', /ndjson/)
  const linhas: any[] = []
  const leitor = r.body!.getReader()
  const dec = new TextDecoder()
  let resto = ''
  const fim = (async () => {
    try {
      for (;;) {
        const { value, done } = await leitor.read()
        if (done) return
        resto += dec.decode(value, { stream: true })
        const partes = resto.split('\n')
        resto = partes.pop()!
        for (const p of partes) if (p.trim()) linhas.push(JSON.parse(p))
      }
    } catch {
      /* cancelado */
    }
  })()
  const ate = async (cond: () => boolean, ms = 2000) => {
    const limite = Date.now() + ms
    while (!cond() && Date.now() < limite) await esperar(15)
    assert.ok(cond(), `o fluxo não chegou lá: ${JSON.stringify(linhas)}`)
  }
  const texto = () => linhas.filter((l) => l.dados).map((l) => Buffer.from(l.dados, 'base64').toString('utf8')).join('')
  return { linhas, ate, texto, fechar: () => ac.abort(), fim }
}

test('terminal: sem criador de PTY (fora da VPS) é 503 e a lista diz que não há; com criador a lista começa vazia', async () => {
  const { base } = await servidor(raizTemporaria())
  const r = await postar(base, '')
  assert.equal(r.status, 503)
  assert.equal(((await r.json()) as { erro: string }).erro, 'sem-terminal')
  const lista = await fetch(`${base}/api/terminais`)
  assert.deepEqual(await lista.json(), { disponivel: false, terminais: [] })
  const falso = ptyFalso()
  const com = await servidor(raizTemporaria(), { terminal: falso.criar })
  assert.deepEqual(await (await fetch(`${com.base}/api/terminais`)).json(), { disponivel: true, terminais: [] })
})

test('terminal: sem a chave nada abre, nada lista e nada sai — leitura inclusive', async () => {
  const falso = ptyFalso()
  const raiz = raizTemporaria()
  const livre = await servidor(raiz, { terminal: falso.criar })
  const { terminal } = await criarTerminal(livre.base)
  const sem = await servidor(raiz, { autorizar: false, terminal: falso.criar })
  for (const [metodo, caminho] of [['POST', ''], ['GET', ''], ['GET', `/${terminal.id}/saida`], ['POST', `/${terminal.id}/entrada`], ['POST', `/${terminal.id}/tamanho`], ['POST', `/${terminal.id}/fechar`]] as const) {
    const r = await fetch(`${sem.base}/api/terminais${caminho}`, { method: metodo, headers: { 'content-type': 'application/json' }, ...(metodo === 'POST' ? { body: '{}' } : {}) })
    assert.equal(r.status, 401, `${metodo} ${caminho}`)
  }
  // De outra origem também não, mesmo com a chave.
  const outra = await fetch(`${livre.base}/api/terminais`, { headers: { origin: 'http://evil.example' } })
  assert.equal(outra.status, 403)
  const outraEscrita = await fetch(`${livre.base}/api/terminais`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.example' }, body: '{}' })
  assert.equal(outraEscrita.status, 403)
  assert.equal(falso.criados.length, 1, 'nenhum shell nasceu pelas recusadas')
})

test('terminal: abre na pasta projetos, com o tamanho pedido (o inválido volta ao padrão) e título por ordem', async () => {
  const falso = ptyFalso()
  const raiz = raizTemporaria()
  mkdirSync(join(raiz, 'projetos'), { recursive: true })
  const { base } = await servidor(raiz, { terminal: falso.criar })
  const a = await criarTerminal(base, { colunas: 120, linhas: 30 })
  assert.match(a.terminal.id, /^t[0-9a-f]{8}$/)
  assert.deepEqual([a.terminal.titulo, a.terminal.colunas, a.terminal.linhas, a.terminal.vivo], ['terminal 1', 120, 30, true])
  const b = await criarTerminal(base, { colunas: 5000, linhas: 'x' })
  assert.deepEqual([b.terminal.titulo, b.terminal.colunas, b.terminal.linhas], ['terminal 2', 80, 24])
  assert.equal(falso.criados[0]!.pasta, join(raiz, 'projetos'))
  const lista = (await (await fetch(`${base}/api/terminais`)).json()) as { terminais: { id: string }[] }
  assert.deepEqual(lista.terminais.map((t) => t.id), [a.terminal.id, b.terminal.id])
})

test('terminal: a saída vem em NDJSON com o deslocamento; o que o shell escreveu antes de conectar é reenviado; a entrada chega ao shell; reconectar com ?desde pega só o novo', async () => {
  const falso = ptyFalso()
  const { base } = await servidor(raizTemporaria(), { terminal: falso.criar })
  const { terminal } = await criarTerminal(base)
  const sh = falso.criados[0]!
  sh.emitir('olá ')
  sh.emitir('mundo')
  const f = await fluxo(base, terminal.id)
  await f.ate(() => f.texto() === 'olá mundo')
  assert.deepEqual(f.linhas.map((l) => l.de), [0], 'o que já havia vem numa linha só, do byte 0')
  sh.emitir('!')
  await f.ate(() => f.texto() === 'olá mundo!')
  assert.equal(f.linhas.at(-1)!.de, Buffer.byteLength('olá mundo'), 'o deslocamento conta bytes, não letras')
  const r = await postar(base, `/${terminal.id}/entrada`, { dados: 'ls\r' })
  assert.equal(r.status, 200)
  assert.deepEqual(sh.recebido, ['ls\r'])
  await f.ate(() => f.texto().endsWith('eco:ls\r'))
  const total = Buffer.byteLength(f.texto())
  f.fechar()
  sh.emitir('novo')
  const g = await fluxo(base, terminal.id, total)
  await g.ate(() => g.texto() === 'novo')
  assert.equal(g.linhas[0].de, total)
  assert.equal(g.linhas.some((l) => l.perdeu), false)
  g.fechar()
})

test('terminal: o buffer guarda só o teto; quem reconecta do começo ganha {perdeu} e o que ficou', async () => {
  const falso = ptyFalso()
  const { base } = await servidor(raizTemporaria(), { terminal: falso.criar, buffer: 10 })
  const { terminal } = await criarTerminal(base)
  const sh = falso.criados[0]!
  for (const t of ['aaaaaaaa', 'bbbbbbbb', 'cccccccc']) sh.emitir(t)
  const f = await fluxo(base, terminal.id, 0)
  await f.ate(() => f.linhas.some((l) => l.dados))
  assert.deepEqual(f.linhas[0], { perdeu: true, de: 16 }, 'só o último pedaço coube (os pedaços saem inteiros)')
  assert.equal(f.texto(), 'cccccccc')
  f.fechar()
})

test('terminal: tamanho vai ao shell (o inválido é ignorado); o fim do shell fecha o fluxo com o código e a entrada passa a ser 409', async () => {
  const falso = ptyFalso()
  const { base } = await servidor(raizTemporaria(), { terminal: falso.criar })
  const { terminal } = await criarTerminal(base)
  const sh = falso.criados[0]!
  assert.equal((await postar(base, `/${terminal.id}/tamanho`, { colunas: 132, linhas: 43 })).status, 200)
  assert.deepEqual(sh.tamanhos.at(-1), [132, 43])
  await postar(base, `/${terminal.id}/tamanho`, { colunas: 'a', linhas: 99999 })
  assert.deepEqual(sh.tamanhos.at(-1), [132, 43], 'o que não vale mantém o tamanho')
  // O terminal novo ainda não escreveu nada: o fluxo tem que abrir mesmo assim (os cabeçalhos saem sem esperar o primeiro byte).
  const f = await fluxo(base, terminal.id)
  sh.terminar(3)
  await f.ate(() => f.linhas.some((l) => 'fim' in l))
  assert.equal(f.linhas.at(-1).fim, 3)
  await f.fim
  const lista = (await (await fetch(`${base}/api/terminais`)).json()) as { terminais: { vivo: boolean; codigo: number | null }[] }
  assert.deepEqual([lista.terminais[0]!.vivo, lista.terminais[0]!.codigo], [false, 3])
  const r = await postar(base, `/${terminal.id}/entrada`, { dados: 'x' })
  assert.equal(r.status, 409)
  // Quem conecta depois do fim recebe o que ficou e o fim, e a resposta acaba.
  const g = await fluxo(base, terminal.id)
  await g.ate(() => g.linhas.some((l) => 'fim' in l))
  await g.fim
})

test('terminal: fechar mata o shell e tira a aba da lista; entrada inválida, id que não existe e o teto de abas', async () => {
  const falso = ptyFalso()
  const { base } = await servidor(raizTemporaria(), { terminal: falso.criar })
  const { terminal } = await criarTerminal(base)
  assert.equal((await postar(base, `/${terminal.id}/entrada`, { dados: 5 })).status, 400)
  assert.equal((await postar(base, `/${terminal.id}/entrada`, { dados: 'x'.repeat(LIMITE_ENTRADA + 1) })).status, 400)
  assert.equal((await postar(base, `/${terminal.id}/entrada`, { dados: 'x'.repeat(LIMITE_ENTRADA) })).status, 200, 'o teto cabe')
  assert.equal((await postar(base, '/tdeadbeef/entrada', { dados: 'x' })).status, 404)
  assert.equal((await fetch(`${base}/api/terminais/tdeadbeef/saida`)).status, 404)
  assert.equal((await fetch(`${base}/api/terminais/nao-e-um-id/saida`)).status, 404, 'id fora do formato nem chega ao gerenciador')
  const f = await fluxo(base, terminal.id)
  assert.equal((await postar(base, `/${terminal.id}/fechar`)).status, 200)
  assert.equal(falso.criados[0]!.morto, true)
  await f.ate(() => f.linhas.some((l) => 'fim' in l))
  assert.deepEqual(await (await fetch(`${base}/api/terminais`)).json(), { disponivel: true, terminais: [] })
  assert.equal((await postar(base, `/${terminal.id}/fechar`)).status, 404)
  for (let i = 0; i < MAX_TERMINAIS; i++) assert.equal((await postar(base, '')).status, 201)
  const demais = await postar(base, '')
  assert.equal(demais.status, 409)
  assert.equal(((await demais.json()) as { erro: string }).erro, 'terminais-demais')
})

test('terminal: fechar o servidor derruba todos os shells', async () => {
  const falso = ptyFalso()
  const { base, s } = await servidor(raizTemporaria(), { terminal: falso.criar })
  await criarTerminal(base)
  await criarTerminal(base)
  s.closeAllConnections()
  await new Promise<void>((ok) => s.close(() => ok()))
  assert.deepEqual(falso.criados.map((c) => c.morto), [true, true])
})
