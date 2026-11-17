// 12/11 (pedido do Jean): o cartão novo só aparece na tela junto com a recomendação do chat — a tela o segura até o turno que leu o
// aviso dele terminar, ou até a espera máxima.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { test } from 'node:test'
import type { AddressInfo } from 'node:net'
import { cartaoRetido, chatParouNumCartaoDele, ESPERA_MAXIMA_DO_CARTAO_MS, ligarAcompanhamento, turnoDoCartaoTerminou } from '../servidor/acompanhamento.ts'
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

// 17/11 (REIN, decisões da 22460): o chat parou num cartão dele (a permissão que o Claude Code pede para gravar na memória) 28 s
// depois de o cartão do plano nascer, e só voltou quando o Jean respondeu, 6 min 50 s depois. O cartão do plano ficou escondido os 3
// minutos do teto e saiu sem recomendação.
test('cartaoRetido: o chat esperando o Jean num cartão dele não segura o cartão da atividade, e o que apareceu não some mais', () => {
  const raiz = raizTemporaria()
  const p = lerPergunta(raiz, 'demo')!
  const nasceu = Date.parse(p.em!)
  const hora = (ms: number) => new Date(nasceu + ms).toISOString()
  ligarAcompanhamento(raiz, DEMO)
  const arqs = arquivosDaConversa(raiz, `ca-${DEMO}`)
  transcrito(raiz, DEMO)
  writeFileSync(arqs.jsonl, aviso(p.id, hora(2000)))
  assert.equal(cartaoRetido(raiz, DEMO, p, nasceu + 28_000), true, 'o chat está avaliando: segura')
  // a ponte do chat grava o cartão dela no arquivo e no transcrito
  const permissao = { id: 'perm-1', tipo: 'pergunta', ator: 'claude', natureza: 'permissao', rotulo: 'Permitir Bash', texto: '**O Claude quer usar Bash**', em: hora(28_000) }
  writeFileSync(arqs.pergunta, JSON.stringify(permissao))
  appendFileSync(arqs.jsonl, linha({ ...permissao, event: 'pergunta' }))
  assert.equal(chatParouNumCartaoDele(raiz, `ca-${DEMO}`, arqs.jsonl, nasceu), true)
  assert.equal(cartaoRetido(raiz, DEMO, p, nasceu + 29_000), false, 'o chat abriu um cartão dele: o da atividade aparece na hora')
  // o Jean responde o cartão do chat, que volta a avaliar: o cartão da atividade já foi visto e fica na tela
  rmSync(arqs.pergunta)
  appendFileSync(arqs.jsonl, linha({ em: hora(40_000), ator: 'claude', event: 'resposta', id: 'perm-1', tipo: 'pergunta', texto: 'Permitir', aprovado: true }))
  assert.equal(cartaoRetido(raiz, DEMO, p, nasceu + 41_000), false, 'o cartão que apareceu não volta a se esconder')
  // e a recomendação de devolver, que chegaria dentro da janela da conferência, não o tira da tela
  appendFileSync(arqs.jsonl, linha({ em: hora(50_000), ator: 'claude', event: 'texto', texto: '## Ação recomendada\nDevolver.\n\n```acao\n{"cartao":"' + p.id + '","resposta":"Devolver com comentário","comentario":"1. falta o teste"}\n```' }))
  appendFileSync(arqs.jsonl, fim(hora(51_000)))
  assert.equal(cartaoRetido(raiz, DEMO, { ...p, conferencia: 'pedir' }, nasceu + 52_000), false, 'já visto: não some para ser devolvido')
})

test('chatParouNumCartaoDele: cartão do chat de ANTES do cartão da atividade não conta; o que estava aberto e foi respondido depois, conta', () => {
  const raiz = raizTemporaria()
  const p = lerPergunta(raiz, 'demo')!
  const nasceu = Date.parse(p.em!)
  const hora = (ms: number) => new Date(nasceu + ms).toISOString()
  const arqs = arquivosDaConversa(raiz, `ca-${DEMO}`)
  transcrito(raiz, DEMO)
  assert.equal(chatParouNumCartaoDele(raiz, `ca-${DEMO}`, arqs.jsonl, nasceu), false, 'sem transcrito e sem cartão')
  writeFileSync(arqs.jsonl, linha({ em: hora(-600_000), ator: 'claude', event: 'pergunta', id: 'velho' }) + linha({ em: hora(-590_000), ator: 'claude', event: 'resposta', id: 'velho' }))
  assert.equal(chatParouNumCartaoDele(raiz, `ca-${DEMO}`, arqs.jsonl, nasceu), false, 'cartão aberto e respondido antes: o chat não estava parado')
  appendFileSync(arqs.jsonl, linha({ em: hora(-5000), ator: 'claude', event: 'pergunta', id: 'aberto' }) + linha({ em: hora(9000), ator: 'claude', event: 'resposta', id: 'aberto' }))
  assert.equal(chatParouNumCartaoDele(raiz, `ca-${DEMO}`, arqs.jsonl, nasceu), true, 'estava parado quando o cartão da atividade nasceu')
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
