import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type EventoCru, Normalizador } from '../compartilhado/linhas.ts'
import { type MensagemACaminho, mensagensACaminho, NADA_A_CAMINHO } from '../compartilhado/mensagens-a-caminho.ts'

// 22/11: a mensagem enviada aparece no chat antes de a ponte escrevê-la no transcrito, e sai quando a fala de verdade chega. A regra
// fica aqui: quais das enviadas ainda estão a caminho, dado o transcrito.

function linhasDe(eventos: { event: string; em?: string; [campo: string]: unknown }[]) {
  const n = new Normalizador()
  eventos.forEach((e, i) => n.empurrar({ ...e, seq: i } satisfies EventoCru))
  return n.linhas
}

const jean = (em: string, texto: string, mais: Record<string, unknown> = {}) => ({ em, ator: 'jean', event: 'texto', texto, ...mais })
const claude = (em: string, texto: string) => ({ em, ator: 'claude', event: 'texto', texto })

const A: MensagemACaminho = { em: '2026-11-22T20:10:00.000Z', texto: 'primeira', anexos: 0 }
const B: MensagemACaminho = { em: '2026-11-22T20:10:30.000Z', texto: 'segunda', anexos: 1 }

test('sem nada enviado, a lista é sempre a mesma vazia', () => {
  assert.equal(mensagensACaminho([], linhasDe([jean('2026-11-22T20:00:00.000Z', 'oi')])), NADA_A_CAMINHO)
  assert.equal(mensagensACaminho(NADA_A_CAMINHO, []), NADA_A_CAMINHO)
})

test('enquanto a fala não chega, a enviada segue a caminho e a lista é a MESMA (quem a recebe não redesenha)', () => {
  const enviadas = [A]
  assert.equal(mensagensACaminho(enviadas, []), enviadas, 'transcrito vazio')
  const antes = linhasDe([jean('2026-11-22T20:00:00.000Z', 'uma de antes'), claude('2026-11-22T20:00:05.000Z', 'resposta'), claude('2026-11-22T20:10:20.000Z', 'ainda trabalhando')])
  assert.equal(mensagensACaminho(enviadas, antes), enviadas, 'a fala do Claude, mesmo mais nova, não diz que a mensagem chegou')
})

test('a fala chega com a hora da fila: a enviada sai', () => {
  const com = linhasDe([jean('2026-11-22T20:00:00.000Z', 'uma de antes'), jean(A.em, 'primeira')])
  assert.equal(mensagensACaminho([A], com), NADA_A_CAMINHO)
})

test('duas na fila: sai a que chegou, fica a que falta; a fila é lida em ordem', () => {
  const soA = linhasDe([jean(A.em, 'primeira')])
  assert.deepEqual(mensagensACaminho([A, B], soA), [B])
  const asDuas = linhasDe([jean(A.em, 'primeira'), claude('2026-11-22T20:10:40.000Z', 'ok'), jean(B.em, 'segunda')])
  assert.equal(mensagensACaminho([A, B], asDuas), NADA_A_CAMINHO)
  // Só a segunda no transcrito (a tela perdeu a primeira linha): a primeira também já passou, a fila não pula mensagem.
  assert.equal(mensagensACaminho([A, B], linhasDe([jean(B.em, 'segunda')])), NADA_A_CAMINHO)
})

test('o aviso do acompanhamento sai como fala do Jean, mas não é mensagem dele: não tira a enviada', () => {
  const comAviso = linhasDe([jean('2026-11-22T20:10:10.000Z', 'Aviso do acompanhamento: a PO pede seu ok.\n\nA SPEC está pronta.', { origem: 'acompanhamento' })])
  const fala = comAviso.find((l) => l.tipo === 'fala')
  assert.ok(fala && fala.tipo === 'fala' && fala.aviso, 'o evento com origem vira fala de aviso')
  const enviadas = [A]
  assert.equal(mensagensACaminho(enviadas, comAviso), enviadas)
})
