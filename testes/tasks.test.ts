import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { Resumo } from '../compartilhado/tipos.ts'
import { listar } from '../servidor/atividades.ts'
import { criarServidor } from '../servidor/http.ts'
import { comentarNaTask, criarTask, detalheDaTask, entregarTask, iniciarTask, lerTasksDoProjeto, mudarStatusDaTask, registrarAtividadeComoTask, responderAPo } from '../servidor/tasks.ts'
import { LIMITE_PEDIDO, type ResultadoAbrir } from '../servidor/projetos.ts'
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

// ------------------------------------------------------------------ entregar a task à Arquiteta

/** A SPEC pronta de uma task aberta, em `tasks/<apelido>/<id>/SPEC.md`. */
function taskAberta(raiz: string, apelido: string, id: string, spec: string | null = '# SPEC\n\nFaça a coisa.\n', extra: Record<string, unknown> = {}) {
  gravarTask(raiz, apelido, id, { status: 'aberta', ...extra })
  if (spec !== null) writeFileSync(join(pasta(raiz, apelido, id), 'SPEC.md'), spec)
}

/**
 * O `abrir` falso cria a pasta da atividade como o de verdade (`criarRecebida`): `estado: 'recebida'`. `recusar` simula a
 * recusa do `abrirAtividade` (a Arquiteta ocupada) e `semSlug` o ramo do onboarding.
 */
function abrirFalso(raiz: string, opcoes: { recusar?: ResultadoAbrir; semSlug?: boolean; demora?: number } = {}) {
  const pedidos: string[] = []
  const abrir = async (pedido: string): Promise<ResultadoAbrir> => {
    pedidos.push(pedido)
    if (opcoes.demora) await esperar(opcoes.demora)
    if (opcoes.recusar) return opcoes.recusar
    if (opcoes.semSlug) return { ok: true, chave: 'k', em: 'agora', onboarding: true }
    const slug = `rein-2026-11-21-entrega-${pedidos.length}`
    mkdirSync(join(raiz, 'atividades', slug), { recursive: true })
    writeFileSync(join(raiz, 'atividades', slug, 'atividade.json'), JSON.stringify({ apelido: 'rein', slug, titulo: 'entrega', objetivo: pedido, estado: 'recebida', fases: [], criadaEm: new Date().toISOString(), custoFasesUsd: 0, pasta: join(raiz, 'atividades', slug) }))
    return { ok: true, chave: 'k', em: 'agora', slug }
  }
  return { abrir, pedidos }
}

/** O comando da ponte falso para a entrega: `ligar` grava a atividade no `task.json` (como o de verdade) e pode falhar as primeiras vezes. */
function comandoDeEntrega(raiz: string, opcoes: { falhasDoLigar?: number; reindexarFalha?: boolean } = {}) {
  const chamadas: string[][] = []
  let falhas = opcoes.falhasDoLigar ?? 0
  const rodar: RodarTasks = async (args) => {
    chamadas.push(args)
    if (args[0] === 'ligar') {
      if (falhas > 0) {
        falhas--
        return { ok: false, erro: 'a ponte demorou demais' }
      }
      const val = (n: string) => args[args.indexOf(n) + 1]!
      const arq = join(pasta(raiz, val('--projeto'), val('--id')), 'task.json')
      const reg = JSON.parse(readFileSync(arq, 'utf8')) as { atividades: string[] }
      writeFileSync(arq, JSON.stringify({ ...reg, atividades: [...reg.atividades, val('--atividade')] }))
      return { ok: true, task: reg }
    }
    if (args[0] === 'reindexar' && opcoes.reindexarFalha) return { ok: false, erro: 'índice travado' }
    return { ok: true }
  }
  return { rodar, chamadas }
}

const depsDeEntrega = (raiz: string, rodar: RodarTasks | null, abrir: (p: string) => Promise<ResultadoAbrir>, faltaOnboarding = false) => ({ rodarTasks: rodar, lista: () => listar(raiz), abrir, faltaOnboarding })
const entrega = (r: Awaited<ReturnType<typeof entregarTask>>) => (r.ok ? 'ok' : `${r.status} ${r.codigo}`)

test('entregar: cada recusa, e nem abre atividade nem roda comando', async () => {
  const raiz = mundo()
  taskAberta(raiz, 'rein', 'T1')
  taskAberta(raiz, 'rein', 'T2', null) // sem SPEC.md
  taskAberta(raiz, 'rein', 'T3', '  \n\n ') // SPEC vazia
  taskAberta(raiz, 'rein', 'T4', 'x'.repeat(LIMITE_PEDIDO)) // com o comando, passa do limite
  gravarTask(raiz, 'rein', 'T5', { status: 'nova' })
  gravarTask(raiz, 'rein', 'T6', { status: 'finalizada' })
  taskAberta(raiz, 'rein', 'T7', undefined, { atividades: [EXECUTANDO] }) // gravada `aberta`, mas já tem atividade viva
  gravarTask(raiz, 'rein', 'T8', { __cru: '{ json ruim' })
  const f = comandoDeEntrega(raiz)
  const a = abrirFalso(raiz)
  const e = (id: string, o: { apelido?: string; rodar?: RodarTasks | null; falta?: boolean } = {}) =>
    entregarTask(raiz, o.apelido ?? 'rein', id, depsDeEntrega(raiz, o.rodar === undefined ? f.rodar : o.rodar, a.abrir, o.falta))
  assert.equal(entrega(await e('T1', { apelido: 'nao-existe' })), '404 projeto-inexistente')
  assert.equal(entrega(await e('T9')), '404 task-inexistente')
  assert.equal(entrega(await e('T8')), '404 task-inexistente')
  assert.equal(entrega(await e('..')), '404 task-inexistente')
  assert.equal(entrega(await e('T1', { rodar: null })), '409 sem-modulo')
  const nova = await e('T5')
  assert.equal(entrega(nova), '409 task-nao-aberta')
  assert.equal(!nova.ok && nova.mensagem, 'Só a task aberta, com a SPEC pronta, vai para a Arquiteta; esta está nova.')
  assert.equal(entrega(await e('T6')), '409 task-nao-aberta')
  const viva = await e('T7')
  assert.equal(entrega(viva), '409 task-nao-aberta', 'gravado aberta, exibido executando')
  assert.equal(!viva.ok && viva.mensagem, 'Só a task aberta, com a SPEC pronta, vai para a Arquiteta; esta está executando.')
  assert.equal(entrega(await e('T2')), '409 sem-spec')
  assert.equal(entrega(await e('T3')), '409 sem-spec')
  assert.equal(entrega(await e('T1', { falta: true })), '409 falta-onboarding')
  const falta = await e('T1', { falta: true })
  assert.equal(!falta.ok && falta.mensagem, 'Este projeto ainda não tem a documentação (.IA). O onboarding vem antes: abra-o pela Nova atividade.')
  const grande = await e('T4')
  assert.equal(entrega(grande), '409 spec-grande')
  assert.ok(!grande.ok && grande.mensagem.includes(`${'/exec-spec rein\n\n'.length + LIMITE_PEDIDO + 1} caracteres`) && grande.mensagem.includes(`${LIMITE_PEDIDO}`), 'diz os dois números')
  assert.equal(a.pedidos.length, 0, 'nada abriu')
  assert.equal(f.chamadas.length, 0, 'nada rodou')
})

test('entregar: o pedido exato, abrir uma vez, ligar com os argumentos exatos, reindexar depois, task devolvida executando', async () => {
  const raiz = mundo()
  taskAberta(raiz, 'rein', 'T1', '\n  # SPEC\n\nFaça a coisa.  \n\n')
  const f = comandoDeEntrega(raiz)
  const a = abrirFalso(raiz)
  const r = await entregarTask(raiz, 'rein', 'T1', depsDeEntrega(raiz, f.rodar, a.abrir))
  assert.ok(r.ok)
  const esperado = '/exec-spec rein\n\n# SPEC\n\nFaça a coisa.\n'
  assert.deepEqual(a.pedidos, [esperado])
  assert.equal(r.pedido, esperado)
  assert.equal(r.slug, 'rein-2026-11-21-entrega-1')
  assert.deepEqual(f.chamadas, [
    ['ligar', '--projeto', 'rein', '--home', raiz, '--id', 'T1', '--atividade', r.slug],
    ['reindexar', '--projeto', 'rein', '--home', raiz]
  ])
  assert.equal(r.task.status, 'executando', 'o exibido já é o da atividade recém-aberta')
  assert.equal(r.task.gravado, 'aberta')
  assert.deepEqual(r.task.atividades, [r.slug])
  assert.equal(r.task.atividade?.slug, r.slug)
})

test('entregar: a recusa do abrir chega como está e nada é ligado', async () => {
  const raiz = mundo()
  taskAberta(raiz, 'rein', 'T1')
  const f = comandoDeEntrega(raiz)
  const recusa: ResultadoAbrir = { ok: false, status: 409, codigo: 'arquiteta-ocupada', mensagem: 'A Arquiteta já está trabalhando no rein. Espere ela terminar ou responda o que ela perguntou.' }
  const a = abrirFalso(raiz, { recusar: recusa })
  const r = await entregarTask(raiz, 'rein', 'T1', depsDeEntrega(raiz, f.rodar, a.abrir))
  assert.deepEqual(r, recusa)
  assert.equal(f.chamadas.length, 0)
  // sem slug (o ramo do onboarding): 500 sem-atividade, também sem ligar
  const b = abrirFalso(raiz, { semSlug: true })
  assert.equal(entrega(await entregarTask(raiz, 'rein', 'T1', depsDeEntrega(raiz, f.rodar, b.abrir))), '500 sem-atividade')
  assert.equal(f.chamadas.length, 0)
})

test('entregar: o ligar falha uma vez e passa na segunda; falha duas vezes e vira 500 com o slug', async () => {
  const raiz = mundo()
  taskAberta(raiz, 'rein', 'T1')
  taskAberta(raiz, 'rein', 'T2')
  const uma = comandoDeEntrega(raiz, { falhasDoLigar: 1 })
  const a = abrirFalso(raiz)
  const r = await entregarTask(raiz, 'rein', 'T1', depsDeEntrega(raiz, uma.rodar, a.abrir))
  assert.ok(r.ok, 'a segunda tentativa deu certo')
  assert.deepEqual(uma.chamadas.map((c) => c[0]), ['ligar', 'ligar', 'reindexar'])
  assert.equal(a.pedidos.length, 1, 'a atividade não abre de novo na repetição')

  const duas = comandoDeEntrega(raiz, { falhasDoLigar: 2 })
  const b = abrirFalso(raiz)
  const f = await entregarTask(raiz, 'rein', 'T2', depsDeEntrega(raiz, duas.rodar, b.abrir))
  assert.equal(entrega(f), '500 ligacao-falhou')
  assert.equal(!f.ok && f.mensagem, 'A atividade abriu (rein-2026-11-21-entrega-1), mas não consegui ligá-la à task T2: a ponte demorou demais. Ela segue rodando.')
  assert.deepEqual(duas.chamadas.map((c) => c[0]), ['ligar', 'ligar'], 'sem reindexar quando não ligou')
})

test('entregar: o reindexar falhando não derruba a entrega (o erro vai ao log)', async () => {
  const raiz = mundo()
  taskAberta(raiz, 'rein', 'T1')
  const f = comandoDeEntrega(raiz, { reindexarFalha: true })
  const a = abrirFalso(raiz)
  const original = console.error
  const logs: string[] = []
  console.error = (...x: unknown[]) => void logs.push(x.join(' '))
  try {
    assert.ok((await entregarTask(raiz, 'rein', 'T1', depsDeEntrega(raiz, f.rodar, a.abrir))).ok)
  } finally {
    console.error = original
  }
  assert.ok(logs.some((l) => l.includes('o reindexar falhou: índice travado')))
})

test('entregar: dois cliques ao mesmo tempo abrem UMA atividade; o segundo recebe task-nao-aberta', async () => {
  const raiz = mundo()
  taskAberta(raiz, 'rein', 'T1')
  const f = comandoDeEntrega(raiz)
  const a = abrirFalso(raiz, { demora: 40 })
  const [x, y] = await Promise.all([entregarTask(raiz, 'rein', 'T1', depsDeEntrega(raiz, f.rodar, a.abrir)), entregarTask(raiz, 'rein', 'T1', depsDeEntrega(raiz, f.rodar, a.abrir))])
  assert.deepEqual([entrega(x), entrega(y)], ['ok', '409 task-nao-aberta'])
  assert.equal(a.pedidos.length, 1, 'só uma atividade abriu')
  assert.equal(f.chamadas.filter((c) => c[0] === 'ligar').length, 1)
})

// A rota, com o abrirAtividade DE VERDADE (só o tmux e a checagem de sessão são falsos), como o servidor de produção a monta.
async function subirParaEntregar(raiz: string, rodar: RodarTasks | null, ocupada = false) {
  const lancadas: string[] = []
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
      checarSessao: async () => ocupada,
      lancar: async (chave) => void lancadas.push(chave),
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
  const post = (u: string, corpo: unknown, chave = true) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json', ...(chave ? { 'x-mikoshi-chave': 'chave-de-teste' } : {}) }, body: JSON.stringify(corpo) })
  return { base, post, lancadas }
}

test('rota entregar: exige a chave; com checar/lancar falsos responde 202 com o slug e a pasta da atividade existe; a rota de abrir comum segue igual', async () => {
  const raiz = mundo()
  taskAberta(raiz, 'rein', 'T1')
  const f = comandoDeEntrega(raiz)
  const { base, post, lancadas } = await subirParaEntregar(raiz, f.rodar)

  assert.equal((await post('/api/projetos/rein/tasks/T1/entregar', {}, false)).status, 401)
  assert.equal(f.chamadas.length, 0)
  assert.equal(lancadas.length, 0)

  const r = await post('/api/projetos/rein/tasks/T1/entregar', {})
  assert.equal(r.status, 202)
  const j = (await r.json()) as { ok: boolean; slug: string; task: { status: string; atividades: string[] }; pedido?: unknown }
  assert.equal(j.ok, true)
  assert.match(j.slug, /^rein-\d{4}-\d{2}-\d{2}-/)
  assert.equal(existsSync(join(raiz, 'atividades', j.slug, 'atividade.json')), true)
  assert.equal(JSON.parse(readFileSync(join(raiz, 'atividades', j.slug, 'atividade.json'), 'utf8')).estado, 'recebida')
  assert.equal(j.task.status, 'executando')
  assert.deepEqual(j.task.atividades, [j.slug])
  assert.equal('pedido' in j, false, 'o pedido é interno')
  assert.equal(lancadas.length, 1, 'a Arquiteta subiu uma vez')
  assert.equal(JSON.parse(readFileSync(join(raiz, 'atividades', j.slug, 'atividade.json'), 'utf8')).objetivo.startsWith('/exec-spec rein'), true)

  // a mesma task de novo: já não está aberta
  const de_novo = await post('/api/projetos/rein/tasks/T1/entregar', {})
  assert.equal(de_novo.status, 409)
  assert.equal(((await de_novo.json()) as { erro: string }).erro, 'task-nao-aberta')
  assert.equal((await post('/api/projetos/rein/tasks/T9/entregar', {})).status, 404)
  assert.equal((await post('/api/projetos/nao-existe/tasks/T1/entregar', {})).status, 404)

  // a rota comum de abrir atividade responde como sempre: 202 com `ok`, `em`, `onboarding: false` e o slug
  const comum = await post('/api/projetos/rein/atividades', { pedido: 'fazer outra coisa' })
  assert.equal(comum.status, 202)
  const c = (await comum.json()) as Record<string, unknown>
  assert.deepEqual(Object.keys(c).sort(), ['em', 'ok', 'onboarding', 'slug'])
  assert.equal(c.onboarding, false)
  void base
})

test('rota entregar: a Arquiteta ocupada devolve a recusa do abrir e nada é ligado; sem o módulo, 409 sem-modulo', async () => {
  const raiz = mundo()
  taskAberta(raiz, 'rein', 'T1')
  const f = comandoDeEntrega(raiz)
  const ocupada = await subirParaEntregar(raiz, f.rodar, true)
  const r = await ocupada.post('/api/projetos/rein/tasks/T1/entregar', {})
  assert.equal(r.status, 409)
  assert.equal(((await r.json()) as { erro: string }).erro, 'arquiteta-ocupada')
  assert.equal(f.chamadas.length, 0)
  assert.equal(ocupada.lancadas.length, 0)
  const sem = await subirParaEntregar(raiz, null)
  const s = await sem.post('/api/projetos/rein/tasks/T1/entregar', {})
  assert.equal(s.status, 409)
  assert.equal(((await s.json()) as { erro: string }).erro, 'sem-modulo')
})

// ------------------------------------------------------------------ a PO das tasks (21/11)

test('po: o rastro é lido e validado; campo torto vira null sem derrubar a task', () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', 'T1', { po: { tentativas: 1, ultimaEm: '2026-11-21T10:00:00.000Z', resultado: 'perguntas' } })
  gravarTask(raiz, 'rein', 'T2', { po: { tentativas: 2, resultado: 'divisao-proposta', proposta: [{ titulo: 'Parte A', pedido: 'faça A' }, { titulo: 'Parte B', pedido: 'faça B' }] } })
  gravarTask(raiz, 'rein', 'T3')
  for (const [id, po] of [
    ['T4', 'texto'],
    ['T5', []],
    ['T6', { tentativas: 'um', resultado: 'perguntas' }],
    ['T7', { tentativas: 1.5, resultado: 'perguntas' }],
    ['T8', { tentativas: -1, resultado: 'perguntas' }],
    ['T9', { tentativas: 1 }],
    ['T10', { tentativas: 1, resultado: 'x', proposta: 'não é lista' }],
    ['T11', { tentativas: 1, resultado: 'x', proposta: [{ pedido: 'sem título' }] }]
  ] as const) gravarTask(raiz, 'rein', id, { po })
  const t = Object.fromEntries(lerTasksDoProjeto(raiz, 'rein', listar(raiz)).tasks.map((x) => [x.id, x]))
  assert.deepEqual(t.T1!.po, { tentativas: 1, resultado: 'perguntas', proposta: [] })
  assert.deepEqual(t.T2!.po, { tentativas: 2, resultado: 'divisao-proposta', proposta: [{ titulo: 'Parte A' }, { titulo: 'Parte B' }] }, 'só os títulos vão para a tela')
  assert.equal(t.T3!.po, null)
  for (const id of ['T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11']) assert.equal(t[id]!.po, null, id)
  assert.equal(Object.keys(t).length, 11, 'nenhuma task caiu por causa do campo')
})

test('po do projeto: ligada pelo arquivo; rodando só quando a trava é deste projeto e o arquivo é são', () => {
  const raiz = mundo()
  const ler = (ap = 'rein') => lerTasksDoProjeto(raiz, ap, listar(raiz)).po
  assert.deepEqual(ler(), { ligada: false, rodando: null })
  mkdirSync(join(raiz, 'mikoshi-ponte'), { recursive: true })
  writeFileSync(join(raiz, 'mikoshi-ponte', 'po-das-tasks.ligada'), '')
  assert.deepEqual(ler(), { ligada: true, rodando: null })
  const trava = join(raiz, 'tasks', '.po-trava')
  mkdirSync(trava, { recursive: true })
  writeFileSync(join(trava, 'dono.json'), JSON.stringify({ apelido: 'rein', id: '22276.6', desde: '2026-11-21T10:00:00.000Z' }))
  assert.deepEqual(ler('rein'), { ligada: true, rodando: '22276.6' })
  assert.deepEqual(ler('laboratorio'), { ligada: true, rodando: null }, 'a rodada é de outro projeto')
  for (const torto of ['{ json ruim', '[]', 'null', JSON.stringify({ apelido: 'rein' }), JSON.stringify({ apelido: 'rein', id: '../x' }), JSON.stringify({ apelido: 'rein', id: 5 })]) {
    writeFileSync(join(trava, 'dono.json'), torto)
    assert.equal(ler('rein').rodando, null, torto)
  }
  rmSync(join(raiz, 'mikoshi-ponte', 'po-das-tasks.ligada'))
  assert.equal(ler().ligada, false)
})

test('po do projeto: a pausa da fila aparece com o motivo enquanto vale; vencida ou torta, some', () => {
  const raiz = mundo()
  const ler = (ap = 'rein') => lerTasksDoProjeto(raiz, ap, listar(raiz)).po
  mkdirSync(join(raiz, 'tasks'), { recursive: true })
  const arquivo = join(raiz, 'tasks', '.po-pausa.json')
  const daqui = (min: number) => new Date(Date.now() + min * 60_000).toISOString()
  const ate = daqui(20)
  writeFileSync(arquivo, JSON.stringify({ desde: daqui(-10), ate, tipo: 'authentication_failed', motivo: 'o login do Claude Code expirou ou não existe' }))
  assert.deepEqual(ler().pausa, { ate, motivo: 'o login do Claude Code expirou ou não existe' })
  assert.deepEqual(ler('laboratorio').pausa, { ate, motivo: 'o login do Claude Code expirou ou não existe' }, 'a pausa é da casa toda')
  writeFileSync(arquivo, JSON.stringify({ ate, motivo: 5 }))
  assert.equal(ler().pausa?.motivo, 'a API recusou a sessão', 'sem motivo legível, a frase de sempre')
  for (const torto of ['{ json ruim', '[]', 'null', JSON.stringify({ motivo: 'sem hora' }), JSON.stringify({ ate: 'ontem' }), JSON.stringify({ ate: daqui(-1), motivo: 'vencida' })]) {
    writeFileSync(arquivo, torto)
    assert.deepEqual(ler(), { ligada: false, rodando: null }, torto)
  }
})

function pergunta(raiz: string, id = 'T1', extra: Record<string, unknown> = {}) {
  gravarTask(raiz, 'rein', id, { status: 'espera-voce', perguntas: ['Vale também para o celular?'], po: { tentativas: 1, ultimaEm: '2026-11-21T10:00:00.000Z', resultado: 'perguntas' }, ...extra })
}

test('responderAPo: cada recusa, e nada roda quando recusa', async () => {
  const raiz = mundo()
  pergunta(raiz, 'T1')
  gravarTask(raiz, 'rein', 'T2') // nova
  gravarTask(raiz, 'rein', 'T3', { status: 'espera-voce', atividades: [COM_PERGUNTA] }) // atividade de outro projeto: não é viva do rein
  gravarTask(raiz, 'laboratorio', 'T4', { status: 'espera-voce', atividades: [COM_PERGUNTA], perguntas: ['q?'] }) // atividade viva pedindo ok
  gravarTask(raiz, 'laboratorio', 'T5', { status: 'aberta', atividades: [COM_PERGUNTA] }) // exibida espera-voce, gravada aberta
  const f = comandoFalso(raiz)
  const r = (id: string, corpo: unknown, apelido = 'rein') => responderAPo(raiz, apelido, id, corpo, deps(raiz, f.rodar))
  for (const texto of ['', '   ', 'a'.repeat(2001), 3, undefined]) assert.equal(codigo(await r('T1', { texto })), '400 texto-invalido', String(texto))
  assert.equal(codigo(await r('T9', { texto: 'sim' })), '404 task-inexistente')
  assert.equal(codigo(await r('T1', { texto: 'sim' }, 'nao-existe')), '404 projeto-inexistente')
  assert.equal(codigo(await responderAPo(raiz, 'rein', 'T1', { texto: 'sim' }, deps(raiz, null))), '409 sem-modulo')
  const nova = await r('T2', { texto: 'sim' })
  assert.equal(codigo(nova), '409 task-nao-espera')
  assert.equal(!nova.ok && nova.mensagem, 'Esta task não está esperando uma resposta sua à PO.')
  assert.equal(codigo(await r('T4', { texto: 'sim' }, 'laboratorio')), '409 task-nao-espera', 'espera-voce com atividade viva é ok da Arquiteta, não pergunta da PO')
  assert.equal(codigo(await r('T5', { texto: 'sim' }, 'laboratorio')), '409 task-nao-espera', 'exibida espera-voce, gravada aberta')
  assert.equal(f.chamadas.length, 0)
})

test('responderAPo: comentar e depois status nova, com os argumentos exatos, texto por arquivo; devolve a task relida em nova', async () => {
  const raiz = mundo()
  pergunta(raiz)
  const f = comandoFalso(raiz)
  const r = await responderAPo(raiz, 'rein', 'T1', { texto: '  Sim, vale para o celular.  ' }, deps(raiz, f.rodar))
  assert.ok(r.ok)
  const nomes = f.chamadas.filter((c) => c.args[0] !== 'reindexar')
  assert.equal(nomes.length, 2)
  const [com, st] = nomes as [Chamada, Chamada]
  assert.deepEqual(com.args, ['comentar', '--projeto', 'rein', '--home', raiz, '--id', 'T1', '--de', 'jean', '--texto-arquivo', com.arquivo!])
  assert.equal(com.conteudo, 'Sim, vale para o celular.')
  assert.ok(!com.args.some((a) => a.includes('celular')), 'o texto nunca vai na linha de comando')
  assert.equal(existsSync(com.arquivo!), false, 'temporário removido')
  assert.deepEqual(st.args, ['status', '--projeto', 'rein', '--home', raiz, '--id', 'T1', '--para', 'nova'])
  assert.ok(f.chamadas.indexOf(com) < f.chamadas.indexOf(st), 'o comentário primeiro')
  assert.equal(r.task.status, 'nova')
  assert.equal(r.task.gravado, 'nova')
})

test('responderAPo: o status falha depois do comentário gravado: 500 resposta-pela-metade, dizendo o que ficou', async () => {
  const raiz = mundo()
  pergunta(raiz)
  const f = comandoFalso(raiz)
  const rodar: RodarTasks = async (args) => (args[0] === 'status' ? { ok: false, erro: 'transição recusada' } : f.rodar(args))
  const r = await responderAPo(raiz, 'rein', 'T1', { texto: 'sim' }, deps(raiz, rodar))
  assert.equal(codigo(r), '500 resposta-pela-metade')
  assert.match(!r.ok ? r.mensagem : '', /ficou registrada como comentário.*não voltou a nova.*transição recusada/)
  assert.ok(f.chamadas.some((c) => c.args[0] === 'comentar'), 'o comentário foi')
  // o comentário recusado antes de gravar não é "pela metade": é a recusa do comando
  const g = comandoFalso(raiz, { recusar: 'limite' })
  assert.equal(codigo(await responderAPo(raiz, 'rein', 'T1', { texto: 'sim' }, deps(raiz, g.rodar))), '409 tasks-recusaram')
  assert.ok(!g.chamadas.some((c) => c.args[0] === 'status'), 'sem comentário, sem status')
})

test('rota responder: exige a chave; 200 com a task em nova; 409 quando a task não espera', async () => {
  const raiz = mundo()
  pergunta(raiz, 'T1')
  gravarTask(raiz, 'rein', 'T2')
  const f = comandoFalso(raiz)
  const { post } = await subir(raiz, f.rodar)
  assert.equal((await post('/api/projetos/rein/tasks/T1/responder', { texto: 'sim' }, false)).status, 401)
  assert.equal(f.chamadas.length, 0)
  assert.equal((await post('/api/projetos/rein/tasks/T1/responder', { texto: '' })).status, 400)
  assert.equal((await post('/api/projetos/rein/tasks/T2/responder', { texto: 'sim' })).status, 409)
  const ok = await post('/api/projetos/rein/tasks/T1/responder', { texto: 'sim' })
  assert.equal(ok.status, 200)
  const c = (await ok.json()) as { ok: boolean; task: { status: string } }
  assert.deepEqual([c.ok, c.task.status], [true, 'nova'])
})

// ------------------------------------------------------------------ iniciar a task registrada e registrar a atividade como task (22/11)

test('iniciar: só a task registrada começa por aqui; o pedido é o texto dela, a atividade abre e é ligada', async () => {
  const raiz = mundo()
  gravarTask(raiz, 'rein', 'P1', { status: 'pendencia', titulo: 'README sem exemplo', pedido: 'O README não mostra o listar --vencidas.' })
  gravarTask(raiz, 'rein', 'P2', { status: 'pendencia', titulo: 'Só o título', pedido: 'Só o título' })
  gravarTask(raiz, 'rein', 'T5', { status: 'nova' })
  taskAberta(raiz, 'rein', 'T6')
  const f = comandoDeEntrega(raiz)
  const a = abrirFalso(raiz)
  const i = (id: string, o: { rodar?: RodarTasks | null; falta?: boolean } = {}) => iniciarTask(raiz, 'rein', id, depsDeEntrega(raiz, o.rodar === undefined ? f.rodar : o.rodar, a.abrir, o.falta))
  assert.equal(entrega(await i('T9')), '404 task-inexistente')
  assert.equal(entrega(await i('P1', { rodar: null })), '409 sem-modulo')
  const nova = await i('T5')
  assert.equal(entrega(nova), '409 task-nao-registrada')
  assert.equal(!nova.ok && nova.mensagem, 'Só a task registrada começa por aqui; esta está nova. A aberta se entrega à Arquiteta, e a nova espera a SPEC da PO.')
  assert.equal(entrega(await i('T6')), '409 task-nao-registrada')
  assert.equal(entrega(await i('P1', { falta: true })), '409 falta-onboarding')
  assert.equal(a.pedidos.length, 0, 'nada abriu')
  assert.equal(f.chamadas.length, 0, 'nada rodou')

  const r = await i('P1')
  assert.ok(r.ok)
  assert.deepEqual(a.pedidos, ['README sem exemplo\n\nO README não mostra o listar --vencidas.\n'])
  assert.deepEqual(f.chamadas, [
    ['ligar', '--projeto', 'rein', '--home', raiz, '--id', 'P1', '--atividade', r.slug],
    ['reindexar', '--projeto', 'rein', '--home', raiz]
  ])
  assert.equal(r.task.status, 'executando', 'enquanto a atividade corre, a task aparece executando')
  assert.equal(r.task.gravado, 'pendencia')
  // Iniciada, não começa de novo: o exibido já não é registrada.
  assert.equal(entrega(await i('P1')), '409 task-nao-registrada')
  // O pedido igual ao título não se repete.
  const so = await i('P2')
  assert.ok(so.ok)
  assert.equal(a.pedidos.at(-1), 'Só o título\n')
})

test('registrar a atividade como task: só a que foi apenas registrada, e uma vez; a task nasce com o título e o objetivo, ligada à atividade', async () => {
  const raiz = mundo()
  const f = comandoFalso(raiz)
  const reg = (slug: unknown, rodar: RodarTasks | null = f.rodar, apelido = 'rein') => registrarAtividadeComoTask(raiz, apelido, { atividade: slug }, deps(raiz, rodar))
  assert.equal(codigo(await reg(REGISTRADA, f.rodar, 'nao-existe')), '404 projeto-inexistente')
  assert.equal(codigo(await reg('../x')), '400 atividade-invalida')
  assert.equal(codigo(await reg(7)), '400 atividade-invalida')
  assert.equal(codigo(await reg(REGISTRADA, null)), '409 sem-modulo')
  assert.equal(codigo(await reg('rein-2026-01-01-nao-existe')), '404 atividade-inexistente')
  assert.equal(codigo(await reg(CONCLUIDA)), '404 atividade-inexistente', 'a concluída não está em curso (e é de outro projeto)')
  assert.equal(codigo(await reg(EXECUTANDO)), '409 atividade-andando')
  assert.equal(f.chamadas.length, 0, 'nada rodou')

  const r = await reg(REGISTRADA)
  assert.ok(r.ok)
  assert.equal(r.task.id, 'T1')
  const [criar, , ligar] = f.chamadas.map((c) => c.args)
  assert.deepEqual(criar!.slice(0, 9), ['criar', '--projeto', 'rein', '--home', raiz, '--titulo', 'README: documentar que --vencidas não combina com --todas', '--origem', `atividade:${REGISTRADA}`])
  assert.match(f.chamadas[0]!.conteudo ?? '', /^Registrada no fechamento de "Tarefas vencidas na listagem", pendência p-1\./, 'o pedido leva o objetivo da atividade')
  assert.match(f.chamadas[0]!.conteudo ?? '', /O que a atividade registrada já trazia escrito:/, 'e a SPEC que ficou na pasta dela')
  assert.deepEqual(ligar, ['ligar', '--projeto', 'rein', '--home', raiz, '--id', 'T1', '--atividade', REGISTRADA])

  // Já é de uma task: não vira outra.
  gravarTask(raiz, 'rein', 'T1', { titulo: 'x', status: 'nova', atividades: [REGISTRADA] })
  const de = await reg(REGISTRADA)
  assert.equal(codigo(de), '409 ja-tem-task')
  assert.equal(!de.ok && de.mensagem, 'Esta atividade já é a task T1.')
})
