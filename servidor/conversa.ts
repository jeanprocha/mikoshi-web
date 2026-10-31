// A Conversa na web (E2 e §11 de docs/CONVERSA-NA-WEB.md): Claude Code puro, um processo por CHAVE na VPS (`systemd --user`,
// unidade `mikoshi-conversa@<chave>`, ponte `mikoshi/ponte/conversa-projeto.mjs`). A chave diz o tipo: `principal` é a sessão
// principal (uma só, que o painel da home e do projeto mostra, com a etiqueta de contexto em cada mensagem); `ca-<slug>` é a
// sessão da atividade (nasce com ela, roda na pasta do projeto dela); um chave de projeto é a conversa por projeto de
// 30/10 (a tela não a abre mais, mas a ponte ainda a serve). Este módulo é o lado do servidor: lê o que a ponte grava e
// escreve o que ela lê.
//
// Os arquivos (raiz = `MIKOSHI_RAIZ` ou HOME; o mesmo `caminhos()` da Arquiteta; `<a>` é a chave):
//   sessoes/cp-<a>.jsonl            os eventos `{em, ator, event, …}` — SEM evento `atividade`: aqui não há Segmentador
//   sessoes/cp-<a>.pergunta.json    o cartão aberto (natureza `permissao` ou `pergunta`)
//   sessoes/cp-<a>.resposta.json    a resposta do Jean `{id, texto, aprovado}` (a ponte apaga ao consumir)
//   sessoes/cp-<a>.interromper      sentinela: existir corta o turno
//   conversas/<a>/entrada.jsonl     a FILA: uma linha `{em, texto, contexto?}` por mensagem do Jean (append de uma linha)
//   conversas/<a>/sessao.json       `{sessionId, modelo, model, criadaEm, retomadaEm}`; apagar = "nova conversa"
//   conversas/<a>/modelo.json       `{modelo}`: vale no próximo início do processo
//   conversas/<a>/permissoes.json   `{lembradas: string[]}` (só leitura aqui)
//   conversas/<a>/historico/        os jsonl das conversas anteriores (a "nova conversa" move o atual para cá)
//
// O processo é do systemd, e `systemctl` é INJETÁVEL (`ExecutorSystemd`): o teste e o PC do dev não têm a unidade. Sem o
// executor, o que precisa subir, parar ou reiniciar a unidade responde 503 com a mensagem; o que só grava arquivo grava.

import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { custoDoUso } from '../compartilhado/linhas.ts'
import type { ContextoDaConversa, EstadoDaConversa, ModeloDaConversa, Pergunta, TipoDaConversa } from '../compartilhado/tipos.ts'
import { apelidoValido } from './atividades.ts'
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
 * `systemctl --user <acao> mikoshi-conversa@<chave>`. Devolve `true` quando o comando saiu 0 — para `is-active`, isso
 * é "a unidade está de pé". Injetável: o teste e o PC do dev passam um dublê; na VPS vale `systemctlDeVerdade`.
 */
export type ExecutorSystemd = (acao: AcaoSystemd, unidade: string) => Promise<boolean>

export const unidadeDaConversa = (chave: string) => `mikoshi-conversa@${chave}`

export const systemctlDeVerdade: ExecutorSystemd = (acao, unidade) =>
  new Promise((ok) => execFile('systemctl', ['--user', acao, unidade], { timeout: 20_000 }, (erro) => ok(!erro)))

/** O executor padrão do servidor: o systemctl de verdade só onde ele existe (a VPS); fora dela, nenhum. */
export const systemctlPadrao = (): ExecutorSystemd | null => (process.platform === 'linux' ? systemctlDeVerdade : null)

export type Recusa = { ok: false; status: 400 | 404 | 409 | 503; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

const SEM_SYSTEMD = 'Este servidor não consegue subir a Conversa: não há systemd --user aqui (fora da VPS). Na VPS a unidade mikoshi-conversa@<chave> sobe sozinha.'

export function arquivosDaConversa(raiz: string, chave: string) {
  const sessoes = caminhos(raiz).sessoes
  // O nome dos arquivos em `sessoes/` leva o prefixo `cp-`; a pasta em `conversas/` é a chave nua.
  const nome = `${PREFIXO_CONVERSA}${chave}`
  const base = join(raiz, 'mikoshi-ponte', 'conversas', chave)
  return {
    chave: nome,
    base,
    jsonl: join(sessoes, `${nome}.jsonl`),
    pergunta: join(sessoes, `${nome}.pergunta.json`),
    resposta: join(sessoes, `${nome}.resposta.json`),
    interromper: join(sessoes, `${nome}.interromper`),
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
export function lerSessao(raiz: string, chave: string): SessaoDaConversa | null {
  const s = lerJson<Record<string, unknown>>(arquivosDaConversa(raiz, chave).sessao)
  if (!s || typeof s !== 'object') return null
  const texto = (v: unknown) => (typeof v === 'string' && v ? v : null)
  return { sessionId: texto(s.sessionId), modelo: modeloValido(s.modelo) ? s.modelo : null, model: texto(s.model), criadaEm: texto(s.criadaEm), retomadaEm: texto(s.retomadaEm) }
}

/** O modelo escolhido (`modelo.json`), senão o da sessão, senão o padrão: é o que o seletor da caixa mostra. */
export function modeloEscolhido(raiz: string, chave: string, sessao = lerSessao(raiz, chave)): ModeloDaConversa {
  const m = lerJson<{ modelo?: unknown }>(arquivosDaConversa(raiz, chave).modelo)?.modelo
  return modeloValido(m) ? m : (sessao?.modelo ?? MODELO_PADRAO)
}

const projetoExiste = (raiz: string, apelido: string) => apelidoValido(apelido) && lerProjetos(raiz).some((p) => p.apelido === apelido)

/** A chave de uma conversa: o que a unidade e os arquivos levam (`principal`, `ca-<slug>`, um apelido). O mesmo teto da ponte. */
export const CHAVE_RE = /^[a-z0-9][a-z0-9._-]{0,200}$/
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,159}$/
export const chaveValida = (c: unknown): c is string => typeof c === 'string' && CHAVE_RE.test(c)

/** O tipo pela chave (§11), como `tipoDaChave` na ponte. */
export const tipoDaChave = (chave: string): TipoDaConversa => (chave === 'principal' ? 'principal' : chave.startsWith('ca-') ? 'atividade' : 'projeto')
const slugDaChave = (chave: string) => (chave.startsWith('ca-') ? chave.slice(3) : null)
const pastaDaAtividade = (raiz: string, slug: string) => [join(raiz, 'atividades', slug), join(raiz, 'backlog', slug)].find((p) => existsSync(join(p, 'atividade.json'))) ?? null

/** A conversa existe para esta chave: a principal sempre; a da atividade se a atividade está em `atividades/` ou `backlog/`; a de projeto se o projeto está no registro. */
export function chaveExiste(raiz: string, chave: string): boolean {
  if (!chaveValida(chave)) return false
  const tipo = tipoDaChave(chave)
  if (tipo === 'principal') return true
  if (tipo === 'atividade') {
    const slug = slugDaChave(chave) ?? ''
    return SLUG_RE.test(slug) && pastaDaAtividade(raiz, slug) !== null
  }
  return projetoExiste(raiz, chave)
}

/** O projeto de uma conversa: o da chave, o da atividade (`atividade.json`), ou `null` na principal. */
export function apelidoDaChave(raiz: string, chave: string): string | null {
  const tipo = tipoDaChave(chave)
  if (tipo === 'principal') return null
  if (tipo === 'projeto') return chave
  const pasta = pastaDaAtividade(raiz, slugDaChave(chave) ?? '')
  const a = pasta ? lerJson<{ apelido?: unknown }>(join(pasta, 'atividade.json')) : null
  return typeof a?.apelido === 'string' && a.apelido ? a.apelido : null
}

/** O cartão aberto da conversa (`cp-<chave>.pergunta.json`), como `lerPergunta` da Arquiteta, mas pela chave. */
function lerCartao(raiz: string, chave: string): Pergunta | null {
  if (!chaveValida(chave)) return null
  const p = lerJson<Pergunta>(arquivosDaConversa(raiz, chave).pergunta)
  if (!p || typeof p.id !== 'string' || typeof p.texto !== 'string') return null
  return p
}

/**
 * A etiqueta de contexto que vem com a mensagem (§11 R2). Ausente → `null`; presente, só nas três formas e com valores válidos
 * — torta, `undefined` (a mensagem é recusada: a ponte não deve ler etiqueta que a web não garantiu).
 */
export function contextoValido(c: unknown): ContextoDaConversa | null | undefined {
  if (c === undefined || c === null) return null
  if (typeof c !== 'object') return undefined
  const o = c as Record<string, unknown>
  if (o.tela === 'home') return { tela: 'home' }
  if (o.tela === 'projeto') return apelidoValido(String(o.apelido ?? '')) ? { tela: 'projeto', apelido: o.apelido as string } : undefined
  if (o.tela === 'atividade') return typeof o.slug === 'string' && SLUG_RE.test(o.slug) ? { tela: 'atividade', slug: o.slug } : undefined
  return undefined
}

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
export function eventosDaConversa(raiz: string, chave: string): Evento[] {
  const arquivo = arquivosDaConversa(raiz, chave).jsonl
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

function resumoDoArquivo(raiz: string, chave: string): ResumoDaConversa {
  const r = new ResumoDaConversa()
  for (const ev of eventosDaConversa(raiz, chave)) r.empurrar(ev)
  return r
}

export type PaginaDaConversa = { eventos: Evento[]; /** O `seq` por onde continuar; `null` quando a página chegou ao fim. */ proximo: number | null; total: number; /** Não há mais eventos depois desta página. */ fim: boolean }

/** A página de eventos a partir de `desde`, a mesma forma do histórico da atividade (`lerHistorico`), mais o `fim`. `null` para projeto desconhecido. */
export function historicoDaConversa(raiz: string, chave: string, desde = 0, limite = 500): PaginaDaConversa | null {
  if (!chaveExiste(raiz, chave)) return null
  const todos = eventosDaConversa(raiz, chave)
  const depois = todos.filter((e) => e.seq >= desde)
  const pagina = depois.slice(0, Math.max(1, Math.min(limite, 2000)))
  const ultimo = pagina[pagina.length - 1]
  const fim = depois.length <= pagina.length
  return { eventos: pagina, proximo: !fim && ultimo ? ultimo.seq + 1 : null, total: todos.length, fim }
}

// ------------------------------------------------------------------ o estado

/** O estado a partir de um resumo já montado (o SSE o mantém vivo) e da vida da unidade já perguntada. */
export function montarEstado(raiz: string, chave: string, resumo: ResumoDaConversa, viva: boolean | null, agora = Date.now()): EstadoDaConversa {
  const arq = arquivosDaConversa(raiz, chave)
  const sessao = lerSessao(raiz, chave)
  const lembradas = lerJson<{ lembradas?: unknown }>(arq.permissoes)?.lembradas
  return {
    chave,
    tipo: tipoDaChave(chave),
    apelido: apelidoDaChave(raiz, chave),
    slug: slugDaChave(chave),
    viva,
    sessionId: sessao?.sessionId ?? null,
    modelo: modeloEscolhido(raiz, chave, sessao),
    modeloEmUso: sessao?.model ?? null,
    criadaEm: sessao?.criadaEm ?? null,
    retomadaEm: sessao?.retomadaEm ?? null,
    turnoEmCurso: resumo.turnoEmCurso,
    custoHojeUsd: resumo.custoHojeUsd(agora),
    custoTotalUsd: resumo.custoTotalUsd,
    perguntaAberta: lerCartao(raiz, chave),
    ultimaMensagemEm: resumo.ultimaMensagemEm,
    ultimoEventoEm: resumo.ultimoEventoEm,
    lembradas: Array.isArray(lembradas) ? lembradas.length : 0,
    eventos: resumo.eventos
  }
}

const estaViva = async (executor: ExecutorSystemd | null, chave: string): Promise<boolean | null> => (executor ? executor('is-active', unidadeDaConversa(chave)) : null)

/** `GET /api/conversas/<chave>`. `null` para chave desconhecida. */
export async function estadoDaConversa(raiz: string, chave: string, executor: ExecutorSystemd | null, agora = Date.now()): Promise<EstadoDaConversa | null> {
  if (!chaveExiste(raiz, chave)) return null
  return montarEstado(raiz, chave, resumoDoArquivo(raiz, chave), await estaViva(executor, chave), agora)
}

// ------------------------------------------------------------------ as escritas

export type ResultadoMensagem = { ok: true; entrega: 'gravado'; /** A unidade não estava de pé e foi subida agora. */ subiu: boolean } | Recusa

/** `POST /api/conversas/<chave>/mensagem` `{texto, contexto?}`: a linha na fila (com a etiqueta de contexto, §11 R2) e, se a unidade não está de pé, o `start`. */
export async function enviarMensagem(raiz: string, chave: string, corpo: unknown, executor: ExecutorSystemd | null, agora = () => new Date()): Promise<ResultadoMensagem> {
  const cru = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).texto : undefined
  if (typeof cru !== 'string' || !cru.trim()) return recusa(400, 'mensagem-invalida', 'Escreva a mensagem.')
  if (cru.length > LIMITE_MENSAGEM) return recusa(400, 'mensagem-invalida', `A mensagem vai até ${LIMITE_MENSAGEM} caracteres.`)
  const contexto = contextoValido(corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).contexto : undefined)
  if (contexto === undefined) return recusa(400, 'contexto-invalido', 'A etiqueta de contexto é {tela: "home"}, {tela: "projeto", apelido} ou {tela: "atividade", slug}.')
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Conversa não encontrada: a chave não é a principal, uma atividade nem um projeto do registro.')
  // Sem quem suba a unidade, a mensagem ficaria na fila sem ninguém para lê-la: recusa ANTES de gravar.
  if (!executor) return recusa(503, 'sem-systemd', SEM_SYSTEMD)
  const unidade = unidadeDaConversa(chave)
  const arq = arquivosDaConversa(raiz, chave)
  mkdirSync(arq.base, { recursive: true })
  // Uma linha por mensagem, num append só: a ponte lê por `\n` e nunca vê a linha pela metade (`lerEntrada`).
  appendFileSync(arq.entrada, JSON.stringify({ em: agora().toISOString(), texto: cru.trim(), ...(contexto ? { contexto } : {}) }) + '\n', 'utf8')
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
export function responderNaConversa(raiz: string, chave: string, corpo: unknown): ResultadoResposta {
  if (!corpo || typeof corpo !== 'object') return recusa(400, 'pedido-invalido', 'Pedido inválido.')
  const p = corpo as Record<string, unknown>
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Conversa não encontrada: a chave não é a principal, uma atividade nem um projeto do registro.')
  const pergunta = lerCartao(raiz, chave)
  if (!pergunta) return recusa(409, 'sem-pergunta', 'A Conversa não está esperando resposta. Talvez o cartão já tenha sido respondido, ou o tempo dele acabou.')
  if (typeof p.perguntaId !== 'string' || p.perguntaId !== pergunta.id) return recusa(409, 'pergunta-mudou', 'Este cartão já não é o que está aberto. A tela vai se atualizar com o atual.')
  const v = textoDaPergunta(pergunta.opcoes, p.opcao, p.texto)
  if (!v.ok) return recusa(400, 'resposta-invalida', v.mensagem)
  const opcao = typeof p.opcao === 'string' && p.opcao ? p.opcao : null
  const texto = pergunta.natureza === 'permissao' && opcao ? opcao : v.texto
  const arq = arquivosDaConversa(raiz, chave)
  if (existsSync(arq.resposta)) return recusa(409, 'resposta-pendente', 'Já há uma resposta esperando a Conversa ler. Espere alguns segundos.')
  const gravado = { id: pergunta.id, texto, aprovado: /^permitir/i.test(opcao ?? texto) }
  gravarResposta(arq.resposta, gravado)
  return { ok: true, gravado }
}

/** `POST …/conversa/parar`: o sentinela que corta o turno (`interrupt()` na ponte). Sem turno em curso, não faz mal: a ponte apaga ao abrir. */
export function pararConversa(raiz: string, chave: string): { ok: true } | Recusa {
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Conversa não encontrada: a chave não é a principal, uma atividade nem um projeto do registro.')
  const arq = arquivosDaConversa(raiz, chave)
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
export async function novaConversa(raiz: string, chave: string, executor: ExecutorSystemd | null, agora = () => new Date()): Promise<ResultadoNova> {
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Conversa não encontrada: a chave não é a principal, uma atividade nem um projeto do registro.')
  if (!executor) return recusa(503, 'sem-systemd', SEM_SYSTEMD)
  const unidade = unidadeDaConversa(chave)
  const arq = arquivosDaConversa(raiz, chave)
  const anterior = lerSessao(raiz, chave)?.sessionId ?? null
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
export async function trocarModelo(raiz: string, chave: string, corpo: unknown, executor: ExecutorSystemd | null): Promise<ResultadoModelo> {
  const modelo = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).modelo : undefined
  if (!modeloValido(modelo)) return recusa(400, 'modelo-invalido', `O modelo é um de: ${MODELOS_DA_CONVERSA.join(', ')}.`)
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Conversa não encontrada: a chave não é a principal, uma atividade nem um projeto do registro.')
  gravarJson(arquivosDaConversa(raiz, chave).modelo, { modelo })
  // Sem executor não dá para saber se está de pé: o modelo fica gravado e vale no próximo início.
  const viva = await estaViva(executor, chave)
  const reiniciada = viva === true && executor ? await executor('restart', unidadeDaConversa(chave)) : false
  return { ok: true, modelo, reiniciada }
}

// ------------------------------------------------------------------ §11 R4: a conversa da atividade

/** A primeira mensagem da conversa da atividade: o pedido do Jean como entrou, e onde a atividade mora. */
export function primeiraMensagemDaAtividade(o: { slug: string; titulo: string; apelido: string; pedido: string; pasta: string }): string {
  return [
    `A atividade **${o.titulo}** (\`${o.slug}\`, projeto ${o.apelido}) acabou de nascer, e você nasceu com ela. A pasta dela é \`${o.pasta}\`: a Arquiteta vai escrever ali a SPEC, o plano e as fases.`,
    '',
    'O pedido do Jean, como entrou pela "Nova atividade":',
    '',
    o.pedido
      .trim()
      .split('\n')
      .map((l) => `> ${l}`)
      .join('\n'),
    '',
    'Leia o que a pasta já tem e diga, em poucas linhas, o que entendeu do pedido e o que vai acompanhar. Você não conduz a atividade nem responde os cartões da Arquiteta: acompanha, explica e ajuda o Jean a decidir — ele vê a Linha de passos ao lado desta conversa.'
  ].join('\n')
}

/**
 * A conversa da atividade nasce quando a atividade nasce (R4): a primeira mensagem (o pedido e a pasta) vai para a fila de
 * `ca-<slug>` e a unidade sobe. Sem executor (fora da VPS) ou sem a atividade, não faz nada: a atividade nasce do mesmo jeito.
 */
export async function nascerConversaDaAtividade(raiz: string, slug: string, pedido: string, executor: ExecutorSystemd | null, agora = () => new Date()): Promise<{ ok: true; chave: string; subiu: boolean } | { ok: false; motivo: 'sem-systemd' | 'sem-atividade' }> {
  if (!executor) return { ok: false, motivo: 'sem-systemd' }
  const pasta = pastaDaAtividade(raiz, slug)
  const a = pasta ? lerJson<{ titulo?: unknown; apelido?: unknown }>(join(pasta, 'atividade.json')) : null
  if (!pasta || !a) return { ok: false, motivo: 'sem-atividade' }
  const chave = `ca-${slug}`
  const arq = arquivosDaConversa(raiz, chave)
  mkdirSync(arq.base, { recursive: true })
  const texto = primeiraMensagemDaAtividade({ slug, titulo: typeof a.titulo === 'string' && a.titulo ? a.titulo : slug, apelido: typeof a.apelido === 'string' ? a.apelido : '', pedido, pasta })
  appendFileSync(arq.entrada, JSON.stringify({ em: agora().toISOString(), texto, contexto: { tela: 'atividade', slug } }) + '\n', 'utf8')
  const subiu = await executor('start', unidadeDaConversa(chave))
  return { ok: true, chave, subiu }
}

/**
 * A varredura (R4: "parada quando a atividade fecha"): para a unidade de cada conversa `ca-<slug>` cuja atividade já está no
 * backlog. Uma mensagem nova do Jean a sobe de novo (`enviarMensagem`), então parar é só não gastar. Devolve as chaves paradas.
 */
export async function varrerConversasDeAtividades(raiz: string, executor: ExecutorSystemd | null): Promise<string[]> {
  if (!executor) return []
  const pasta = join(raiz, 'mikoshi-ponte', 'conversas')
  if (!existsSync(pasta)) return []
  const paradas: string[] = []
  for (const nome of readdirSync(pasta)) {
    if (!nome.startsWith('ca-')) continue
    const slug = nome.slice(3)
    if (existsSync(join(raiz, 'atividades', slug, 'atividade.json')) || !existsSync(join(raiz, 'backlog', slug, 'atividade.json'))) continue
    const unidade = unidadeDaConversa(nome)
    if (!(await executor('is-active', unidade))) continue
    if (await executor('stop', unidade)) paradas.push(nome)
  }
  return paradas
}

// ------------------------------------------------------------------ o fluxo (SSE)

export type OpcoesFluxo = {
  raiz: string
  chave: string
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
  const arq = arquivosDaConversa(o.raiz, o.chave)
  const agora = o.agora ?? Date.now
  let resumo = new ResumoDaConversa()
  let viva = o.estadoInicial.viva
  let marca = JSON.stringify(o.estadoInicial)
  let desde = o.desde

  const emitirEstado = () => {
    const estado = montarEstado(o.raiz, o.chave, resumo, viva, agora())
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
    o.executor('is-active', unidadeDaConversa(o.chave))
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

/** Só para a leitura do cartão por quem já tem o estado (o teste). */
export const perguntaDaConversa = (raiz: string, chave: string): Pergunta | null => lerCartao(raiz, chave)
