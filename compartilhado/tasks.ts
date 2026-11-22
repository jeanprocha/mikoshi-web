// 21/11/2026: as regras PURAS da tela das tasks (a árvore, as contagens, o rótulo de cada ficha). Sem Node nem DOM: roda no
// navegador e nos testes. O status que chega aqui é o EXIBIDO (`TaskDaTela.status`), o mesmo que o servidor calcula.

import { alvoDoGate, ESTADOS_ATIVOS, type PerguntaDaSpec, type Resumo, type StatusDaTask, type TaskDaTela, type TasksDoProjeto } from './tipos.ts'
import type { EscolhaDaSpec } from './spec.ts'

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

// ------------------------------------------------------------------ para onde o clique numa task leva

export type DestinoDaTask = { tipo: 'atividade'; slug: string } | { tipo: 'task'; id: string }

/**
 * O clique numa task das listas (projeto e Principal). Task e atividade são a mesma coisa para o dono, e a tela da atividade é a
 * que sabe responder um ok e mostrar a Linha de passos: por isso, quando a situação da task VEM de uma atividade viva (corre, ou
 * tem pergunta aberta dela), o clique vai para a aba da atividade. Em todo o resto (SPEC pronta, na fila da PO, a PO com perguntas,
 * erro, bloqueada, pendência, fechada) a atividade não é a dona da situação, e o clique abre a aba da própria task.
 */
export function destinoDaTask(t: Pick<TaskDaTela, 'id' | 'status' | 'atividade'>): DestinoDaTask {
  const a = t.atividade
  if (viva(a) && (t.status === 'executando' || (t.status === 'espera-voce' && a.perguntaAberta !== null))) return { tipo: 'atividade', slug: a.slug }
  return { tipo: 'task', id: t.id }
}

// ------------------------------------------------------------------ a resposta do dono às perguntas da PO

const TETO_DA_PERGUNTA_NA_RESPOSTA = 120

/** A pergunta numa linha só e curta: quebras viram espaço, e o que passa de 120 caracteres termina em reticências. */
function perguntaCurta(texto: string): string {
  const t = texto.replace(/\s+/g, ' ').trim()
  return t.length > TETO_DA_PERGUNTA_NA_RESPOSTA ? `${t.slice(0, TETO_DA_PERGUNTA_NA_RESPOSTA - 1).trimEnd()}…` : t
}

/** A resposta a UMA pergunta: o texto livre vale mais que a opção marcada (é o dono corrigindo a lista); sem nenhum dos dois, `null`. */
export const respostaDaPergunta = (e: EscolhaDaSpec | undefined): string | null => e?.outra.trim() || e?.opcao?.trim() || null

/** O dono pode mandar "Responder à PO" quando respondeu pelo menos uma pergunta. */
export const temRespostaDaPo = (perguntas: PerguntaDaSpec[], escolhas: Record<string, EscolhaDaSpec>): boolean => perguntas.some((p) => respostaDaPergunta(escolhas[p.id]) !== null)

/**
 * O texto que vai à PO (o `responderAPo` grava como comentário e devolve a task a `nova`): uma linha por pergunta, na ordem delas,
 * `N. <pergunta> — Resposta: <resposta>`. Pergunta sem resposta sai como `N. <pergunta> — Sem resposta: decida você.`, para a PO
 * saber que não foi esquecida. A PO lê o comentário como texto, por isso a pergunta vai junto: o número sozinho não diria nada.
 */
export function respostaDasPerguntasDaPo(perguntas: PerguntaDaSpec[], escolhas: Record<string, EscolhaDaSpec>): string {
  return perguntas
    .map((p, i) => {
      const r = respostaDaPergunta(escolhas[p.id])
      return `${i + 1}. ${perguntaCurta(p.texto)} — ${r === null ? 'Sem resposta: decida você.' : `Resposta: ${r}`}`
    })
    .join('\n')
}

// ------------------------------------------------------------------ a bolinha da aba da task

/** A cor da bolinha de uma aba de task, pela situação. A palavra vai junto sempre (`rotulo`): a cor sozinha não diz nada. */
export function sinalDaTask(status: StatusDaTask): { cor: 'verde' | 'amarelo' | 'vermelho' | 'neutro'; rotulo: string } {
  const cor = status === 'espera-voce' ? 'amarelo' : status === 'executando' ? 'verde' : status === 'erro' ? 'vermelho' : 'neutro'
  return { cor, rotulo: ROTULO_DO_STATUS[status] }
}

// ------------------------------------------------------------------ o status e o que se pode fazer com ele

/** A atividade ligada corre: quem manda na task é ela, então a task não oferece mudar o status. */
export const mandaAAtividade = (t: Pick<TaskDaTela, 'status' | 'atividade'>) => (t.status === 'executando' || t.status === 'espera-voce') && viva(t.atividade)

/** O que o status quer dizer, numa frase, para quem não sabe de cor a escala (a tela do status não pode ser só uma palavra). */
export function significadoDoStatus(t: Pick<TaskDaTela, 'status' | 'gravado' | 'atividade' | 'spec' | 'atividades'>): string {
  switch (t.status) {
    case 'nova':
      return 'Registrada, ainda sem SPEC. A PO escreve a SPEC e, se tiver dúvida, devolve a task como "espera você".'
    case 'aberta':
      return 'A SPEC está pronta. Falta você entregar a task à Arquiteta, que monta o plano e pede o seu ok.'
    case 'executando':
      return 'Uma atividade da Arquiteta está rodando para esta task. Quem manda agora é a atividade: o status acompanha o que ela faz.'
    case 'espera-voce':
      return viva(t.atividade) ? 'A atividade ligada está parada esperando o seu ok. Responda na tela da atividade.' : 'A PO fez perguntas e espera a sua resposta para fechar a SPEC.'
    case 'pendencia':
      return 'Um achado que ninguém decidiu ainda. Priorizada, vira task nova; descartada, sai da lista.'
    case 'bloqueada':
      return 'Parada por um motivo que não é da PO nem da Arquiteta. Só se cancela por aqui.'
    case 'erro':
      return 'A PO ou a atividade não conseguiu seguir. Você escolhe entre tentar de novo e cancelar.'
    case 'finalizada':
      return 'Entregue e concluída. Reaberta, volta a ser task nova.'
    case 'cancelada':
      return 'Não vai mais acontecer. Reaberta, volta a ser task nova.'
  }
}

export type AcaoDeStatus = {
  /** O que o botão diz: o verbo e o objeto ("Priorizar", "Cancelar task"). */
  rotulo: string
  para: 'nova' | 'cancelada'
  /** Pede confirmação e motivo antes de gravar (o que tira a task da lista). */
  confirma: boolean
  /** O que acontece quando se clica, numa frase, ao lado do botão. */
  efeito: string
}

/**
 * As ações de status que valem para o status GRAVADO (o que a ponte confere); a ponte recusa o resto com a mensagem dela. As
 * transições são as mesmas que o bloco aberto da lista já oferecia: esta função só mudou de casa e ganhou o `efeito` de cada uma.
 */
export function acoesDeStatus(t: Pick<TaskDaTela, 'gravado' | 'status' | 'atividade'>): AcaoDeStatus[] {
  if (mandaAAtividade(t)) return []
  switch (t.gravado) {
    case 'pendencia':
      return [
        { rotulo: 'Priorizar', para: 'nova', confirma: false, efeito: 'vira task nova e entra na fila da PO' },
        { rotulo: 'Descartar', para: 'cancelada', confirma: true, efeito: 'sai da lista de abertas; pode ser reaberta depois' }
      ]
    // A task em erro (a PO desistiu depois de duas tentativas, por exemplo) volta a `nova` por decisão do dono: a ponte zera as tentativas
    // nessa volta e a PO a pega de novo. Sem esta ação a task em erro só tinha como sair cancelada.
    case 'erro':
      return [
        { rotulo: 'Tentar de novo', para: 'nova', confirma: false, efeito: 'volta a nova, com as tentativas zeradas, e a PO a pega de novo' },
        { rotulo: 'Cancelar task', para: 'cancelada', confirma: true, efeito: 'sai da lista de abertas; pode ser reaberta depois' }
      ]
    case 'nova':
    case 'aberta':
    case 'espera-voce':
    // Bloqueada só cancela: voltar "para o status de antes" não é possível pela rota.
    case 'bloqueada':
      return [{ rotulo: 'Cancelar task', para: 'cancelada', confirma: true, efeito: 'sai da lista de abertas; pode ser reaberta depois' }]
    case 'finalizada':
    case 'cancelada':
      return [{ rotulo: 'Reabrir', para: 'nova', confirma: false, efeito: 'volta a ser task nova e entra na fila da PO' }]
  }
}

// ------------------------------------------------------------------ "Agora: ... Depois: ..."

export type AgoraEDepois = { agora: string; depois: string; texto: string }

/**
 * A frase sob a trilha de passos, em duas partes: o que está acontecendo e DE QUEM é a vez, e o que vem depois. Uma por status
 * (e, em `nova` e `espera-voce`, por causa: PO escrevendo, parada, desligada; pergunta, divisão ou ok da atividade). Só lê o que a
 * tela já tem; quem decide é a ponte. As partes não levam ponto final: `texto` as junta.
 */
export function agoraEDepois(t: TaskDaTela, po?: TasksDoProjeto['po'] | null): AgoraEDepois {
  const par = (agora: string, depois: string): AgoraEDepois => ({ agora, depois, texto: `Agora: ${agora}. Depois: ${depois}.` })
  const a = t.atividade
  const entregar = 'você entrega a task à Arquiteta, que monta o plano e pede o seu ok'
  switch (t.status) {
    case 'nova':
      if (po?.rodando === t.id) return par('a PO está escrevendo a SPEC', 'a SPEC fica pronta e você decide entregar a task à Arquiteta')
      if (po?.ligada && (t.po?.tentativas ?? 0) >= 2) return par('a PO tentou 2 vezes e não fechou a SPEC', 'você escolhe entre tentar de novo e cancelar a task')
      if (po?.ligada && po.pausa) return par(`a fila da PO está parada (${po.pausa.motivo})`, 'ela volta sozinha e a PO escreve a SPEC')
      if (po?.ligada) return par('a task está na fila da PO', 'a PO escreve a SPEC e, se tiver dúvida, pergunta a você')
      return par('a task espera uma SPEC, e a PO em segundo plano está desligada nesta máquina', 'com a SPEC pronta, você entrega a task à Arquiteta')
    case 'espera-voce':
      if (viva(a) && a.perguntaAberta) return par(`a atividade espera ${oQuePede(a.perguntaAberta.tipo)}`, 'com o seu ok, a Arquiteta segue o trabalho')
      if ((t.po?.proposta.length ?? 0) > 0) return par(`a PO propõe dividir a task em ${t.po!.proposta.length === 1 ? 'uma task' : `${t.po!.proposta.length} tasks`} e espera você aceitar ou responder`, 'as tasks novas entram na fila da PO, cada uma com a sua SPEC')
      if (t.perguntasDaPo.length > 0 || t.perguntas.length > 0) return par('a PO espera as suas respostas para escrever a SPEC', entregar)
      return par('a PO espera uma resposta sua', entregar)
    case 'aberta':
      return par('a SPEC está pronta e a task espera você', entregar)
    case 'executando': {
      const passo = passoDaAtividade(a)
      return par(`a Arquiteta trabalha na atividade${passo ? ` (etapa ${passo})` : ''}`, 'quando a atividade terminar, a task fecha como finalizada')
    }
    case 'pendencia':
      return par('é um achado que ninguém decidiu ainda', 'priorizada, vira task nova e entra na fila da PO; descartada, sai da lista')
    case 'bloqueada':
      return par(`a task está parada${t.motivo ? `: ${t.motivo}` : ''}`, 'por aqui só dá para cancelá-la')
    case 'erro':
      return par(`algo falhou${t.motivo ? `: ${t.motivo}` : ''}`, 'você escolhe entre tentar de novo (a PO a pega outra vez) e cancelar')
    case 'finalizada':
      return par('a task está concluída', 'nada; se faltou alguma coisa, reabra')
    case 'cancelada':
      return par('a task foi cancelada', 'nada; reabrir a leva de volta à fila da PO')
  }
}

// ------------------------------------------------------------------ as perguntas da PO nos comentários

const COMECO_DAS_PERGUNTAS = 'Perguntas para o dono:'

/**
 * A PO guarda as perguntas também como um comentário ("Perguntas para o dono: …"). Com a task esperando o dono pela PO, elas já estão
 * no cartão "A PO pergunta": repetir o comentário mostraria tudo duas vezes. Sai SÓ o último comentário da PO que começa assim (o das
 * perguntas abertas) e só nessa espera; o de perguntas antigas, já respondidas, continua à vista como histórico.
 */
export function semAsPerguntasAbertas<T extends { tipo?: string; por?: string; texto?: string }>(comentarios: T[], esperaAPoAgora: boolean): T[] {
  if (!esperaAPoAgora) return comentarios
  let ultimo = -1
  comentarios.forEach((c, i) => {
    if (c.por === 'po' && c.texto?.trimStart().startsWith(COMECO_DAS_PERGUNTAS)) ultimo = i
  })
  return ultimo < 0 ? comentarios : comentarios.filter((_, i) => i !== ultimo)
}

// ------------------------------------------------------------------ a linha de passos da task

export type PassoDaTask = {
  chave: 'pedido' | 'spec' | 'entrega' | 'atividade' | 'fechada'
  /** O nome que se explica sozinho ("SPEC da PO", "Entrega à Arquiteta"). */
  rotulo: string
  /** Uma frase do que acontece NESTE passo, para o `title` (o dono não sabia o que era cada sigla). */
  dica: string
  frase: string
  estado: 'feito' | 'atual' | 'pendente'
  /** O estado em palavra, para a tela nunca depender só da cor: "feito", "agora" ou "depois". */
  palavra: 'feito' | 'agora' | 'depois'
}
const PALAVRA_DO_ESTADO = { feito: 'feito', atual: 'agora', pendente: 'depois' } as const

/**
 * Os cinco passos da vida de uma task, com o atual em destaque e uma frase por passo. É uma leitura do status EXIBIDO e do rastro
 * da PO; não decide nada (quem decide é a ponte). `relativo` escreve "há 12 min". Task `pendencia` ainda não virou pedido:
 * fica antes de tudo (o PEDIDO é o passo atual, esperando priorizar).
 */
export function passosDaTask(t: TaskDaTela, relativo: (iso: string) => string, po?: TasksDoProjeto['po'] | null): PassoDaTask[] {
  const a = t.atividade
  const fechada = estaFechada(t)
  const temSpec = t.spec !== null
  const comAtividade = t.atividades.length > 0
  // O passo atual: o primeiro que ainda não terminou.
  let atual: PassoDaTask['chave']
  if (fechada) atual = 'fechada'
  else if (comAtividade && t.status !== 'nova' && t.status !== 'pendencia') atual = 'atividade'
  else if (t.status === 'aberta') atual = 'entrega'
  else if (t.status === 'pendencia') atual = 'pedido'
  else atual = 'spec'
  const ordem: PassoDaTask['chave'][] = ['pedido', 'spec', 'entrega', 'atividade', 'fechada']
  const estadoDe = (c: PassoDaTask['chave']): PassoDaTask['estado'] => (c === atual ? 'atual' : ordem.indexOf(c) < ordem.indexOf(atual) ? 'feito' : 'pendente')

  const spec = (() => {
    if (temSpec) return `pronta ${t.spec!.em ? relativo(t.spec!.em) : ''}${t.spec!.porte ? ` · porte ${PORTE_POR_EXTENSO[t.spec!.porte] ?? t.spec!.porte}` : ''}`.replace(/\s+/g, ' ').trim()
    if (t.status === 'espera-voce' && t.perguntasDaPo.length > 0) return `a PO tem ${t.perguntasDaPo.length} ${t.perguntasDaPo.length === 1 ? 'pergunta' : 'perguntas'}`
    if (t.status === 'espera-voce' && (t.po?.proposta.length ?? 0) > 0) return 'a PO propõe dividir a task'
    if (t.status === 'nova') {
      if (po?.rodando === t.id) return 'a PO está escrevendo'
      if (po?.ligada && (t.po?.tentativas ?? 0) >= 2) return 'a PO tentou 2 vezes e não fechou'
      if (po?.ligada && po.pausa) return `a PO está parada: ${po.pausa.motivo}`
      return po?.ligada ? 'na fila da PO' : 'sem SPEC (a PO está desligada)'
    }
    return t.status === 'pendencia' ? 'ainda não começou' : 'sem SPEC'
  })()
  const atividade = (() => {
    if (!comAtividade) return 'nenhuma atividade ainda'
    if (!a) return `${t.atividades.length} ${t.atividades.length === 1 ? 'atividade' : 'atividades'} (a pasta não está à vista)`
    const passo = passoDaAtividade(a)
    const fases = a.fases.total > 0 ? `${a.fases.ok} de ${a.fases.total} ${a.fases.total === 1 ? 'fase' : 'fases'}` : null
    if (a.local === 'backlog') return a.estado === 'concluida' ? 'concluída' : 'cancelada'
    // `viva` é um guarda de tipo: depois dele, o ramo "não viva" estreitaria `a` para nunca. A conferência direta evita isso.
    if (a.local === 'atividades' && ESTADOS_ATIVOS.includes(a.estado)) return [passo, fases].filter(Boolean).join(' · ') || 'em andamento'
    return 'registrada, sem começar'
  })()
  const fim = fechada ? ROTULO_DO_STATUS[t.status] : t.status === 'bloqueada' ? 'bloqueada' : t.status === 'erro' ? 'em erro' : 'ainda aberta'
  const base: Omit<PassoDaTask, 'estado' | 'palavra'>[] = [
    { chave: 'pedido', rotulo: 'Pedido', dica: 'Você registrou o que quer.', frase: t.criadaEm ? `registrado ${relativo(t.criadaEm)}` : 'registrado' },
    { chave: 'spec', rotulo: 'SPEC da PO', dica: 'A PO escreve o que será feito e como saber que ficou certo.', frase: spec },
    { chave: 'entrega', rotulo: 'Entrega à Arquiteta', dica: 'Você manda a task para a Arquiteta.', frase: atual === 'entrega' ? 'espera você entregar à Arquiteta' : atual === 'spec' || atual === 'pedido' ? 'depois da SPEC' : 'entregue' },
    { chave: 'atividade', rotulo: 'Atividade', dica: 'A Arquiteta planeja, faz e pede os seus oks.', frase: atividade },
    { chave: 'fechada', rotulo: 'Concluída', dica: 'Entregue e fechada.', frase: fim }
  ]
  return base.map((x) => ({ ...x, estado: estadoDe(x.chave), palavra: PALAVRA_DO_ESTADO[estadoDe(x.chave)] }))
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
