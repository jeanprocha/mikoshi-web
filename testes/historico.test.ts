import assert from 'node:assert/strict'
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { eventosDe, LIMITE_TEXTO, lerHistorico, parsearLinha } from '../servidor/historico.ts'
import { DKT, LAB, raizTemporaria, VENCIDAS } from './apoio.ts'

const raiz = raizTemporaria()

test('histórico de atividade do backlog vem do sessao.jsonl dela', () => {
  const h = lerHistorico(raiz, VENCIDAS, 0, 2000)!
  assert.equal(h.vivo, false)
  assert.equal(h.eventos[0]?.event, 'sessao')
  assert.equal(h.eventos[0]?.seq, 0)
  const tipos = new Set(h.eventos.map((e) => e.event))
  for (const t of ['atividade', 'fase-fim', 'teste-da-fase', 'review-veredito', 'aviso', 'custo-final']) assert.ok(tipos.has(t), t)
})

test('histórico de atividade viva vem do JSONL do projeto e termina na pergunta', () => {
  const h = lerHistorico(raiz, LAB, 0, 2000)!
  assert.equal(h.vivo, true)
  assert.equal(h.eventos.at(-1)?.event, 'pergunta')
  assert.ok(h.eventos.every((e, i, a) => i === 0 || e.seq > a[i - 1]!.seq), 'seq crescente')
})

test('paginação por seq', () => {
  const p1 = lerHistorico(raiz, VENCIDAS, 0, 50)!
  assert.equal(p1.eventos.length, 50)
  assert.equal(p1.proximo, p1.eventos.at(-1)!.seq + 1)
  const p2 = lerHistorico(raiz, VENCIDAS, p1.proximo!, 50)!
  assert.equal(p2.eventos[0]?.seq, p1.proximo)
  const ultima = lerHistorico(raiz, VENCIDAS, 0, 100000)!
  assert.equal(ultima.proximo, null)
  assert.equal(ultima.eventos.length, ultima.total)
})

test('texto longo é cortado e marcado', () => {
  const ev = parsearLinha(JSON.stringify({ event: 'fase-fim', resultado: 'a'.repeat(LIMITE_TEXTO + 1), curto: 'b' }), 7)!
  assert.equal((ev.resultado as string).length, LIMITE_TEXTO)
  assert.deepEqual(ev._cortado, ['resultado'])
  assert.equal(ev.curto, 'b')
  assert.equal(ev.seq, 7)
})

test('linha quebrada é pulada sem deslocar o seq das outras', () => {
  const conteudo = [
    JSON.stringify({ event: 'sessao' }),
    '{"event":"texto", quebrada',
    JSON.stringify({ event: 'atividade', resumo: { slug: 'a-1' } }),
    JSON.stringify({ event: 'texto', texto: 'oi' })
  ].join('\n')
  assert.deepEqual(eventosDe(conteudo, 'a-1').map((e) => e.seq), [0, 2, 3])
})

test('JSONL com duas rodadas de atividades diferentes separa cada uma', () => {
  const linha = (o: object) => JSON.stringify(o)
  const conteudo = [
    linha({ event: 'sessao', n: 1 }),
    linha({ event: 'ferramenta-inicio', nome: 'estado_da_atividade' }),
    linha({ event: 'atividade', resumo: { slug: 'proj-a' } }),
    linha({ event: 'texto', texto: 'da A' }),
    linha({ event: 'processo-fim', code: 0 }),
    linha({ event: 'sessao', n: 2 }),
    linha({ event: 'ferramenta-inicio', nome: 'estado_da_atividade' }),
    linha({ event: 'atividade', resumo: { slug: 'proj-b' } }),
    linha({ event: 'texto', texto: 'da B' })
  ].join('\n')
  assert.deepEqual(eventosDe(conteudo, 'proj-a').map((e) => e.seq), [0, 1, 2, 3, 4])
  assert.deepEqual(eventosDe(conteudo, 'proj-b').map((e) => e.seq), [5, 6, 7, 8])
})

test('atividade registrada sem JSONL tem histórico vazio, não erro', () => {
  const h = lerHistorico(raiz, DKT)!
  assert.deepEqual(h.eventos, [])
})

test('evento escrito agora aparece na próxima leitura', () => {
  const r = raizTemporaria()
  const antes = lerHistorico(r, LAB, 0, 5000)!.total
  appendFileSync(join(r, 'mikoshi-ponte', 'sessoes', 'arq-laboratorio.jsonl'), JSON.stringify({ event: 'texto', texto: 'novo', tipo: 'marco' }) + '\n')
  const depois = lerHistorico(r, LAB, 0, 5000)!
  assert.equal(depois.total, antes + 1)
  assert.equal(depois.eventos.at(-1)?.texto, 'novo')
})

test('slug inexistente devolve null', () => {
  assert.equal(lerHistorico(raiz, 'nao-existe'), null)
  writeFileSync(join(raiz, 'nada.txt'), '')
})

// 25/10, sobras: a queda da VPS deixou o `arq-rein.jsonl` com 332 linhas de bytes nulos (arquivo em escrita quando caiu).
test('bytes nulos: a linha só de nulos é pulada sem deslocar o seq, e o evento colado atrás deles é recuperado', () => {
  const nulos = '\0'.repeat(64)
  const conteudo = [
    JSON.stringify({ event: 'sessao' }),
    nulos,
    `${nulos}${JSON.stringify({ event: 'atividade', resumo: { slug: 'a-1' } })}`,
    `{"event":"texto"${nulos}`, // nulo no meio de um JSON: não tem conserto, é pulado
    JSON.stringify({ event: 'texto', texto: 'oi' })
  ].join('\n')
  assert.equal(parsearLinha(nulos, 0), null)
  assert.deepEqual(eventosDe(conteudo, 'a-1').map((e) => e.seq), [0, 2, 4])
})
