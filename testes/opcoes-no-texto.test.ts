import assert from 'node:assert/strict'
import { test } from 'node:test'
import { opcoesDoTexto } from '../compartilhado/opcoes-no-texto.ts'
import { escolhasIniciais } from '../compartilhado/spec.ts'
import { respostaDasPerguntasDaPo } from '../compartilhado/tasks.ts'
import { lerPerguntasDaPo } from '../servidor/tasks.ts'

// 22/11: a PO escreveu as opções dentro do texto da pergunta ("Opções: (a) …; (b) …. Recomendo (a).") e o dono não tinha o que marcar.
// As quatro perguntas abaixo são as de uma task do Laboratório, como a PO as gravou antes de `perguntasComOpcoes` existir.

const LIM = { maxOpcoes: 4, maxRotulo: 120, maxPorque: 200 }
const ler = (t: string) => opcoesDoTexto(t, LIM)

const Q1 = 'Qual listagem deve ser melhorada? O título "Melhorar a listagem" não diz qual tela. Opções: (a) a lista principal de tarefas/itens do produto; (b) outra lista específica (diga o nome). Recomendo (a), mas preciso da confirmação.'
const Q2 = 'O que significa "melhorar" aqui? Opções: (a) busca e filtros; (b) ordenação (por coluna ou data); (c) paginação ou carregamento mais rápido em listas grandes; (d) visual (colunas, estados vazios, ações na linha). Recomendo escolher UMA para caber numa atividade só; as demais viram tasks separadas.'
const Q3 = 'Existe algum problema concreto que motivou o pedido (lista lenta, difícil de achar um item, falta uma informação na linha)? Descreva em uma frase, porque isso define como saber que ficou certo.'
const Q4 = 'Quais colunas ou informações a pessoa precisa ver em cada linha, e quais podem sair? Se a melhoria for visual, recomendo listar as colunas desejadas, na ordem.'

test('opções no texto: a lista vira opções, a recomendada sai da frase "Recomendo (a)" e a pergunta fica sem a lista', () => {
  assert.deepEqual(ler(Q1), {
    texto: 'Qual listagem deve ser melhorada? O título "Melhorar a listagem" não diz qual tela.',
    opcoes: [{ rotulo: 'A lista principal de tarefas/itens do produto' }, { rotulo: 'Outra lista específica (diga o nome)' }],
    recomendacao: 'A lista principal de tarefas/itens do produto'
  })
})

test('opções no texto: parênteses dentro da opção não a cortam, e a frase que recomenda sem citar letra continua na pergunta', () => {
  assert.deepEqual(ler(Q2), {
    texto: 'O que significa "melhorar" aqui? Recomendo escolher UMA para caber numa atividade só; as demais viram tasks separadas.',
    opcoes: [{ rotulo: 'Busca e filtros' }, { rotulo: 'Ordenação (por coluna ou data)' }, { rotulo: 'Paginação ou carregamento mais rápido em listas grandes' }, { rotulo: 'Visual (colunas, estados vazios, ações na linha)' }]
  })
})

test('opções no texto: pergunta sem lista fica como veio, mesmo com parênteses e com a palavra "recomendo"', () => {
  assert.equal(ler(Q3), null)
  assert.equal(ler(Q4), null)
  assert.equal(ler('O campo aceita item(s) repetidos, ou só um(a)?'), null, 'letra colada na palavra não é marca de lista')
  assert.equal(ler('Só existe (a) uma opção aqui?'), null, 'uma marca só não é lista')
})

test('opções no texto: o porquê da recomendada vem da frase, e as formas "ou", "?" e quebra de linha', () => {
  assert.deepEqual(ler('Onde fica o aviso? Opções: (a) no topo, (b) no rodapé ou (c) nos dois. Sugiro a opção (b) porque o topo já está cheio.'), {
    texto: 'Onde fica o aviso?',
    opcoes: [{ rotulo: 'No topo' }, { rotulo: 'No rodapé', porque: 'Porque o topo já está cheio' }, { rotulo: 'Nos dois' }],
    recomendacao: 'No rodapé'
  })
  assert.deepEqual(ler('Você prefere (a) apagar de vez ou (b) só esconder?'), { texto: 'Você prefere?', opcoes: [{ rotulo: 'Apagar de vez' }, { rotulo: 'Só esconder' }] })
  assert.deepEqual(ler('Qual a ordem?\n(a) por data\n(b) por nome\nRecomendo (a).'), { texto: 'Qual a ordem?', opcoes: [{ rotulo: 'Por data' }, { rotulo: 'Por nome' }], recomendacao: 'Por data' })
})

test('opções no texto: na dúvida não inventa (teto de opções, rótulo longo ou repetido, letra citada fora da recomendação, nada antes da lista)', () => {
  assert.equal(ler('Qual? (a) um; (b) dois; (c) três; (d) quatro; (e) cinco.'), null, 'cinco opções passam do teto')
  assert.equal(ler(`Qual? (a) ${'x'.repeat(121)}; (b) dois.`), null, 'rótulo longo demais')
  assert.equal(ler('Qual? (a) igual; (b) Igual.'), null, 'rótulo repetido')
  assert.equal(ler('Qual? (a) uma lista; (b) outra lista. Se for (b), diga o nome dela.'), null, 'a letra citada ficaria sem dono')
  assert.equal(ler('Qual? (a) um; (b) dois. Recomendo (a) ou (b).'), null, 'recomendar duas não é recomendar')
  assert.equal(ler('Opções: (a) um; (b) dois.'), null, 'sem pergunta antes da lista')
  assert.equal(ler('Qual? (a) ; (b) dois.'), null, 'rótulo vazio')
})

test('perguntasDaPo: a pergunta sem opção gravada ganha as do texto; a que tem opção ou recomendação gravada fica como está', () => {
  const r = lerPerguntasDaPo({ perguntas: [Q1, Q2, Q3, Q4] })
  assert.deepEqual(r.map((q) => q.opcoes.length), [2, 4, 0, 0])
  assert.equal(r[0]!.recomendacao, 'A lista principal de tarefas/itens do produto')
  assert.equal(r[2]!.texto, Q3)
  // A resposta que vai à PO leva a pergunta sem a lista e o rótulo da opção que ficou marcada.
  assert.equal(
    respostaDasPerguntasDaPo(r.slice(0, 1), escolhasIniciais(r.slice(0, 1))),
    '1. Qual listagem deve ser melhorada? O título "Melhorar a listagem" não diz qual tela. — Resposta: A lista principal de tarefas/itens do produto'
  )

  const gravadas = lerPerguntasDaPo({
    perguntas: [Q1, Q1, Q1],
    perguntasComOpcoes: [{ texto: Q1, opcoes: [{ rotulo: 'A principal' }] }, { texto: Q1, opcoes: [], recomendacao: 'A principal.' }, { texto: Q1, opcoes: [] }]
  })
  assert.deepEqual(gravadas[0], { id: 'q1', texto: Q1, opcoes: [{ rotulo: 'A principal' }] }, 'opção gravada vale mais que a do texto')
  assert.deepEqual(gravadas[1], { id: 'q2', texto: Q1, opcoes: [], recomendacao: 'A principal.' }, 'recomendação gravada também')
  assert.equal(gravadas[2]!.opcoes.length, 2, 'sem nada gravado, vale o texto')
})
