// A Conversa de projeto na web (E2, docs/CONVERSA-NA-WEB.md §8): Claude Code puro por projeto, um processo por projeto na
// VPS (`systemd --user`, unidade `mikoshi-conversa@<apelido>`, ponte `mikoshi/ponte/conversa-projeto.mjs`). O Jean fala com
// ele pela aba Conversa; este módulo é o lado do servidor: lê o que a ponte grava e escreve o que ela lê.
//
// Os arquivos (raiz = `MIKOSHI_RAIZ` ou HOME; o mesmo `caminhos()` da Arquiteta):
//   sessoes/cp-<a>.jsonl            os eventos `{em, ator, event, …}` — SEM evento `atividade`: aqui não há Segmentador
//   sessoes/cp-<a>.pergunta.json    o cartão aberto (natureza `permissao` ou `pergunta`)
//   sessoes/cp-<a>.resposta.json    a resposta do Jean `{id, texto, aprovado}` (a ponte apaga ao consumir)
//   sessoes/cp-<a>.interromper      sentinela: existir corta o turno
//   conversas/<a>/entrada.jsonl     a FILA: uma linha `{em, texto}` por mensagem do Jean (append de uma linha)
//   conversas/<a>/sessao.json       `{sessionId, modelo, model, criadaEm, retomadaEm}`; apagar = "nova conversa"
//   conversas/<a>/modelo.json       `{modelo}`: vale no próximo início do processo
//   conversas/<a>/permissoes.json   `{lembradas: string[]}` (só leitura aqui)
//   conversas/<a>/historico/        os jsonl das conversas anteriores (a "nova conversa" move o atual para cá)
//
// O processo é do systemd, e `systemctl` é INJETÁVEL (`ExecutorSystemd`): o teste e o PC do dev não têm a unidade. Sem o
// executor, o que precisa subir, parar ou reiniciar a unidade responde 503 com a mensagem; o que só grava arquivo grava.

import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { custoDoUso } from '../compartilhado/linhas.ts'
import type { EstadoDaConversa, ModeloDaConversa, Pergunta } from '../compartilhado/tipos.ts'
import { apelidoValido, lerPergunta } from './atividades.ts'
import { caminhos } from './config.ts'
import { type Evento, parsearLinha } from './historico.ts'
import { lerProjetos } from './projetos.ts'
import { gravarResposta, textoDaPergunta } from './respostas.ts'
import { seguir } from './seguidor.ts'

export const PREFIXO_CONVERSA = 'cp-'
/** A mensagem do Jean: a caixa aceita até isto (o desenho §8). */
export const LIMITE_MENSAGEM = 20_000
export const MODELOS_DA_CONVERSA: readonly ModeloDaConversa[] = ['opus', 'sonnet']
const MODELO_PADRAO: ModeloDaConversa = 'opus'

export type AcaoSystemd = 'start' | 'stop' | 'restart' | 'is-active'
/**
 * `systemctl --user <acao> mikoshi-conversa@<apelido>`. Devolve `true` quando o comando saiu 0 — para `is-active`, isso
 * é "a unidade está de pé". Injetável: o teste e o PC do dev passam um dublê; na VPS vale `systemctlDeVerdade`.
 */
export type ExecutorSystemd = (acao: AcaoSystemd, unidade: string) => Promise<boolean>

export const unidadeDaConversa = (apelido: string) => `mikoshi-conversa@${apelido}`

export const systemctlDeVerdade: ExecutorSystemd = (acao, unidade) =>
  new Promise((ok) => execFile('systemctl', ['--user', acao, unidade], { timeout: 20_000 }, (erro) => ok(!erro)))

/** O executor padrão do servidor: o systemctl de verdade só onde ele existe (a VPS); fora dela, nenhum. */
export const systemctlPadrao = (): ExecutorSystemd | null => (process.platform === 'linux' ? systemctlDeVerdade : null)

export type Recusa = { ok: false; status: 400 | 404 | 409 | 503; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

const SEM_SYSTEMD = 'Este servidor não consegue subir a Conversa: não há systemd --user aqui (fora da VPS). Na VPS a unidade mikoshi-conversa@<projeto> sobe sozinha.'

export function arquivosDaConversa(raiz: string, apelido: string) {
  const sessoes = caminhos(raiz).sessoes
  const chave = `${PREFIXO_CONVERSA}${apelido}`
  const base = join(raiz, 'mikoshi-ponte', 'conversas', apelido)
  return {
    chave,
    base,
    jsonl: join(sessoes, `${chave}.jsonl`),
    pergunta: join(sessoes, `${chave}.pergunta.json`),
    resposta: join(sessoes, `${chave}.resposta.json`),
    interromper: join(sessoes, `${chave}.interromper`),
    entrada: join(base, 'entrada.jsonl'),
    sessao: join(base, 'sessao.json'),
    modelo: join(base, 'modelo.json'),
    permissoes: join(base, 'permissoes.json'),
    historico: join(base, 'historico')
  }
}

function lerJson<T>(arquivo: string): T | null {
  try {
    return existsSync(arquivo) ? (JSON.parse(readFileSync(arquivo, 'utf8')) as T) : null
  } catch {
    return null
  }
}

/** Escrita atômica de um JSON pequeno (como `gravarJson` na ponte): quem lê vê o arquivo inteiro ou o anterior. */
function gravarJson(arquivo: string, obj: unknown) {
  mkdirSync(join(arquivo, '..'), { recursive: true })
  const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, JSON.stringify(obj, null, 2) + '\n', 'utf8')
  renameSync(temporario, arquivo)
}

const modeloValido = (v: unknown): v is ModeloDaConversa => v === 'opus' || v === 'sonnet'

export type SessaoDaConversa = { sessionId: string | null; modelo: ModeloDaConversa | null; model: string | null; criadaEm: string | null; retomadaEm: string | null }

/** O `sessao.json` que a ponte grava no `init` do SDK; `null` sem ele (nunca subiu, ou "nova conversa"). */
export function lerSessao(raiz: string, apelido: string): SessaoDaConversa | null {
  const s = lerJson<Record<string, unknown>>(arquivosDaConversa(raiz, apelido).sessao)
  if (!s || typeof s !== 'object') return null
  const texto = (v: unknown) => (typeof v === 'string' && v ? v : null)
  return { sessionId: texto(s.sessionId), modelo: modeloValido(s.modelo) ? s.modelo : null, model: texto(s.model), criadaEm: texto(s.criadaEm), retomadaEm: texto(s.retomadaEm) }
}

/** O modelo escolhido (`modelo.json`), senão o da sessão, senão o padrão: é o que o seletor da caixa mostra. */
export function modeloEscolhido(raiz: string, apelido: string, sessao = lerSessao(raiz, apelido)): ModeloDaConversa {
  const m = lerJson<{ modelo?: unknown }>(arquivosDaConversa(raiz, apelido).modelo)?.modelo
  return modeloValido(m) ? m : (sessao?.modelo ?? MODELO_PADRAO)
}

const projetoExiste = (raiz: string, apelido: string) => apelidoValido(apelido) && lerProjetos(raiz).some((p) => p.apelido === apelido)

// ------------------------------------------------------------------ o que o jsonl diz

/** O dia local do servidor de uma hora ISO (`2026-10-30`): o "custo de hoje" é por esse calendário. */
const diaDe = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * O resumo incremental do jsonl da conversa: turno em curso, custo por dia, a última mensagem do Jean e o último evento.
 * O mesmo objeto serve à leitura inteira (o GET) e ao SSE, que recebe linha a linha do seguidor.
 */
export class ResumoDaConversa {
  turnoEmCurso = false
  custoTotalUsd = 0
  custoPorDia = new Map<string, number>()
  ultimaMensagemEm: string | null = null
  ultimoEventoEm: string | null = null
  /** Quantos eventos entraram (o `seq` seguinte é o maior `seq` + 1, que é o que a tela precisa para seguir). */
  eventos = 0

  empurrar(ev: Evento) {
    this.eventos = Math.max(this.eventos, ev.seq + 1)
    if (typeof ev.em === 'string') this.ultimoEventoEm = ev.em
    switch (ev.event) {
      case 'turno-inicio':
        this.turnoEmCurso = true
        break
      case 'turno-fim':
      case 'conversa-aberta':
      case 'conversa-fechada':
      case 'processo-fim':
        this.turnoEmCurso = false
        break
      case 'pulso':
        if (typeof ev.turnoEmCurso === 'boolean') this.turnoEmCurso = ev.turnoEmCurso
        break
      case 'texto':
        if (ev.ator === 'jean' && typeof ev.em === 'string') this.ultimaMensagemEm = ev.em
        break
      case 'uso': {
        const custo = custoDoUso(ev)
        if (custo === null) break
        this.custoTotalUsd += custo
        const t = typeof ev.em === 'string' ? Date.parse(ev.em) : NaN
        if (Number.isFinite(t)) {
          const dia = diaDe(t)
          this.custoPorDia.set(dia, (this.custoPorDia.get(dia) ?? 0) + custo)
        }
        break
      }
    }
  }

  custoHojeUsd(agora: number): number {
    return this.custoPorDia.get(diaDe(agora)) ?? 0
  }
}

/** Todos os eventos do jsonl, com `seq` = número da linha (linha quebrada ou vazia não vira evento, mas conta no `seq`). */
export function eventosDaConversa(raiz: string, apelido: string): Evento[] {
  const arquivo = arquivosDaConversa(raiz, apelido).jsonl
  if (!existsSync(arquivo)) return []
  let conteudo: string
  try {
    conteudo = readFileSync(arquivo, 'utf8')
  } catch {
    return []
  }
  const eventos: Evento[] = []
  conteudo.split('\n').forEach((linha, seq) => {
    const ev = parsearLinha(linha, seq)
    if (ev) eventos.push(ev)
  })
  return eventos
}

function resumoDoArquivo(raiz: string, apelido: string): ResumoDaConversa {
  const r = new ResumoDaConversa()
  for (const ev of eventosDaConversa(raiz, apelido)) r.empurrar(ev)
  return r
}

export type PaginaDaConversa = { eventos: Evento[]; /** O `seq` por onde continuar; `null` quando a página chegou ao fim. */ proximo: number | null; total: number; /** Não há mais eventos depois desta página. */ fim: boolean }

/** A página de eventos a partir de `desde`, a mesma forma do histórico da atividade (`lerHistorico`), mais o `fim`. `null` para projeto desconhecido. */
export function historicoDaConversa(raiz: string, apelido: string, desde = 0, limite = 500): PaginaDaConversa | null {
  if (!projetoExiste(raiz, apelido)) return null
  const todos = eventosDaConversa(raiz, apelido)
  const depois = todos.filter((e) => e.seq >= desde)
  const pagina = depois.slice(0, Math.max(1, Math.min(limite, 2000)))
  const ultimo = pagina[pagina.length - 1]
  const fim = depois.length <= pagina.length
  return { eventos: pagina, proximo: !fim && ultimo ? ultimo.seq + 1 : null, total: todos.length, fim }
}

// ------------------------------------------------------------------ o estado

/** O estado a partir de um resumo já montado (o SSE o mantém vivo) e da vida da unidade já perguntada. */
export function montarEstado(raiz: string, apelido: string, resumo: ResumoDaConversa, viva: boolean | null, agora = Date.now()): EstadoDaConversa {
  const arq = arquivosDaConversa(raiz, apelido)
  const sessao = lerSessao(raiz, apelido)
  const lembradas = lerJson<{ lembradas?: unknown }>(arq.permissoes)?.lembradas
  return {
    apelido,
    viva,
    sessionId: sessao?.sessionId ?? null,
    modelo: modeloEscolhido(raiz, apelido, sessao),
    modeloEmUso: sessao?.model ?? null,
    criadaEm: sessao?.criadaEm ?? null,
    retomadaEm: sessao?.retomadaEm ?? null,
    turnoEmCurso: resumo.turnoEmCurso,
    custoHojeUsd: resumo.custoHojeUsd(agora),
    custoTotalUsd: resumo.custoTotalUsd,
    perguntaAberta: lerPergunta(raiz, apelido, PREFIXO_CONVERSA),
    ultimaMensagemEm: resumo.ultimaMensagemEm,
    ultimoEventoEm: resumo.ultimoEventoEm,
    lembradas: Array.isArray(lembradas) ? lembradas.length : 0,
    eventos: resumo.eventos
  }
}

const estaViva = async (executor: ExecutorSystemd | null, apelido: string): Promise<boolean | null> => (executor ? executor('is-active', unidadeDaConversa(apelido)) : null)

/** `GET /api/projetos/<a>/conversa`. `null` para projeto desconhecido. */
export async function estadoDaConversa(raiz: string, apelido: string, executor: ExecutorSystemd | null, agora = Date.now()): Promise<EstadoDaConversa | null> {
  if (!projetoExiste(raiz, apelido)) return null
  return montarEstado(raiz, apelido, resumoDoArquivo(raiz, apelido), await estaViva(executor, apelido), agora)
}

/** Para a ficha do projeto (`ResumoProjeto.conversa`): de pé, e esperando o Jean. */
export async function resumoDaConversa(raiz: string, apelido: string, executor: ExecutorSystemd | null): Promise<{ viva: boolean | null; esperaVoce: boolean }> {
  return { viva: await estaViva(executor, apelido), esperaVoce: lerPergunta(raiz, apelido, PREFIXO_CONVERSA) !== null }
}

// ------------------------------------------------------------------ as escritas

export type ResultadoMensagem = { ok: true; entrega: 'gravado'; /** A unidade não estava de pé e foi subida agora. */ subiu: boolean } | Recusa

/** `POST …/conversa/mensagem` `{texto}`: a linha na fila e, se a unidade não está de pé, o `start`. */
export async function enviarMensagem(raiz: string, apelido: string, corpo: unknown, executor: ExecutorSystemd | null, agora = () => new Date()): Promise<ResultadoMensagem> {
  const cru = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).texto : undefined
  if (typeof cru !== 'string' || !cru.trim()) return recusa(400, 'mensagem-invalida', 'Escreva a mensagem.')
  if (cru.length > LIMITE_MENSAGEM) return recusa(400, 'mensagem-invalida', `A mensagem vai até ${LIMITE_MENSAGEM} caracteres.`)
  if (!projetoExiste(raiz, apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  // Sem quem suba a unidade, a mensagem ficaria na fila sem ninguém para lê-la: recusa ANTES de gravar.
  if (!executor) return recusa(503, 'sem-systemd', SEM_SYSTEMD)
  const unidade = unidadeDaConversa(apelido)
  const arq = arquivosDaConversa(raiz, apelido)
  mkdirSync(arq.base, { recursive: true })
  // Uma linha por mensagem, num append só: a ponte lê por `\n` e nunca vê a linha pela metade (`lerEntrada`).
  appendFileSync(arq.entrada, JSON.stringify({ em: agora().toISOString(), texto: cru.trim() }) + '\n', 'utf8')
  const ativa = await executor('is-active', unidade)
  if (ativa) return { ok: true, entrega: 'gravado', subiu: false }
  if (!(await executor('start', unidade))) return recusa(503, 'nao-subiu', 'A mensagem ficou na fila, mas a Conversa não subiu (systemctl --user start falhou). Veja o journal da unidade na VPS.')
  return { ok: true, entrega: 'gravado', subiu: true }
}

export type ResultadoResposta = { ok: true; gravado: { id: string; texto: string; aprovado: boolean } } | Recusa

/**
 * `POST …/conversa/responder` `{perguntaId, opcao?, texto?}`: o `.resposta.json` que a ponte lê (`perguntar` em
 * conversa-projeto.mjs). Para a permissão, o texto é o rótulo puro ("Permitir", "Permitir e lembrar nesta conversa", "Negar"):
 * a ponte lê pelo prefixo (`lerRespostaDoCartao`). `aprovado` = o texto começa com "Permitir".
 */
export function responderNaConversa(raiz: string, apelido: string, corpo: unknown): ResultadoResposta {
  if (!corpo || typeof corpo !== 'object') return recusa(400, 'pedido-invalido', 'Pedido inválido.')
  const p = corpo as Record<string, unknown>
  if (!projetoExiste(raiz, apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const pergunta = lerPergunta(raiz, apelido, PREFIXO_CONVERSA)
  if (!pergunta) return recusa(409, 'sem-pergunta', 'A Conversa não está esperando resposta. Talvez o cartão já tenha sido respondido, ou o tempo dele acabou.')
  if (typeof p.perguntaId !== 'string' || p.perguntaId !== pergunta.id) return recusa(409, 'pergunta-mudou', 'Este cartão já não é o que está aberto. A tela vai se atualizar com o atual.')
  const v = textoDaPergunta(pergunta.opcoes, p.opcao, p.texto)
  if (!v.ok) return recusa(400, 'resposta-invalida', v.mensagem)
  const opcao = typeof p.opcao === 'string' && p.opcao ? p.opcao : null
  const texto = pergunta.natureza === 'permissao' && opcao ? opcao : v.texto
  const arq = arquivosDaConversa(raiz, apelido)
  if (existsSync(arq.resposta)) return recusa(409, 'resposta-pendente', 'Já há uma resposta esperando a Conversa ler. Espere alguns segundos.')
  const gravado = { id: pergunta.id, texto, aprovado: /^permitir/i.test(opcao ?? texto) }
  gravarResposta(arq.resposta, gravado)
  return { ok: true, gravado }
}

/** `POST …/conversa/parar`: o sentinela que corta o turno (`interrupt()` na ponte). Sem turno em curso, não faz mal: a ponte apaga ao abrir. */
export function pararConversa(raiz: string, apelido: string): { ok: true } | Recusa {
  if (!projetoExiste(raiz, apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const arq = arquivosDaConversa(raiz, apelido)
  mkdirSync(join(arq.interromper, '..'), { recursive: true })
  writeFileSync(arq.interromper, '', 'utf8')
  return { ok: true }
}

export type ResultadoNova = { ok: true; sessionIdAnterior: string | null; /** O jsonl anterior, já na pasta `historico/`; `null` se não havia. */ arquivado: string | null; subiu: boolean } | Recusa

/**
 * `POST …/conversa/nova`: para a unidade, move o jsonl para `conversas/<a>/historico/<hora>.jsonl`, apaga o `sessao.json`
 * (a ponte então não retoma) e as sobras do cartão, e sobe de novo. A fila (`entrada.jsonl`) fica: o que o Jean mandou e
 * ainda não foi lido vai para a conversa nova.
 */
export async function novaConversa(raiz: string, apelido: string, executor: ExecutorSystemd | null, agora = () => new Date()): Promise<ResultadoNova> {
  if (!projetoExiste(raiz, apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  if (!executor) return recusa(503, 'sem-systemd', SEM_SYSTEMD)
  const unidade = unidadeDaConversa(apelido)
  const arq = arquivosDaConversa(raiz, apelido)
  const anterior = lerSessao(raiz, apelido)?.sessionId ?? null
  await executor('stop', unidade)
  let arquivado: string | null = null
  if (existsSync(arq.jsonl)) {
    mkdirSync(arq.historico, { recursive: true })
    const carimbo = agora().toISOString().replace(/[:.]/g, '-')
    arquivado = join(arq.historico, `${carimbo}.jsonl`)
    for (let n = 2; existsSync(arquivado); n++) arquivado = join(arq.historico, `${carimbo}-${n}.jsonl`)
    renameSync(arq.jsonl, arquivado)
  }
  for (const a of [arq.sessao, arq.pergunta, arq.resposta, arq.interromper]) rmSync(a, { force: true })
  const subiu = await executor('start', unidade)
  return { ok: true, sessionIdAnterior: anterior, arquivado, subiu }
}

export type ResultadoModelo = { ok: true; modelo: ModeloDaConversa; /** A unidade estava de pé e foi reiniciada para o modelo valer já. */ reiniciada: boolean } | Recusa

/** `POST …/conversa/modelo` `{modelo}`: grava `modelo.json` e, se a unidade está de pé, `restart` (a sessão é retomada no modelo novo). */
export async function trocarModelo(raiz: string, apelido: string, corpo: unknown, executor: ExecutorSystemd | null): Promise<ResultadoModelo> {
  const modelo = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).modelo : undefined
  if (!modeloValido(modelo)) return recusa(400, 'modelo-invalido', `O modelo é um de: ${MODELOS_DA_CONVERSA.join(', ')}.`)
  if (!projetoExiste(raiz, apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  gravarJson(arquivosDaConversa(raiz, apelido).modelo, { modelo })
  // Sem executor não dá para saber se está de pé: o modelo fica gravado e vale no próximo início.
  const viva = await estaViva(executor, apelido)
  const reiniciada = viva === true && executor ? await executor('restart', unidadeDaConversa(apelido)) : false
  return { ok: true, modelo, reiniciada }
}

// ------------------------------------------------------------------ o fluxo (SSE)

export type OpcoesFluxo = {
  raiz: string
  apelido: string
  /** O `seq` a partir do qual mandar eventos (os anteriores a tela já tem). */
  desde: number
  executor: ExecutorSystemd | null
  /** O estado que o chamador já mandou ao conectar (com a vida da unidade já perguntada): só mudanças depois dele saem. */
  estadoInicial: EstadoDaConversa
  intervaloMs?: number
  /** A cada quanto perguntar `is-active` ao systemd (um processo por pergunta: não a cada tique). */
  vivaMs?: number
  agora?: () => number
  aoEstado: (estado: EstadoDaConversa) => void
  aoEvento: (ev: Evento) => void
  aoReiniciar: () => void
}

/**
 * Segue a conversa: cada evento novo do jsonl (`aoEvento`), o estado a cada mudança (`aoEstado`: o resumo que os eventos
 * alimentam, mais `sessao.json`, o cartão e `permissoes.json`, conferidos a cada tique) e `aoReiniciar` quando o jsonl
 * recomeça (a "nova conversa" o move; o processo novo começa outro do zero, e o `seq` antigo perde o sentido).
 */
export function seguirConversa(o: OpcoesFluxo): () => void {
  const arq = arquivosDaConversa(o.raiz, o.apelido)
  const agora = o.agora ?? Date.now
  let resumo = new ResumoDaConversa()
  let viva = o.estadoInicial.viva
  let marca = JSON.stringify(o.estadoInicial)
  let desde = o.desde

  const emitirEstado = () => {
    const estado = montarEstado(o.raiz, o.apelido, resumo, viva, agora())
    const m = JSON.stringify(estado)
    if (m === marca) return
    marca = m
    o.aoEstado(estado)
  }
  const pararSeguidor = seguir({
    arquivo: arq.jsonl,
    intervaloMs: o.intervaloMs,
    aoLinha(linha, seq) {
      const ev = parsearLinha(linha, seq)
      if (!ev) return
      resumo.empurrar(ev)
      if (seq >= desde) o.aoEvento(ev)
    },
    aoReiniciar() {
      resumo = new ResumoDaConversa()
      desde = 0
      o.aoReiniciar()
    }
  })
  const tique = setInterval(emitirEstado, o.intervaloMs ?? 1000)
  let perguntando = false
  const vivaT = setInterval(() => {
    if (!o.executor || perguntando) return
    perguntando = true
    o.executor('is-active', unidadeDaConversa(o.apelido))
      .then((v) => {
        if (v !== viva) {
          viva = v
          emitirEstado()
        }
      })
      .catch(() => {})
      .finally(() => (perguntando = false))
  }, o.vivaMs ?? 5000)
  return () => {
    clearInterval(tique)
    clearInterval(vivaT)
    pararSeguidor()
  }
}

/** Só para a leitura do cartão por quem já tem o estado (a ficha do projeto, o teste). */
export const perguntaDaConversa = (raiz: string, apelido: string): Pergunta | null => lerPergunta(raiz, apelido, PREFIXO_CONVERSA)
