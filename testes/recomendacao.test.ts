// A recomendação do cartão aberto: qual fala do Claude a Frequência prende no fim do chat enquanto a pessoa ainda não decidiu.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Linha } from '../compartilhado/linhas.ts'
import type { Pergunta } from '../compartilhado/tipos.ts'
import { recomendacaoDoCartao } from '../web/src/recomendacao.ts'

let seq = 0
const fala = (id: string, em: string, texto: string, extra: Record<string, unknown> = {}): Linha => ({ id, seq: ++seq, em, tipo: 'fala', ator: 'claude', fase: null, texto, marco: false, ...extra }) as Linha
const cartao = (id: string, em = '2026-11-14T10:00:00Z'): Pergunta => ({ id, tipo: 'gate-plano', ator: 'arquiteta', texto: 'Plano', em }) as unknown as Pergunta
const secao = '## Ação recomendada\nAprove o plano.'
const marcador = (id: string, resposta = 'Aprovar') => `${secao}\n\n\`\`\`acao\n{"cartao":"${id}","resposta":"${resposta}"}\n\`\`\``

test('o marcador com o id do cartão aberto marca a fala', () => {
  const linhas = [fala('a', '2026-11-14T10:01:00Z', marcador('p1'))]
  assert.equal(recomendacaoDoCartao(linhas, cartao('p1')), 'a')
})

test('sem marcador mas com a seção e depois do cartão: vale; antes do cartão, não', () => {
  assert.equal(recomendacaoDoCartao([fala('a', '2026-11-14T10:02:00Z', secao)], cartao('p1')), 'a')
  // 3 s antes cabe na folga de 5 s do aviso; 20 s antes é de outro momento.
  assert.equal(recomendacaoDoCartao([fala('b', '2026-11-14T09:59:57Z', secao)], cartao('p1')), 'b')
  assert.equal(recomendacaoDoCartao([fala('c', '2026-11-14T09:59:40Z', secao)], cartao('p1')), null)
})

test('duas recomendações: vale a mais recente, a antiga fica no lugar', () => {
  const linhas = [fala('a', '2026-11-14T10:01:00Z', marcador('p1')), fala('b', '2026-11-14T10:05:00Z', marcador('p1', 'Aprovar'))]
  assert.equal(recomendacaoDoCartao(linhas, cartao('p1')), 'b')
  const soSecao = [fala('c', '2026-11-14T10:01:00Z', secao), fala('d', '2026-11-14T10:03:00Z', secao)]
  assert.equal(recomendacaoDoCartao(soSecao, cartao('p1')), 'd')
})

test('o marcador do cartão ganha da seção sem marcador, mesmo mais nova', () => {
  const linhas = [fala('a', '2026-11-14T10:01:00Z', marcador('p1')), fala('b', '2026-11-14T10:05:00Z', secao)]
  assert.equal(recomendacaoDoCartao(linhas, cartao('p1')), 'a')
})

test('marcador de outro cartão não vale, nem pela seção', () => {
  assert.equal(recomendacaoDoCartao([fala('a', '2026-11-14T10:01:00Z', marcador('p0'))], cartao('p1')), null)
})

test('nenhuma: avisos, anotados, falas do Jean e marcos não são recomendação', () => {
  const linhas = [
    fala('a', '2026-11-14T10:01:00Z', secao, { aviso: true, ator: 'jean' }),
    fala('b', '2026-11-14T10:01:00Z', secao, { anotado: true }),
    fala('c', '2026-11-14T10:01:00Z', secao, { ator: 'jean' }),
    fala('d', '2026-11-14T10:01:00Z', secao, { marco: true }),
    fala('e', '2026-11-14T10:01:00Z', 'Só uma conversa.')
  ]
  assert.equal(recomendacaoDoCartao(linhas, cartao('p1')), null)
})

test('cartão fechado: nada preso', () => {
  assert.equal(recomendacaoDoCartao([fala('a', '2026-11-14T10:01:00Z', marcador('p1'))], null), null)
})
