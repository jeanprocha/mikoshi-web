import assert from 'node:assert/strict'
import { test } from 'node:test'
import { separarAcoes, separarBlocosDeTask } from '../compartilhado/cartao.ts'

const B = (j: string) => '```task\n' + j + '\n```'
const OK = '{"projeto":"rein","id":"22276.5","acao":"entregar"}'

test('separarBlocosDeTask: um bloco válido sai do texto e vira task', () => {
  const r = separarBlocosDeTask(`Recomendo executar.\n\n${B(OK)}`)
  assert.equal(r.texto, 'Recomendo executar.')
  assert.deepEqual(r.tasks, [{ projeto: 'rein', id: '22276.5', acao: 'entregar' }])
})

test('separarBlocosDeTask: dois blocos, na ordem; bloco no meio do texto deixa o resto emendado', () => {
  const r = separarBlocosDeTask(`Antes.\n\n${B(OK)}\n\nNo meio.\n\n${B('{"projeto":"api","id":"T12","acao":"entregar"}')}\n\nDepois.`)
  assert.equal(r.texto, 'Antes.\n\nNo meio.\n\nDepois.')
  assert.deepEqual(r.tasks.map((t) => `${t.projeto}:${t.id}`), ['rein:22276.5', 'api:T12'])
})

test('separarBlocosDeTask: o JSON na mesma linha da abertura e campo a mais também valem', () => {
  const r = separarBlocosDeTask('Vai.\n```task {"projeto":"rein","id":"123","acao":"entregar","extra":1}```')
  assert.equal(r.texto, 'Vai.')
  assert.deepEqual(r.tasks, [{ projeto: 'rein', id: '123', acao: 'entregar' }])
})

test('separarBlocosDeTask: junto do bloco acao, os dois funcionam sem um quebrar o outro', () => {
  const fala = `Texto.\n\n\`\`\`acao\n{"cartao":"m1","resposta":"Aprovar"}\n\`\`\`\n\n${B(OK)}\n\nFim.`
  const t = separarBlocosDeTask(fala)
  assert.equal(t.tasks.length, 1)
  assert.ok(t.texto.includes('```acao'))
  const a = separarAcoes(t.texto)
  assert.deepEqual(a.acoes, [{ cartao: 'm1', resposta: 'Aprovar', comentario: '' }])
  assert.equal(a.texto, 'Texto.\n\nFim.')
  // e na ordem inversa
  const b = separarBlocosDeTask(separarAcoes(fala).texto)
  assert.equal(b.texto, 'Texto.\n\nFim.')
  assert.equal(b.tasks.length, 1)
})

test('separarBlocosDeTask: o que não é válido fica no texto, intacto, e não vira task', () => {
  const ruins = [
    B('{"projeto":"rein","id":'),
    B('{"projeto":"Rein","id":"22276.5","acao":"entregar"}'),
    B('{"projeto":"../x","id":"22276.5","acao":"entregar"}'),
    B('{"projeto":"rein","id":"22276.5.1.2","acao":"entregar"}'),
    B('{"projeto":"rein","id":"../tasks","acao":"entregar"}'),
    B('{"projeto":"rein","id":"22276.5","acao":"cancelar"}'),
    B('{"projeto":"rein","id":"22276.5"}'),
    B('{"projeto":1,"id":"22276.5","acao":"entregar"}'),
    B('[]'),
    B('null'),
    B(''),
  ]
  for (const bloco of ruins) {
    const fala = `Antes.\n\n${bloco}\n\nDepois.`
    assert.deepEqual(separarBlocosDeTask(fala), { texto: fala, tasks: [] }, bloco)
  }
})

test('separarBlocosDeTask: um válido e um inválido na mesma fala: só o válido sai', () => {
  const ruim = B('{"projeto":"rein","id":"x","acao":"entregar"}')
  const r = separarBlocosDeTask(`${ruim}\n\n${B(OK)}`)
  assert.equal(r.texto, ruim)
  assert.equal(r.tasks.length, 1)
})

test('separarBlocosDeTask: fala sem bloco volta idêntica; "```tasks" não é bloco task', () => {
  const comum = 'Nada a entregar.\n\n```ts\nconst a = 1\n```'
  assert.deepEqual(separarBlocosDeTask(comum), { texto: comum, tasks: [] })
  const outro = '```tasks\n' + OK + '\n```'
  assert.deepEqual(separarBlocosDeTask(outro), { texto: outro, tasks: [] })
})
