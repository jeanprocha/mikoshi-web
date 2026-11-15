import assert from 'node:assert/strict'
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { eventosDe, LIMITE_TEXTO, lerHistorico, parsearLinha, Segmentador } from '../servidor/historico.ts'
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

// 28/10, atividade de teste da REIN: a ponte grava a ABERTURA da perna (`agente`, `hooks-da-perna`, `sessao-nova`) ANTES do
// `sessao`, e o segmentador jogava isso fora — a 1ª perna da PO (15 min, US$ 1,56) sumiu do histórico.
const ABERTURA = ['sessao-nova', 'agente', 'hooks-da-perna']
const em = (s: number) => new Date(Date.UTC(2026, 9, 28, 6, 29, 0) + s * 1000).toISOString()
const linha = (s: number, event: string, campos: object = {}) => JSON.stringify({ event, em: em(s), ...campos })

test('abertura da perna no começo do arquivo: a PO que abre a atividade fica com o agente, o hooks e o sessao-nova', () => {
  const conteudo = [
    linha(0, 'sessao-nova', { motivo: 'papel-diferente', papel: 'po' }),
    linha(1, 'agente', { papel: 'po', motivo: 'inicio' }),
    linha(2, 'hooks-da-perna', { papel: 'po', teto: null }),
    linha(3, 'sessao', { sessionId: 's1' }),
    linha(4, 'ferramenta-inicio', { nome: 'estado_da_atividade' }),
    linha(5, 'atividade', { resumo: { slug: 'rein-a' } }),
    linha(6, 'texto', { texto: 'SPEC escrita' })
  ].join('\n')
  const eventos = eventosDe(conteudo, 'rein-a')
  assert.deepEqual(eventos.map((e) => e.seq), [0, 1, 2, 3, 4, 5, 6])
  assert.deepEqual(eventos.slice(0, 3).map((e) => e.event), ABERTURA)
})

test('abertura da perna no meio do arquivo: a atividade anterior perde o agente, a nova ganha', () => {
  const conteudo = [
    linha(0, 'sessao', { n: 1 }),
    linha(1, 'atividade', { resumo: { slug: 'rein-a' } }),
    linha(2, 'texto', { texto: 'da A' }),
    linha(3, 'processo-fim', { code: 0 }),
    // A rodada seguinte é de OUTRA atividade do mesmo projeto: a abertura (inicio) vem antes do sessao dela.
    linha(60, 'sessao-nova', { motivo: 'atividade-anterior-fechada' }),
    linha(61, 'agente', { papel: 'po', motivo: 'inicio' }),
    linha(62, 'hooks-da-perna', { papel: 'po' }),
    linha(63, 'sessao', { n: 2 }),
    linha(64, 'ferramenta-inicio', { nome: 'estado_da_atividade' }),
    linha(65, 'atividade', { resumo: { slug: 'rein-b' } }),
    linha(66, 'texto', { texto: 'da B' })
  ].join('\n')
  assert.deepEqual(eventosDe(conteudo, 'rein-a').map((e) => e.seq), [0, 1, 2, 3], 'a A não fica com a abertura da B')
  assert.deepEqual(eventosDe(conteudo, 'rein-b').map((e) => e.seq), [4, 5, 6, 7, 8, 9, 10])
})

test('retomada e troca de papel (sem motivo inicio) continuam no slug atual', () => {
  const conteudo = [
    linha(0, 'agente', { papel: 'po', motivo: 'inicio' }),
    linha(1, 'sessao', { n: 1 }),
    linha(2, 'atividade', { resumo: { slug: 'rein-a' } }),
    linha(3, 'texto', { texto: 'PO' }),
    // A bola passa para a Arquiteta: o agente, o hooks e o sessao-nova vêm antes do sessao, mas a atividade é a mesma.
    linha(40, 'sessao-nova', { motivo: 'contexto-grande', papel: 'arquiteta' }),
    linha(41, 'agente', { papel: 'arquiteta', motivo: 'troca' }),
    linha(42, 'hooks-da-perna', { papel: 'arquiteta' }),
    linha(43, 'sessao', { n: 2 }),
    linha(44, 'atividade', { resumo: { slug: 'rein-a' } }),
    linha(45, 'texto', { texto: 'Arquiteta' })
  ].join('\n')
  assert.deepEqual(eventosDe(conteudo, 'rein-a').map((e) => e.seq), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 'nada se perde, nada vai para outro slug')
  assert.deepEqual(eventosDe(conteudo, 'rein-b'), [])
})

test('abertura a mais de 30 s do sessao é de outra coisa e fica onde estava; a que sobra no fim do arquivo é do slug atual', () => {
  const conteudo = [
    linha(0, 'sessao', { n: 1 }),
    linha(1, 'atividade', { resumo: { slug: 'rein-a' } }),
    linha(2, 'agente', { papel: 'qa', motivo: 'troca' }), // 98 s antes do próximo sessao: não é a abertura dele
    linha(100, 'agente', { papel: 'po', motivo: 'inicio' }),
    linha(101, 'sessao', { n: 2 }),
    linha(102, 'atividade', { resumo: { slug: 'rein-b' } }),
    linha(103, 'agente', { papel: 'arquiteta', motivo: 'troca' }) // abriu e o arquivo acabou
  ].join('\n')
  assert.deepEqual(eventosDe(conteudo, 'rein-a').map((e) => e.seq), [0, 1, 2])
  assert.deepEqual(eventosDe(conteudo, 'rein-b').map((e) => e.seq), [3, 4, 5, 6])
})

test('evento de abertura sem hora não recua: sem prova de que é da mesma abertura, fica no slug atual', () => {
  const conteudo = [
    linha(0, 'sessao', { n: 1 }),
    linha(1, 'atividade', { resumo: { slug: 'rein-a' } }),
    JSON.stringify({ event: 'agente', papel: 'po', motivo: 'inicio' }),
    linha(2, 'sessao', { n: 2 }),
    linha(3, 'atividade', { resumo: { slug: 'rein-b' } })
  ].join('\n')
  assert.deepEqual(eventosDe(conteudo, 'rein-a').map((e) => e.seq), [0, 1, 2])
  assert.deepEqual(eventosDe(conteudo, 'rein-b').map((e) => e.seq), [3, 4])
})

test('no streaming (SSE) a abertura espera o próximo evento e sai junto com ele, para o slug certo', () => {
  const seg = new Segmentador()
  const empurrar = (s: number, event: string, campos: object = {}, seq = s) => seg.empurrar(parsearLinha(linha(s, event, campos), seq)!)
  assert.deepEqual(empurrar(0, 'agente', { papel: 'po', motivo: 'inicio' }), [])
  assert.deepEqual(empurrar(1, 'sessao'), [])
  assert.deepEqual(empurrar(2, 'atividade', { resumo: { slug: 'rein-a' } }).map((x) => [x.slug, x.ev.event]), [['rein-a', 'agente'], ['rein-a', 'sessao'], ['rein-a', 'atividade']])
  // Retomada: o agente fica retido até o sessao e sai para a mesma atividade.
  assert.deepEqual(empurrar(40, 'agente', { papel: 'qa', motivo: 'troca' }), [])
  assert.deepEqual(empurrar(41, 'sessao').map((x) => [x.slug, x.ev.event]), [['rein-a', 'agente']])
})

// 15/11 (rodada 4 da REIN): as rodadas de teste do mesmo título abrem com o mesmo slug (sem sufixo) até o renome para `-teste-N`; o
// arquivo vivo é um só por projeto. Sem a janela da atividade, o "PO assumiu" das rodadas anteriores entrava no diário da rodada 4.
test('rodadas do mesmo título: o slug sem sufixo só vale dentro da janela da atividade', () => {
  const base = 'rein-2026-11-15-obs'
  const linha = (em: string, event: string, extra: object = {}) => JSON.stringify({ em, event, ...extra })
  const rodada = (hora: string, n: number) => [
    linha(`2026-11-15T${hora}:46.000Z`, 'agente', { papel: 'po', motivo: 'inicio' }),
    linha(`2026-11-15T${hora}:47.000Z`, 'sessao', { sessionId: `s${n}` }),
    linha(`2026-11-15T${hora}:54.000Z`, 'atividade', { resumo: { slug: base } }),
    linha(`2026-11-15T${hora}:55.000Z`, 'atividade', { resumo: { slug: `${base}-teste-${n}` } }),
    linha(`2026-11-15T${hora}:58.000Z`, 'texto', { texto: `da rodada ${n}` })
  ]
  const conteudo = [...rodada('04:17', 1), ...rodada('12:39', 2), ...rodada('20:02', 4)].join('\n')
  const sem = eventosDe(conteudo, `${base}-teste-4`).filter((e) => e.event === 'agente')
  assert.equal(sem.length, 3, 'sem janela, como antes: o "assumiu" das três rodadas')
  const janela = { desde: Date.parse('2026-11-15T20:02:54.691Z') - 120_000, ate: Date.parse('2026-11-15T22:00:14.179Z') + 120_000 }
  const com = eventosDe(conteudo, `${base}-teste-4`, janela)
  assert.deepEqual(com.filter((e) => e.event === 'agente').map((e) => e.em), ['2026-11-15T20:02:46.000Z'], 'só o da rodada 4')
  assert.ok(com.some((e) => e.event === 'sessao'), 'a abertura da própria rodada segue com ela (8 s antes da criada)')
  // O slug exato (o da própria atividade) não depende da janela.
  assert.equal(eventosDe(conteudo, `${base}-teste-1`, janela).filter((e) => e.event === 'texto').length, 1)
})
