// 09/11 (pedido do Jean): depois de responder o cartão, o aviso do acompanhamento e a recomendação do Claude dizem o que foi feito.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cartaoDoAviso, cartoesDaAtividade, respostasDasFalas, rotuloDaResposta } from '../compartilhado/avisos.ts'
import type { Linha } from '../compartilhado/linhas.ts'

let seq = 0
const base = (em: string) => ({ id: `l${++seq}`, seq, em })
const pergunta = (id: string, em: string): Linha => ({ ...base(em), tipo: 'pergunta', fase: null, ator: 'arquiteta', perguntaId: id, texto: 'x', opcoes: [], recomendacao: null, gate: false, dubleEm: null })
const resposta = (id: string, em: string, texto: string, duble = false): Linha => ({ ...base(em), tipo: 'resposta', fase: null, texto, perguntaId: id, respondidoPor: duble ? 'duble' : null })
const gate = (id: string, em: string, aprovado: boolean, alvo: 'spec' | 'plano' | 'merge' | 'conclusao', texto = 'Aprovado pela tela.', specJunto = false): Linha => ({ ...base(em), tipo: 'gate', fase: null, aprovado, texto, previa: false, alvo, perguntaId: id, respondidoPor: null, ...(specJunto ? { specJunto: true as const } : {}) })
const aviso = (em: string, anotado = false): Extract<Linha, { tipo: 'fala' }> => ({ ...base(em), tipo: 'fala', ator: 'jean', fase: null, texto: 'Aviso do acompanhamento: pergunta.', marco: false, aviso: true, ...(anotado ? { anotado: true as const } : {}) })
const fala = (em: string, ator: 'claude' | 'jean' = 'claude'): Extract<Linha, { tipo: 'fala' }> => ({ ...base(em), tipo: 'fala', ator, fase: null, texto: '## Ação recomendada\nClique em Executar.', marco: false })

test('rotuloDaResposta: o ok diz o que foi aprovado, a devolução leva o comentário, a pergunta é a opção', () => {
  assert.equal(rotuloDaResposta(gate('1', 't', true, 'plano') as Extract<Linha, { tipo: 'gate' }>), 'Plano aprovado')
  assert.equal(rotuloDaResposta(gate('1', 't', true, 'plano', '', true) as Extract<Linha, { tipo: 'gate' }>), 'SPEC e plano aprovados')
  assert.equal(rotuloDaResposta(gate('1', 't', true, 'merge') as Extract<Linha, { tipo: 'gate' }>), 'Merge aprovado')
  assert.equal(rotuloDaResposta(gate('1', 't', false, 'spec', 'Falta o C4') as Extract<Linha, { tipo: 'gate' }>), 'SPEC devolvida: Falta o C4')
  assert.equal(rotuloDaResposta(gate('1', 't', false, 'merge', '') as Extract<Linha, { tipo: 'gate' }>), 'Merge devolvido')
  assert.equal(rotuloDaResposta(resposta('1', 't', 'Arquivo criado e VPN ligada — O arquivo está com permissão 600.') as Extract<Linha, { tipo: 'resposta' }>), 'Arquivo criado e VPN ligada')
  assert.equal(rotuloDaResposta(resposta('1', 't', 'Executar') as Extract<Linha, { tipo: 'resposta' }>), 'Executar')
  const longa = rotuloDaResposta(gate('1', 't', false, 'plano', 'a'.repeat(200)) as Extract<Linha, { tipo: 'gate' }>)
  assert.ok(longa.length <= 90 && longa.endsWith('…'))
})

test('o cartão inteiro fica na linha da pergunta, para a dock reabri-lo', async () => {
  const { linhasDe } = await import('../compartilhado/linhas.ts')
  const [c] = cartoesDaAtividade(linhasDe([{ seq: 1, em: '2026-11-09T10:00:00Z', event: 'pergunta', id: 'p1', tipo: 'gate-plano', ator: 'arquiteta', texto: 'Plano', frase: 'O plano espera', fases: [{ numero: 1, nome: 'A' }] }]))
  assert.deepEqual(c!.pergunta, { em: '2026-11-09T10:00:00Z', id: 'p1', tipo: 'gate-plano', ator: 'arquiteta', texto: 'Plano', frase: 'O plano espera', fases: [{ numero: 1, nome: 'A' }] })
})

test('cartoesDaAtividade: cada cartão com a sua resposta; o que espera fica sem', () => {
  const c = cartoesDaAtividade([pergunta('a', '2026-11-09T10:00:00Z'), gate('a', '2026-11-09T10:05:00Z', true, 'spec'), pergunta('b', '2026-11-09T11:00:00Z'), resposta('b', '2026-11-09T11:02:00Z', 'Executar', true), pergunta('c', '2026-11-09T12:00:00Z')])
  assert.deepEqual(
    c.map((x) => [x.id, x.resposta?.rotulo ?? null, x.resposta?.peloDuble ?? null]),
    [
      ['a', 'SPEC aprovada', false],
      ['b', 'Executar', true],
      ['c', null, null]
    ]
  )
})

test('cartaoDoAviso: o cartão que esperava o Jean quando o aviso chegou', () => {
  const cartoes = cartoesDaAtividade([pergunta('a', '2026-11-09T10:00:00Z'), gate('a', '2026-11-09T10:05:00Z', true, 'spec'), pergunta('b', '2026-11-09T11:00:00Z'), resposta('b', '2026-11-09T11:20:00Z', 'Executar')])
  assert.equal(cartaoDoAviso(cartoes, '2026-11-09T10:01:00Z')?.id, 'a')
  assert.equal(cartaoDoAviso(cartoes, '2026-11-09T11:00:02Z')?.id, 'b', 'aviso gravado logo depois do cartão (a folga do relógio)')
  assert.equal(cartaoDoAviso(cartoes, '2026-11-09T10:59:58Z')?.id, 'b', 'relógios diferentes: o aviso pode vir com hora um pouco antes')
  assert.equal(cartaoDoAviso(cartoes, '2026-11-09T10:30:00Z'), null, 'entre os cartões, nada esperava o Jean')
  assert.equal(cartaoDoAviso(cartoes, '2026-11-09T12:00:00Z'), null, 'depois da resposta do último, o aviso não é dele')
  assert.equal(cartaoDoAviso(cartoes, '2026-11-09T09:00:00Z'), null, 'antes de qualquer cartão')
  assert.equal(cartaoDoAviso(cartoes, 'sem hora'), null)
})

test('respostasDasFalas: o aviso e as falas do Claude até o próximo aviso; o Jean e os anotados ficam de fora', () => {
  const cartoes = cartoesDaAtividade([pergunta('a', '2026-11-09T10:00:00Z'), resposta('a', '2026-11-09T10:10:00Z', 'Executar — roda o UPDATE'), pergunta('b', '2026-11-09T11:00:00Z')])
  const a1 = aviso('2026-11-09T10:00:05Z')
  const c1 = fala('2026-11-09T10:00:20Z')
  const j1 = fala('2026-11-09T10:01:00Z', 'jean')
  const c2 = fala('2026-11-09T10:01:30Z')
  const anotado = aviso('2026-11-09T10:20:00Z', true)
  const c3 = fala('2026-11-09T10:20:30Z')
  const a2 = aviso('2026-11-09T11:00:03Z')
  const c4 = fala('2026-11-09T11:00:30Z')
  const m = respostasDasFalas([a1, c1, j1, c2, anotado, c3, a2, c4], cartoes)
  assert.deepEqual([...m.keys()], [a1.id, c1.id, c2.id, c3.id], 'o anotado não corta a recomendação; o cartão b ainda espera')
  assert.equal(m.get(a1.id)?.resposta.rotulo, 'Executar')
  assert.equal(m.get(c1.id)?.id, 'a', 'a fala sabe de que cartão é, para o Ver na dock abri-lo')
})

test('respostasDasFalas: aviso sem cartão aberto corta a recomendação anterior', () => {
  const cartoes = cartoesDaAtividade([pergunta('a', '2026-11-09T10:00:00Z'), resposta('a', '2026-11-09T10:10:00Z', 'Executar')])
  const a1 = aviso('2026-11-09T10:00:05Z')
  const c1 = fala('2026-11-09T10:00:20Z')
  const a2 = aviso('2026-11-09T10:30:00Z')
  const c2 = fala('2026-11-09T10:30:20Z')
  assert.deepEqual([...respostasDasFalas([a1, c1, a2, c2], cartoes).keys()], [a1.id, c1.id])
})
