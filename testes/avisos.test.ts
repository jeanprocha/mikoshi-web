import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type EstadoDoAcompanhamento, fatoDaPergunta, fatosDasLinhas, JUNTAR_MS, RESUMO_MS, textoDoAviso, tique } from '../compartilhado/avisos.ts'
import { type EventoCru, linhasDe } from '../compartilhado/linhas.ts'

// 02/11: o acompanhamento da conversa da atividade — o que vira fato, o que é urgente e quando o aviso sai.

let seq = 0
const em = (s: number) => new Date(Date.UTC(2026, 10, 2, 10, 0, s)).toISOString()
const ev = (s: number, event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: em(s), ...campos })

const EVENTOS: EventoCru[] = [
  ev(0, 'agente', { papel: 'po', motivo: 'inicio' }),
  ev(1, 'ferramenta-inicio', { ator: 'po', nome: 'Read', input: { file_path: '/x/a.ts' } }),
  ev(2, 'texto', { ator: 'po', tipo: 'narracao', texto: 'Lendo o código.' }),
  ev(10, 'resposta', { id: 'g1', tipo: 'gate-spec', aprovado: false, texto: 'falta o critério da listagem' }),
  ev(20, 'agente', { papel: 'techlead', motivo: 'troca' }),
  ev(21, 'texto', { ator: 'techlead', tipo: 'marco', texto: 'Divido em duas fases.' }),
  ev(22, 'ferramenta-inicio', { ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } }),
  ev(30, 'fase-fim', { ator: 'dev', custoUsd: 0.3, resultado: 'falhou no teste', ms: 120_000 }),
  ev(31, 'teste-da-fase', { numero: 1, comando: 'node testar.mjs', codigo: 1 }),
  ev(40, 'review-veredito', { tipo: 'final', achados: { bloqueia: 2, corrige: 1, nit: 0 } }),
  ev(50, 'agente', { papel: 'arquiteta', momento: 'triagem', motivo: 'retomada' }),
  ev(60, 'aviso', { tipo: 'concluida', texto: 'Entregue.' })
]
const NOMES = new Map([[1, 'Marcar vencidas']])

test('fatosDasLinhas: só o que importa por cima, com o urgente marcado; o que veio antes de `desde` fica de fora', () => {
  const fatos = fatosDasLinhas(linhasDe(EVENTOS, NOMES), em(5))
  assert.deepEqual(
    fatos.map((f) => [f.tipo, f.urgente]),
    [
      ['decisao', false], // o gate devolvido
      ['andamento', false], // o techlead assumiu
      ['decisao', false], // a fala-marco dele
      ['erro', true], // a fase falhou no teste
      ['erro', true], // o review bloqueou
      ['erro', false], // a retomada
      ['conclusao', true]
    ]
  )
  assert.match(fatos[0]!.texto, /o ok da SPEC foi NEGADO .*pelo Jean.*falta o critério/)
  assert.match(fatos[3]!.texto, /Fase 1 \(Marcar vencidas\) terminou com o teste FALHANDO \(código 1, `node testar.mjs`\)/)
  // O mesmo histórico lido de novo dá as mesmas chaves (é o que impede o aviso repetido).
  assert.deepEqual(fatosDasLinhas(linhasDe(EVENTOS, NOMES), em(5)).map((f) => f.chave), fatos.map((f) => f.chave))
})

test('fatoDaPergunta: o gate diz o ok pedido, as opções e a recomendação', () => {
  const g = fatoDaPergunta({ id: 'p9', tipo: 'gate-plano', texto: 'Plano com 3 fases.', ator: 'arquiteta', opcoes: [{ rotulo: 'Aprovar' }, { rotulo: 'Devolver' }], recomendacao: 'Aprovar' })
  assert.equal(g.tipo, 'gate')
  assert.equal(g.chave, 'pergunta:p9')
  assert.match(g.texto, /a Arquiteta pede o ok do plano\. Texto: "Plano com 3 fases\." Opções: Aprovar \| Devolver\. Recomendação de quem perguntou: Aprovar\./)
  assert.equal(fatoDaPergunta({ id: 'p1', tipo: 'pergunta', texto: 'Qual banco?', ator: 'techlead' }).tipo, 'pergunta')
})

const inicio = (): EstadoDoAcompanhamento => ({ desde: em(0), vistos: [], pendentes: [], ultimoEnvio: null })
const depois = (ms: number) => new Date(Date.parse(em(0)) + ms)

test('tique: o urgente espera 1 minuto sem novidade e sai junto com o que caiu perto', () => {
  const erro = { chave: 'fase-fim:1', tipo: 'erro' as const, texto: 'falhou', urgente: true }
  const andou = { chave: 'agente:x', tipo: 'andamento' as const, texto: 'qa assumiu', urgente: false }
  let r = tique(inicio(), [erro], null, depois(1_000))
  assert.equal(r.enviar, null)
  r = tique(r.estado, [erro, andou], null, depois(30_000))
  assert.equal(r.enviar, null, 'chegou coisa nova: espera mais um minuto')
  r = tique(r.estado, [erro, andou], null, depois(30_000 + JUNTAR_MS))
  assert.deepEqual(r.enviar?.map((f) => f.chave), ['fase-fim:1', 'agente:x'])
  // Mandado, não volta.
  r = tique(r.estado, [erro, andou], null, depois(30_000 + JUNTAR_MS * 3))
  assert.equal(r.enviar, null)
})

test('tique: o andamento sozinho espera 10 minutos desde o último aviso', () => {
  const andou = { chave: 'agente:x', tipo: 'andamento' as const, texto: 'qa assumiu', urgente: false }
  let r = tique(inicio(), [andou], null, depois(1_000))
  r = tique(r.estado, [andou], null, depois(5 * 60_000))
  assert.equal(r.enviar, null)
  r = tique(r.estado, [andou], null, depois(RESUMO_MS))
  assert.equal(r.enviar?.length, 1)
})

test('tique: a pergunta respondida antes do aviso sair cai da fila', () => {
  const p = { chave: 'pergunta:p1', tipo: 'gate' as const, texto: 'ok da SPEC', urgente: true }
  let r = tique(inicio(), [p], 'p1', depois(1_000))
  r = tique(r.estado, [p], null, depois(1_000 + JUNTAR_MS))
  assert.equal(r.enviar, null)
  assert.deepEqual(r.estado.pendentes, [])
})

test('textoDoAviso: cabeçalho com os tipos e um item por fato, o ok pedido primeiro', () => {
  const t = textoDoAviso([
    { chave: 'a', tipo: 'andamento', texto: 'qa assumiu.', urgente: false },
    { chave: 'b', tipo: 'gate', texto: 'a Arquiteta pede o ok do plano.', urgente: true }
  ])
  assert.equal(t, 'Aviso do acompanhamento: pede seu ok, andamento.\n\n- **PEDE SEU OK** — a Arquiteta pede o ok do plano.\n- **ANDAMENTO** — qa assumiu.')
})

test('linhas: o texto da fila com origem acompanhamento é fala marcada como aviso; a do Jean não', () => {
  const ls = linhasDe([
    { seq: 0, event: 'texto', ator: 'jean', origem: 'acompanhamento', texto: 'Aviso do acompanhamento: andamento.\n\n- **ANDAMENTO** — qa assumiu.', em: em(1) },
    { seq: 1, event: 'texto', ator: 'jean', texto: 'oi', em: em(2) }
  ])
  assert.deepEqual(
    ls.map((l) => l.tipo === 'fala' && l.aviso === true),
    [true, false]
  )
})
