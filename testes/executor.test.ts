import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import {
  BATIMENTO_VALIDO_MS,
  checarPorProjeto,
  enfileirarLancamento,
  executorDoProjeto,
  executorNoAr,
  FILA_VALIDA_MS,
  falhaDeLancamento,
  lancarPorProjeto,
  pastaDosExecutores,
  recusaDoExecutor,
  sessaoRemotaViva
} from '../servidor/executor.ts'
import { criarServidor } from '../servidor/http.ts'
import { lerProjetos, ultimaFalha } from '../servidor/projetos.ts'
import { raizTemporaria } from './apoio.ts'

const SLUG_LAB = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
const AGORA = Date.parse('2026-12-17T12:00:00.000Z')
const relogio = () => AGORA
const ha = (ms: number) => new Date(AGORA - ms).toISOString()

function escrever(raiz: string, rel: string, conteudo: unknown) {
  const arquivo = join(pastaDosExecutores(raiz), rel)
  mkdirSync(join(arquivo, '..'), { recursive: true })
  writeFileSync(arquivo, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))
  return arquivo
}
const batimento = (raiz: string, nome: string, em: string) => escrever(raiz, `${nome}.json`, { nome, em, versao: 1, ativas: 0 })
const viva = (raiz: string, chave: string, ponte: string, em: string) => escrever(raiz, `vivas/${chave}.json`, { chave, apelido: chave.slice(4), instancia: 'i1', ponte, em, pedidoId: 'p1' })

/** A fixture `sandbox` passa a ter executor `nb1`. */
function comExecutor(raiz: string, nome: unknown = 'nb1') {
  const arquivo = join(raiz, 'mikoshi-web/projetos.json')
  const lista = JSON.parse(readFileSync(arquivo, 'utf8')) as Record<string, unknown>[]
  for (const p of lista) if (p.apelido === 'sandbox') p.executor = nome
  writeFileSync(arquivo, JSON.stringify(lista))
}

// ------------------------------------------------------------------ o módulo

test('executor: lê o campo do projetos.json e o mantém ao reler (quem regrava o registro não o perde)', () => {
  const raiz = raizTemporaria()
  assert.equal(executorDoProjeto(raiz, 'sandbox'), null)
  assert.equal(executorDoProjeto(raiz, 'nao-existe'), null)
  comExecutor(raiz)
  assert.equal(executorDoProjeto(raiz, 'sandbox'), 'nb1')
  assert.equal(executorDoProjeto(raiz, 'laboratorio'), null)
  assert.equal(lerProjetos(raiz).find((p) => p.apelido === 'sandbox')?.executor, 'nb1')
  comExecutor(raiz, '  ')
  assert.equal(executorDoProjeto(raiz, 'sandbox'), null, 'vazio vale como sem executor')
  comExecutor(raiz, 7)
  assert.equal(executorDoProjeto(raiz, 'sandbox'), null)
})

test('executor no ar: tabela do batimento', () => {
  const raiz = raizTemporaria()
  const caso = (conteudo: unknown) => {
    if (conteudo !== undefined) escrever(raiz, 'nb1.json', conteudo)
    return executorNoAr(raiz, 'nb1', relogio)
  }
  assert.equal(caso(undefined), false, 'sem arquivo')
  assert.equal(caso({ nome: 'nb1', em: ha(0), versao: 1, ativas: 0 }), true, 'agora')
  assert.equal(caso({ nome: 'nb1', em: ha(BATIMENTO_VALIDO_MS - 1) }), true, 'quase no limite')
  assert.equal(caso({ nome: 'nb1', em: ha(BATIMENTO_VALIDO_MS) }), false, 'no limite')
  assert.equal(caso({ nome: 'nb1', em: ha(10 * 60_000) }), false, 'velho')
  assert.equal(caso({ nome: 'nb1', em: ha(-10_000) }), true, 'relógio do notebook um pouco adiantado')
  assert.equal(caso({ nome: 'nb1', em: ha(-10 * 60_000) }), false, 'data absurda no futuro')
  assert.equal(caso({ nome: 'nb1' }), false, 'sem `em`')
  assert.equal(caso({ nome: 'nb1', em: 'ontem' }), false, '`em` que não é data')
  assert.equal(caso({ nome: 'nb1', em: 123 }), false, '`em` que não é texto')
  assert.equal(caso('{ quebrado'), false, 'JSON corrompido')
  assert.equal(caso(''), false, 'arquivo vazio')
  assert.equal(caso('[]'), false, 'não é objeto')
  assert.equal(caso('null'), false)
  assert.equal(executorNoAr(raiz, '../fora', relogio), false, 'nome com caminho não escapa da pasta e não lança')
})

test('sessão remota viva: sinal de vida OU pedido recente na fila', () => {
  const raiz = raizTemporaria()
  const chave = 'arq-sandbox'
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), false, 'nada gravado')

  viva(raiz, chave, 'de-pe', ha(5_000))
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), true, 'de pé e recente')
  viva(raiz, chave, 'de-pe', ha(BATIMENTO_VALIDO_MS))
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), false, 'de pé, mas o sinal é velho')
  viva(raiz, chave, 'parada', ha(1_000))
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), false, 'parada, mesmo recente')
  viva(raiz, chave, 'de-pe', 'nunca')
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), false, 'sinal sem data')
  escrever(raiz, `vivas/${chave}.json`, '{ corrompido')
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), false, 'sinal corrompido')

  escrever(raiz, `fila/${chave}.json`, { id: 'a', chave, em: ha(FILA_VALIDA_MS - 1) })
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), true, 'pedido novo na fila, sem sinal de vida')
  escrever(raiz, `fila/${chave}.json`, { id: 'a', chave, em: ha(FILA_VALIDA_MS) })
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), false, 'pedido velho na fila')
  escrever(raiz, `fila/${chave}.json`, 'lixo')
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), false, 'pedido corrompido')

  viva(raiz, chave, 'de-pe', ha(1_000))
  escrever(raiz, `fila/${chave}.json`, { id: 'a', chave, em: ha(FILA_VALIDA_MS * 5) })
  assert.equal(sessaoRemotaViva(raiz, chave, relogio), true, 'fila velha não derruba um sinal de vida bom')
})

test('enfileirar: grava o pedido do contrato, cria as pastas, sobrescreve o anterior e não deixa temporário', () => {
  const raiz = raizTemporaria()
  const id1 = enfileirarLancamento(raiz, { chave: 'arq-sandbox', apelido: 'sandbox', modelo: 'claude-opus-5-5', sessao: '' }, relogio)
  const arquivo = join(pastaDosExecutores(raiz), 'fila/arq-sandbox.json')
  const p = JSON.parse(readFileSync(arquivo, 'utf8'))
  assert.deepEqual(Object.keys(p).sort(), ['apelido', 'chave', 'em', 'id', 'modelo', 'origem', 'sessao'])
  assert.deepEqual({ ...p, id: undefined }, { id: undefined, chave: 'arq-sandbox', apelido: 'sandbox', modelo: 'claude-opus-5-5', sessao: '', em: new Date(AGORA).toISOString(), origem: 'web' })
  assert.equal(p.id, id1)
  const id2 = enfileirarLancamento(raiz, { chave: 'arq-sandbox', apelido: 'sandbox', modelo: 'outro', sessao: 'abc-123' }, relogio)
  assert.notEqual(id1, id2, 'cada pedido tem id próprio')
  const novo = JSON.parse(readFileSync(arquivo, 'utf8'))
  assert.equal(novo.modelo, 'outro')
  assert.equal(novo.sessao, 'abc-123')
  assert.deepEqual(readdirSync(join(pastaDosExecutores(raiz), 'fila')), ['arq-sandbox.json'])
})

test('falha de lançamento: lida de fila/falhas, nunca lança', () => {
  const raiz = raizTemporaria()
  assert.equal(falhaDeLancamento(raiz, 'arq-sandbox'), null, 'sem arquivo')
  escrever(raiz, 'fila/falhas/arq-sandbox.json', '{ quebrado')
  assert.equal(falhaDeLancamento(raiz, 'arq-sandbox'), null, 'corrompido')
  escrever(raiz, 'fila/falhas/arq-sandbox.json', { chave: 'arq-sandbox', erro: '  incus: instância não subiu  ', em: ha(60_000) })
  const f = falhaDeLancamento(raiz, 'arq-sandbox')
  assert.equal(f?.erro, 'incus: instância não subiu')
  assert.ok(Number.isFinite(Date.parse(f?.em ?? '')))
  escrever(raiz, 'fila/falhas/arq-sandbox.json', { chave: 'arq-sandbox' })
  assert.match(falhaDeLancamento(raiz, 'arq-sandbox')?.erro ?? '', /não conseguiu subir/, 'sem `erro`: mensagem padrão')
})

test('recusaDoExecutor: só projeto com executor fora do ar, e diz há quanto tempo', () => {
  const raiz = raizTemporaria()
  assert.equal(recusaDoExecutor(raiz, { apelido: 'sandbox' }, relogio), null, 'sem executor')
  assert.match(recusaDoExecutor(raiz, { apelido: 'sandbox', executor: 'nb1' }, relogio) ?? '', /"nb1".*sandbox.*nunca deu sinal/)
  batimento(raiz, 'nb1', ha(5 * 60_000))
  assert.match(recusaDoExecutor(raiz, { apelido: 'sandbox', executor: 'nb1' }, relogio) ?? '', /sem batimento há 5 min/)
  batimento(raiz, 'nb1', ha(2_000))
  assert.equal(recusaDoExecutor(raiz, { apelido: 'sandbox', executor: 'nb1' }, relogio), null)
})

test('checar e lançar por projeto: com executor usam os arquivos, sem executor o tmux', async () => {
  const raiz = raizTemporaria()
  comExecutor(raiz)
  const chamadas: string[] = []
  const checar = checarPorProjeto(raiz, async (a) => (chamadas.push(`checar ${a}`), a === 'laboratorio'), relogio)
  const lancar = lancarPorProjeto(raiz, async (chave, modelo, sessao) => void chamadas.push(`lancar ${chave} ${modelo} ${sessao}`), relogio)

  assert.equal(await checar('laboratorio'), true)
  assert.equal(await checar('demo'), false)
  assert.deepEqual(chamadas, ['checar laboratorio', 'checar demo'])
  chamadas.length = 0

  assert.equal(await checar('sandbox'), false)
  viva(raiz, 'arq-sandbox', 'de-pe', ha(1_000))
  assert.equal(await checar('sandbox'), true)
  await lancar('arq-sandbox', 'm', 's-1', { apelido: 'sandbox' })
  assert.deepEqual(chamadas, [], 'o tmux não é tocado')
  assert.equal(JSON.parse(readFileSync(join(pastaDosExecutores(raiz), 'fila/arq-sandbox.json'), 'utf8')).sessao, 's-1')

  await lancar('arq-demo', 'm', 'x', { apelido: 'demo' })
  assert.deepEqual(chamadas, ['lancar arq-demo m x'])
  assert.equal(existsSync(join(pastaDosExecutores(raiz), 'fila/arq-demo.json')), false)
})

test('ultimaFalha: a falha do executor vale só se for mais nova que o .jsonl da sessão', () => {
  const raiz = raizTemporaria()
  const jsonl = join(raiz, 'mikoshi-ponte/sessoes/arq-sandbox.jsonl')
  assert.equal(ultimaFalha(raiz, 'sandbox'), null)
  const falha = escrever(raiz, 'fila/falhas/arq-sandbox.json', { chave: 'arq-sandbox', erro: 'login expirou no notebook\noutra linha' })
  const f = ultimaFalha(raiz, 'sandbox')
  assert.deepEqual(Object.keys(f ?? {}).sort(), ['em', 'login', 'mensagem'], 'o mesmo formato que a tela já consome')
  assert.equal(f?.mensagem, 'login expirou no notebook')
  assert.equal(f?.login, true)
  // Uma sessão que subiu depois da falha (o jsonl é mais novo) deixa a falha para trás.
  writeFileSync(jsonl, '{"event":"sessao"}\n')
  utimesSync(falha, new Date(AGORA - 60_000), new Date(AGORA - 60_000))
  assert.equal(ultimaFalha(raiz, 'sandbox'), null)
  // E uma falha nova, depois do jsonl zerado pelo pedido, volta a aparecer.
  utimesSync(jsonl, new Date(AGORA - 120_000), new Date(AGORA - 120_000))
  assert.equal(ultimaFalha(raiz, 'sandbox')?.mensagem, 'login expirou no notebook')
})

// ------------------------------------------------------------------ pela web

async function servidor(raiz: string) {
  const tmux: string[] = []
  const s = criarServidor(
    { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null },
    {
      intervaloMs: 100,
      pingMs: 60000,
      systemd: null,
      despachoMs: 0,
      autorizar: () => true,
      checarSessao: async (a) => (tmux.push(`checar ${a}`), false),
      lancar: async (chave) => void tmux.push(`lancar ${chave}`)
    }
  )
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return { base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, tmux }
}
const abrir = (base: string, apelido: string, corpo: unknown) =>
  fetch(`${base}/api/projetos/${apelido}/atividades`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
const filaDe = (raiz: string, chave: string) => join(pastaDosExecutores(raiz), 'fila', `${chave}.json`)

test('abrir com executor no ar: cria a atividade, enfileira o pedido e não toca o tmux', async () => {
  const raiz = raizTemporaria()
  comExecutor(raiz)
  batimento(raiz, 'nb1', new Date().toISOString())
  const { base, tmux } = await servidor(raiz)
  const r = await abrir(base, 'sandbox', { pedido: 'Quero um comando duplicar.' })
  assert.equal(r.status, 202)
  const j = (await r.json()) as { slug?: string }
  assert.ok(j.slug, 'a atividade `recebida` nasceu')
  assert.deepEqual(tmux, [], 'nem checar nem lançar no tmux')
  // Marco 2: a sessão da atividade tem a chave dela (`at-<slug>`), não a do projeto.
  const chave = `at-${j.slug}`
  const p = JSON.parse(readFileSync(filaDe(raiz, chave), 'utf8'))
  assert.equal(p.chave, chave)
  assert.equal(p.apelido, 'sandbox')
  assert.equal(p.slug, j.slug)
  assert.equal(existsSync(filaDe(raiz, 'arq-sandbox')), false)
  assert.equal(p.sessao, '')
  assert.equal(p.origem, 'web')
  // O pedido da sessão foi gravado e o fluxo zerado, como no tmux.
  const sessoes = join(raiz, 'mikoshi-ponte/sessoes')
  assert.equal(Buffer.from(JSON.parse(readFileSync(join(sessoes, `${chave}.pedido.json`), 'utf8')).pedidoBase64, 'base64').toString(), 'Quero um comando duplicar.')
  assert.equal(readFileSync(join(sessoes, `${chave}.jsonl`), 'utf8'), '')
  assert.equal(existsSync(join(sessoes, 'arq-sandbox.pedido.json')), false)

  // O batimento é da versão 1 (sem `teto`): uma atividade por projeto, como no marco 1. A segunda é recusada pelo TETO, não pela sessão viva.
  const de_novo = await abrir(base, 'sandbox', { pedido: 'Outro.', onde: 'instancia' })
  assert.equal(de_novo.status, 409)
  assert.equal(((await de_novo.json()) as { erro: string }).erro, 'teto-do-projeto')
})

test('abrir com executor fora do ar: abre na VPS (pista vps), sem fila e dizendo por quê', async () => {
  const raiz = raizTemporaria()
  comExecutor(raiz)
  batimento(raiz, 'nb1', new Date(Date.now() - 10 * 60_000).toISOString())
  const { base, tmux } = await servidor(raiz)
  const r = await abrir(base, 'sandbox', { pedido: 'Quero um comando duplicar.' })
  assert.equal(r.status, 202)
  const j = (await r.json()) as { slug: string; pista: string; pistaPor: string }
  assert.deepEqual([j.pista, j.pistaPor], ['vps', 'executor-fora-do-ar'])
  // Pelo tmux, na chave do projeto: nada na fila do executor.
  assert.deepEqual(tmux, ['checar sandbox', 'lancar arq-sandbox'])
  assert.equal(existsSync(filaDe(raiz, 'arq-sandbox')), false)
  assert.equal(existsSync(filaDe(raiz, `at-${j.slug}`)), false)
  assert.equal(JSON.parse(readFileSync(join(raiz, 'atividades', j.slug, 'atividade.json'), 'utf8')).pista, 'vps')
  assert.ok(existsSync(join(raiz, 'mikoshi-ponte/sessoes/arq-sandbox.pedido.json')))
})

test('projeto sem executor segue pelo tmux, mesmo havendo executor no ar para outro projeto', async () => {
  const raiz = raizTemporaria()
  comExecutor(raiz)
  batimento(raiz, 'nb1', new Date().toISOString())
  const { base, tmux } = await servidor(raiz)
  const r = await abrir(base, 'laboratorio', { pedido: 'Quero outra coisa.' })
  // O laboratório tem pergunta aberta nas fixtures, mas o tmux injetado diz "livre": o que importa é por onde passou.
  assert.equal(r.status, 202)
  assert.deepEqual(tmux, ['checar laboratorio', 'lancar arq-laboratorio'])
  assert.equal(existsSync(filaDe(raiz, 'arq-laboratorio')), false)
})

test('GET /api/projetos: o resumo de um projeto com executor sai do sinal de vida', async () => {
  const raiz = raizTemporaria()
  comExecutor(raiz)
  const { base, tmux } = await servidor(raiz)
  const resumo = async () => ((await (await fetch(`${base}/api/projetos`)).json()) as { apelido: string; arquiteta: string; falhou: unknown }[]).find((p) => p.apelido === 'sandbox')!
  assert.equal((await resumo()).arquiteta, 'livre')
  viva(raiz, 'arq-sandbox', 'de-pe', new Date().toISOString())
  const r = await resumo()
  assert.equal(r.arquiteta, 'trabalhando')
  assert.equal(r.falhou, null)
  viva(raiz, 'arq-sandbox', 'de-pe', new Date(Date.now() - 5 * 60_000).toISOString())
  assert.equal((await resumo()).arquiteta, 'livre', 'sinal velho')
  escrever(raiz, 'fila/falhas/arq-sandbox.json', { erro: 'instância não subiu' })
  assert.equal(((await resumo()).falhou as { mensagem: string }).mensagem, 'instância não subiu')
  // O tmux só é consultado para a ocupação da pista `vps` (`onde: 'vps'`): quem diz se o projeto está trabalhando é o sinal de vida remoto.
  assert.ok(tmux.includes('checar sandbox'), 'a ocupação da pista vps vem do tmux')
  assert.deepEqual((await resumo() as unknown as { vps: unknown }).vps, { viva: false })
})

test('recado com a sessão parada e o executor fora do ar: fica na fila e a mensagem não diz que relançou', async () => {
  const raiz = raizTemporaria()
  comExecutor(raiz)
  // `sandbox` não tem atividade nas fixtures: o recado vai à de `laboratorio`, que passa a ter executor.
  const arquivo = join(raiz, 'mikoshi-web/projetos.json')
  const lista = JSON.parse(readFileSync(arquivo, 'utf8')) as Record<string, unknown>[]
  for (const p of lista) if (p.apelido === 'laboratorio') p.executor = 'nb1'
  writeFileSync(arquivo, JSON.stringify(lista))
  rmSync(join(raiz, 'mikoshi-ponte/sessoes/arq-laboratorio.pergunta.json'), { force: true })
  writeFileSync(join(raiz, `mikoshi-ponte/sessoes/at-${SLUG_LAB}.pedido.json`), JSON.stringify({ cmd: 'iniciar', projeto: { apelido: 'laboratorio', pasta: '/x' }, home: '/home/x', pedidoBase64: '' }))
  const { base, tmux } = await servidor(raiz)
  const r = await fetch(`${base}/api/atividades/${SLUG_LAB}/recado`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: 'olhe a fase 2' }) })
  assert.equal(r.status, 202)
  const j = (await r.json()) as { entrega: string; mensagem: string }
  assert.equal(j.entrega, 'relancada')
  assert.match(j.mensagem, /fora do ar/)
  assert.doesNotMatch(j.mensagem, /relancei/)
  // A atividade tem a chave dela: a fila e o pedido anterior são de `at-<slug>`.
  assert.equal(JSON.parse(readFileSync(filaDe(raiz, `at-${SLUG_LAB}`), 'utf8')).chave, `at-${SLUG_LAB}`)
  assert.deepEqual(tmux, [])
})
