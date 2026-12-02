import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CATEGORIAS_DO_PROJETO,
  type CategoriaDoProjeto,
  tasksDaCategoria,
  agruparPorItemDoAzure,
  arvoreDeTasks,
  contarPorStatus,
  esperaAPo,
  frasesDaSincronizacao,
  lerItensDigitados,
  linhaDaUltimaLeitura,
  linhaDoAzure,
  linhaDoStatus,
  oQuePede,
  ordemNatural,
  passoDaAtividade,
  progressoDoPai,
  ROTULO_DO_STATUS,
  rotuloDoIndicador,
  secoesDaPrincipal,
  URGENCIA
} from '../compartilhado/tasks.ts'
import type { Resumo, StatusDaTask, TaskDaTela, TasksDoProjeto } from '../compartilhado/tipos.ts'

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
  // 22/11: na tela, a pendência se chama registrada e a finalizada, concluída (os nomes gravados são os da ponte e não mudam).
  assert.equal(ROTULO_DO_STATUS.pendencia, 'registrada')
  assert.equal(ROTULO_DO_STATUS.finalizada, 'concluída')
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
  assert.equal(rotuloDoIndicador({ status: 'pendencia', atividade: null }), 'REGISTRADA')
})

test('linha de status: o status em palavras e o detalhe', () => {
  const rel = (iso: string) => `há ${iso.slice(-2)}`
  const dat = () => '05/11'
  const pede = task('1', 'espera-voce', { atividade: atividade({ estado: 'aguardando-ok', perguntaAberta: { id: 'p', tipo: 'gate-plano' } }) })
  assert.equal(linhaDoStatus(pede, rel, dat), 'espera você · o seu ok no plano')
  assert.equal(linhaDoStatus(task('2', 'executando', { atividade: atividade({ estado: 'qa', fases: { total: 5, ok: 3, emCurso: 1, acrescentadas: 0 } }) }), rel, dat), 'executando · QA, 3 de 5 fases')
  assert.equal(linhaDoStatus(task('3', 'aberta', { spec: { em: '2026-11-04T10:05', por: 'po', tipo: 'desenvolvimento', porte: 'pequeno', criterios: 3 } }), rel, dat), 'aberta · SPEC pronta há 05 · porte pequeno')
  // O porte vem como a ponte grava (`medio`, sem acento): a frase o escreve por extenso.
  assert.equal(linhaDoStatus(task('3', 'aberta', { spec: { em: '2026-11-04T10:05', por: 'po', tipo: 'desenvolvimento', porte: 'medio', criterios: 3 } }), rel, dat), 'aberta · SPEC pronta há 05 · porte médio')
  assert.equal(linhaDoStatus(task('4', 'nova'), rel, dat), 'nova · sem SPEC')
  assert.equal(linhaDoStatus(task('5', 'bloqueada', { motivo: 'espera a outra equipe' }), rel, dat), 'bloqueada · espera a outra equipe')
  assert.equal(linhaDoStatus(task('6', 'erro', { motivo: 'a SPEC não passou no gate' }), rel, dat), 'erro · a SPEC não passou no gate')
  assert.equal(linhaDoStatus(task('7', 'bloqueada'), rel, dat), 'bloqueada')
  assert.equal(linhaDoStatus(task('8', 'cancelada'), rel, dat), 'cancelada 05/11')
  assert.equal(linhaDoStatus(task('9', 'finalizada'), rel, dat), 'concluída 05/11')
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

// ------------------------------------------------------------------ a Principal

const doProjeto = (apelido: string, tasks: TaskDaTela[]): TasksDoProjeto => ({ apelido, moduloDasTasks: true, tasks: tasks.map((t) => ({ ...t, apelido })), semTask: [], po: { ligada: false, rodando: null }, azure: null })
const AGORA = Date.parse('2026-11-21T12:00:00.000Z')
const hAtras = (h: number) => new Date(AGORA - h * 3_600_000).toISOString()
const chavesDe = (xs: { tipo: string; task?: TaskDaTela; atividade?: Resumo }[]) => xs.map((x) => (x.tipo === 'task' ? `t:${x.task!.apelido}:${x.task!.id}` : `a:${x.atividade!.slug}`))

test('Principal: Esperam você mistura task e atividade sem task, a que espera há mais tempo primeiro', () => {
  const projetos = [
    doProjeto('rein', [task('22276.4', 'espera-voce', { mudouEm: hAtras(1) }), task('22143', 'espera-voce', { mudouEm: hAtras(5) })]),
    doProjeto('lab', [task('T7', 'espera-voce', { mudouEm: hAtras(3) })])
  ]
  const lista = {
    emCurso: [
      atividade({ slug: 'dkt-a', apelido: 'dkt', estado: 'aguardando-ok', criadaEm: hAtras(4), perguntaAberta: { id: 'p', tipo: 'gate-plano' } }),
      atividade({ slug: 'dkt-b', apelido: 'dkt', estado: 'aguardando-ok', criadaEm: hAtras(0.5), perguntaAberta: null }) // sem pergunta: não pede o Jean
    ]
  }
  const s = secoesDaPrincipal(projetos, lista, AGORA)
  assert.deepEqual(chavesDe(s.esperam), ['t:rein:22143', 'a:dkt-a', 't:lab:T7', 't:rein:22276.4'])
  assert.equal(s.totais.esperam, 4, 'o número do cabeçalho é o da lista: conta a atividade sem task')
})

test('Principal: a atividade que uma task cita aparece só pela task; sem task, em execução usa a mesma lista do projeto', () => {
  const projetos = [doProjeto('rein', [task('1', 'executando', { mudouEm: hAtras(2), atividades: ['rein-x'] })])]
  const lista = {
    emCurso: [
      atividade({ slug: 'rein-x', apelido: 'rein', estado: 'executando' }), // citada
      atividade({ slug: 'rein-y', apelido: 'rein', estado: 'qa', criadaEm: hAtras(6) }),
      atividade({ slug: 'rein-z', apelido: 'rein', estado: 'recebida' }), // "Registradas": não está em execução
      atividade({ slug: 'rein-w', apelido: 'rein', estado: 'executando', local: 'backlog' })
    ]
  }
  const s = secoesDaPrincipal(projetos, lista, AGORA)
  assert.deepEqual(chavesDe(s.executando), ['a:rein-y', 't:rein:1'])
  assert.equal(s.totais.executando, 2)
  assert.deepEqual(secoesDaPrincipal(projetos, null, AGORA).executando.map((x) => x.tipo), ['task'], 'sem a lista de atividades, só as tasks')
})

test('Principal: Prontas são as abertas de todos os projetos, a SPEC mais recente primeiro', () => {
  const spec = (h: number) => ({ em: hAtras(h), por: 'po', tipo: 'desenvolvimento', porte: 'pequeno', criterios: 2 })
  const projetos = [doProjeto('rein', [task('22276.5', 'aberta', { spec: spec(2) }), task('T41', 'aberta', { spec: spec(1) })]), doProjeto('mik', [task('T3', 'aberta', { spec: spec(26) }), task('T4', 'nova')])]
  const s = secoesDaPrincipal(projetos, { emCurso: [] }, AGORA)
  assert.deepEqual(s.prontas.map((t) => `${t.apelido}:${t.id}`), ['rein:T41', 'rein:22276.5', 'mik:T3'])
  assert.deepEqual(s.novas.map((t) => t.id), ['T4'])
})

test('Principal: "Chegaram do Azure hoje" são as do Azure criadas nas últimas 24 h, a mais nova primeiro', () => {
  const doAzure = (id: string, h: number) => task(id, 'nova', { origem: { tipo: 'azure', ref: id }, criadaEm: hAtras(h) })
  const projetos = [doProjeto('rein', [doAzure('22422', 3), doAzure('22400', 23.9), doAzure('22300', 24), doAzure('22200', 30), task('T1', 'nova', { criadaEm: hAtras(1) }), task('22500', 'aberta', { origem: { tipo: 'azure' }, criadaEm: 'sem data' })])]
  const s = secoesDaPrincipal(projetos, { emCurso: [] }, AGORA)
  assert.deepEqual(s.azureHoje.map((t) => t.id), ['22422', '22400'], 'exatamente 24 h já saiu; origem de outro tipo e data inválida ficam de fora')
})

test('Principal: os seis totais somam todos os projetos e vazio dá tudo zero', () => {
  const projetos = [
    doProjeto('rein', [task('1', 'aberta'), task('2', 'aberta'), task('3', 'pendencia'), task('4', 'finalizada'), task('5', 'cancelada')]),
    doProjeto('lab', [task('T1', 'aberta'), task('T2', 'nova'), task('T3', 'pendencia'), task('T4', 'finalizada')])
  ]
  assert.deepEqual(secoesDaPrincipal(projetos, { emCurso: [] }, AGORA).totais, { esperam: 0, executando: 0, abertas: 3, novas: 1, pendencias: 2, finalizadas: 2 })
  const vazio = secoesDaPrincipal([], null, AGORA)
  assert.deepEqual(vazio.totais, { esperam: 0, executando: 0, abertas: 0, novas: 0, pendencias: 0, finalizadas: 0 })
  assert.deepEqual([vazio.esperam, vazio.executando, vazio.prontas, vazio.azureHoje], [[], [], [], []])
})

// ------------------------------------------------------------------ as tasks do Azure na Configuração

test('lerItensDigitados: vírgula, espaço e quebra de linha; repetido, fora da faixa, vazio e mais de 20', () => {
  assert.deepEqual(lerItensDigitados('22068'), { ok: true, itens: [22068] })
  assert.deepEqual(lerItensDigitados('22068, 22070,22071'), { ok: true, itens: [22068, 22070, 22071] })
  assert.deepEqual(lerItensDigitados('  22068   22070\n22071 '), { ok: true, itens: [22068, 22070, 22071] })
  assert.deepEqual(lerItensDigitados(''), { ok: true, itens: [] })
  assert.deepEqual(lerItensDigitados(' , '), { ok: true, itens: [] })
  assert.deepEqual(lerItensDigitados('100 999999999'), { ok: true, itens: [100, 999999999] }, 'os limites da faixa valem')
  const repetido = lerItensDigitados('22068 22070 22068')
  assert.equal(repetido.ok, false)
  assert.match(repetido.ok ? '' : repetido.erro, /22068.*mais de uma vez/)
  for (const ruim of ['99', '1000000000', '0123', 'abc', '22068 x', '-5', '22,5']) assert.equal(lerItensDigitados(ruim).ok, false, `"${ruim}" não é um item`)
  const vinte = Array.from({ length: 20 }, (_, i) => 1000 + i).join(' ')
  assert.equal(lerItensDigitados(vinte).ok, true)
  const vinteEUm = lerItensDigitados(`${vinte} 5000`)
  assert.equal(vinteEUm.ok, false)
  assert.match(vinteEUm.ok ? '' : vinteEUm.erro, /até 20.*21/)
})

test('linha da última leitura e frase da sincronização', () => {
  const rel = () => 'há 3 min'
  assert.equal(linhaDaUltimaLeitura(null, rel), 'Ainda não leu.')
  assert.equal(linhaDaUltimaLeitura({ em: 'x', ok: true, cards: 4 }, rel), 'Última leitura: há 3 min, 4 cards.')
  assert.equal(linhaDaUltimaLeitura({ em: 'x', ok: true, cards: 1 }, rel), 'Última leitura: há 3 min, 1 card.')
  assert.equal(linhaDaUltimaLeitura({ em: 'x', ok: true }, rel), 'Última leitura: há 3 min.')
  assert.equal(linhaDaUltimaLeitura({ em: 'x', ok: false, mensagem: 'token recusado.' }, rel), 'A última leitura falhou há 3 min: token recusado.')
  // 02/12: card do Azure não vira mais task; a frase diz quantos foram lidos e, se houver, quantas tasks de antes mudaram.
  assert.equal(frasesDaSincronizacao({ cards: 6, atualizadas: [] }), 'Leu 6 cards do Azure, guardados só para consulta: card não vira task.')
  assert.equal(frasesDaSincronizacao({ cards: 1, atualizadas: [] }), 'Leu 1 card do Azure, guardado só para consulta: card não vira task.')
  assert.equal(frasesDaSincronizacao({ cards: 9, atualizadas: ['a'] }), 'Leu 9 cards do Azure, guardados só para consulta: card não vira task. 1 task de antes recebeu o estado novo do card.')
  assert.equal(frasesDaSincronizacao({ cards: 9, atualizadas: ['a', 'b'] }), 'Leu 9 cards do Azure, guardados só para consulta: card não vira task. 2 tasks de antes receberam o estado novo do card.')
})

// 21/11: a task com filhas é só o contêiner delas (o card grande que foi dividido). Na Principal das fixtures o card 22276
// aparecia em "Prontas para entregar" junto das próprias filhas.
test('a task pai não conta como aberta nem nova, e não entra nas prontas nem nas novas da Principal', () => {
  const tasks = [task('22276', 'aberta'), task('22276.1', 'aberta', { pai: '22276' }), task('22276.2', 'nova', { pai: '22276' }), task('T5', 'nova'), task('T6', 'nova', {}), task('T6.1', 'aberta', { pai: 'T6' })]
  const c = contarPorStatus(tasks)
  assert.deepEqual([c.abertas, c.novas], [2, 2], 'abertas: 22276.1 e T6.1; novas: 22276.2 e T5')
  // Em OUTRO projeto, um `T6` sem filhas continua contando: o número só é único dentro do projeto.
  const outro = { ...task('T6', 'nova'), apelido: 'outro' }
  const projetos: TasksDoProjeto[] = [
    { apelido: 'lab', moduloDasTasks: true, tasks, semTask: [], po: { ligada: false, rodando: null }, azure: null },
    { apelido: 'outro', moduloDasTasks: true, tasks: [outro], semTask: [], po: { ligada: false, rodando: null }, azure: null }
  ]
  const s = secoesDaPrincipal(projetos, { emCurso: [] }, Date.parse('2026-11-21T12:00:00Z'))
  assert.deepEqual(s.prontas.map((t) => t.id).sort(), ['22276.1', 'T6.1'])
  assert.deepEqual(s.novas.map((t) => `${t.apelido}:${t.id}`).sort(), ['lab:22276.2', 'lab:T5', 'outro:T6'])
  assert.deepEqual([s.totais.abertas, s.totais.novas], [2, 3])
})

test('linha da task nova: depende da PO do projeto (rodando, na fila, tentou 2 vezes, desligada)', () => {
  const rel = (iso: string) => iso
  const dat = () => ''
  const nova = (po: TaskDaTela['po'] = null) => task('22276.6', 'nova', { po })
  assert.equal(linhaDoStatus(nova(), rel, dat, { ligada: true, rodando: '22276.6' }), 'nova · a PO está escrevendo a SPEC')
  assert.equal(linhaDoStatus(nova({ tentativas: 2, resultado: 'perguntas', proposta: [] }), rel, dat, { ligada: true, rodando: '22276.6' }), 'nova · a PO está escrevendo a SPEC', 'rodando manda sobre as tentativas')
  assert.equal(linhaDoStatus(nova(), rel, dat, { ligada: true, rodando: null }), 'nova · na fila da PO')
  assert.equal(linhaDoStatus(nova(), rel, dat, { ligada: true, rodando: '22276.7' }), 'nova · na fila da PO', 'a rodada é de outra task')
  assert.equal(linhaDoStatus(nova({ tentativas: 1, resultado: 'perguntas', proposta: [] }), rel, dat, { ligada: true, rodando: null }), 'nova · na fila da PO')
  assert.equal(linhaDoStatus(nova({ tentativas: 2, resultado: 'spec-invalida', proposta: [] }), rel, dat, { ligada: true, rodando: null }), 'nova · a PO tentou 2 vezes e não fechou a SPEC')
  assert.equal(linhaDoStatus(nova({ tentativas: 3, resultado: 'erro', proposta: [] }), rel, dat, { ligada: true, rodando: null }), 'nova · a PO tentou 2 vezes e não fechou a SPEC')
  assert.equal(linhaDoStatus(nova(), rel, dat, { ligada: false, rodando: null }), 'nova · sem SPEC')
  assert.equal(linhaDoStatus(nova({ tentativas: 5, resultado: 'erro', proposta: [] }), rel, dat, { ligada: false, rodando: null }), 'nova · sem SPEC', 'desligada: as tentativas antigas não aparecem')
  // Desligada com uma rodada ainda em curso (o dono apagou o arquivo no meio): a trava é um fato, a linha o diz.
  assert.equal(linhaDoStatus(nova(), rel, dat, { ligada: false, rodando: '22276.6' }), 'nova · a PO está escrevendo a SPEC')
  assert.equal(linhaDoStatus(nova(), rel, dat), 'nova · sem SPEC', 'sem a PO do projeto (tela sem os dados): a frase de sempre')
  // A fila parou sozinha (login caído, limite do plano): a linha diz o motivo em vez de "na fila".
  const pausa = { ate: '2026-11-21T23:57:00.000Z', motivo: 'o login do Claude Code expirou ou não existe' }
  assert.equal(linhaDoStatus(nova(), rel, dat, { ligada: true, rodando: null, pausa }), 'nova · a PO está parada: o login do Claude Code expirou ou não existe')
  assert.equal(linhaDoStatus(nova({ tentativas: 2, resultado: 'erro', proposta: [] }), rel, dat, { ligada: true, rodando: null, pausa }), 'nova · a PO tentou 2 vezes e não fechou a SPEC', 'a task que a PO já largou não volta com a fila')
  assert.equal(linhaDoStatus(nova(), rel, dat, { ligada: false, rodando: null, pausa }), 'nova · sem SPEC', 'desligada: a pausa não interessa')
})

test('linha da task que espera a PO: as perguntas, ou a divisão proposta', () => {
  const rel = (iso: string) => iso
  const dat = () => ''
  const po = (proposta: { titulo: string }[] = []) => ({ tentativas: 1, resultado: 'perguntas', proposta })
  assert.equal(linhaDoStatus(task('1', 'espera-voce', { perguntas: ['a?'], po: po() }), rel, dat), 'espera você · a PO tem 1 pergunta')
  assert.equal(linhaDoStatus(task('1', 'espera-voce', { perguntas: ['a?', 'b?', 'c?'], po: po() }), rel, dat), 'espera você · a PO tem 3 perguntas')
  assert.equal(linhaDoStatus(task('1', 'espera-voce', { perguntas: ['a?'], po: po([{ titulo: 'A' }, { titulo: 'B' }]) }), rel, dat), 'espera você · a PO propõe dividir em 2 tasks', 'a proposta manda sobre as perguntas')
  assert.equal(linhaDoStatus(task('1', 'espera-voce'), rel, dat), 'espera você')
  // o ok da Arquiteta continua mandando quando há atividade viva
  const viva = task('2', 'espera-voce', { perguntas: ['a?'], atividade: atividade({ estado: 'aguardando-ok', perguntaAberta: { id: 'p', tipo: 'gate-spec' } }) })
  assert.equal(linhaDoStatus(viva, rel, dat), 'espera você · o seu ok na SPEC')
  // quem é pergunta da PO (e a tela deixa responder)
  assert.equal(esperaAPo(task('1', 'espera-voce')), true)
  assert.equal(esperaAPo(viva), false)
  assert.equal(esperaAPo(task('3', 'nova')), false)
  assert.equal(esperaAPo(task('4', 'executando', { gravado: 'espera-voce' })), false, 'exibida executando: a atividade corre')
})

// ------------------------------------------------------------------ as categorias da tela do projeto (22/11)

test('categorias do projeto: cada status tem a sua, e novas e abertas andam juntas', () => {
  const tasks = [
    task('T1', 'espera-voce'),
    task('T2', 'erro'),
    task('T3', 'executando'),
    task('T4', 'aberta'),
    task('T5', 'nova'),
    task('T6', 'bloqueada'),
    task('P1', 'pendencia'),
    task('T7', 'finalizada', { mudouEm: '2026-11-04T10:00:00.000Z' }),
    task('T8', 'cancelada', { mudouEm: '2026-11-05T10:00:00.000Z' })
  ]
  const ids = (c: CategoriaDoProjeto) => tasksDaCategoria(tasks, c).nos.map((n) => n.task.id)
  assert.deepEqual(CATEGORIAS_DO_PROJETO.map((c) => c.titulo), ['Esperam você', 'Executando', 'Novas e abertas', 'Registradas', 'Concluídas'])
  assert.deepEqual(ids('esperam'), ['T1', 'T2'], 'a task em erro pede uma decisão do dono')
  assert.deepEqual(ids('executando'), ['T3'])
  assert.deepEqual(ids('abertas'), ['T4', 'T5', 'T6'], 'a aberta antes da nova; a bloqueada fica com elas')
  assert.deepEqual(ids('registradas'), ['P1'])
  assert.deepEqual(ids('concluidas'), ['T8', 'T7'], 'a mais recente primeiro, e a cancelada fica na lista')
  assert.deepEqual(CATEGORIAS_DO_PROJETO.map((c) => tasksDaCategoria(tasks, c.id).n), [2, 1, 3, 1, 2])
  // Toda task cai em exatamente uma categoria.
  assert.equal(CATEGORIAS_DO_PROJETO.flatMap((c) => c.status).length, new Set(CATEGORIAS_DO_PROJETO.flatMap((c) => c.status)).size)
  assert.equal(new Set(CATEGORIAS_DO_PROJETO.flatMap((c) => c.status)).size, Object.keys(ROTULO_DO_STATUS).length)
})

test('categorias do projeto: o pai é só o cabeçalho das filhas que estão na categoria, e não conta', () => {
  const tasks = [
    task('10', 'aberta'),
    task('10.1', 'finalizada', { pai: '10' }),
    task('10.2', 'aberta', { pai: '10' }),
    task('10.3', 'nova', { pai: '10' }),
    task('10.4', 'executando', { pai: '10' }),
    task('20', 'aberta'),
    // O pai registrado não está no topo da árvore: a filha aberta dele entra solta, para não sumir.
    task('P2', 'pendencia'),
    task('30.1', 'aberta', { pai: 'P2' })
  ]
  const abertas = tasksDaCategoria(tasks, 'abertas')
  assert.deepEqual(abertas.nos.map((n) => [n.task.id, n.filhas.map((f) => f.id)]), [['10', ['10.2', '10.3']], ['20', []], ['30.1', []]])
  assert.equal(abertas.n, 4, '10.2, 10.3, 20 e 30.1: o pai 10 é contêiner')
  const executando = tasksDaCategoria(tasks, 'executando')
  assert.deepEqual(executando.nos.map((n) => [n.task.id, n.filhas.map((f) => f.id)]), [['10', ['10.4']]], 'o mesmo pai aparece como cabeçalho da filha que executa')
  assert.equal(executando.n, 1)
  assert.deepEqual(tasksDaCategoria(tasks, 'esperam'), { nos: [], n: 0 })
  assert.deepEqual(tasksDaCategoria(tasks, 'concluidas').nos.map((n) => n.task.id), ['10.1'])
})
