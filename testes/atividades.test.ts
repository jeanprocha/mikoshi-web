import assert from 'node:assert/strict'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { custo, detalhe, listar, localizar, perguntasAbertas } from '../servidor/atividades.ts'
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
