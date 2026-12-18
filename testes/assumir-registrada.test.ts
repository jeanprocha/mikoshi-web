// Começar uma atividade `registrada` (POST /api/atividades/<slug>/assumir). Com executor a instância nasce com a chave da PRÓPRIA registrada
// (`at-<slug>`) e a Arquiteta a assume pelo slug; sem executor o caminho é o de sempre (uma casca `recebida` nova).

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { cancelarRegistrada } from '../servidor/cancelamento.ts'
import { checarPorProjeto, lancarPorProjeto, pastaDosExecutores, situacaoDoParalelo } from '../servidor/executor.ts'
import { criarServidor } from '../servidor/http.ts'
import { assumirRegistrada } from '../servidor/projetos.ts'
import { raizTemporaria } from './apoio.ts'

const agoraIso = () => new Date().toISOString()
const sessoes = (raiz: string) => join(raiz, 'mikoshi-ponte/sessoes')
const REG = 'sandbox-2026-12-18-corrigir-o-achado'

function escreverEx(raiz: string, rel: string, conteudo: unknown) {
  const arquivo = join(pastaDosExecutores(raiz), rel)
  mkdirSync(join(arquivo, '..'), { recursive: true })
  writeFileSync(arquivo, JSON.stringify(conteudo))
}

/** `sandbox` com executor `nb1` no ar (teto `porProjeto`), e a registrada `REG` esperando. */
function preparar(porProjeto = 3, executor: string | null = 'nb1') {
  const raiz = raizTemporaria()
  const arq = join(raiz, 'mikoshi-web/projetos.json')
  const lista = JSON.parse(readFileSync(arq, 'utf8')) as Record<string, unknown>[]
  if (executor) for (const p of lista) if (p.apelido === 'sandbox') p.executor = executor
  writeFileSync(arq, JSON.stringify(lista))
  if (executor) escreverEx(raiz, `${executor}.json`, { nome: executor, em: agoraIso(), versao: 2, ativas: 0, teto: { porProjeto, total: 6 } })
  registrada(raiz, REG)
  return raiz
}

function registrada(raiz: string, slug: string, extra: Record<string, unknown> = {}) {
  const pasta = join(raiz, 'atividades', slug)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido: 'sandbox', slug, titulo: 'Corrigir o achado', objetivo: 'x', estado: 'registrada', fases: [], criadaEm: agoraIso(), custoFasesUsd: 0, ...extra }))
  writeFileSync(join(pasta, 'SPEC.md'), '# rascunho\n')
}

function viva(raiz: string, chave: string, em = agoraIso()) {
  escreverEx(raiz, `vivas/${chave}.json`, { chave, apelido: 'sandbox', instancia: 'i1', ponte: 'de-pe', em, pedidoId: 'p1' })
}

/** Tudo o que uma tentativa pode gravar: as pastas de atividade, a fila e os arquivos da sessão. */
function retrato(raiz: string) {
  const ls = (d: string) => (existsSync(d) ? readdirSync(d).sort() : [])
  return JSON.stringify([ls(join(raiz, 'atividades')), ls(join(pastaDosExecutores(raiz), 'fila')), ls(sessoes(raiz))])
}

function ganchos(raiz: string) {
  const tmux: string[] = []
  return { tmux, checar: checarPorProjeto(raiz, async () => (tmux.push('checar'), false)), lancar: lancarPorProjeto(raiz, async (chave) => void tmux.push(`lancar ${chave}`)) }
}

async function servidor(raiz: string) {
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, checarSessao: async () => false, autorizar: () => true, lancar: async () => {}, despachoMs: 0, acompanhamentoMs: 0, systemd: null })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  return (caminho: string) => fetch(`${base}${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
}

type Erro = { erro: string; mensagem: string }

test('assumir com executor: grava o pedido da própria registrada, enfileira e não cria casca', async () => {
  const raiz = preparar()
  const post = await servidor(raiz)
  const antes = readdirSync(join(raiz, 'atividades')).sort()
  const r = await post(`/api/atividades/${REG}/assumir`)
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { ok: true, atividade: REG, projeto: 'sandbox', titulo: 'Corrigir o achado' })
  assert.deepEqual(readdirSync(join(raiz, 'atividades')).sort(), antes, 'nenhuma pasta nova')
  const abertura = JSON.parse(readFileSync(join(sessoes(raiz), `at-${REG}.pedido.json`), 'utf8'))
  assert.equal(abertura.cmd, 'iniciar')
  assert.deepEqual(abertura.assumir, { slug: REG })
  const texto = Buffer.from(abertura.pedidoBase64, 'base64').toString('utf8')
  assert.ok(texto.includes(REG) && texto.includes('"Corrigir o achado"') && texto.includes(`~/atividades/${REG}/SPEC.md`) && texto.includes('assumir_atividade'), texto)
  assert.equal(abertura.teste, undefined)
  const fila = JSON.parse(readFileSync(join(pastaDosExecutores(raiz), `fila/at-${REG}.json`), 'utf8'))
  assert.deepEqual([fila.chave, fila.slug, fila.apelido], [`at-${REG}`, REG, 'sandbox'])
  assert.equal(existsSync(join(sessoes(raiz), 'arq-sandbox.pedido.json')), false)
  // O segundo clique cai na sessão que acabou de entrar na fila.
  const dup = await post(`/api/atividades/${REG}/assumir`)
  assert.equal(dup.status, 409)
  assert.equal(((await dup.json()) as Erro).erro, 'sessao-viva')
})

test('assumir com executor: cada recusa vem antes de gravar qualquer coisa', async () => {
  const casos: [string, (raiz: string) => string, number, string][] = [
    ['estado diferente de registrada', (raiz) => (registrada(raiz, 'sandbox-x', { estado: 'aguardando-ok' }), 'sandbox-x'), 409, 'nao-registrada'],
    ['pasta que não existe', () => 'sandbox-nao-existe', 409, 'nao-registrada'],
    ['projeto desconhecido', (raiz) => (registrada(raiz, 'fantasma-x', { apelido: 'fantasma' }), 'fantasma-x'), 409, 'nao-registrada'],
    ['slug que não cabe numa chave at-', (raiz) => (registrada(raiz, 'sandbox-' + 'a'.repeat(160)), 'sandbox-' + 'a'.repeat(160)), 409, 'nao-registrada'],
    ['executor fora do ar', (raiz) => (escreverEx(raiz, 'nb1.json', { nome: 'nb1', em: new Date(Date.now() - 600_000).toISOString(), versao: 2, ativas: 0 }), REG), 503, 'executor-fora-do-ar'],
    ['sessão já viva', (raiz) => (viva(raiz, `at-${REG}`), REG), 409, 'sessao-viva'],
    ['pedido já na fila', (raiz) => (escreverEx(raiz, `fila/at-${REG}.json`, { id: '1', chave: `at-${REG}`, em: agoraIso() }), REG), 409, 'sessao-viva'],
    ['origem ainda viva', (raiz) => (registrada(raiz, 'sandbox-filha', { origem: { slug: 'sandbox-mae' } }), viva(raiz, 'at-sandbox-mae'), 'sandbox-filha'), 409, 'origem-viva'],
    ['teto do projeto', (raiz) => (escreverEx(raiz, 'nb1.json', { nome: 'nb1', em: agoraIso(), versao: 2, ativas: 0, teto: { porProjeto: 1, total: 6 } }), registrada(raiz, 'sandbox-ativa', { estado: 'executando' }), REG), 409, 'teto-do-projeto'],
    ['teto do executor', (raiz) => (escreverEx(raiz, 'nb1.json', { nome: 'nb1', em: agoraIso(), versao: 2, ativas: 0, teto: { porProjeto: 5, total: 1 } }), registrada(raiz, 'sandbox-ativa', { estado: 'executando' }), REG), 409, 'teto-do-executor']
  ]
  for (const [descricao, montar, status, codigo] of casos) {
    const raiz = preparar()
    const slug = montar(raiz)
    const fotoAntes = retrato(raiz)
    const { tmux, checar, lancar } = ganchos(raiz)
    const r = await assumirRegistrada(raiz, slug, checar, lancar)
    assert.ok(!r.ok, descricao)
    assert.deepEqual([r.status, r.codigo], [status, codigo], descricao)
    assert.ok(r.mensagem.length > 10, descricao)
    assert.equal(retrato(raiz), fotoAntes, `${descricao}: nada gravado`)
    assert.equal(existsSync(join(sessoes(raiz), `at-${slug}.pedido.json`)), false, descricao)
    assert.deepEqual(tmux.filter((t) => t.startsWith('lancar')), [], descricao)
  }
})

test('assumir: o slug com ponto ou maiúscula não passa pela regra da chave e a mensagem diz o porquê', async () => {
  const raiz = preparar()
  registrada(raiz, 'sandbox.x') // a pasta existe, mas a chave cairia em arq-sandbox
  const { checar, lancar } = ganchos(raiz)
  const r = await assumirRegistrada(raiz, 'sandbox.x', checar, lancar)
  assert.ok(!r.ok)
  assert.equal(r.codigo, 'nao-registrada')
  assert.match(r.mensagem, /não cabe numa sessão de executor/)
})

test('assumir sem executor: o comportamento de hoje (casca recebida, pedido na arq-, mesmo formato de resposta)', async () => {
  const raiz = preparar(3, null)
  const post = await servidor(raiz)
  const r = await post(`/api/atividades/${REG}/assumir`)
  assert.equal(r.status, 200)
  const j = (await r.json()) as { ok: boolean; atividade: string; projeto: string; titulo: string }
  assert.equal(j.ok, true)
  assert.equal(j.projeto, 'sandbox')
  assert.equal(j.titulo, 'Corrigir o achado')
  assert.notEqual(j.atividade, REG, 'sem executor nasce uma casca, com outro slug')
  const casca = JSON.parse(readFileSync(join(raiz, 'atividades', j.atividade, 'atividade.json'), 'utf8'))
  assert.equal(casca.estado, 'recebida')
  assert.equal(casca.objetivo, 'Assuma a atividade registrada "Corrigir o achado"')
  const abertura = JSON.parse(readFileSync(join(sessoes(raiz), 'arq-sandbox.pedido.json'), 'utf8'))
  assert.equal(abertura.assumir, undefined)
  assert.equal(existsSync(join(sessoes(raiz), `at-${REG}.pedido.json`)), false)
})

test('o teto conta a registrada lançada (pedido fresco na fila ou sinal de vida), e só enquanto vale', () => {
  const raiz = preparar(2)
  const projeto = { apelido: 'sandbox', executor: 'nb1' }
  assert.equal(situacaoDoParalelo(raiz, projeto)?.vivas, 0)
  escreverEx(raiz, `fila/at-${REG}.json`, { id: '1', chave: `at-${REG}`, em: agoraIso() })
  assert.equal(situacaoDoParalelo(raiz, projeto)?.vivas, 1, 'na fila')
  const depois = () => Date.now() + 200_000
  assert.equal(situacaoDoParalelo(raiz, projeto, depois)?.vivas, 0, 'pedido velho de 120 s não conta')
  registrada(raiz, 'sandbox-outra')
  viva(raiz, 'at-sandbox-outra')
  assert.equal(situacaoDoParalelo(raiz, projeto)?.vivas, 2, 'com sinal de vida')
  assert.equal(situacaoDoParalelo(raiz, projeto)?.total, 2)
})

test('assumir: com uma registrada já lançada, a segunda esbarra no teto (a janela entre enfileirar e a ponte assumir)', async () => {
  const raiz = preparar(1)
  registrada(raiz, 'sandbox-outra')
  const { checar, lancar } = ganchos(raiz)
  const a = await assumirRegistrada(raiz, REG, checar, lancar)
  assert.ok(a.ok)
  const b = await assumirRegistrada(raiz, 'sandbox-outra', checar, lancar)
  assert.ok(!b.ok)
  assert.equal(b.codigo, 'teto-do-projeto')
  assert.equal(existsSync(join(pastaDosExecutores(raiz), 'fila/at-sandbox-outra.json')), false)
})

test('cancelar a registrada é recusado enquanto ela está sendo lançada', async () => {
  const raiz = preparar()
  const { checar, lancar } = ganchos(raiz)
  assert.ok((await assumirRegistrada(raiz, REG, checar, lancar)).ok)
  const r = cancelarRegistrada(raiz, REG)
  assert.ok(!r.ok)
  assert.deepEqual([r.status, r.codigo], [409, 'em-lancamento'])
  assert.ok(existsSync(join(raiz, 'atividades', REG)), 'a pasta não saiu do lugar')
  // Sem lançamento a registrada ainda cancela como sempre.
  registrada(raiz, 'sandbox-livre')
  assert.ok(cancelarRegistrada(raiz, 'sandbox-livre').ok)
})
