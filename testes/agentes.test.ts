import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contagemDePendencias, origemDaFase, papelDe, pendenciasDe, qaDe, triagemDe } from '../compartilhado/agentes.ts'

// O que os arquivos de passagem do G.29 (docs/PLANO-G29.md §3) trazem é escrito por outro programa: a tela os lê com
// cuidado. Estes testes fixam o que cada leitor aceita e o que joga fora.

test('papel com a bola: o que não é um dos quatro é a Arquiteta', () => {
  for (const p of ['po', 'arquiteta', 'techlead', 'qa']) assert.equal(papelDe(p), p)
  for (const p of [undefined, null, '', 'dev', 'executor', 'TECHLEAD', 7, {}]) assert.equal(papelDe(p), 'arquiteta', String(p))
})

test('origem da fase: só QA, review e triagem marcam; a do plano e a desconhecida não', () => {
  assert.equal(origemDaFase('qa'), 'qa')
  assert.equal(origemDaFase('review'), 'review')
  assert.equal(origemDaFase('triagem'), 'triagem')
  for (const o of ['plano', 'outra', '', undefined, 3]) assert.equal(origemDaFase(o), null, String(o))
})

const QA_OK = {
  rodada: 1,
  em: '2026-10-27T09:06:40.000Z',
  veredito: 'reprovado',
  criterios: [
    { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1/', como: 'renomeou' },
    { id: 'C2', resultado: 'falhou', prova: 'provas/qa/c2/', oQueVi: 'saiu 1', esperava: 'saía 0', porque: 'trava de estado' },
    { id: 'C6', resultado: 'nao-testavel-aqui', porque: 'só se prova por código' }
  ],
  notas: [{ nivel: 'nit', oQue: 'mensagem de uso', onde: 'bin/tarefa.js' }]
}

test('qa.json: N de M é contado dos critérios, e cada critério guarda o que a QA viu', () => {
  const q = qaDe(QA_OK)!
  assert.equal(q.veredito, 'reprovado')
  assert.deepEqual([q.provados, q.total, q.rodada], [1, 3, 1])
  assert.deepEqual(q.criterios.map((c) => [c.id, c.resultado]), [['C1', 'passou'], ['C2', 'falhou'], ['C6', 'nao-testavel-aqui']])
  assert.deepEqual(q.criterios[1], { id: 'C2', resultado: 'falhou', prova: 'provas/qa/c2/', oQueVi: 'saiu 1', esperava: 'saía 0', porque: 'trava de estado' })
  assert.deepEqual(q.notas, [{ nivel: 'nit', oQue: 'mensagem de uso', onde: 'bin/tarefa.js' }])
})

test('qa.json: sem veredito válido ou sem critério nenhum não há o que mostrar; critério torto sai em vez de virar "passou"', () => {
  for (const cru of [null, 'x', [], {}, { ...QA_OK, veredito: 'talvez' }, { ...QA_OK, veredito: undefined }, { ...QA_OK, criterios: [] }, { ...QA_OK, criterios: 'C1' }, { ...QA_OK, criterios: [{ id: 'C1', resultado: 'ok' }] }]) assert.equal(qaDe(cru), null, JSON.stringify(cru))
  const q = qaDe({ ...QA_OK, criterios: [{ id: 'C1', resultado: 'passou' }, { resultado: 'passou' }, { id: 'C3', resultado: 'inventado' }, 'C4'], rodada: 'dois', notas: [{ nivel: 'corrige' }, 7] })!
  assert.deepEqual([q.total, q.provados, q.rodada, q.notas.length], [1, 1, 1, 0], 'só o C1 tem a forma; rodada torta vira 1; nota sem texto sai')
})

test('pendencias.json: título obrigatório, id e nível com padrão, subAtividade vazia vira null', () => {
  const p = pendenciasDe({
    pendencias: [
      { id: 'p-1', titulo: 'README', motivo: 'documentação', nivel: 'bloqueia', achados: ['a-2', '', 7], subAtividade: 'rein-2026-10-27-readme' },
      { titulo: 'Plural', subAtividade: '  ' },
      { motivo: 'sem título' },
      'x'
    ]
  })!
  assert.equal(p.length, 2)
  assert.deepEqual(p[0], { id: 'p-1', titulo: 'README', motivo: 'documentação', nivel: 'bloqueia', achados: ['a-2'], subAtividade: 'rein-2026-10-27-readme' })
  assert.deepEqual(p[1], { id: 'p-2', titulo: 'Plural', motivo: '', nivel: 'corrige', achados: [], subAtividade: null })
  for (const cru of [null, [], 'x', {}, { pendencias: [] }, { pendencias: 'a' }]) assert.equal(pendenciasDe(cru), null, JSON.stringify(cru))
})

test('contagem de pendências do aviso: número, lista, ou nada', () => {
  assert.equal(contagemDePendencias(3), 3)
  assert.equal(contagemDePendencias(0), 0)
  assert.equal(contagemDePendencias([{}, {}]), 2)
  for (const v of [undefined, null, '2', -1, 1.5, {}]) assert.equal(contagemDePendencias(v), null, String(v))
})

test('triagem.json: sem resposta está aberta; a resposta guarda a decisão, as fases e as pendências', () => {
  const aberta = triagemDe({ id: 't-1', em: '2026-10-27T10:10:20.000Z', motivo: 'O achado bloqueia o C5.', fase: 5, bloqueia: true, achados: ['a-3'] })!
  assert.deepEqual(aberta, { id: 't-1', em: '2026-10-27T10:10:20.000Z', motivo: 'O achado bloqueia o C5.', fase: 5, bloqueia: true, achados: ['a-3'], resposta: null })
  const respondida = triagemDe({ id: 't-1', motivo: 'm', fase: 4, resposta: { em: '2026-10-27T10:20:00.000Z', decisao: 'fase', fases: [9, '10', 'x'], pendencias: ['p-2'], texto: 'Abri a fase 9.' } })!
  assert.deepEqual(respondida.resposta, { em: '2026-10-27T10:20:00.000Z', decisao: 'fase', fases: [9, 10], pendencias: ['p-2'], texto: 'Abri a fase 9.' })
  assert.equal(respondida.bloqueia, false)
})

test('triagem.json: sem motivo não há pergunta; resposta sem decisão é como não ter (segue aberta)', () => {
  for (const cru of [null, 'x', [], {}, { id: 't-1' }, { motivo: '  ' }]) assert.equal(triagemDe(cru), null, JSON.stringify(cru))
  assert.equal(triagemDe({ motivo: 'm', resposta: {} })!.resposta, null)
  assert.equal(triagemDe({ motivo: 'm', resposta: { texto: 'sem decisão' } })!.resposta, null)
  assert.equal(triagemDe({ motivo: 'm' })!.id, 't-1', 'sem id, o padrão do plano (uma por vez)')
})
