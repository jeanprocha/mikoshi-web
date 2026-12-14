import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type EventoCru, linhasDe, medidasDasFases } from '../compartilhado/linhas.ts'
import { agruparSubitens, etapaDoPasso, passosDe, resumoDosPassos, subitensDoPasso, temDetalhe } from '../compartilhado/passos.ts'
import type { Fase } from '../compartilhado/tipos.ts'
import { lerHistorico } from '../servidor/historico.ts'
import { raizTemporaria, VENCIDAS } from './apoio.ts'

// A Linha de passos (§11 R5): as linhas da Frequência e as fases do plano viram uma lista — uma linha por perna e uma por fase.

let seq = 0
const ev = (s: number, event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: new Date(Date.UTC(2026, 9, 31, 10, 0, s)).toISOString(), ...campos })
const T0 = Date.UTC(2026, 9, 31, 10, 0, 0)

// PO → Arquiteta (plano) → techlead (fase 1 com o dev, duas tentativas; decide o teste da fase 2 antes de abri-la) → QA com a bola.
const EVENTOS: EventoCru[] = [
  ev(0, 'agente', { papel: 'po', modelo: 'claude-opus-5', motivo: 'inicio', sessao: 'nova' }),
  ev(2, 'texto', { ator: 'po', tipo: 'marco', texto: 'SPEC escrita; peço o ok.' }),
  ev(30, 'agente', { papel: 'arquiteta', momento: 'plano', modelo: 'claude-opus-5', motivo: 'troca', sessao: 'nova' }),
  ev(31, 'uso', { ator: 'arquiteta', modelo: 'claude-opus-5', custoEstimadoUsd: 0.2 }),
  ev(36, 'texto', { ator: 'arquiteta', tipo: 'marco', texto: 'Plano com 2 fases.' }),
  ev(60, 'agente', { papel: 'techlead', modelo: 'claude-sonnet-5', motivo: 'troca', sessao: 'fork' }),
  ev(61, 'texto', { ator: 'techlead', tipo: 'marco', texto: 'Vou abrir a fase 1.' }),
  ev(62, 'ferramenta-inicio', { ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } }),
  ev(63, 'ferramenta-inicio', { ator: 'dev', nome: 'Edit', input: { file_path: '/home/jean/projetos/lab/src/a.js' }, fase: 1 }),
  ev(65, 'texto', { ator: 'dev', texto: 'fiz, mas o teste falhou', fase: 1 }),
  ev(70, 'fase-fim', { ator: 'dev', custoUsd: 0.3, resultado: 'falhou' }),
  ev(71, 'teste-da-fase', { numero: 1, comando: 'node testar.mjs', codigo: 1 }),
  ev(72, 'texto', { ator: 'techlead', tipo: 'marco', texto: 'Falhou; refaço a fase 1.' }),
  ev(80, 'ferramenta-inicio', { ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } }),
  ev(81, 'ferramenta-inicio', { ator: 'dev', nome: 'Edit', input: { file_path: '/home/jean/projetos/lab/src/a.js' }, fase: 1 }),
  ev(90, 'fase-fim', { ator: 'dev', custoUsd: 0.4, resultado: 'ok' }),
  ev(91, 'teste-da-fase', { numero: 1, comando: 'node testar.mjs', codigo: 0 }),
  ev(92, 'texto', { ator: 'techlead', tipo: 'marco', texto: 'Fase 1 ok. Entrego para a QA.' }),
  ev(120, 'agente', { papel: 'qa', modelo: 'claude-haiku-4-5', motivo: 'troca' }),
  ev(121, 'texto', { ator: 'qa', tipo: 'narracao', texto: 'Provo C1 pela tela.' })
]
const FASES: Fase[] = [
  { numero: 1, nome: 'Marcar vencidas', estado: 'ok', tentativa: 2 },
  { numero: 2, nome: 'Listar por tipo', estado: 'pendente', comoProvar: 'node testar.mjs lista' }
]

test('passos: uma linha por perna e uma por fase, em ordem de hora; a fase junta as linhas que dizem a fase; o plano pendente vem no fim', () => {
  const linhas = linhasDe(EVENTOS, new Map([[1, 'Marcar vencidas']]))
  const passos = passosDe(linhas, FASES, medidasDasFases(linhas), T0 + 200_000)
  assert.deepEqual(
    passos.map((p) => [p.numero, p.nome, p.ator, p.estado]),
    [
      [null, 'PO', 'po', 'feito'],
      [null, 'Arquiteta · plano', 'arquiteta', 'feito'],
      [null, 'Techlead', 'techlead', 'feito'],
      [1, 'Marcar vencidas', 'executor', 'feito'],
      [null, 'QA', 'qa', 'curso'],
      [2, 'Listar por tipo', 'executor', 'pendente']
    ]
  )
  // Toda linha cai em exatamente um passo (a linha `agente` é a abertura da perna, não uma linha dela).
  assert.equal(passos.reduce((s, p) => s + p.linhas.length, 0), linhas.filter((l) => l.tipo !== 'agente').length)
  const fase1 = passos[3]!
  assert.equal(fase1.tentativa, 2, 'a segunda tentativa reabre o mesmo passo')
  assert.ok(fase1.linhas.filter((l) => l.tipo === 'fase-inicio').length === 2 && fase1.linhas.some((l) => l.tipo === 'ferramentas') && fase1.linhas.some((l) => l.tipo === 'fase-fim'))
  assert.equal(fase1.codigo, 0)
  // 08/11: o custo (e o tempo) somam as duas tentativas — antes valia só a última (0,4).
  assert.equal(Math.round(fase1.custoUsd! * 100) / 100, 0.7)
  assert.ok(fase1.ms !== null && fase1.ms > 0)
  // A fala do techlead sobre a fase (depois do fase-fim, ainda com `fase: 1`) fica no trecho da fase: é o que a Frequência mostrava ali.
  assert.match(fase1.ultima, /Entrego para a QA/)
  assert.ok(fase1.linhas.some((l) => l.tipo === 'fala' && l.ator === 'techlead' && /refaço/.test(l.texto)))
  const techlead = passos[2]!
  assert.ok(techlead.linhas.every((l) => !('fase' in l) || l.fase === null || l.tipo === 'fala'), 'as falas do techlead ficam na perna; o trabalho do dev vai à fase')
  assert.match(techlead.ultima, /Vou abrir a fase 1/)
  assert.equal(techlead.fim, passos[4]!.inicio, 'a perna fecha quando a seguinte abre')
  const qa = passos[4]!
  assert.equal(qa.ms, 200_000 - 120_000, 'a perna em curso corre até agora')
  assert.match(qa.ultima, /Provo C1/)
  const pendente = passos[5]!
  assert.deepEqual([pendente.linhas.length, pendente.ultima, pendente.fase?.numero], [0, 'como provar: node testar.mjs lista', 2])
  // 08/11: totalMs é a duração da atividade (do primeiro passo ao último fim); sem 'agora', não corre com o passo em curso.
  assert.deepEqual(resumoDosPassos(passos), { fases: 2, feitas: 1, dispensadas: 0, ms: fase1.ms, totalMs: 200_000, emCurso: qa })
})

test('passos: sem linha nenhuma, só o plano (tudo pendente); sem plano nem linha, vazio', () => {
  const soPlano = passosDe([], FASES, {}, null)
  assert.deepEqual(soPlano.map((p) => [p.numero, p.estado]), [[1, 'feito'], [2, 'pendente']])
  assert.deepEqual(passosDe([], [], {}, null), [])
})

test('passos: a atividade das fixtures (JSONL da v1, sem evento agente) vira uma perna única mais as fases dela', () => {
  const raiz = raizTemporaria()
  const linhas = linhasDe(lerHistorico(raiz, VENCIDAS, 0, 100000)!.eventos)
  const passos = passosDe(linhas, [], medidasDasFases(linhas), null)
  assert.ok(passos.length > 1)
  assert.equal(passos[0]!.numero, null)
  assert.equal(passos.reduce((s, p) => s + p.linhas.length, 0), linhas.filter((l) => l.tipo !== 'agente').length)
  const fases = passos.filter((p) => p.numero !== null)
  assert.ok(fases.length > 0 && fases.every((p) => p.linhas.some((l) => l.tipo === 'fase-inicio')))
  // Em ordem de hora.
  const inicios = passos.map((p) => (p.inicio ? Date.parse(p.inicio) : 0))
  assert.deepEqual(inicios, [...inicios].sort((a, b) => a - b))
})

test('etapaDoPasso: a etapa no vocabulário do Jean — SPEC, PLAN, DEV (o techlead), DEV n (a fase), QA; a Arquiteta pelo momento', () => {
  seq = 0
  const linhas = linhasDe(EVENTOS)
  const passos = passosDe(linhas, FASES, medidasDasFases(linhas), T0 + 200_000)
  assert.deepEqual(passos.map(etapaDoPasso), ['SPEC', 'PLAN', 'DEV', 'DEV 1', 'QA', 'DEV 2'])
  assert.equal(etapaDoPasso({ numero: null, ator: 'arquiteta', momento: 'triagem' }), 'TRIAGEM')
  assert.equal(etapaDoPasso({ numero: null, ator: 'arquiteta', momento: 'revisao' }), 'REVIEW')
  assert.equal(etapaDoPasso({ numero: null, ator: 'arquiteta', momento: 'fechamento' }), 'FECHAMENTO')
  assert.equal(etapaDoPasso({ numero: null, ator: 'arquiteta', momento: null }), 'ARQUITETA')
})

test('subitensDoPasso: um subitem por fala, por ferramenta e por marco — quem, o que e a hora; a permissão que passou sozinha sai', () => {
  seq = 0
  const linhas = linhasDe([
    ev(0, 'agente', { papel: 'arquiteta', momento: 'revisao', modelo: 'claude-opus-5', motivo: 'troca' }),
    ev(1, 'texto', { ator: 'arquiteta', tipo: 'marco', texto: 'As três fases estão **ok**. Leio as provas.' }),
    ev(2, 'ferramenta-inicio', { ator: 'revisor', toolUseId: 't1', nome: 'Bash', input: { command: 'cat provas/a.txt' } }),
    ev(3, 'ferramenta-fim', { ator: 'revisor', toolUseId: 't1', nome: 'Bash', ok: true, ms: 40 }),
    ev(4, 'ferramenta-inicio', { ator: 'revisor', toolUseId: 't2', nome: 'Read', input: { file_path: '/p/b.md' } }),
    ev(5, 'ferramenta-fim', { ator: 'revisor', toolUseId: 't2', nome: 'Read', ok: false, ms: 10 }),
    ev(6, 'permissao-pedida', { ator: 'revisor', toolName: 'Bash', classe: 'leitura', motivo: 'm', resumo: 'ls' }),
    ev(7, 'permissao-decidida', { ator: 'revisor', toolName: 'Bash', acao: 'liberar', motivo: 'lembrado', por: 'lembrado', resumo: 'ls' }),
    ev(8, 'permissao-decidida', { ator: 'revisor', toolName: 'Edit', acao: 'liberar', motivo: 'auto', resumo: 'x' })
  ])
  const subs = subitensDoPasso(linhas)
  assert.deepEqual(
    subs.map((s) => [s.quem, s.oque, s.falha]),
    [
      ['arquiteta', 'As três fases estão ok. Leio as provas.', false],
      ['revisor', 'Bash cat provas/a.txt', false],
      ['revisor', 'Read /p/b.md', true]
    ]
  )
  assert.equal(subs[1]!.em, new Date(Date.UTC(2026, 9, 31, 10, 0, 2)).toISOString())
  assert.equal(subs[2]!.em, new Date(Date.UTC(2026, 9, 31, 10, 0, 4)).toISOString())
})

test('agruparSubitens (03/11): passos seguidos do mesmo agente numa linha; fala, pergunta e outro agente cortam a sequência', () => {
  let s = 0
  const e = (event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: s, event, em: new Date(Date.UTC(2026, 10, 3, 1, 0, s++)).toISOString(), ...campos })
  const linhas = linhasDe([
    e('agente', { papel: 'arquiteta', momento: 'plano', motivo: 'inicio' }),
    e('ferramenta-inicio', { ator: 'revisor', nome: 'Bash', input: { command: "sed -n '1,70p' a.md" } }),
    e('ferramenta-inicio', { ator: 'revisor', nome: 'Bash', input: { command: 'wc -l a.md' } }),
    e('texto', { ator: 'revisor', texto: 'Resposta: li tudo.' }),
    e('texto', { ator: 'revisor', texto: 'Resposta: e mais isto.' }),
    e('ferramenta-inicio', { ator: 'revisor', nome: 'Bash', input: { command: 'ls' } }),
    e('agente', { papel: 'qa', motivo: 'troca' }),
    e('ferramenta-inicio', { ator: 'qa', nome: 'Read', input: { file_path: '/x/a.ts' } }),
    e('ferramenta-inicio', { ator: 'qa', nome: 'Read', input: { file_path: '/x/b.ts' } })
  ])
  const grupos = agruparSubitens(subitensDoPasso(linhas))
  assert.deepEqual(
    grupos.map((g) => [g.quem, g.itens.length]),
    [
      ['revisor', 2],
      ['revisor', 1],
      ['revisor', 1],
      ['revisor', 1],
      ['qa', 2]
    ]
  )
})

test('temDetalhe (03/11): só abre o que tem mais do que a linha mostra', () => {
  const base = { id: 'x', quem: 'revisor' as const, em: undefined, fala: false, falha: false }
  const ferr = linhasDe([{ seq: 0, event: 'ferramenta-inicio', ator: 'revisor', nome: 'Bash', input: { command: 'ls' } }])[0]!
  assert.equal(temDetalhe({ ...base, oque: 'Bash ls', linha: ferr, item: { nome: 'Bash', alvo: 'ls', ok: true, ms: 10 } }), false, 'a ferramenta sem saída repetiria o título')
  assert.equal(temDetalhe({ ...base, oque: 'Bash ls', linha: ferr, item: { nome: 'Bash', alvo: 'ls', ok: true, resumo: 'a.md\nb.md' } }), true)
  const curta = linhasDe([{ seq: 0, event: 'texto', ator: 'revisor', texto: 'Li tudo.' }])[0]!
  assert.equal(temDetalhe({ ...base, oque: 'Li tudo.', linha: curta, item: null, fala: true }), false)
  const longa = linhasDe([{ seq: 0, event: 'texto', ator: 'revisor', texto: 'x'.repeat(200) }])[0]!
  assert.equal(temDetalhe({ ...base, oque: 'x', linha: longa, item: null, fala: true }), true)
})

test('ok único (03/11): sem PO, o ok do plano leva a SPEC — o PLAN diz "SPEC e plano" e a perna da SPEC diz que passou junto', () => {
  let s = 0
  const e = (event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: s, event, em: new Date(Date.UTC(2026, 10, 3, 2, 0, s++)).toISOString(), ...campos })
  const comSpec = (spec: unknown) =>
    linhasDe([
      e('agente', { papel: 'po', motivo: 'inicio' }),
      e('ferramenta-inicio', { ator: 'po', nome: 'mcp__arquiteta__observar_projeto', input: {} }),
      e('texto', { ator: 'po', tipo: 'marco', texto: 'SPEC escrita.' }),
      e('agente', { papel: 'arquiteta', momento: 'plano', motivo: 'troca' }),
      e('pergunta', { id: 'g1', tipo: 'gate-plano', texto: 'SPEC e plano', ...(spec ? { spec } : {}) }),
      e('resposta', { id: 'g1', tipo: 'gate-plano', aprovado: true, texto: 'ok' })
    ])
  const junto = passosDe(comSpec({ objetivo: 'x' }), [], {}, null)
  assert.equal(junto.find((p) => p.ator === 'arquiteta')!.ultima, 'o Jean aprovou (SPEC e plano)')
  assert.equal(junto.find((p) => p.ator === 'po')!.ultima, 'SPEC aprovada junto com o plano (um ok só)')
  // Com PO (o ok do plano sem `spec`): nada muda.
  const separado = passosDe(comSpec(null), [], {}, null)
  assert.equal(separado.find((p) => p.ator === 'arquiteta')!.ultima, 'o Jean aprovou (plano)')
  assert.equal(separado.find((p) => p.ator === 'po')!.ultima, 'SPEC escrita.')
})

test('o subitem da resposta por prazo é da Arquiteta, "seguiu a recomendação por prazo, sem o Jean"', () => {
  const subs = subitensDoPasso(linhasDe([{ seq: 0, event: 'pergunta', id: 'p1', tipo: 'pergunta', texto: 'Qual?', em: '2026-12-14T10:00:00.000Z' }, { seq: 1, event: 'resposta', id: 'p1', tipo: 'pergunta', texto: 'O prazo de 15 min venceu sem resposta do Jean: a Arquiteta segue a recomendação ("Opção A"). Não é resposta dele.', aprovado: false, respondidoPor: 'prazo', em: '2026-12-14T10:15:00.000Z' }] as never))
  const s = subs.find((x) => x.linha.tipo === 'resposta')!
  assert.equal(s.quem, 'arquiteta')
  assert.equal(s.oque, 'seguiu a recomendação por prazo, sem o Jean: Opção A')
})
