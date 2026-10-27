import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { caminhoValido, LIMITE_BYTES, lerDocumento, listarDocumentos } from '../servidor/documentos.ts'
import { EM_FECHAMENTO, EM_QA, EM_TRIAGEM, raizTemporaria, VENCIDAS } from './apoio.ts'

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

test('G.29: QA.md, qa.json, pendencias.json e triagem.json vêm depois do REVIEW e antes do histórico', () => {
  const dir = (slug: string) => join(raiz, 'atividades', slug)
  const topo = (slug: string) => listarDocumentos(dir(slug)).map((d) => d.caminho).filter((c) => !c.startsWith('fases/'))
  assert.deepEqual(topo(EM_FECHAMENTO), ['SPEC.md', 'PLAN.md', 'REVIEW.md', 'QA.md', 'qa.json', 'pendencias.json', 'atividade.json'])
  assert.deepEqual(topo(EM_QA), ['SPEC.md', 'PLAN.md', 'QA.md', 'qa.json', 'atividade.json'])
  assert.deepEqual(topo(EM_TRIAGEM), ['SPEC.md', 'PLAN.md', 'triagem.json', 'atividade.json'])
  // Com tudo na pasta, a ordem fixa é a do plano.
  for (const n of ['QA.md', 'qa.json', 'pendencias.json', 'triagem.json', 'REVIEW.md', 'historico.md']) writeFileSync(join(dir(EM_QA), n), n.endsWith('.json') ? '{}' : '# x')
  assert.deepEqual(topo(EM_QA), ['SPEC.md', 'PLAN.md', 'REVIEW.md', 'QA.md', 'qa.json', 'pendencias.json', 'triagem.json', 'historico.md', 'atividade.json'])
})

test('G.29 bloco 1b: fases/doc-N.diff (a documentação da Arquiteta, sem fase) entra depois de todas as fases, com o número dela', () => {
  const dir = join(raiz, 'atividades', EM_FECHAMENTO)
  const docs = listarDocumentos(dir)
  const daPasta = docs.filter((d) => d.caminho.startsWith('fases/')).map((d) => d.caminho)
  assert.deepEqual(daPasta, ['fases/fase-1.diff', 'fases/fase-2.diff', 'fases/fase-3.diff', 'fases/doc-1.diff'])
  const doc1 = docs.find((d) => d.caminho === 'fases/doc-1.diff')!
  assert.deepEqual([doc1.tipo, doc1.fase, doc1.documentacao], ['diff', null, 1], 'não é fase: é a documentação 1')
  assert.deepEqual(docs.find((d) => d.caminho === 'fases/fase-2.diff')?.documentacao, null)
  assert.match(lerDocumento(dir, 'fases/doc-1.diff')!.conteudo, /^diff --git a\/docs\/\.IA\/decisoes/m)
  // Duas documentações e a verificação do projeto (G.29 bloco 1): ordem numérica, depois das fases; verificação com a fase dela.
  for (const n of ['doc-2.diff', 'doc-10.diff', 'verificacao-fase-7.antes.json', 'verificacao-fase-7.depois.json']) writeFileSync(join(dir, 'fases', n), n.endsWith('.json') ? '{}' : 'diff --git a/x b/x\n')
  const depois = listarDocumentos(dir)
  assert.deepEqual(
    depois.filter((d) => d.caminho.startsWith('fases/')).map((d) => d.caminho),
    ['fases/fase-1.diff', 'fases/fase-2.diff', 'fases/fase-3.diff', 'fases/verificacao-fase-7.antes.json', 'fases/verificacao-fase-7.depois.json', 'fases/doc-1.diff', 'fases/doc-2.diff', 'fases/doc-10.diff']
  )
  assert.equal(depois.find((d) => d.caminho === 'fases/verificacao-fase-7.depois.json')?.fase, 7)
})

test('G.29: a prova da QA (provas/qa/) fica fora da gaveta: só se abre pelo QA.md', () => {
  for (const c of ['provas/qa/c1/tela.txt', 'provas/qa/c1', 'provas/x.txt']) {
    assert.equal(caminhoValido(c), false, c)
    assert.equal(lerDocumento(join(raiz, 'atividades', EM_QA), c), null, c)
  }
  assert.equal(lerDocumento(join(raiz, 'atividades', EM_QA), 'qa.json')?.tipo, 'json')
})
