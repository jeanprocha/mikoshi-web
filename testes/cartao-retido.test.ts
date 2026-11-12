// 12/11 (pedido do Jean): o cartão novo só aparece na tela junto com a recomendação do chat — a tela o segura até o turno que leu o
// aviso dele terminar, ou até a espera máxima.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { test } from 'node:test'
import type { AddressInfo } from 'node:net'
import { cartaoRetido, ESPERA_MAXIMA_DO_CARTAO_MS, ligarAcompanhamento, turnoDoCartaoTerminou } from '../servidor/acompanhamento.ts'
import { detalhe, lerPergunta, listar } from '../servidor/atividades.ts'
import { arquivosDaConversa } from '../servidor/conversa.ts'
import { criarServidor } from '../servidor/http.ts'
import { DEMO, raizTemporaria } from './apoio.ts'

const linha = (o: object) => JSON.stringify(o) + '\n'
const aviso = (id: string, em: string) => linha({ em, ator: 'jean', event: 'texto', origem: 'acompanhamento', texto: `Aviso do acompanhamento: pede seu ok.\n\n- **PEDE SEU OK** — x. Cartão aberto: id \`${id}\` · tipo gate-plano.` })
const fim = (em: string) => linha({ em, ator: 'claude', event: 'turno-fim', custoUsd: 0.1, interrompido: false, erro: null })

function transcrito(raiz: string, slug: string) {
  const arq = arquivosDaConversa(raiz, `ca-${slug}`).jsonl
  mkdirSync(dirname(arq), { recursive: true })
  return arq
}

test('turnoDoCartaoTerminou: só o fim de um turno DEPOIS do aviso do cartão conta, pela ordem do arquivo', () => {
  const raiz = raizTemporaria()
  const arq = transcrito(raiz, DEMO)
  assert.equal(turnoDoCartaoTerminou(arq, 'c1'), false, 'sem transcrito')
  writeFileSync(arq, fim('2026-11-12T10:00:00Z'))
  assert.equal(turnoDoCartaoTerminou(arq, 'c1'), false, 'turno anterior, sem o aviso')
  appendFileSync(arq, aviso('c1', '2026-11-12T10:00:05Z'))
  assert.equal(turnoDoCartaoTerminou(arq, 'c1'), false, 'o aviso entrou, o chat ainda avalia')
  assert.equal(turnoDoCartaoTerminou(arq, 'c2'), false, 'outro cartão')
  appendFileSync(arq, linha({ em: '2026-11-12T10:00:20Z', ator: 'claude', event: 'texto', texto: '## Ação recomendada\nAprovar.' }))
  appendFileSync(arq, fim('2026-11-12T10:00:21Z'))
  assert.equal(turnoDoCartaoTerminou(arq, 'c1'), true)
})

test('cartaoRetido: segura até o turno do aviso terminar; sem acompanhamento ou passada a espera máxima, não segura', () => {
  const raiz = raizTemporaria()
  const p = lerPergunta(raiz, 'demo')!
  const nasceu = Date.parse(p.em!)
  assert.equal(cartaoRetido(raiz, DEMO, p, nasceu + 1000), false, 'conversa sem acompanhamento: nada a esperar')
  ligarAcompanhamento(raiz, DEMO)
  assert.equal(cartaoRetido(raiz, DEMO, p, nasceu + 1000), true, 'o chat ainda não leu o aviso')
  const arq = transcrito(raiz, DEMO)
  writeFileSync(arq, aviso(p.id, new Date(nasceu + 2000).toISOString()))
  assert.equal(cartaoRetido(raiz, DEMO, p, nasceu + 10_000), true, 'o chat está avaliando')
  assert.equal(cartaoRetido(raiz, DEMO, p, nasceu + ESPERA_MAXIMA_DO_CARTAO_MS), false, 'o chat não respondeu a tempo: o cartão aparece sozinho')
  appendFileSync(arq, fim(new Date(nasceu + 30_000).toISOString()))
  assert.equal(cartaoRetido(raiz, DEMO, p, nasceu + 31_000), false, 'a recomendação saiu: o cartão aparece junto')
  assert.equal(cartaoRetido(raiz, DEMO, { id: p.id }, nasceu + 1000), false, 'cartão sem hora não fica preso')
})

test('a regra só vale para a tela: detalhe e lista com ela escondem o cartão; sem ela (resposta, acompanhamento) ele está lá', () => {
  const raiz = raizTemporaria()
  const reter = () => true
  assert.ok(detalhe(raiz, DEMO)?.pergunta)
  assert.equal(detalhe(raiz, DEMO, reter)?.pergunta, null)
  assert.equal(detalhe(raiz, DEMO, reter)?.resumo.perguntaAberta, null)
  assert.ok(listar(raiz).emCurso.find((a) => a.slug === DEMO)?.perguntaAberta)
  assert.equal(listar(raiz, reter).emCurso.find((a) => a.slug === DEMO)?.perguntaAberta, null)
})

test('as rotas da tela passam a regra: atividade, lista, perguntas e projetos', async () => {
  const raiz = raizTemporaria()
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null, referencias: null, regua: null } as never, { intervaloMs: 100, pingMs: 60000, systemd: null, checarSessao: async () => false, reterCartao: (slug) => slug === DEMO })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  try {
    const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
    const get = async (p: string) => (await (await fetch(base + p)).json()) as any
    assert.equal((await get(`/api/atividades/${DEMO}`)).pergunta, null)
    assert.equal((await get('/api/atividades')).emCurso.find((a: any) => a.slug === DEMO).perguntaAberta, null)
    assert.ok(!(await get('/api/perguntas')).some((x: any) => x.slug === DEMO))
    const demo = (await get('/api/projetos')).find((x: any) => x.apelido === 'demo')
    assert.notEqual(demo.arquiteta, 'espera-voce', 'o cartão retido não conta como "espera você"')
    assert.equal(demo.perguntaSolta, null)
  } finally {
    s.closeAllConnections()
    s.close()
  }
})
