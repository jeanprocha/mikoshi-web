import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emOrdem, linhasDe, medidasDasFases, Normalizador, type EventoCru } from '../compartilhado/linhas.ts'
import { lerHistorico } from '../servidor/historico.ts'
import { LAB, raizTemporaria, VENCIDAS } from './apoio.ts'

const raiz = raizTemporaria()
let seq = 0
const ev = (event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: new Date(Date.UTC(2026, 9, 16, 4, 0, seq)).toISOString(), ...campos })
const arq = (nome: string, input: object = {}) => ev('ferramenta-inicio', { nome: `mcp__arquiteta__${nome}`, input })

test('atividade real do backlog: fases, testes, review e conclusão', () => {
  const h = lerHistorico(raiz, VENCIDAS, 0, 100000)!
  const ls = linhasDe(h.eventos, new Map([[1, 'vencida() no domínio']]))
  const conta = (t: string) => ls.filter((l) => l.tipo === t).length
  assert.equal(conta('fase-inicio'), 8, 'sete fases, a 3 em duas tentativas')
  assert.equal(conta('fase-fim'), 8)
  assert.equal(conta('review'), 2)
  assert.equal(conta('conclusao'), 1)
  const t3 = ls.filter((l) => l.tipo === 'fase-inicio' && l.fase === 3)
  assert.deepEqual(t3.map((l) => l.tipo === 'fase-inicio' && l.tentativa), [1, 2])
  const c = ls.find((l) => l.tipo === 'conclusao')
  assert.ok(c?.tipo === 'conclusao' && c.custo && c.custo.total > 5, 'custo-final grudado na conclusão')
  assert.equal(ls.find((l) => l.tipo === 'fase-inicio')?.tipo === 'fase-inicio' && ls.find((l) => l.tipo === 'fase-inicio')!.nome, 'vencida() no domínio')
})

test('medidas por fase: a tentativa mais recente vale', () => {
  const ls = linhasDe(lerHistorico(raiz, VENCIDAS, 0, 100000)!.eventos)
  const m = medidasDasFases(ls)
  assert.equal(m['3']?.tentativa, 2)
  assert.equal(m['3']?.codigo, 0)
  assert.ok((m['1']?.ms ?? 0) > 1000)
})

test('quem fala: executor na fase, revisor de fundo fora dela, arquiteta no texto com tipo', () => {
  const n = new Normalizador()
  for (const e of [
    arq('executar_fase', { numero: 1 }),
    ev('ferramenta-inicio', { nome: 'Bash', input: { command: 'node testar.mjs' } }),
    ev('ferramenta-inicio', { nome: 'Read', input: { file_path: '/home/jean/projetos/lab/src/a.js' } }),
    ev('texto', { texto: 'fiz' }),
    ev('fase-fim', { custoUsd: 0.2, resultado: 'ok' }),
    ev('teste-da-fase', { numero: 1, comando: 'node testar.mjs', codigo: 0 }),
    ev('ferramenta-inicio', { nome: 'Bash', input: { command: 'git diff' } }),
    ev('texto', { texto: 'parcial ok' }),
    ev('texto', { texto: 'Fase 1 passou.', tipo: 'narracao' })
  ])
    n.empurrar(e)
  const ls = n.linhas
  const g = ls[1]
  assert.ok(g?.tipo === 'ferramentas' && g.ator === 'executor' && g.itens.length === 2 && g.itens[1]?.alvo === 'src/a.js', 'Bash e Read agrupados, caminho do projeto encurtado')
  assert.ok(ls[2]?.tipo === 'fala' && ls[2].ator === 'executor')
  assert.ok(ls[3]?.tipo === 'fase-fim' && ls[3].codigo === 0 && ls[3].comando === 'node testar.mjs', 'teste-da-fase completa o fim da fase')
  assert.ok(ls[4]?.tipo === 'ferramentas' && ls[4].ator === 'revisor')
  assert.ok(ls[5]?.tipo === 'fala' && ls[5].ator === 'revisor')
  assert.ok(ls[6]?.tipo === 'fala' && ls[6].ator === 'arquiteta')
})

test('mudança troca o objeto da linha (para o React comparar por referência)', () => {
  const n = new Normalizador()
  n.empurrar(arq('executar_fase', { numero: 2 }))
  n.empurrar(ev('ferramenta-inicio', { nome: 'Bash', input: { command: 'ls' } }))
  const antes = n.linhas
  const grupo = antes[1]
  n.empurrar(ev('ferramenta-inicio', { nome: 'Bash', input: { command: 'pwd' } }))
  assert.notEqual(n.linhas, antes)
  assert.notEqual(n.linhas[1], grupo)
  assert.equal(antes[1], grupo, 'o array antigo não muda')
})

test('ok do merge: a pergunta é um gate e a resposta vira a linha do merge', () => {
  const ls = linhasDe([
    ev('pergunta', { id: '5', tipo: 'gate-merge', texto: 'Merge na base' }),
    ev('resposta', { id: '5', tipo: 'gate-merge', texto: 'pode', aprovado: true }),
    ev('resposta', { tipo: 'gate-plano', aprovado: false, texto: 'mude' })
  ])
  assert.ok(ls[0]?.tipo === 'pergunta' && ls[0].gate)
  assert.ok(ls[1]?.tipo === 'gate' && ls[1].alvo === 'merge' && ls[1].aprovado)
  assert.ok(ls[2]?.tipo === 'gate' && ls[2].alvo === 'plano' && !ls[2].aprovado)
})

test('ok da SPEC: a pergunta é um gate e a resposta vira a linha da SPEC', () => {
  const ls = linhasDe([
    ev('pergunta', { id: '6', tipo: 'gate-spec', texto: 'SPEC' }),
    ev('resposta', { id: '6', tipo: 'gate-spec', texto: 'rota pública', aprovado: false }),
    ev('resposta', { id: '7', tipo: 'gate-spec', texto: 'ok', aprovado: true })
  ])
  assert.ok(ls[0]?.tipo === 'pergunta' && ls[0].gate)
  assert.ok(ls[1]?.tipo === 'gate' && ls[1].alvo === 'spec' && !ls[1].aprovado)
  assert.ok(ls[2]?.tipo === 'gate' && ls[2].alvo === 'spec' && ls[2].aprovado)
})

test('pergunta e resposta, gate prévio', () => {
  const ls = linhasDe([
    ev('resposta', { tipo: 'gate-plano', aprovado: true, previa: true, texto: 'ok' }),
    arq('executar_fase', { numero: 4 }),
    ev('pergunta', { id: '99', tipo: 'pergunta', texto: 'E agora?', opcoes: ['A', 'B'], recomendacao: 'A' }),
    ev('resposta', { id: '99', tipo: 'pergunta', texto: 'A', aprovado: false })
  ])
  assert.ok(ls[0]?.tipo === 'gate' && ls[0].previa)
  assert.ok(ls[2]?.tipo === 'pergunta' && ls[2].perguntaId === '99' && ls[2].fase === 4 && ls[2].recomendacao === 'A')
  assert.ok(ls[3]?.tipo === 'resposta' && ls[3].texto === 'A')
})

test('ordem de hora com empate estável', () => {
  const a = linhasDe([ev('texto', { texto: 'b', tipo: 'marco', em: '2026-10-16T04:00:05Z' }), ev('texto', { texto: 'a', tipo: 'marco', em: '2026-10-16T04:00:01Z' }), ev('texto', { texto: 'c', tipo: 'marco', em: '2026-10-16T04:00:05Z' })])
  assert.deepEqual(emOrdem(a).map((l) => l.tipo === 'fala' && l.texto), ['a', 'b', 'c'])
})

test('viva: a pergunta aberta fica na fase em curso', () => {
  const ls = linhasDe(lerHistorico(raiz, LAB, 0, 100000)!.eventos)
  const p = ls.at(-1)
  assert.ok(p?.tipo === 'pergunta' && p.fase === 4)
})
