import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { caminhoValido, LIMITE_BYTES, lerDocumento, listarDocumentos } from '../servidor/documentos.ts'
import { raizTemporaria, VENCIDAS } from './apoio.ts'

const raiz = raizTemporaria()
const pasta = join(raiz, 'backlog', VENCIDAS)

test('lista os documentos do método primeiro e as fases em ordem numérica', () => {
  const docs = listarDocumentos(pasta).map((d) => d.caminho)
  assert.deepEqual(docs.slice(0, 6), ['SPEC.md', 'PLAN.md', 'REVIEW.md', 'historico.md', 'JUIZ.md', 'atividade.json'])
  const fases = docs.filter((d) => d.startsWith('fases/fase-'))
  assert.deepEqual(fases, ['fases/fase-1.diff', 'fases/fase-2.diff', 'fases/fase-3.diff', 'fases/fase-4.diff', 'fases/fase-5.diff', 'fases/fase-6.diff', 'fases/fase-7.diff'])
  assert.ok(!docs.includes('sessao.jsonl'), 'o histórico tem rota própria')
})

test('tipo e número da fase de cada documento', () => {
  const docs = listarDocumentos(pasta)
  assert.equal(docs.find((d) => d.caminho === 'PLAN.md')?.tipo, 'markdown')
  const f3 = docs.find((d) => d.caminho === 'fases/fase-3.diff')
  assert.equal(f3?.tipo, 'diff')
  assert.equal(f3?.fase, 3)
  assert.equal(docs.find((d) => d.caminho === 'fases/review-7.md')?.fase, 7)
})

test('lê um documento', () => {
  const plan = lerDocumento(pasta, 'PLAN.md')!
  assert.match(plan.conteudo, /vencida/)
  assert.equal(plan.cortado, false)
  assert.match(lerDocumento(pasta, 'fases/fase-1.diff')!.conteudo, /^diff --git/m)
})

test('recusa caminho fora da pasta, absoluto, oculto ou de tipo desconhecido', () => {
  for (const c of ['../atividade.json', 'fases/../../x.md', '/etc/passwd', '..', 'fases/sub/x.md', '.env', 'sessao.jsonl', 'binario.exe', 'SPEC.md\0x']) {
    assert.equal(caminhoValido(c), false, c)
    assert.equal(lerDocumento(pasta, c), null, c)
  }
})

test('documento grande é cortado no limite e avisa', () => {
  writeFileSync(join(pasta, 'grande.txt'), 'x'.repeat(LIMITE_BYTES + 10))
  const d = lerDocumento(pasta, 'grande.txt')!
  assert.equal(d.cortado, true)
  assert.equal(d.conteudo.length, LIMITE_BYTES)
})
