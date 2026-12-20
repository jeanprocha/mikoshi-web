// Marco 2: várias atividades do MESMO projeto ao mesmo tempo, nos projetos com `executor`. Cada atividade ganha a chave `at-<slug>` na VPS;
// projeto sem executor e sessão sem atividade seguem em `arq-<apelido>`, uma por vez. A chave é decidida num só lugar (servidor/sessao-chave.ts).

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { frasesDoTeto, vagaDoProjeto } from '../compartilhado/paralelo.ts'
import { detalhe, listar, perguntasAbertas } from '../servidor/atividades.ts'
import { checarPorProjeto, lancarPorProjeto, pastaDosExecutores, situacaoDoParalelo, tetoDoExecutor } from '../servidor/executor.ts'
import { lerHistorico, fonteDoHistorico } from '../servidor/historico.ts'
import { type AlvoDoLancamento, abrirAtividade, criarRecebida, lerProjetos, resumirProjetos, ultimaFalha } from '../servidor/projetos.ts'
import { mandarRecado, pedirCancelamento, fraseDoCancelamento } from '../servidor/recado.ts'
import { type ChecarSessao, responder } from '../servidor/respostas.ts'
import { chaveDaSessao, chavesDoProjeto, SLUG_DA_CHAVE } from '../servidor/sessao-chave.ts'
import { enfileirar, despachar } from '../servidor/onboarding.ts'
import { entregarTask } from '../servidor/tasks.ts'
import type { RodarTasks } from '../servidor/tasks-do-azure.ts'
import { raizTemporaria } from './apoio.ts'

// ------------------------------------------------------------------ a tabela da chave (a mesma regra vale no outro repositório: copie daqui)

const SLUG_160 = `sandbox-${'a'.repeat(152)}`
const SLUG_161 = `${SLUG_160}a`
assert.equal(SLUG_160.length, 160)

const SLUG_160_A = `a${'b'.repeat(159)}`
const SLUG_161_A = `a${'b'.repeat(160)}`

/** [descrição, apelido, executor do projeto (null = sem; undefined = projeto fora da lista), slug, chave esperada]. Contém TODOS os casos da tabela da ponte. */
const TABELA_DA_CHAVE: [string, string, string | null | undefined, unknown, string][] = [
  ['sem executor, sem slug (onboarding ou a Arquiteta de sempre)', 'sandbox', null, undefined, 'arq-sandbox'],
  ['sem executor, com slug: a atividade não ganha chave própria', 'sandbox', null, 'sandbox-2026-12-18-x', 'arq-sandbox'],
  ['com executor, com slug: a chave é a da atividade', 'sandbox', 'nb1', 'sandbox-2026-12-18-x', 'at-sandbox-2026-12-18-x'],
  ['com executor, sem slug: sessão sem atividade (onboarding)', 'sandbox', 'nb1', undefined, 'arq-sandbox'],
  ['com executor, slug vazio', 'sandbox', 'nb1', '', 'arq-sandbox'],
  ['com executor, slug de exatamente 160 caracteres', 'sandbox', 'nb1', SLUG_160, `at-${SLUG_160}`],
  ['com executor, slug de 161 caracteres não cabe: cai em arq-', 'sandbox', 'nb1', SLUG_161, 'arq-sandbox'],
  ['com executor, slug com ponto', 'sandbox', 'nb1', 'sandbox.2026', 'arq-sandbox'],
  ['com executor, slug com sublinhado', 'sandbox', 'nb1', 'sandbox_2026', 'arq-sandbox'],
  ['com executor, slug com maiúscula', 'sandbox', 'nb1', 'Sandbox-2026', 'arq-sandbox'],
  ['com executor, slug que começa com hífen', 'sandbox', 'nb1', '-sandbox', 'arq-sandbox'],
  ['com executor, slug com barra (nada sai da pasta)', 'sandbox', 'nb1', '../sandbox', 'arq-sandbox'],
  ['projeto que não existe vale como sem executor', 'fantasma', undefined, 'fantasma-x', 'arq-fantasma'],
  ['apelido com caractere que não é de arquivo é saneado', 'a/b', null, undefined, 'arq-a_b'],
  // da tabela da ponte
  ['rein: sem executor, sem atividade', 'rein', null, undefined, 'arq-rein'],
  ['rein: sem executor, com slug', 'rein', null, 'rein-2026-12-10-lista', 'arq-rein'],
  ['rein: com executor, sem atividade', 'rein', 'notebook', undefined, 'arq-rein'],
  ['rein: com executor, com slug', 'rein', 'notebook', 'rein-2026-12-10-lista', 'at-rein-2026-12-10-lista'],
  ['apelido com espaço e barra, sem executor', 'a b/c', null, undefined, 'arq-a_b_c'],
  ['apelido com espaço e barra, com executor, sem atividade', 'a b/c', 'notebook', undefined, 'arq-a_b_c'],
  ['apelido com acento', 'ação', 'notebook', undefined, 'arq-a__o'],
  ['apelido com ponto, hífen e sublinhado', 'a.b-c_d', null, undefined, 'arq-a.b-c_d'],
  ['apelido fora do padrão, com executor e slug: decide o slug, não a forma do apelido', 'a b/c', 'notebook', 'x1', 'at-x1'],
  ['slug de 160 (a + 159 b)', 'rein', 'notebook', SLUG_160_A, `at-${SLUG_160_A}`],
  ['slug de 161 (a + 160 b)', 'rein', 'notebook', SLUG_161_A, 'arq-rein'],
  ['slug de 1 caractere', 'rein', 'notebook', 'a', 'at-a'],
  ['slug que começa por hífen', 'rein', 'notebook', '-abc', 'arq-rein'],
  ['slug com maiúscula', 'rein', 'notebook', 'Rein-1', 'arq-rein'],
  ['slug com barra', 'rein', 'notebook', '../fora', 'arq-rein'],
  ['slug com ponto', 'rein', 'notebook', 'a.b', 'arq-rein'],
  ['slug vazio', 'rein', 'notebook', '', 'arq-rein'],
  ['slug que não é texto (42)', 'rein', 'notebook', 42, 'arq-rein'],
  ['executor com nome inválido (../x) vale como sem executor', 'rein', '../x', 'rein-1', 'arq-rein'],
  // os extras da comparação
  ['apelido com ponto, com executor e slug', 'rein.c7', 'notebook', 'rein-c7-2026-12-18-x', 'at-rein-c7-2026-12-18-x'],
  ['apelido com sublinhado, com executor e slug', 'rein_c7', 'notebook', 'rein-c7-2026-12-18-x', 'at-rein-c7-2026-12-18-x'],
  ['apelido com ponto, com executor, sem slug', 'rein.c7', 'notebook', undefined, 'arq-rein.c7'],
  ['apelido com sublinhado, com executor, sem slug', 'rein_c7', 'notebook', undefined, 'arq-rein_c7'],
  ['apelido com ponto, sem executor, com slug', 'rein.c7', null, 'rein-c7-x', 'arq-rein.c7'],
  ['apelido com maiúscula, com executor e slug', 'Rein', 'notebook', 'rein-x', 'at-rein-x'],
  ['slug só de dígitos', 'rein', 'notebook', '123', 'at-123'],
  ['slug com hífen no fim', 'rein', 'notebook', 'abc-', 'at-abc-'],
  ['slug com dois hífens e dígitos', 'rein', 'notebook', 'a--1', 'at-a--1'],
  ['slug com espaço', 'rein', 'notebook', 'a b', 'arq-rein'],
  ['slug null', 'rein', 'notebook', null, 'arq-rein'],
  ['executor com nome de 41 caracteres vale como sem executor', 'rein', 'n'.repeat(41), 'rein-1', 'arq-rein'],
  ['executor com nome de 40 caracteres vale', 'rein', 'n'.repeat(40), 'rein-1', 'at-rein-1'],
  ['executor com ponto, hífen e sublinhado no nome', 'rein', 'nb.1-a_b', 'rein-1', 'at-rein-1'],
  ['executor vazio', 'rein', '', 'rein-1', 'arq-rein']
]

test('chaveDaSessao: a tabela (arq- sem executor ou sem atividade; at-<slug> com executor)', () => {
  for (const [descricao, apelido, executor, slug, esperada] of TABELA_DA_CHAVE) {
    const raiz = raizTemporaria()
    const arquivo = join(raiz, 'mikoshi-web/projetos.json')
    // Tira o projeto das fixtures: cada caso decide sozinho se o apelido existe e com que executor.
    const lista = (JSON.parse(readFileSync(arquivo, 'utf8')) as Record<string, unknown>[]).filter((p) => p.apelido !== apelido)
    if (executor !== undefined) lista.push({ apelido, pasta: '/p', ...(executor ? { executor } : {}) })
    writeFileSync(arquivo, JSON.stringify(lista))
    assert.equal(chaveDaSessao(raiz, apelido, slug as string | undefined), esperada, descricao)
  }
  assert.ok(SLUG_DA_CHAVE.test(SLUG_160) && !SLUG_DA_CHAVE.test(SLUG_161))
})

/**
 * A tabela da PISTA: a mesma chave, agora com o `atividade.json` no disco. [descrição, executor (null = projeto sem), onde está o arquivo
 * ('atividades' | 'backlog' | 'nenhum'), conteúdo cru do arquivo, slug, chave esperada]. A ponte (ponte/chave-da-sessao.mjs) tem de dar o mesmo.
 */
const SL = 'sandbox-2026-12-18-x'
const TABELA_DA_PISTA: [string, string | null, 'atividades' | 'backlog' | 'nenhum', string, unknown, string][] = [
  ['sem executor, sem `pista`', null, 'atividades', '{"apelido":"sandbox"}', SL, 'arq-sandbox'],
  ['sem executor, com `pista: "instancia"`: o campo é ignorado', null, 'atividades', '{"pista":"instancia"}', SL, 'arq-sandbox'],
  ['sem executor, com `pista: "vps"`', null, 'atividades', '{"pista":"vps"}', SL, 'arq-sandbox'],
  ['com executor, sem `pista`', 'nb1', 'atividades', '{"apelido":"sandbox"}', SL, `at-${SL}`],
  ['com executor, `pista: "instancia"`', 'nb1', 'atividades', '{"pista":"instancia"}', SL, `at-${SL}`],
  ['com executor, `pista: "vps"` em atividades/', 'nb1', 'atividades', '{"pista":"vps"}', SL, 'arq-sandbox'],
  ['com executor, `pista: "vps"` só em backlog/', 'nb1', 'backlog', '{"pista":"vps"}', SL, 'arq-sandbox'],
  ['com executor, `pista: "VPS"` (maiúscula) vale instância', 'nb1', 'atividades', '{"pista":"VPS"}', SL, `at-${SL}`],
  ['com executor, `pista: 1` vale instância', 'nb1', 'atividades', '{"pista":1}', SL, `at-${SL}`],
  ['com executor, `pista: null` vale instância', 'nb1', 'atividades', '{"pista":null}', SL, `at-${SL}`],
  ['com executor, `pista: ["vps"]` vale instância', 'nb1', 'atividades', '{"pista":["vps"]}', SL, `at-${SL}`],
  ['com executor, atividade.json ilegível', 'nb1', 'atividades', '{ quebrado', SL, `at-${SL}`],
  ['com executor, atividade.json que é uma lista', 'nb1', 'atividades', '["vps"]', SL, `at-${SL}`],
  ['com executor, sem atividade.json em lugar nenhum', 'nb1', 'nenhum', '', SL, `at-${SL}`],
  ['com executor, `pista: "vps"` mas sem slug', 'nb1', 'atividades', '{"pista":"vps"}', undefined, 'arq-sandbox'],
  ['com executor, sem slug e sem pista: sessão sem atividade', 'nb1', 'nenhum', '', undefined, 'arq-sandbox'],
  ['com executor, slug fora do padrão', 'nb1', 'atividades', '{"pista":"instancia"}', 'Sandbox.X', 'arq-sandbox'],
  ['executor com nome inválido: sem executor, a pista não conta', '../x', 'atividades', '{"pista":"instancia"}', SL, 'arq-sandbox'],
  ['a pista em atividades/ vale mais que a do backlog/', 'nb1', 'atividades', '{"pista":"instancia"}', SL, `at-${SL}`]
]

test('chaveDaSessao com a pista: a tabela com o atividade.json no disco', () => {
  for (const [descricao, executor, onde, conteudo, slug, esperada] of TABELA_DA_PISTA) {
    const raiz = raizTemporaria()
    const arquivo = join(raiz, 'mikoshi-web/projetos.json')
    const lista = (JSON.parse(readFileSync(arquivo, 'utf8')) as Record<string, unknown>[]).filter((p) => p.apelido !== 'sandbox')
    lista.push({ apelido: 'sandbox', pasta: '/p', ...(executor ? { executor } : {}) })
    writeFileSync(arquivo, JSON.stringify(lista))
    if (onde !== 'nenhum') {
      mkdirSync(join(raiz, onde, SL), { recursive: true })
      writeFileSync(join(raiz, onde, SL, 'atividade.json'), conteudo)
    }
    assert.equal(chaveDaSessao(raiz, 'sandbox', slug as string | undefined), esperada, descricao)
  }
})

test('pista: atividade.json de atividades/ ilegível NÃO cai no do backlog (ilegível vale instância)', () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  mkdirSync(join(raiz, 'atividades', SL), { recursive: true })
  writeFileSync(join(raiz, 'atividades', SL, 'atividade.json'), '{ quebrado')
  mkdirSync(join(raiz, 'backlog', SL), { recursive: true })
  writeFileSync(join(raiz, 'backlog', SL, 'atividade.json'), '{"pista":"vps"}')
  assert.equal(chaveDaSessao(raiz, 'sandbox', SL), `at-${SL}`)
})

test('lerProjetos: nome de executor inválido vale como projeto sem executor', () => {
  const raiz = raizTemporaria()
  const arquivo = join(raiz, 'mikoshi-web/projetos.json')
  writeFileSync(arquivo, JSON.stringify([{ apelido: 'p1', pasta: '/p1', executor: '../x' }, { apelido: 'p2', pasta: '/p2', executor: 'n'.repeat(41) }, { apelido: 'p3', pasta: '/p3', executor: 'nb1' }]))
  const por = Object.fromEntries(lerProjetos(raiz).map((p) => [p.apelido, p.executor]))
  assert.equal(por.p1, undefined)
  assert.equal(por.p2, undefined)
  assert.equal(por.p3, 'nb1')
})

// ------------------------------------------------------------------ apoio

const agoraIso = () => new Date().toISOString()

function escreverEx(raiz: string, rel: string, conteudo: unknown) {
  const arquivo = join(pastaDosExecutores(raiz), rel)
  mkdirSync(join(arquivo, '..'), { recursive: true })
  writeFileSync(arquivo, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))
  return arquivo
}

/** Registra projetos novos (sem atividade nas fixtures) e dá executor `nb1` aos listados; os outros projetos seguem como estão. */
function comExecutorEm(raiz: string, apelidos: string[], novos: string[] = [], executor = 'nb1') {
  const arquivo = join(raiz, 'mikoshi-web/projetos.json')
  const lista = JSON.parse(readFileSync(arquivo, 'utf8')) as Record<string, unknown>[]
  for (const a of novos) if (!lista.some((p) => p.apelido === a)) lista.push({ apelido: a, pasta: `/home/jean/projetos/${a}` })
  for (const p of lista) if (apelidos.includes(p.apelido as string)) p.executor = executor
  writeFileSync(arquivo, JSON.stringify(lista))
}

/** O batimento do executor, de agora. `teto: undefined` = versão 1 (sem o campo). */
function batimento(raiz: string, teto?: unknown, nome = 'nb1') {
  escreverEx(raiz, `${nome}.json`, { nome, em: agoraIso(), versao: teto === undefined ? 1 : 2, ativas: 0, ...(teto === undefined ? {} : { teto }) })
}

function viva(raiz: string, chave: string, em = agoraIso()) {
  escreverEx(raiz, `vivas/${chave}.json`, { chave, apelido: 'sandbox', instancia: 'i1', ponte: 'de-pe', em, pedidoId: 'p1' })
}

const sessoes = (raiz: string) => join(raiz, 'mikoshi-ponte/sessoes')
const pastasDeAtividade = (raiz: string) => (existsSync(join(raiz, 'atividades')) ? readdirSync(join(raiz, 'atividades')) : [])

type Lancamento = { chave: string; modelo: string; sessao: string; alvo: AlvoDoLancamento }

/** Os ganchos do servidor: checar e lançar pelo executor (a fila em disco), com um tmux de mentira que só anota. */
function ganchos(raiz: string) {
  const tmux: string[] = []
  const checar = checarPorProjeto(raiz, async (a) => (tmux.push(`checar ${a}`), false))
  const lancar = lancarPorProjeto(raiz, async (chave) => void tmux.push(`lancar ${chave}`))
  return { tmux, checar, lancar }
}

/** Um `lancar` que só anota o que recebeu, para ver a chave, o modelo e o alvo de um relançamento. */
function gravador() {
  const lancados: Lancamento[] = []
  return { lancados, lancar: async (chave: string, modelo: string, sessao: string, alvo: AlvoDoLancamento) => void lancados.push({ chave, modelo, sessao, alvo }) }
}

const sempre = (v: boolean): ChecarSessao => async () => v

async function abrir(raiz: string, apelido: string, pedido: string, onde?: 'instancia' | 'vps') {
  const { checar, lancar } = ganchos(raiz)
  const r = await abrirAtividade(raiz, apelido, { pedido, ...(onde ? { onde } : {}) }, checar, lancar)
  return r
}
function slugDe(r: Awaited<ReturnType<typeof abrir>>): string {
  assert.ok(r.ok && r.slug, `a abertura devia ter dado certo: ${JSON.stringify(r)}`)
  return r.slug as string
}

function cartao(raiz: string, chave: string, id: string, texto = 'Qual caminho?') {
  writeFileSync(join(sessoes(raiz), `${chave}.pergunta.json`), JSON.stringify({ id, tipo: 'pergunta', texto, opcoes: [{ rotulo: 'A' }, { rotulo: 'B' }] }))
}

function estadoDa(raiz: string, slug: string, estado: string) {
  const arq = join(raiz, 'atividades', slug, 'atividade.json')
  writeFileSync(arq, JSON.stringify({ ...JSON.parse(readFileSync(arq, 'utf8')), estado }, null, 2))
}

/** Duas atividades vivas no `sandbox`, com executor e teto 3. */
async function duasVivas() {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz, { porProjeto: 3, total: 6 })
  const a = slugDe(await abrir(raiz, 'sandbox', 'Primeira atividade do sandbox.'))
  const b = slugDe(await abrir(raiz, 'sandbox', 'Segunda atividade, no mesmo projeto, ao mesmo tempo.'))
  return { raiz, a, b }
}

// ------------------------------------------------------------------ duas atividades, cada uma com a sua sessão e o seu cartão

test('duas atividades vivas no mesmo projeto: cada uma tem a fila, o pedido e o .jsonl dela, e nenhuma fecha a outra', async () => {
  const { raiz, a, b } = await duasVivas()
  assert.notEqual(a, b)
  for (const slug of [a, b]) {
    const fila = JSON.parse(readFileSync(join(pastaDosExecutores(raiz), `fila/at-${slug}.json`), 'utf8'))
    assert.equal(fila.chave, `at-${slug}`)
    assert.equal(fila.slug, slug)
    assert.equal(fila.apelido, 'sandbox')
    assert.equal(fila.origem, 'web')
    assert.ok(existsSync(join(sessoes(raiz), `at-${slug}.pedido.json`)))
    assert.equal(readFileSync(join(sessoes(raiz), `at-${slug}.jsonl`), 'utf8'), '')
  }
  assert.equal(existsSync(join(pastaDosExecutores(raiz), 'fila/arq-sandbox.json')), false, 'nada vai para a chave do projeto')
  assert.equal(existsSync(join(sessoes(raiz), 'arq-sandbox.pedido.json')), false)
  // A segunda abertura NÃO fechou a primeira `recebida` (era uma atividade legítima, aberta há um instante).
  const estados = Object.fromEntries([a, b].map((s) => [s, JSON.parse(readFileSync(join(raiz, 'atividades', s, 'atividade.json'), 'utf8')).estado]))
  assert.deepEqual(estados, { [a]: 'recebida', [b]: 'recebida' })
  assert.deepEqual(chavesDoProjeto(raiz, 'sandbox').map((c) => c.chave).sort(), [`at-${a}`, `at-${b}`, 'arq-sandbox'].sort())
})

test('cada atividade lê o cartão dela, e a resposta de uma vai para o arquivo dela e não para o da outra', async () => {
  const { raiz, a, b } = await duasVivas()
  cartao(raiz, `at-${a}`, '111', 'Pergunta da A')
  cartao(raiz, `at-${b}`, '222', 'Pergunta da B')
  assert.equal(detalhe(raiz, a)?.pergunta?.id, '111')
  assert.equal(detalhe(raiz, b)?.pergunta?.id, '222')
  assert.deepEqual(
    perguntasAbertas(raiz)
      .filter((p) => p.apelido === 'sandbox')
      .map((p) => [p.slug, p.pergunta.id])
      .sort(),
    [[a, '111'], [b, '222']].sort()
  )

  const { lancados, lancar } = gravador()
  const r = await responder(raiz, a, { tipo: 'pergunta', perguntaId: '111', opcao: 'A' }, sempre(true), lancar)
  assert.ok(r.ok)
  assert.equal(JSON.parse(readFileSync(join(sessoes(raiz), `at-${a}.resposta.json`), 'utf8')).id, '111')
  assert.equal(existsSync(join(sessoes(raiz), `at-${b}.resposta.json`)), false, 'a resposta da A não chega à B')
  assert.equal(existsSync(join(sessoes(raiz), 'arq-sandbox.resposta.json')), false, 'nem à chave do projeto')
  assert.deepEqual(lancados, [])

  // O id da outra atividade não vale aqui: o cartão da B é da B.
  const errada = await responder(raiz, b, { tipo: 'pergunta', perguntaId: '111', opcao: 'A' }, sempre(true), lancar)
  assert.ok(!errada.ok && errada.codigo === 'pergunta-mudou')
  const certa = await responder(raiz, b, { tipo: 'pergunta', perguntaId: '222', texto: 'segue por B' }, sempre(true), lancar)
  assert.ok(certa.ok)
  assert.equal(JSON.parse(readFileSync(join(sessoes(raiz), `at-${b}.resposta.json`), 'utf8')).texto, 'segue por B')
})

test('resposta com a sessão da atividade parada: relança a chave DELA, com o apelido e o slug no alvo e o estado dela para o modelo', async () => {
  const { raiz, a, b } = await duasVivas()
  // A `a` ainda é `recebida` (antes do gate: Opus); a `b` já está executando, e o modelo da sessão dela é o que a ponte registrou.
  estadoDa(raiz, b, 'executando')
  cartao(raiz, `at-${b}`, '222')
  writeFileSync(join(sessoes(raiz), `at-${b}.jsonl`), `${JSON.stringify({ event: 'sessao', sessionId: 'sess-b', modelo: 'claude-sonnet-b' })}\n`)
  const { lancados, lancar } = gravador()
  const r = await responder(raiz, b, { tipo: 'pergunta', perguntaId: '222', texto: 'siga' }, sempre(false), lancar)
  assert.ok(r.ok && r.relancada)
  assert.deepEqual(lancados, [{ chave: `at-${b}`, modelo: 'claude-sonnet-b', sessao: 'sess-b', alvo: { apelido: 'sandbox', slug: b } }])
  void a
})

// ------------------------------------------------------------------ recado e cancelamento

test('recado e cancelamento vão para a chave da atividade, e "espera resposta" é do cartão dela', async () => {
  const { raiz, a, b } = await duasVivas()
  cartao(raiz, `at-${a}`, '111')
  const rb = await mandarRecado(raiz, b, { texto: 'olhe a fase 2' }, sempre(true))
  assert.ok(rb.ok && rb.entrega === 'gravado')
  assert.equal(rb.esperaResposta, false, 'o cartão aberto é o da A, não o da B')
  assert.equal(JSON.parse(readFileSync(join(sessoes(raiz), `at-${b}.recado.json`), 'utf8')).texto, 'olhe a fase 2')
  assert.equal(existsSync(join(sessoes(raiz), `at-${a}.recado.json`)), false)
  assert.equal(existsSync(join(sessoes(raiz), 'arq-sandbox.recado.json')), false)

  const ra = await pedirCancelamento(raiz, a, { motivo: 'não precisa mais' }, sempre(true))
  assert.ok(ra.ok && ra.esperaResposta === true)
  assert.equal(JSON.parse(readFileSync(join(sessoes(raiz), `at-${a}.recado.json`), 'utf8')).texto, fraseDoCancelamento('não precisa mais'))
  // Um recado pendente numa atividade não trava o da outra: o arquivo é por chave.
  assert.equal(JSON.parse(readFileSync(join(sessoes(raiz), `at-${b}.recado.json`), 'utf8')).texto, 'olhe a fase 2')
})

test('recado com a sessão da atividade parada relança a chave dela', async () => {
  const { raiz, b } = await duasVivas()
  const { lancados, lancar } = gravador()
  const r = await mandarRecado(raiz, b, { texto: 'volte aqui' }, sempre(false), lancar)
  assert.ok(r.ok && r.entrega === 'relancada')
  assert.equal(lancados.length, 1)
  assert.equal(lancados[0]!.chave, `at-${b}`)
  assert.deepEqual(lancados[0]!.alvo, { apelido: 'sandbox', slug: b })
})

// ------------------------------------------------------------------ o resumo do projeto

test('resumirProjetos com executor: trabalhando se alguma sessão está viva, espera-voce se algum cartão está aberto, livre no resto', async () => {
  const { raiz, a, b } = await duasVivas()
  const { checar } = ganchos(raiz)
  const resumo = async () => (await resumirProjetos(raiz, checar)).find((p) => p.apelido === 'sandbox')!
  // Com o pedido recém-gravado na fila as duas contam como subindo.
  rmFila(raiz, a)
  rmFila(raiz, b)
  let r = await resumo()
  assert.equal(r.arquiteta, 'livre')
  assert.deepEqual(r.paralelo, { vivas: 2, teto: 3, total: 2, tetoTotal: 6 })
  assert.equal(r.falhou, null)

  viva(raiz, `at-${b}`)
  r = await resumo()
  assert.equal(r.arquiteta, 'trabalhando', 'uma só sessão viva basta')

  cartao(raiz, `at-${a}`, '111')
  r = await resumo()
  assert.equal(r.arquiteta, 'espera-voce', 'o cartão da atividade vale mais que a sessão viva')
  assert.equal(r.perguntaSolta, null, 'o cartão de uma atividade nunca é "pergunta solta"')

  // `perguntaSolta` é só do `arq-` (o onboarding).
  cartao(raiz, 'arq-sandbox', '999', 'Pergunta sem atividade')
  r = await resumo()
  assert.equal(r.perguntaSolta?.id, '999')

  // Projeto sem executor: sem `paralelo`, e a Arquiteta é uma só.
  const lab = (await resumirProjetos(raiz, checar)).find((p) => p.apelido === 'laboratorio')!
  assert.equal(lab.paralelo, undefined)
})

function rmFila(raiz: string, slug: string) {
  writeFileSync(join(pastaDosExecutores(raiz), `fila/at-${slug}.json`), JSON.stringify({ em: new Date(0).toISOString() }))
}

// ------------------------------------------------------------------ o teto

test('o teto vem do batimento: versão 1 (sem `teto`) vale 1 por projeto; versão 2 vale o que diz; campo torto vale o da versão 1', () => {
  const raiz = raizTemporaria()
  assert.deepEqual(tetoDoExecutor(raiz, 'nb1'), { porProjeto: 1, total: null }, 'sem batimento nenhum')
  batimento(raiz)
  assert.deepEqual(tetoDoExecutor(raiz, 'nb1'), { porProjeto: 1, total: null }, 'versão 1')
  batimento(raiz, { porProjeto: 3, total: 5 })
  assert.deepEqual(tetoDoExecutor(raiz, 'nb1'), { porProjeto: 3, total: 5 })
  batimento(raiz, { porProjeto: 4 })
  assert.deepEqual(tetoDoExecutor(raiz, 'nb1'), { porProjeto: 4, total: null }, 'sem total: a soma não é limitada')
  for (const torto of [{ porProjeto: 0, total: 0 }, { porProjeto: 'dois', total: -1 }, { porProjeto: 1.5 }, 'três', null, []]) {
    batimento(raiz, torto)
    assert.deepEqual(tetoDoExecutor(raiz, 'nb1'), { porProjeto: 1, total: null }, JSON.stringify(torto))
  }
})

test('teto por projeto: a abertura acima dele é recusada com 409 teto-do-projeto, dizendo quantas vivas e o teto, sem gravar nada', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz, { porProjeto: 2, total: 9 })
  await abrir(raiz, 'sandbox', 'Um.')
  await abrir(raiz, 'sandbox', 'Dois.', 'instancia')
  const pastas = pastasDeAtividade(raiz)
  const filas = readdirSync(join(pastaDosExecutores(raiz), 'fila')).sort()
  const pedidos = readdirSync(sessoes(raiz)).sort()
  const r = await abrir(raiz, 'sandbox', 'Três.', 'instancia')
  assert.ok(!r.ok && r.status === 409 && r.codigo === 'teto-do-projeto')
  assert.match(r.mensagem, /sandbox.*2 atividades vivas.*teto.* 2 por projeto/)
  assert.deepEqual(pastasDeAtividade(raiz), pastas, 'nenhuma pasta nova')
  assert.deepEqual(readdirSync(join(pastaDosExecutores(raiz), 'fila')).sort(), filas, 'nenhum pedido novo na fila')
  assert.deepEqual(readdirSync(sessoes(raiz)).sort(), pedidos, 'nenhum arquivo novo em sessoes/')
})

test('teto por projeto com batimento da versão 1: uma atividade por projeto, como no marco 1', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz)
  assert.ok((await abrir(raiz, 'sandbox', 'Um.')).ok)
  const r = await abrir(raiz, 'sandbox', 'Dois.', 'instancia')
  assert.ok(!r.ok && r.codigo === 'teto-do-projeto')
  assert.match(r.mensagem, /1 atividade viva/)
})

test('sem batimento (executor fora do ar) a abertura cai na VPS em vez de recusar, e o teto não entra', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  const r = await abrir(raiz, 'sandbox', 'Um.')
  assert.ok(r.ok && r.pista === 'vps' && r.pistaPor === 'executor-fora-do-ar', JSON.stringify(r))
})

test('teto por executor: a soma das atividades dos projetos do mesmo executor, e só deles', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['alfa', 'beta'], ['alfa', 'beta'])
  comExecutorEm(raiz, ['gama'], ['gama'], 'nb2')
  batimento(raiz, { porProjeto: 5, total: 2 })
  batimento(raiz, { porProjeto: 5, total: 1 }, 'nb2')
  assert.ok((await abrir(raiz, 'alfa', 'A1.')).ok)
  assert.ok((await abrir(raiz, 'beta', 'B1.')).ok)
  const r = await abrir(raiz, 'alfa', 'A2.', 'instancia')
  assert.ok(!r.ok && r.status === 409 && r.codigo === 'teto-do-executor')
  assert.match(r.mensagem, /nb1.*2 atividades vivas.*teto é 2/)
  assert.deepEqual(situacaoDoParalelo(raiz, lerProjetos(raiz).find((p) => p.apelido === 'alfa')!), { vivas: 1, teto: 5, total: 2, tetoTotal: 2 })
  // O outro executor tem a conta dele (a de `alfa` e `beta` não entra) ...
  assert.ok((await abrir(raiz, 'gama', 'G1.')).ok)
  // ... e projeto sem executor não conta nem é barrado por teto nenhum.
  const lab = await abrirAtividade(raiz, 'laboratorio', { pedido: 'Sem executor.' }, sempre(false), async () => {})
  assert.ok(lab.ok && lab.chave === 'arq-laboratorio')
})

test('duas aberturas no mesmo instante no limite do teto: uma passa, a outra é recusada, e só uma pasta nasce', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz, { porProjeto: 1, total: 9 })
  const antes = pastasDeAtividade(raiz)
  // `onde` explícito: sem ele a segunda cairia na VPS (instância cheia) em vez de ser recusada no teto.
  const [x, y] = await Promise.all([abrir(raiz, 'sandbox', 'Primeira ao mesmo tempo.', 'instancia'), abrir(raiz, 'sandbox', 'Segunda ao mesmo tempo.', 'instancia')])
  assert.equal([x, y].filter((r) => r.ok).length, 1)
  const recusada = [x, y].find((r) => !r.ok)!
  assert.ok(!recusada.ok && recusada.codigo === 'teto-do-projeto')
  assert.equal(pastasDeAtividade(raiz).length, antes.length + 1)
  assert.equal(readdirSync(join(pastaDosExecutores(raiz), 'fila')).length, 1)
})

test('recebida conta no teto, e a que já terminou não', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz, { porProjeto: 1 })
  const a = slugDe(await abrir(raiz, 'sandbox', 'Uma.'))
  assert.equal(situacaoDoParalelo(raiz, lerProjetos(raiz).find((p) => p.apelido === 'sandbox')!)?.vivas, 1, '`recebida` já conta')
  estadoDa(raiz, a, 'concluida')
  assert.equal(situacaoDoParalelo(raiz, lerProjetos(raiz).find((p) => p.apelido === 'sandbox')!)?.vivas, 0)
  assert.ok((await abrir(raiz, 'sandbox', 'Outra.')).ok)
})

// ------------------------------------------------------------------ teste, recebida e slug

test('modo teste em projeto com executor: abre na VPS (pista vps, pistaPor modo-teste), sem fila', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz, { porProjeto: 3 })
  const { checar, lancar } = ganchos(raiz)
  const r = await abrirAtividade(raiz, 'sandbox', { teste: { referencia: 'rein-pendencia-na-os' } }, checar, lancar, { referencias: join(process.cwd(), 'fixtures/referencias') })
  assert.ok(r.ok && r.pista === 'vps' && r.pistaPor === 'modo-teste' && r.chave === 'arq-sandbox', JSON.stringify(r))
  assert.equal(existsSync(join(pastaDosExecutores(raiz), 'fila')), false)
  // Sem executor o modo teste segue valendo (a abertura chega até a pasta do pedido), e a resposta não ganha pista.
  const sem = await abrirAtividade(raiz, 'laboratorio', { teste: { referencia: 'rein-pendencia-na-os' } }, sempre(false), async () => {}, { referencias: join(process.cwd(), 'fixtures/referencias') })
  assert.ok(sem.ok && sem.pista === undefined, JSON.stringify(sem))
})

test('criarRecebida: com executor NÃO fecha a recebida do projeto; sem executor fecha, como sempre', () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  const doExecutor = criarRecebida(raiz, 'sandbox', 'Primeira.')
  const outra = criarRecebida(raiz, 'sandbox', 'Segunda.')
  assert.notEqual(doExecutor.slug, outra.slug)
  assert.equal(JSON.parse(readFileSync(join(doExecutor.pasta, 'atividade.json'), 'utf8')).estado, 'recebida', 'a primeira continua viva, na pasta de atividades')
  const x = criarRecebida(raiz, 'laboratorio', 'Um pedido.')
  const y = criarRecebida(raiz, 'laboratorio', 'Outro pedido.')
  assert.equal(existsSync(x.pasta), false, 'sem executor a recebida antiga foi para o backlog')
  assert.equal(JSON.parse(readFileSync(join(raiz, 'backlog', x.slug, 'atividade.json'), 'utf8')).respondida, true)
  assert.ok(existsSync(y.pasta))
})

test('apelido com ponto ou sublinhado em projeto com executor: o slug sai válido para a chave `at-`', () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['c7.api', 'a_b'], ['c7.api', 'a_b'])
  for (const apelido of ['c7.api', 'a_b']) {
    const { slug } = criarRecebida(raiz, apelido, 'Um pedido.')
    assert.ok(SLUG_DA_CHAVE.test(slug), slug)
    assert.equal(chaveDaSessao(raiz, apelido, slug), `at-${slug}`)
  }
})

test('slug de 160 caracteres: a fila leva a chave inteira, e um alvo que não bate com a chave é recusado', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz, { porProjeto: 3 })
  const lancar = lancarPorProjeto(raiz, async () => {})
  await lancar(`at-${SLUG_160}`, 'm', '', { apelido: 'sandbox', slug: SLUG_160 })
  const fila = JSON.parse(readFileSync(join(pastaDosExecutores(raiz), `fila/at-${SLUG_160}.json`), 'utf8'))
  assert.equal(fila.chave, `at-${SLUG_160}`)
  assert.equal(fila.slug, SLUG_160)
  // O apelido NUNCA é deduzido da chave: `at-` não o carrega.
  assert.equal(fila.apelido, 'sandbox')
  await assert.rejects(() => lancar('arq-sandbox', 'm', '', { apelido: 'sandbox', slug: 'sandbox-x' }), /esperava at-sandbox-x/)
  await assert.rejects(() => lancar('at-outra', 'm', '', { apelido: 'sandbox' }), /esperava arq-sandbox/)
  await lancar('arq-sandbox', 'm', '', { apelido: 'sandbox' })
  assert.equal(JSON.parse(readFileSync(join(pastaDosExecutores(raiz), 'fila/arq-sandbox.json'), 'utf8')).slug, undefined, 'o onboarding não leva slug')
})

// ------------------------------------------------------------------ falha, histórico e diário

test('ultimaFalha com executor olha as falhas de lançamento das atividades `at-`, e deixa de fora as sessões vivas', async () => {
  const { raiz, a, b } = await duasVivas()
  // Os `.jsonl` foram zerados na abertura, há um instante: recuados, a falha que vem a seguir é claramente mais nova (a comparação é em ms).
  const antes = new Date(Date.now() - 5_000)
  for (const s of [a, b]) utimesSync(join(sessoes(raiz), `at-${s}.jsonl`), antes, antes)
  assert.equal(ultimaFalha(raiz, 'sandbox'), null)
  const falha = escreverEx(raiz, `fila/falhas/at-${b}.json`, { chave: `at-${b}`, erro: 'a instância da B não subiu\noutra linha' })
  const f = ultimaFalha(raiz, 'sandbox')
  assert.equal(f?.mensagem, 'a instância da B não subiu')
  assert.deepEqual(Object.keys(f ?? {}).sort(), ['em', 'login', 'mensagem'], 'o mesmo formato que a tela consome')
  assert.equal(ultimaFalha(raiz, 'sandbox', new Set([`at-${b}`])), null, 'a chave viva não tem falha a mostrar')
  // A falha da atividade que já subiu depois (`.jsonl` mais novo) é passado; a falha de outra atividade segue valendo.
  const velha = new Date(Date.now() - 60_000)
  utimesSync(falha, velha, velha)
  writeFileSync(join(sessoes(raiz), `at-${b}.jsonl`), '{"event":"sessao"}\n')
  assert.equal(ultimaFalha(raiz, 'sandbox'), null)
  utimesSync(join(sessoes(raiz), `at-${a}.jsonl`), velha, velha)
  escreverEx(raiz, `fila/falhas/at-${a}.json`, { chave: `at-${a}`, erro: 'a da A também' })
  assert.equal(ultimaFalha(raiz, 'sandbox')?.mensagem, 'a da A também')
  // E o resumo mostra a falha de uma atividade mesmo com a outra viva. (O executor tira da fila o pedido que falhou: aqui, envelhecido.)
  rmFila(raiz, a)
  rmFila(raiz, b)
  viva(raiz, `at-${b}`)
  const { checar } = ganchos(raiz)
  const r = (await resumirProjetos(raiz, checar)).find((p) => p.apelido === 'sandbox')!
  assert.equal(r.arquiteta, 'trabalhando')
  assert.equal(r.falhou?.mensagem, 'a da A também')
})

test('histórico (e o diário, que o herda por `fonteDoHistorico`) lê o .jsonl da atividade, não o do projeto', async () => {
  const { raiz, a, b } = await duasVivas()
  const evento = (slug: string, texto: string) =>
    [JSON.stringify({ em: '2026-12-18T10:00:00.000Z', event: 'atividade', resumo: { projeto: 'sandbox', titulo: texto, estado: 'spec', slug, fases: [], custoTotalUsd: 0 } }), JSON.stringify({ em: '2026-12-18T10:00:01.000Z', event: 'ferramenta-inicio', toolUseId: `t-${texto}`, nome: 'mcp__arquiteta__estado_da_atividade', input: {} })].join('\n') + '\n'
  writeFileSync(join(sessoes(raiz), `at-${a}.jsonl`), evento(a, 'da A'))
  writeFileSync(join(sessoes(raiz), `at-${b}.jsonl`), evento(b, 'da B'))
  writeFileSync(join(sessoes(raiz), 'arq-sandbox.jsonl'), evento(a, 'velho do projeto'))
  assert.equal(fonteDoHistorico(raiz, a)?.arquivo, join(sessoes(raiz), `at-${a}.jsonl`))
  assert.equal(fonteDoHistorico(raiz, b)?.arquivo, join(sessoes(raiz), `at-${b}.jsonl`))
  const deB = lerHistorico(raiz, b)!
  assert.equal(deB.vivo, true)
  assert.ok(deB.eventos.length >= 1)
  assert.ok(deB.eventos.every((e) => !JSON.stringify(e).includes('da A') && !JSON.stringify(e).includes('velho do projeto')))
  // Sem executor continua a `arq-` (a atividade do laboratório das fixtures).
  assert.equal(fonteDoHistorico(raiz, 'laboratorio-2026-10-16-tarefas-vencidas-simulada')?.arquivo, join(sessoes(raiz), 'arq-laboratorio.jsonl'))
})

// ------------------------------------------------------------------ o que ficou na `arq-`: o onboarding e a fila dele

test('a fila do onboarding com executor sobe como atividade `at-`, com a recebida criada pela web', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz, { porProjeto: 3 })
  enfileirar(raiz, 'sandbox', 'Pedido que esperava o onboarding.')
  const { lancados, lancar } = gravador()
  const feitos = await despachar(raiz, sempre(false), lancar)
  assert.deepEqual(feitos, ['sandbox: pedido da fila'])
  assert.equal(lancados.length, 1)
  const slug = lancados[0]!.alvo.slug
  assert.ok(slug, 'a chave é a de uma atividade')
  assert.equal(lancados[0]!.chave, `at-${slug}`)
  assert.equal(lancados[0]!.alvo.apelido, 'sandbox')
  assert.ok(existsSync(join(raiz, 'atividades', slug!, 'atividade.json')))
  assert.ok(existsSync(join(sessoes(raiz), `at-${slug}.pedido.json`)))
})

test('abrir uma atividade comum com executor não pergunta se a Arquiteta está ocupada', async () => {
  const raiz = raizTemporaria()
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz, { porProjeto: 3 })
  const consultadas: string[] = []
  const checar: ChecarSessao = async (a, slug) => (consultadas.push(`${a}/${slug ?? ''}`), true)
  // Atividade comum: nenhuma consulta de "Arquiteta ocupada", mesmo com sessão viva para qualquer chave.
  const r = await abrirAtividade(raiz, 'sandbox', { pedido: 'Um.' }, checar, async () => {})
  assert.ok(r.ok)
  assert.deepEqual(consultadas, [])
})

// ------------------------------------------------------------------ a tela

test('vagaDoProjeto: sem `paralelo` a Arquiteta precisa estar livre; com `paralelo` só o teto trava', () => {
  assert.deepEqual(vagaDoProjeto(undefined), { ocupada: false, teto: null })
  assert.equal(vagaDoProjeto({ arquiteta: 'livre' }).ocupada, false)
  assert.equal(vagaDoProjeto({ arquiteta: 'trabalhando' }).ocupada, true)
  assert.equal(vagaDoProjeto({ arquiteta: 'espera-voce' }).ocupada, true)
  const p = (vivas: number, teto: number, total = vivas, tetoTotal: number | null = null) => ({ paralelo: { vivas, teto, total, tetoTotal } })
  assert.equal(vagaDoProjeto({ arquiteta: 'trabalhando', ...p(1, 3) }).ocupada, false, 'trabalhando com vaga: pode abrir mais uma')
  assert.equal(vagaDoProjeto({ arquiteta: 'espera-voce', ...p(2, 3) }).ocupada, false)
  assert.deepEqual(vagaDoProjeto({ arquiteta: 'trabalhando', ...p(3, 3) }), { ocupada: true, teto: { de: 'projeto', vivas: 3, limite: 3 } })
  assert.deepEqual(vagaDoProjeto({ arquiteta: 'livre', ...p(1, 3, 4, 4) }), { ocupada: true, teto: { de: 'executor', vivas: 4, limite: 4 } })
  assert.equal(vagaDoProjeto({ arquiteta: 'livre', ...p(0, 1, 0, null) }).ocupada, false)
  assert.match(frasesDoTeto({ de: 'projeto', vivas: 1, limite: 1 }, 'Sandbox'), /Sandbox já tem 1 atividade viva e o teto é 1 por projeto/)
  assert.match(frasesDoTeto({ de: 'executor', vivas: 4, limite: 4 }, 'Sandbox'), /executor de Sandbox já tem 4 atividades vivas.*teto é 4/)
})

// ------------------------------------------------------------------ as tasks herdam a abertura

test('a entrega de tasks herda a abertura: cada task abre a sua atividade em paralelo, o teto chega como está, e cada uma liga a sua', async () => {
  const raiz = raizTemporaria()
  rmSync(join(raiz, 'tasks'), { recursive: true, force: true })
  comExecutorEm(raiz, ['sandbox'])
  batimento(raiz, { porProjeto: 2 })
  const gravarTask = (id: string) => {
    const dir = join(raiz, 'tasks', 'sandbox', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'task.json'), JSON.stringify({ v: 1, id, apelido: 'sandbox', titulo: `Task ${id}`, status: 'aberta', origem: { tipo: 'jean' }, pai: null, azure: null, spec: null, atividades: [], criadaEm: '2026-12-18T10:00:00.000Z', mudouEm: '2026-12-18T10:00:00.000Z' }))
    writeFileSync(join(dir, 'SPEC.md'), `# SPEC ${id}\n\nFaça a coisa ${id}.\n`)
  }
  for (const id of ['T1', 'T2', 'T3']) gravarTask(id)
  // O `ligar` da ponte, de mentira: grava a atividade no task.json como o de verdade.
  const rodarTasks: RodarTasks = async (args) => {
    if (args[0] === 'ligar') {
      const val = (n: string) => args[args.indexOf(n) + 1]!
      const arq = join(raiz, 'tasks', val('--projeto'), val('--id'), 'task.json')
      const reg = JSON.parse(readFileSync(arq, 'utf8')) as { atividades: string[] }
      writeFileSync(arq, JSON.stringify({ ...reg, atividades: [...reg.atividades, val('--atividade')] }))
    }
    return { ok: true }
  }
  const { checar, lancar } = ganchos(raiz)
  const deps = { rodarTasks, lista: () => listar(raiz), abrir: (pedido: string) => abrirAtividade(raiz, 'sandbox', { pedido, onde: 'instancia' }, checar, lancar), faltaOnboarding: false }
  const um = await entregarTask(raiz, 'sandbox', 'T1', deps)
  const dois = await entregarTask(raiz, 'sandbox', 'T2', deps)
  assert.ok(um.ok && dois.ok && um.slug !== dois.slug, 'duas tasks do mesmo projeto, duas atividades ao mesmo tempo')
  assert.ok(existsSync(join(pastaDosExecutores(raiz), `fila/at-${um.slug}.json`)) && existsSync(join(pastaDosExecutores(raiz), `fila/at-${dois.slug}.json`)))
  const tres = await entregarTask(raiz, 'sandbox', 'T3', deps)
  assert.ok(!tres.ok && tres.status === 409 && tres.codigo === 'teto-do-projeto', 'a recusa do teto chega como está')
  assert.equal(JSON.parse(readFileSync(join(raiz, 'tasks/sandbox/T3/task.json'), 'utf8')).atividades.length, 0, 'nada foi ligado à task recusada')
}
)
