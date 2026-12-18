// 21/11/2026: as tasks do projeto para a tela. O dono decidiu que a task é a unidade de trabalho visível e a atividade é só o
// que a executa.
//
// Contrato de arquivo com a ponte: `<raiz>/tasks/<apelido>/<id>/task.json` (+ `SPEC.md`, `azure.md`, `eventos.jsonl`).
// QUEM GRAVA É O COMANDO DA PONTE (`<raiz>/mikoshi-ponte/tasks.mjs`): a web só LÊ esses arquivos e, para escrever, chama o
// comando. Assim a regra de transição e os limites ficam num lugar só, e a web nunca produz um `task.json` que a ponte recusaria.

import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ESTADOS_ATIVOS,
  type CitacaoDeAtividade,
  type DetalheDaTask,
  type EventoDaTask,
  type PerguntaDaSpec,
  type Resumo,
  type StatusDaTask,
  type TaskDaTela,
  type TasksDoProjeto
} from '../compartilhado/tipos.ts'
import { opcoesDoTexto } from '../compartilhado/opcoes-no-texto.ts'
import { type EtiquetaDeRepositorio, etiquetasDoTexto } from '../compartilhado/etiquetas.ts'
import { lerSpecDaTask } from '../compartilhado/spec-da-task.ts'
import { ROTULO_DO_STATUS } from '../compartilhado/tasks.ts'
import type { Recusa } from './gitprojeto.ts'
import { LIMITE_PEDIDO, lerProjetos, type ResultadoAbrir } from './projetos.ts'
import { estadoDeTasksDoAzure, lerConfigDeTasksDoAzure, type RodarTasks } from './tasks-do-azure.ts'

const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

type Gravado = Exclude<StatusDaTask, 'executando'>
const STATUS_GRAVADOS: readonly string[] = ['nova', 'aberta', 'espera-voce', 'pendencia', 'bloqueada', 'erro', 'cancelada', 'finalizada']

/** O mesmo formato de id que a ponte aceita: card do Azure (número), `P` de pendência, `T` de task do Jean; `.n` é filha. */
export const ID_DE_TASK = /^(?:[TP][1-9]\d{0,4}|[1-9]\d{2,8})(?:\.[1-9]\d{0,2})?$/
export const idDeTaskValido = (s: string) => ID_DE_TASK.test(s)

const LIMITE_DO_ARQUIVO = 200_000
const LIMITE_DE_EVENTOS = 500

export type ListaDeAtividades = { emCurso: Resumo[]; backlog: Resumo[] }

const pastaDasTasks = (raiz: string, apelido: string) => join(raiz, 'tasks', apelido)

function lerTexto(arquivo: string, limite = LIMITE_DO_ARQUIVO): string | null {
  try {
    return readFileSync(arquivo, 'utf8').slice(0, limite)
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ as atividades que citam a task

/** 28/11/2026: o teto de itens por task que vai à tela; a contagem da lista, essa sim, é a verdadeira. */
export const LIMITE_DE_CITACOES = 50
const LIMITE_DO_ARQUIVO_DE_CITACOES = 5_000_000
const SLUG_CITADO = /^[a-z0-9][a-z0-9-]{2,119}$/
export type CitacoesDoProjeto = Map<string, { itens: CitacaoDeAtividade[]; total: number; concluidas: number }>

const dataOuNula = (v: unknown): string | null | undefined => (v === undefined || v === null ? null : typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : undefined)

/**
 * 28/11/2026: lê `<raiz>/tasks/<apelido>/.citacoes.json`, que a PONTE grava a cada reindexação (quais atividades citam qual task no
 * texto). A web só lê. Uma atividade abre sem se ligar à task do Azure que implementa; sem isto a task seguia "espera você" com oito
 * atividades já mergeadas. Arquivo ausente, torto ou de outra versão = nenhuma citação, e a tela segue como era. Item torto é pulado.
 */
export function lerCitacoes(raiz: string, apelido: string): CitacoesDoProjeto {
  const saida: CitacoesDoProjeto = new Map()
  const bruto = lerTexto(join(pastaDasTasks(raiz, apelido), '.citacoes.json'), LIMITE_DO_ARQUIVO_DE_CITACOES)
  if (!bruto) return saida
  let j: unknown
  try {
    j = JSON.parse(bruto)
  } catch {
    return saida
  }
  const raizJson = j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null
  const por = raizJson?.porTask
  if (!raizJson || raizJson.v !== 1 || !por || typeof por !== 'object' || Array.isArray(por)) return saida
  for (const [id, lista] of Object.entries(por as Record<string, unknown>)) {
    if (!ID_DE_TASK.test(id) || !Array.isArray(lista)) continue
    const validas: CitacaoDeAtividade[] = []
    for (const x of lista) {
      if (!x || typeof x !== 'object' || Array.isArray(x)) continue
      const c = x as Record<string, unknown>
      const criadaEm = dataOuNula(c.criadaEm)
      const fechadaEm = dataOuNula(c.fechadaEm)
      if (!texto(c.slug) || !SLUG_CITADO.test(c.slug) || !texto(c.titulo) || !c.titulo.trim() || !texto(c.estado) || !c.estado || c.estado.length > 40) continue
      if (typeof c.viva !== 'boolean' || criadaEm === undefined || fechadaEm === undefined) continue
      validas.push({ slug: c.slug, titulo: c.titulo.slice(0, 200), estado: c.estado, viva: c.viva, criadaEm, fechadaEm })
    }
    if (validas.length) saida.set(id, { itens: validas.slice(0, LIMITE_DE_CITACOES), total: validas.length, concluidas: validas.filter((c) => c.estado === 'concluida').length })
  }
  return saida
}

// ------------------------------------------------------------------ o status que a tela mostra

/**
 * O status EXIBIDO. É o MESMO contrato do `statusAtual` da ponte (`tasks.mjs`): as duas pontas têm de concordar, senão a tela
 * diz "executando" e o comando recusa uma transição que parecia livre. Mudou uma, mude a outra.
 *  - olha o ÚLTIMO slug ligado e acha o `Resumo` dele;
 *  - viva em estado ativo: `espera-voce` se há pergunta aberta, senão `executando`;
 *  - no backlog e concluída: `finalizada`;
 *  - qualquer outro caso (sem atividade, pasta sumida, viva só `registrada`, backlog cancelada): o gravado.
 */
function statusExibido(gravado: Gravado, atividade: Resumo | null): StatusDaTask {
  if (!atividade) return gravado
  if (atividade.local === 'atividades' && ESTADOS_ATIVOS.includes(atividade.estado)) return atividade.perguntaAberta !== null ? 'espera-voce' : 'executando'
  if (atividade.local === 'backlog' && atividade.estado === 'concluida') return 'finalizada'
  return gravado
}

// ------------------------------------------------------------------ leitura de uma task

const texto = (v: unknown): v is string => typeof v === 'string'

/**
 * O rastro da PO das tasks no `task.json` (campo opcional `po`). Tudo validado: um campo torto vira `null` e a tela só deixa de
 * dizer "a PO tentou N vezes", em vez de cair. A proposta de divisão leva só os títulos (o pedido de cada filha fica no arquivo).
 */
function lerPo(v: unknown): TaskDaTela['po'] {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (typeof o.tentativas !== 'number' || !Number.isInteger(o.tentativas) || o.tentativas < 0 || !texto(o.resultado)) return null
  const proposta: { titulo: string }[] = []
  if (o.proposta !== undefined) {
    if (!Array.isArray(o.proposta)) return null
    for (const item of o.proposta) {
      if (!item || typeof item !== 'object' || !texto((item as Record<string, unknown>).titulo)) return null
      proposta.push({ titulo: (item as { titulo: string }).titulo })
    }
  }
  return { tentativas: o.tentativas, resultado: o.resultado, proposta }
}

/** Os limites que a ponte também respeita ao gravar `perguntasComOpcoes`; aqui eles protegem a tela de um arquivo editado à mão. */
const MAX_OPCOES_DA_PERGUNTA = 4
const MAX_ROTULO = 80
const MAX_PORQUE = 200
const MAX_RECOMENDACAO_LIVRE = 200
/** O rótulo tirado do TEXTO da pergunta pode ser mais longo que o gravado: quem o escreveu não tinha o limite de 80 na frente. */
const MAX_ROTULO_DO_TEXTO = 120

/**
 * A pergunta sem opção nem recomendação gravadas, mas com as opções escritas no próprio texto ("Opções: (a) …; (b) …. Recomendo (a)."),
 * ganha essas opções para marcar. É o caso das tasks de antes de `perguntasComOpcoes` existir e da PO que escreve a lista na frase.
 * O que foi gravado em separado sempre vale mais: aqui só entra quando não há nada gravado.
 */
function comAsOpcoesDoTexto(q: PerguntaDaSpec): PerguntaDaSpec {
  if (q.opcoes.length > 0 || q.recomendacao !== undefined) return q
  const lida = opcoesDoTexto(q.texto, { maxOpcoes: MAX_OPCOES_DA_PERGUNTA, maxRotulo: MAX_ROTULO_DO_TEXTO, maxPorque: MAX_PORQUE })
  return lida ? { id: q.id, ...lida } : q
}

/**
 * As perguntas da PO com opções (campo opcional `perguntasComOpcoes` do `task.json`, na mesma ordem e do mesmo tamanho de
 * `perguntas`). O campo inteiro vale ou cai: se não for um array do tamanho certo, ou se um item tiver `texto` que não é texto, a
 * tela volta às perguntas simples (`opcoes: []`), que sempre existem. Dentro de uma pergunta válida, opção torta é pulada e a
 * recomendação só vale se for o rótulo de uma opção que ficou (ou, numa pergunta sem opções, um texto livre de até 200 caracteres). Campo torto nunca derruba a task.
 */
export function lerPerguntasDaPo(r: Record<string, unknown>): PerguntaDaSpec[] {
  const simples = Array.isArray(r.perguntas) ? r.perguntas.filter(texto) : []
  const base: PerguntaDaSpec[] = simples.map((t, i) => comAsOpcoesDoTexto({ id: `q${i + 1}`, texto: t, opcoes: [] }))
  const bruto = r.perguntasComOpcoes
  // `perguntas` sem os itens tortos pode ter ficado menor que o array original: o tamanho a conferir é o das perguntas válidas.
  if (!Array.isArray(bruto) || !Array.isArray(r.perguntas) || bruto.length !== r.perguntas.length || simples.length !== r.perguntas.length) return base
  const saida: PerguntaDaSpec[] = []
  for (const [i, item] of bruto.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || !texto((item as Record<string, unknown>).texto)) return base
    const x = item as Record<string, unknown>
    const opcoes: PerguntaDaSpec['opcoes'] = []
    if (Array.isArray(x.opcoes)) {
      for (const o of x.opcoes) {
        if (opcoes.length >= MAX_OPCOES_DA_PERGUNTA) break
        if (!o || typeof o !== 'object' || Array.isArray(o)) continue
        const rotulo = (o as Record<string, unknown>).rotulo
        const porque = (o as Record<string, unknown>).porque
        if (!texto(rotulo) || !rotulo.trim() || rotulo.length > MAX_ROTULO) continue
        opcoes.push({ rotulo, ...(texto(porque) && porque.trim() && porque.length <= MAX_PORQUE ? { porque } : {}) })
      }
    }
    const rec = x.recomendacao
    // Com opções, a recomendação é o rótulo de uma delas. Sem opções, é a resposta que a PO daria, em texto livre (até 200 caracteres).
    const vale = texto(rec) && (opcoes.length > 0 ? opcoes.some((o) => o.rotulo === rec) : rec.trim() !== '' && rec.length <= MAX_RECOMENDACAO_LIVRE)
    saida.push(comAsOpcoesDoTexto({ id: `q${i + 1}`, texto: x.texto as string, opcoes, ...(vale ? { recomendacao: rec } : {}) }))
  }
  return saida
}

const arquivoPoLigada = (raiz: string) => join(raiz, 'mikoshi-ponte', 'po-das-tasks.ligada')
const arquivoPoTrava = (raiz: string) => join(raiz, 'tasks', '.po-trava', 'dono.json')
const arquivoPoPausa = (raiz: string) => join(raiz, 'tasks', '.po-pausa.json')

/**
 * A pausa que a fila da PO pôs sozinha quando a API recusou a sessão (login caído, limite do plano, serviço fora). É da casa toda,
 * então vale para qualquer projeto. Sem ela na tela, a task nova diria "na fila da PO" por horas sem ninguém saber que a fila parou.
 */
function pausaDaPo(raiz: string): { ate: string; motivo: string } | null {
  const bruto = lerTexto(arquivoPoPausa(raiz), 10_000)
  if (bruto === null) return null
  try {
    const j = JSON.parse(bruto) as Record<string, unknown> | null
    if (!j || typeof j !== 'object' || !texto(j.ate)) return null
    const ate = Date.parse(j.ate)
    if (Number.isNaN(ate) || ate <= Date.now()) return null
    return { ate: j.ate, motivo: texto(j.motivo) ? j.motivo.slice(0, 200) : 'a API recusou a sessão' }
  } catch {
    return null
  }
}

/** `rodando` só vale para o projeto dono da rodada: a trava é da casa toda (uma rodada de cada vez), e a task de outro projeto não está "sendo escrita" aqui. */
function estadoDaPo(raiz: string, apelido: string): TasksDoProjeto['po'] {
  let rodando: string | null = null
  const bruto = lerTexto(arquivoPoTrava(raiz), 10_000)
  if (bruto !== null) {
    try {
      const j = JSON.parse(bruto) as Record<string, unknown> | null
      if (j && typeof j === 'object' && j.apelido === apelido && texto(j.id) && ID_DE_TASK.test(j.id)) rodando = j.id
    } catch {
      // trava torta (escrita pela metade): como se não houvesse rodada
    }
  }
  const pausa = pausaDaPo(raiz)
  return { ligada: existsSync(arquivoPoLigada(raiz)), rodando, ...(pausa ? { pausa } : {}) }
}

/** Um `task.json` torto (JSON ruim, id diferente da pasta, status fora da lista, título que não é texto, atividades que não é lista) é PULADO: a tela não cai por um registro ruim. */
function lerRegistro(raiz: string, apelido: string, id: string): Record<string, unknown> | null {
  if (!ID_DE_TASK.test(id)) return null
  const bruto = lerTexto(join(pastaDasTasks(raiz, apelido), id, 'task.json'), 1_000_000)
  if (bruto === null) return null
  let j: unknown
  try {
    j = JSON.parse(bruto)
  } catch {
    return null
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null
  const r = j as Record<string, unknown>
  if (r.id !== id) return null
  if (!texto(r.status) || !STATUS_GRAVADOS.includes(r.status)) return null
  if (!texto(r.titulo)) return null
  if (!Array.isArray(r.atividades)) return null
  return r
}

/**
 * Em quais repositórios a task mexe, pelo tipo (22/11). A atividade ligada sabe melhor (as fases do plano dizem o repositório); sem
 * ela, o "Dentro" da SPEC que a PO escreveu; sem SPEC, o que o título sugere. É só uma noção, e a tela a mostra como etiqueta.
 */
function etiquetasDaTask(raiz: string, apelido: string, id: string, titulo: string, atividade: { etiquetas?: EtiquetaDeRepositorio[] } | null): EtiquetaDeRepositorio[] {
  if (atividade?.etiquetas?.length) return atividade.etiquetas
  const md = lerTexto(join(pastaDasTasks(raiz, apelido), id, 'SPEC.md'))
  const dentro = md ? (lerSpecDaTask(md)?.dentro ?? []) : []
  const daSpec = etiquetasDoTexto(dentro.join('\n'))
  return daSpec.length ? daSpec : etiquetasDoTexto(titulo)
}

function paraATela(raiz: string, r: Record<string, unknown>, apelido: string, lista: ListaDeAtividades, citacoes: CitacoesDoProjeto = lerCitacoes(raiz, apelido)): TaskDaTela {
  const atividades = (r.atividades as unknown[]).filter(texto)
  const ultimo = atividades[atividades.length - 1]
  // Procura primeiro nas vivas: a pasta migra para `backlog/` ao concluir (ver `localizar`), então a viva é a mais nova.
  const atividade = ultimo ? ([...lista.emCurso, ...lista.backlog].find((a) => a.slug === ultimo && a.apelido === apelido) ?? null) : null
  const gravado = r.status as Gravado
  const origem = r.origem && typeof r.origem === 'object' && !Array.isArray(r.origem) ? (r.origem as Record<string, unknown>) : {}
  const az = r.azure && typeof r.azure === 'object' && !Array.isArray(r.azure) ? (r.azure as Record<string, unknown>) : null
  const sp = r.spec && typeof r.spec === 'object' && !Array.isArray(r.spec) ? (r.spec as Record<string, unknown>) : null
  const id = r.id as string
  return {
    id,
    apelido,
    titulo: r.titulo as string,
    status: statusExibido(gravado, atividade),
    gravado,
    pai: texto(r.pai) ? r.pai : null,
    origem: { tipo: texto(origem.tipo) ? origem.tipo : 'desconhecida', ...(texto(origem.ref) ? { ref: origem.ref } : {}), ...(texto(origem.nota) ? { nota: origem.nota } : {}) },
    azure:
      az && typeof az.id === 'number'
        ? { id: az.id, ...(texto(az.estado) ? { estado: az.estado } : {}), ...(texto(az.titulo) ? { titulo: az.titulo } : {}), ...(typeof az.pai === 'number' ? { pai: az.pai } : {}) }
        : null,
    spec:
      sp && texto(sp.em)
        ? { em: sp.em, por: texto(sp.por) ? sp.por : '', tipo: texto(sp.tipo) ? sp.tipo : '', porte: texto(sp.porte) ? sp.porte : '', criterios: typeof sp.criterios === 'number' ? sp.criterios : 0 }
        : null,
    etiquetas: etiquetasDaTask(raiz, apelido, id, r.titulo as string, atividade),
    perguntas: Array.isArray(r.perguntas) ? r.perguntas.filter(texto) : [],
    perguntasDaPo: lerPerguntasDaPo(r),
    po: lerPo(r.po),
    motivo: texto(r.motivo) ? r.motivo : null,
    criadaEm: texto(r.criadaEm) ? r.criadaEm : '',
    mudouEm: texto(r.mudouEm) ? r.mudouEm : '',
    atividades,
    atividade,
    temRetratoDoAzure: existsSync(join(pastaDasTasks(raiz, apelido), id, 'azure.md')),
    citacoes: { total: citacoes.get(id)?.total ?? 0, concluidas: citacoes.get(id)?.concluidas ?? 0 }
  }
}

/** Cards (número) antes de `P`, antes de `T`; dentro do número, o pai antes das filhas, filhas pelo número (T2 antes de T10). */
function chaveDeOrdem(id: string): [number, number, number] {
  const [base = '', filha] = id.split('.')
  const grupo = /^\d/.test(base) ? 0 : base.startsWith('P') ? 1 : 2
  const numero = Number(/^\d/.test(base) ? base : base.slice(1))
  return [grupo, numero, filha === undefined ? -1 : Number(filha)]
}
const porId = (a: string, b: string) => {
  const x = chaveDeOrdem(a)
  const y = chaveDeOrdem(b)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

function lerTask(raiz: string, apelido: string, id: string, lista: ListaDeAtividades, citacoes?: CitacoesDoProjeto): TaskDaTela | null {
  const r = lerRegistro(raiz, apelido, id)
  return r ? paraATela(raiz, r, apelido, lista, citacoes) : null
}

export function lerTasksDoProjeto(raiz: string, apelido: string, lista: ListaDeAtividades): TasksDoProjeto {
  const pasta = pastaDasTasks(raiz, apelido)
  let nomes: string[] = []
  try {
    nomes = readdirSync(pasta, { withFileTypes: true }).filter((d) => d.isDirectory() && ID_DE_TASK.test(d.name)).map((d) => d.name)
  } catch {
    // projeto sem pasta de tasks: lista vazia
  }
  // Pasta com nome de id e sem `task.json` é criação interrompida: `lerTask` devolve null e ela some da lista.
  // O arquivo de citações é lido UMA vez por leitura da lista, e não por task.
  const citacoes = lerCitacoes(raiz, apelido)
  const tasks = nomes.sort(porId).flatMap((id) => lerTask(raiz, apelido, id, lista, citacoes) ?? [])
  const citadas = new Set(tasks.flatMap((t) => t.atividades))
  const semTask = [...lista.emCurso, ...lista.backlog].filter((a) => a.apelido === apelido && !citadas.has(a.slug)).map((a) => a.slug)
  // Sem a organização de propósito: a rota de leitura não pede chave, e a organização só serve a quem configura.
  const config = lerConfigDeTasksDoAzure(raiz, apelido)
  const estado = estadoDeTasksDoAzure(raiz, apelido)
  const ultima = estado.ultima
  return {
    apelido,
    moduloDasTasks: estado.moduloDasTasks,
    tasks,
    semTask,
    po: estadoDaPo(raiz, apelido),
    azure: config ? { itens: config.itens, ultima: ultima ? { em: ultima.em, ok: ultima.ok, ...(ultima.mensagem !== undefined ? { mensagem: ultima.mensagem } : {}) } : null } : null
  }
}

function eventosDe(raiz: string, apelido: string, id: string): EventoDaTask[] {
  const bruto = lerTexto(join(pastaDasTasks(raiz, apelido), id, 'eventos.jsonl'), 5_000_000)
  if (!bruto) return []
  const lista: EventoDaTask[] = []
  for (const linha of bruto.split('\n')) {
    if (!linha.trim()) continue
    try {
      const e = JSON.parse(linha) as Record<string, unknown>
      if (!e || typeof e !== 'object' || !texto(e.em) || !texto(e.tipo)) continue
      lista.push({
        em: e.em,
        tipo: e.tipo,
        ...(texto(e.por) ? { por: e.por } : {}),
        ...(texto(e.texto) ? { texto: e.texto } : {}),
        ...(texto(e.de) ? { de: e.de } : {}),
        ...(texto(e.para) ? { para: e.para } : {}),
        ...(texto(e.motivo) ? { motivo: e.motivo } : {}),
        ...(texto(e.slug) ? { slug: e.slug } : {})
      })
    } catch {
      // linha torta (escrita pela metade): pulada
    }
  }
  return lista.slice(-LIMITE_DE_EVENTOS)
}

/** `null` se a task não existe ou é torta. O id passa pela regex ANTES de virar caminho (`..` e `/` nunca chegam ao disco). */
export function detalheDaTask(raiz: string, apelido: string, id: string, lista: ListaDeAtividades): DetalheDaTask | null {
  if (!ID_DE_TASK.test(id)) return null
  const r = lerRegistro(raiz, apelido, id)
  if (!r) return null
  const pasta = join(pastaDasTasks(raiz, apelido), id)
  const citacoes = lerCitacoes(raiz, apelido)
  return {
    ...paraATela(raiz, r, apelido, lista, citacoes),
    citadaPor: citacoes.get(id)?.itens ?? [],
    pedido: texto(r.pedido) ? r.pedido : null,
    specMd: lerTexto(join(pasta, 'SPEC.md')),
    retratoDoAzure: lerTexto(join(pasta, 'azure.md')),
    eventos: eventosDe(raiz, apelido, id)
  }
}

// ------------------------------------------------------------------ gravações (pelo comando da ponte)

export type ResultadoDeTask = { ok: true; task: TaskDaTela } | Recusa
export type DependenciasDeTask = { rodarTasks: RodarTasks | null; lista: ListaDeAtividades }

const SEM_MODULO = 'A ponte desta máquina ainda não tem o módulo das tasks.'

/**
 * Uma gravação por projeto de cada vez, e a segunda ESPERA (não é recusada): o clique duplo ou o tique junto com o botão não
 * pode perder a gravação, e dois comandos ao mesmo tempo se pisariam no `eventos.jsonl` e nos índices.
 */
const filas = new Map<string, Promise<unknown>>()
function emFila<T>(chave: string, fn: () => Promise<T>): Promise<T> {
  const anterior = filas.get(chave) ?? Promise.resolve()
  const minha = anterior.then(fn, fn)
  const marca = minha.catch(() => undefined)
  filas.set(chave, marca)
  // Não deixa o mapa crescer: quando a fila esvazia, a entrada sai.
  void marca.then(() => {
    if (filas.get(chave) === marca) filas.delete(chave)
  })
  return minha
}

const projetoExiste = (raiz: string, apelido: string) => lerProjetos(raiz).some((p) => p.apelido === apelido)
const naoAchou = () => recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')

/** O texto vai por ARQUIVO temporário, nunca pela linha de comando: o tamanho e as aspas de um texto livre não podem virar argumento (nem aparecer em `ps`). */
async function comTemporario<T>(nome: string, conteudo: string | null, uso: (arquivo: string | null) => Promise<T>): Promise<T> {
  if (conteudo === null) return uso(null)
  const dir = mkdtempSync(join(tmpdir(), 'mikoshi-task-'))
  try {
    const arquivo = join(dir, nome)
    writeFileSync(arquivo, conteudo)
    return await uso(arquivo)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Roda o comando; `ok: false` é recusa de REGRA da ponte (transição, limite) e vira 409 com a mensagem dela. Depois de `ok`,
 * `reindexar`: se ele falhar a gravação VALEU (o `task.json` já está no disco), então devolve sucesso e só registra, porque o
 * índice se refaz na próxima gravação.
 */
async function gravar(raiz: string, apelido: string, rodar: RodarTasks, args: string[], idDe: (r: Record<string, unknown>) => string | null, lista: ListaDeAtividades): Promise<ResultadoDeTask> {
  const r = await rodar(args)
  if (!r.ok) return recusa(409, 'tasks-recusaram', typeof r.erro === 'string' && r.erro ? r.erro : 'O módulo das tasks recusou a gravação.')
  try {
    const i = await rodar(['reindexar', '--projeto', apelido, '--home', raiz])
    if (!i.ok) console.error(`[mikoshi-web] tasks: o reindexar falhou: ${i.erro ?? 'sem mensagem'}`)
  } catch (err) {
    console.error(`[mikoshi-web] tasks: o reindexar falhou: ${err instanceof Error ? err.message : String(err)}`)
  }
  // Relida do disco, pela mesma função da leitura: a tela vê exatamente o que a próxima leitura veria.
  const id = idDe(r)
  const task = id ? lerTask(raiz, apelido, id, lista) : null
  if (!task) return recusa(500, 'task-nao-gravada', 'O módulo das tasks disse que gravou, mas não achei a task no disco.')
  return { ok: true, task }
}

const campos = (corpo: unknown): Record<string, unknown> => (corpo && typeof corpo === 'object' && !Array.isArray(corpo) ? (corpo as Record<string, unknown>) : {})

export async function criarTask(raiz: string, apelido: string, corpo: unknown, deps: DependenciasDeTask): Promise<ResultadoDeTask> {
  if (!projetoExiste(raiz, apelido)) return naoAchou()
  const c = campos(corpo)
  const titulo = texto(c.titulo) ? c.titulo.trim() : ''
  if (!titulo || titulo.length > 160 || /[\r\n]/.test(titulo)) return recusa(400, 'titulo-invalido', 'O título precisa ter de 1 a 160 caracteres, numa linha só.')
  let pedido: string | null = null
  if (c.pedido !== undefined && c.pedido !== null) {
    if (!texto(c.pedido) || c.pedido.length > 6000) return recusa(400, 'pedido-invalido', 'O pedido precisa ser um texto de até 6000 caracteres.')
    pedido = c.pedido
  }
  let pai: string | null = null
  if (c.pai !== undefined && c.pai !== null) {
    if (!texto(c.pai) || !ID_DE_TASK.test(c.pai)) return recusa(400, 'pai-invalido', 'O pai precisa ser o id de uma task.')
    pai = c.pai
  }
  if (!deps.rodarTasks) return recusa(409, 'sem-modulo', SEM_MODULO)
  const rodar = deps.rodarTasks
  // A origem é sempre `jean`: quem usa a tela é o dono; as outras origens são da plataforma.
  return emFila(`${raiz}|${apelido}`, () =>
    comTemporario('pedido.md', pedido, (arquivo) =>
      gravar(
        raiz,
        apelido,
        rodar,
        ['criar', '--projeto', apelido, '--home', raiz, '--titulo', titulo, '--origem', 'jean', ...(pai ? ['--pai', pai] : []), ...(arquivo ? ['--pedido-arquivo', arquivo] : [])],
        (r) => (r.task && typeof r.task === 'object' && texto((r.task as Record<string, unknown>).id) ? ((r.task as Record<string, unknown>).id as string) : null),
        deps.lista
      )
    )
  )
}

/** Valida o id e a existência ANTES de gastar a fila; a task some do disco só por quem não é a web, mas o 404 evita rodar o comando à toa. */
function taskExistente(raiz: string, apelido: string, id: string): Recusa | null {
  if (!projetoExiste(raiz, apelido)) return naoAchou()
  if (!ID_DE_TASK.test(id) || !lerRegistro(raiz, apelido, id)) return recusa(404, 'task-inexistente', 'Task não encontrada.')
  return null
}

export async function comentarNaTask(raiz: string, apelido: string, id: string, corpo: unknown, deps: DependenciasDeTask): Promise<ResultadoDeTask> {
  const nao = taskExistente(raiz, apelido, id)
  if (nao) return nao
  const c = campos(corpo)
  const t = texto(c.texto) ? c.texto.trim() : ''
  if (!t || t.length > 2000) return recusa(400, 'texto-invalido', 'O comentário precisa ter de 1 a 2000 caracteres.')
  if (!deps.rodarTasks) return recusa(409, 'sem-modulo', SEM_MODULO)
  const rodar = deps.rodarTasks
  return emFila(`${raiz}|${apelido}`, () =>
    comTemporario('comentario.md', t, (arquivo) =>
      gravar(raiz, apelido, rodar, ['comentar', '--projeto', apelido, '--home', raiz, '--id', id, '--de', 'jean', '--texto-arquivo', arquivo as string], () => id, deps.lista)
    )
  )
}

// ------------------------------------------------------------------ responder à PO

/**
 * 21/11: quando a PO das tasks tem dúvida, a task fica `espera-voce` (gravado) com as `perguntas`. A resposta do dono é um
 * comentário dele e a volta da task a `nova`: a PO roda de novo e lê o comentário. Os dois comandos rodam na fila do projeto e
 * a regra é conferida DENTRO dela, com a lista de agora: dois cliques seguidos não gravam dois comentários.
 * `espera-voce` com atividade viva é outra coisa (um ok da Arquiteta, que a web não responde por aqui) e é recusado.
 */
export async function responderAPo(raiz: string, apelido: string, id: string, corpo: unknown, deps: DependenciasDeTask): Promise<ResultadoDeTask> {
  const nao = taskExistente(raiz, apelido, id)
  if (nao) return nao
  const c = campos(corpo)
  const t = texto(c.texto) ? c.texto.trim() : ''
  if (!t || t.length > 2000) return recusa(400, 'texto-invalido', 'A resposta precisa ter de 1 a 2000 caracteres.')
  if (!deps.rodarTasks) return recusa(409, 'sem-modulo', SEM_MODULO)
  const rodar = deps.rodarTasks
  return emFila(`${raiz}|${apelido}`, async () => {
    const r = lerRegistro(raiz, apelido, id)
    const task = r ? paraATela(raiz, r, apelido, deps.lista) : null
    if (!task) return recusa(404, 'task-inexistente', 'Task não encontrada.')
    const comAtividadeViva = !!task.atividade && task.atividade.local === 'atividades' && ESTADOS_ATIVOS.includes(task.atividade.estado)
    if (task.gravado !== 'espera-voce' || task.status !== 'espera-voce' || comAtividadeViva) {
      return recusa(409, 'task-nao-espera', 'Esta task não está esperando uma resposta sua à PO.')
    }
    const comentou = await comTemporario('resposta.md', t, (arquivo) =>
      gravar(raiz, apelido, rodar, ['comentar', '--projeto', apelido, '--home', raiz, '--id', id, '--de', 'jean', '--texto-arquivo', arquivo as string], () => id, deps.lista)
    )
    if (!comentou.ok) return comentou
    const voltou = await gravar(raiz, apelido, rodar, ['status', '--projeto', apelido, '--home', raiz, '--id', id, '--para', 'nova'], () => id, deps.lista)
    // O comentário já está no disco: dizer isso evita que o dono escreva a resposta de novo e a PO leia duas.
    if (!voltou.ok) return recusa(500, 'resposta-pela-metade', `Sua resposta ficou registrada como comentário, mas a task não voltou a nova (${voltou.mensagem.replace(/[.\s]+$/, '')}). Não envie a resposta de novo: o comentário já está lá.`)
    return voltou
  })
}

/** Os status que a tela pode pedir. `aberta` só nasce da SPEC; `espera-voce` e `erro` são da plataforma. */
export const STATUS_DA_TELA = ['nova', 'pendencia', 'bloqueada', 'cancelada', 'finalizada'] as const

export async function mudarStatusDaTask(raiz: string, apelido: string, id: string, corpo: unknown, deps: DependenciasDeTask): Promise<ResultadoDeTask> {
  const nao = taskExistente(raiz, apelido, id)
  if (nao) return nao
  const c = campos(corpo)
  if (!texto(c.para) || !(STATUS_DA_TELA as readonly string[]).includes(c.para)) return recusa(400, 'status-invalido', 'Esse status não é da tela: escolha nova, pendência, bloqueada, cancelada ou finalizada.')
  let motivo: string | null = null
  if (c.motivo !== undefined && c.motivo !== null && c.motivo !== '') {
    if (!texto(c.motivo) || c.motivo.trim().length > 300 || (c.para !== 'bloqueada' && c.para !== 'cancelada') || !c.motivo.trim()) {
      return recusa(400, 'motivo-invalido', 'O motivo vai só com "bloqueada" ou "cancelada", com até 300 caracteres.')
    }
    motivo = c.motivo.trim()
  }
  if (!deps.rodarTasks) return recusa(409, 'sem-modulo', SEM_MODULO)
  const rodar = deps.rodarTasks
  return emFila(`${raiz}|${apelido}`, () =>
    gravar(raiz, apelido, rodar, ['status', '--projeto', apelido, '--home', raiz, '--id', id, '--para', c.para as string, ...(motivo ? ['--motivo', motivo] : [])], () => id, deps.lista)
  )
}

// ------------------------------------------------------------------ entregar a task à Arquiteta

export type DependenciasDaEntrega = {
  rodarTasks: RodarTasks | null
  /** A lista de atividades, lida NA HORA em que é chamada: a entrega cria uma atividade, e a lista de antes não a tem. */
  lista: () => ListaDeAtividades
  /** Abre a atividade com o pedido (é o `abrirAtividade` do projeto, já com `checar` e `lancar`). */
  abrir: (pedido: string) => Promise<ResultadoAbrir>
  /** O projeto ainda não tem a documentação (.IA): o pedido iria para a fila do onboarding e não haveria atividade para ligar. */
  faltaOnboarding: boolean
}

/** O 503 é o do executor remoto fora do ar (servidor/executor.ts): a abertura recusa e a recusa chega como está. */
export type ResultadoDaEntrega = { ok: true; task: TaskDaTela; slug: string; pedido: string } | Recusa | { ok: false; status: 503; codigo: string; mensagem: string }

/**
 * Entregar é o que o dono já faz à mão pela "Nova atividade": o pedido `/exec-spec <apelido>` com a SPEC embaixo, que a ponte
 * reconhece e abre com a SPEC como está. Depois de aberta, a atividade é LIGADA à task pelo comando da ponte (a web nunca grava
 * `task.json`). Os passos que decidem e escrevem rodam na fila do projeto: dois cliques seguidos não abrem duas atividades, porque
 * a segunda só começa quando a primeira terminou de ligar e então vê a task já com atividade viva.
 */
export async function entregarTask(raiz: string, apelido: string, id: string, deps: DependenciasDaEntrega): Promise<ResultadoDaEntrega> {
  const nao = taskExistente(raiz, apelido, id)
  if (nao) return nao
  if (!deps.rodarTasks) return recusa(409, 'sem-modulo', SEM_MODULO)
  const rodar = deps.rodarTasks
  return emFila(`${raiz}|${apelido}`, async () => {
    // Relida AQUI, dentro da fila, com a lista de agora: o que valia quando o clique saiu pode ter mudado.
    const lista = deps.lista()
    const r = lerRegistro(raiz, apelido, id)
    const task = r ? paraATela(raiz, r, apelido, lista) : null
    if (!task) return recusa(404, 'task-inexistente', 'Task não encontrada.')
    // Os DOIS têm de ser `aberta`: gravado `aberta` com atividade viva aparece como `executando` e já foi entregue.
    if (task.gravado !== 'aberta' || task.status !== 'aberta') {
      return recusa(409, 'task-nao-aberta', `Só a task aberta, com a SPEC pronta, vai para a Arquiteta; esta está ${ROTULO_DO_STATUS[task.status]}.`)
    }
    const spec = (lerTexto(join(pastaDasTasks(raiz, apelido), id, 'SPEC.md'), LIMITE_PEDIDO * 2) ?? '').trim()
    if (!spec) return recusa(409, 'sem-spec', 'Esta task não tem a SPEC pronta (o SPEC.md está ausente ou vazio).')
    if (deps.faltaOnboarding) return recusa(409, 'falta-onboarding', 'Este projeto ainda não tem a documentação (.IA). O onboarding vem antes: abra-o pela Nova atividade.')
    const pedido = `/exec-spec ${apelido}\n\n${spec}\n`
    if (pedido.length > LIMITE_PEDIDO) return recusa(409, 'spec-grande', `A SPEC com o comando tem ${pedido.length} caracteres e o pedido vai até ${LIMITE_PEDIDO}. Reduza a SPEC antes de entregar.`)
    return abrirELigar(raiz, apelido, id, pedido, deps, rodar)
  })
}

/**
 * 22/11 (pedido do Jean): "Iniciar essa task" numa task REGISTRADA (a que nasceu do chat ou de outra task). É o fluxo de sempre da
 * Nova atividade: o pedido vai direto para a PO e a Arquiteta, agora, sem esperar a SPEC da PO em segundo plano. O pedido é o texto da
 * própria task (o título e, se houver, o que foi anotado). A atividade aberta é ligada à task; enquanto ela corre a task aparece
 * executando, e concluída a atividade a ponte fecha a task. Vale só para a registrada: a nova espera a SPEC, e a aberta tem a entrega.
 */
export async function iniciarTask(raiz: string, apelido: string, id: string, deps: DependenciasDaEntrega): Promise<ResultadoDaEntrega> {
  const nao = taskExistente(raiz, apelido, id)
  if (nao) return nao
  if (!deps.rodarTasks) return recusa(409, 'sem-modulo', SEM_MODULO)
  const rodar = deps.rodarTasks
  return emFila(`${raiz}|${apelido}`, async () => {
    const r = lerRegistro(raiz, apelido, id)
    const task = r ? paraATela(raiz, r, apelido, deps.lista()) : null
    if (!r || !task) return recusa(404, 'task-inexistente', 'Task não encontrada.')
    if (task.gravado !== 'pendencia' || task.status !== 'pendencia') {
      return recusa(409, 'task-nao-registrada', `Só a task registrada começa por aqui; esta está ${ROTULO_DO_STATUS[task.status]}. A aberta se entrega à Arquiteta, e a nova espera a SPEC da PO.`)
    }
    if (deps.faltaOnboarding) return recusa(409, 'falta-onboarding', 'Este projeto ainda não tem a documentação (.IA). O onboarding vem antes: abra-o por Iniciar uma task.')
    const anotado = texto(r.pedido) ? r.pedido.trim() : ''
    const pedido = anotado && anotado !== task.titulo ? `${task.titulo}\n\n${anotado}\n` : `${task.titulo}\n`
    if (pedido.length > LIMITE_PEDIDO) return recusa(409, 'pedido-grande', `O texto desta task tem ${pedido.length} caracteres e o pedido vai até ${LIMITE_PEDIDO}.`)
    return abrirELigar(raiz, apelido, id, pedido, deps, rodar)
  })
}

/** Abre a atividade com o pedido e a LIGA à task (a web nunca grava `task.json`). Roda dentro da fila do projeto, depois das conferências de quem chama. */
async function abrirELigar(raiz: string, apelido: string, id: string, pedido: string, deps: DependenciasDaEntrega, rodar: RodarTasks): Promise<ResultadoDaEntrega> {
  {
    const a = await deps.abrir(pedido)
    // A recusa da abertura chega como está: é assim que "a Arquiteta já está trabalhando" aparece na tela.
    if (!a.ok) return a
    if (!a.slug) return recusa(500, 'sem-atividade', 'A Arquiteta recebeu o pedido, mas a atividade não foi criada; nada foi ligado à task.')
    const slug = a.slug

    const ligar = () => rodar(['ligar', '--projeto', apelido, '--home', raiz, '--id', id, '--atividade', slug])
    let l = await ligar().catch((err: unknown) => ({ ok: false as const, erro: err instanceof Error ? err.message : String(err) }))
    // Uma segunda tentativa: a atividade já abriu e gasta; falha de passagem (timeout do comando) não deve deixá-la solta à toa.
    if (!l.ok) l = await ligar().catch((err: unknown) => ({ ok: false as const, erro: err instanceof Error ? err.message : String(err) }))
    if (!l.ok) {
      const motivo = typeof l.erro === 'string' && l.erro ? l.erro : 'sem mensagem'
      return recusa(500, 'ligacao-falhou', `A atividade abriu (${slug}), mas não consegui ligá-la à task ${id}: ${motivo}. Ela segue rodando.`)
    }
    try {
      const i = await rodar(['reindexar', '--projeto', apelido, '--home', raiz])
      if (!i.ok) console.error(`[mikoshi-web] tasks: o reindexar falhou: ${i.erro ?? 'sem mensagem'}`)
    } catch (err) {
      console.error(`[mikoshi-web] tasks: o reindexar falhou: ${err instanceof Error ? err.message : String(err)}`)
    }
    // Relida com a lista de AGORA: a atividade recém-aberta já está nela e o status exibido é o dela.
    const depois = lerTask(raiz, apelido, id, deps.lista())
    if (!depois) return recusa(500, 'task-nao-gravada', 'A atividade abriu e foi ligada, mas não achei a task no disco.')
    return { ok: true, task: depois, slug, pedido } satisfies ResultadoDaEntrega
  }
}

// ------------------------------------------------------------------ a atividade registrada vira task

const SLUG_DE_ATIVIDADE = /^[a-z0-9][a-z0-9-]{2,119}$/

/**
 * 22/11 (pedido do Jean): "Registrar como task" numa atividade só REGISTRADA (a Arquiteta anotou para depois; nada rodou). Ela vira
 * uma task nova, que entra na fila da PO: é o mesmo destino da task registrada que se registra. A task nasce com o título e o que a
 * atividade trazia (o objetivo e, se houver, a SPEC que ficou na pasta), e a atividade é LIGADA a ela, como a ponte faz ao adotar as
 * atividades de um projeto: a tela passa a mostrar a task, e a pasta da atividade fica como registro de onde ela veio.
 */
export async function registrarAtividadeComoTask(raiz: string, apelido: string, corpo: unknown, deps: DependenciasDeTask): Promise<ResultadoDeTask> {
  if (!projetoExiste(raiz, apelido)) return naoAchou()
  const slug = campos(corpo).atividade
  if (!texto(slug) || !SLUG_DE_ATIVIDADE.test(slug)) return recusa(400, 'atividade-invalida', 'Diga qual atividade registrada vira task.')
  if (!deps.rodarTasks) return recusa(409, 'sem-modulo', SEM_MODULO)
  const rodar = deps.rodarTasks
  return emFila(`${raiz}|${apelido}`, async () => {
    const a = deps.lista.emCurso.find((x) => x.slug === slug && x.apelido === apelido)
    if (!a) return recusa(404, 'atividade-inexistente', 'Não achei essa atividade em curso neste projeto.')
    if (a.perguntaAberta !== null || ESTADOS_ATIVOS.includes(a.estado)) return recusa(409, 'atividade-andando', 'Esta atividade já está rodando: só a que foi apenas registrada vira task.')
    const dona = lerTasksDoProjeto(raiz, apelido, deps.lista).tasks.find((t) => t.atividades.includes(slug))
    if (dona) return recusa(409, 'ja-tem-task', `Esta atividade já é a task ${dona.id}.`)
    const pasta = join(raiz, 'atividades', slug)
    let objetivo = ''
    try {
      const cru: unknown = JSON.parse(lerTexto(join(pasta, 'atividade.json')) ?? 'null')
      if (cru && typeof cru === 'object' && texto((cru as Record<string, unknown>).objetivo)) objetivo = ((cru as Record<string, unknown>).objetivo as string).trim()
    } catch {
      // sem o arquivo, a task nasce só com o título
    }
    const spec = (lerTexto(join(pasta, 'SPEC.md')) ?? '').trim()
    const pedido = [objetivo, spec ? `O que a atividade registrada já trazia escrito:\n\n${spec}` : ''].filter(Boolean).join('\n\n').slice(0, 6000)
    const titulo = a.titulo.replace(/\s+/g, ' ').trim().slice(0, 160)
    if (!titulo) return recusa(409, 'sem-titulo', 'A atividade não tem título: não há o que registrar.')
    const criada = await comTemporario('pedido.md', pedido || null, (arquivo) =>
      gravar(
        raiz,
        apelido,
        rodar,
        ['criar', '--projeto', apelido, '--home', raiz, '--titulo', titulo, '--origem', `atividade:${slug}`, ...(arquivo ? ['--pedido-arquivo', arquivo] : [])],
        (r) => (r.task && typeof r.task === 'object' && texto((r.task as Record<string, unknown>).id) ? ((r.task as Record<string, unknown>).id as string) : null),
        deps.lista
      )
    )
    if (!criada.ok) return criada
    // Ligada, a atividade deixa de aparecer como "registrada" na lista: quem aparece é a task. Se a ligação falhar, a task já existe e
    // o motivo vai na resposta: melhor uma task com a registrada ainda solta do que nenhuma das duas coisas dita.
    const ligada = await gravar(raiz, apelido, rodar, ['ligar', '--projeto', apelido, '--home', raiz, '--id', criada.task.id, '--atividade', slug], () => criada.task.id, deps.lista)
    if (!ligada.ok) return recusa(500, 'ligacao-falhou', `A task ${criada.task.id} foi registrada, mas não consegui ligá-la à atividade: ${ligada.mensagem}`)
    return ligada
  })
}
