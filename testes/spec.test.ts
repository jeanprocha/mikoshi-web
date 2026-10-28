import assert from 'node:assert/strict'
import { test } from 'node:test'
import { escolhasIniciais, LIMITE_RESPOSTA_DA_SPEC, pedidoDoJean, respostasDaSpec, semSpecJunto, specDe, validarRespostasDaSpec } from '../compartilhado/spec.ts'
import { alvoDoGate, ehGate } from '../compartilhado/tipos.ts'

test('os três gates', () => {
  assert.ok(ehGate('gate-spec') && ehGate('gate-plano') && ehGate('gate-merge'))
  assert.ok(!ehGate('pergunta') && !ehGate(undefined))
  assert.deepEqual(['gate-spec', 'gate-plano', 'gate-merge', undefined].map(alvoDoGate), ['spec', 'plano', 'merge', 'plano'])
})

test('specDe lê o que a ponte manda e descarta o que não tem forma', () => {
  const s = specDe({
    objetivo: ' mostrar a versão ',
    dentro: ['a tela', '', 3],
    fora: [],
    criterios: [{ id: 'C1', texto: 'quando abro, vejo' }, { id: '', texto: 'sem id' }, null],
    decisoes: ['rota autenticada'],
    lido: ['web/src/'],
    naoVerificado: 'não é lista'
  })
  assert.deepEqual(s, {
    objetivo: 'mostrar a versão',
    dentro: ['a tela'],
    fora: [],
    criterios: [{ id: 'C1', texto: 'quando abro, vejo' }],
    decisoes: ['rota autenticada'],
    lido: ['web/src/'],
    naoVerificado: []
  })
  assert.equal(specDe(null), null)
  assert.equal(specDe({ dentro: ['x'] }), null, 'sem objetivo e sem critério não há SPEC')
})

test('specDe lê o provaPor de cada critério (tela, api, codigo) e tolera a ausência', () => {
  const s = specDe({
    objetivo: 'x',
    criterios: [
      { id: 'C1', texto: 'abro a tela e vejo', provaPor: 'tela' },
      { id: 'C2', texto: 'a rota devolve', provaPor: 'api' },
      { id: 'C3', texto: 'o código tem teste', provaPor: 'codigo' },
      { id: 'C4', texto: 'sem declarar' },
      { id: 'C5', texto: 'valor que a ponte não conhece', provaPor: 'olhometro' },
      { id: 'C6', texto: 'valor de outro tipo', provaPor: 3 }
    ]
  })
  assert.deepEqual(
    s?.criterios.map((c) => c.provaPor),
    ['tela', 'api', 'codigo', undefined, undefined, undefined]
  )
  assert.equal('provaPor' in (s?.criterios[3] ?? {}), false, 'sem provaPor na ponte, a chave nem existe (o cartão não mostra selo)')
  assert.equal('provaPor' in (s?.criterios[4] ?? {}), false, 'valor desconhecido some em vez de virar selo')
})

test('o pedido do Jean e o começo da SPEC junto', () => {
  const texto = '**Objetivo:** x\n\n---\n\n**O pedido, como o Jean escreveu:**\n\n> quero a versão'
  assert.equal(pedidoDoJean(texto), '**O pedido, como o Jean escreveu:**\n\n> quero a versão')
  assert.equal(pedidoDoJean('sem pedido'), '')
  assert.equal(semSpecJunto('**A SPEC vai junto com o plano** (trivial)\n\n**Objetivo:** x\n\n---\n\nFase 1: readme'), 'Fase 1: readme')
  assert.equal(semSpecJunto('Fase 1: readme'), 'Fase 1: readme')
})

test('specDe lê a declaração de contrato quando a ponte manda, e não inventa quando não manda', () => {
  const base = { objetivo: 'trocar o campo', criterios: [{ id: 'C1', texto: 'a busca devolve codcadgeral' }] }
  assert.equal('contrato' in (specDe(base) ?? {}), false, 'sem contrato na ponte, a chave nem existe')
  assert.equal('contrato' in (specDe({ ...base, contrato: { muda: 'sim' } }) ?? {}), false, 'sem forma de contrato, some')
  const s = specDe({
    ...base,
    contrato: {
      muda: true,
      oQue: ' id vira codcadgeral ',
      nasceEm: 'api',
      consumidores: [{ repositorio: 'web', onde: 'src/Cliente.vue:12', comoProcurei: 'git grep id' }, { repositorio: '', onde: 'x' }, null]
    }
  })
  assert.deepEqual(s?.contrato, {
    muda: true,
    oQue: 'id vira codcadgeral',
    nasceEm: 'api',
    consumidores: [{ repositorio: 'web', onde: 'src/Cliente.vue:12', comoProcurei: 'git grep id' }]
  })
  assert.deepEqual(specDe({ ...base, contrato: { muda: false } })?.contrato, { muda: false, consumidores: [] })
})

// ------------------------------------------------------------------ item 15: as perguntas da PO no ok da SPEC

const PERGUNTAS = [
  { id: 'q1', texto: 'Ordenar por prazo vale também para --todas?', opcoes: [{ rotulo: 'Sim', porque: 'é o caso útil' }, { rotulo: 'Não' }], recomendacao: 'Sim' },
  { id: 'q2', texto: 'Sem opções: resposta livre' },
  { id: 'q1', texto: 'id repetido sai' },
  { id: '', texto: 'sem id sai' },
  { id: 'q3', texto: 'recomendação que não é opção some', opcoes: ['A'], recomendacao: 'B' },
  null
]

test('specDe lê as perguntas da SPEC e descarta o que não tem forma; sem perguntas, a chave nem existe', () => {
  const s = specDe({ objetivo: 'x', perguntas: PERGUNTAS })!
  assert.deepEqual(s.perguntas, [
    { id: 'q1', texto: 'Ordenar por prazo vale também para --todas?', opcoes: [{ rotulo: 'Sim', porque: 'é o caso útil' }, { rotulo: 'Não' }], recomendacao: 'Sim' },
    { id: 'q2', texto: 'Sem opções: resposta livre', opcoes: [] },
    { id: 'q3', texto: 'recomendação que não é opção some', opcoes: [{ rotulo: 'A' }] }
  ])
  assert.equal('perguntas' in (specDe({ objetivo: 'x' }) ?? {}), false)
  assert.equal('perguntas' in (specDe({ objetivo: 'x', perguntas: [] }) ?? {}), false)
  assert.equal('perguntas' in (specDe({ objetivo: 'x', perguntas: 'não é lista' }) ?? {}), false)
})

test('o cartão: a recomendada nasce marcada; a resposta é o texto livre, senão a opção; sem nada, a pergunta não vai', () => {
  const perguntas = specDe({ objetivo: 'x', perguntas: PERGUNTAS })!.perguntas!
  const iniciais = escolhasIniciais(perguntas)
  assert.deepEqual(iniciais, { q1: { opcao: 'Sim', outra: '' }, q2: { opcao: null, outra: '' }, q3: { opcao: null, outra: '' } })
  assert.deepEqual(respostasDaSpec(iniciais), { q1: 'Sim' })
  assert.deepEqual(respostasDaSpec({ ...iniciais, q1: { opcao: 'Sim', outra: '  só para abertas ' }, q2: { opcao: null, outra: 'livre' } }), { q1: 'só para abertas', q2: 'livre' })
})

test('o servidor: id existente e texto até 400; vazio sai; nada útil é null', () => {
  const perguntas = specDe({ objetivo: 'x', perguntas: PERGUNTAS })!.perguntas!
  assert.deepEqual(validarRespostasDaSpec(perguntas, undefined), { ok: true, respostas: null })
  assert.deepEqual(validarRespostasDaSpec(perguntas, { q1: ' Sim ', q2: '   ' }), { ok: true, respostas: { q1: 'Sim' } })
  assert.deepEqual(validarRespostasDaSpec(perguntas, { q2: '' }), { ok: true, respostas: null })
  assert.equal(validarRespostasDaSpec(perguntas, { q9: 'x' }).ok, false, 'id que não existe')
  assert.equal(validarRespostasDaSpec(perguntas, { q1: 'x'.repeat(LIMITE_RESPOSTA_DA_SPEC + 1) }).ok, false, 'acima do limite')
  assert.equal(validarRespostasDaSpec(perguntas, { q1: 3 }).ok, false, 'não é texto')
  assert.equal(validarRespostasDaSpec(perguntas, ['q1']).ok, false, 'lista não é objeto')
  assert.equal(validarRespostasDaSpec([], { q1: 'x' }).ok, false, 'SPEC sem perguntas não aceita resposta')
})
