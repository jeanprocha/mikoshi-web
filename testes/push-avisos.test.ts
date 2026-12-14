import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { avisarPorPush, ligarAcompanhamento } from '../servidor/acompanhamento.ts'
import { DEVOLVER } from '../compartilhado/cartao.ts'
import { arquivosDaConversa } from '../servidor/conversa.ts'
import { assinar, lerAssinaturas } from '../servidor/push.ts'
import { DEMO, raizTemporaria } from './apoio.ts'
import { type Aparelho, aparelho, decifrar } from './apoio-push.ts'

// 15/11: quando o celular é avisado. Um aviso por evento, sem repetir; o cartão só depois que chegou à tela do Jean; o alarme do diário.

type Aviso = { titulo: string; corpo: string; url: string; tag?: string }

/** O `fetch` do serviço de push: guarda o que o aparelho decifraria de cada chamada. */
function servicoFalso(a: Aparelho, status = 201) {
  const avisos: Aviso[] = []
  const f = (async (_url: string, init: RequestInit) => {
    avisos.push(JSON.parse(decifrar(Buffer.from(init.body as Uint8Array), a).toString('utf8')) as Aviso)
    return new Response(null, { status })
  }) as unknown as typeof fetch
  return { f, avisos }
}

const pergunta = (raiz: string, apelido: string) => join(raiz, 'mikoshi-ponte', 'sessoes', `arq-${apelido}.pergunta.json`)
const lerP = (raiz: string, apelido: string) => JSON.parse(readFileSync(pergunta(raiz, apelido), 'utf8')) as Record<string, unknown>

test('avisarPorPush: sem assinatura não faz nada e não grava nada', async () => {
  const raiz = raizTemporaria()
  const a = aparelho()
  const s = servicoFalso(a)
  assert.deepEqual(await avisarPorPush(raiz, { fetch: s.f }), [])
  assert.equal(s.avisos.length, 0)
  assert.equal(existsSync(join(raiz, 'acessos', '_web', 'push-avisados.json')), false)
})

test('avisarPorPush: um aviso por cartão aberto, com projeto, tipo e as primeiras palavras; no tique seguinte não repete', async () => {
  const raiz = raizTemporaria()
  const a = aparelho()
  assinar(raiz, a.assinatura)
  const s = servicoFalso(a)
  const feitos = await avisarPorPush(raiz, { fetch: s.f })
  assert.ok(feitos.includes(`cartao:${String(lerP(raiz, 'demo').id)}`))
  const demo = s.avisos.find((x) => x.url === `/a/${DEMO}`)
  assert.ok(demo, 'o ok do plano da atividade demo')
  assert.equal(demo.titulo, 'demo · ok do plano')
  assert.equal(demo.corpo, 'O plano de Renomear uma tarefa está esperando o seu ok.')
  assert.equal(s.avisos.length, feitos.length, 'um envio por cartão')
  assert.deepEqual(await avisarPorPush(raiz, { fetch: s.f }), [], 'o mesmo cartão não avisa de novo')
  assert.equal(s.avisos.length, feitos.length)
  // Um cartão novo (outro id) avisa.
  writeFileSync(pergunta(raiz, 'demo'), JSON.stringify({ id: '1792124400999', tipo: 'pergunta', texto: 'Posso **apagar** a pasta `dist/` antes de seguir?' }))
  assert.deepEqual(await avisarPorPush(raiz, { fetch: s.f }), ['cartao:1792124400999'])
  const novo = s.avisos[s.avisos.length - 1]!
  assert.equal(novo.titulo, 'demo · pergunta')
  assert.equal(novo.corpo, 'Posso apagar a pasta dist/ antes de seguir?')
})

test('avisarPorPush: cartão retido na conferência não avisa; avisa quando a conferência termina ou a espera de 3 min passa', async () => {
  const raiz = raizTemporaria()
  const a = aparelho()
  assinar(raiz, a.assinatura)
  const s = servicoFalso(a)
  const t0 = Date.parse('2026-11-15T12:00:00Z')
  const idDoCartao = String(lerP(raiz, 'demo').id)
  const cartao = { ...lerP(raiz, 'demo'), em: new Date(t0).toISOString(), conferencia: 'pedir' }
  writeFileSync(pergunta(raiz, 'demo'), JSON.stringify(cartao))
  ligarAcompanhamento(raiz, DEMO, new Date(t0 - 3600_000))
  const idDemo = `cartao:${idDoCartao}`
  const doDemo = () => s.avisos.filter((x) => x.url === `/a/${DEMO}`)

  assert.ok(!(await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 + 10_000 })).includes(idDemo), 'o chat ainda confere: o Jean nem viu o cartão')
  assert.equal(doDemo().length, 0)
  assert.ok(!(await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 + 170_000 })).includes(idDemo), 'faltam segundos para os 3 min')
  assert.equal(doDemo().length, 0)
  assert.ok((await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 + 181_000 })).includes(idDemo), 'passou a espera máxima: o cartão aparece e avisa')
  assert.equal(doDemo().length, 1)

  // Outro cartão: o turno do chat que leu o aviso dele terminou (recomendou e não devolveu) — aparece e avisa antes dos 3 min.
  const t1 = t0 + 3600_000
  writeFileSync(pergunta(raiz, 'demo'), JSON.stringify({ ...cartao, id: '1792124400555', em: new Date(t1).toISOString() }))
  const transcrito = arquivosDaConversa(raiz, `ca-${DEMO}`).jsonl
  mkdirSync(dirname(transcrito), { recursive: true })
  assert.ok(!(await avisarPorPush(raiz, { fetch: s.f, agora: () => t1 + 20_000 })).includes('cartao:1792124400555'))
  const linhas = [
    { event: 'texto', ator: 'jean', texto: 'Cartão aberto: id `1792124400555`' },
    { event: 'texto', ator: 'claude', texto: 'Recomendo aprovar.' },
    { event: 'turno-fim' }
  ]
  appendFileSync(transcrito, linhas.map((l) => JSON.stringify(l)).join('\n') + '\n')
  assert.ok((await avisarPorPush(raiz, { fetch: s.f, agora: () => t1 + 40_000 })).includes('cartao:1792124400555'))
  assert.equal(doDemo().length, 2)
})

test('avisarPorPush: o chat devolve o ok na conferência — o cartão não chega ao Jean e não avisa', async () => {
  const raiz = raizTemporaria()
  const a = aparelho()
  assinar(raiz, a.assinatura)
  const s = servicoFalso(a)
  const t0 = Date.parse('2026-11-15T12:00:00Z')
  writeFileSync(pergunta(raiz, 'demo'), JSON.stringify({ ...lerP(raiz, 'demo'), em: new Date(t0).toISOString(), conferencia: 'pedir' }))
  ligarAcompanhamento(raiz, DEMO, new Date(t0 - 3600_000))
  const id = String(lerP(raiz, 'demo').id)
  const transcrito = arquivosDaConversa(raiz, `ca-${DEMO}`).jsonl
  mkdirSync(dirname(transcrito), { recursive: true })
  const acao = '```acao\n' + JSON.stringify({ cartao: id, resposta: DEVOLVER, comentario: 'Falta a fase de teste.' }) + '\n```'
  const linhas = [
    { event: 'texto', ator: 'jean', texto: `Cartão aberto: id \`${id}\`` },
    { event: 'texto', ator: 'claude', texto: `Devolvo.\n${acao}` },
    { event: 'turno-fim' }
  ]
  appendFileSync(transcrito, linhas.map((l) => JSON.stringify(l)).join('\n') + '\n')
  const feitos = await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 + 60_000 })
  assert.ok(!feitos.includes(`cartao:${id}`))
  assert.equal(s.avisos.filter((x) => x.url === `/a/${DEMO}`).length, 0)
})

test('avisarPorPush: alarme do diário avisa uma vez; o de antes de ligar o aviso e o muito velho não são notícia', async () => {
  const raiz = raizTemporaria()
  const a = aparelho()
  assinar(raiz, a.assinatura)
  const s = servicoFalso(a)
  const historico = join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.jsonl')
  const t0 = Date.parse('2026-11-15T12:00:00Z')
  const evento = (e: Record<string, unknown>, ms: number) => appendFileSync(historico, JSON.stringify({ ...e, em: new Date(ms).toISOString() }) + '\n')
  // Um alarme de antes de o aviso ser ligado (fica de fora); o primeiro tique marca o começo.
  evento({ event: 'erro', mensagem: 'erro antigo qualquer' }, t0 - 600_000)
  await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 })
  assert.equal(s.avisos.filter((x) => x.titulo.includes('algo deu errado')).length, 0)
  // Agora: o login expirou e a publicação não foi provada.
  evento({ event: 'erro', mensagem: 'Failed to authenticate. API Error: 401 authentication_error: OAuth token has expired. Please run /login' }, t0 + 60_000)
  evento({ event: 'publicacao-nao-provada', ambiente: 'homologação', motivo: 'a conferência da versão falhou' }, t0 + 90_000)
  const feitos = await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 + 120_000 })
  assert.equal(feitos.filter((i) => i.startsWith('alarme:')).length, 2)
  const alarmes = s.avisos.filter((x) => x.titulo.includes('algo deu errado'))
  assert.equal(alarmes.length, 2)
  assert.ok(alarmes.every((x) => x.titulo === 'demo · algo deu errado' && x.url === `/a/${DEMO}`))
  assert.ok(alarmes.some((x) => /login/.test(x.corpo)))
  assert.ok(alarmes.some((x) => /publicação em homologação NÃO está provada/.test(x.corpo)))
  assert.deepEqual((await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 + 150_000 })).filter((i) => i.startsWith('alarme:')), [], 'não repete')
  // Três horas depois, um alarme que ninguém avisou (aparelho fora do ar na hora) já não é notícia.
  evento({ event: 'erro', mensagem: 'outro erro' }, t0 + 200_000)
  assert.deepEqual((await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 + 200_000 + 3 * 3600_000 })).filter((i) => i.startsWith('alarme:')), [])
})

test('avisarPorPush: serviço fora do ar não grava o aviso (tenta de novo) e erro de envio nunca sobe; assinatura morta (410) sai da lista', async () => {
  const raiz = raizTemporaria()
  const a = aparelho()
  assinar(raiz, a.assinatura)
  const fora = servicoFalso(a, 503)
  assert.deepEqual(await avisarPorPush(raiz, { fetch: fora.f }), [])
  const primeira = fora.avisos.length
  assert.ok(primeira > 0)
  await avisarPorPush(raiz, { fetch: fora.f })
  assert.equal(fora.avisos.length, primeira * 2, 'sem entrega, o próximo tique tenta de novo')
  const quebra = (async () => {
    throw new Error('rede caiu')
  }) as unknown as typeof fetch
  assert.deepEqual(await avisarPorPush(raiz, { fetch: quebra }), [])
  assert.deepEqual(await avisarPorPush(raiz, { fetch: servicoFalso(a, 410).f }), [])
  assert.deepEqual(lerAssinaturas(raiz), [])
})

test('avisarPorPush: a pergunta que o prazo fechou avisa uma vez, sem dizer "algo deu errado"', async () => {
  const raiz = raizTemporaria()
  const a = aparelho()
  assinar(raiz, a.assinatura)
  const s = servicoFalso(a)
  const historico = join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.jsonl')
  const t0 = Date.parse('2026-11-15T12:00:00Z')
  const evento = (e: Record<string, unknown>, ms: number) => appendFileSync(historico, JSON.stringify({ ...e, em: new Date(ms).toISOString() }) + '\n')
  await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 })
  evento({ event: 'pergunta', id: 'pz1', tipo: 'pergunta', texto: 'Qual correção?' }, t0 + 30_000)
  evento({ event: 'resposta', id: 'pz1', tipo: 'pergunta', texto: 'O prazo de 15 min venceu sem resposta do Jean: a Arquiteta segue a recomendação ("Tirar dos cinco pontos"). Não é resposta dele.', aprovado: false, respondidoPor: 'prazo' }, t0 + 60_000)
  const feitos = await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 + 120_000 })
  assert.equal(feitos.filter((i) => i.startsWith('prazo:')).length, 1)
  const avisos = s.avisos.filter((x) => x.titulo.includes('seguiu sem a sua resposta'))
  assert.equal(avisos.length, 1)
  assert.equal(avisos[0]!.titulo, 'demo · seguiu sem a sua resposta')
  assert.match(avisos[0]!.corpo, /Tirar dos cinco pontos/)
  assert.equal(s.avisos.filter((x) => x.titulo.includes('algo deu errado')).length, 0)
  await avisarPorPush(raiz, { fetch: s.f, agora: () => t0 + 180_000 })
  assert.equal(s.avisos.filter((x) => x.titulo.includes('seguiu sem a sua resposta')).length, 1, 'não repete')
})
