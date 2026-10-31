import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dataExata, haTempo, tamanhoCurto } from '../web/src/formatos.ts'

// A hora das mensagens do chat (31/10): "há 2 minutos", como no Claude Code; a hora exata no tooltip.

const T = Date.parse('2026-10-31T12:00:00.000Z')
const antes = (ms: number) => new Date(T - ms).toISOString()

test('haTempo: agora mesmo, minutos, horas, dias — no singular e no plural; depois de um mês, a data', () => {
  assert.equal(haTempo(antes(10_000), T), 'agora mesmo')
  assert.equal(haTempo(antes(44_000), T), 'agora mesmo')
  assert.equal(haTempo(antes(50_000), T), 'há 1 minuto')
  assert.equal(haTempo(antes(60_000), T), 'há 1 minuto')
  assert.equal(haTempo(antes(2 * 60_000), T), 'há 2 minutos')
  assert.equal(haTempo(antes(59 * 60_000), T), 'há 59 minutos')
  assert.equal(haTempo(antes(60 * 60_000), T), 'há 1 hora')
  assert.equal(haTempo(antes(3 * 3_600_000), T), 'há 3 horas')
  assert.equal(haTempo(antes(24 * 3_600_000), T), 'há 1 dia')
  assert.equal(haTempo(antes(5 * 86_400_000), T), 'há 5 dias')
  assert.match(haTempo(antes(60 * 86_400_000), T), /^\d{2}\/\d{2}\/\d{4}$/)
  assert.equal(haTempo(undefined, T), '')
  assert.equal(haTempo('lixo', T), '')
  assert.equal(haTempo(antes(-5_000), T), 'agora mesmo', 'relógio do navegador um pouco atrás do servidor')
})

test('dataExata e tamanhoCurto', () => {
  assert.match(dataExata('2026-10-31T12:00:09.000Z'), /^\d{2}\/\d{2}\/2026 às \d{2}:\d{2}:09$/)
  assert.equal(dataExata(undefined), '')
  assert.deepEqual([0, 900, 2048, 1_572_864].map(tamanhoCurto), ['0 B', '900 B', '2 KB', '1,5 MB'])
})
