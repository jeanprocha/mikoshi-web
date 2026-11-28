import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { writeFileSync } from 'node:fs'
import { listar } from '../servidor/atividades.ts'
import { detalheDaTask, LIMITE_DE_CITACOES, lerCitacoes, lerTasksDoProjeto } from '../servidor/tasks.ts'
import { estadoDaCitacao, fraseDasCitacoes } from '../compartilhado/tasks.ts'
import { raizTemporaria } from './apoio.ts'

// 28/11/2026: a ponte grava `tasks/<apelido>/.citacoes.json` (quais atividades citam qual task no texto); a web só lê. O arquivo pode
// faltar, vir torto ou de outra versão, e a tela nunca quebra por isso. Dados inventados: nenhum nome de pessoa nem de cliente.

const ARQUIVO = (raiz: string) => join(raiz, 'tasks', 'laboratorio', '.citacoes.json')
const item = (n: number, extra: Record<string, unknown> = {}) => ({
  slug: `lab-2026-11-${String(n % 28 + 1).padStart(2, '0')}-exemplo-${n}`,
  titulo: `Atividade de exemplo ${n}`,
  estado: 'concluida',
  viva: false,
  criadaEm: '2026-11-05T10:00:00.000Z',
  fechadaEm: '2026-11-05T12:00:00.000Z',
  ...extra
})
const gravar = (raiz: string, conteudo: unknown) => writeFileSync(ARQUIVO(raiz), typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))

test('citações: sem o arquivo, a task não tem citações e nada quebra', () => {
  const raiz = raizTemporaria()
  const lista = listar(raiz)
  assert.equal(lerCitacoes(raiz, 'laboratorio').size, 0)
  assert.deepEqual(detalheDaTask(raiz, 'laboratorio', '22276', lista)!.citadaPor, [])
  const t = lerTasksDoProjeto(raiz, 'laboratorio', lista).tasks.find((x) => x.id === '22276')!
  assert.deepEqual(t.citacoes, { total: 0, concluidas: 0 })
})

test('citações: arquivo corrompido ou de outra versão vale como vazio', () => {
  const raiz = raizTemporaria()
  for (const conteudo of ['{ isto não é json', '[]', 'null', { v: 2, porTask: { '22276': [item(1)] } }, { porTask: { '22276': [item(1)] } }, { v: 1, porTask: [item(1)] }, { v: 1 }]) {
    gravar(raiz, conteudo)
    assert.equal(lerCitacoes(raiz, 'laboratorio').size, 0, JSON.stringify(conteudo))
  }
})

test('citações: a task traz a lista na ordem do arquivo, e a lista do projeto só a contagem', () => {
  const raiz = raizTemporaria()
  const lista = listar(raiz)
  gravar(raiz, {
    v: 1,
    porTask: { '22276': [item(1), item(2, { estado: 'executando', viva: true, fechadaEm: null }), item(3, { estado: 'cancelada' }), item(4, { criadaEm: null, fechadaEm: null })] },
    pastas: { qualquer: 'cache da ponte' }
  })
  const d = detalheDaTask(raiz, 'laboratorio', '22276', lista)!
  assert.deepEqual(d.citadaPor?.map((c) => c.titulo), ['Atividade de exemplo 1', 'Atividade de exemplo 2', 'Atividade de exemplo 3', 'Atividade de exemplo 4'])
  assert.equal(d.citadaPor?.[1]?.viva, true)
  assert.equal(d.citadaPor?.[1]?.fechadaEm, null)
  assert.deepEqual(d.citacoes, { total: 4, concluidas: 2 })
  const tasks = lerTasksDoProjeto(raiz, 'laboratorio', lista).tasks
  const da = tasks.find((x) => x.id === '22276')!
  assert.deepEqual(da.citacoes, { total: 4, concluidas: 2 })
  assert.equal('citadaPor' in da, false, 'a lista não carrega os itens')
  assert.deepEqual(tasks.find((x) => x.id === '22276.1')!.citacoes, { total: 0, concluidas: 0 })
})

test('citações: item torto é pulado, campo a campo', () => {
  const raiz = raizTemporaria()
  const lista = listar(raiz)
  gravar(raiz, {
    v: 1,
    porTask: {
      '22276': [
        item(1),
        null,
        'texto',
        item(2, { slug: '../fora' }),
        item(3, { slug: 7 }),
        item(4, { titulo: '   ' }),
        item(5, { titulo: 9 }),
        item(6, { estado: '' }),
        item(7, { viva: 'sim' }),
        item(8, { criadaEm: 'ontem' }),
        item(9, { fechadaEm: 12 }),
        item(10)
      ],
      'não é id': [item(11)],
      '22422': 'não é lista'
    }
  })
  const d = detalheDaTask(raiz, 'laboratorio', '22276', lista)!
  assert.deepEqual(d.citadaPor?.map((c) => c.titulo), ['Atividade de exemplo 1', 'Atividade de exemplo 10'])
  assert.deepEqual(d.citacoes, { total: 2, concluidas: 2 })
  assert.deepEqual(detalheDaTask(raiz, 'laboratorio', '22422', lista)!.citadaPor, [])
})

test('citações: a tela recebe no máximo 50, e a contagem da lista é a verdadeira', () => {
  const raiz = raizTemporaria()
  const lista = listar(raiz)
  gravar(raiz, { v: 1, porTask: { '22276': Array.from({ length: 70 }, (_, i) => item(i + 1, i < 10 ? { estado: 'cancelada' } : {})) } })
  const d = detalheDaTask(raiz, 'laboratorio', '22276', lista)!
  assert.equal(LIMITE_DE_CITACOES, 50)
  assert.equal(d.citadaPor?.length, 50)
  assert.equal(d.citadaPor?.[0]?.titulo, 'Atividade de exemplo 1', 'a ordem do arquivo (da mais nova) fica')
  assert.deepEqual(d.citacoes, { total: 70, concluidas: 60 })
})

test('citações: o texto da tela (estado em palavras e a frase do total)', () => {
  assert.equal(estadoDaCitacao('concluida'), 'concluída')
  assert.equal(estadoDaCitacao('cancelada'), 'cancelada')
  assert.equal(estadoDaCitacao('registrada'), 'registrada')
  for (const e of ['executando', 'plano', 'aguardando-ok', 'revisao', 'aguardando-merge', 'qa']) assert.equal(estadoDaCitacao(e), 'em andamento', e)
  assert.equal(fraseDasCitacoes(8, 6), '8 atividades citam esta task, 6 concluídas.')
  assert.equal(fraseDasCitacoes(1, 1), '1 atividade cita esta task, 1 concluída.')
  assert.equal(fraseDasCitacoes(2, 0), '2 atividades citam esta task, nenhuma concluída.')
})
