import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { cabecalhosDoPlano, entradasDasLinhas, haFimEsperandoTeste, entradasDoChat, entradasDoDetalhe, entradasDoPlano, entradasDoTrecho, type EntradaDoDiario, type EventoDoChat, juntarEntradas } from '../compartilhado/diario.ts'
import { atividadesDoDiario, atualizarDiario } from '../servidor/diario.ts'
import { arquivoDoDiario, arquivoDoResumoDoPlano, diarioParaATela, lerDiario, resumoDoPlano } from '../servidor/diarioArquivo.ts'
import type { ItemDoRedator } from '../servidor/redator.ts'
import { lerAtividade } from '../servidor/atividades.ts'
import { linhasDe } from '../compartilhado/linhas.ts'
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
  assert.ok(redigidos.filter((e) => !e.id.startsWith('fase-acrescentada:')).every((e) => e.titulo.startsWith('Frase simples') && !!e.texto), 'a frase entra no título e o original fica no texto')
  // 06/11: a fase acrescentada vai ao redator como fase, e o título guarda quem a acrescentou.
  assert.ok(redigidos.filter((e) => e.id.startsWith('fase-acrescentada:')).every((e) => /acrescentou a fase \d+: entrega da /.test(e.titulo)), JSON.stringify(redigidos.map((e) => e.titulo)))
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
  const md = '## Plano (18:48)\n\n1. [ ] **a**\n\n## Critérios de aceite\n\n## Plano — revisão (20:02)\n\n## Fase acrescentada durante a execução (23:23) — origem: review\n'
  const c = cabecalhosDoPlano(md, '2026-11-05T23:59:00.000Z')
  assert.deepEqual(
    c.map((x) => x.titulo),
    ['Plano (18:48)', 'Plano — revisão (20:02)', 'Fase acrescentada durante a execução (23:23) — origem: review']
  )
  assert.equal(c[0]!.em, '2026-11-05T18:48:00.000Z', 'a hora do cabeçalho é a da VPS (UTC)')
  const e = entradasDoPlano(c)
  assert.equal(e[0]!.nivel, 1)
  assert.equal(e[1]!.titulo, 'Arquiteta mudou o plano: revisão')
  assert.equal(e[2]!.nivel, 3, 'a fase acrescentada já entra pelo atividade.json')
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

// 06/11, achados da atividade teste do Laboratório (§6 e §7, lote A).
test('lote A: a abertura do chat não é fala do Jean; o turno dela é técnico; cada turno entra com o custo', () => {
  const r = entradasDoChat(
    [
      { em: '2026-11-06T09:56:31Z', event: 'texto', ator: 'jean', texto: 'A atividade X acabou de nascer, e você nasceu com ela.' },
      { em: '2026-11-06T09:56:32Z', event: 'turno-inicio', contexto: { tela: 'atividade' } },
      { em: '2026-11-06T09:56:36Z', event: 'texto', ator: 'claude', texto: 'Pronto, acompanho.' },
      { em: '2026-11-06T09:56:37Z', event: 'turno-fim', custoUsd: 0.20689 },
      { em: '2026-11-06T10:01:47Z', event: 'turno-inicio' },
      { em: '2026-11-06T10:04:10Z', event: 'texto', ator: 'claude', texto: 'Devolver com comentário.' },
      { em: '2026-11-06T10:04:11Z', event: 'turno-fim', custoUsd: 0.904 }
    ],
    [{ em: '2026-11-06T09:56:31Z', texto: 'A atividade … acabou de nascer', contexto: { tela: 'atividade' } }]
  )
  assert.equal(r.filter((e) => e.fonte === 'chat-jean').length, 0, 'a mensagem com contexto é da plataforma')
  assert.equal(r.find((e) => e.em === '2026-11-06T09:56:36Z')!.nivel, 3, 'a resposta da abertura é técnica')
  // 07/11: o 0,904 é o acumulado da sessão (o SDK soma); a resposta custou 0,904 − 0,207.
  assert.equal(r.find((e) => e.id === 'chat-custo:2026-11-06T10:04:11Z')!.titulo, 'Chat respondeu (US$ 0,70)')
  assert.equal(r.find((e) => e.id === 'chat-custo:2026-11-06T10:04:11Z')!.nivel, 2)
  // 06/11: o primeiro aviso leva a abertura junto; o turno dele é do Jean, não da abertura.
  const junto = entradasDoChat([
    { em: '2026-11-06T15:23:44Z', event: 'texto', ator: 'jean', texto: 'Aviso do acompanhamento: pergunta.\n\n---\nA atividade X acabou de nascer, e você nasceu com ela.' },
    { em: '2026-11-06T15:23:45Z', event: 'turno-inicio', contexto: { tela: 'atividade' } },
    { em: '2026-11-06T15:25:06Z', event: 'texto', ator: 'claude', texto: 'Escolha a opção 1.' },
    { em: '2026-11-06T15:25:07Z', event: 'turno-fim', custoUsd: 0.555 }
  ], [])
  assert.equal(junto.find((e) => e.em === '2026-11-06T15:25:06Z')!.nivel, 1)
  assert.equal(junto.find((e) => e.id === 'chat-custo:2026-11-06T15:25:07Z')!.titulo, 'Chat respondeu (US$ 0,56)')
})

// 07/11 (6.3 da REIN): os seis turnos reais do chat, com a renovação no meio. O diário mostrava 0,55 / 1,45 / 1,56 / 0,24 / 0,42 / 0,87.
test('custo do chat: a diferença para o acumulado da sessão; recomeça na sessão nova e no processo reaberto', () => {
  const turno = (em: string, sessionId: string, custoUsd: number): EventoDoChat[] => [
    { em: `${em}:00Z`, event: 'turno-inicio' },
    { em: `${em}:01Z`, event: 'sessao', sessionId },
    { em: `${em}:02Z`, event: 'texto', ator: 'claude', texto: 'Recomendo aprovar.' },
    { em: `${em}:03Z`, event: 'turno-fim', custoUsd }
  ]
  const eventos: EventoDoChat[] = [
    { em: '2026-11-07T14:47:00Z', event: 'conversa-aberta' },
    ...turno('2026-11-07T14:58', 'd27b', 0.5483436),
    ...turno('2026-11-07T16:12', 'd27b', 1.4472214),
    ...turno('2026-11-07T16:13', 'd27b', 1.5595678),
    { em: '2026-11-07T16:14:00Z', event: 'sessao-renovada' },
    ...turno('2026-11-07T16:43', '85d5', 0.238558),
    ...turno('2026-11-07T17:19', '85d5', 0.4245858),
    ...turno('2026-11-07T18:28', '85d5', 0.866498),
    { em: '2026-11-07T19:00:00Z', event: 'conversa-aberta' },
    ...turno('2026-11-07T19:05', '85d5', 0.31)
  ]
  const custos = entradasDoChat(eventos, []).filter((e) => e.id.startsWith('chat-custo:')).map((e) => e.titulo.replace(/^Chat respondeu \(US\$ (.*)\)$/, '$1'))
  assert.deepEqual(custos, ['0,55', '0,90', '0,11', '0,24', '0,19', '0,44', '0,31'])
})

test('16/11: o conversa-aberta não zera o acumulado da sessão (SDK 0.3.277 em diante); log antigo e sessão nova seguem a regra de sempre', () => {
  const turno = (em: string, sessionId: string, custoUsd: number): EventoDoChat[] => [
    { em: `${em}:01Z`, event: 'sessao', sessionId },
    { em: `${em}:02Z`, event: 'texto', ator: 'claude', texto: 'Ok.' },
    { em: `${em}:03Z`, event: 'turno-fim', custoUsd }
  ]
  const custos = (eventos: EventoDoChat[]) => entradasDoChat(eventos, []).filter((e) => e.id.startsWith('chat-custo:')).map((e) => e.titulo.replace(/^Chat respondeu \(US\$ (.*)\)$/, '$1'))
  // Os totais 0,4135 e 0,5172 e a sessão eea8f92d são reais (chat de uma atividade de 16/11); o `conversa-aberta` no meio é montado.
  assert.deepEqual(custos([...turno('2026-11-16T10:00', 'eea8f92d', 0.4135), { em: '2026-11-16T10:30:00Z', event: 'conversa-aberta' }, ...turno('2026-11-16T10:31', 'eea8f92d', 0.5172)]), ['0,41', '0,10'])
  // Log antigo (a sessão retomada recomeçava do zero): o total vem menor que o acumulado e vale inteiro. Montado.
  assert.deepEqual(custos([...turno('2026-11-05T10:00', 'a1', 1.45), { em: '2026-11-05T10:30:00Z', event: 'conversa-aberta' }, ...turno('2026-11-05T10:31', 'a1', 0.3)]), ['1,45', '0,30'])
  // Sessão nova (outro sessionId) recomeça a conta, com ou sem reabertura. Montado.
  assert.deepEqual(custos([...turno('2026-11-16T10:00', 'eea8f92d', 0.4135), ...turno('2026-11-16T11:00', 'nova', 0.52)]), ['0,41', '0,52'])
})

test('lote A: o plano conta as fases e diz quem escreveu', () => {
  const md = '## Plano (10:19)\n\n1. [ ] **Domínio**\n   - x\n2. [ ] **Apresentação**\n3. [ ] **Porta**\n\n## Teste final\n\n## Plano — decisões técnicas (10:20)\n\n- a\n\n## Plano aprovado pelo Jean (10:26)\n'
  const c = cabecalhosDoPlano(md, '2026-11-06T10:59:00.000Z')
  assert.equal(c[0]!.em, '2026-11-06T10:19:00.000Z')
  const e = entradasDoPlano(c)
  assert.equal(e[0]!.titulo, 'Arquiteta escreveu o plano (3 fases)')
  assert.equal(e[1]!.titulo, 'Arquiteta mudou o plano: decisões técnicas')
  assert.equal(e[2]!.nivel, 3, 'a aprovação já entra pelo cartão respondido')
})

test('lote A: review com algo a corrigir não diz "passou"; a volta da fase diz o porquê; o fim espera o teste', () => {
  const ev = (seq: number, em: string, o: Record<string, unknown>) => ({ seq, em: `2026-11-06T${em}Z`, ...o })
  const eventos = [
    ev(1, '10:43:00', { event: 'ferramenta-inicio', ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 4 } }),
    ev(2, '10:50:20', { event: 'fase-fim', ator: 'executor', fase: 4, resultado: 'feito' }),
    ev(3, '10:50:26', { event: 'teste-da-fase', ator: 'techlead', numero: 4, comando: 'npm test', codigo: 0 }),
    ev(4, '10:52:16', { event: 'ferramenta-inicio', ator: 'techlead', nome: 'mcp__arquiteta__julgar_fase', input: { numero: 4, passou: false, veredito: 'testar.mjs tem comentário citando a plataforma' } }),
    ev(5, '10:52:20', { event: 'ferramenta-inicio', ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 4 } }),
    ev(6, '10:55:16', { event: 'fase-fim', ator: 'executor', fase: 4, resultado: 'feito' }),
    ev(7, '10:41:11', { event: 'review-veredito', ator: 'arquiteta', tipo: 'final', achados: { bloqueia: 0, corrige: 1, nit: 1 } })
  ]
  const linhas = linhasDe(eventos as never, new Map([[4, 'Correção do review']]))
  const r = entradasDasLinhas(linhas, new Map(), { agora: Date.parse('2026-11-06T10:55:30Z'), achadosDoReviewFinal: ['testar.mjs:2494 — casos de CLI que faltaram'] })
  const volta = r.find((e) => e.id.startsWith('fase-inicio:4:2'))!
  assert.match(volta.texto ?? '', /comentário citando a plataforma/)
  assert.ok(volta.redigir)
  // 06/11 (quarta atividade teste): o redator escreveu "O dev devolveu"; quem devolve é o techlead.
  assert.equal(volta.papel, 'techlead')
  assert.match(volta.texto ?? '', /^O techlead devolveu a fase 4 ao dev/)
  assert.equal(r.filter((e) => e.id.startsWith('fase-fim:4')).length, 1, 'o segundo fim (sem teste, há 14 s) espera')
  assert.match(r.find((e) => e.id.startsWith('fase-fim:4'))!.titulo, /o teste passou/)
  const review = r.find((e) => e.id.startsWith('review:'))!
  assert.equal(review.titulo, 'Review final pediu correção (1)')
  assert.ok(review.redigir && /casos de CLI/.test(review.texto ?? ''))
  const depois = entradasDasLinhas(linhas, new Map(), { agora: Date.parse('2026-11-06T10:57:00Z') })
  assert.equal(depois.filter((e) => e.id.startsWith('fase-fim:4')).length, 2, 'passado o minuto, entra sem o teste')
})

test('lote A: QA dispensada vira linha depois do review final', () => {
  const r = entradasDoDetalhe({ decisaoDaQa: { exigida: false, motivo: 'CLI sem tela' }, criterios: 10, reviewFinalEm: '2026-11-06T10:41:11Z' })
  assert.equal(r[0]!.titulo, 'QA dispensada: os testes provam os 10 critérios')
  assert.equal(entradasDoDetalhe({ decisaoDaQa: { exigida: false }, criterios: 10, reviewFinalEm: null }).length, 0, 'antes do review, nada')
})

// 06/11, segunda atividade teste (adiar): o que o diário errou ao vivo.
test('segunda atividade: fases ao mesmo tempo, volta depois da triagem, plano com notas antes das fases, retomado', () => {
  const ev = (seq: number, em: string, o: Record<string, unknown>) => ({ seq, em: `2026-11-06T${em}Z`, ...o })
  const exec = (n: number) => ({ event: 'ferramenta-inicio', ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: n } })
  const eventos = [
    ev(1, '16:14:51', exec(3)),
    ev(2, '16:14:52', exec(4)),
    ev(3, '16:16:29', { event: 'fase-fim', ator: 'executor', fase: 3, resultado: 'feito' }),
    ev(4, '16:16:37', { event: 'teste-da-fase', ator: 'techlead', numero: 3, codigo: 0 }),
    ev(5, '16:18:00', { event: 'fase-fim', ator: 'executor', fase: 4, resultado: 'feito' }),
    ev(6, '16:18:06', { event: 'teste-da-fase', ator: 'techlead', numero: 4, codigo: 0 }),
    ev(7, '16:19:13', { event: 'ferramenta-inicio', ator: 'techlead', nome: 'mcp__arquiteta__julgar_fase', input: { numero: 3, passou: false, veredito: 'a trava viu o código da fase 4' } }),
    ev(8, '16:23:50', { event: 'ferramenta-inicio', ator: 'techlead', nome: 'mcp__arquiteta__pedir_triagem', input: { fase: 3, motivo: 'travado' } }),
    ev(9, '16:32:41', { event: 'ferramenta-inicio', ator: 'arquiteta', nome: 'mcp__arquiteta__responder_triagem', input: { decisao: 'jean', texto: 'o Jean deu a fase 3 por ok' } }),
    ev(10, '16:33:21', exec(3))
  ]
  const r = entradasDasLinhas(linhasDe(eventos as never, new Map([[3, 'Comentário'], [4, 'Provas']])))
  const fins = r.filter((e) => e.id.startsWith('fase-fim:'))
  assert.deepEqual(fins.map((e) => e.fase), [3, 4], 'cada fim com a sua fase, e os dois entram')
  assert.ok(fins.every((e) => /o teste passou/.test(e.titulo)), JSON.stringify(fins.map((e) => e.titulo)))
  assert.match(r.find((e) => e.id.startsWith('fase-inicio:3:2'))!.texto ?? '', /Decisão da triagem: o Jean deu a fase 3 por ok/)

  const md = '## Plano — respostas às perguntas (15:42)\n\nP1\n\n## Plano — decisões técnicas (15:42)\n\n- a\n\n## Plano (15:43)\n\n1. [ ] **Domínio**\n2. [ ] **CLI**\n'
  const p = entradasDoPlano(cabecalhosDoPlano(md, '2026-11-06T16:00:00.000Z'))
  assert.deepEqual(
    p.map((e) => e.titulo),
    ['Arquiteta anotou no plano: respostas às perguntas', 'Arquiteta anotou no plano: decisões técnicas', 'Arquiteta escreveu o plano (2 fases)']
  )
  const ret = entradasDasLinhas(linhasDe([ev(1, '16:32:42', { event: 'agente', papel: 'techlead', motivo: 'retomada' })] as never))
  assert.ok(ret.every((e) => !/retomada:/.test(e.titulo) || /Arquiteta|PO|QA/.test(e.titulo)), JSON.stringify(ret.map((e) => e.titulo)))
})

test('o teste decidido sem frase do redator: título legível, sem arquivo nem entidade', () => {
  const r = entradasDasLinhas(linhasDe([{ seq: 1, em: '2026-11-06T16:01:46Z', event: 'teste-decidido', ator: 'techlead', numero: 2, arquivo: 'testar.mjs', caso: 'CLI: adiar imprime "prazo de &lt;titulo&gt;"' }] as never))
  const t = r.find((e) => e.titulo.startsWith('Techlead decidiu o teste da fase 2'))
  assert.ok(t && !/testar\.mjs|&lt;/.test(t.titulo) && /<titulo>/.test(t.titulo), JSON.stringify(r.map((e) => e.titulo)))
})

// 15/11 (rodada 2 da REIN): o título da QA dizia "9 de 9 critérios provados" numa rodada com 4 sem prova.
test('o título da QA conta os critérios sem prova e diz que o número é desta rodada', () => {
  const c = (id: string, resultado: string) => ({ id, resultado })
  const qa = (rodada: number, veredito: string, criterios: unknown[]) => ({ rodada, em: '2026-11-15T17:18:57Z', veredito, criterios, notas: [], provados: criterios.filter((x) => (x as { resultado: string }).resultado === 'passou').length, total: criterios.length })
  const titulo = (q: unknown) => entradasDoDetalhe({ qa: q as never })[0]!.titulo
  const nove = ['C1', 'C2', 'C4', 'C5', 'C8', 'C9', 'C10', 'C11', 'C12'].map((id) => c(id, 'passou'))
  const sem = ['C6', 'C7', 'C13', 'C14'].map((id) => c(id, 'nao-provado'))
  assert.equal(titulo(qa(5, 'reprovado', [...nove, ...sem])), 'QA não provou tudo (rodada 5): 9 de 13 provados nesta rodada, 4 sem prova')
  assert.equal(titulo(qa(5, 'reprovado', [...nove, c('C6', 'falhou'), ...sem])), 'QA reprovou (rodada 5): 1 de 14 critério falhou, 4 sem prova')
  assert.equal(titulo(qa(2, 'aprovado', nove)), 'QA aprovou (rodada 2): 9 de 9 critérios provados')
  const texto = entradasDoDetalhe({ qa: qa(5, 'reprovado', [c('C6', 'nao-provado')]) as never })[0]!.texto
  assert.match(texto ?? '', /C6: SEM PROVA/)
})

test('qaDe: o critério nao-provado fica na lista e no total (não some)', async () => {
  const { qaDe } = await import('../compartilhado/agentes.ts')
  const q = qaDe({ rodada: 5, veredito: 'reprovado', criterios: [{ id: 'C1', resultado: 'passou' }, { id: 'C6', resultado: 'nao-provado' }] })
  assert.deepEqual([q?.provados, q?.total], [1, 2])
})

test('o PLAN.md com a mesma revisão gravada duas vezes dá uma linha só no diário', () => {
  const c = [
    { titulo: 'Plano (12:51)', em: '2026-11-15T15:51:00.000Z', fases: 4 },
    { titulo: 'Plano — revisão (12:51)', em: '2026-11-15T15:51:00.000Z', fases: 4 },
    { titulo: 'Plano — revisão (12:51)', em: '2026-11-15T15:51:00.000Z', fases: 4 },
    { titulo: 'Plano aprovado pelo Jean (12:52)', em: '2026-11-15T15:52:00.000Z' }
  ]
  const titulos = entradasDoPlano(c).map((e) => e.titulo)
  assert.equal(titulos.filter((t) => /mudou o plano: revisão/.test(t)).length, 1, JSON.stringify(titulos))
  assert.equal(new Set(entradasDoPlano(c).map((e) => e.id)).size, titulos.length)
})

// 15/11 (rodada 4 da REIN): o agente de documentação da base da verdade escreve pelo caminho do `documentar`, e o diário dizia
// "A Arquiteta documentou". O `documentacao-da-verdade` vem 9 s depois do `documentacao-feita` (mesmos arquivos).
test('documentação: o agente de documentação escreveu quando há o evento dele, a origem no atividade.json, ou nenhum dos dois (a Arquiteta)', () => {
  const ev = (seq: number, event: string, hora: string, campos: object = {}) => ({ seq, event, em: `2026-11-15T21:${hora}.000Z`, ...campos })
  const feita = ev(1, 'documentacao-feita', '59:37', { ator: 'arquiteta', id: 'd-1', arquivos: ['docs/integracoes/ctrle-legado-api.md'], custoUsd: 0.21 })
  const verdade = ev(2, 'documentacao-da-verdade', '59:46', { ator: 'arquiteta', slug: 'x', itens: ['docs/integracoes/ctrle-legado-api.md'], escritos: ['docs/integracoes/ctrle-legado-api.md'], commit: 'b780a3a', reaproveitado: false, falha: null })
  const titulos = (eventos: object[], opcoes = {}) => entradasDasLinhas(linhasDe(eventos as never), new Map(), opcoes).map((e) => [e.papel, e.titulo])
  const doAgente = [['documentador', 'O agente de documentação escreveu a base da verdade: docs/integracoes/ctrle-legado-api.md']]
  assert.deepEqual(titulos([feita, verdade]), doAgente, 'o evento do agente depois do documentar')
  assert.deepEqual(titulos([verdade, { ...feita, seq: 3 }]), doAgente, 'ou antes')
  // Arquivos diferentes, mas colados no tempo: a mesma janela de segundos.
  assert.deepEqual(titulos([feita, { ...verdade, itens: ['outro.md'], escritos: ['outro.md'] }]), doAgente, 'a janela de segundos basta')
  // A origem do atividade.json vale sem o evento.
  assert.deepEqual(titulos([feita], { documentacoesDoAgente: ['d-1'] }), doAgente)
  // O `documentar` da própria Arquiteta, sem o agente: segue como dela (o diário a marca como marco da Arquiteta).
  const sozinha = entradasDasLinhas(linhasDe([feita] as never), new Map(), {})
  assert.equal(sozinha.length, 1)
  assert.equal(sozinha[0]!.papel, 'arquiteta')
  assert.match(sozinha[0]!.titulo, /^Documentou d-1/)
  // A janela de espera: o `documentacao-feita` recém-chegado e sem sinal ainda não entra (o evento do agente vem segundos depois).
  const agora = Date.parse('2026-11-15T21:59:45.000Z')
  assert.equal(entradasDasLinhas(linhasDe([feita] as never), new Map(), { agora }).length, 0, 'espera o evento do agente')
  assert.equal(entradasDasLinhas(linhasDe([feita] as never), new Map(), { agora: agora + 60_000 }).length, 1, 'passada a espera, é da Arquiteta')
  assert.ok(haFimEsperandoTeste(linhasDe([feita] as never), agora), 'o tique volta a olhar')
})

// 21/11 (B4): cartão com conferência pedida não é "para você" enquanto o chat confere, nem quando o chat o devolve.
test('entradasDasLinhas: o cartão em conferência é "na conferência"; "para você" só quando chega ao dono', () => {
  const cartao = (extra: Record<string, unknown> = {}) => ({ seq: 1, em: '2026-11-21T11:31:13Z', event: 'pergunta', id: 'c1', tipo: 'gate-plano', texto: 'o plano', spec: { texto: 'a spec' }, ...extra })
  const titulos = (eventos: any[], retido?: boolean) => entradasDasLinhas(linhasDe(eventos, new Map()), new Map(), retido === undefined ? {} : { cartaoRetido: () => retido }).filter((e) => e.fonte === 'cartao').map((e) => `${e.id} | ${e.titulo}`)
  const devolucao = { seq: 2, em: '2026-11-21T11:32:40Z', event: 'resposta', id: 'c1', tipo: 'gate-plano', aprovado: false, respondidoPor: 'chat', texto: '1. falta C3' }

  assert.deepEqual(titulos([cartao({ conferencia: 'pedir' })], true), ['conferencia:c1 | Cartão na conferência do chat (SPEC e plano)'])
  // A conferência acabou sem devolver: o cartão é do dono, uma vez (o fato da conferência já foi gravado no tique anterior).
  assert.deepEqual(titulos([cartao({ conferencia: 'pedir' })], false), ['pergunta:c1 | Cartão para você: pede o seu ok (SPEC e plano)'])
  // O chat devolveu: nunca "para você", mesmo com a ponte já tendo tirado o cartão.
  assert.deepEqual(titulos([cartao({ conferencia: 'pedir' }), devolucao], false), ['conferencia:c1 | Cartão na conferência do chat (SPEC e plano)'])
  // Sem conferência, ou sem a função (leitura de arquivo pronto): como sempre.
  assert.deepEqual(titulos([cartao()], true), ['pergunta:c1 | Cartão para você: pede o seu ok (SPEC e plano)'])
  assert.deepEqual(titulos([cartao({ conferencia: 'pedir' })]), ['pergunta:c1 | Cartão para você: pede o seu ok (SPEC e plano)'])
})

test('o diário: a resposta por prazo é da Arquiteta e não diz "Você respondeu"', () => {
  const r = entradasDasLinhas(linhasDe([{ seq: 0, event: 'pergunta', id: 'p1', tipo: 'pergunta', texto: 'Qual?', em: '2026-12-14T10:00:00.000Z' }, { seq: 1, event: 'resposta', id: 'p1', tipo: 'pergunta', texto: 'O prazo de 15 min venceu sem resposta do Jean: a Arquiteta segue a recomendação ("Opção A"). Não é resposta dele.', aprovado: false, respondidoPor: 'prazo', em: '2026-12-14T10:15:00.000Z' }] as never))
  const e = r.find((x) => x.id === 'resposta:p1')!
  assert.equal(e.papel, 'arquiteta')
  assert.equal(e.titulo, 'O prazo venceu sem o Jean: a Arquiteta seguiu a recomendação (Opção A)')
})
