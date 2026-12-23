// As duas pistas num projeto com executor: `instancia` (a atividade roda na instância do executor, `at-<slug>`, várias até o teto) e `vps`
// (roda na VPS como num projeto sem executor: tmux, `arq-<apelido>`, uma por vez). A web decide na abertura e grava `pista` no
// `atividade.json`; a regra da chave mora em servidor/sessao-chave.ts (a tabela dela está em paralelo.test.ts).

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { checarPorProjeto, lancarPorProjeto, pastaDosExecutores, situacaoDoParalelo } from '../servidor/executor.ts'
import { criarServidor } from '../servidor/http.ts'
import { estadoOnboarding } from '../servidor/onboarding.ts'
import { type AlvoDoLancamento, abrirAtividade, assumirRegistrada, criarRecebida, lerProjetos, resumirProjetos } from '../servidor/projetos.ts'
import { mandarRecado } from '../servidor/recado.ts'
import { responder } from '../servidor/respostas.ts'
import { detalhe } from '../servidor/atividades.ts'
import { raizTemporaria } from './apoio.ts'

const agoraIso = () => new Date().toISOString()
const sessoes = (raiz: string) => join(raiz, 'mikoshi-ponte/sessoes')
const filaDe = (raiz: string, chave: string) => join(pastaDosExecutores(raiz), 'fila', `${chave}.json`)
const REG = 'sandbox-2026-12-18-corrigir-o-achado'

function escreverEx(raiz: string, rel: string, conteudo: unknown) {
  const arquivo = join(pastaDosExecutores(raiz), rel)
  mkdirSync(join(arquivo, '..'), { recursive: true })
  writeFileSync(arquivo, JSON.stringify(conteudo))
}

/** `sandbox` com executor `nb1`. `noAr`: batimento de agora (com o teto); sem ele o executor está fora do ar. */
function preparar({ noAr = true, porProjeto = 3 }: { noAr?: boolean; porProjeto?: number } = {}) {
  const raiz = raizTemporaria()
  const arq = join(raiz, 'mikoshi-web/projetos.json')
  const lista = JSON.parse(readFileSync(arq, 'utf8')) as Record<string, unknown>[]
  for (const p of lista) if (p.apelido === 'sandbox') p.executor = 'nb1'
  writeFileSync(arq, JSON.stringify(lista))
  if (noAr) escreverEx(raiz, 'nb1.json', { nome: 'nb1', em: agoraIso(), versao: 2, ativas: 0, teto: { porProjeto, total: 6 } })
  return raiz
}

/** Os ganchos como o servidor os monta: o tmux de mentira diz se `mikoshi-arq-sandbox` está de pé (`tmux.viva`) e anota o que lhe pedem. */
function ganchos(raiz: string) {
  const tmux = { viva: false, log: [] as string[] }
  const checar = checarPorProjeto(raiz, async (a) => (tmux.log.push(`checar ${a}`), tmux.viva))
  const lancar = lancarPorProjeto(raiz, async (chave, _m, _s, alvo) => void tmux.log.push(`lancar ${chave}${alvo.pista ? ' (vps)' : ''}`))
  return { tmux, checar, lancar }
}

async function abrir(raiz: string, corpo: Record<string, unknown>, g = ganchos(raiz)) {
  return { r: await abrirAtividade(raiz, 'sandbox', { pedido: 'Um pedido qualquer.', ...corpo }, g.checar, g.lancar, { referencias: join(process.cwd(), 'fixtures/referencias') }), ...g }
}

const atividadeJson = (raiz: string, slug: string) => JSON.parse(readFileSync(join(raiz, 'atividades', slug, 'atividade.json'), 'utf8')) as Record<string, unknown>

function registrada(raiz: string, slug: string, extra: Record<string, unknown> = {}) {
  const pasta = join(raiz, 'atividades', slug)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido: 'sandbox', slug, titulo: 'Corrigir o achado', objetivo: 'x', estado: 'registrada', fases: [], criadaEm: agoraIso(), custoFasesUsd: 0, ...extra }))
  writeFileSync(join(pasta, 'SPEC.md'), '# rascunho\n')
}

// ------------------------------------------------------------------ a abertura

test('abrir em projeto com executor sem `onde`: fila, pista "instancia" gravada e devolvida', async () => {
  const raiz = preparar()
  const { r, tmux } = await abrir(raiz, {})
  assert.ok(r.ok && r.slug)
  assert.equal(r.pista, 'instancia')
  assert.equal(r.pistaPor, undefined)
  assert.equal(r.chave, `at-${r.slug}`)
  assert.equal(atividadeJson(raiz, r.slug).pista, 'instancia', 'explícita no arquivo')
  assert.ok(existsSync(filaDe(raiz, `at-${r.slug}`)))
  assert.deepEqual(tmux.log, [])
})

test('abrir com `onde: "instancia"` explícito é o mesmo caminho', async () => {
  const raiz = preparar()
  const { r } = await abrir(raiz, { onde: 'instancia' })
  assert.ok(r.ok && r.slug && r.pista === 'instancia' && r.pistaPor === undefined)
  assert.ok(existsSync(filaDe(raiz, `at-${r.slug}`)))
})

test('abrir com `onde: "vps"`: tmux, chave arq-, pista vps, nada na fila', async () => {
  const raiz = preparar()
  const { r, tmux } = await abrir(raiz, { onde: 'vps' })
  assert.ok(r.ok && r.slug)
  assert.deepEqual([r.pista, r.pistaPor, r.chave], ['vps', undefined, 'arq-sandbox'])
  assert.equal(atividadeJson(raiz, r.slug).pista, 'vps')
  // O tmux foi perguntado e lançado, e o alvo leva a marca da pista (é ela que desvia a fila).
  assert.deepEqual(tmux.log, ['checar sandbox', 'lancar arq-sandbox (vps)'])
  assert.equal(existsSync(join(pastaDosExecutores(raiz), 'fila')), false)
  assert.ok(existsSync(join(sessoes(raiz), 'arq-sandbox.pedido.json')))
  assert.equal(existsSync(join(sessoes(raiz), `at-${r.slug}.pedido.json`)), false)
})

test('abrir com `onde` inválido: 400 e nada gravado (em projeto com e sem executor)', async () => {
  const raiz = preparar()
  for (const onde of ['VPS', 'nuvem', 1, true, ['vps'], {}, '']) {
    const antes = readdirSync(join(raiz, 'atividades')).sort()
    const { r, tmux } = await abrir(raiz, { onde })
    assert.ok(!r.ok && r.status === 400 && r.codigo === 'onde-invalido', JSON.stringify(onde))
    assert.deepEqual(readdirSync(join(raiz, 'atividades')).sort(), antes)
    assert.deepEqual(tmux.log, [])
  }
  const lab = await abrirAtividade(raiz, 'laboratorio', { pedido: 'x', onde: 'nuvem' }, async () => false, async () => {})
  assert.ok(!lab.ok && lab.status === 400)
})

test('em projeto SEM executor `onde` é ignorado e a resposta não ganha pista', async () => {
  const raiz = preparar()
  const g = ganchos(raiz)
  for (const onde of ['vps', 'instancia'] as const) {
    const r = await abrirAtividade(raiz, 'laboratorio', { pedido: `Pedido ${onde}.`, onde }, g.checar, g.lancar)
    assert.ok(r.ok && r.pista === undefined && r.pistaPor === undefined && r.chave === 'arq-laboratorio', JSON.stringify(r))
    const arq = JSON.parse(readFileSync(join(raiz, 'atividades', r.slug!, 'atividade.json'), 'utf8')) as Record<string, unknown>
    assert.equal('pista' in arq, false, 'nenhuma pista gravada sem executor')
  }
})

test('executor fora do ar, sem `onde`: abre na VPS e diz por quê; com `onde: "vps"` não há pistaPor', async () => {
  const raiz = preparar({ noAr: false })
  const { r, tmux } = await abrir(raiz, {})
  assert.ok(r.ok && r.slug)
  assert.deepEqual([r.pista, r.pistaPor, r.chave], ['vps', 'executor-fora-do-ar', 'arq-sandbox'])
  assert.deepEqual(tmux.log, ['checar sandbox', 'lancar arq-sandbox (vps)'])
  assert.equal(existsSync(join(pastaDosExecutores(raiz), 'fila')), false)
  const raiz2 = preparar({ noAr: false })
  const { r: r2 } = await abrir(raiz2, { onde: 'vps' })
  assert.ok(r2.ok && r2.pista === 'vps' && r2.pistaPor === undefined)
})

test('modo teste força a VPS (pistaPor modo-teste), mesmo com `onde: "instancia"` e com o executor no ar', async () => {
  const raiz = preparar()
  const { r, tmux } = await abrir(raiz, { pedido: undefined, teste: { referencia: 'rein-pendencia-na-os' }, onde: 'instancia' })
  assert.ok(r.ok && r.slug, JSON.stringify(r))
  assert.deepEqual([r.pista, r.pistaPor, r.chave], ['vps', 'modo-teste', 'arq-sandbox'])
  assert.equal(existsSync(filaDe(raiz, `at-${r.slug}`)), false)
  assert.ok(tmux.log.includes('lancar arq-sandbox (vps)'))
})

test('pista vps com o tmux ocupado: 409 arquiteta-ocupada, mesmo com vaga no teto; a instância não pergunta ao tmux', async () => {
  const raiz = preparar({ porProjeto: 5 })
  const g = ganchos(raiz)
  g.tmux.viva = true
  const antes = readdirSync(join(raiz, 'atividades')).sort()
  const { r } = await abrir(raiz, { onde: 'vps' }, g)
  assert.ok(!r.ok && r.status === 409 && r.codigo === 'arquiteta-ocupada')
  assert.deepEqual(readdirSync(join(raiz, 'atividades')).sort(), antes, 'nada criado')
  const dois = await abrir(raiz, { onde: 'instancia' }, g)
  assert.ok(dois.r.ok && dois.r.pista === 'instancia', 'o tmux ocupado não segura a instância')
})

test('duas de instância vivas (teto 2) e `onde: "vps"` abre; uma vps viva e `onde: "instancia"` abre, e o teto não conta a vps', async () => {
  const raiz = preparar({ porProjeto: 2 })
  assert.ok((await abrir(raiz, {})).r.ok)
  assert.ok((await abrir(raiz, {})).r.ok)
  const cheio = await abrir(raiz, { onde: 'instancia' }) // explícito: não troca de pista, recusa no teto
  assert.ok(!cheio.r.ok && cheio.r.codigo === 'teto-do-projeto')
  const vps = await abrir(raiz, { onde: 'vps' })
  assert.ok(vps.r.ok && vps.r.pista === 'vps', JSON.stringify(vps.r))
  const projeto = lerProjetos(raiz).find((p) => p.apelido === 'sandbox')!
  assert.equal(situacaoDoParalelo(raiz, projeto)!.vivas, 2, 'a vps ativa não entra na conta')

  const raiz2 = preparar({ porProjeto: 1 })
  const v = await abrir(raiz2, { onde: 'vps' })
  assert.ok(v.r.ok)
  const i = await abrir(raiz2, { onde: 'instancia' })
  assert.ok(i.r.ok && i.r.pista === 'instancia', 'uma vps viva não gasta a única vaga do teto')
  assert.equal(situacaoDoParalelo(raiz2, lerProjetos(raiz2).find((p) => p.apelido === 'sandbox')!)!.vivas, 1)
})

test('criarRecebida na pista vps fecha a recebida vps antiga e deixa a de instância ao lado byte a byte', () => {
  const raiz = preparar()
  const antigaVps = criarRecebida(raiz, 'sandbox', 'Pedido vps antigo.', new Date(), 'vps')
  const instancia = criarRecebida(raiz, 'sandbox', 'Pedido de instância.', new Date(), 'instancia')
  const semPista = criarRecebida(raiz, 'sandbox', 'Pedido de instância sem marca.')
  // A "sem marca" é a de antes das duas pistas: o arquivo não tem o campo.
  const arqSem = join(semPista.pasta, 'atividade.json')
  const semCampo = { ...JSON.parse(readFileSync(arqSem, 'utf8')) }
  delete semCampo.pista
  writeFileSync(arqSem, JSON.stringify(semCampo, null, 2))
  const bytes = (p: string) => [readFileSync(join(p, 'atividade.json'), 'utf8'), readFileSync(join(p, 'historico.md'), 'utf8')]
  const antes = [bytes(instancia.pasta), bytes(semPista.pasta)]

  const nova = criarRecebida(raiz, 'sandbox', 'Pedido vps novo.', new Date(), 'vps')
  assert.deepEqual([bytes(instancia.pasta), bytes(semPista.pasta)], antes, 'as de instância ficaram intactas')
  assert.equal(existsSync(antigaVps.pasta), false, 'a vps antiga saiu de atividades/')
  const fechada = JSON.parse(readFileSync(join(raiz, 'backlog', antigaVps.slug, 'atividade.json'), 'utf8')) as Record<string, unknown>
  assert.deepEqual([fechada.estado, fechada.respondida, fechada.pista], ['concluida', true, 'vps'])
  assert.ok(existsSync(nova.pasta))
  // Pedido de instância novo não fecha ninguém, nem a vps.
  const vpsAgora = nova
  criarRecebida(raiz, 'sandbox', 'Outro de instância.', new Date(), 'instancia')
  assert.ok(existsSync(vpsAgora.pasta))
})

// ------------------------------------------------------------------ responder, recado e cancelar

test('responder cartão de atividade vps em projeto com executor: lê e grava em arq-, relança pelo tmux', async () => {
  const raiz = preparar()
  const g = ganchos(raiz)
  const { r: aberta } = await abrir(raiz, { onde: 'vps' }, g)
  assert.ok(aberta.ok && aberta.slug)
  const slug = aberta.slug
  writeFileSync(join(sessoes(raiz), 'arq-sandbox.pergunta.json'), JSON.stringify({ id: '111', tipo: 'pergunta', texto: 'Qual caminho?', opcoes: [{ rotulo: 'A' }, { rotulo: 'B' }] }))
  assert.equal(detalhe(raiz, slug)?.pergunta?.id, '111', 'o cartão é lido de arq-')

  // Sessão de pé (tmux): a resposta vai para arq-sandbox.resposta.json.
  g.tmux.viva = true
  const viva = await responder(raiz, slug, { tipo: 'pergunta', perguntaId: '111', opcao: 'A' }, g.checar, g.lancar)
  assert.ok(viva.ok && !viva.relancada, JSON.stringify(viva))
  assert.equal(JSON.parse(readFileSync(join(sessoes(raiz), 'arq-sandbox.resposta.json'), 'utf8')).id, '111')
  assert.equal(existsSync(join(sessoes(raiz), `at-${slug}.resposta.json`)), false)
  assert.equal(existsSync(filaDe(raiz, `at-${slug}`)), false)

  // Sessão parada: relança pelo tmux (nunca pela fila), com a pista no alvo.
  rmSync(join(sessoes(raiz), 'arq-sandbox.resposta.json'), { force: true })
  g.tmux.viva = false
  g.tmux.log.length = 0
  const parada = await responder(raiz, slug, { tipo: 'pergunta', perguntaId: '111', opcao: 'B' }, g.checar, g.lancar)
  assert.ok(parada.ok && parada.relancada, JSON.stringify(parada))
  assert.deepEqual(g.tmux.log, ['checar sandbox', 'lancar arq-sandbox (vps)'])
  assert.equal(existsSync(join(pastaDosExecutores(raiz), 'fila')), false)
})

test('o relançamento de uma atividade vps leva o alvo com a pista e o estado DELA, não o de uma de instância do mesmo projeto', async () => {
  const raiz = preparar()
  const g = ganchos(raiz)
  const { r: inst } = await abrir(raiz, { onde: 'instancia' }, g)
  const { r: vps } = await abrir(raiz, { onde: 'vps' }, g)
  assert.ok(inst.ok && vps.ok && inst.slug && vps.slug)
  // A de instância (aparece primeiro no projeto) já está executando; a vps ainda é recebida: o modelo vem do estado da vps (Opus).
  const arq = join(raiz, 'atividades', inst.slug, 'atividade.json')
  writeFileSync(arq, JSON.stringify({ ...JSON.parse(readFileSync(arq, 'utf8')), estado: 'executando' }))
  writeFileSync(join(sessoes(raiz), 'arq-sandbox.jsonl'), `${JSON.stringify({ event: 'sessao', sessionId: 'sess-v', modelo: 'claude-sonnet-x' })}\n`)
  writeFileSync(join(sessoes(raiz), 'arq-sandbox.pergunta.json'), JSON.stringify({ id: '9', tipo: 'pergunta', texto: 'Qual?', opcoes: [{ rotulo: 'A' }] }))
  const chamadas: { chave: string; modelo: string; alvo: AlvoDoLancamento }[] = []
  const r = await responder(raiz, vps.slug, { tipo: 'pergunta', perguntaId: '9', opcao: 'A' }, async () => false, async (chave, modelo, _s, alvo) => void chamadas.push({ chave, modelo, alvo }))
  assert.ok(r.ok && r.relancada, JSON.stringify(r))
  assert.equal(chamadas[0]!.chave, 'arq-sandbox')
  assert.deepEqual(chamadas[0]!.alvo, { apelido: 'sandbox', pista: 'vps' })
  assert.match(chamadas[0]!.modelo, /opus/, 'o estado da vps (recebida) é antes do gate: Opus, e não o `executando` da outra')
})

test('recado a atividade vps com o executor fora do ar não fala do executor e relança pelo tmux', async () => {
  const raiz = preparar({ noAr: false })
  const g = ganchos(raiz)
  const { r } = await abrir(raiz, {}, g)
  assert.ok(r.ok && r.pista === 'vps')
  g.tmux.log.length = 0
  const rec = await mandarRecado(raiz, r.slug!, { texto: 'olhe a fase 2' }, g.checar, g.lancar)
  assert.ok(rec.ok && rec.entrega === 'relancada', JSON.stringify(rec))
  assert.doesNotMatch(rec.mensagem, /executor/)
  assert.deepEqual(g.tmux.log, ['checar sandbox', 'lancar arq-sandbox (vps)'])
})

// ------------------------------------------------------------------ assumir registrada

test('assumir com `onde: "vps"`: a casca nasce pelo caminho dos projetos sem executor, com pista vps, no tmux', async () => {
  const raiz = preparar()
  registrada(raiz, REG)
  const g = ganchos(raiz)
  const r = await assumirRegistrada(raiz, REG, g.checar, g.lancar, { onde: 'vps' })
  assert.ok(r.ok && r.casca && r.atividade, JSON.stringify(r))
  assert.deepEqual([r.pista, r.pistaPor], ['vps', undefined])
  assert.notEqual(r.atividade, REG, 'é uma casca nova, não a registrada')
  assert.equal(atividadeJson(raiz, r.atividade!).pista, 'vps')
  assert.equal(atividadeJson(raiz, REG).estado, 'registrada', 'a registrada de origem fica como está')
  assert.deepEqual(g.tmux.log, ['checar sandbox', 'lancar arq-sandbox (vps)'])
  assert.equal(existsSync(filaDe(raiz, `at-${REG}`)), false)
})

test('assumir com `onde: "instancia"` (e sem `onde`): chave at- da própria registrada, pista gravada nela, fila', async () => {
  for (const corpo of [{ onde: 'instancia' }, {}]) {
    const raiz = preparar()
    registrada(raiz, REG, corpo.onde ? {} : { pista: 'vps' }) // uma pista torta de antes não pode desviar a instância
    const g = ganchos(raiz)
    const r = await assumirRegistrada(raiz, REG, g.checar, g.lancar, corpo)
    assert.ok(r.ok && !r.casca && r.atividade === REG, JSON.stringify(r))
    assert.deepEqual([r.pista, r.pistaPor], ['instancia', undefined])
    assert.equal(atividadeJson(raiz, REG).pista, 'instancia')
    assert.ok(existsSync(filaDe(raiz, `at-${REG}`)))
    assert.deepEqual(g.tmux.log, [])
  }
})

test('assumir com `onde` inválido: 400; com o executor fora do ar vira vps com pistaPor', async () => {
  const raiz = preparar()
  registrada(raiz, REG)
  const g = ganchos(raiz)
  const ruim = await assumirRegistrada(raiz, REG, g.checar, g.lancar, { onde: 'nuvem' })
  assert.ok(!ruim.ok && ruim.status === 400 && ruim.codigo === 'onde-invalido')
  const raiz2 = preparar({ noAr: false })
  registrada(raiz2, REG)
  const g2 = ganchos(raiz2)
  const r = await assumirRegistrada(raiz2, REG, g2.checar, g2.lancar)
  assert.ok(r.ok && r.casca, JSON.stringify(r))
  assert.deepEqual([r.pista, r.pistaPor], ['vps', 'executor-fora-do-ar'])
  assert.equal(existsSync(join(pastaDosExecutores(raiz2), 'fila')), false)
})

// ------------------------------------------------------------------ o onboarding divide a chave arq- com a pista vps

function comOnboardingPendente(raiz: string) {
  const arq = join(raiz, 'mikoshi-web/projetos.json')
  const lista = JSON.parse(readFileSync(arq, 'utf8')) as Record<string, unknown>[]
  for (const p of lista) if (p.apelido === 'sandbox') p.criadoEm = '2026-12-01T10:00:00.000Z'
  writeFileSync(arq, JSON.stringify(lista))
  assert.equal(estadoOnboarding(raiz, 'sandbox').falta, true, 'o projeto precisa de onboarding')
}

test('abrir na pista vps com a sessão remota arq- do onboarding viva ou na fila: 409 onboarding-em-andamento', async () => {
  const raiz = preparar()
  const antes = readdirSync(join(raiz, 'atividades')).sort()
  escreverEx(raiz, 'vivas/arq-sandbox.json', { chave: 'arq-sandbox', apelido: 'sandbox', instancia: 'i1', ponte: 'de-pe', em: agoraIso(), pedidoId: 'p1' })
  const viva = await abrir(raiz, { onde: 'vps' })
  assert.ok(!viva.r.ok && viva.r.status === 409 && viva.r.codigo === 'onboarding-em-andamento')
  assert.deepEqual(viva.tmux.log, [])

  const raiz2 = preparar()
  escreverEx(raiz2, 'fila/arq-sandbox.json', { id: '1', chave: 'arq-sandbox', apelido: 'sandbox', em: agoraIso() })
  const fila = await abrir(raiz2, { onde: 'vps' })
  assert.ok(!fila.r.ok && fila.r.codigo === 'onboarding-em-andamento')
  assert.deepEqual(readdirSync(join(raiz, 'atividades')).sort(), antes)
  // A instância não tem esse conflito: a chave dela é at-<slug>.
  assert.ok((await abrir(raiz2, { onde: 'instancia' })).r.ok)
})

test('o onboarding (pedido na fila) é recusado enquanto o tmux arq- está de pé, e sobe quando ele desce', async () => {
  const raiz = preparar()
  comOnboardingPendente(raiz)
  const g = ganchos(raiz)
  g.tmux.viva = true
  const bloqueado = await abrir(raiz, { onde: 'instancia' }, g)
  assert.ok(!bloqueado.r.ok && bloqueado.r.status === 409 && bloqueado.r.codigo === 'pista-vps-ocupada', JSON.stringify(bloqueado.r))
  g.tmux.viva = false
  const livre = await abrir(raiz, { onde: 'instancia' }, g)
  assert.ok(livre.r.ok && livre.r.onboarding === true && livre.r.pista === 'instancia', JSON.stringify(livre.r))
  assert.ok(existsSync(filaDe(raiz, 'arq-sandbox')), 'o onboarding foi para a fila do executor, com a chave arq-')
})

test('pista vps num projeto que precisa de onboarding: 409 onboarding-na-instancia (executor fora do ar: 503)', async () => {
  const raiz = preparar()
  comOnboardingPendente(raiz)
  const { r } = await abrir(raiz, { onde: 'vps' })
  assert.ok(!r.ok && r.status === 409 && r.codigo === 'onboarding-na-instancia', JSON.stringify(r))
  const raiz2 = preparar({ noAr: false })
  comOnboardingPendente(raiz2)
  const fora = await abrir(raiz2, {})
  assert.ok(!fora.r.ok && fora.r.status === 503 && fora.r.codigo === 'executor-fora-do-ar', JSON.stringify(fora.r))
})

test('POST onboarding/refazer é recusado com o tmux arq- de pé (pista-vps-ocupada)', async () => {
  const raiz = preparar()
  comOnboardingPendente(raiz)
  const tmuxViva = { v: true }
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => true, checarSessao: async () => tmuxViva.v, lancar: async () => {}, despachoMs: 0, acompanhamentoMs: 0, systemd: null })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const post = (caminho: string, corpo: unknown) => fetch(`${base}${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  const r = await post('/api/projetos/sandbox/onboarding', { acao: 'refazer' })
  assert.equal(r.status, 409)
  assert.equal(((await r.json()) as { erro: string }).erro, 'pista-vps-ocupada')
  tmuxViva.v = false
  assert.equal((await post('/api/projetos/sandbox/onboarding', { acao: 'refazer' })).status, 202)
})

// ------------------------------------------------------------------ as rotas e o resumo

test('as rotas: abrir devolve pista/pistaPor, `onde` inválido é 400, e a rota de assumir aceita `onde`', async () => {
  const raiz = preparar({ noAr: false })
  registrada(raiz, REG)
  const lancados: string[] = []
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => true, checarSessao: async () => false, lancar: async (chave) => void lancados.push(chave), despachoMs: 0, acompanhamentoMs: 0, systemd: null })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const post = (caminho: string, corpo: unknown) => fetch(`${base}${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })

  const ruim = await post('/api/projetos/sandbox/atividades', { pedido: 'x', onde: 'nuvem' })
  assert.equal(ruim.status, 400)
  const a = await post('/api/projetos/sandbox/atividades', { pedido: 'Abrir sem executor no ar.' })
  assert.equal(a.status, 202)
  const j = (await a.json()) as { pista: string; pistaPor: string }
  assert.deepEqual([j.pista, j.pistaPor], ['vps', 'executor-fora-do-ar'])
  assert.deepEqual(lancados, ['arq-sandbox'])

  const raiz2 = preparar()
  registrada(raiz2, REG)
  const s2 = criarServidor({ raiz: raiz2, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => true, checarSessao: async () => false, lancar: async () => {}, despachoMs: 0, acompanhamentoMs: 0, systemd: null })
  await new Promise<void>((ok) => s2.listen(0, '127.0.0.1', ok))
  after(() => {
    s2.closeAllConnections()
    s2.close()
  })
  const base2 = `http://127.0.0.1:${(s2.address() as AddressInfo).port}`
  const ruimAssumir = await fetch(`${base2}/api/atividades/${REG}/assumir`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ onde: 'nuvem' }) })
  assert.equal(ruimAssumir.status, 400)
  const ok = await fetch(`${base2}/api/atividades/${REG}/assumir`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ onde: 'instancia' }) })
  assert.equal(ok.status, 200)
  assert.equal(((await ok.json()) as { pista: string }).pista, 'instancia')
})

test('resumo: `paralelo.vivas` conta só a instância, e o projeto com executor ganha `vps.viva`; a vps ativa o põe em trabalhando', async () => {
  const raiz = preparar()
  const g = ganchos(raiz)
  await abrir(raiz, { onde: 'instancia' }, g)
  await abrir(raiz, { onde: 'vps' }, g)
  const resumo = async () => (await resumirProjetos(raiz, g.checar)).find((p) => p.apelido === 'sandbox')!
  g.tmux.viva = false
  let p = await resumo()
  assert.equal(p.paralelo!.vivas, 1)
  assert.deepEqual(p.vps, { viva: false })
  g.tmux.viva = true
  p = await resumo()
  assert.equal(p.vps!.viva, true)
  assert.equal(p.arquiteta, 'trabalhando')
  const lab = (await resumirProjetos(raiz, g.checar)).find((x) => x.apelido === 'laboratorio')!
  assert.equal(lab.vps, undefined, 'projeto sem executor não ganha o campo')
})

// ------------------------------------------------------------------ a plataforma escolhe a pista (20/12/2026)

const ocupadas = (raiz: string) => readdirSync(join(raiz, 'atividades')).sort()

test('sem `onde`, teto cheio e VPS livre: abre na VPS com pistaPor "instancia-cheia"', async () => {
  const raiz = preparar({ porProjeto: 1 })
  assert.ok((await abrir(raiz, {})).r.ok)
  const { r, tmux } = await abrir(raiz, {})
  assert.ok(r.ok && r.slug, JSON.stringify(r))
  assert.deepEqual([r.pista, r.pistaPor, r.chave], ['vps', 'instancia-cheia', 'arq-sandbox'])
  assert.equal(atividadeJson(raiz, r.slug!).pista, 'vps')
  assert.ok(tmux.log.includes('lancar arq-sandbox (vps)'))
})

test('sem `onde`, teto cheio e VPS ocupada: 409 com uma mensagem que diz o que ocupa cada pista, e nada criado', async () => {
  const raiz = preparar({ porProjeto: 1 })
  const g = ganchos(raiz)
  assert.ok((await abrir(raiz, {}, g)).r.ok)
  g.tmux.viva = true
  const antes = ocupadas(raiz)
  const { r } = await abrir(raiz, {}, g)
  assert.ok(!r.ok && r.status === 409 && r.codigo === 'sem-pista-livre', JSON.stringify(r))
  assert.match(r.mensagem, /1 de 1 atividades do sandbox/)
  assert.match(r.mensagem, /VPS tem uma atividade andando/)
  assert.match(r.mensagem, /sem perguntar onde/)
  assert.deepEqual(ocupadas(raiz), antes)
})

test('`onde` explícito não troca de pista: instância cheia recusa no teto, VPS ocupada recusa como sempre', async () => {
  const raiz = preparar({ porProjeto: 1 })
  const g = ganchos(raiz)
  assert.ok((await abrir(raiz, { onde: 'instancia' }, g)).r.ok)
  const i = await abrir(raiz, { onde: 'instancia' }, g)
  assert.ok(!i.r.ok && i.r.codigo === 'teto-do-projeto')
  g.tmux.viva = true
  const v = await abrir(raiz, { onde: 'vps' }, g)
  assert.ok(!v.r.ok && v.r.codigo === 'arquiteta-ocupada')
})

test('o teto do executor (somando projetos) cheio também manda a abertura sem `onde` para a VPS', async () => {
  const raiz = preparar({ porProjeto: 5 })
  escreverEx(raiz, 'nb1.json', { nome: 'nb1', em: agoraIso(), versao: 2, ativas: 0, teto: { porProjeto: 5, total: 1 } })
  assert.ok((await abrir(raiz, {})).r.ok)
  const { r } = await abrir(raiz, {})
  assert.ok(r.ok && r.pista === 'vps' && r.pistaPor === 'instancia-cheia', JSON.stringify(r))
})

test('executor fora do ar com a VPS ocupada, sem `onde`: segue recusando como antes (arquiteta-ocupada)', async () => {
  const raiz = preparar({ noAr: false })
  const g = ganchos(raiz)
  g.tmux.viva = true
  const { r } = await abrir(raiz, {}, g)
  assert.ok(!r.ok && r.codigo === 'arquiteta-ocupada')
})

test('assumir sem `onde`: vaga na instância abre lá; teto cheio e VPS livre abre na VPS com o motivo; as duas ocupadas recusam', async () => {
  const raiz = preparar({ porProjeto: 1 })
  registrada(raiz, REG)
  const g = ganchos(raiz)
  const livre = await assumirRegistrada(raiz, REG, g.checar, g.lancar, {})
  assert.ok(livre.ok && !livre.casca && livre.pista === 'instancia' && livre.pistaPor === undefined, JSON.stringify(livre))

  const outra = 'sandbox-2026-12-18-outra'
  registrada(raiz, outra) // a anterior já ocupa a única vaga
  const cheio = await assumirRegistrada(raiz, outra, g.checar, g.lancar, {})
  assert.ok(cheio.ok && cheio.casca && cheio.pista === 'vps' && cheio.pistaPor === 'instancia-cheia', JSON.stringify(cheio))
  assert.equal(atividadeJson(raiz, cheio.atividade!).pista, 'vps')

  g.tmux.viva = true
  const terceira = 'sandbox-2026-12-18-terceira'
  registrada(raiz, terceira)
  const nada = await assumirRegistrada(raiz, terceira, g.checar, g.lancar, {})
  assert.ok(!nada.ok && nada.status === 409 && nada.codigo === 'sem-pista-livre', JSON.stringify(nada))
  assert.match(nada.mensagem, /VPS tem uma atividade andando/)
  assert.equal(atividadeJson(raiz, terceira).estado, 'registrada')
})

test('assumir com `onde: "instancia"` explícito e o teto cheio: recusa no teto, não cai na VPS', async () => {
  const raiz = preparar({ porProjeto: 1 })
  registrada(raiz, REG)
  registrada(raiz, 'sandbox-2026-12-18-outra')
  const g = ganchos(raiz)
  assert.ok((await assumirRegistrada(raiz, REG, g.checar, g.lancar, { onde: 'instancia' })).ok)
  const r = await assumirRegistrada(raiz, 'sandbox-2026-12-18-outra', g.checar, g.lancar, { onde: 'instancia' })
  assert.ok(!r.ok && r.codigo === 'teto-do-projeto', JSON.stringify(r))
})

// A exceção da prova (22/12/2026) saiu: `prova: true` e `tipo: 'verificacao'` seguem a escolha comum. O campo ainda é aceito porque sessões de
// conversa abertas antes mandam `prova: true`.
test('assumir com `prova: true` sem `onde`: segue a regra comum (vaga → instância; cheio e VPS livre → VPS instancia-cheia; tudo ocupado → sem-pista-livre)', async () => {
  const raiz = preparar({ porProjeto: 1 })
  registrada(raiz, REG)
  const g = ganchos(raiz)
  const livre = await assumirRegistrada(raiz, REG, g.checar, g.lancar, { prova: true })
  assert.ok(livre.ok && !livre.casca && livre.pista === 'instancia' && livre.pistaPor === undefined, JSON.stringify(livre))
  assert.equal(existsSync(filaDe(raiz, `at-${REG}`)), true)

  const outra = 'sandbox-2026-12-18-prova'
  registrada(raiz, outra) // a anterior já ocupa a única vaga
  const cheio = await assumirRegistrada(raiz, outra, g.checar, g.lancar, { prova: true })
  assert.ok(cheio.ok && cheio.casca && cheio.pista === 'vps' && cheio.pistaPor === 'instancia-cheia', JSON.stringify(cheio))

  g.tmux.viva = true
  const terceira = 'sandbox-2026-12-18-terceira'
  registrada(raiz, terceira)
  const antes = ocupadas(raiz)
  const nada = await assumirRegistrada(raiz, terceira, g.checar, g.lancar, { prova: true })
  assert.ok(!nada.ok && nada.status === 409 && nada.codigo === 'sem-pista-livre', JSON.stringify(nada))
  assert.deepEqual(ocupadas(raiz), antes)
  assert.equal(atividadeJson(raiz, terceira).estado, 'registrada')
})

test('assumir com `prova: true` e `onde: "vps"` explícito continua na VPS', async () => {
  const raiz = preparar({ porProjeto: 3 })
  registrada(raiz, REG)
  const g = ganchos(raiz)
  const r = await assumirRegistrada(raiz, REG, g.checar, g.lancar, { prova: true, onde: 'vps' })
  assert.ok(r.ok && r.casca && r.pista === 'vps' && r.pistaPor === undefined, JSON.stringify(r))
  assert.equal(existsSync(filaDe(raiz, `at-${REG}`)), false)
})

test('assumir sem `prova` (ou `prova: false`): como antes, a instância com vaga', async () => {
  for (const corpo of [{}, { prova: false }]) {
    const raiz = preparar({ porProjeto: 3 })
    registrada(raiz, REG)
    const g = ganchos(raiz)
    const r = await assumirRegistrada(raiz, REG, g.checar, g.lancar, corpo)
    assert.ok(r.ok && !r.casca && r.pista === 'instancia', JSON.stringify(r))
  }
})

test('assumir registrada com `tipo: "verificacao"` segue a regra comum (instância com vaga; cheio e VPS livre → VPS; tudo ocupado → sem-pista-livre)', async () => {
  const raiz = preparar({ porProjeto: 1 })
  registrada(raiz, REG, { tipo: 'verificacao' })
  const g = ganchos(raiz)
  const livre = await assumirRegistrada(raiz, REG, g.checar, g.lancar, {})
  assert.ok(livre.ok && !livre.casca && livre.pista === 'instancia', JSON.stringify(livre))

  const outra = 'sandbox-2026-12-18-verif'
  registrada(raiz, outra, { tipo: 'verificacao' })
  const cheio = await assumirRegistrada(raiz, outra, g.checar, g.lancar, {})
  assert.ok(cheio.ok && cheio.casca && cheio.pista === 'vps' && cheio.pistaPor === 'instancia-cheia', JSON.stringify(cheio))

  g.tmux.viva = true
  const terceira = 'sandbox-2026-12-18-verif2'
  registrada(raiz, terceira, { tipo: 'verificacao' })
  const nada = await assumirRegistrada(raiz, terceira, g.checar, g.lancar, {})
  assert.ok(!nada.ok && nada.status === 409 && nada.codigo === 'sem-pista-livre', JSON.stringify(nada))
})

test('`prova` que não é booleano: 400 prova-invalida, nada gravado (abrir e assumir)', async () => {
  const raiz = preparar()
  registrada(raiz, REG)
  const g = ganchos(raiz)
  for (const prova of ['true', 1, {}, ['x']]) {
    const antes = ocupadas(raiz)
    const { r } = await abrir(raiz, { prova }, g)
    assert.ok(!r.ok && r.status === 400 && r.codigo === 'prova-invalida', JSON.stringify(prova))
    const a = await assumirRegistrada(raiz, REG, g.checar, g.lancar, { prova })
    assert.ok(!a.ok && a.status === 400 && a.codigo === 'prova-invalida', JSON.stringify(prova))
    assert.deepEqual(ocupadas(raiz), antes)
  }
})

test('abrir com `prova: true` sem `onde`: regra comum (vaga → instância; cheio e VPS livre → VPS instancia-cheia; tudo ocupado → sem-pista-livre); `onde: "vps"` manda', async () => {
  const raiz = preparar({ porProjeto: 1 })
  const g = ganchos(raiz)
  const i = await abrir(raiz, { prova: true }, g)
  assert.ok(i.r.ok && i.r.pista === 'instancia' && i.r.pistaPor === undefined, JSON.stringify(i.r))
  const cheio = await abrir(raiz, { prova: true }, g)
  assert.ok(cheio.r.ok && cheio.r.pista === 'vps' && cheio.r.pistaPor === 'instancia-cheia', JSON.stringify(cheio.r))
  g.tmux.viva = true
  const antes = ocupadas(raiz)
  const nada = await abrir(raiz, { prova: true }, g)
  assert.ok(!nada.r.ok && nada.r.status === 409 && nada.r.codigo === 'sem-pista-livre', JSON.stringify(nada.r))
  assert.deepEqual(ocupadas(raiz), antes, 'nada é criado')

  const raiz2 = preparar({ porProjeto: 3 })
  const v = await abrir(raiz2, { prova: true, onde: 'vps' })
  assert.ok(v.r.ok && v.r.pista === 'vps', JSON.stringify(v.r))
  const falsa = await abrir(raiz2, { prova: false })
  assert.ok(falsa.r.ok && falsa.r.pista === 'instancia')
})

test('modo teste sem `onde` continua na VPS mesmo com vaga na instância', async () => {
  const raiz = preparar({ porProjeto: 3 })
  const { r } = await abrir(raiz, { pedido: undefined, teste: { referencia: 'rein-pendencia-na-os' } })
  assert.ok(r.ok && r.pista === 'vps' && r.pistaPor === 'modo-teste', JSON.stringify(r))
})
