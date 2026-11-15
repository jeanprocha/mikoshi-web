import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cabecalhosDoPlano, entradasDoPlano } from '../compartilhado/diario.ts'
import { brasiliaParaInstante, horaDaPonteParaInstante, IMPLANTACAO_HORA_BRASILIA } from '../compartilhado/horaDaPonte.ts'
import { horaIsoDaFase } from '../compartilhado/passos.ts'

// 15/11: a ponte passou a escrever "HH:MM" em Brasília (commit 264fb5c da Mikoshi); antes era UTC. Documento de antes da
// implantação (15/11 06:40Z) continua UTC, o de depois é Brasília.

test('Plano (03:55) de uma atividade de 15/11 depois da implantação vira 06:55Z', () => {
  const c = cabecalhosDoPlano('## Plano (03:55)\n\n1. [ ] **a**\n', '2026-11-15T07:30:00.000Z')
  assert.equal(c[0]!.em, '2026-11-15T06:55:00.000Z')
  assert.equal(entradasDoPlano(c)[0]!.em, '2026-11-15T06:55:00.000Z')
})

test('Plano (20:14) de 14/11 continua 20:14Z', () => {
  const c = cabecalhosDoPlano('## Plano (20:14)\n\n1. [ ] **a**\n', '2026-11-14T21:00:00.000Z')
  assert.equal(c[0]!.em, '2026-11-14T20:14:00.000Z')
})

test('documento misto: cabeçalho velho (UTC) e novo (Brasília) no mesmo PLAN.md, escrito depois da implantação', () => {
  const md = '## Plano (20:14)\n\n1. [ ] **a**\n\n## Plano — revisão (04:10)\n'
  const c = cabecalhosDoPlano(md, '2026-11-15T08:00:00.000Z')
  assert.equal(c[0]!.em, '2026-11-14T20:14:00.000Z', 'a hora de 14/11 é UTC: lida como Brasília cairia antes da implantação')
  assert.equal(c[1]!.em, '2026-11-15T07:10:00.000Z')
})

test('a hora que passaria da referência é do dia anterior, também em Brasília (virada da meia-noite)', () => {
  // 23:50 de Brasília de 14/11 = 02:50Z de 15/11; o arquivo foi tocado às 03:10Z de 15/11 (00:10 em Brasília): antes da implantação.
  assert.equal(new Date(horaDaPonteParaInstante('23', '50', Date.parse('2026-11-15T03:10:00Z'))).toISOString(), '2026-11-14T23:50:00.000Z')
  // Depois da implantação: 22/11 00:10 em Brasília (03:10Z), cabeçalho "23:50" é de 21/11 23:50 Brasília = 22/11 02:50Z.
  assert.equal(new Date(horaDaPonteParaInstante('23', '50', Date.parse('2026-11-22T03:10:00Z'))).toISOString(), '2026-11-22T02:50:00.000Z')
})

test('horaIsoDaFase (linha do atividade.json em "HH:MM") segue a mesma regra', () => {
  assert.equal(horaIsoDaFase(undefined, '03:55', '2026-11-15T07:30:00.000Z'), '2026-11-15T06:55:00.000Z')
  assert.equal(horaIsoDaFase(undefined, '20:14', '2026-11-14T21:00:00.000Z'), '2026-11-14T20:14:00.000Z')
  assert.equal(horaIsoDaFase('2026-11-15T06:55:00.000Z', '03:55', null), '2026-11-15T06:55:00.000Z', 'com o ISO inteiro, o HH:MM nem entra')
})

test('o deslocamento vem do Intl, não fixo, e a constante é a da implantação', () => {
  assert.equal(new Date(brasiliaParaInstante('2026-11-15', '03', '55')).toISOString(), '2026-11-15T06:55:00.000Z')
  assert.equal(new Date(brasiliaParaInstante('2018-11-15', '03', '55')).toISOString(), '2018-11-15T05:55:00.000Z', 'com horário de verão (até 2019) o Intl acerta')
  assert.equal(new Date(IMPLANTACAO_HORA_BRASILIA).toISOString(), '2026-11-15T06:40:00.000Z')
})
