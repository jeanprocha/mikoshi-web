import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { lerDecisoes, LIMITE_TEXTO, MAX_DECISOES, salvarDecisao } from '../servidor/decisoes.ts'
import { criarProjeto } from '../servidor/gitprojeto.ts'
import { raizTemporaria } from './apoio.ts'

test('decisões: adiciona com a data de hoje, lê de volta e tira pelo id', () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  assert.deepEqual(lerDecisoes(raiz, 'rein'), [], 'sem arquivo, lista vazia')

  const r = salvarDecisao(raiz, 'rein', { acao: 'adicionar', texto: '  Por ora todo teste   é com o usuário Suporte.  ' }, new Date('2026-10-22T10:00:00Z'))
  assert.ok(r.ok)
  assert.equal(r.decisoes.length, 1)
  assert.equal(r.decisoes[0]!.texto, 'Por ora todo teste é com o usuário Suporte.', 'espaços normalizados')
  assert.equal(r.decisoes[0]!.desde, '2026-10-22')

  // O formato que a ponte da Arquiteta lê (mikoshi, contextoDoProjeto.ts).
  const arq = join(raiz, 'acessos/rein/decisoes.json')
  const gravado = JSON.parse(readFileSync(arq, 'utf8'))
  assert.deepEqual(Object.keys(gravado), ['decisoes'])
  assert.deepEqual(Object.keys(gravado.decisoes[0]).sort(), ['desde', 'id', 'texto'])
  if (process.platform !== 'win32') assert.equal(statSync(arq).mode & 0o777, 0o600)

  const tirar = salvarDecisao(raiz, 'rein', { acao: 'remover', id: r.decisoes[0]!.id })
  assert.ok(tirar.ok && tirar.decisoes.length === 0)
  const deNovo = salvarDecisao(raiz, 'rein', { acao: 'remover', id: r.decisoes[0]!.id })
  assert.equal(!deNovo.ok && deNovo.codigo, 'decisao-inexistente')
})

test('decisões: recusa vazio, longo, lista cheia, ação e projeto desconhecidos', () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const codigo = (x: ReturnType<typeof salvarDecisao>) => (x.ok ? 'ok' : x.codigo)
  assert.equal(codigo(salvarDecisao(raiz, 'rein', { acao: 'adicionar', texto: '   ' })), 'texto-vazio')
  assert.equal(codigo(salvarDecisao(raiz, 'rein', { acao: 'adicionar', texto: 'x'.repeat(LIMITE_TEXTO + 1) })), 'texto-longo')
  assert.equal(codigo(salvarDecisao(raiz, 'rein', { acao: 'apagar-tudo' })), 'acao-invalida')
  assert.equal(codigo(salvarDecisao(raiz, 'nenhum', { acao: 'adicionar', texto: 'x' })), 'projeto-inexistente')
  for (let i = 0; i < MAX_DECISOES; i++) assert.equal(codigo(salvarDecisao(raiz, 'rein', { acao: 'adicionar', texto: `decisão ${i}` })), 'ok')
  assert.equal(codigo(salvarDecisao(raiz, 'rein', { acao: 'adicionar', texto: 'mais uma' })), 'lista-cheia')
})
