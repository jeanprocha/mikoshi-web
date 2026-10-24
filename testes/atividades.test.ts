import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { custo, detalhe, listar, localizar, perguntasAbertas, profundidadeDaCadeia } from '../servidor/atividades.ts'
import { DEMO, DKT, ETIQUETAS, LAB, raizTemporaria, RENOMEAR, VENCIDAS } from './apoio.ts'

const raiz = raizTemporaria()

test('lista separa em curso e backlog', () => {
  const { emCurso, backlog } = listar(raiz)
  assert.deepEqual(emCurso.map((a) => a.slug).sort(), [DEMO, DKT, LAB].sort())
  assert.deepEqual(backlog.map((a) => a.slug), [VENCIDAS, ETIQUETAS, RENOMEAR], 'backlog do mais recente para o mais antigo')
})

test('em curso: o que espera o Jean vem antes do registrado', () => {
  const { emCurso } = listar(raiz)
  assert.equal(emCurso[emCurso.length - 1]?.slug, DKT)
  assert.ok(emCurso.slice(0, 2).every((a) => a.perguntaAberta !== null))
})

test('resumo da atividade executando', () => {
  const lab = listar(raiz).emCurso.find((a) => a.slug === LAB)!
  assert.equal(lab.estado, 'executando')
  assert.deepEqual(lab.fases, { total: 6, ok: 3, emCurso: 1, acrescentadas: 0 })
  assert.equal(lab.criterios, 6)
  assert.equal(lab.custo.totalUsd.toFixed(2), '1.55')
  assert.deepEqual(lab.perguntaAberta, { id: '1792123200000', tipo: 'pergunta' })
})

test('gate do plano aparece como pergunta da atividade aguardando-ok', () => {
  const d = detalhe(raiz, DEMO)!
  assert.equal(d.resumo.estado, 'aguardando-ok')
  assert.equal(d.pergunta?.tipo, 'gate-plano')
  assert.equal(d.pergunta?.decisoes?.length, 2)
})

test('custo de atividade antiga: custoTotalUsd sem custoFasesUsd era só fases', () => {
  const d = detalhe(raiz, RENOMEAR)!
  assert.equal(d.resumo.custo.totalUsd.toFixed(2), '2.61')
  assert.deepEqual(custo({ ...d.atividade, custoFasesUsd: 1, custoConducaoUsd: 0.5, custoTotalUsd: undefined }), {
    fasesUsd: 1,
    conducaoUsd: 0.5,
    totalUsd: 1.5
  })
})

test('custo ao vivo: enquanto a atividade roda, a estimativa da ponte vale e vem marcada', () => {
  const d = detalhe(raiz, RENOMEAR)!
  const rodando = { ...d.atividade, estado: 'executando' as const, custoFasesUsd: 1, custoConducaoUsd: 0, custoTotalUsd: undefined }
  assert.deepEqual(custo({ ...rodando, custoAoVivoUsd: 3.2 }), { fasesUsd: 1, conducaoUsd: 0, totalUsd: 3.2, aoVivo: true })
  // Estimativa atrasada (menor que o já gravado) não esconde o número real.
  assert.deepEqual(custo({ ...rodando, custoAoVivoUsd: 0.5 }), { fasesUsd: 1, conducaoUsd: 0, totalUsd: 1 })
  // Fechada, vale o total gravado no concluir.
  assert.deepEqual(custo({ ...rodando, estado: 'concluida' as const, custoTotalUsd: 2.5, custoAoVivoUsd: 3.2 }), { fasesUsd: 1, conducaoUsd: 0, totalUsd: 2.5 })
})

test('backlog não tem pergunta, mesmo com arquivo de pergunta do projeto', () => {
  assert.equal(detalhe(raiz, VENCIDAS)?.pergunta, null)
})

test('perguntas abertas de todos os projetos', () => {
  const ps = perguntasAbertas(raiz)
  assert.deepEqual(ps.map((p) => p.slug).sort(), [DEMO, LAB].sort())
})

test('slug inválido ou inexistente não acha nada', () => {
  assert.equal(localizar(raiz, '../backlog'), null)
  assert.equal(localizar(raiz, 'Maiusculo'), null)
  assert.equal(localizar(raiz, 'nao-existe-2026'), null)
  assert.equal(detalhe(raiz, 'nao-existe-2026'), null)
})

test('atividade.json quebrado é ignorado, não derruba a lista', () => {
  const r = raizTemporaria()
  writeFileSync(join(r, 'atividades', DKT, 'atividade.json'), '{ quebrado', 'utf8')
  const { emCurso } = listar(r)
  assert.ok(!emCurso.some((a) => a.slug === DKT))
  assert.equal(emCurso.length, 2)
})

test('pergunta apagada pela ponte some da atividade', () => {
  const r = raizTemporaria()
  rmSync(join(r, 'mikoshi-ponte', 'sessoes', 'arq-laboratorio.pergunta.json'))
  assert.equal(detalhe(r, LAB)?.pergunta, null)
})

/** Grava um atividade.json mínimo (com ou sem origem) em atividades/ ou backlog/ da raiz. */
function gravar(raizDeTeste: string, onde: 'atividades' | 'backlog', slug: string, titulo: string, origem?: { slug: string; titulo: string }) {
  const pasta = join(raizDeTeste, onde, slug)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo, estado: 'concluida', fases: [], criadaEm: '2026-10-24T10:00:00Z', ...(origem ? { origem } : {}) }))
}

test('cadeia de origens: 0 sem origem, 1 com um pai, 3 seguindo atividades e backlog', () => {
  const r = mkdtempSync(join(tmpdir(), 'mikoshi-cadeia-'))
  after(() => rmSync(r, { recursive: true, force: true }))
  gravar(r, 'backlog', 'a-raiz', 'Primeira')
  gravar(r, 'backlog', 'b-filha', 'Segunda', { slug: 'a-raiz', titulo: 'Primeira' })
  gravar(r, 'backlog', 'c-neta', 'Terceira', { slug: 'b-filha', titulo: 'Segunda' })
  gravar(r, 'atividades', 'd-bisneta', 'Quarta', { slug: 'c-neta', titulo: 'Terceira' })
  assert.deepEqual(profundidadeDaCadeia(r, 'a-raiz'), { profundidade: 0, primeira: undefined })
  assert.deepEqual(profundidadeDaCadeia(r, 'b-filha'), { profundidade: 1, primeira: 'Primeira' })
  // A bisneta está em atividades/ e os pais no backlog/: a busca olha nos dois.
  assert.deepEqual(profundidadeDaCadeia(r, 'd-bisneta'), { profundidade: 3, primeira: 'Primeira' })
  assert.deepEqual(profundidadeDaCadeia(r, 'nao-existe'), { profundidade: 0, primeira: undefined })
})

test('cadeia de origens: ciclo para sem repetir; pasta do pai ausente conta o elo e usa o título guardado', () => {
  const r = mkdtempSync(join(tmpdir(), 'mikoshi-cadeia-'))
  after(() => rmSync(r, { recursive: true, force: true }))
  gravar(r, 'backlog', 'x-um', 'Um', { slug: 'x-dois', titulo: 'Dois' })
  gravar(r, 'backlog', 'x-dois', 'Dois', { slug: 'x-um', titulo: 'Um' })
  assert.equal(profundidadeDaCadeia(r, 'x-um').profundidade, 1, 'x-um -> x-dois -> (x-um já visto)')
  gravar(r, 'atividades', 'y-filha', 'Filha', { slug: 'y-sumiu', titulo: 'Pai que sumiu' })
  assert.deepEqual(profundidadeDaCadeia(r, 'y-filha'), { profundidade: 1, primeira: 'Pai que sumiu' })
  // Sem backlog/ nem atividades/ na raiz: não quebra.
  const vazia = mkdtempSync(join(tmpdir(), 'mikoshi-cadeia-'))
  after(() => rmSync(vazia, { recursive: true, force: true }))
  assert.deepEqual(profundidadeDaCadeia(vazia, 'qualquer'), { profundidade: 0, primeira: undefined })
})
