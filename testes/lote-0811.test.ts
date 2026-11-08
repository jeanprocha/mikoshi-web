import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fatosDasLinhas } from '../compartilhado/avisos.ts'
import { entradasDasLinhas } from '../compartilhado/diario.ts'
import { type EventoCru, linhasDe, medidasDasFases } from '../compartilhado/linhas.ts'
import { passosDe, resumoDosPassos } from '../compartilhado/passos.ts'
import type { Fase } from '../compartilhado/tipos.ts'

// 08/11 (avaliação da 6.4 da REIN): o tempo que a Linha de passos mostra, a dúvida do dev e a suíte que a plataforma roda no fechamento.

let seq = 0
const em = (s: number) => new Date(Date.UTC(2026, 10, 8, 10, 0, s)).toISOString()
const ev = (s: number, event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: em(s), ...campos })
const T0 = Date.UTC(2026, 10, 8, 10, 0, 0)

// PO → techlead: a fase 7 tem uma volta que parou com DÚVIDA (60 s) e a continuação com a resposta (30 s); a fase 5 é de ambiente.
const EVENTOS: EventoCru[] = [
  ev(0, 'agente', { papel: 'po', modelo: 'claude-opus-5-5', motivo: 'inicio', sessao: 'nova' }),
  ev(100, 'agente', { papel: 'techlead', modelo: 'claude-sonnet-5-5', motivo: 'troca', sessao: 'nova' }),
  ev(110, 'ferramenta-inicio', { ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 7 } }),
  ev(111, 'ferramenta-inicio', { ator: 'executor', nome: 'Read', input: { file_path: '/x/OsNova.vue' }, fase: 7 }),
  ev(171, 'fase-fim', { ator: 'executor', fase: 7, ms: 60_000, custoUsd: 0.1, impasse: true, impasseMotivo: 'duvida', resultado: 'DÚVIDA do dev (depois de 1 min): DÚVIDA: o Cancelar não desliga usarEnderecoNovo; zero ele também?' }),
  ev(180, 'ferramenta-inicio', { ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 7, resposta_ao_dev: 'sim, zere' } }),
  ev(181, 'ferramenta-inicio', { ator: 'executor', nome: 'Edit', input: { file_path: '/x/OsNova.vue' }, fase: 7 }),
  ev(211, 'fase-fim', { ator: 'executor', fase: 7, ms: 30_000, custoUsd: 0.05, resultado: 'ok' }),
  ev(212, 'teste-da-fase', { numero: 7, comando: 'npm test', codigo: 0 }),
  ev(300, 'agente', { papel: 'arquiteta', momento: 'fechamento', modelo: 'claude-opus-5-5', motivo: 'troca', sessao: 'nova' }),
  ev(301, 'suite-medida-inicio', { repositorio: 'Ctrle7Web', comando: 'npm test' }),
  ev(457, 'suite-medida', { repositorio: 'Ctrle7Web', comando: 'npm test', codigo: 0, ms: 156_000 })
]
const FASES: Fase[] = [
  { numero: 5, nome: 'Publicar o Web', estado: 'ok', tentativa: 1, tipo: 'ambiente', emCursoDesde: '10:03', concluidaEm: '10:04', concluidaEmIso: em(250) },
  { numero: 7, nome: 'Corrigir a guarda', estado: 'ok', tentativa: 1 }
] as Fase[]

test('dúvida: a volta do dev que parou numa dúvida NÃO é "concluída" — nem no aviso, nem no diário', () => {
  const linhas = linhasDe(EVENTOS, new Map([[7, 'Corrigir a guarda']]))
  const fim = linhas.find((l) => l.tipo === 'fase-fim' && l.impasse === 'duvida')
  assert.ok(fim, 'o fase-fim leva o motivo do impasse')
  const fatos = fatosDasLinhas(linhas, em(5)).map((f) => f.texto)
  assert.ok(fatos.some((t) => /Fase 7 \(Corrigir a guarda\): o dev parou com uma dúvida e devolveu ao techlead .*zero ele também\?/.test(t)), fatos.join('\n'))
  assert.equal(fatos.filter((t) => /Fase 7 .*concluída/.test(t)).length, 1, 'concluída só a volta que terminou')
  const diario = entradasDasLinhas(linhas, new Map([[7, 'Corrigir a guarda']]), { agora: T0 + 3_600_000 }).map((e) => e.titulo)
  assert.ok(diario.includes('Dev perguntou ao techlead na fase 7 (Corrigir a guarda)') || diario.some((t) => t.startsWith('Dev perguntou ao techlead na')), diario.join('\n'))
})

test('tempo: a DEV soma todas as voltas (a dúvida e a continuação), e o custo também', () => {
  const linhas = linhasDe(EVENTOS)
  const m = medidasDasFases(linhas)['7']!
  assert.equal(m.voltas, 2)
  assert.equal(Math.round((m.custoUsd ?? 0) * 100) / 100, 0.15)
  assert.ok(m.ms !== null && m.ms >= 90_000, `ms ${m.ms}`)
})

test('Linha de passos: o cabeçalho diz a duração da atividade e, à parte, os devs; o techlead mostra os devs separados', () => {
  const linhas = linhasDe(EVENTOS)
  const passos = passosDe(linhas, FASES, medidasDasFases(linhas), null)
  const r = resumoDosPassos(passos, null)
  assert.ok(r.totalMs !== null && r.totalMs >= 457_000, `total ${r.totalMs}`)
  assert.ok(r.ms < r.totalMs!, 'os devs são parte da duração, não ela')
  const techlead = passos.find((p) => p.ator === 'techlead')!
  assert.ok(techlead.msDosDevs !== undefined && techlead.msDosDevs >= 90_000, `msDosDevs ${techlead.msDosDevs}`)
})

test('Linha de passos: a fase de ambiente entra na hora em que rodou, com a duração, não no fim com "—"', () => {
  const linhas = linhasDe(EVENTOS)
  const passos = passosDe(linhas, FASES, medidasDasFases(linhas), null)
  const i5 = passos.findIndex((p) => p.numero === 5)
  const iFechamento = passos.findIndex((p) => p.ator === 'arquiteta')
  assert.ok(i5 >= 0 && i5 < iFechamento, passos.map((p) => p.numero ?? p.ator).join(' '))
  assert.equal(passos[i5]!.ms, 70_000, 'o início vem em HH:MM (10:03) e o fim em ISO (10:04:10)')
})

test('fechamento: a suíte que a plataforma roda aparece na frequência (rodando e o resultado)', () => {
  const linhas = linhasDe(EVENTOS)
  const textos = linhas.filter((l) => l.tipo === 'mecanica').map((l) => (l.tipo === 'mecanica' ? l.texto : ''))
  assert.ok(textos.some((t) => t.startsWith('a plataforma está rodando a suíte inteira de Ctrle7Web')), textos.join('\n'))
  assert.ok(textos.includes('a plataforma rodou a suíte inteira de Ctrle7Web: passou em 156 s'), textos.join('\n'))
})
