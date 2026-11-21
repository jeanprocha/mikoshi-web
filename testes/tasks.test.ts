import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { Resumo } from '../compartilhado/tipos.ts'
import { listar } from '../servidor/atividades.ts'
import { criarServidor } from '../servidor/http.ts'
import { comentarNaTask, criarTask, detalheDaTask, lerTasksDoProjeto, mudarStatusDaTask } from '../servidor/tasks.ts'
import type { RodarTasks } from '../servidor/tasks-do-azure.ts'
import { lerProjetos } from '../servidor/projetos.ts'
import { raizTemporaria, esperar } from './apoio.ts'

// As atividades das fixtures (vide `listar`): rein tem uma em `revisao` (ativa, sem pergunta) e uma só `registrada`;
// laboratorio tem uma `executando` com pergunta aberta e três concluídas no backlog.
const EXECUTANDO = 'rein-2026-10-27-tarefas-vencidas-na-listagem'
const REGISTRADA = 'rein-2026-10-27-readme-vencidas-e-todas'
const COM_PERGUNTA = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
const CONCLUIDA = 'laboratorio-2026-09-15-tarefas-vencidas-na-listagem'
const CANCELADA = 'laboratorio-2026-09-14-renomear-uma-tarefa'

/** Raiz das fixtures com os projetos `rein` e `laboratorio`, e uma atividade do backlog marcada como cancelada. */
function mundo() {
  const raiz = raizTemporaria()
  // As fixtures agora trazem tasks de exemplo no `laboratorio` (scripts/montar-tasks.mjs, para a tela). Estes testes montam as suas
  // próprias tasks, e as de exemplo citam as mesmas atividades: começam do zero.
  rmSync(join(raiz, 'tasks'), { recursive: true, force: true })
  writeFileSync(
    join(raiz, 'mikoshi-web', 'projetos.json'),
    JSON.stringify([
      { apelido: 'rein', pasta: '/tmp/rein' },
      { apelido: 'laboratorio', pasta: '/tmp/laboratorio' }
    ])
  )
  const arq = join(raiz, 'backlog', CANCELADA, 'atividade.json')
  writeFileSync(arq, JSON.stringify({ ...JSON.parse(readFileSync(arq, 'utf8')), estado: 'cancelada' }))
  return raiz
}

const pasta = (raiz: string, apelido: string, id: string) => join(raiz, 'tasks', apelido, id)
function gravarTask(raiz: string, apelido: string, id: string, extra: Record<string, unknown> = {}, nomeDaPasta = id) {
  const dir = pasta(raiz, apelido, nomeDaPasta)
  mkdirSync(dir, { recursive: true })
  const reg = { v: 1, id, apelido, titulo: `Task ${id}`, status: 'nova', origem: { tipo: 'jean' }, pai: null, azure: null, spec: null, atividades: [], criadaEm: '2026-11-21T10:00:00.000Z', mudouEm: '2026-11-21T10:00:00.000Z', ...extra }
  writeFileSync(join(dir, 'task.json'), typeof extra.__cru === 'string' ? extra.__cru : JSON.stringify(reg))
}

// ------------------------------------------------------------------ leitura

test('ordem natural: cards antes de P antes de T; pai antes das filhas; T2 antes de T10', () => {
  const raiz = mundo()
  for (const id of ['T10', 'T2', 'P3', '22277', '22276.2', '22276', '22276.10', '22276.1', 'P12', '100']) gravarTask(raiz, 'rein', id)
  const r = lerTasksDoProjeto(raiz, 'rein', listar(raiz))
  assert.deepEqual(r.tasks.map((t) => t.id), ['100', '22276', '22276.1', '22276.2', '22276.10', '22277', 'P3', 'P12', 'T2', 'T10'])
})

test('registro torto e pasta sem task.json são pulados; a tela não cai', () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', 'T1')
  mkdirSync(pasta(raiz, 'rein', 'T2'), { recursive: true }) // criação interrompida: sem task.json
  mkdirSync(pasta(raiz, 'rein', 'nao-e-id'), { recursive: true })
  gravarTask(raiz, 'rein', 'T3', { __cru: '{ json ruim' })
  gravarTask(raiz, 'rein', 'T4', { id: 'T9' }) // id diferente do nome da pasta
  gravarTask(raiz, 'rein', 'T5', { status: 'inventado' })
  gravarTask(raiz, 'rein', 'T6', { titulo: 42 })
  gravarTask(raiz, 'rein', 'T7', { atividades: 'x' })
  gravarTask(raiz, 'rein', 'T8', { __cru: '[]' })
  const r = lerTasksDoProjeto(raiz, 'rein', listar(raiz))
  assert.deepEqual(r.tasks.map((t) => t.id), ['T1'])
  assert.equal(detalheDaTask(raiz, 'rein', 'T4', listar(raiz)), null)
  assert.equal(lerTasksDoProjeto(raiz, 'sem-pasta', listar(raiz)).tasks.length, 0)
})

test('status exibido: cada ramo da regra do statusAtual da ponte', () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', 'T1', { status: 'aberta', atividades: [EXECUTANDO] })
  gravarTask(raiz, 'rein', 'T2', { status: 'aberta', atividades: [REGISTRADA] })
  gravarTask(raiz, 'rein', 'T3', { status: 'aberta', atividades: ['slug-que-nao-existe'] })
  gravarTask(raiz, 'rein', 'T4', { status: 'aberta', atividades: [] })
  gravarTask(raiz, 'rein', 'T5', { status: 'aberta', atividades: [CONCLUIDA, EXECUTANDO] }) // vale o ÚLTIMO slug
  gravarTask(raiz, 'laboratorio', 'T1', { status: 'aberta', atividades: [COM_PERGUNTA] })
  gravarTask(raiz, 'laboratorio', 'T2', { status: 'aberta', atividades: [CONCLUIDA] })
  gravarTask(raiz, 'laboratorio', 'T3', { status: 'aberta', atividades: [CANCELADA] })
  const lista = listar(raiz)
  const rein = Object.fromEntries(lerTasksDoProjeto(raiz, 'rein', lista).tasks.map((t) => [t.id, t]))
  const lab = Object.fromEntries(lerTasksDoProjeto(raiz, 'laboratorio', lista).tasks.map((t) => [t.id, t]))
  assert.equal(rein.T1!.status, 'executando', 'viva ativa sem pergunta')
  assert.equal(rein.T1!.gravado, 'aberta')
  assert.equal(rein.T1!.atividade?.slug, EXECUTANDO)
  assert.equal(rein.T2!.status, 'aberta', 'viva só registrada: vale o gravado')
  assert.equal(rein.T3!.status, 'aberta', 'pasta sumida')
  assert.equal(rein.T3!.atividade, null)
  assert.equal(rein.T4!.status, 'aberta', 'sem atividade')
  assert.equal(rein.T5!.status, 'executando')
  assert.equal(lab.T1!.status, 'espera-voce', 'viva com pergunta aberta')
  assert.equal(lab.T2!.status, 'finalizada', 'backlog concluída')
  assert.equal(lab.T3!.status, 'aberta', 'backlog cancelada: vale o gravado')
  assert.equal(lab.T3!.atividade?.local, 'backlog')
})

test('semTask: as atividades do projeto que nenhuma task cita, na ordem da lista', () => {
  const raiz = mundo()
  gravarTask(raiz, 'laboratorio', 'T1', { atividades: [CONCLUIDA] })
  gravarTask(raiz, 'rein', 'T1', { atividades: [EXECUTANDO] })
  const lista = listar(raiz)
  const lab = lerTasksDoProjeto(raiz, 'laboratorio', lista).semTask
  const esperado = [...lista.emCurso, ...lista.backlog].filter((a: Resumo) => a.apelido === 'laboratorio' && a.slug !== CONCLUIDA).map((a) => a.slug)
  assert.deepEqual(lab, esperado)
  assert.ok(lab.includes(COM_PERGUNTA) && !lab.includes(CONCLUIDA))
  assert.deepEqual(lerTasksDoProjeto(raiz, 'rein', lista).semTask, [REGISTRADA], 'a de outro projeto não entra; a citada sai')
})

test('azure: só itens e a última leitura reduzida, sem a organização; null sem configuração', () => {
  const raiz = mundo()
  assert.equal(lerTasksDoProjeto(raiz, 'rein', listar(raiz)).azure, null)
  mkdirSync(join(raiz, 'tasks', 'rein'), { recursive: true })
  writeFileSync(join(raiz, 'tasks', 'rein', '.azure.json'), JSON.stringify({ projeto: 'Ctrl-e 7', itens: [22068], responsavel: 'Maria' }))
  assert.deepEqual(lerTasksDoProjeto(raiz, 'rein', listar(raiz)).azure, { itens: [22068], ultima: null })
  writeFileSync(join(raiz, 'tasks', 'rein', '.azure-estado.json'), JSON.stringify({ ultima: { em: '2026-11-21T12:00:00.000Z', ok: false, mensagem: 'caiu', cards: 3, criadas: ['1'] }, vistos: {} }))
  const r = lerTasksDoProjeto(raiz, 'rein', listar(raiz))
  assert.deepEqual(r.azure, { itens: [22068], ultima: { em: '2026-11-21T12:00:00.000Z', ok: false, mensagem: 'caiu' } })
  assert.equal(r.moduloDasTasks, false)
  assert.ok(!JSON.stringify(r).includes('organizacao'))
})

test('detalhe: pedido, SPEC, retrato, eventos na ordem, linha torta pulada; id inválido não toca o disco', () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', '22276', { pedido: 'Faça isto', azure: { id: 22276, titulo: 'Card', estado: 'Active', pai: 22068 }, spec: { em: '2026-11-21T11:00:00.000Z', por: 'po', tipo: 'codigo', porte: 'p', criterios: 3, sha256: 'x' }, perguntas: ['q?'], motivo: 'porque' })
  const dir = pasta(raiz, 'rein', '22276')
  writeFileSync(join(dir, 'SPEC.md'), '# SPEC\n')
  writeFileSync(join(dir, 'azure.md'), 'retrato')
  writeFileSync(
    join(dir, 'eventos.jsonl'),
    [{ em: '2026-11-21T10:00:00Z', tipo: 'criada' }, '{ torta', '[]', { em: 'x' }, { em: '2026-11-21T10:05:00Z', tipo: 'status', de: 'nova', para: 'aberta', por: 'po', motivo: 'm', slug: 's', texto: 't', lixo: 1 }]
      .map((l) => (typeof l === 'string' ? l : JSON.stringify(l)))
      .join('\n') + '\n'
  )
  const d = detalheDaTask(raiz, 'rein', '22276', listar(raiz))!
  assert.equal(d.pedido, 'Faça isto')
  assert.equal(d.specMd, '# SPEC\n')
  assert.equal(d.retratoDoAzure, 'retrato')
  assert.equal(d.temRetratoDoAzure, true)
  assert.deepEqual(d.azure, { id: 22276, titulo: 'Card', estado: 'Active', pai: 22068 })
  assert.deepEqual(d.spec, { em: '2026-11-21T11:00:00.000Z', por: 'po', tipo: 'codigo', porte: 'p', criterios: 3 })
  assert.deepEqual(d.perguntas, ['q?'])
  assert.equal(d.motivo, 'porque')
  assert.deepEqual(d.eventos, [{ em: '2026-11-21T10:00:00Z', tipo: 'criada' }, { em: '2026-11-21T10:05:00Z', tipo: 'status', por: 'po', texto: 't', de: 'nova', para: 'aberta', motivo: 'm', slug: 's' }])
  // sem arquivos opcionais
  gravarTask(raiz, 'rein', 'T1')
  const t = detalheDaTask(raiz, 'rein', 'T1', listar(raiz))!
  assert.deepEqual([t.pedido, t.specMd, t.retratoDoAzure, t.eventos, t.temRetratoDoAzure], [null, null, null, [], false])
  // id inválido: nem chega ao disco (`..` subiria uma pasta)
  writeFileSync(join(raiz, 'tasks', 'rein', 'task.json'), '{}')
  for (const id of ['..', '../rein/T1', 'T1/../T1', 't1', '', 'T0', '12']) assert.equal(detalheDaTask(raiz, 'rein', id, listar(raiz)), null, id)
})

test('detalhe: SPEC e retrato passam de 200 000 caracteres só até o limite; eventos só os 500 últimos', () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', 'T1')
  const dir = pasta(raiz, 'rein', 'T1')
  writeFileSync(join(dir, 'SPEC.md'), 'a'.repeat(250_000))
  writeFileSync(join(dir, 'azure.md'), 'b'.repeat(250_000))
  writeFileSync(join(dir, 'eventos.jsonl'), Array.from({ length: 600 }, (_, i) => JSON.stringify({ em: `2026-11-21T10:00:${String(i % 60).padStart(2, '0')}Z`, tipo: 'comentario', texto: String(i) })).join('\n'))
  const d = detalheDaTask(raiz, 'rein', 'T1', listar(raiz))!
  assert.equal(d.specMd?.length, 200_000)
  assert.equal(d.retratoDoAzure?.length, 200_000)
  assert.equal(d.eventos.length, 500)
  assert.equal(d.eventos[0]!.texto, '100')
  assert.equal(d.eventos[499]!.texto, '599')
})

// ------------------------------------------------------------------ gravações, com o comando falso

type Chamada = { args: string[]; arquivo?: string; conteudo?: string }
/** O comando falso: guarda os argumentos, lê o arquivo temporário que recebeu (prova que o texto foi por arquivo) e escreve o `task.json`. */
function comandoFalso(raiz: string, opcoes: { recusar?: string; falharReindexar?: boolean; demora?: number } = {}) {
  const chamadas: Chamada[] = []
  let emCurso = 0
  let maximo = 0
  const rodar: RodarTasks = async (args) => {
    const c: Chamada = { args }
    chamadas.push(c)
    const val = (nome: string) => (args.includes(nome) ? args[args.indexOf(nome) + 1] : undefined)
    const arquivo = val('--pedido-arquivo') ?? val('--texto-arquivo')
    if (arquivo) {
      c.arquivo = arquivo
      c.conteudo = readFileSync(arquivo, 'utf8')
    }
    emCurso++
    maximo = Math.max(maximo, emCurso)
    if (opcoes.demora) await esperar(opcoes.demora)
    emCurso--
    if (args[0] === 'reindexar') return opcoes.falharReindexar ? { ok: false, erro: 'índice quebrou' } : { ok: true }
    if (opcoes.recusar) return { ok: false, erro: opcoes.recusar }
    const apelido = val('--projeto')!
    if (args[0] === 'criar') {
      const id = args.includes('--pai') ? `${val('--pai')}.1` : 'T1'
      gravarTask(raiz, apelido, id, { titulo: val('--titulo'), ...(c.conteudo !== undefined ? { pedido: c.conteudo } : {}), pai: val('--pai') ?? null })
      return { ok: true, task: { id, titulo: 'ignorado: a web relê o disco' } }
    }
    const id = val('--id')!
    const reg = JSON.parse(readFileSync(join(pasta(raiz, apelido, id), 'task.json'), 'utf8'))
    if (args[0] === 'status') gravarTask(raiz, apelido, id, { ...reg, status: val('--para'), ...(val('--motivo') ? { motivo: val('--motivo') } : {}) })
    return { ok: true, task: reg }
  }
  return { rodar, chamadas, maximoSimultaneo: () => maximo }
}
const deps = (raiz: string, rodar: RodarTasks | null) => ({ rodarTasks: rodar, lista: listar(raiz) })
const codigo = (r: { ok: boolean; codigo?: string; status?: number }) => (r.ok ? 'ok' : `${r.status} ${r.codigo}`)

test('criar: cada recusa, e nada roda quando recusa', async () => {
  const raiz = mundo()
  const f = comandoFalso(raiz)
  const c = (corpo: unknown, apelido = 'rein') => criarTask(raiz, apelido, corpo, deps(raiz, f.rodar)).then(codigo)
  for (const titulo of ['', '   ', 'a'.repeat(161), 'duas\nlinhas', 'cr\rlf', 5, null, undefined]) assert.equal(await c({ titulo }), '400 titulo-invalido', String(titulo))
  assert.equal(await c(null), '400 titulo-invalido')
  for (const pedido of ['a'.repeat(6001), 7]) assert.equal(await c({ titulo: 'ok', pedido }), '400 pedido-invalido')
  for (const pai of ['x', 7, '../T1', 'T0', '12']) assert.equal(await c({ titulo: 'ok', pai }), '400 pai-invalido', String(pai))
  assert.equal(await c({ titulo: 'ok' }, 'nao-existe'), '404 projeto-inexistente')
  const sem = await criarTask(raiz, 'rein', { titulo: 'ok' }, deps(raiz, null))
  assert.equal(codigo(sem), '409 sem-modulo')
  assert.equal(!sem.ok && sem.mensagem, 'A ponte desta máquina ainda não tem o módulo das tasks.')
  assert.equal(f.chamadas.length, 0)
})

test('criar: argumentos exatos, pedido por arquivo temporário removido, reindexar depois, task relida do disco', async () => {
  const raiz = mundo()
  const f = comandoFalso(raiz)
  const r = await criarTask(raiz, 'rein', { titulo: '  Meu título  ', pedido: 'o pedido\ncom "aspas" e $(coisa)', pai: '22276' }, deps(raiz, f.rodar))
  assert.ok(r.ok)
  assert.equal(f.chamadas.length, 2)
  const [criar, reindexar] = f.chamadas as [Chamada, Chamada]
  const arq = criar.arquivo!
  assert.deepEqual(criar.args, ['criar', '--projeto', 'rein', '--home', raiz, '--titulo', 'Meu título', '--origem', 'jean', '--pai', '22276', '--pedido-arquivo', arq])
  assert.equal(criar.conteudo, 'o pedido\ncom "aspas" e $(coisa)', 'o texto chegou pelo arquivo')
  assert.ok(!criar.args.some((a) => a.includes('aspas')), 'o texto nunca vai na linha de comando')
  assert.match(arq, /mikoshi-task-/)
  assert.equal(existsSync(arq), false, 'temporário removido')
  assert.deepEqual(reindexar.args, ['reindexar', '--projeto', 'rein', '--home', raiz])
  assert.equal(r.task.id, '22276.1')
  assert.equal(r.task.titulo, 'Meu título', 'vem do disco, não do JSON do comando')
  // sem pedido e sem pai: nenhum dos dois argumentos
  const g = comandoFalso(raiz)
  assert.ok((await criarTask(raiz, 'rein', { titulo: 'Só título' }, deps(raiz, g.rodar))).ok)
  assert.deepEqual(g.chamadas[0]!.args, ['criar', '--projeto', 'rein', '--home', raiz, '--titulo', 'Só título', '--origem', 'jean'])
})

test('criar: o comando recusou vira 409 tasks-recusaram com o erro dele, sem reindexar; temporário removido', async () => {
  const raiz = mundo()
  const f = comandoFalso(raiz, { recusar: 'limite de tasks atingido' })
  const r = await criarTask(raiz, 'rein', { titulo: 'x', pedido: 'p' }, deps(raiz, f.rodar))
  assert.equal(codigo(r), '409 tasks-recusaram')
  assert.equal(!r.ok && r.mensagem, 'limite de tasks atingido')
  assert.equal(f.chamadas.length, 1, 'sem reindexar')
  assert.equal(existsSync(f.chamadas[0]!.arquivo!), false)
})

test('comentar: recusas, argumentos exatos, texto por arquivo, reindexar depois', async () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', 'T1')
  const f = comandoFalso(raiz)
  const c = (id: string, corpo: unknown, apelido = 'rein') => comentarNaTask(raiz, apelido, id, corpo, deps(raiz, f.rodar)).then(codigo)
  for (const texto of ['', '  ', 'a'.repeat(2001), 3, undefined]) assert.equal(await c('T1', { texto }), '400 texto-invalido', String(texto))
  assert.equal(await c('T9', { texto: 'oi' }), '404 task-inexistente')
  assert.equal(await c('../x', { texto: 'oi' }), '404 task-inexistente')
  assert.equal(await c('T1', { texto: 'oi' }, 'nao-existe'), '404 projeto-inexistente')
  assert.equal(codigo(await comentarNaTask(raiz, 'rein', 'T1', { texto: 'oi' }, deps(raiz, null))), '409 sem-modulo')
  assert.equal(f.chamadas.length, 0)
  const r = await comentarNaTask(raiz, 'rein', 'T1', { texto: '  olha isto  ' }, deps(raiz, f.rodar))
  assert.ok(r.ok)
  const [cmd, re] = f.chamadas as [Chamada, Chamada]
  assert.deepEqual(cmd.args, ['comentar', '--projeto', 'rein', '--home', raiz, '--id', 'T1', '--de', 'jean', '--texto-arquivo', cmd.arquivo!])
  assert.equal(cmd.conteudo, 'olha isto')
  assert.equal(existsSync(cmd.arquivo!), false)
  assert.equal(re.args[0], 'reindexar')
  assert.equal(r.task.id, 'T1')
})

test('status: recusas, argumentos exatos e o que o comando recusa', async () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', 'T1')
  const f = comandoFalso(raiz)
  const c = (corpo: unknown, id = 'T1') => mudarStatusDaTask(raiz, 'rein', id, corpo, deps(raiz, f.rodar)).then(codigo)
  for (const para of ['aberta', 'espera-voce', 'erro', 'executando', 'qualquer', '', 3, undefined]) assert.equal(await c({ para }), '400 status-invalido', String(para))
  for (const [para, motivo] of [['nova', 'x'], ['finalizada', 'x'], ['pendencia', 'x'], ['bloqueada', 'a'.repeat(301)], ['cancelada', 9], ['bloqueada', '   ']] as const) {
    assert.equal(await c({ para, motivo }), '400 motivo-invalido', `${para} ${String(motivo)}`)
  }
  assert.equal(await c({ para: 'nova' }, 'T9'), '404 task-inexistente')
  assert.equal(codigo(await mudarStatusDaTask(raiz, 'rein', 'T1', { para: 'nova' }, deps(raiz, null))), '409 sem-modulo')
  assert.equal(f.chamadas.length, 0)
  const b = await mudarStatusDaTask(raiz, 'rein', 'T1', { para: 'bloqueada', motivo: ' esperando o cliente ' }, deps(raiz, f.rodar))
  assert.ok(b.ok)
  assert.deepEqual(f.chamadas[0]!.args, ['status', '--projeto', 'rein', '--home', raiz, '--id', 'T1', '--para', 'bloqueada', '--motivo', 'esperando o cliente'])
  assert.deepEqual(f.chamadas[1]!.args, ['reindexar', '--projeto', 'rein', '--home', raiz])
  assert.equal(b.task.gravado, 'bloqueada')
  assert.equal(b.task.motivo, 'esperando o cliente')
  const n = await mudarStatusDaTask(raiz, 'rein', 'T1', { para: 'nova', motivo: '' }, deps(raiz, f.rodar))
  assert.ok(n.ok)
  assert.deepEqual(f.chamadas[2]!.args, ['status', '--projeto', 'rein', '--home', raiz, '--id', 'T1', '--para', 'nova'])
  // a recusa de regra do comando
  const g = comandoFalso(raiz, { recusar: 'transição recusada: nova → finalizada' })
  const r = await mudarStatusDaTask(raiz, 'rein', 'T1', { para: 'finalizada' }, deps(raiz, g.rodar))
  assert.equal(codigo(r), '409 tasks-recusaram')
  assert.equal(!r.ok && r.mensagem, 'transição recusada: nova → finalizada')
  assert.equal(g.chamadas.length, 1)
})

test('o reindexar falhando não derruba a gravação: ok, e o erro vai ao log', async () => {
  const raiz = mundo()
  const f = comandoFalso(raiz, { falharReindexar: true })
  const logs: string[] = []
  const original = console.error
  console.error = (...a: unknown[]) => void logs.push(a.join(' '))
  try {
    const r = await criarTask(raiz, 'rein', { titulo: 'valeu' }, deps(raiz, f.rodar))
    assert.ok(r.ok)
    assert.equal(r.task.titulo, 'valeu')
  } finally {
    console.error = original
  }
  assert.deepEqual(logs, ['[mikoshi-web] tasks: o reindexar falhou: índice quebrou'])
})

test('duas gravações simultâneas no mesmo projeto rodam em série; em projetos diferentes, não esperam', async () => {
  const raiz = mundo()
  const f = comandoFalso(raiz, { demora: 40 })
  const [a, b] = await Promise.all([criarTask(raiz, 'rein', { titulo: 'A' }, deps(raiz, f.rodar)), criarTask(raiz, 'rein', { titulo: 'B' }, deps(raiz, f.rodar))])
  assert.ok(a.ok && b.ok, 'a segunda espera, não é recusada')
  assert.equal(f.maximoSimultaneo(), 1)
  assert.deepEqual(f.chamadas.map((c) => c.args[0]), ['criar', 'reindexar', 'criar', 'reindexar'], 'a segunda só começa quando a primeira (com o reindexar) termina')
  const g = comandoFalso(raiz, { demora: 40 })
  await Promise.all([criarTask(raiz, 'rein', { titulo: 'A' }, deps(raiz, g.rodar)), criarTask(raiz, 'laboratorio', { titulo: 'B' }, deps(raiz, g.rodar))])
  assert.equal(g.maximoSimultaneo(), 2)
})

// ------------------------------------------------------------------ rotas

async function subir(raiz: string, rodar: RodarTasks | null) {
  const s = criarServidor(
    { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null },
    {
      intervaloMs: 100,
      pingMs: 60000,
      despachoMs: 0,
      varreduraMs: 0,
      vpnConferenciaMs: 0,
      tasksAzureMs: 0,
      systemd: null,
      terminal: null,
      checarSessao: async () => false,
      autorizar: (req) => req.headers['x-mikoshi-chave'] === 'chave-de-teste',
      rodarTasks: () => rodar
    }
  )
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const K = { 'x-mikoshi-chave': 'chave-de-teste' }
  const post = (u: string, corpo: unknown, chave = true) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json', ...(chave ? K : {}) }, body: JSON.stringify(corpo) })
  return { base, post }
}

test('rotas: leituras sem chave, 404; gravações com chave, 201/200, 400, 409', async () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', 'T1', { atividades: [EXECUTANDO], status: 'aberta' })
  gravarTask(raiz, 'laboratorio', '22276')
  const f = comandoFalso(raiz)
  const { base, post } = await subir(raiz, f.rodar)

  const todas = await fetch(`${base}/api/tasks`)
  assert.equal(todas.status, 200, 'a leitura não pede chave, como /api/atividades')
  const corpo = (await todas.json()) as { projetos: { apelido: string; tasks: { id: string; status: string }[] }[] }
  assert.deepEqual(corpo.projetos.map((p) => p.apelido), lerProjetos(raiz).map((p) => p.apelido), 'na ordem de lerProjetos')
  assert.deepEqual(corpo.projetos.find((p) => p.apelido === 'rein')!.tasks.map((t) => [t.id, t.status]), [['T1', 'executando']])

  const um = await fetch(`${base}/api/projetos/rein/tasks`)
  assert.equal(um.status, 200)
  assert.equal(((await um.json()) as { apelido: string }).apelido, 'rein')
  assert.equal((await fetch(`${base}/api/projetos/nao-existe/tasks`)).status, 404)
  assert.equal(((await (await fetch(`${base}/api/projetos/nao-existe/tasks`)).json()) as { erro: string }).erro, 'projeto-inexistente')

  const det = await fetch(`${base}/api/projetos/rein/tasks/T1`)
  assert.equal(det.status, 200)
  assert.equal(((await det.json()) as { id: string; eventos: unknown[] }).id, 'T1')
  const nao = await fetch(`${base}/api/projetos/rein/tasks/T9`)
  assert.equal(nao.status, 404)
  assert.equal(((await nao.json()) as { erro: string }).erro, 'task-inexistente')
  assert.equal((await fetch(`${base}/api/projetos/rein/tasks/..`)).status, 404)

  // gravações: sem chave, 401; nada roda
  for (const u of ['/api/projetos/rein/tasks', '/api/projetos/rein/tasks/T1/comentar', '/api/projetos/rein/tasks/T1/status']) {
    assert.equal((await post(u, { titulo: 'x', texto: 'x', para: 'nova' }, false)).status, 401, u)
  }
  assert.equal(f.chamadas.length, 0)

  const criada = await post('/api/projetos/rein/tasks', { titulo: 'Nova pela tela' })
  assert.equal(criada.status, 201)
  const c = (await criada.json()) as { ok: boolean; task: { titulo: string } }
  assert.deepEqual([c.ok, c.task.titulo], [true, 'Nova pela tela'])
  assert.equal((await post('/api/projetos/rein/tasks', { titulo: '' })).status, 400)
  assert.equal((await post('/api/projetos/nao-existe/tasks', { titulo: 'x' })).status, 404)

  const com = await post('/api/projetos/rein/tasks/T1/comentar', { texto: 'oi' })
  assert.equal(com.status, 200)
  assert.equal((await post('/api/projetos/rein/tasks/T9/comentar', { texto: 'oi' })).status, 404)
  const st = await post('/api/projetos/rein/tasks/T1/status', { para: 'pendencia' })
  assert.equal(st.status, 200)
  assert.equal(((await st.json()) as { task: { gravado: string } }).task.gravado, 'pendencia')
  assert.equal((await post('/api/projetos/rein/tasks/T1/status', { para: 'aberta' })).status, 400)
})

test('rotas: sem o módulo da ponte as gravações dão 409 sem-modulo e as leituras seguem', async () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', 'T1')
  const { base, post } = await subir(raiz, null)
  const r = await post('/api/projetos/rein/tasks', { titulo: 'x' })
  assert.equal(r.status, 409)
  assert.equal(((await r.json()) as { erro: string }).erro, 'sem-modulo')
  assert.equal((await fetch(`${base}/api/projetos/rein/tasks`)).status, 200)
})

test('ROTA_TASKS não engole tasks-azure: as rotas do Azure continuam respondendo', async () => {
  const raiz = mundo()
  const f = comandoFalso(raiz)
  const { base, post } = await subir(raiz, f.rodar)
  assert.equal((await fetch(`${base}/api/projetos/rein/tasks-azure`)).status, 401, 'o GET do Azure ainda pede a chave')
  const g = await fetch(`${base}/api/projetos/rein/tasks-azure`, { headers: { 'x-mikoshi-chave': 'chave-de-teste' } })
  assert.equal(g.status, 200)
  assert.ok('conectado' in ((await g.json()) as object), 'é o estado do Azure, não a lista de tasks')
  assert.equal((await post('/api/projetos/rein/tasks-azure', { projeto: 'P', itens: [] })).status, 409, 'o POST do Azure chega ao salvarConfig (sem Azure conectado), não ao criarTask')
  assert.equal(f.chamadas.length, 0)
})
