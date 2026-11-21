import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  agruparPorItemDoAzure,
  arvoreDeTasks,
  contarPorStatus,
  linhaDoAzure,
  linhaDoStatus,
  oQuePede,
  ordemNatural,
  passoDaAtividade,
  progressoDoPai,
  ROTULO_DO_STATUS,
  rotuloDoIndicador,
  URGENCIA
} from '../compartilhado/tasks.ts'
import type { Resumo, StatusDaTask, TaskDaTela } from '../compartilhado/tipos.ts'

// As regras puras da tela das tasks (compartilhado/tasks.ts): ordem, árvore, contagens, progresso, rótulos.

function task(id: string, status: StatusDaTask = 'aberta', extra: Partial<TaskDaTela> = {}): TaskDaTela {
  return {
    id,
    apelido: 'lab',
    titulo: `Task ${id}`,
    status,
    gravado: status === 'executando' ? 'aberta' : status,
    pai: null,
    origem: { tipo: 'jean' },
    azure: null,
    spec: null,
    perguntas: [],
    motivo: null,
    criadaEm: '2026-11-01T10:00:00.000Z',
    mudouEm: '2026-11-01T10:00:00.000Z',
    atividades: [],
    atividade: null,
    temRetratoDoAzure: false,
    ...extra
  }
}
const ids = (ts: { id: string }[]) => ts.map((t) => t.id)
const em = (dia: number) => `2026-11-${String(dia).padStart(2, '0')}T12:00:00.000Z`

function atividade(extra: Partial<Resumo>): Resumo {
  return {
    slug: 'lab-x',
    apelido: 'lab',
    titulo: 'x',
    estado: 'executando',
    local: 'atividades',
    criadaEm: em(1),
    concluidaEm: null,
    fases: { total: 5, ok: 3, emCurso: 1, acrescentadas: 0 },
    criterios: 3,
    custo: { fasesUsd: 1, conducaoUsd: 1, totalUsd: 2 },
    perguntaAberta: null,
    agente: 'arquiteta',
    ...extra
  }
}

test('ordemNatural: cards, depois P, depois T; pai antes das filhas; filhas e P/T pelo número, não pelo texto', () => {
  const lista = ['T10', 'T2', 'P12', 'P3', '22277', '22276.10', '22276.2', '22276', '100'].map((id) => task(id))
  assert.deepEqual(ids(lista.sort(ordemNatural)), ['100', '22276', '22276.2', '22276.10', '22277', 'P3', 'P12', 'T2', 'T10'])
})

test('URGENCIA: a escala do DESIGN.md, do que pede o Jean ao que está parado', () => {
  const ordem = (['espera-voce', 'erro', 'executando', 'aberta', 'nova', 'bloqueada'] as StatusDaTask[]).map((s) => URGENCIA[s])
  assert.deepEqual(ordem, [0, 1, 2, 3, 4, 5])
  assert.equal(ROTULO_DO_STATUS['espera-voce'], 'espera você')
  assert.equal(ROTULO_DO_STATUS.pendencia, 'pendência')
  assert.equal(ROTULO_DO_STATUS.bloqueada, 'bloqueada')
})

test('árvore: o topo sobe pela urgência do mais urgente entre a task e as filhas abertas, e o desempate é a ordem natural', () => {
  const t = [
    task('100', 'nova'),
    task('200', 'aberta'),
    task('200.1', 'espera-voce', { pai: '200' }), // puxa o pai 200 para o alto
    task('300', 'executando'),
    task('400', 'aberta'),
    task('T1', 'aberta')
  ]
  assert.deepEqual(ids(arvoreDeTasks(t).topo.map((n) => n.task)), ['200', '300', '400', 'T1', '100'])
})

test('árvore: o pai leva TODAS as filhas; as abertas pela urgência, as fechadas depois, da mais recente para a mais antiga', () => {
  const t = [
    task('10', 'aberta'),
    task('10.1', 'finalizada', { pai: '10', mudouEm: em(3) }),
    task('10.2', 'nova', { pai: '10' }),
    task('10.3', 'cancelada', { pai: '10', mudouEm: em(9) }),
    task('10.4', 'executando', { pai: '10' }),
    task('10.5', 'finalizada', { pai: '10', mudouEm: em(5) })
  ]
  const [no] = arvoreDeTasks(t).topo
  assert.deepEqual(ids(no!.filhas), ['10.4', '10.2', '10.3', '10.5', '10.1'])
})

test('árvore: pendências e fechadas têm lista própria; fechadas da mais recente para a mais antiga, sem as filhas', () => {
  const t = [
    task('P2', 'pendencia'),
    task('P1', 'pendencia'),
    task('50', 'finalizada', { mudouEm: em(2) }),
    task('50.1', 'finalizada', { pai: '50', mudouEm: em(2) }),
    task('60', 'cancelada', { mudouEm: em(8) }),
    task('70', 'finalizada', { mudouEm: em(5) }),
    task('80', 'nova')
  ]
  const a = arvoreDeTasks(t)
  assert.deepEqual(ids(a.topo.map((n) => n.task)), ['80'])
  assert.deepEqual(ids(a.pendencias), ['P1', 'P2'])
  assert.deepEqual(ids(a.fechadas), ['60', '70', '50'])
})

test('árvore: filha cujo pai não existe na lista entra como topo; sem tasks, tudo vazio', () => {
  const a = arvoreDeTasks([task('22276.4', 'aberta', { pai: '22276' }), task('T1', 'nova')])
  assert.deepEqual(ids(a.topo.map((n) => n.task)), ['22276.4', 'T1'])
  assert.ok(a.topo.every((n) => n.filhas.length === 0))
  assert.deepEqual(arvoreDeTasks([]), { topo: [], pendencias: [], fechadas: [] })
})

test('grupos: pelo item pai do Azure, o mais urgente primeiro e "sem card" por último', () => {
  const t = [
    task('T1', 'espera-voce'), // sem card, mas a mais urgente: o grupo dela continua por último
    task('11', 'nova', { azure: { id: 11, pai: 900 } }),
    task('12', 'executando', { azure: { id: 12, pai: 800 } }),
    task('13', 'aberta', { azure: { id: 13, pai: 900 } }),
    task('T2', 'nova', { azure: { id: 99 } }) // card sem item pai: cai em "sem card"
  ]
  const g = agruparPorItemDoAzure(arvoreDeTasks(t).topo)
  assert.deepEqual(g.map((x) => x.item), [800, 900, null])
  assert.deepEqual(g.map((x) => ids(x.nos.map((n) => n.task))), [['12'], ['13', '11'], ['T1', 'T2']])
})

test('contagens: finalizadas não contam as canceladas; erro e bloqueada ficam sem número', () => {
  const t = [
    task('1', 'espera-voce'),
    task('2', 'espera-voce'),
    task('3', 'executando'),
    task('4', 'aberta'),
    task('5', 'aberta'),
    task('6', 'aberta'),
    task('7', 'nova'),
    task('P1', 'pendencia'),
    task('8', 'finalizada'),
    task('9', 'finalizada'),
    task('10', 'cancelada'),
    task('11', 'erro'),
    task('12', 'bloqueada')
  ]
  assert.deepEqual(contarPorStatus(t), { esperam: 2, executando: 1, abertas: 3, novas: 1, pendencias: 1, finalizadas: 2 })
  assert.deepEqual(contarPorStatus([]), { esperam: 0, executando: 0, abertas: 0, novas: 0, pendencias: 0, finalizadas: 0 })
})

test('progresso do pai: as canceladas saem da conta', () => {
  assert.deepEqual(progressoDoPai([{ status: 'finalizada' }, { status: 'finalizada' }, { status: 'aberta' }, { status: 'nova' }, { status: 'espera-voce' }, { status: 'executando' }]), { feitas: 2, total: 6 })
  assert.deepEqual(progressoDoPai([{ status: 'cancelada' }, { status: 'finalizada' }]), { feitas: 1, total: 1 })
  assert.deepEqual(progressoDoPai([]), { feitas: 0, total: 0 })
})

test('rótulo do indicador: o passo da atividade que anda; sem ela, o do status', () => {
  const com = (estado: Resumo['estado'], extra: Partial<Resumo> = {}) => atividade({ estado, ...extra })
  assert.equal(passoDaAtividade(com('spec')), 'SPEC')
  assert.equal(passoDaAtividade(com('plano')), 'PLANO')
  assert.equal(passoDaAtividade(com('executando')), 'DEV')
  assert.equal(passoDaAtividade(com('qa')), 'QA')
  assert.equal(passoDaAtividade(com('revisao')), 'REVISÃO')
  assert.equal(passoDaAtividade(com('aguardando-merge')), 'MERGE')
  assert.equal(passoDaAtividade(com('aguardando-ok', { perguntaAberta: { id: '1', tipo: 'gate-spec' } })), 'SPEC')
  assert.equal(passoDaAtividade(com('aguardando-ok', { perguntaAberta: { id: '1', tipo: 'gate-plano' } })), 'PLANO')
  assert.equal(passoDaAtividade(com('executando', { local: 'backlog' })), null, 'atividade que já foi para o backlog não é passo')
  assert.equal(passoDaAtividade(null), null)

  assert.equal(rotuloDoIndicador({ status: 'espera-voce', atividade: com('aguardando-ok', { perguntaAberta: { id: '1', tipo: 'gate-plano' } }) }), 'PLANO')
  assert.equal(rotuloDoIndicador({ status: 'executando', atividade: com('qa') }), 'QA')
  assert.equal(rotuloDoIndicador({ status: 'aberta', atividade: null }), 'SPEC')
  assert.equal(rotuloDoIndicador({ status: 'nova', atividade: null }), 'PO')
  assert.equal(rotuloDoIndicador({ status: 'pendencia', atividade: null }), 'FILA')
})

test('linha de status: o status em palavras e o detalhe', () => {
  const rel = (iso: string) => `há ${iso.slice(-2)}`
  const dat = () => '05/11'
  const pede = task('1', 'espera-voce', { atividade: atividade({ estado: 'aguardando-ok', perguntaAberta: { id: 'p', tipo: 'gate-plano' } }) })
  assert.equal(linhaDoStatus(pede, rel, dat), 'espera você · o seu ok no plano')
  assert.equal(linhaDoStatus(task('2', 'executando', { atividade: atividade({ estado: 'qa', fases: { total: 5, ok: 3, emCurso: 1, acrescentadas: 0 } }) }), rel, dat), 'executando · QA, 3 de 5 fases')
  assert.equal(linhaDoStatus(task('3', 'aberta', { spec: { em: '2026-11-04T10:05', por: 'po', tipo: 'código', porte: 'pequena', criterios: 3 } }), rel, dat), 'aberta · SPEC pronta há 05 · pequena')
  assert.equal(linhaDoStatus(task('4', 'nova'), rel, dat), 'nova · sem SPEC')
  assert.equal(linhaDoStatus(task('5', 'bloqueada', { motivo: 'espera a Jeni' }), rel, dat), 'bloqueada · espera a Jeni')
  assert.equal(linhaDoStatus(task('6', 'erro', { motivo: 'a SPEC não passou no gate' }), rel, dat), 'erro · a SPEC não passou no gate')
  assert.equal(linhaDoStatus(task('7', 'bloqueada'), rel, dat), 'bloqueada')
  assert.equal(linhaDoStatus(task('8', 'cancelada'), rel, dat), 'cancelada 05/11')
  assert.equal(linhaDoStatus(task('9', 'finalizada'), rel, dat), 'finalizada 05/11')
  assert.equal(oQuePede('gate-merge'), 'o seu ok no merge')
  assert.equal(oQuePede('pergunta'), 'uma resposta sua')
})

test('linha do Azure: um ou vários itens, última leitura boa, falha e "ainda não leu"', () => {
  const rel = () => 'há 3 min'
  assert.equal(linhaDoAzure(null, rel), null)
  assert.equal(linhaDoAzure({ itens: [22068], ultima: { em: 'x', ok: true } }, rel), 'Azure DevOps · acompanha o item 22068 · lido há 3 min')
  assert.equal(linhaDoAzure({ itens: [22068, 22070], ultima: { em: 'x', ok: true } }, rel), 'Azure DevOps · acompanha os itens 22068 e 22070 · lido há 3 min')
  assert.equal(linhaDoAzure({ itens: [1000, 2000, 3000], ultima: null }, rel), 'Azure DevOps · acompanha os itens 1000, 2000 e 3000 · ainda não leu')
  assert.equal(linhaDoAzure({ itens: [22068], ultima: { em: 'x', ok: false, mensagem: 'token recusado' } }, rel), 'Azure DevOps · acompanha o item 22068 · a última leitura falhou: token recusado')
  assert.equal(linhaDoAzure({ itens: [], ultima: null }, rel), 'Azure DevOps · nenhum item marcado · ainda não leu')
})
