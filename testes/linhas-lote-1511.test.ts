import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entradasDasLinhas } from '../compartilhado/diario.ts'
import { type EventoCru, linhasDe } from '../compartilhado/linhas.ts'
import { montarTraco } from '../compartilhado/traco.ts'

// 15/11 (avaliação de 14/11): itens G-web (contagem de "tentativa") e A-web (review sem veredito) do diário e da Frequência.

let seq = 0
const ev = (event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: new Date(Date.UTC(2026, 10, 15, 1, 0, seq)).toISOString(), ...campos })
const arq = (nome: string, input: object = {}) => ev('ferramenta-inicio', { nome: `mcp__arquiteta__${nome}`, input, ator: 'techlead' })
const executar = (toolUseId: string, input: object) => ev('ferramenta-inicio', { toolUseId, nome: 'mcp__arquiteta__executar_fase', input, ator: 'techlead' })
const resultado = (toolUseId: string, ok: boolean, campos: object = {}) => ev('ferramenta-resultado', { toolUseId, nome: 'mcp__arquiteta__executar_fase', ok, ms: 100, ...campos })
const fim = (fase: number, campos: object = {}) => ev('fase-fim', { ator: 'executor', fase, resultado: 'pronto', ...campos })
const tentativas = (ls: ReturnType<typeof linhasDe>) => ls.filter((l) => l.tipo === 'fase-inicio').map((l) => (l.tipo === 'fase-inicio' ? l.tentativa : 0))

test('G-web: a chamada recusada (sem decidir_teste) não é tentativa e não deixa linha', () => {
  const ls = linhasDe([
    executar('t1', { numero: 1 }),
    resultado('t1', false, { ms: 169, resumo: 'a fase 1 ainda não tem o teste decidido' }),
    arq('decidir_teste', { numero: 1 }),
    executar('t2', { numero: 1 }),
    fim(1),
    resultado('t2', true)
  ])
  assert.deepEqual(tentativas(ls), [1])
  assert.equal(ls.filter((l) => l.tipo === 'fase-fim').length, 1, 'o fim do dev entra na fase certa')
})

test('G-web: a volta com resposta_ao_dev é a mesma tentativa retomada, sem número novo', () => {
  const ls = linhasDe(
    [
      executar('a', { numero: 1 }),
      fim(1, { resultado: 'DÚVIDA: posso?', impasseMotivo: 'duvida' }),
      resultado('a', true),
      executar('b', { numero: 1, resposta_ao_dev: 'Decisão: sim' }),
      fim(1),
      resultado('b', true)
    ],
    new Map([[1, 'Guarda']])
  )
  assert.deepEqual(tentativas(ls), [1, 1])
  assert.deepEqual(
    ls.filter((l) => l.tipo === 'fase-inicio').map((l) => l.tipo === 'fase-inicio' && l.retomada === true),
    [false, true]
  )
  const titulos = entradasDasLinhas(ls).filter((e) => e.id.startsWith('fase-inicio:')).map((e) => e.titulo)
  assert.deepEqual(titulos, ['Começou a fase 1: Guarda', 'Dev retomou a fase 1 (resposta do techlead): Guarda'])
})

test('G-web: o dev que roda de novo depois de reprovado é a tentativa 2, e a recusa no meio não a infla', () => {
  const ls = linhasDe([
    executar('a', { numero: 2 }),
    fim(2),
    resultado('a', true),
    arq('julgar_fase', { numero: 2, passou: false, veredito: 'falta o caso X' }),
    executar('b', { numero: 2 }),
    resultado('b', false, { ms: 50, resumo: 'recusado' }),
    executar('c', { numero: 2 }),
    fim(2),
    resultado('c', true)
  ])
  assert.deepEqual(tentativas(ls), [1, 2])
  const volta = entradasDasLinhas(ls).find((e) => e.id.startsWith('fase-inicio:2:2'))
  assert.match(volta?.titulo ?? '', /^Fase 2 de novo \(tentativa 2\)/)
})

test('G-web: o dev que falhou (ok:false COM fase-fim) continua na linha', () => {
  const ls = linhasDe([executar('a', { numero: 1 }), fim(1, { resultado: 'erro' }), resultado('a', false, { ms: 90_000 })])
  assert.deepEqual(tentativas(ls), [1])
})

test('G-web: o caso real de 14/11 (recusa, dev, dúvida, retomada) fecha em uma tentativa', () => {
  const ls = linhasDe([
    executar('r', { numero: 1 }),
    resultado('r', false, { ms: 169 }),
    arq('decidir_teste', { numero: 1 }),
    executar('d', { numero: 1 }),
    fim(1, { resultado: 'DÚVIDA: ...', impasseMotivo: 'duvida' }),
    resultado('d', true),
    executar('v', { numero: 1, resposta_ao_dev: 'Decisão: adicione o campo' }),
    fim(1),
    resultado('v', true)
  ])
  assert.deepEqual(tentativas(ls), [1, 1])
  const titulos = entradasDasLinhas(ls).filter((e) => e.id.startsWith('fase-inicio:')).map((e) => e.titulo)
  assert.ok(titulos.every((t) => !/tentativa/.test(t)), titulos.join(' | '))
})

test('A-web: review sem veredito vira alarme, nunca "aprovou", e não conta como review feito', () => {
  const ls = linhasDe([ev('review-veredito', { tipo: 'final', semVeredito: true, ms: 1000 })])
  assert.equal(ls.some((l) => l.tipo === 'review'), false)
  const m = ls.find((l) => l.tipo === 'mecanica')
  assert.ok(m?.tipo === 'mecanica' && m.alarme === true && m.falha === true)
  const frase = 'Review final sem veredito: não valeu, a Arquiteta precisa pedir de novo'
  assert.equal(m.texto, frase)
  const d = entradasDasLinhas(ls)
  assert.equal(d.length, 1)
  assert.equal(d[0]!.nivel, 1)
  assert.equal(d[0]!.titulo, frase)
  assert.ok(!d[0]!.redigir, 'o redator não reescreve (poderia dizer "aprovou")')
  const t = montarTraco([{ seq: 1, em: '2026-11-15T10:00:00Z', event: 'review-veredito', tipo: 'final', semVeredito: true }], {})
  assert.equal(t.passos[0]!.acao, frase)
  assert.equal(t.resumo.reviews.final, 0)
  assert.ok(t.alertas.some((a) => /sem veredito/.test(a)))
})

test('A-web: com achado que bloqueia ou a corrigir, o rótulo nunca diz "aprovou"', () => {
  const rotulo = (achados: object) => entradasDasLinhas(linhasDe([ev('review-veredito', { tipo: 'final', achados })]))[0]!.titulo
  assert.equal(rotulo({ bloqueia: 0, corrige: 2, nit: 0 }), 'Review final pediu correção (2)')
  assert.match(rotulo({ bloqueia: 1, corrige: 0, nit: 0 }), /achou 1 problema que bloqueia/)
  assert.equal(rotulo({ bloqueia: 0, corrige: 0, nit: 3 }), 'Review final aprovou')
  for (const a of [{ bloqueia: 0, corrige: 1, nit: 0 }, { bloqueia: 2, corrige: 0, nit: 0 }]) assert.ok(!/aprovou/.test(rotulo(a)))
})
