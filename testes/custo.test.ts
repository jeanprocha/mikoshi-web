import assert from 'node:assert/strict'
import { test } from 'node:test'
import { estimarCustoUsd } from '../compartilhado/custo.ts'

// 12/11: os modelos 5.5 caíam no preço do Opus 5 (o começo do nome casava com 'claude-opus-5').
test('custo: os 5.5 têm preço próprio, com a leitura de cache a 0,05 da entrada', () => {
  const uso = { entrada: 1_000_000, saida: 1_000_000, cacheLeitura: 1_000_000 }
  assert.ok(Math.abs(estimarCustoUsd('claude-opus-5-5', uso) - 24.2) < 1e-9)
  assert.ok(Math.abs(estimarCustoUsd('claude-sonnet-5-5', uso) - 12.1) < 1e-9)
  assert.ok(Math.abs(estimarCustoUsd('claude-haiku-5-5', uso) - 0.61) < 1e-9)
  assert.ok(Math.abs(estimarCustoUsd('claude-opus-5-5[1m]', uso) - 24.2) < 1e-9)
  assert.ok(Math.abs(estimarCustoUsd('claude-opus-5', uso) - 30.5) < 1e-9)
})
