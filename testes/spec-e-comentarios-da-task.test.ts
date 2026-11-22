import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { comentariosEmRodadas, perguntaComSugestoes, perguntasDoComentario, respostasDoComentario } from '../compartilhado/comentarios-da-task.ts'
import { lerSpecDaTask } from '../compartilhado/spec-da-task.ts'

// 22/11: a tela da task mostra a SPEC em folha (cada parte do molde no seu lugar) e os comentários em rodadas (cada pergunta da PO
// com a sua resposta). As duas leituras ficam aqui; os textos longos são os de uma task do Laboratório, como a PO os escreveu.

const fixture = (id: string) => readFileSync(`fixtures/raiz/tasks/laboratorio/${id}/SPEC.md`, 'utf8')

const SPEC = `# Busca por texto na listagem de tarefas

## Objetivo
Deixar a pessoa achar uma tarefa pelo nome sem percorrer a lista inteira.

## O pedido
"Melhorar a listagem".

## Escopo
### Dentro
- opção \`--busca <texto>\` no comando \`listar\`
- mensagem clara quando a busca não acha nada
### Fora
- busca com expressão regular

## Decisões já tomadas
- Proposta da PO: a busca ignora maiúsculas e minúsculas, porque quem busca não lembra como escreveu o título.
- Proposta da PO: \`--busca\` sem texto dá erro "uso: --busca <texto>" e sai com 1.
- A regra de filtrar fica no domínio (\`src/tarefas.js\`).

## Como saber que ficou certo
- C1: quando a pessoa roda \`listar --busca pão\`, só devem aparecer as tarefas com "pão" no título (prova: tela)
- C2: quando a rota é chamada, deve responder 200 (prova: api)
- C3: quando a suíte \`node testar.mjs\` roda, os testes devem passar (prova: codigo)

## Experiência
Fluxo:
1. A pessoa roda \`node bin/tarefa.js listar --busca bolo\`.
2. Vê só as tarefas com "bolo" no título.
O que ela lê: "nenhuma tarefa."; "erro: uso: --busca <texto>"
O que muda em cada tela:
- Comando \`listar\`: aceita \`--busca <texto>\`
- README: ganha um exemplo
Cenários:
- C1: quando a pessoa roda \`listar --busca PÃO\`, então vê a linha dessa tarefa
- C2: quando a pessoa busca um texto que nenhum título tem, então vê "nenhuma tarefa."

## Perguntas para a Arquiteta
- A leitura de \`--busca\` fica em \`opcao()\` ou ganha tratamento próprio?

## Ambiente
tipo: desenvolvimento
porte: medio
`

test('SPEC da task: cada parte do molde chega separada, e a escolha da PO sai das decisões comuns', () => {
  const s = lerSpecDaTask(SPEC)!
  assert.equal(s.titulo, 'Busca por texto na listagem de tarefas')
  assert.equal(s.objetivo, 'Deixar a pessoa achar uma tarefa pelo nome sem percorrer a lista inteira.')
  assert.equal(s.pedido, '"Melhorar a listagem".')
  assert.deepEqual(s.dentro, ['opção `--busca <texto>` no comando `listar`', 'mensagem clara quando a busca não acha nada'])
  assert.deepEqual(s.fora, ['busca com expressão regular'])
  assert.deepEqual(s.decisoesDaPo, ['A busca ignora maiúsculas e minúsculas, porque quem busca não lembra como escreveu o título.', '`--busca` sem texto dá erro "uso: --busca <texto>" e sai com 1.'])
  assert.deepEqual(s.decisoes, ['A regra de filtrar fica no domínio (`src/tarefas.js`).'])
  assert.deepEqual(s.criterios, [
    { id: 'C1', texto: 'quando a pessoa roda `listar --busca pão`, só devem aparecer as tarefas com "pão" no título', prova: 'tela' },
    { id: 'C2', texto: 'quando a rota é chamada, deve responder 200', prova: 'api' },
    { id: 'C3', texto: 'quando a suíte `node testar.mjs` roda, os testes devem passar', prova: 'codigo' }
  ])
  assert.deepEqual(s.experiencia, {
    fluxo: ['A pessoa roda `node bin/tarefa.js listar --busca bolo`.', 'Vê só as tarefas com "bolo" no título.'],
    le: '"nenhuma tarefa."; "erro: uso: --busca <texto>"',
    muda: ['Comando `listar`: aceita `--busca <texto>`', 'README: ganha um exemplo'],
    cenarios: [
      { id: 'C1', texto: 'quando a pessoa roda `listar --busca PÃO`, então vê a linha dessa tarefa' },
      { id: 'C2', texto: 'quando a pessoa busca um texto que nenhum título tem, então vê "nenhuma tarefa."' }
    ]
  })
  assert.deepEqual(s.perguntasParaArquiteta, ['A leitura de `--busca` fica em `opcao()` ou ganha tratamento próprio?'])
  assert.deepEqual(s.ambiente, [{ chave: 'tipo', valor: 'desenvolvimento' }, { chave: 'porte', valor: 'medio' }])
  assert.deepEqual(s.outras, [])
})

test('SPEC da task: a Experiência escrita numa linha só (as de exemplo) vira os mesmos passos e cenários', () => {
  const s = lerSpecDaTask(fixture('22276.3'))!
  assert.deepEqual(s.experiencia!.fluxo, ['O técnico abre a OS.', 'A tela busca cada item pelo código.', 'Ele vê a descrição, a unidade e o preço de cada item.'])
  assert.equal(s.experiencia!.le, '"produto não encontrado"')
  assert.deepEqual(s.experiencia!.muda, ['OS — a descrição do item passa a vir da rota'])
  assert.deepEqual(s.experiencia!.cenarios.map((c) => c.id), ['C1', 'C2', 'C3'])
  assert.equal(s.criterios.length, 3)
  assert.deepEqual(s.decisoesDaPo, [], 'sem "Proposta da PO:", nada sobe de tom')
  // A SPEC sem Experiência não ganha o bloco.
  const semExperiencia = lerSpecDaTask(fixture('T41'))!
  assert.equal(semExperiencia.experiencia, null)
  assert.equal(semExperiencia.experienciaMd, null)
  assert.equal(semExperiencia.criterios.length, 4)
})

test('SPEC da task: o que foge do molde não se perde nem se adivinha', () => {
  assert.equal(lerSpecDaTask('Só um texto, sem seção.'), null, 'sem objetivo e sem critério: a tela mostra o documento')
  assert.equal(lerSpecDaTask('# Título\n\n## Notas\n- uma'), null)
  const s = lerSpecDaTask(
    ['# T', '## Objetivo', 'Um objetivo.', '```', '## isto é código, não seção', '```', '## Como saber que ficou certo', '- quando A, B', '- C7: quando C, D (prova: código).', '## Experiência', 'Um parágrafo solto, sem os rótulos.', '## Riscos', '- cai o banco', '## Escopo', 'tudo num parágrafo'].join('\n')
  )!
  assert.match(s.objetivo!, /isto é código, não seção/, 'título dentro de bloco de código fica no texto')
  assert.deepEqual(s.criterios, [{ id: 'C1', texto: 'quando A, B' }, { id: 'C7', texto: 'quando C, D', prova: 'codigo' }], 'sem id vale a posição; "código" com acento e ponto final')
  assert.equal(s.experiencia, null)
  assert.equal(s.experienciaMd, 'Um parágrafo solto, sem os rótulos.')
  assert.deepEqual(s.outras, [{ titulo: 'Riscos', md: '- cai o banco' }, { titulo: 'Escopo', md: 'tudo num parágrafo' }], 'seção desconhecida e escopo sem Dentro/Fora seguem como vieram')
  assert.deepEqual([s.dentro, s.fora], [[], []])
})

// ------------------------------------------------------------------ os comentários em rodadas

const Q = [
  'Qual listagem deve ser melhorada? O título "Melhorar a listagem" não diz qual tela. Opções: (a) a lista principal de tarefas/itens do produto; (b) outra lista específica (diga o nome). Recomendo (a), mas preciso da confirmação.',
  'Existe algum problema concreto que motivou o pedido? Descreva em uma frase.'
]
const PERGUNTOU = { em: '2026-11-22T02:24:08.717Z', por: 'po', texto: `Perguntas para o dono:\n1. ${Q[0]}\n2. ${Q[1]}` }
const RESPONDEU = { em: '2026-11-22T12:18:12.955Z', por: 'jean', texto: '1. Qual listagem deve ser melhorada? O título "Melhorar a listagem" não diz qual tela. — Resposta: A lista principal de tarefas/itens do produto\n2. Existe algum problema concreto que motivou o pedido? Descreva em uma… — Resposta: funcionalidade na pagina' }

test('comentários: a pergunta da PO e a resposta do dono viram uma rodada, pergunta por pergunta', () => {
  const r = comentariosEmRodadas([PERGUNTOU, RESPONDEU])
  assert.equal(r.length, 1, 'a resposta entra na rodada e não aparece de novo')
  const x = r[0]!
  assert.equal(x.tipo, 'rodada')
  if (x.tipo !== 'rodada') return
  assert.equal(x.perguntou, PERGUNTOU)
  assert.equal(x.respondeu, RESPONDEU)
  assert.deepEqual(x.perguntas, [
    {
      n: 1,
      texto: 'Qual listagem deve ser melhorada? O título "Melhorar a listagem" não diz qual tela.',
      opcoes: ['A lista principal de tarefas/itens do produto', 'Outra lista específica (diga o nome)'],
      recomendacao: 'A lista principal de tarefas/itens do produto',
      resposta: 'A lista principal de tarefas/itens do produto'
    },
    { n: 2, texto: Q[1], opcoes: [], resposta: 'funcionalidade na pagina' }
  ])
})

test('comentários: as sugestões que a ponte escreve hoje (" Opções: a | b. Recomendo: a.") também se separam da pergunta', () => {
  assert.deepEqual(perguntaComSugestoes('A edição muda o preço? Opções: Só a descrição | Descrição e preço. Recomendo: Só a descrição.'), { texto: 'A edição muda o preço?', opcoes: ['Só a descrição', 'Descrição e preço'], recomendacao: 'Só a descrição' })
  assert.deepEqual(perguntaComSugestoes('Quem cria? Recomendo: Só o gestor.'), { texto: 'Quem cria?', opcoes: [], recomendacao: 'Só o gestor' })
  assert.deepEqual(perguntaComSugestoes('Some ou fica inativo? Opções: Some | Fica inativo.'), { texto: 'Some ou fica inativo?', opcoes: ['Some', 'Fica inativo'] })
  assert.deepEqual(perguntaComSugestoes('Pergunta sem sugestão nenhuma?'), { texto: 'Pergunta sem sugestão nenhuma?', opcoes: [] })
})

test('comentários: "sem resposta" fica a cargo da PO, resposta de várias linhas não se quebra, e o que não é rodada segue comentário', () => {
  assert.deepEqual(perguntasDoComentario('Perguntas para o dono:\n1. Uma?\n2. Outra,\nem duas linhas?'), ['Uma?', 'Outra,\nem duas linhas?'])
  assert.equal(perguntasDoComentario('Um comentário qualquer.'), null)
  assert.deepEqual(respostasDoComentario('1. Uma? — Sem resposta: decida você.\n2. Outra? — Resposta: primeira linha\n3. não é pergunta, é a segunda linha da resposta'), [
    { pergunta: 'Uma?', resposta: null },
    { pergunta: 'Outra?', resposta: 'primeira linha\n3. não é pergunta, é a segunda linha da resposta' }
  ])
  assert.equal(respostasDoComentario('1. Uma linha numerada que não é resposta'), null)
  assert.equal(respostasDoComentario('Pode seguir.'), null)

  const solto = { em: '3', por: 'jean', texto: 'Pode seguir com o 404 em português.' }
  const semPar = { em: '4', por: 'po', texto: 'Perguntas para o dono:\n1. Só esta?' }
  const itens = comentariosEmRodadas([PERGUNTOU, solto, RESPONDEU, semPar])
  assert.deepEqual(itens.map((i) => i.tipo), ['rodada', 'comentario', 'rodada'], 'o comentário solto fica no lugar dele; a resposta casa com a primeira rodada')
  const ultima = itens[2]!
  assert.ok(ultima.tipo === 'rodada' && ultima.respondeu === null && ultima.perguntas[0]!.resposta === undefined, 'rodada sem resposta registrada')
  // Resposta com mais itens do que perguntas não é desta rodada: fica como comentário.
  const demais = { em: '5', por: 'jean', texto: '1. a — Resposta: x\n2. b — Resposta: y' }
  assert.deepEqual(comentariosEmRodadas([semPar, demais]).map((i) => i.tipo), ['rodada', 'comentario'])
})
