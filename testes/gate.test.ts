import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { rotulosDoGate } from '../compartilhado/gate.ts'
import { criarServidor } from '../servidor/http.ts'
import { DEMO, raizTemporaria } from './apoio.ts'

// Os botões do ok (2026-10-24): com texto no campo, o principal aprova E leva o texto; o outro devolve para refazer.

test('gate: sem texto, os rótulos de sempre', () => {
  const r = (alvo: 'spec' | 'plano' | 'merge' | 'conclusao', fundida = false) => rotulosDoGate({ alvo, fundida, comTexto: false })
  assert.equal(r('plano').aprovar, 'Aprovar plano')
  assert.equal(r('plano', true).aprovar, 'Aprovar SPEC e plano')
  assert.equal(r('spec').aprovar, 'Aprovar SPEC')
  assert.equal(r('merge').aprovar, 'Fazer o merge')
  assert.equal(r('conclusao').aprovar, 'Concluir')
  assert.equal(r('plano').devolver, 'Devolver com comentário')
  assert.equal(r('plano').dicaDevolver, 'Escreva o que mudar para poder devolver')
  assert.equal(r('plano').dicaAprovar, undefined)
})

test('gate: com texto, o principal vira "Aprovar com este comentário" e o outro "Devolver para refazer"', () => {
  for (const alvo of ['spec', 'plano'] as const) {
    for (const fundida of [false, true]) {
      const r = rotulosDoGate({ alvo, fundida, comTexto: true })
      assert.equal(r.aprovar, 'Aprovar com este comentário')
      assert.equal(r.devolver, 'Devolver para refazer')
    }
  }
  // Merge e conclusão não se desfazem: continuam dizendo o ato.
  assert.equal(rotulosDoGate({ alvo: 'merge', fundida: false, comTexto: true }).aprovar, 'Fazer o merge com este comentário')
  assert.equal(rotulosDoGate({ alvo: 'conclusao', fundida: false, comTexto: true }).aprovar, 'Concluir com este comentário')
  assert.match(rotulosDoGate({ alvo: 'plano', fundida: false, comTexto: true }).dicaAprovar ?? '', /leva o seu comentário/)
})

test('aprovar com comentário chega à Arquiteta como aprovação COM o texto (aprovado: true), e devolver, como recusa', async () => {
  const raiz = raizTemporaria()
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, checarSessao: async () => true, autorizar: () => true })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const arquivo = join(raiz, 'mikoshi-ponte/sessoes/arq-demo.resposta.json')
  const pergunta = JSON.parse(readFileSync(join(raiz, 'mikoshi-ponte/sessoes/arq-demo.pergunta.json'), 'utf8'))
  const r = await fetch(`${base}/api/atividades/${DEMO}/responder`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tipo: 'gate', perguntaId: pergunta.id, decisao: 'aprovar', comentario: 'aprovo, mas na fase 2 use o nome antigo' })
  })
  assert.equal(r.status, 202)
  assert.equal(readFileSync(arquivo, 'utf8'), JSON.stringify({ id: pergunta.id, texto: 'aprovo, mas na fase 2 use o nome antigo', aprovado: true }) + '\n')
})
