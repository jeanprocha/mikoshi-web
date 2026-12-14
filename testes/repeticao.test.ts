import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Normalizador } from '../compartilhado/linhas.ts'
import { normalizar, repeteAResposta, ultimaRespostaDoJean } from '../compartilhado/repeticao.ts'

// 21/10: o Jean colou de novo, no ok do plano, o texto da resposta anterior, e virou uma devolução (uma volta a mais).

const ANTERIOR = 'Junte as fases 2 e 3 numa só, rode os testes do módulo de tarefas antes de abrir o review, e não mexa no schema do banco.'

test('texto igual (fora espaços, maiúsculas, acento e pontuação) conta como repetido', () => {
  assert.equal(repeteAResposta(ANTERIOR, ANTERIOR), 'igual')
  assert.equal(repeteAResposta(`  ${ANTERIOR.toUpperCase().replace(/ /g, '  ')}\n`, ANTERIOR), 'igual')
  assert.equal(repeteAResposta('Junte as fases 2 e 3 numa so rode os testes do modulo de tarefas antes de abrir o review e nao mexa no schema do banco', ANTERIOR), 'igual')
  assert.equal(normalizar('  Ação —  FEITA!\n'), 'acao feita')
})

test('quase igual: uma palavra a mais ou trocada num texto longo ainda avisa', () => {
  assert.equal(repeteAResposta(`${ANTERIOR} Obrigado.`, ANTERIOR), 'parecida')
  assert.equal(repeteAResposta(ANTERIOR.replace('Junte', 'Una'), ANTERIOR), 'parecida')
})

test('texto diferente, curto demais ou sem resposta anterior não avisa', () => {
  assert.equal(repeteAResposta('Junte só as fases 2 e 3 e deixe os testes para o final.', ANTERIOR), null)
  assert.equal(repeteAResposta('Refaça o plano com uma fase só para o schema e outra para a API, e peça o ok de novo antes do review.', ANTERIOR), null)
  assert.equal(repeteAResposta('ok, segue', 'ok, segue'), null, 'curto demais para a repetição significar algo')
  assert.equal(repeteAResposta('ok', 'ok'), null)
  assert.equal(repeteAResposta(ANTERIOR, null), null)
  assert.equal(repeteAResposta(ANTERIOR, ''), null)
  assert.equal(repeteAResposta('', ANTERIOR), null)
  // Poucas palavras mudam muito com uma só troca: o "quase" só vale a partir de cinco palavras.
  assert.equal(repeteAResposta('refaça o plano agora', 'refaça o plano já'), null)
})

test('a última resposta do Jean vem do histórico: a de pergunta ou a de ok; o "Aprovado pela tela." não é texto dele', () => {
  const n = new Normalizador()
  const ev = (seq: number, e: Record<string, unknown>) => n.empurrar({ seq, event: String(e.event), em: `2026-10-21T10:0${seq}:00.000Z`, ...e })
  ev(0, { event: 'pergunta', id: '1', tipo: 'pergunta', texto: 'Qual banco?' })
  ev(1, { event: 'resposta', id: '1', tipo: 'pergunta', texto: 'Postgres, o de sempre.' })
  assert.deepEqual(ultimaRespostaDoJean(n.linhas), { texto: 'Postgres, o de sempre.', em: '2026-10-21T10:01:00.000Z' })

  ev(2, { event: 'pergunta', id: '2', tipo: 'gate-plano', texto: 'Plano' })
  ev(3, { event: 'resposta', id: '2', tipo: 'gate-plano', texto: ANTERIOR, aprovado: false })
  assert.equal(ultimaRespostaDoJean(n.linhas)?.texto, ANTERIOR)
  assert.equal(repeteAResposta(ANTERIOR, ultimaRespostaDoJean(n.linhas)?.texto), 'igual')

  ev(4, { event: 'pergunta', id: '3', tipo: 'gate-plano', texto: 'Plano v2' })
  ev(5, { event: 'resposta', id: '3', tipo: 'gate-plano', texto: 'Aprovado pela tela.', aprovado: true })
  assert.equal(ultimaRespostaDoJean(n.linhas), null, 'a última foi só o aprovar sem comentário')
  assert.equal(ultimaRespostaDoJean([]), null)
})

test('a resposta por prazo não é "a sua última resposta" (como o dublê e o chat)', () => {
  const n = new Normalizador()
  const ev = (seq: number, e: Record<string, unknown>) => n.empurrar({ seq, event: String(e.event), em: `2026-12-14T10:0${seq}:00.000Z`, ...e })
  ev(0, { event: 'pergunta', id: 'a', tipo: 'pergunta', texto: 'Qual?' })
  ev(1, { event: 'resposta', id: 'a', tipo: 'pergunta', texto: 'Opção B — o que o Jean escreveu de verdade' })
  ev(2, { event: 'pergunta', id: 'b', tipo: 'pergunta', texto: 'E agora?' })
  ev(3, { event: 'resposta', id: 'b', tipo: 'pergunta', texto: 'O prazo venceu: a Arquiteta segue a recomendação ("Opção A").', respondidoPor: 'prazo', aprovado: false })
  assert.equal(ultimaRespostaDoJean(n.linhas)?.texto, 'Opção B — o que o Jean escreveu de verdade')
})
