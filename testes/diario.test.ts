import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { cabecalhosDoPlano, entradasDoChat, entradasDoDetalhe, entradasDoPlano, entradasDoTrecho, type EntradaDoDiario, juntarEntradas } from '../compartilhado/diario.ts'
import { atividadesDoDiario, atualizarDiario } from '../servidor/diario.ts'
import { arquivoDoDiario, arquivoDoResumoDoPlano, diarioParaATela, lerDiario, resumoDoPlano } from '../servidor/diarioArquivo.ts'
import type { ItemDoRedator } from '../servidor/redator.ts'
import { lerAtividade } from '../servidor/atividades.ts'
import { EM_QA, EM_TRIAGEM, raizTemporaria } from './apoio.ts'

// 06/11 (S1/S3 de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md): o diário da atividade — um fato por linha, com o nível por regra,
// sem repetir entre voltas; o redator só reescreve o título do texto técnico e resume as fases.

const pastaDe = (raiz: string, slug: string) => atividadesDoDiario(raiz, Date.parse('2026-11-06T12:00:00Z') + 1e12).find((a) => a.slug === slug)?.pasta ?? null

test('atualizarDiario: grava os fatos com nível, não repete na segunda volta, e o arquivo tem um JSON por linha', async () => {
  const raiz = raizTemporaria()
  const pasta = pastaDe(raiz, EM_QA)
  assert.ok(pasta, 'a fixture da QA está nas atividades do diário')
  const n = await atualizarDiario(raiz, EM_QA, pasta!, null)
  assert.ok(n > 0, 'a primeira volta grava')
  const linhas = readFileSync(arquivoDoDiario(pasta!), 'utf8').split('\n').filter(Boolean)
  assert.equal(linhas.length, n)
  const todas = linhas.map((l) => JSON.parse(l) as EntradaDoDiario)
  assert.ok(todas.every((e) => [1, 2, 3].includes(e.nivel) && e.id && e.em && e.titulo), 'toda linha tem id, hora, nível e título')
  assert.ok(todas.some((e) => e.id.startsWith('qa:') && e.nivel === 1 && /QA reprovou/.test(e.titulo)), 'o veredito da QA é nível 1')
  assert.equal(new Set(todas.map((e) => e.id)).size, todas.length, 'nenhum id repetido')
  assert.equal(await atualizarDiario(raiz, EM_QA, pasta!, null), 0, 'a segunda volta, sem nada novo, não grava')
  assert.ok(diarioParaATela(pasta!).every((e) => e.nivel <= 2), 'a tela recebe só 1 e 2')
})

test('atualizarDiario com redator: o técnico ganha frase e guarda o original; as fases ganham resumo', async () => {
  const raiz = raizTemporaria()
  const pasta = pastaDe(raiz, EM_TRIAGEM)!
  const pedidos: ItemDoRedator[][] = []
  const redator = async (itens: readonly ItemDoRedator[]) => {
    pedidos.push([...itens])
    return Object.fromEntries(itens.map((i) => [i.id, i.tipo === 'fase' ? `Entrega da ${i.id}` : `Frase simples ${i.id.length}`]))
  }
  await atualizarDiario(raiz, EM_TRIAGEM, pasta, redator)
  assert.ok(pedidos.length >= 1, 'o redator foi chamado')
  assert.ok(pedidos[0]!.every((i) => !/`/.test(i.id)), 'os ids vão como vieram')
  const redigidos = lerDiario(pasta).filter((e) => e.redigido)
  assert.ok(redigidos.length > 0, 'algum fato técnico ganhou frase')
  assert.ok(redigidos.every((e) => e.titulo.startsWith('Frase simples') && !!e.texto), 'a frase entra no título e o original fica no texto')
  assert.ok(existsSync(arquivoDoResumoDoPlano(pasta)))
  const fases = lerAtividade(pasta)!.fases
  const resumo = resumoDoPlano(pasta, fases)
  assert.equal(Object.keys(resumo).length, fases.length, 'toda fase tem frase')
})

test('atualizarDiario: o redator que falha não prende o fato — entra com o título de regra logo depois da tentativa', async () => {
  const semRedator = raizTemporaria()
  await atualizarDiario(semRedator, EM_TRIAGEM, pastaDe(semRedator, EM_TRIAGEM)!, null)
  const esperado = lerDiario(pastaDe(semRedator, EM_TRIAGEM)!).length
  const raiz = raizTemporaria()
  const pasta = pastaDe(raiz, EM_TRIAGEM)!
  let chamadas = 0
  const falho = async () => (chamadas++, {})
  await atualizarDiario(raiz, EM_TRIAGEM, pasta, falho)
  const depois = lerDiario(pasta)
  assert.equal(chamadas, 1)
  assert.equal(depois.length, esperado, 'todos os fatos entraram, como sem redator')
  assert.ok(depois.every((e) => !e.redigido))
})

test('entradasDoChat: a mensagem do Jean e a RESPOSTA de cada turno são nível 1; o texto do meio é técnico; o aviso não entra', () => {
  const eventos = [
    { em: '2026-11-06T10:00:00Z', event: 'turno-inicio' },
    { em: '2026-11-06T10:00:01Z', event: 'texto', ator: 'claude', texto: 'Vou conferir o merge.' },
    { em: '2026-11-06T10:00:09Z', event: 'texto', ator: 'claude', texto: '## O que aconteceu\nx\n## Ação recomendada\nClique em **Aprovar**.\n## Mensagem pronta\n```\nok\n```' },
    { em: '2026-11-06T10:00:10Z', event: 'turno-fim' }
  ]
  const fila = [
    { em: '2026-11-06T09:59:00Z', texto: 'confere o merge?' },
    { em: '2026-11-06T09:59:30Z', texto: 'Aviso do acompanhamento: …', origem: 'acompanhamento' }
  ]
  const r = entradasDoChat(eventos, fila)
  assert.equal(r.filter((e) => e.fonte === 'chat-jean').length, 1, 'o aviso não é fala do Jean')
  const resposta = r.find((e) => e.em === '2026-11-06T10:00:09Z')!
  assert.equal(resposta.nivel, 1)
  assert.equal(resposta.titulo, 'Chat: Clique em Aprovar.', 'o título é a ação recomendada, sem markdown')
  assert.equal(r.find((e) => e.em === '2026-11-06T10:00:01Z')!.nivel, 3)
})

test('cabecalhosDoPlano e entradasDoPlano: cada versão e mudança do PLAN.md vira um fato; as seções internas não', () => {
  const md = '## Plano (18:48)\n\n1. a\n\n## Critérios de aceite\n\n## Plano — revisão (20:02)\n\n## Fase acrescentada durante a execução (23:23) — origem: review\n'
  const c = cabecalhosDoPlano(md, '2026-11-05T23:59:00.000Z')
  assert.deepEqual(
    c.map((x) => x.titulo),
    ['Plano (18:48)', 'Plano — revisão (20:02)', 'Fase acrescentada durante a execução (23:23) — origem: review']
  )
  assert.equal(c[0]!.em, '2026-11-05T21:48:00.000Z', 'a hora do cabeçalho é de Brasília')
  const e = entradasDoPlano(c)
  assert.equal(e[0]!.nivel, 1)
  assert.ok(e.slice(1).every((x) => x.nivel === 2 && x.titulo.startsWith('Plano mudou')))
})

test('entradasDoDetalhe: triagem é nível 1 e pede redator; fase acrescentada é nível 2', () => {
  const r = entradasDoDetalhe({
    fases: [{ numero: 5, nome: 'Envelope "dados"', estado: 'ok', origem: 'review', acrescentadaEm: '2026-11-05T23:23:00Z' }],
    triagem: { id: 't-1', em: '2026-11-05T23:40:00Z', motivo: 'git diff --name-only HEAD deu 59 arquivos', fase: 3, bloqueia: true, achados: [], resposta: { em: '2026-11-05T23:44:00Z', decisao: 'jean', fases: [], pendencias: [], texto: '' } }
  })
  assert.equal(r.find((e) => e.id === 'triagem:t-1')!.nivel, 1)
  assert.ok(r.find((e) => e.id === 'triagem:t-1')!.redigir)
  assert.equal(r.find((e) => e.id === 'triagem:t-1:resposta')!.titulo, 'Arquiteta decidiu a triagem: levou a decisão para você')
  assert.equal(r.find((e) => e.id === 'fase-acrescentada:5')!.nivel, 2)
})

test('entradasDoTrecho: a fase pega as dela; a perna pega as sem fase da janela dela, sem os começos e fins de fase', () => {
  const e = (id: string, em: string, fase: number | null, nivel: 1 | 2 | 3 = 1): EntradaDoDiario => ({ id, em, nivel, fonte: 'plataforma', papel: null, fase, titulo: id })
  const d = juntarEntradas([e('fase-inicio:2:1:x', '2026-11-06T10:01:00Z', 2), e('marco:a', '2026-11-06T10:02:00Z', null, 2), e('fala:b', '2026-11-06T10:03:00Z', null, 3), e('fora', '2026-11-06T11:00:00Z', null)])
  assert.deepEqual(entradasDoTrecho(d, { fase: 2, inicio: null, fim: null }).map((x) => x.id), ['fase-inicio:2:1:x'])
  assert.deepEqual(entradasDoTrecho(d, { fase: null, inicio: '2026-11-06T10:00:00Z', fim: '2026-11-06T10:30:00Z' }).map((x) => x.id), ['marco:a'])
})
