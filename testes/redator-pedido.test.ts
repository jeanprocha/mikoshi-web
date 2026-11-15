import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type EntradaDoDiario } from '../compartilhado/diario.ts'
import { decisaoDoReviewFinal, itemDoFatoParaORedator } from '../servidor/diario.ts'
import { REGRA_DE_GRAVIDADE } from '../servidor/redator.ts'

// 15/11 (avaliação de 14/11, item G-redator): a montagem do pedido ao redator, sem chamar modelo.

const fato = (campos: Partial<EntradaDoDiario>): EntradaDoDiario => ({ id: 'x', em: '2026-11-15T01:00:00Z', nivel: 1, fonte: 'plataforma', papel: 'revisor', fase: null, titulo: 't', ...campos })

test('achado do review: o pedido leva a regra, o título e o texto cru, com o colchete de quem fez na frente', () => {
  const item = itemDoFatoParaORedator(fato({ id: 'review:2026-11-14T22:00:00Z', titulo: 'Review final pediu correção (1)', texto: '[endurece] guarda sem teste. Decisão da Arquiteta: acrescentou a fase 3 (Guarda)', redigir: true }))
  assert.equal(item.tipo, 'fato')
  assert.ok(item.texto.startsWith('[Revisor] '))
  assert.ok(item.texto.includes(REGRA_DE_GRAVIDADE))
  assert.match(item.texto, /Título \(o fato\): Review final pediu correção \(1\)/)
  assert.match(item.texto, /Decisão da Arquiteta: acrescentou a fase 3/)
  assert.match(REGRA_DE_GRAVIDADE, /\[endurece\].*não querem dizer "não bloqueia"/)
  assert.match(REGRA_DE_GRAVIDADE, /repita o fato do título/)
})

test('o alarme "não provada" também leva a regra (não provada não é "não funciona")', () => {
  const item = itemDoFatoParaORedator(fato({ id: 'mecanica:2026-11-14T22:00:00Z', papel: 'techlead', titulo: 'Problema: a publicação em homologação NÃO está provada: conferência falhou', texto: 'a publicação em homologação NÃO está provada: conferência falhou', redigir: true }))
  assert.ok(item.texto.includes(REGRA_DE_GRAVIDADE))
  assert.match(REGRA_DE_GRAVIDADE, /"não provado" não é "não funciona"/)
})

test('fato comum segue como antes: só o colchete e o texto', () => {
  const item = itemDoFatoParaORedator(fato({ id: 'chat-claude:1', papel: 'claude', titulo: 'Chat: oi', texto: 'texto do chat' }))
  assert.equal(item.texto, '[Chat] texto do chat')
})

test('decisaoDoReviewFinal: junta a baixa dada e a fase que o review abriu; vazio sem decisão', () => {
  assert.equal(decisaoDoReviewFinal(undefined), '')
  assert.equal(decisaoDoReviewFinal({ achadosDoFinal: [{ texto: 'a' }], fases: [{ numero: 1, nome: 'A' }] }), '')
  const d = decisaoDoReviewFinal({
    achadosDoFinal: [{ texto: 'a', resolvido: { tipo: 'comentario', como: 'comentou o porquê no código' } }],
    fases: [{ numero: 3, nome: 'Guarda da recarga', origem: 'review', acrescentadaEm: '2026-11-14T22:00:00Z' }, { numero: 2, nome: 'Plano', origem: 'plano' }]
  })
  assert.match(d, /baixa por comentario: comentou o porquê/)
  assert.match(d, /acrescentou a fase 3 \(Guarda da recarga\)/)
  assert.ok(!/fase 2/.test(d))
})
