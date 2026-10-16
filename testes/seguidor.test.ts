import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { seguir } from '../servidor/seguidor.ts'
import { esperar } from './apoio.ts'

const dir = mkdtempSync(join(tmpdir(), 'mikoshi-seguidor-'))
after(() => rmSync(dir, { recursive: true, force: true }))

function coletar(arquivo: string, desdeSeq = 0) {
  const linhas: Array<[number, string]> = []
  let reinicios = 0
  const parar = seguir({ arquivo, desdeSeq, intervaloMs: 30, aoLinha: (l, s) => linhas.push([s, l]), aoReiniciar: () => reinicios++ })
  after(parar)
  return { linhas, reinicios: () => reinicios, parar }
}

async function ate(cond: () => boolean, ms = 2000) {
  const fim = Date.now() + ms
  while (!cond()) {
    if (Date.now() > fim) throw new Error('tempo esgotado')
    await esperar(20)
  }
}

test('lê o que já existe e depois o que chega', async () => {
  const f = join(dir, 'a.jsonl')
  writeFileSync(f, 'um\ndois\n')
  const c = coletar(f)
  await ate(() => c.linhas.length === 2)
  appendFileSync(f, 'tres\n')
  await ate(() => c.linhas.length === 3)
  assert.deepEqual(c.linhas, [[0, 'um'], [1, 'dois'], [2, 'tres']])
})

test('linha escrita pela metade só sai quando completa', async () => {
  const f = join(dir, 'b.jsonl')
  writeFileSync(f, '{"event":"te')
  const c = coletar(f)
  await esperar(150)
  assert.equal(c.linhas.length, 0)
  appendFileSync(f, 'xto"}\n')
  await ate(() => c.linhas.length === 1)
  assert.deepEqual(c.linhas[0], [0, '{"event":"texto"}'])
})

test('caractere de dois bytes partido entre duas escritas não corrompe', async () => {
  const f = join(dir, 'c.jsonl')
  const bytes = Buffer.from('ação\n', 'utf8')
  const corte = bytes.indexOf(0xc3) + 1 // no meio do "ç"
  writeFileSync(f, bytes.subarray(0, corte))
  const c = coletar(f)
  await esperar(100)
  appendFileSync(f, bytes.subarray(corte))
  await ate(() => c.linhas.length === 1)
  assert.equal(c.linhas[0]?.[1], 'ação')
})

test('desdeSeq pula as linhas antigas mas mantém a numeração', async () => {
  const f = join(dir, 'd.jsonl')
  writeFileSync(f, 'a\nb\nc\n')
  const c = coletar(f, 2)
  await ate(() => c.linhas.length === 1)
  assert.deepEqual(c.linhas, [[2, 'c']])
})

test('arquivo que encolhe recomeça do zero e avisa', async () => {
  const f = join(dir, 'e.jsonl')
  writeFileSync(f, 'velha 1\nvelha 2\n')
  const c = coletar(f)
  await ate(() => c.linhas.length === 2)
  writeFileSync(f, 'nova\n')
  await ate(() => c.reinicios() === 1 && c.linhas.length === 3)
  assert.deepEqual(c.linhas.at(-1), [0, 'nova'])
})

test('arquivo que ainda não existe é seguido quando aparece', async () => {
  const f = join(dir, 'f.jsonl')
  const c = coletar(f)
  await esperar(100)
  writeFileSync(f, 'chegou\n')
  await ate(() => c.linhas.length === 1)
  assert.deepEqual(c.linhas[0], [0, 'chegou'])
})

test('depois de parar não entrega mais nada', async () => {
  const f = join(dir, 'g.jsonl')
  writeFileSync(f, 'x\n')
  const c = coletar(f)
  await ate(() => c.linhas.length === 1)
  c.parar()
  appendFileSync(f, 'y\n')
  await esperar(150)
  assert.equal(c.linhas.length, 1)
})
