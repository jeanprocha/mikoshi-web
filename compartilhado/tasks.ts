// 21/11/2026: as regras PURAS da tela das tasks (a árvore, as contagens, o rótulo de cada ficha). Sem Node nem DOM: roda no
// navegador e nos testes. O status que chega aqui é o EXIBIDO (`TaskDaTela.status`), o mesmo que o servidor calcula.

import { alvoDoGate, ESTADOS_ATIVOS, type Resumo, type StatusDaTask, type TaskDaTela, type TasksDoProjeto } from './tipos.ts'

export const ROTULO_DO_STATUS: Record<StatusDaTask, string> = {
  nova: 'nova',
  aberta: 'aberta',
  executando: 'executando',
  'espera-voce': 'espera você',
  pendencia: 'pendência',
  bloqueada: 'bloqueada',
  erro: 'erro',
  cancelada: 'cancelada',
  finalizada: 'finalizada'
}

/**
 * Quanto mais perto de zero, mais alto na lista. Os seis primeiros são a Escala de Urgência do DESIGN.md (o que pede o Jean
 * sobe; o que está parado desce). Os três de baixo nunca disputam a ordem do topo (pendência e fechadas têm lista própria), mas
 * uma filha pode ter qualquer status, e a conta precisa de um número para todos.
 */
export const URGENCIA: Record<StatusDaTask, number> = {
  'espera-voce': 0,
  erro: 1,
  executando: 2,
  aberta: 3,
  nova: 4,
  bloqueada: 5,
  pendencia: 6,
  finalizada: 7,
  cancelada: 7
}

const FECHADA: readonly StatusDaTask[] = ['finalizada', 'cancelada']
export const estaFechada = (t: Pick<TaskDaTela, 'status'>) => FECHADA.includes(t.status)

/** Cards (número) antes de `P`, antes de `T`; dentro do número, o pai antes das filhas e as filhas pelo número (T2 antes de T10). Mesma regra do servidor (`chaveDeOrdem`). */
function chaveDeOrdem(id: string): [number, number, number] {
  const [base = '', filha] = id.split('.')
  const grupo = /^\d/.test(base) ? 0 : base.startsWith('P') ? 1 : 2
  const numero = Number(/^\d/.test(base) ? base : base.slice(1))
  return [grupo, numero, filha === undefined ? -1 : Number(filha)]
}
export function ordemNatural(a: Pick<TaskDaTela, 'id'>, b: Pick<TaskDaTela, 'id'>): number {
  const x = chaveDeOrdem(a.id)
  const y = chaveDeOrdem(b.id)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

export const maisRecente = (a: TaskDaTela, b: TaskDaTela) => Date.parse(b.mudouEm || '') - Date.parse(a.mudouEm || '') || ordemNatural(a, b)
const porUrgencia = (a: TaskDaTela, b: TaskDaTela) => URGENCIA[a.status] - URGENCIA[b.status] || ordemNatural(a, b)

export type NoDaArvore = { task: TaskDaTela; filhas: TaskDaTela[] }
export type ArvoreDeTasks = { topo: NoDaArvore[]; pendencias: TaskDaTela[]; fechadas: TaskDaTela[] }

/**
 * O que a tela desenha: o topo (com TODAS as filhas de cada um, de qualquer status), as pendências e as fechadas. Uma filha
 * cujo pai não está na lista entra como topo, senão sumiria da tela. O pai de uma filha que está fechado ou é pendência leva
 * a filha junto para a lista dele (não aparece no topo).
 */
export function arvoreDeTasks(tasks: TaskDaTela[]): ArvoreDeTasks {
  const ids = new Set(tasks.map((t) => t.id))
  const filhasDe = new Map<string, TaskDaTela[]>()
  const soltas: TaskDaTela[] = []
  for (const t of tasks) {
    if (t.pai && ids.has(t.pai)) filhasDe.set(t.pai, [...(filhasDe.get(t.pai) ?? []), t])
    else soltas.push(t)
  }
  const abertas = (fs: TaskDaTela[]) => fs.filter((f) => !estaFechada(f))
  const urgenciaDoNo = (n: NoDaArvore) => Math.min(URGENCIA[n.task.status], ...abertas(n.filhas).map((f) => URGENCIA[f.status]))
  const topo: NoDaArvore[] = soltas
    .filter((t) => t.status !== 'pendencia' && !estaFechada(t))
    .map((task) => {
      const todas = filhasDe.get(task.id) ?? []
      const filhas = [...abertas(todas).sort(porUrgencia), ...todas.filter(estaFechada).sort(maisRecente)]
      return { task, filhas }
    })
    .sort((a, b) => urgenciaDoNo(a) - urgenciaDoNo(b) || ordemNatural(a.task, b.task))
  return {
    topo,
    pendencias: soltas.filter((t) => t.status === 'pendencia').sort(ordemNatural),
    fechadas: soltas.filter(estaFechada).sort(maisRecente)
  }
}

export type GrupoDeTopo = {
  /** O item pai do Azure (`azure.pai`); `null` é o grupo "Sem card do Azure". */
  item: number | null
  nos: NoDaArvore[]
}

/**
 * Agrupa o topo pelo item pai do Azure, na ordem em que cada grupo aparece primeiro (o mais urgente sobe) e com o grupo "sem
 * card" por último. A tela só escreve o título do grupo quando há mais de um ou quando há card do Azure.
 */
export function agruparPorItemDoAzure(topo: NoDaArvore[]): GrupoDeTopo[] {
  const grupos: GrupoDeTopo[] = []
  for (const no of topo) {
    const item = no.task.azure?.pai ?? null
    const g = grupos.find((x) => x.item === item)
    if (g) g.nos.push(no)
    else grupos.push({ item, nos: [no] })
  }
  return [...grupos.filter((g) => g.item !== null), ...grupos.filter((g) => g.item === null)]
}

export type ContagemDeTasks = { esperam: number; executando: number; abertas: number; novas: number; pendencias: number; finalizadas: number }

const PORTE_POR_EXTENSO: Record<string, string> = { pequeno: 'pequeno', medio: 'médio', grande: 'grande' }

/**
 * A task que tem filhas é só o CONTÊINER delas (o card grande do Azure que foi dividido): o trabalho a entregar são as filhas. Por isso ela
 * não conta como "aberta" nem "nova", nem entra na lista do que está pronto para entregar; senão o card dividido aparecia duas vezes.
 */
export function idsDosPais(tasks: Pick<TaskDaTela, 'pai'>[]): Set<string> {
  return new Set(tasks.flatMap((t) => (t.pai ? [t.pai] : [])))
}

/** Os seis números da régua. `finalizadas` não conta as canceladas; erro e bloqueada não têm número (aparecem na lista). */
export function contarPorStatus(tasks: TaskDaTela[]): ContagemDeTasks {
  const pais = idsDosPais(tasks)
  const n = (s: StatusDaTask) => tasks.filter((t) => t.status === s).length
  const semPais = (s: StatusDaTask) => tasks.filter((t) => t.status === s && !pais.has(t.id)).length
  return { esperam: n('espera-voce'), executando: n('executando'), abertas: semPais('aberta'), novas: semPais('nova'), pendencias: n('pendencia'), finalizadas: n('finalizada') }
}

/** "2 de 6": as canceladas saem da conta (a task que não vai mais acontecer não atrasa o pai). */
export function progressoDoPai(filhas: Pick<TaskDaTela, 'status'>[]): { feitas: number; total: number } {
  const validas = filhas.filter((f) => f.status !== 'cancelada')
  return { feitas: validas.filter((f) => f.status === 'finalizada').length, total: validas.length }
}

// ------------------------------------------------------------------ o rótulo e a linha de cada ficha

const viva = (a: Resumo | null): a is Resumo => !!a && a.local === 'atividades' && ESTADOS_ATIVOS.includes(a.estado)

/** O passo da atividade ligada, em caixa alta curta; `null` quando a task não tem atividade andando. */
export function passoDaAtividade(a: Resumo | null): string | null {
  if (!viva(a)) return null
  switch (a.estado) {
    case 'recebida':
    case 'spec':
      return 'SPEC'
    case 'plano':
      return 'PLANO'
    case 'aguardando-ok':
      // Esperando o ok: o da SPEC ou o do plano, e quem diz é a pergunta aberta.
      return a.perguntaAberta ? (alvoDoGate(a.perguntaAberta.tipo) === 'spec' ? 'SPEC' : 'PLANO') : 'PLANO'
    case 'executando':
      return 'DEV'
    case 'qa':
      return 'QA'
    case 'revisao':
      return 'REVISÃO'
    case 'aguardando-merge':
      return 'MERGE'
    default:
      return null
  }
}

/** O rótulo do indicador: o passo da atividade e, sem ele, o do status ("SPEC" aberta, "PO" nova, "FILA" pendência). */
export function rotuloDoIndicador(t: Pick<TaskDaTela, 'status' | 'atividade'>): string {
  const passo = passoDaAtividade(t.atividade)
  if (passo && (t.status === 'executando' || t.status === 'espera-voce' || t.status === 'erro')) return passo
  switch (t.status) {
    case 'aberta':
      return 'SPEC'
    case 'nova':
      return 'PO'
    case 'pendencia':
      return 'FILA'
    case 'bloqueada':
      return 'PARADA'
    case 'erro':
      return 'ERRO'
    case 'espera-voce':
      return 'VOCÊ'
    case 'executando':
      return 'DEV'
    default:
      return ''
  }
}

/** O que o Jean precisa fazer, pelo tipo da pergunta aberta da atividade. */
export function oQuePede(tipo: string | undefined): string {
  if (tipo === 'gate-spec') return 'o seu ok na SPEC'
  if (tipo === 'gate-plano') return 'o seu ok no plano'
  if (tipo === 'gate-merge') return 'o seu ok no merge'
  if (tipo === 'gate-conclusao') return 'o seu ok para concluir sem merge'
  if (tipo === 'comando') return 'o seu ok para rodar um comando'
  return 'uma resposta sua'
}

/** `true` quando a task espera o dono por causa da PO (status gravado `espera-voce`, sem atividade viva pedindo ok): é a pergunta DELA, a que a tela deixa responder. */
export const esperaAPo = (t: Pick<TaskDaTela, 'gravado' | 'status' | 'atividade'>) => t.gravado === 'espera-voce' && t.status === 'espera-voce' && !viva(t.atividade)

/** "a PO tem 2 perguntas", "a PO propõe dividir em 3 tasks"; `null` quando a task não guarda nada da PO. */
function daPo(t: TaskDaTela): string | null {
  const proposta = t.po?.proposta.length ?? 0
  if (proposta > 0) return `a PO propõe dividir em ${proposta} ${proposta === 1 ? 'task' : 'tasks'}`
  if (t.perguntas.length > 0) return `a PO tem ${t.perguntas.length} ${t.perguntas.length === 1 ? 'pergunta' : 'perguntas'}`
  return null
}

/**
 * A linha em mono sob o título: o status em palavras e o detalhe. `relativo` vem de fora (a tela tem o relógio), e `data` escreve
 * a data curta das fechadas.
 */
export function linhaDoStatus(t: TaskDaTela, relativo: (iso: string) => string, data: (iso: string) => string, po?: TasksDoProjeto['po'] | null): string {
  const rot = ROTULO_DO_STATUS[t.status]
  const a = t.atividade
  const com = (detalhe: string | null | undefined) => (detalhe ? `${rot} · ${detalhe}` : rot)
  switch (t.status) {
    case 'espera-voce':
      if (a?.perguntaAberta) return com(oQuePede(a.perguntaAberta.tipo))
      return com(daPo(t))
    case 'executando': {
      const passo = passoDaAtividade(a)
      const fases = a && a.fases.total > 0 ? `${a.fases.ok} de ${a.fases.total} ${a.fases.total === 1 ? 'fase' : 'fases'}` : null
      return com([passo, fases].filter(Boolean).join(', '))
    }
    case 'aberta':
      // O porte vem como a ponte o grava (`pequeno`, `medio`, `grande`): na frase leva a palavra "porte" e o acento.
      return com(['SPEC pronta' + (t.spec?.em ? ` ${relativo(t.spec.em)}` : ''), t.spec?.porte ? `porte ${PORTE_POR_EXTENSO[t.spec.porte] ?? t.spec.porte}` : null].filter(Boolean).join(' · '))
    case 'nova':
      // A PO ligada e o rastro dela dizem em que pé está a SPEC; sem ela (ou sem saber dela), a frase de sempre.
      if (po?.rodando === t.id) return com('a PO está escrevendo a SPEC')
      if (po?.ligada && (t.po?.tentativas ?? 0) >= 2) return com('a PO tentou 2 vezes e não fechou a SPEC')
      // A fila parou sozinha (login caído, limite do plano): "na fila" seria verdade e não diria por que nada anda.
      if (po?.ligada && po.pausa) return com(`a PO está parada: ${po.pausa.motivo}`)
      if (po?.ligada) return com('na fila da PO')
      return com('sem SPEC')
    case 'pendencia':
      return com(t.origem.nota ?? 'achado sem decisão')
    case 'bloqueada':
    case 'erro':
      return com(t.motivo)
    case 'finalizada':
    case 'cancelada':
      return t.mudouEm ? `${rot} ${data(t.mudouEm)}` : rot
  }
}

// ------------------------------------------------------------------ o cabeçalho do projeto

/** "22068", "22068 e 22070", "22068, 22070 e 22071". */
const listaDeNumeros = (ns: number[]) => (ns.length <= 1 ? ns.join('') : `${ns.slice(0, -1).join(', ')} e ${ns[ns.length - 1]}`)

/**
 * A segunda metade da linha do cabeçalho: o que o Azure acompanha e quando foi a última leitura. `null` sem configuração do Azure.
 * `relativo` escreve "há 3 min" (ou "agora"). A leitura que falhou diz a mensagem: o Jean precisa saber por que a lista parou.
 */
export function linhaDoAzure(azure: { itens: number[]; ultima: { em: string; ok: boolean; mensagem?: string } | null } | null, relativo: (iso: string) => string): string | null {
  if (!azure) return null
  const itens = azure.itens.length === 0 ? 'nenhum item marcado' : azure.itens.length === 1 ? `acompanha o item ${azure.itens[0]}` : `acompanha os itens ${listaDeNumeros(azure.itens)}`
  const leitura = !azure.ultima ? 'ainda não leu' : azure.ultima.ok ? `lido ${relativo(azure.ultima.em)}` : `a última leitura falhou: ${azure.ultima.mensagem ?? 'sem mensagem'}`
  return `Azure DevOps · ${itens} · ${leitura}`
}

// ------------------------------------------------------------------ a Principal (a home em volta das tasks)

/**
 * Os estados em que uma atividade viva SEM task conta como "em execução". Mora aqui (e `Projeto.tsx` importa daqui) para a Visão
 * geral do projeto e a Principal nunca discordarem do que é "andando": G.29 trata plano, QA, revisão e o merge já dado como trabalho andando.
 */
export const EM_EXECUCAO: readonly string[] = ['executando', 'spec', 'plano', 'qa', 'revisao', 'aguardando-merge']

/**
 * "Pede o Jean" é a pergunta aberta, não o estado (2026-10-24: depois de uma devolução a atividade fica em `aguardando-ok` com a
 * Arquiteta refazendo o plano, e aí não há nada a responder). É a mesma regra de `pede` em `web/src/Ficha.tsx`; está repetida aqui
 * porque `compartilhado/` não importa do front.
 */
export const atividadePedeVoce = (a: Resumo) => a.local === 'atividades' && a.perguntaAberta !== null

const DIA_MS = 24 * 60 * 60 * 1000

/** Um item de "Esperam você" ou de "Executando": ou a task, ou uma atividade viva que nenhuma task cita. `desde` é o relógio da espera. */
export type ItemDaPrincipal = { tipo: 'task'; task: TaskDaTela; desde: number } | { tipo: 'atividade'; atividade: Resumo; desde: number }

export type SecoesDaPrincipal = {
  esperam: ItemDaPrincipal[]
  executando: ItemDaPrincipal[]
  /** As tasks `aberta` (SPEC pronta) de todos os projetos: o que o Jean pode entregar. */
  prontas: TaskDaTela[]
  /** As tasks que vieram do Azure nas últimas 24 h, da mais nova para a mais antiga. */
  azureHoje: TaskDaTela[]
  /** As tasks `nova` (sem SPEC ainda). Não é seção da Principal: só aparece quando o filtro "Novas" da régua está ligado. */
  novas: TaskDaTela[]
  /**
   * Os seis números da régua. Esperam e executando contam o que a seção mostra (tasks E atividades sem task): o número do
   * cabeçalho tem de ser o da lista embaixo. Os outros quatro são só de tasks (atividade sem task não tem esses status).
   */
  totais: ContagemDeTasks
}

const ms = (iso: string | null | undefined) => {
  const n = Date.parse(iso ?? '')
  return Number.isNaN(n) ? NaN : n
}
/** Data inválida vai para o fim de uma lista que começa pelo mais antigo (sem data, não dá para dizer que espera há muito). */
const aoFim = (n: number) => (Number.isNaN(n) ? Infinity : n)

/**
 * As quatro listas da Principal e os seis totais, de todos os projetos. Uma atividade que alguma task cita NÃO entra como
 * atividade: ela já aparece pela task (senão apareceria duas vezes). `lista` é a de `/api/atividades` (`null` enquanto carrega).
 */
export function secoesDaPrincipal(projetos: TasksDoProjeto[], lista: { emCurso: Resumo[] } | null, agoraMs: number): SecoesDaPrincipal {
  const tasks = projetos.flatMap((p) => p.tasks)
  const citadas = new Set(tasks.flatMap((t) => t.atividades))
  const semTask = (lista?.emCurso ?? []).filter((a) => !citadas.has(a.slug))

  const daTask = (t: TaskDaTela): ItemDaPrincipal => ({ tipo: 'task', task: t, desde: aoFim(ms(t.mudouEm)) })
  const daAtividade = (a: Resumo): ItemDaPrincipal => ({ tipo: 'atividade', atividade: a, desde: aoFim(ms(a.criadaEm)) })
  // A que espera há mais tempo primeiro; o empate cai na ordem natural da task (e a atividade depois da task).
  const maisAntigaPrimeiro = (a: ItemDaPrincipal, b: ItemDaPrincipal) =>
    a.desde - b.desde || (a.tipo === 'task' && b.tipo === 'task' ? ordemNatural(a.task, b.task) : a.tipo === 'task' ? -1 : b.tipo === 'task' ? 1 : 0)

  const esperam = [...tasks.filter((t) => t.status === 'espera-voce').map(daTask), ...semTask.filter(atividadePedeVoce).map(daAtividade)].sort(maisAntigaPrimeiro)
  const executando = [...tasks.filter((t) => t.status === 'executando').map(daTask), ...semTask.filter((a) => a.local === 'atividades' && !atividadePedeVoce(a) && EM_EXECUCAO.includes(a.estado)).map(daAtividade)].sort(maisAntigaPrimeiro)

  // A SPEC mais recente primeiro: é a que acabou de ficar pronta para entregar. Sem data da SPEC, vale a última mudança.
  const dataDaSpec = (t: TaskDaTela) => ms(t.spec?.em) || ms(t.mudouEm) || 0
  // Por projeto: o número da task só é único dentro do projeto dela.
  const pais = new Set(projetos.flatMap((p) => [...idsDosPais(p.tasks)].map((id) => `${p.apelido}|${id}`)))
  const ehPai = (t: TaskDaTela) => pais.has(`${t.apelido}|${t.id}`)
  const prontas = tasks.filter((t) => t.status === 'aberta' && !ehPai(t)).sort((a, b) => dataDaSpec(b) - dataDaSpec(a) || ordemNatural(a, b))

  const azureHoje = tasks
    .filter((t) => {
      const criada = ms(t.criadaEm)
      return t.origem.tipo === 'azure' && !Number.isNaN(criada) && agoraMs - criada < DIA_MS
    })
    .sort((a, b) => ms(b.criadaEm) - ms(a.criadaEm) || ordemNatural(a, b))

  const novas = tasks.filter((t) => t.status === 'nova' && !ehPai(t)).sort((a, b) => ms(b.criadaEm) - ms(a.criadaEm) || ordemNatural(a, b))

  // Os totais somam projeto a projeto, pelo mesmo motivo: juntar tudo antes confundiria o `T3` de um projeto com o pai `T3` de outro.
  const soma = projetos.map((p) => contarPorStatus(p.tasks)).reduce<ContagemDeTasks>((a, c) => ({ esperam: a.esperam + c.esperam, executando: a.executando + c.executando, abertas: a.abertas + c.abertas, novas: a.novas + c.novas, pendencias: a.pendencias + c.pendencias, finalizadas: a.finalizadas + c.finalizadas }), { esperam: 0, executando: 0, abertas: 0, novas: 0, pendencias: 0, finalizadas: 0 })
  return { esperam, executando, prontas, azureHoje, novas, totais: { ...soma, esperam: esperam.length, executando: executando.length } }
}

// ------------------------------------------------------------------ as tasks do Azure na Configuração

export const MAX_ITENS_DO_AZURE = 20

/**
 * O que o Jean digitou no campo "Itens acompanhados": números separados por vírgula, espaço ou quebra de linha. A regra é a da rota
 * (`salvarConfigDeTasksDoAzure`): até 20 números de 3 a 9 dígitos, sem repetir. Texto vazio é válido e significa "nenhum item"
 * (é como se para de acompanhar). Os zeros à esquerda são recusados: "0123" não é o item 123 do Azure.
 */
export function lerItensDigitados(texto: string): { ok: true; itens: number[] } | { ok: false; erro: string } {
  const pedacos = texto.split(/[\s,;]+/).filter(Boolean)
  const itens: number[] = []
  for (const p of pedacos) {
    if (!/^[1-9]\d{2,8}$/.test(p)) return { ok: false, erro: `“${p.slice(0, 20)}” não é um número de item do Azure (3 a 9 dígitos).` }
    const n = Number(p)
    if (itens.includes(n)) return { ok: false, erro: `O item ${n} aparece mais de uma vez.` }
    itens.push(n)
  }
  if (itens.length > MAX_ITENS_DO_AZURE) return { ok: false, erro: `São até ${MAX_ITENS_DO_AZURE} itens; você digitou ${itens.length}.` }
  return { ok: true, itens }
}

/**
 * A linha de estado do bloco "Tasks do Azure" da Configuração: a última leitura, ou a falha dela com a mensagem (o Jean precisa saber
 * por que a lista parou), ou "Ainda não leu.". `relativo` escreve "há 3 min" (ou "agora").
 */
export function linhaDaUltimaLeitura(ultima: { em: string; ok: boolean; cards?: number; mensagem?: string } | null, relativo: (iso: string) => string): string {
  if (!ultima) return 'Ainda não leu.'
  if (!ultima.ok) return `A última leitura falhou ${relativo(ultima.em)}: ${(ultima.mensagem ?? 'sem mensagem').replace(/[.\s]+$/, '')}.`
  const cards = ultima.cards === undefined ? '' : `, ${ultima.cards} ${ultima.cards === 1 ? 'card' : 'cards'}`
  return `Última leitura: ${relativo(ultima.em)}${cards}.`
}

/** O resultado de "Sincronizar agora", em uma frase. */
export function frasesDaSincronizacao(r: { cards: number; criadas: unknown[]; atualizadas: unknown[]; finaisIgnorados: number; deOutros: number }): string {
  const n = (x: number, um: string, varios: string) => `${x} ${x === 1 ? um : varios}`
  const fora = [r.finaisIgnorados ? `${n(r.finaisIgnorados, 'já fechado', 'já fechados')}` : '', r.deOutros ? `${n(r.deOutros, 'de outra pessoa', 'de outras pessoas')}` : ''].filter(Boolean)
  const resto = fora.length ? `; ${fora.join(' e ')} ${fora.length === 1 && (r.finaisIgnorados === 1 || r.deOutros === 1) ? 'ficou' : 'ficaram'} de fora` : ''
  return `Leu ${n(r.cards, 'card', 'cards')}: ${n(r.criadas.length, 'nova', 'novas')}, ${n(r.atualizadas.length, 'atualizada', 'atualizadas')}${resto}.`
}
