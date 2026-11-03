import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { reinicioCurto, rotuloDoPlano, usoDoArquivo } from '../compartilhado/usoDoPlano.ts'
import { criarServidor } from '../servidor/http.ts'
import { raizTemporaria } from './apoio.ts'

// 03/11: o uso do plano do Claude — o arquivo que a ponte grava vira as linhas do cartão "Limites de uso do plano".

// O que a ponte gravou na VPS em 03/11 (o mesmo do painel do Claude Code: 83% semanal, Fable 96%).
const DA_VPS = {
  em: '2026-11-03T03:41:33.531Z',
  plano: 'max',
  limites: [
    { kind: 'weekly_scoped', group: 'weekly', percent: 96, severity: 'critical', resets_at: '2026-11-04T13:00:00.097024+00:00', scope: { model: { id: null, display_name: 'Fable' }, surface: null }, is_active: true },
    { kind: 'weekly_all', group: 'weekly', percent: 83, severity: 'warning', resets_at: '2026-11-04T13:00:00.096876+00:00', scope: null, is_active: false }
  ],
  cincoHoras: null,
  semanal: { utilization: 83, resets_at: '2026-11-04T13:00:00.096876+00:00' }
}

test('usoDoArquivo: a janela "todos os modelos" vem primeiro (é a do anel); cada modelo com o rótulo do servidor', () => {
  const u = usoDoArquivo(DA_VPS)!
  assert.deepEqual(
    u.janelas.map((j) => [j.rotulo, j.percent, j.severidade, j.principal]),
    [
      ['Semanal · todos os modelos', 83, 'aviso', true],
      ['Semanal · Fable', 96, 'critico', false]
    ]
  )
  assert.equal(rotuloDoPlano(u.plano), 'Max')
})

test('usoDoArquivo: sem a lista, as janelas fixas; erro do SDK, sem arquivo ou sem janela é null', () => {
  const u = usoDoArquivo({ em: 'x', plano: null, semanal: { utilization: 91, resets_at: null }, cincoHoras: { utilization: 20, resets_at: null } })!
  assert.deepEqual(u.janelas.map((j) => [j.rotulo, j.severidade]), [['Semanal · todos os modelos', 'critico'], ['Sessão (5 h)', 'ok']])
  assert.equal(usoDoArquivo({ em: 'x', erro: 'o SDK não respondeu' }), null)
  assert.equal(usoDoArquivo(null), null)
  assert.equal(usoDoArquivo({ em: 'x', limites: [] }), null)
})

test('reinicioCurto: "Reinicia qua., 10:00" no fuso de Brasília', () => {
  assert.equal(reinicioCurto('2026-11-04T13:00:00.096876+00:00', 'America/Sao_Paulo'), 'Reinicia qua., 10:00')
  assert.equal(reinicioCurto(null), null)
})

test('GET /api/uso-do-plano serve o arquivo da ponte (null sem ele)', async () => {
  const raiz = raizTemporaria()
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { systemd: null, usoDoPlanoMs: 0 })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()))
  const base = `http://127.0.0.1:${(s.address() as { port: number }).port}`
  try {
    assert.deepEqual(await (await fetch(`${base}/api/uso-do-plano`)).json(), { uso: null })
    mkdirSync(join(raiz, 'mikoshi-ponte'), { recursive: true })
    writeFileSync(join(raiz, 'mikoshi-ponte', 'uso-do-plano.json'), JSON.stringify(DA_VPS))
    const { uso } = (await (await fetch(`${base}/api/uso-do-plano`)).json()) as { uso: { janelas: { percent: number }[] } }
    assert.equal(uso.janelas[0]!.percent, 83)
  } finally {
    s.close()
  }
})
