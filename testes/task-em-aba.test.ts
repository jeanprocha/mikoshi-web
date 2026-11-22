import assert from 'node:assert/strict'
import { test } from 'node:test'
import { escolhasIniciais } from '../compartilhado/spec.ts'
import {
  acoesDeStatus,
  destinoDaTask,
  passosDaTask,
  respostaDasPerguntasDaPo,
  sinalDaTask,
  temRespostaDaPo
} from '../compartilhado/tasks.ts'
import type { PerguntaDaSpec, Resumo, StatusDaTask, TaskDaTela } from '../compartilhado/tipos.ts'
import { listar } from '../servidor/atividades.ts'
import { lerPerguntasDaPo, lerTasksDoProjeto } from '../servidor/tasks.ts'
import { caminho, doCaminho, type Rota } from '../web/src/rotas.ts'
import { raizTemporaria } from './apoio.ts'

// A task em aba (21/11): a rota, a resposta às perguntas da PO, o destino do clique, a leitura de `perguntasComOpcoes` e os passos.

// ------------------------------------------------------------------ a rota

test('rota da task: ida e volta, com os ids de T, P, card do Azure e filha', () => {
  for (const id of ['T1', 'P3', '22276', '22276.4']) {
    const r: Rota = { tipo: 'task', apelido: 'laboratorio', id }
    assert.equal(caminho(r), `/p/laboratorio/t/${id}`)
    assert.deepEqual(doCaminho(caminho(r)), r)
  }
  assert.deepEqual(doCaminho('/p/rein/t/T12/'), { tipo: 'task', apelido: 'rein', id: 'T12' }, 'a barra final vale')
})

test('rota da task: o que não é id não vira task, e as outras rotas seguem como eram', () => {
  assert.deepEqual(doCaminho('/p/laboratorio/t/'), { tipo: 'inicio' })
  assert.deepEqual(doCaminho('/p/laboratorio/t/T1/extra'), { tipo: 'inicio' })
  assert.deepEqual(doCaminho('/p/laboratorio/t/a b'), { tipo: 'inicio' })
  assert.deepEqual(doCaminho('/p/laboratorio'), { tipo: 'projeto', apelido: 'laboratorio' })
  assert.deepEqual(doCaminho('/p/laboratorio/nova'), { tipo: 'nova', apelido: 'laboratorio' })
  assert.deepEqual(doCaminho('/p/laboratorio/config/azure'), { tipo: 'config', apelido: 'laboratorio', secao: 'azure' })
  assert.deepEqual(doCaminho('/a/lab-2026-x'), { tipo: 'atividade', slug: 'lab-2026-x' })
  assert.equal(caminho({ tipo: 'projeto', apelido: 'rein' }), '/p/rein')
})

// ------------------------------------------------------------------ a resposta à PO

const pergunta = (id: string, texto: string, opcoes: string[] = [], recomendacao?: string): PerguntaDaSpec => ({ id, texto, opcoes: opcoes.map((rotulo) => ({ rotulo })), ...(recomendacao ? { recomendacao } : {}) })

test('resposta à PO: uma linha por pergunta, com a opção marcada, o texto livre e o "sem resposta"', () => {
  const qs = [pergunta('q1', 'Muda o preço?', ['Só a descrição', 'Descrição e preço'], 'Só a descrição'), pergunta('q2', 'Apagado some?'), pergunta('q3', 'E o log?', ['Sim', 'Não'])]
  const e = escolhasIniciais(qs)
  // q1 nasce com a recomendada; q2 e q3 sem nada.
  assert.equal(respostaDasPerguntasDaPo(qs, e), '1. Muda o preço? — Resposta: Só a descrição\n2. Apagado some? — Sem resposta: decida você.\n3. E o log? — Sem resposta: decida você.')
  e.q2 = { opcao: null, outra: '  Fica marcado como inativo.  ' }
  e.q3 = { opcao: 'Não', outra: '' }
  assert.equal(respostaDasPerguntasDaPo(qs, e), '1. Muda o preço? — Resposta: Só a descrição\n2. Apagado some? — Resposta: Fica marcado como inativo.\n3. E o log? — Resposta: Não')
})

test('resposta à PO: o texto livre vale mais que a opção marcada', () => {
  const qs = [pergunta('q1', 'Muda o preço?', ['Só a descrição'])]
  assert.equal(respostaDasPerguntasDaPo(qs, { q1: { opcao: 'Só a descrição', outra: 'Muda os dois, mas só com permissão.' } }), '1. Muda o preço? — Resposta: Muda os dois, mas só com permissão.')
})

test('resposta à PO: a pergunta passa de 120 caracteres e vira reticências; quebras de linha viram espaço', () => {
  const longa = `${'a'.repeat(200)}`
  const linha = respostaDasPerguntasDaPo([pergunta('q1', longa), pergunta('q2', 'duas\nlinhas   aqui')], { q1: { opcao: null, outra: 'x' }, q2: { opcao: null, outra: 'y' } }).split('\n')
  assert.equal(linha.length, 2)
  assert.equal(linha[0], `1. ${'a'.repeat(119)}… — Resposta: x`)
  assert.equal(linha[1], '2. duas linhas aqui — Resposta: y')
  const exata = 'b'.repeat(120)
  assert.equal(respostaDasPerguntasDaPo([pergunta('q1', exata)], { q1: { opcao: null, outra: 'z' } }), `1. ${exata} — Resposta: z`, 'com exatamente 120 não corta')
})

test('temRespostaDaPo: desligado enquanto nenhuma pergunta tem resposta', () => {
  const qs = [pergunta('q1', 'a?', ['x']), pergunta('q2', 'b?')]
  assert.equal(temRespostaDaPo(qs, escolhasIniciais(qs)), false, 'sem recomendada, nada marcado')
  assert.equal(temRespostaDaPo(qs, { q1: { opcao: 'x', outra: '' }, q2: { opcao: null, outra: '' } }), true)
  assert.equal(temRespostaDaPo(qs, { q1: { opcao: null, outra: '' }, q2: { opcao: null, outra: '   ' } }), false, 'só espaço não é resposta')
  const comRec = [pergunta('q1', 'a?', ['x'], 'x')]
  assert.equal(temRespostaDaPo(comRec, escolhasIniciais(comRec)), true, 'a recomendada já vem marcada')
})

// ------------------------------------------------------------------ o destino do clique

function atividade(extra: Partial<Resumo>): Resumo {
  return {
    slug: 'lab-x',
    apelido: 'lab',
    titulo: 'x',
    estado: 'executando',
    local: 'atividades',
    criadaEm: '2026-11-01T10:00:00.000Z',
    concluidaEm: null,
    fases: { total: 5, ok: 3, emCurso: 1, acrescentadas: 0 },
    perguntaAberta: null,
    ...extra
  } as Resumo
}
function task(status: StatusDaTask, extra: Partial<TaskDaTela> = {}): TaskDaTela {
  return {
    id: 'T1',
    apelido: 'lab',
    titulo: 'Task',
    status,
    gravado: status === 'executando' ? 'aberta' : status,
    pai: null,
    origem: { tipo: 'jean' },
    azure: null,
    spec: null,
    perguntas: [],
    perguntasDaPo: [],
    po: null,
    motivo: null,
    criadaEm: '2026-11-01T10:00:00.000Z',
    mudouEm: '2026-11-01T10:00:00.000Z',
    atividades: [],
    atividade: null,
    temRetratoDoAzure: false,
    ...extra
  }
}

test('destino do clique: executando e espera por atividade viva vão para a atividade; o resto abre a task', () => {
  const viva = atividade({ slug: 'lab-viva' })
  assert.deepEqual(destinoDaTask(task('executando', { atividade: viva })), { tipo: 'atividade', slug: 'lab-viva' })
  const pedindo = atividade({ slug: 'lab-pede', estado: 'aguardando-ok', perguntaAberta: { id: 'p', tipo: 'gate-spec' } as Resumo['perguntaAberta'] })
  assert.deepEqual(destinoDaTask(task('espera-voce', { atividade: pedindo })), { tipo: 'atividade', slug: 'lab-pede' })
  for (const s of ['nova', 'aberta', 'pendencia', 'bloqueada', 'erro', 'finalizada', 'cancelada'] as StatusDaTask[]) {
    assert.deepEqual(destinoDaTask(task(s, { atividade: viva })), { tipo: 'task', id: 'T1' }, `${s}: a atividade não é dona da situação`)
  }
})

test('destino do clique: espera da PO (sem atividade viva) e atividade fechada abrem a task', () => {
  assert.deepEqual(destinoDaTask(task('espera-voce', { perguntas: ['a?'] })), { tipo: 'task', id: 'T1' }, 'espera da PO, sem atividade')
  const concluida = atividade({ slug: 'lab-velha', local: 'backlog', estado: 'concluida' })
  assert.deepEqual(destinoDaTask(task('espera-voce', { atividade: concluida })), { tipo: 'task', id: 'T1' }, 'a atividade antiga já fechou: quem pergunta é a PO')
  assert.deepEqual(destinoDaTask(task('executando', { atividade: null })), { tipo: 'task', id: 'T1' }, 'sem a pasta da atividade não há para onde ir')
  assert.deepEqual(destinoDaTask(task('aberta', { id: '22276.4' })), { tipo: 'task', id: '22276.4' })
})

// ------------------------------------------------------------------ as perguntas com opções

const base = (extra: Record<string, unknown>) => ({ perguntas: ['a?', 'b?'], ...extra })

test('perguntasDaPo: válido, com opções, porquê e recomendação, e ids q1..qn', () => {
  const r = lerPerguntasDaPo(
    base({
      perguntasComOpcoes: [
        { texto: 'a?', opcoes: [{ rotulo: 'Sim', porque: 'porque sim' }, { rotulo: 'Não' }], recomendacao: 'Sim' },
        { texto: 'b?', opcoes: [] }
      ]
    })
  )
  assert.deepEqual(r, [
    { id: 'q1', texto: 'a?', opcoes: [{ rotulo: 'Sim', porque: 'porque sim' }, { rotulo: 'Não' }], recomendacao: 'Sim' },
    { id: 'q2', texto: 'b?', opcoes: [] }
  ])
})

test('perguntasDaPo: ausente ou torto cai nas perguntas simples, sem derrubar nada', () => {
  const simples = [
    { id: 'q1', texto: 'a?', opcoes: [] },
    { id: 'q2', texto: 'b?', opcoes: [] }
  ]
  assert.deepEqual(lerPerguntasDaPo(base({})), simples, 'ausente')
  assert.deepEqual(lerPerguntasDaPo(base({ perguntasComOpcoes: 'oi' })), simples, 'não é array')
  assert.deepEqual(lerPerguntasDaPo(base({ perguntasComOpcoes: [{ texto: 'a?', opcoes: [] }] })), simples, 'tamanho diferente')
  assert.deepEqual(lerPerguntasDaPo(base({ perguntasComOpcoes: [{ texto: 'a?', opcoes: [] }, { texto: 7, opcoes: [] }] })), simples, 'texto que não é texto')
  assert.deepEqual(lerPerguntasDaPo(base({ perguntasComOpcoes: [null, { texto: 'b?' }] })), simples, 'item nulo')
  assert.deepEqual(lerPerguntasDaPo({}), [], 'sem perguntas')
  assert.deepEqual(lerPerguntasDaPo({ perguntas: 'x' }), [], 'perguntas que não é lista')
})

test('perguntasDaPo: limites (4 opções, rótulo de 80, porquê de 200) e recomendação que tem de ser um rótulo', () => {
  const cinco = ['a', 'b', 'c', 'd', 'e'].map((rotulo) => ({ rotulo }))
  const r = lerPerguntasDaPo(
    base({
      perguntasComOpcoes: [
        { texto: 'a?', opcoes: [...cinco, { rotulo: 'f' }], recomendacao: 'e' },
        { texto: 'b?', opcoes: [{ rotulo: 'x'.repeat(81) }, { rotulo: 'ok', porque: 'p'.repeat(201) }, { rotulo: 7 }, 'solta', { rotulo: '  ' }], recomendacao: 'inexistente' }
      ]
    })
  )
  assert.deepEqual(r[0]!.opcoes.map((o) => o.rotulo), ['a', 'b', 'c', 'd'], 'até 4 opções')
  assert.equal(r[0]!.recomendacao, undefined, 'a recomendada "e" ficou de fora das 4: cai fora')
  assert.deepEqual(r[1]!.opcoes, [{ rotulo: 'ok' }], 'rótulo longo, tipo errado e vazio saem; porquê longo demais sai sozinho')
  assert.equal(r[1]!.recomendacao, undefined, 'recomendação que não é um rótulo cai fora')
  assert.equal(lerPerguntasDaPo(base({ perguntasComOpcoes: [{ texto: 'a?', opcoes: [{ rotulo: 'x'.repeat(80) }] }, { texto: 'b?' }] }))[0]!.opcoes.length, 1, 'rótulo de exatamente 80 vale')
})

test('perguntasDaPo: a task de exemplo do laboratório chega pela leitura de verdade, e as outras sem opções', () => {
  const raiz = raizTemporaria()
  const lab = lerTasksDoProjeto(raiz, 'laboratorio', listar(raiz))
  const t = lab.tasks.find((x) => x.id === '22276.6')!
  assert.equal(t.perguntasDaPo.length, t.perguntas.length)
  assert.equal(t.perguntasDaPo[0]!.opcoes.length, 3)
  assert.equal(t.perguntasDaPo[0]!.recomendacao, 'Só a descrição')
  assert.deepEqual(t.perguntasDaPo[1]!.opcoes, [])
  assert.ok(lab.tasks.filter((x) => x.id !== '22276.6').every((x) => x.perguntasDaPo.length === 0))
})

// ------------------------------------------------------------------ os passos, o status e a bolinha

const rel = (iso: string) => `há ${iso.slice(11, 16)}`
const estadosDe = (t: TaskDaTela) => passosDaTask(t, rel, null).map((p) => `${p.rotulo}:${p.estado}`).join(' ')

test('passos da task: o atual em destaque, os anteriores feitos', () => {
  assert.equal(estadosDe(task('nova')), 'PEDIDO:feito SPEC:atual ENTREGA:pendente ATIVIDADE:pendente FECHADA:pendente')
  assert.equal(estadosDe(task('aberta', { spec: { em: '2026-11-04T10:05:00.000Z', por: 'po', tipo: 'desenvolvimento', porte: 'pequeno', criterios: 3 } })), 'PEDIDO:feito SPEC:feito ENTREGA:atual ATIVIDADE:pendente FECHADA:pendente')
  assert.equal(estadosDe(task('executando', { atividades: ['lab-x'], atividade: atividade({}) })), 'PEDIDO:feito SPEC:feito ENTREGA:feito ATIVIDADE:atual FECHADA:pendente')
  assert.equal(estadosDe(task('finalizada', { atividades: ['lab-x'] })), 'PEDIDO:feito SPEC:feito ENTREGA:feito ATIVIDADE:feito FECHADA:atual')
  assert.equal(estadosDe(task('pendencia')), 'PEDIDO:atual SPEC:pendente ENTREGA:pendente ATIVIDADE:pendente FECHADA:pendente')
})

test('passos da task: as frases da SPEC e da atividade', () => {
  const frase = (t: TaskDaTela, chave: string, po = null as Parameters<typeof passosDaTask>[2]) => passosDaTask(t, rel, po).find((p) => p.chave === chave)!.frase
  assert.equal(frase(task('nova'), 'spec', { ligada: true, rodando: null }), 'na fila da PO')
  assert.equal(frase(task('nova'), 'spec', { ligada: true, rodando: 'T1' }), 'a PO está escrevendo')
  assert.equal(frase(task('espera-voce', { perguntasDaPo: [pergunta('q1', 'a?'), pergunta('q2', 'b?'), pergunta('q3', 'c?'), pergunta('q4', 'd?')] }), 'spec'), 'a PO tem 4 perguntas')
  assert.equal(frase(task('aberta', { spec: { em: '2026-11-04T10:05:00.000Z', por: 'po', tipo: 'desenvolvimento', porte: 'pequeno', criterios: 3 } }), 'spec'), 'pronta há 10:05 · porte pequeno')
  assert.equal(frase(task('executando', { atividades: ['lab-x'], atividade: atividade({}) }), 'atividade'), 'DEV · 3 de 5 fases')
  assert.equal(frase(task('nova'), 'atividade'), 'nenhuma atividade ainda')
})

test('bolinha da aba: amarela espera, verde executa, vermelha erra, neutra o resto; sempre com a palavra', () => {
  assert.deepEqual(sinalDaTask('espera-voce'), { cor: 'amarelo', rotulo: 'espera você' })
  assert.deepEqual(sinalDaTask('executando'), { cor: 'verde', rotulo: 'executando' })
  assert.deepEqual(sinalDaTask('erro'), { cor: 'vermelho', rotulo: 'erro' })
  for (const s of ['nova', 'aberta', 'pendencia', 'bloqueada', 'cancelada', 'finalizada'] as StatusDaTask[]) assert.equal(sinalDaTask(s).cor, 'neutro')
})

test('ações de status: as mesmas transições de antes, cada uma com o efeito escrito', () => {
  const rotulos = (s: TaskDaTela['gravado']) => acoesDeStatus(task(s)).map((a) => `${a.rotulo}→${a.para}`)
  assert.deepEqual(rotulos('pendencia'), ['Priorizar→nova', 'Descartar→cancelada'])
  assert.deepEqual(rotulos('erro'), ['Tentar de novo→nova', 'Cancelar task→cancelada'])
  assert.deepEqual(rotulos('nova'), ['Cancelar task→cancelada'])
  assert.deepEqual(rotulos('bloqueada'), ['Cancelar task→cancelada'])
  assert.deepEqual(rotulos('finalizada'), ['Reabrir→nova'])
  assert.equal(acoesDeStatus(task('pendencia'))[0]!.efeito, 'vira task nova e entra na fila da PO')
  assert.ok(acoesDeStatus(task('erro')).every((a) => a.efeito.length > 0))
  assert.deepEqual(acoesDeStatus(task('executando', { atividade: atividade({}) })), [], 'com atividade viva quem manda é ela')
})
