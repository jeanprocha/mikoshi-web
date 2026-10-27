import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ehMecanica, linhasDe, type EventoCru } from '../compartilhado/linhas.ts'
import { montarTraco } from '../compartilhado/traco.ts'
import { eventosDaAtividade } from '../servidor/historico.ts'
import { raizTemporaria, VENCIDAS } from './apoio.ts'

let seq = 0
const em = (s: number) => new Date(Date.UTC(2026, 9, 22, 4, 0, s)).toISOString()
const ev = (event: string, s: number, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: em(s), ...campos })

/** Uma condução pequena, no formato que a ponte grava desde a instrumentação (2026-10-22). */
function conducao(): EventoCru[] {
  seq = 0
  return [
    ev('sessao', 0, { modelo: 'claude-opus-5' }),
    ev('uso', 1, { ator: 'arquiteta', modelo: 'claude-opus-5', entrada: 1000, saida: 200, cacheLeitura: 5000, cacheEscrita: 0, custoEstimadoUsd: 0.05 }),
    ev('texto', 1, { texto: 'Vou conferir o banco.', tipo: 'narracao' }),
    ev('ferramenta-inicio', 1, { toolUseId: 't1', nome: 'mcp__arquiteta__consultar_ambiente', ator: 'arquiteta', modelo: 'claude-opus-5', porque: 'Vou conferir o banco.' }),
    // O eco do handler: detalhe da mesma chamada, não conta de novo.
    ev('ferramenta-inicio', 1, { nome: 'consultar_ambiente', ator: 'arquiteta', detalhe: true }),
    ev('ferramenta-fim', 3, { ator: 'arquiteta', detalhe: true, saida: '[...]' }),
    ev('ferramenta-resultado', 3, { toolUseId: 't1', nome: 'mcp__arquiteta__consultar_ambiente', ok: true, ms: 2500 }),
    ev('uso', 4, { ator: 'arquiteta', modelo: 'claude-opus-5', entrada: 300, saida: 100, custoEstimadoUsd: 0.02 }),
    ev('ferramenta-inicio', 4, { toolUseId: 't2', nome: 'mcp__arquiteta__perguntar_ao_jean', ator: 'arquiteta', modelo: 'claude-opus-5', porque: 'Preciso do ok.' }),
    ev('pergunta', 4, { id: 'p1', tipo: 'pergunta', texto: 'Pode?' }),
    ev('resposta', 64, { id: 'p1', tipo: 'pergunta', texto: 'pode' }),
    ev('ferramenta-resultado', 64, { toolUseId: 't2', ok: true, ms: 60000 }),
    // O executor de uma fase: uso estimado e o fase-fim com o custo REAL da sessão dele.
    ev('uso', 70, { ator: 'executor', modelo: 'claude-sonnet-5', entrada: 2000, saida: 500, custoEstimadoUsd: 0.03, fase: 1 }),
    ev('ferramenta-inicio', 70, { toolUseId: 'x1', nome: 'Bash', ator: 'executor', modelo: 'claude-sonnet-5', porque: 'Rodo os testes.', fase: 1 }),
    ev('ferramenta-fim', 75, { toolUseId: 'x1', ator: 'executor', ms: 5000, fase: 1 }),
    ev('uso', 76, { ator: 'executor', modelo: 'claude-sonnet-5', entrada: 100, saida: 50, custoEstimadoUsd: 0.01, fase: 1 }),
    ev('fase-fim', 77, { ator: 'executor', fase: 1, custoUsd: 0.06, modelo: 'claude-sonnet-5', ms: 7000 }),
    ev('uso', 80, { ator: 'arquiteta', modelo: 'claude-opus-5', entrada: 100, saida: 80, custoEstimadoUsd: 0.01 }),
    ev('turno-fim', 81, { custoUsd: 0.09 })
  ]
}

test('traço: cada ferramenta com quem, por quê, modelo, duração e o custo da chamada que a decidiu', () => {
  const t = montarTraco(conducao())
  const consulta = t.passos.find((p) => p.acao === 'consultar_ambiente')!
  assert.equal(t.passos.filter((p) => p.acao === 'consultar_ambiente').length, 1, 'o eco do handler não duplica')
  assert.deepEqual([consulta.ator, consulta.porque, consulta.modelo, consulta.ms, consulta.custoUsd], ['arquiteta', 'Vou conferir o banco.', 'claude-opus-5', 2500, 0.05])
  assert.deepEqual(consulta.tokens, { entrada: 1000, saida: 200, cache: 5000 })
  const bash = t.passos.find((p) => p.acao === 'Bash')!
  assert.deepEqual([bash.ator, bash.fase, bash.ms, bash.custoUsd], ['executor', 1, 5000, 0.03])
})

test('traço: a chamada sem ferramenta vira "respondeu"; a espera do Jean e os dois custos', () => {
  const t = montarTraco(conducao())
  const respostas = t.passos.filter((p) => p.tipo === 'resposta')
  assert.deepEqual(respostas.map((p) => [p.ator, p.custoUsd]), [['executor', 0.01], ['arquiteta', 0.01]])
  const espera = t.passos.find((p) => p.tipo === 'espera')!
  assert.equal(espera.ator, 'jean')
  assert.equal(espera.ms, 60000)
  assert.equal(t.totais.esperaDoJeanMs, 60000)
  assert.equal(t.totais.custoRealUsd.toFixed(2), '0.15', 'real: turno-fim (0,09) + fase-fim (0,06)')
  assert.equal(t.totais.custoEstimadoUsd.toFixed(2), '0.12', 'estimado: a soma dos usos')
  assert.equal(t.totais.porAtor.executor!.custoUsd.toFixed(2), '0.04', 'o fase-fim não soma de novo no ator')
  assert.equal(t.totais.porModelo['claude-opus-5']!.custoUsd.toFixed(2), '0.08')
  assert.equal(t.passos.find((p) => p.tipo === 'fase')!.acao, 'fase 1 terminou')
})

test('traço: jsonl de antes da instrumentação (sem ator, modelo nem uso) ainda monta, sem custo por passo', () => {
  const r = eventosDaAtividade(raizTemporaria(), VENCIDAS)!
  const t = montarTraco(r.eventos as EventoCru[])
  assert.ok(t.passos.length > 0)
  assert.ok(t.passos.some((p) => p.tipo === 'fase'))
  assert.ok(t.totais.custoRealUsd > 0, 'o real vem dos turno-fim e fase-fim, que já existiam')
})

test('traço: sem turno-fim na cópia arquivada, o custo real vem do custo-final da conclusão', () => {
  seq = 0
  const t = montarTraco([ev('fase-fim', 1, { fase: 1, custoUsd: 0.5, ator: 'executor' }), ev('custo-final', 2, { fases: 0.5, conducao: 3.2, total: 3.7 })])
  assert.equal(t.totais.custoRealUsd, 3.7)
})

test('traço: com custo-final, o turno-fim do processo todo não vira o custo desta atividade (cadeia de 24/10)', () => {
  seq = 0
  // O turno-fim é do processo da Arquiteta, que atravessou várias atividades; o custo-final é o que a condução gastou DESTA.
  const t = montarTraco([ev('fase-fim', 1, { fase: 1, custoUsd: 0.5, ator: 'executor' }), ev('turno-fim', 2, { custoUsd: 14.98 }), ev('custo-final', 3, { fases: 0.5, conducao: 1.1, total: 1.6 })])
  assert.equal(t.totais.custoRealUsd, 1.6)
  // Sem custo-final (atividade ainda em curso), o turno-fim continua entrando na soma, como sempre entrou.
  seq = 0
  const emCurso = montarTraco([ev('fase-fim', 1, { fase: 1, custoUsd: 0.5, ator: 'executor' }), ev('turno-fim', 2, { custoUsd: 2 })])
  assert.equal(emCurso.totais.custoRealUsd, 2.5)
})

test('frequência: ferramentas e a narração do executor são mecânicas; a fala da Arquiteta, a pergunta e a fase são marcos', () => {
  seq = 0
  const ls = linhasDe([
    ev('texto', 1, { texto: 'Planejo assim.', tipo: 'narracao' }),
    ev('ferramenta-inicio', 2, { nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } }),
    ev('texto', 3, { texto: 'lendo o arquivo', ator: 'executor', fase: 1 }),
    ev('ferramenta-inicio', 3, { nome: 'Read', input: { file_path: 'a.ts' }, ator: 'executor', fase: 1 }),
    ev('pergunta', 4, { id: 'p', tipo: 'pergunta', texto: 'Pode?' })
  ], new Map())
  const mecanicas = ls.filter(ehMecanica).map((l) => l.tipo)
  assert.deepEqual(mecanicas, ['fala', 'ferramentas'])
  assert.deepEqual(ls.filter((l) => !ehMecanica(l)).map((l) => l.tipo), ['fala', 'fase-inicio', 'pergunta'])
})

test('frequência: o fim de um review de fundo não fecha a fase que está rodando', () => {
  seq = 0
  const ls = linhasDe([
    ev('ferramenta-inicio', 1, { nome: 'mcp__arquiteta__executar_fase', input: { numero: 2 } }),
    ev('fase-fim', 2, { revisorFundo: true, custoUsd: 0.1, ator: 'revisor' }),
    ev('fase-fim', 3, { fase: 2, custoUsd: 0.2, ator: 'executor' })
  ], new Map())
  const fins = ls.filter((l) => l.tipo === 'fase-fim')
  assert.equal(fins.length, 1)
  assert.equal(fins[0]!.tipo === 'fase-fim' && fins[0]!.custoUsd, 0.2)
})

test('traço: resumo por fase, plano contra acrescentadas e os alertas (2026-10-23)', () => {
  seq = 0
  const eventos: EventoCru[] = [
    ev('ferramenta-inicio', 0, { toolUseId: 'd1', nome: 'mcp__arquiteta__definir_fases', ator: 'arquiteta', input: { fases: [{}, {}] } }),
    ev('fase-fim', 10, { ator: 'executor', fase: 1, custoUsd: 1.5, ms: 20 * 60_000 }),
    ev('fase-fim', 20, { ator: 'executor', fase: 1, custoUsd: 0.5, ms: 60_000 }),
    ev('review-veredito', 30, { tipo: 'fase', fase: 1, ms: 9 * 60_000 }),
    ev('ferramenta-inicio', 40, { toolUseId: 'a1', nome: 'mcp__arquiteta__acrescentar_fase', ator: 'arquiteta', input: { fases: [{}, {}, {}] } }),
    ev('review-veredito', 50, { tipo: 'final', ms: 60_000 }),
    ev('custo-final', 60, { total: 6 })
  ]
  const t = montarTraco(eventos, { porte: 'pequeno' })
  assert.deepEqual(t.resumo.porFase, [{ fase: 1, tentativas: 2, ms: 21 * 60_000, custoUsd: 2 }])
  assert.equal(t.resumo.fasesDoPlano, 2)
  assert.equal(t.resumo.fasesAcrescentadas, 3)
  assert.deepEqual(t.resumo.reviews, { fase: 1, final: 1, ms: 10 * 60_000 })
  assert.equal(t.alertas.length, 4, t.alertas.join(' | '))
  assert.ok(t.alertas.some((a) => a.includes('fase 1 levou 21 min') && a.includes('2 tentativas')))
  assert.ok(t.alertas.some((a) => a.includes('review(s) de fase')))
  assert.ok(t.alertas.some((a) => a.includes('plano tinha 2') && a.includes('mais 3')))
  assert.ok(t.alertas.some((a) => a.includes('acima do teto de US$ 5')))
  // Sem nada fora do normal, nenhum alerta; o custo arquivado conta para o teto.
  assert.deepEqual(montarTraco(conducao()).alertas, [])
  assert.ok(montarTraco(conducao(), { custoArquivadoUsd: 40, porte: 'grande' }).alertas.some((a) => a.includes('teto de US$ 30')))
})

test('cadeia longa: só a partir de 2 ancestrais (a 3ª atividade) aparece o alerta', () => {
  assert.deepEqual(montarTraco(conducao()).alertas, [])
  assert.deepEqual(montarTraco(conducao(), { cadeia: { profundidade: 0 } }).alertas, [])
  assert.deepEqual(montarTraco(conducao(), { cadeia: { profundidade: 1, primeira: 'Primeira' } }).alertas, [])
  const alertas = montarTraco(conducao(), { cadeia: { profundidade: 2, primeira: 'Primeira' } }).alertas
  assert.deepEqual(alertas, ['Esta é a 3ª atividade de uma cadeia nascida de achados de review (origem: Primeira). Considere parar e registrar o resto para depois.'])
  assert.ok(montarTraco(conducao(), { cadeia: { profundidade: 6 } }).alertas[0]?.startsWith('Esta é a 7ª atividade'))
})

test('G.29: o traço soma por papel — PO, techlead, QA — e dev entra como executor; a troca de agente é marco, sem custo', () => {
  seq = 0
  const t = montarTraco([
    ev('agente', 0, { ator: 'po', papel: 'po', modelo: 'claude-opus-5', motivo: 'inicio' }),
    ev('uso', 1, { ator: 'po', modelo: 'claude-opus-5', custoEstimadoUsd: 0.1 }),
    ev('ferramenta-inicio', 1, { toolUseId: 'p1', nome: 'mcp__arquiteta__aprovar_spec', ator: 'po' }),
    ev('agente', 2, { ator: 'techlead', papel: 'techlead', modelo: 'claude-sonnet-5', motivo: 'troca' }),
    ev('uso', 3, { ator: 'techlead', modelo: 'claude-sonnet-5', custoEstimadoUsd: 0.02 }),
    ev('ferramenta-inicio', 3, { toolUseId: 't1', nome: 'mcp__arquiteta__executar_fase', ator: 'techlead' }),
    ev('uso', 4, { ator: 'dev', modelo: 'claude-sonnet-5', custoEstimadoUsd: 0.03, fase: 1 }),
    ev('ferramenta-inicio', 4, { toolUseId: 'd1', nome: 'Bash', ator: 'dev', fase: 1 }),
    ev('fase-fim', 5, { ator: 'dev', fase: 1, custoUsd: 0.05, ms: 1000 }),
    ev('agente', 6, { ator: 'qa', papel: 'qa', modelo: 'claude-sonnet-5', motivo: 'troca' }),
    ev('uso', 7, { ator: 'qa', modelo: 'claude-sonnet-5', custoEstimadoUsd: 0.04 }),
    ev('ferramenta-inicio', 7, { toolUseId: 'q1', nome: 'mcp__arquiteta__testar_na_tela', ator: 'qa' }),
    ev('uso', 8, { ator: 'qa', modelo: 'claude-sonnet-5', custoEstimadoUsd: 0.01 }),
    // O turno da QA fecha o "respondeu" dela, não o da Arquiteta.
    ev('turno-fim', 9, { ator: 'qa', custoUsd: 0.06 })
  ])
  const por = (k: string) => [t.totais.porAtor[k]?.passos, Number((t.totais.porAtor[k]?.custoUsd ?? 0).toFixed(2))]
  assert.deepEqual(Object.keys(t.totais.porAtor).sort(), ['executor', 'po', 'qa', 'techlead'], 'dev não abre uma linha à parte e a troca de agente não conta como ator')
  assert.deepEqual(por('po'), [1, 0.1])
  assert.deepEqual(por('techlead'), [1, 0.02])
  assert.deepEqual(por('executor'), [2, 0.03], 'a ferramenta do dev e o fase-fim; o custo real do fase-fim não soma de novo')
  assert.deepEqual(por('qa'), [2, 0.05], 'a ferramenta e o "respondeu" que o turno-fim da QA fechou')
  const trocas = t.passos.filter((p) => p.tipo === 'agente')
  assert.deepEqual(trocas.map((p) => [p.ator, p.acao, p.porque, p.modelo]), [
    ['po', 'a bola passou para po', 'inicio', 'claude-opus-5'],
    ['techlead', 'a bola passou para techlead', 'troca', 'claude-sonnet-5'],
    ['qa', 'a bola passou para qa', 'troca', 'claude-sonnet-5']
  ])
  assert.equal(t.totais.custoEstimadoUsd.toFixed(2), '0.20')
})
