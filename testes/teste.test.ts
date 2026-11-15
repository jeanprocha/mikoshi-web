// O modo teste (G30): a marca no atividade.json, o pedido de uma rodada, as referências, a régua e o que a Frequência faz com o dublê.

import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { linhasDe, placarDe, reguaDoAviso } from '../compartilhado/linhas.ts'
import { atorDaLinha, descricaoDaLinha } from '../compartilhado/pernas.ts'
import { COLUNAS, destaquesDe } from '../compartilhado/regua.ts'
import { ultimaRespostaDoJean } from '../compartilhado/repeticao.ts'
import { ateMinimoDe, cartaoDoVigia, etapasCompativeis, pedidoDeTesteDe, type RodadaDaRegua, seloDoTeste, testeDe } from '../compartilhado/teste.ts'
import { lerConfig, pastaDaRegua, pastaDasReferencias } from '../servidor/config.ts'
import { criarServidor } from '../servidor/http.ts'
import { lerHistorico } from '../servidor/historico.ts'
import { juizDe, listarReferencias, medidasDe } from '../servidor/teste.ts'
import { DEMO, EM_TESTE, EM_TRIAGEM, esperar, raizTemporaria, REFERENCIA, subirServidor } from './apoio.ts'

// ------------------------------------------------------------------ a marca `teste`

test('testeDe: a marca do atividade.json, com padrões para o que falta e null para o que não é teste', () => {
  const t = testeDe({ referencia: 'rein-pendencia-na-os', rodada: 3, desde: 'plano-aprovado', ate: 'qa', ritmoDoDubleMs: 20000, regua: '~/regua/rein-pendencia-na-os/rodada-3' })
  assert.deepEqual(t, { referencia: 'rein-pendencia-na-os', rodada: 3, desde: 'plano-aprovado', ate: 'qa', ritmoDoDubleMs: 20000, regua: '~/regua/rein-pendencia-na-os/rodada-3', paradoEm: null, semMerge: false })
  // Etapa que não existe cai no padrão: a rodada inteira.
  const padrao = testeDe({ referencia: 'x', desde: 'sei-la', ate: 7, rodada: 0, ritmoDoDubleMs: -5 })!
  assert.deepEqual([padrao.desde, padrao.ate, padrao.rodada, padrao.ritmoDoDubleMs], ['inicio', 'merge', null, null])
  // Sem referência válida não é rodada de teste (e o arquivo torto não derruba nada).
  for (const cru of [undefined, null, 'teste', [], {}, { referencia: '' }, { referencia: '../x' }, { referencia: 'a b' }]) assert.equal(testeDe(cru), null, JSON.stringify(cru))
})

test('testeDe: merge "nao-feito-teste" e o paradoEm marcam a rodada fechada sem merge', () => {
  const t = testeDe({ referencia: 'x', paradoEm: 'merge' }, 'nao-feito-teste')!
  assert.equal(t.semMerge, true)
  assert.equal(t.paradoEm, 'merge')
  assert.equal(testeDe({ referencia: 'x' }, 'feito')!.semMerge, false)
})

test('selo: "TESTE · rodada N · até <etapa>", sem rodada enquanto a ponte não a numerou', () => {
  assert.equal(seloDoTeste({ rodada: 2, ate: 'merge' }), 'TESTE · rodada 2 · até merge')
  assert.equal(seloDoTeste({ rodada: null, ate: 'qa' }), 'TESTE · até qa')
})

test('etapas: a parada precisa caber depois da partida', () => {
  assert.equal(ateMinimoDe('inicio'), 'spec')
  assert.equal(ateMinimoDe('qa-aprovada'), 'fechamento')
  assert.equal(etapasCompativeis('inicio', 'spec'), true)
  assert.equal(etapasCompativeis('spec-aprovada', 'spec'), false)
  assert.equal(etapasCompativeis('execucao-fechada', 'qa'), true)
  assert.equal(etapasCompativeis('qa-aprovada', 'qa'), false)
})

test('pedidoDeTesteDe: padrões (início, merge, 20 s) e recusas com a mensagem pronta', () => {
  const ok = pedidoDeTesteDe({ referencia: 'rein-pendencia-na-os' })
  assert.deepEqual(ok, { ok: true, teste: { referencia: 'rein-pendencia-na-os', desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 20000 } })
  const cheio = pedidoDeTesteDe({ referencia: 'r', desde: 'plano-aprovado', ate: 'qa', ritmoDoDubleMs: 5000.4 })
  assert.deepEqual(cheio, { ok: true, teste: { referencia: 'r', desde: 'plano-aprovado', ate: 'qa', ritmoDoDubleMs: 5000 } })
  for (const cru of [null, 'x', { referencia: '../x' }, { referencia: 'r', desde: 'meio' }, { referencia: 'r', ate: 'fim' }, { referencia: 'r', desde: 'qa-aprovada', ate: 'plano' }, { referencia: 'r', ritmoDoDubleMs: -1 }, { referencia: 'r', ritmoDoDubleMs: 'rapido' }, { referencia: 'r', ritmoDoDubleMs: 600_001 }]) {
    const r = pedidoDeTesteDe(cru)
    assert.equal(r.ok, false, JSON.stringify(cru))
    assert.ok(!r.ok && r.mensagem.length > 10)
  }
})

// ------------------------------------------------------------------ onde ficam as pastas

test('config: referências e régua pelas variáveis MIKOSHI_REFERENCIAS e MIKOSHI_REGUA; sem elas, mikoshi-ponte/referencias e regua na raiz', () => {
  const sem = lerConfig({ MIKOSHI_RAIZ: resolve('/tmp/casa') })
  assert.equal(pastaDasReferencias(sem), join(resolve('/tmp/casa'), 'mikoshi-ponte', 'referencias'))
  assert.equal(pastaDaRegua(sem), join(resolve('/tmp/casa'), 'regua'))
  const com = lerConfig({ MIKOSHI_RAIZ: resolve('/tmp/casa'), MIKOSHI_REFERENCIAS: 'fixtures/referencias', MIKOSHI_REGUA: 'fixtures/regua' })
  assert.equal(pastaDasReferencias(com), resolve('fixtures/referencias'))
  assert.equal(pastaDaRegua(com), resolve('fixtures/regua'))
})

// ------------------------------------------------------------------ a atividade de teste na lista e no detalhe

test('a viva vps-teste é uma rodada de teste; as outras atividades não têm a marca', async () => {
  const base = await subirServidor(raizTemporaria())
  const lista = (await (await fetch(`${base}/api/atividades`)).json()) as { emCurso: any[]; backlog: any[] }
  const marcadas = [...lista.emCurso, ...lista.backlog].filter((a) => a.teste)
  assert.deepEqual(marcadas.map((a) => a.slug), [EM_TESTE])
  assert.deepEqual(marcadas[0].teste, { referencia: REFERENCIA, rodada: 1, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 20000, regua: '~/regua/rein-pendencia-na-os/rodada-1', paradoEm: null, semMerge: false })
  const d = (await (await fetch(`${base}/api/atividades/${EM_TESTE}`)).json()) as any
  assert.equal(d.resumo.teste.rodada, 1)
  assert.equal(((await (await fetch(`${base}/api/atividades/${DEMO}`)).json()) as any).resumo.teste, undefined)
})

test('a rodada fechada sem merge: merge "nao-feito-teste" vira semMerge no resumo', async () => {
  const raiz = raizTemporaria()
  const arq = join(raiz, 'atividades', EM_TRIAGEM, 'atividade.json')
  const a = JSON.parse(readFileSync(arq, 'utf8'))
  writeFileSync(arq, JSON.stringify({ ...a, estado: 'concluida', merge: 'nao-feito-teste', teste: { ...a.teste, paradoEm: 'merge' } }))
  const base = await subirServidor(raiz)
  const d = (await (await fetch(`${base}/api/atividades/${EM_TRIAGEM}`)).json()) as any
  assert.equal(d.resumo.teste.semMerge, true)
  assert.equal(d.resumo.teste.paradoEm, 'merge')
})

// ------------------------------------------------------------------ o dublê na Frequência

test('Frequência: a resposta do dublê, a cópia do cartão e o marco DUBLÊ', () => {
  const h = lerHistorico(raizTemporaria(), EM_TRIAGEM, 0, 100000)!
  const ls = linhasDe(h.eventos)
  const resposta = ls.find((l) => l.tipo === 'resposta')
  assert.ok(resposta?.tipo === 'resposta' && resposta.respondidoPor === 'duble' && resposta.perguntaId === 'sim-t1')
  const gate = ls.find((l) => l.tipo === 'gate' && l.perguntaId === 'sim-t2')
  assert.ok(gate?.tipo === 'gate' && gate.respondidoPor === 'duble' && gate.aprovado && gate.alvo === 'plano')
  const cartao = ls.find((l) => l.tipo === 'pergunta' && l.perguntaId === 'sim-t1')
  assert.ok(cartao?.tipo === 'pergunta' && cartao.dubleEm === resposta.em, 'a cópia do cartão diz a hora em que o dublê respondeu')
  const marcos = ls.filter((l) => l.tipo === 'duble')
  assert.deepEqual(marcos.map((m) => m.tipo === 'duble' && [m.cartao, m.decisao]), [['pergunta', 'recomendada'], ['gate-plano', 'aprovado']])
  assert.equal(atorDaLinha(marcos[0]!, 'arquiteta'), 'jean')
  assert.equal(descricaoDaLinha(marcos[1]!), 'dublê: gate-plano · aprovado')
  assert.match(descricaoDaLinha(gate), /o dublê aprovou/)
})

test('o Jean de verdade segue sem dublê: respondidoPor ausente é null e dubleEm fica vazio', () => {
  const ls = linhasDe([
    { seq: 0, event: 'pergunta', id: 'p1', tipo: 'pergunta', texto: 'Qual?', em: '2026-10-28T10:00:00.000Z' },
    { seq: 1, event: 'resposta', id: 'p1', tipo: 'pergunta', texto: 'Esta.', em: '2026-10-28T10:00:05.000Z' }
  ])
  assert.ok(ls[0]?.tipo === 'pergunta' && ls[0].dubleEm === null)
  assert.ok(ls[1]?.tipo === 'resposta' && ls[1].respondidoPor === null)
})

test('a resposta do dublê não conta como "a sua última resposta" para o aviso de repetição', () => {
  const ls = linhasDe([
    { seq: 0, event: 'pergunta', id: 'p1', tipo: 'pergunta', texto: 'Qual?', em: '2026-10-28T10:00:00.000Z' },
    { seq: 1, event: 'resposta', id: 'p1', tipo: 'pergunta', texto: 'Sem espaço no meio da etiqueta, sempre.', em: '2026-10-28T10:00:05.000Z' },
    { seq: 2, event: 'pergunta', id: 'p2', tipo: 'pergunta', texto: 'E agora?', em: '2026-10-28T10:01:00.000Z' },
    { seq: 3, event: 'resposta', id: 'p2', tipo: 'pergunta', texto: 'Texto do dublê que o Jean não escreveu.', respondidoPor: 'duble', em: '2026-10-28T10:01:20.000Z' }
  ])
  assert.equal(ultimaRespostaDoJean(ls)?.texto, 'Sem espaço no meio da etiqueta, sempre.')
})

test('aviso rodada-de-teste: o placar e a régua levam à página; placar e régua tortos não derrubam a linha', () => {
  const [l] = linhasDe([{ seq: 0, event: 'aviso', tipo: 'rodada-de-teste', placar: { ok: 40, total: 57, texto: '40 de 57' }, regua: '/home/jean/regua/rein-pendencia-na-os/rodada-2', em: '2026-10-28T10:00:00.000Z' }])
  assert.deepEqual(l, { id: '0', seq: 0, em: '2026-10-28T10:00:00.000Z', tipo: 'rodada-de-teste', fase: null, placar: { ok: 40, total: 57 }, regua: '/home/jean/regua/rein-pendencia-na-os/rodada-2', referencia: 'rein-pendencia-na-os', rodada: 2 })
  assert.equal(descricaoDaLinha(l!), 'rodada de teste medida: 40 de 57')
  const [torta] = linhasDe([{ seq: 1, event: 'aviso', tipo: 'rodada-de-teste', placar: 'muito bom', regua: 42 }])
  assert.ok(torta?.tipo === 'rodada-de-teste' && torta.placar === null && torta.regua === null && torta.referencia === null && torta.rodada === null)
  assert.equal(atorDaLinha(l!, 'arquiteta'), 'arquiteta')
})

test('placarDe e reguaDoAviso leem as formas que a ponte pode mandar', () => {
  assert.deepEqual(placarDe('40 de 57'), { ok: 40, total: 57 })
  assert.deepEqual(placarDe('40/57'), { ok: 40, total: 57 })
  assert.deepEqual(placarDe({ ok: 3, total: 4 }), { ok: 3, total: 4 })
  assert.deepEqual(placarDe({ texto: '3 de 4' }), { ok: 3, total: 4 })
  assert.equal(placarDe({ ok: 'x' }), null)
  assert.equal(placarDe(null), null)
  assert.deepEqual(reguaDoAviso('~/regua/rein-pendencia-na-os/rodada-3/'), { referencia: 'rein-pendencia-na-os', rodada: 3 })
  assert.deepEqual(reguaDoAviso('rein-pendencia-na-os'), { referencia: 'rein-pendencia-na-os', rodada: null })
  assert.deepEqual(reguaDoAviso('C:\\Users\\jean\\regua\\ref\\rodada-12'), { referencia: 'ref', rodada: 12 })
  assert.deepEqual(reguaDoAviso('~/regua'), { referencia: null, rodada: null })
  assert.deepEqual(reguaDoAviso(''), { referencia: null, rodada: null })
})

// ------------------------------------------------------------------ as referências

test('GET /api/referencias: as referências com o pedido.md e o tamanho do gabarito', async () => {
  const base = await subirServidor(raizTemporaria())
  const r = await fetch(`${base}/api/referencias`)
  assert.equal(r.status, 200)
  const lista = (await r.json()) as any[]
  assert.deepEqual(lista.map((x) => x.id), [REFERENCIA])
  assert.match(lista[0].pedido, /^Na tela da OS do C7, mostre o número da pendência/)
  assert.equal(lista[0].conferencias, 57)
})

test('referências: pasta sem pedido.md, nome fora do padrão e pasta que não existe ficam de fora', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mikoshi-ref-'))
  after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'sem-pedido'))
  mkdirSync(join(dir, 'so-pedido'))
  writeFileSync(join(dir, 'so-pedido', 'pedido.md'), 'Faça isto.\n')
  mkdirSync(join(dir, '.escondida'))
  writeFileSync(join(dir, '.escondida', 'pedido.md'), 'não')
  mkdirSync(join(dir, 'torta'))
  writeFileSync(join(dir, 'torta', 'pedido.md'), 'Texto.')
  writeFileSync(join(dir, 'torta', 'gabarito.json'), '{ isto não é json')
  assert.deepEqual(listarReferencias(dir).map((r) => [r.id, r.conferencias]), [['so-pedido', null], ['torta', null]])
  assert.deepEqual(listarReferencias(join(dir, 'nao-existe')), [])
})

// ------------------------------------------------------------------ a régua

test('GET /api/regua: as referências com rodada e a última de cada uma', async () => {
  const base = await subirServidor(raizTemporaria())
  const lista = (await (await fetch(`${base}/api/regua`)).json()) as any[]
  assert.equal(lista.length, 1)
  assert.equal(lista[0].referencia, REFERENCIA)
  assert.equal(lista[0].rodadas, 2)
  assert.equal(lista[0].ultima.n, 2)
  assert.deepEqual(lista[0].ultima.medidas.placar, { ok: 49, total: 57 })
})

test('GET /api/regua/<referencia>: o REGUA.md e as rodadas, lado a lado, com as medidas do medicao.json e a nota do juiz', async () => {
  const base = await subirServidor(raizTemporaria())
  const r = (await (await fetch(`${base}/api/regua/${REFERENCIA}`)).json()) as any
  assert.match(r.reguaMd, /^# Régua — rein-pendencia-na-os/)
  assert.deepEqual(r.rodadas.map((x: any) => x.n), [1, 2])
  const [um, dois] = r.rodadas
  assert.equal(um.medidas.duracaoSemEsperaMs, 4_104_000)
  assert.equal(um.medidas.custoUsd, 19.42)
  assert.equal(um.medidas.conducaoPct, 31.5)
  assert.equal(um.medidas.cartoes, 11)
  assert.equal(um.medidas.observacoes, 16, 'a soma dos momentos')
  assert.equal(um.medidas.observacoesPorMomento['arquiteta/plano'], 7)
  assert.equal(um.medidas.fases, 7)
  assert.equal(um.medidas.fasesAcrescentadas, 1)
  assert.deepEqual([um.medidas.qaRodadas, um.medidas.qaProvados, um.medidas.qaTotal], [2, 5, 6])
  assert.deepEqual([um.medidas.reviews, um.medidas.reviewsParciais], [2, 6])
  assert.deepEqual(um.medidas.placar, { ok: 40, total: 57 })
  assert.equal(um.medidas.conferencias.length, 57)
  assert.equal(um.medidas.conferencias.filter((c: any) => !c.ok).length, 17)
  assert.equal(um.juiz.nota, 6.2)
  assert.deepEqual(um.juiz.naoCumpridos, ['TL-2', 'TL-6', 'QA-2'])
  assert.equal(dois.juiz.nota, 8)
  assert.deepEqual(um.documentos, ['MEDICAO.md', 'JUIZ.md'])
  assert.deepEqual(um.instantaneos, ['plano-aprovado', 'spec-aprovada'])
  assert.match(um.em, /^20\d\d-/)
})

test('régua: referência que não existe, nome fora do padrão e caminho para fora dão 404', async () => {
  const base = await subirServidor(raizTemporaria())
  for (const p of ['/api/regua/nao-existe', '/api/regua/..%2Fx', `/api/regua/${REFERENCIA}/rodada-1/medicao.json`, `/api/regua/${REFERENCIA}/rodada-1/..%2Fmedicao.json`, `/api/regua/${REFERENCIA}/rodada-9/MEDICAO.md`, `/api/regua/${REFERENCIA}/rodada-1/instantaneos`, '/api/regua/.git'])
    assert.equal((await fetch(base + p)).status, 404, p)
})

test('o leitor: MEDICAO.md e JUIZ.md de uma rodada', async () => {
  const base = await subirServidor(raizTemporaria())
  const med = (await (await fetch(`${base}/api/regua/${REFERENCIA}/rodada-2/MEDICAO.md`)).json()) as any
  assert.equal(med.nome, 'MEDICAO.md')
  assert.match(med.conteudo, /placar do gabarito: 49 de 57/)
  assert.equal(med.cortado, false)
  const juiz = (await (await fetch(`${base}/api/regua/${REFERENCIA}/rodada-1/JUIZ.md`)).json()) as any
  assert.match(juiz.conteudo, /^# Juiz da rodada 1/)
})

test('régua: medicao.json torto ou sem cabecalho vira rodada sem medição, e o resto da régua segue', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mikoshi-regua-'))
  after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(resolve('fixtures/regua'), dir, { recursive: true })
  const ref = join(dir, REFERENCIA)
  writeFileSync(join(ref, 'rodada-1', 'medicao.json'), '{ cortado')
  writeFileSync(join(ref, 'rodada-2', 'juiz.json'), '[]')
  mkdirSync(join(ref, 'rodada-3'))
  mkdirSync(join(ref, 'rodada-x'))
  const base = await subirServidor(raizTemporaria(), { regua: dir })
  const r = (await (await fetch(`${base}/api/regua/${REFERENCIA}`)).json()) as any
  assert.deepEqual(r.rodadas.map((x: any) => x.n), [1, 2, 3], 'rodada-x não é rodada')
  assert.equal(r.rodadas[0].medidas, null)
  assert.ok(r.rodadas[0].em, 'o arquivo existe, então tem data, mesmo torto')
  assert.ok(r.rodadas[1].medidas)
  assert.equal(r.rodadas[1].juiz, null)
  assert.deepEqual(r.rodadas[2], { n: 3, em: null, medidas: null, juiz: null, documentos: [], instantaneos: [] })
})

test('régua vazia: sem a pasta, a lista é vazia e a referência é 404', async () => {
  const base = await subirServidor(raizTemporaria(), { regua: join(tmpdir(), 'mikoshi-regua-que-nao-existe') })
  assert.deepEqual(await (await fetch(`${base}/api/regua`)).json(), [])
  assert.equal((await fetch(`${base}/api/regua/${REFERENCIA}`)).status, 404)
})

test('medidasDe e juizDe: leitura cuidadosa do que outro programa escreve', () => {
  assert.equal(medidasDe(null), null)
  assert.equal(medidasDe({ cabecalho: 'x' }), null)
  assert.equal(medidasDe({ eventos: 3 }), null)
  const vazio = medidasDe({ cabecalho: {} })!
  assert.equal(vazio.custoUsd, null)
  assert.equal(vazio.placar, null)
  assert.deepEqual(vazio.conferencias, [])
  const m = medidasDe({ cabecalho: { custo: { totalUsd: 'caro' }, observacoes: { porMomento: { 'a/b': 2, x: 'muitas' } } }, gabarito: { placar: { ok: 1 }, conferencias: [{ id: 'A', ok: true, veio: { a: 1 } }, { ok: true }, 7] } })!
  assert.equal(m.custoUsd, null)
  assert.deepEqual(m.observacoesPorMomento, { 'a/b': 2 })
  assert.equal(m.observacoes, 2)
  assert.equal(m.placar, null)
  assert.deepEqual(m.conferencias, [{ id: 'A', ok: true, veio: '{"a":1}', texto: '' }])
  assert.equal(juizDe(null), null)
  assert.equal(juizDe({}), null)
  assert.equal(juizDe({ nota: 7.5 })!.nota, 7.5)
  assert.equal(juizDe({ nota: 5, mediaAgentes: 8 })!.nota, 8, 'a média dos agentes vale mais que a das dimensões')
  assert.deepEqual(juizDe({ agentes: { po: { nota: 9 }, qa: null, tl: { nota: 'x' } } })!.agentes, { po: 9, qa: null, tl: null })
})

// ------------------------------------------------------------------ melhor e pior de cada coluna

const rodada = (n: number, medidas: Partial<NonNullable<RodadaDaRegua['medidas']>> | null, juiz: number | null = null): RodadaDaRegua => ({
  n,
  em: null,
  medidas: medidas && ({ duracaoSemEsperaMs: null, custoUsd: null, conducaoPct: null, cartoes: null, observacoes: null, observacoesPorMomento: {}, fases: null, fasesAcrescentadas: null, tentativas: null, qaRodadas: null, qaProvados: null, qaTotal: null, reviews: null, reviewsParciais: null, placar: null, conferencias: [], ...medidas } as NonNullable<RodadaDaRegua['medidas']>),
  juiz: juiz === null ? null : { nota: juiz, agentes: {}, naoCumpridos: [], resumo: '' },
  documentos: [],
  instantaneos: []
})

test('destaques: menos é melhor no tempo e no custo, mais é melhor no placar e no juiz', () => {
  const d = destaquesDe([
    rodada(1, { duracaoSemEsperaMs: 4_000_000, custoUsd: 19, placar: { ok: 40, total: 57 } }, 6),
    rodada(2, { duracaoSemEsperaMs: 3_000_000, custoUsd: 16, placar: { ok: 49, total: 57 } }, 8),
    rodada(3, { duracaoSemEsperaMs: 5_000_000, custoUsd: 16, placar: { ok: 30, total: 57 } }, 7)
  ])
  assert.deepEqual([[...d.min!.melhor], [...d.min!.pior]], [[2], [3]])
  assert.deepEqual([[...d.custo!.melhor], [...d.custo!.pior]], [[2, 3], [1]], 'empate no melhor marca os dois')
  assert.deepEqual([[...d.placar!.melhor], [...d.placar!.pior]], [[2], [3]])
  assert.deepEqual([[...d.juiz!.melhor], [...d.juiz!.pior]], [[2], [1]])
})

test('destaques: uma rodada só, valores iguais, rodada sem medição e a coluna Fases não destacam nada', () => {
  const sozinha = destaquesDe([rodada(1, { custoUsd: 10, fases: 5 })])
  assert.ok(COLUNAS.every((c) => sozinha[c.id]!.melhor.size === 0 && sozinha[c.id]!.pior.size === 0))
  const iguais = destaquesDe([rodada(1, { custoUsd: 10 }), rodada(2, { custoUsd: 10 })])
  assert.equal(iguais.custo!.melhor.size, 0)
  const semMedicao = destaquesDe([rodada(1, null), rodada(2, { custoUsd: 10 }), rodada(3, { custoUsd: 12 })])
  assert.deepEqual([[...semMedicao.custo!.melhor], [...semMedicao.custo!.pior]], [[2], [3]], 'a rodada sem medição não entra na conta')
  const fases = destaquesDe([rodada(1, { fases: 5 }), rodada(2, { fases: 9 })])
  assert.equal(fases.fases!.melhor.size + fases.fases!.pior.size, 0)
})

// ------------------------------------------------------------------ abrir como teste

async function servidorDeAbertura(raiz: string, vivas = new Set<string>(), extra: { referencias?: string } = {}) {
  const lancadas: string[] = []
  const s = criarServidor(
    { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null, referencias: extra.referencias ?? resolve('fixtures/referencias') },
    { intervaloMs: 100, pingMs: 60000, checarSessao: async (a) => vivas.has(a), autorizar: () => true, despachoMs: 0, lancar: async (chave) => void lancadas.push(chave) }
  )
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  return { base, lancadas }
}

const abrir = (base: string, apelido: string, corpo: unknown) => fetch(`${base}/api/projetos/${apelido}/atividades`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
const pedidoJson = (raiz: string, apelido: string) => JSON.parse(readFileSync(join(raiz, 'mikoshi-ponte/sessoes', `arq-${apelido}.pedido.json`), 'utf8'))

test('abrir como teste: o pedido.json leva `teste`, e o pedido é o pedido.md da referência (não o texto que o navegador mandou)', async () => {
  const raiz = raizTemporaria()
  const { base, lancadas } = await servidorDeAbertura(raiz)
  const r = await abrir(base, 'sandbox', { pedido: 'um texto qualquer do navegador', teste: { referencia: REFERENCIA, desde: 'inicio', ate: 'qa', ritmoDoDubleMs: 15000 } })
  assert.equal(r.status, 202)
  assert.deepEqual(lancadas, ['arq-sandbox'])
  const p = pedidoJson(raiz, 'sandbox')
  assert.deepEqual(p.teste, { referencia: REFERENCIA, desde: 'inicio', ate: 'qa', ritmoDoDubleMs: 15000 })
  const pedidoMd = readFileSync('fixtures/referencias/rein-pendencia-na-os/pedido.md', 'utf8').trim()
  assert.equal(Buffer.from(p.pedidoBase64, 'base64').toString('utf8'), pedidoMd)
  assert.equal(p.mensagemJeanBase64, p.pedidoBase64)
})

test('abrir como teste: sem etapas e sem ritmo, vão os padrões (início, merge, 20 s)', async () => {
  const raiz = raizTemporaria()
  const { base } = await servidorDeAbertura(raiz)
  assert.equal((await abrir(base, 'sandbox', { teste: { referencia: REFERENCIA } })).status, 202, 'o pedido do corpo nem é necessário')
  assert.deepEqual(pedidoJson(raiz, 'sandbox').teste, { referencia: REFERENCIA, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 20000 })
})

test('abrir como teste: atividade comum não ganha o campo `teste`', async () => {
  const raiz = raizTemporaria()
  const { base } = await servidorDeAbertura(raiz)
  assert.equal((await abrir(base, 'sandbox', { pedido: 'Quero um comando duplicar.' })).status, 202)
  assert.equal('teste' in pedidoJson(raiz, 'sandbox'), false)
})

test('abrir como teste: recusas — teste torto, referência que não existe, partida e parada que não cabem', async () => {
  const raiz = raizTemporaria()
  const { base, lancadas } = await servidorDeAbertura(raiz)
  const erro = async (corpo: unknown) => {
    const r = await abrir(base, 'sandbox', corpo)
    return { status: r.status, erro: ((await r.json()) as { erro: string }).erro }
  }
  assert.deepEqual(await erro({ pedido: 'x', teste: 'sim' }), { status: 400, erro: 'teste-invalido' })
  assert.deepEqual(await erro({ pedido: 'x', teste: { referencia: '../fora' } }), { status: 400, erro: 'teste-invalido' })
  assert.deepEqual(await erro({ pedido: 'x', teste: { referencia: REFERENCIA, desde: 'qa-aprovada', ate: 'spec' } }), { status: 400, erro: 'teste-invalido' })
  assert.deepEqual(await erro({ pedido: 'x', teste: { referencia: 'nao-existe' } }), { status: 404, erro: 'referencia-inexistente' })
  assert.deepEqual(lancadas, [])
  assert.equal(existsSync(join(raiz, 'mikoshi-ponte/sessoes/arq-sandbox.pedido.json')), false, 'nada gravado')
})

test('abrir como teste: com a Arquiteta ocupada recusa como qualquer pedido', async () => {
  const { base } = await servidorDeAbertura(raizTemporaria(), new Set(['sandbox']))
  const r = await abrir(base, 'sandbox', { teste: { referencia: REFERENCIA } })
  assert.equal(r.status, 409)
  assert.equal(((await r.json()) as { erro: string }).erro, 'arquiteta-ocupada')
})

test('abrir como teste: projeto sem .IA não entra na fila (a marca de teste se perderia): 409', async () => {
  const raiz = raizTemporaria()
  // Um projeto criado pela tela, ainda sem .IA, é o que manda o primeiro pedido para o onboarding.
  const repo = join(raiz, 'projetos', 'novo')
  mkdirSync(repo, { recursive: true })
  writeFileSync(join(raiz, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: 'novo', pasta: repo, criadoEm: '2026-10-28T10:00:00.000Z' }]))
  const { base, lancadas } = await servidorDeAbertura(raiz)
  const r = await abrir(base, 'novo', { teste: { referencia: REFERENCIA } })
  assert.deepEqual([r.status, ((await r.json()) as { erro: string }).erro], [409, 'teste-sem-onboarding'])
  assert.deepEqual(lancadas, [])
  await esperar(10)
})

test('cartão do vigia: o dublê da ponte não o responde, então a faixa de teste não promete (15/11, defeito 3)', () => {
  assert.equal(cartaoDoVigia('vigia-1794236754182'), true)
  assert.equal(cartaoDoVigia('p-7'), false)
  assert.equal(cartaoDoVigia('gate-spec-1'), false)
  // A faixa da tela usa o predicado: sem "O dublê responde" no cartão do vigia.
  const fonte = readFileSync(resolve(import.meta.dirname, '../web/src/Pedido.tsx'), 'utf8')
  assert.match(fonte, /cartaoDoVigia\(pergunta\.id\) \?/)
  assert.match(fonte, /o dublê não responde este — responda você/)
})
