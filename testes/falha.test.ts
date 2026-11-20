import assert from 'node:assert/strict'
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { ultimaFalha } from '../servidor/projetos.ts'
import { raizTemporaria } from './apoio.ts'

test('última falha: sessão que morreu com erro de login', () => {
  const raiz = raizTemporaria()
  const arq = join(raiz, 'mikoshi-ponte/sessoes/arq-sandbox.jsonl')
  assert.equal(ultimaFalha(raiz, 'sandbox'), null, 'sem arquivo')
  writeFileSync(
    arq,
    [
      { em: '2026-10-16T16:50:08.550Z', event: 'sessao', modelo: 'claude-opus-5' },
      { em: '2026-10-16T16:50:09.976Z', event: 'erro', mensagem: 'Error: Claude Code returned an error result: Failed to authenticate: OAuth session expired and could not be refreshed\n    at hy.readMessage' },
      { event: 'processo-fim', code: 1 }
    ]
      .map((e) => JSON.stringify(e))
      .join('\n') + '\n'
  )
  const f = ultimaFalha(raiz, 'sandbox')
  assert.deepEqual(f, { mensagem: 'Failed to authenticate: OAuth session expired and could not be refreshed', em: '2026-10-16T16:50:09.976Z', login: true })
  appendFileSync(arq, JSON.stringify({ event: 'sessao' }) + '\n')
  assert.equal(ultimaFalha(raiz, 'sandbox'), null, 'outra sessão começou depois')
  appendFileSync(arq, JSON.stringify({ event: 'processo-fim', code: 0 }) + '\n')
  assert.equal(ultimaFalha(raiz, 'sandbox'), null, 'terminou bem')
})

test('pergunta solta: o projeto responde mesmo sem atividade aberta', async () => {
  const { responderNoProjeto } = await import('../servidor/respostas.ts')
  const { readFileSync } = await import('node:fs')
  const raiz = raizTemporaria()
  const sess = join(raiz, 'mikoshi-ponte/sessoes')
  writeFileSync(join(sess, 'arq-sandbox.pergunta.json'), JSON.stringify({ id: 'p1', tipo: 'pergunta', texto: 'Planto a semente?', opcoes: [{ rotulo: 'Planto', porque: 'desbloqueia' }] }))
  const r = await responderNoProjeto(raiz, 'sandbox', { tipo: 'pergunta', perguntaId: 'p1', opcao: 'Planto', texto: 'já plantei' }, async () => true)
  assert.equal(r.ok, true)
  assert.deepEqual(JSON.parse(readFileSync(join(sess, 'arq-sandbox.resposta.json'), 'utf8')), { id: 'p1', texto: 'Planto — desbloqueia. já plantei' })
  const parada = await responderNoProjeto(raiz, 'laboratorio', { tipo: 'pergunta', perguntaId: 'outra', texto: 'x' }, async () => true)
  assert.equal(parada.ok, false)
})

test('última falha: bytes nulos no fim do arquivo (queda da VPS) não escondem a falha da sessão', () => {
  const raiz = raizTemporaria()
  const arq = join(raiz, 'mikoshi-ponte/sessoes/arq-sandbox.jsonl')
  const linhas = [
    { em: '2026-10-16T16:50:08.550Z', event: 'sessao', modelo: 'claude-opus-5' },
    { em: '2026-10-16T16:50:09.976Z', event: 'erro', mensagem: 'Error: algo quebrou' },
    { event: 'processo-fim', code: 1 }
  ].map((e) => JSON.stringify(e))
  writeFileSync(arq, `${linhas.join('\n')}\n${'\0'.repeat(128)}\n`)
  assert.equal(ultimaFalha(raiz, 'sandbox')?.mensagem, 'algo quebrou')
})

test('última falha: a lista de repositórios inválida chega inteira, com o tipo (não cortada em 300 caracteres)', () => {
  const raiz = raizTemporaria()
  const arq = join(raiz, 'mikoshi-ponte/sessoes/arq-sandbox.jsonl')
  const mensagem = `A atividade não abriu: a lista de repositórios da ficha do projeto está inválida (Core: "escrita só em" tem 201 caminhos (o máximo é 200)). Corrija a lista na ficha do projeto (regras dos repositórios) e abra a atividade de novo.`
  assert.ok(mensagem.length > 200)
  writeFileSync(arq, [{ event: 'erro', tipo: 'repositorios-invalidos', mensagem, em: '2026-11-20T10:00:00.000Z' }, { event: 'processo-fim', code: 1 }].map((e) => JSON.stringify(e)).join('\n') + '\n')
  assert.deepEqual(ultimaFalha(raiz, 'sandbox'), { mensagem, em: '2026-11-20T10:00:00.000Z', login: false, tipo: 'repositorios-invalidos' })
})
