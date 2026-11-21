// 21/11/2026: as regras PURAS da tela das tasks (a árvore, as contagens, o rótulo de cada ficha). Sem Node nem DOM: roda no
// navegador e nos testes. O status que chega aqui é o EXIBIDO (`TaskDaTela.status`), o mesmo que o servidor calcula.

import { alvoDoGate, ESTADOS_ATIVOS, type Resumo, type StatusDaTask, type TaskDaTela } from './tipos.ts'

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

/** Os seis números da régua. `finalizadas` não conta as canceladas; erro e bloqueada não têm número (aparecem na lista). */
export function contarPorStatus(tasks: TaskDaTela[]): ContagemDeTasks {
  const n = (s: StatusDaTask) => tasks.filter((t) => t.status === s).length
  return { esperam: n('espera-voce'), executando: n('executando'), abertas: n('aberta'), novas: n('nova'), pendencias: n('pendencia'), finalizadas: n('finalizada') }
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

/**
 * A linha em mono sob o título: o status em palavras e o detalhe. `relativo` vem de fora (a tela tem o relógio), e `data` escreve
 * a data curta das fechadas.
 */
export function linhaDoStatus(t: TaskDaTela, relativo: (iso: string) => string, data: (iso: string) => string): string {
  const rot = ROTULO_DO_STATUS[t.status]
  const a = t.atividade
  const com = (detalhe: string | null | undefined) => (detalhe ? `${rot} · ${detalhe}` : rot)
  switch (t.status) {
    case 'espera-voce':
      return com(a?.perguntaAberta ? oQuePede(a.perguntaAberta.tipo) : t.perguntas.length ? 'a PO tem perguntas para você' : null)
    case 'executando': {
      const passo = passoDaAtividade(a)
      const fases = a && a.fases.total > 0 ? `${a.fases.ok} de ${a.fases.total} ${a.fases.total === 1 ? 'fase' : 'fases'}` : null
      return com([passo, fases].filter(Boolean).join(', '))
    }
    case 'aberta':
      return com(['SPEC pronta' + (t.spec?.em ? ` ${relativo(t.spec.em)}` : ''), t.spec?.porte].filter(Boolean).join(' · '))
    case 'nova':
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
