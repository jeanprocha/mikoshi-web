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
//   conversas/<a>/entrada.jsonl     a FILA: uma linha `{em, texto, contexto?, origem?}` por mensagem do Jean ou aviso do acompanhamento
//   conversas/<a>/sessao.json       `{sessionId, modelo, model, criadaEm, retomadaEm}`; apagar = "nova conversa"
//   conversas/<a>/modelo.json       `{modelo}`: vale no próximo início do processo
//   conversas/<a>/permissoes.json   `{lembradas: string[]}` (só leitura aqui)
//   conversas/<a>/historico/        os jsonl das conversas anteriores (a "nova conversa" move o atual para cá)
//
// O processo é do systemd, e `systemctl` é INJETÁVEL (`ExecutorSystemd`): o teste e o PC do dev não têm a unidade. Sem o
// executor, o que precisa subir, parar ou reiniciar a unidade responde 503 com a mensagem; o que só grava arquivo grava.

import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { custoDoUso } from '../compartilhado/linhas.ts'
import type { ChatPrincipal, ContextoDaConversa, EstadoDaConversa, ModeloDaConversa, Pergunta, TipoDaConversa } from '../compartilhado/tipos.ts'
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
/** O chat que nasce com a atividade (`nascerConversaDaAtividade`). */
export const MODELO_DA_ATIVIDADE: ModeloDaConversa = 'opus'

export type AcaoSystemd = 'start' | 'stop' | 'restart' | 'is-active'
/**
 * `systemctl --user <acao> mikoshi-conversa@<chave>`. Devolve `true` quando o comando saiu 0 — para `is-active`, isso
 * é "a unidade está de pé". Injetável: o teste e o PC do dev passam um dublê; na VPS vale `systemctlDeVerdade`.
 */
export type ExecutorSystemd = (acao: AcaoSystemd, unidade: string) => Promise<boolean>

export const unidadeDaConversa = (chave: string) => `mikoshi-conversa@${chave}`

export const systemctlDeVerdade: ExecutorSystemd = (acao, unidade) =>
  new Promise((ok) => execFile('systemctl', ['--user', acao, unidade], { timeout: 20_000 }, (erro) => ok(!erro)))

/**
 * Onde o `conversa.sh instalar` da ponte deixa o modelo da unidade. É ele, e não "ser Linux", que diz que esta máquina sobe a
 * Conversa: desde 07/11 o dev também roda em Linux, sem a unidade, e lá o `systemctl` de verdade só falharia em silêncio em vez
 * de a tela dizer "fora da VPS".
 */
export const modeloDaUnidadeDaConversa = (home = process.env.HOME ?? '', configXdg = process.env.XDG_CONFIG_HOME) =>
  join(configXdg || join(home, '.config'), 'systemd', 'user', 'mikoshi-conversa@.service')

/** O executor padrão do servidor: o systemctl de verdade só onde a unidade da Conversa está instalada (a VPS); fora dela, nenhum. */
export const systemctlPadrao = (modelo = modeloDaUnidadeDaConversa()): ExecutorSystemd | null =>
  process.platform === 'linux' && existsSync(modelo) ? systemctlDeVerdade : null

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
/** 31/10: o chat principal tem abas — `principal` e `principal-<id>` são todas a sessão principal (como `tipoDaChave` na ponte). */
export const PRINCIPAL_RE = /^principal(?:-[a-z0-9]{1,20})?$/
export const tipoDaChave = (chave: string): TipoDaConversa => (PRINCIPAL_RE.test(chave) ? 'principal' : chave.startsWith('ca-') ? 'atividade' : 'projeto')
const slugDaChave = (chave: string) => (chave.startsWith('ca-') ? chave.slice(3) : null)
const pastaDaAtividade = (raiz: string, slug: string) => [join(raiz, 'atividades', slug), join(raiz, 'backlog', slug)].find((p) => existsSync(join(p, 'atividade.json'))) ?? null

/** A conversa existe para esta chave: a principal sempre; a da atividade se a atividade está em `atividades/` ou `backlog/`; a de projeto se o projeto está no registro. */
export function chaveExiste(raiz: string, chave: string): boolean {
  if (!chaveValida(chave)) return false
  const tipo = tipoDaChave(chave)
  // A primeira aba sempre existe; as outras, se o "+" as criou (a pasta delas).
  if (tipo === 'principal') return chave === 'principal' || existsSync(arquivosDaConversa(raiz, chave).base)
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
        // O aviso do acompanhamento passa pela fila como se fosse do Jean, mas não é ele falando.
        if (ev.ator === 'jean' && !ev.origem && typeof ev.em === 'string') this.ultimaMensagemEm = ev.em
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

/** A resposta do chat (`texto`) chega inteira à tela: é o que o Jean copia (um pedido passa de 8 mil caracteres). Saída de ferramenta continua cortada. */
const CAMPOS_INTEIROS = ["texto"] as const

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
    const ev = parsearLinha(linha, seq, { inteiros: CAMPOS_INTEIROS })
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

// ------------------------------------------------------------------ anexos (31/10)
// O Jean cola um print ou um texto, ou escolhe um arquivo, na caixa da conversa. O navegador manda o arquivo CRU para
// `POST /api/conversas/<chave>/anexos?nome=…` (o tipo vai no content-type), a web o guarda em `conversas/<chave>/anexos/` e
// devolve o id (o nome do arquivo guardado); a mensagem leva os ids. A ponte lê dali (`conteudoDaMensagem`).

/** Os tipos aceitos, pela extensão guardada. Nada executável, nada de SVG (serviria script de volta ao navegador). */
export const TIPO_DO_ANEXO: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv', pdf: 'application/pdf' }
const EXTENSAO_DO_TIPO: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'text/plain': 'txt', 'text/markdown': 'md', 'application/json': 'json', 'text/csv': 'csv', 'application/pdf': 'pdf' }
export const LIMITE_ANEXO = 10 * 1024 * 1024
export const MAX_ANEXOS_POR_MENSAGEM = 8
const ID_DO_ANEXO_RE = /^[a-z0-9]{6,14}-[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(?:png|jpg|gif|webp|txt|md|json|csv|pdf)$/

export const pastaDosAnexos = (raiz: string, chave: string) => join(arquivosDaConversa(raiz, chave).base, 'anexos')

/** O tipo de um anexo guardado, pelo nome do arquivo; `null` se o nome não é de um anexo nosso. */
export function tipoDoAnexo(arquivo: string): string | null {
  if (!ID_DO_ANEXO_RE.test(arquivo)) return null
  return TIPO_DO_ANEXO[arquivo.slice(arquivo.lastIndexOf('.') + 1)] ?? null
}

/** O arquivo bate com o que o tipo diz (a assinatura da imagem e do PDF; o texto não pode ter byte nulo). */
function conteudoCondiz(tipo: string, d: Buffer): boolean {
  if (d.length === 0) return false
  switch (tipo) {
    case 'image/png': return d.length > 8 && d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47
    case 'image/jpeg': return d.length > 3 && d[0] === 0xff && d[1] === 0xd8
    case 'image/gif': return d.length > 6 && d.subarray(0, 4).toString('latin1') === 'GIF8'
    case 'image/webp': return d.length > 12 && d.subarray(0, 4).toString('latin1') === 'RIFF' && d.subarray(8, 12).toString('latin1') === 'WEBP'
    case 'application/pdf': return d.subarray(0, 5).toString('latin1') === '%PDF-'
    default: return !d.includes(0)
  }
}

/** `nome=` do envio, só com o que cabe num nome de arquivo; sem nome, `anexo`. A extensão é a do TIPO, nunca a do nome. */
function nomeSeguro(nome: string, extensao: string): string {
  const limpo = (nome.split(/[\\/]/).pop() ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '').slice(0, 60)
  return `${limpo || 'anexo'}.${extensao}`
}

export type AnexoGuardado = { id: string; nome: string; tipo: string; tamanho: number }

/** `POST …/anexos`: guarda o arquivo cru. `tipo` é o content-type do envio (sem parâmetros). */
export function guardarAnexo(raiz: string, chave: string, nome: string, tipo: string, dados: Buffer, agora = Date.now(), sorteio = () => Math.random().toString(36).slice(2, 6)): { ok: true; anexo: AnexoGuardado } | Recusa {
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Conversa não encontrada: a chave não é a principal, uma atividade nem um projeto do registro.')
  const extensao = EXTENSAO_DO_TIPO[tipo.toLowerCase()]
  if (!extensao) return recusa(400, 'anexo-tipo-recusado', 'Aceito imagem (png, jpg, gif, webp), texto (txt, md, json, csv) e pdf.')
  if (dados.length > LIMITE_ANEXO) return recusa(400, 'anexo-grande', `O anexo vai até ${LIMITE_ANEXO / 1024 / 1024} MB.`)
  if (!conteudoCondiz(tipo.toLowerCase(), dados)) return recusa(400, 'anexo-invalido', 'O conteúdo não é do tipo que o envio diz.')
  const final = nomeSeguro(nome, extensao)
  const id = `${agora.toString(36)}${sorteio().replace(/[^a-z0-9]/g, '0').padEnd(3, '0')}-${final}`
  mkdirSync(pastaDosAnexos(raiz, chave), { recursive: true })
  writeFileSync(join(pastaDosAnexos(raiz, chave), id), dados)
  return { ok: true, anexo: { id, nome: final, tipo: TIPO_DO_ANEXO[extensao] ?? tipo, tamanho: dados.length } }
}

/** `GET …/anexos/<id>`: o arquivo guardado, para a tela mostrar a miniatura e abrir o anexo. `null` se não existe. */
export function lerAnexo(raiz: string, chave: string, id: string): { dados: Buffer; tipo: string } | null {
  const tipo = tipoDoAnexo(id)
  if (!tipo || !chaveExiste(raiz, chave)) return null
  const caminho = join(pastaDosAnexos(raiz, chave), id)
  try {
    return existsSync(caminho) ? { dados: readFileSync(caminho), tipo } : null
  } catch {
    return null
  }
}

/** Os ids da mensagem viram as entradas `{nome, tipo, tamanho, arquivo}` da fila; `null` se algum não existe ou é repetido. */
function anexosDaMensagem(raiz: string, chave: string, ids: unknown): { nome: string; tipo: string; tamanho: number; arquivo: string }[] | null {
  if (ids === undefined || ids === null) return []
  if (!Array.isArray(ids) || ids.length > MAX_ANEXOS_POR_MENSAGEM || new Set(ids).size !== ids.length) return null
  const saida: { nome: string; tipo: string; tamanho: number; arquivo: string }[] = []
  for (const id of ids) {
    const tipo = typeof id === 'string' ? tipoDoAnexo(id) : null
    if (!tipo || typeof id !== 'string') return null
    const caminho = join(pastaDosAnexos(raiz, chave), id)
    if (!existsSync(caminho)) return null
    saida.push({ nome: id.replace(/^[a-z0-9]+-/, ''), tipo, tamanho: statSync(caminho).size, arquivo: id })
  }
  return saida
}

// ------------------------------------------------------------------ 31/10: as abas do chat principal
// Cada aba é uma sessão do Claude Code (unidade `mikoshi-conversa@<chave>`, a fila e o transcrito dela), todas do tipo principal.
// A lista mora na VPS, para ser a mesma em qualquer dispositivo: as pastas `conversas/principal*` e, em cada uma, um `chat.json`
// com a data, o título dado e se foi fechada. Fechar não apaga nada: a unidade para e a aba some da lista.

export const MAX_CHATS_PRINCIPAIS = 8
const TETO_DO_TITULO = 40

type MetaDoChat = { criadoEm?: string; titulo?: string; fechado?: boolean; fechadoEm?: string }
const arquivoDoChat = (raiz: string, chave: string) => join(arquivosDaConversa(raiz, chave).base, 'chat.json')

/** O título: o que foi dado, senão o começo da primeira mensagem do Jean (a primeira linha da fila); `null` se ainda não há. */
function tituloDoChat(raiz: string, chave: string, meta: MetaDoChat | null): string | null {
  if (typeof meta?.titulo === 'string' && meta.titulo.trim()) return meta.titulo.trim().slice(0, 80)
  const entrada = arquivosDaConversa(raiz, chave).entrada
  if (!existsSync(entrada)) return null
  try {
    const primeira = readFileSync(entrada, 'utf8').split('\n', 1)[0] ?? ''
    const m = JSON.parse(primeira) as { texto?: unknown; anexos?: unknown }
    const texto = typeof m.texto === 'string' ? m.texto.replace(/\s+/g, ' ').trim() : ''
    if (texto) return texto.length > TETO_DO_TITULO ? `${texto.slice(0, TETO_DO_TITULO).trimEnd()}…` : texto
    return Array.isArray(m.anexos) && m.anexos.length ? 'Anexo' : null
  } catch {
    return null
  }
}

/** As abas abertas, na ordem em que nasceram (a `principal` primeiro); com `todos`, também as fechadas (a lista de chats). */
export function listarChatsPrincipais(raiz: string, todos = false): ChatPrincipal[] {
  const pasta = join(raiz, 'mikoshi-ponte', 'conversas')
  const chaves = new Set(existsSync(pasta) ? readdirSync(pasta).filter((n) => PRINCIPAL_RE.test(n)) : [])
  chaves.add('principal')
  const chats: (ChatPrincipal & { ordem: number })[] = []
  for (const chave of chaves) {
    const meta = lerJson<MetaDoChat>(arquivoDoChat(raiz, chave))
    if (meta?.fechado && !todos) continue
    const criadoEm = typeof meta?.criadoEm === 'string' ? meta.criadoEm : null
    chats.push({
      chave,
      titulo: tituloDoChat(raiz, chave, meta),
      criadoEm,
      esperaVoce: lerCartao(raiz, chave) !== null,
      ...(todos ? { fechado: meta?.fechado === true, fechadoEm: typeof meta?.fechadoEm === 'string' ? meta.fechadoEm : null, renomeado: typeof meta?.titulo === 'string' && meta.titulo.trim() !== '' } : {}),
      ordem: chave === 'principal' ? 0 : Date.parse(criadoEm ?? '') || 1
    })
  }
  return chats.sort((a, b) => a.ordem - b.ordem).map(({ ordem: _o, ...c }) => c)
}

/** `POST /api/chats`: uma aba nova (a pasta e o `chat.json`); a unidade sobe na primeira mensagem, como sempre. */
export function criarChatPrincipal(raiz: string, agora = () => new Date()): { ok: true; chat: ChatPrincipal } | Recusa {
  if (listarChatsPrincipais(raiz).length >= MAX_CHATS_PRINCIPAIS) return recusa(409, 'chats-demais', `Já há ${MAX_CHATS_PRINCIPAIS} chats abertos: feche algum.`)
  const quando = agora()
  let chave = `principal-${quando.getTime().toString(36)}`
  for (let n = 2; existsSync(arquivosDaConversa(raiz, chave).base); n++) chave = `principal-${quando.getTime().toString(36)}${n}`
  mkdirSync(arquivosDaConversa(raiz, chave).base, { recursive: true })
  gravarJson(arquivoDoChat(raiz, chave), { criadoEm: quando.toISOString() })
  return { ok: true, chat: { chave, titulo: null, criadoEm: quando.toISOString(), esperaVoce: false } }
}

/** `POST /api/conversas/<chave>/fechar`: para a unidade e tira a aba da lista. Nada se apaga (a fila, o transcrito e a sessão ficam). */
export async function fecharChatPrincipal(raiz: string, chave: string, executor: ExecutorSystemd | null, agora = () => new Date()): Promise<{ ok: true } | Recusa> {
  if (tipoDaChave(chave) !== 'principal') return recusa(400, 'nao-e-chat', 'Só as abas do chat principal fecham por aqui.')
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Este chat não existe.')
  if (executor) await executor('stop', unidadeDaConversa(chave))
  const meta = lerJson<MetaDoChat>(arquivoDoChat(raiz, chave)) ?? {}
  gravarJson(arquivoDoChat(raiz, chave), { ...meta, fechado: true, fechadoEm: agora().toISOString() })
  return { ok: true }
}

/** `POST …/reabrir`: o chat fechado volta às abas (a sessão continua de onde parou na próxima mensagem). */
export function reabrirChatPrincipal(raiz: string, chave: string): { ok: true } | Recusa {
  if (tipoDaChave(chave) !== 'principal') return recusa(400, 'nao-e-chat', 'Só os chats principais reabrem por aqui.')
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Este chat não existe.')
  const meta = lerJson<MetaDoChat>(arquivoDoChat(raiz, chave)) ?? {}
  if (!meta.fechado) return { ok: true }
  if (listarChatsPrincipais(raiz).length >= MAX_CHATS_PRINCIPAIS) return recusa(409, 'chats-demais', `Já há ${MAX_CHATS_PRINCIPAIS} chats abertos: feche algum.`)
  const { fechado: _f, fechadoEm: _e, ...resto } = meta
  gravarJson(arquivoDoChat(raiz, chave), resto)
  return { ok: true }
}

/** `POST …/renomear {titulo}`: o título que o Jean dá; vazio volta ao da primeira mensagem. */
export function renomearChatPrincipal(raiz: string, chave: string, corpo: unknown): { ok: true; titulo: string | null } | Recusa {
  if (tipoDaChave(chave) !== 'principal') return recusa(400, 'nao-e-chat', 'Só os chats principais se renomeiam por aqui.')
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Este chat não existe.')
  const cru = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).titulo : undefined
  if (cru !== undefined && cru !== null && typeof cru !== 'string') return recusa(400, 'titulo-invalido', 'O título é um texto.')
  const titulo = typeof cru === 'string' ? cru.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
  const meta = lerJson<MetaDoChat>(arquivoDoChat(raiz, chave)) ?? {}
  const { titulo: _t, ...resto } = meta
  mkdirSync(arquivosDaConversa(raiz, chave).base, { recursive: true })
  gravarJson(arquivoDoChat(raiz, chave), titulo ? { ...resto, titulo } : resto)
  return { ok: true, titulo: titulo || tituloDoChat(raiz, chave, resto) }
}

/**
 * `POST …/excluir`: o chat sai da lista de vez — a unidade para e a pasta da conversa e o transcrito vão para a lixeira da ponte
 * (`mikoshi-ponte/lixeira/chats/<chave>-<hora>/`). Não se apaga nada da VPS; a `principal` excluída volta vazia, como chat novo.
 */
export async function excluirChatPrincipal(raiz: string, chave: string, executor: ExecutorSystemd | null, agora = () => new Date()): Promise<{ ok: true; lixeira: string } | Recusa> {
  if (tipoDaChave(chave) !== 'principal') return recusa(400, 'nao-e-chat', 'Só os chats principais se excluem por aqui.')
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Este chat não existe.')
  if (executor) await executor('stop', unidadeDaConversa(chave))
  const arq = arquivosDaConversa(raiz, chave)
  const destino = join(raiz, 'mikoshi-ponte', 'lixeira', 'chats', `${chave}-${agora().toISOString().replace(/[:.]/g, '-')}`)
  mkdirSync(destino, { recursive: true })
  if (existsSync(arq.base)) renameSync(arq.base, join(destino, 'conversa'))
  const sessoes = caminhos(raiz).sessoes
  if (existsSync(sessoes)) for (const nome of readdirSync(sessoes)) if (nome.startsWith(`${arq.chave}.`)) renameSync(join(sessoes, nome), join(destino, nome))
  return { ok: true, lixeira: destino }
}

// ------------------------------------------------------------------ as escritas

export type ResultadoMensagem = { ok: true; entrega: 'gravado'; /** A unidade não estava de pé e foi subida agora. */ subiu: boolean } | Recusa

/** `POST /api/conversas/<chave>/mensagem` `{texto?, contexto?, anexos?}`: a linha na fila (com a etiqueta de contexto, §11 R2, e os anexos) e, se a unidade não está de pé, o `start`. */
export async function enviarMensagem(raiz: string, chave: string, corpo: unknown, executor: ExecutorSystemd | null, agora = () => new Date()): Promise<ResultadoMensagem> {
  const dados = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>) : {}
  const cru = typeof dados.texto === 'string' ? dados.texto : ''
  const temAnexos = Array.isArray(dados.anexos) && dados.anexos.length > 0
  if (dados.texto !== undefined && typeof dados.texto !== 'string') return recusa(400, 'mensagem-invalida', 'Escreva a mensagem.')
  if (!cru.trim() && !temAnexos) return recusa(400, 'mensagem-invalida', 'Escreva a mensagem ou anexe algo.')
  if (cru.length > LIMITE_MENSAGEM) return recusa(400, 'mensagem-invalida', `A mensagem vai até ${LIMITE_MENSAGEM} caracteres.`)
  const contexto = contextoValido(corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).contexto : undefined)
  if (contexto === undefined) return recusa(400, 'contexto-invalido', 'A etiqueta de contexto é {tela: "home"}, {tela: "projeto", apelido} ou {tela: "atividade", slug}.')
  if (!chaveExiste(raiz, chave)) return recusa(404, 'conversa-inexistente', 'Conversa não encontrada: a chave não é a principal, uma atividade nem um projeto do registro.')
  const anexos = anexosDaMensagem(raiz, chave, dados.anexos)
  if (anexos === null) return recusa(400, 'anexo-invalido', `Os anexos são até ${MAX_ANEXOS_POR_MENSAGEM}, cada um enviado antes e sem repetir.`)
  // Sem quem suba a unidade, a mensagem ficaria na fila sem ninguém para lê-la: recusa ANTES de gravar.
  if (!executor) return recusa(503, 'sem-systemd', SEM_SYSTEMD)
  const unidade = unidadeDaConversa(chave)
  const arq = arquivosDaConversa(raiz, chave)
  mkdirSync(arq.base, { recursive: true })
  // O Jean escreveu antes do primeiro aviso: o contexto da atividade entra antes da mensagem dele, numa linha própria.
  const abertura = tirarAbertura(raiz, chave)
  if (abertura) appendFileSync(arq.entrada, JSON.stringify({ em: agora().toISOString(), texto: abertura.texto, contexto: abertura.contexto }) + '\n', 'utf8')
  // Uma linha por mensagem, num append só: a ponte lê por `\n` e nunca vê a linha pela metade (`lerEntrada`).
  appendFileSync(arq.entrada, JSON.stringify({ em: agora().toISOString(), texto: cru.trim(), ...(contexto ? { contexto } : {}), ...(anexos.length ? { anexos } : {}) }) + '\n', 'utf8')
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

/**
 * A primeira mensagem da conversa da atividade: o pedido do Jean como entrou, e onde a atividade mora. 06/11 (lote B da atividade
 * teste): ela não abre turno sozinha — custava US$ 0,21 para o Claude responder "Contexto recebido." Fica guardada em
 * `abertura.json` e vai junto da primeira mensagem de verdade (o primeiro aviso, ou a primeira do Jean).
 */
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
    // 01/11 o chat não narrava a atividade (nascia lendo e resumindo por conta própria; o andamento ficou com a Linha de passos).
    // 02/11 o Jean pediu o acompanhamento por cima: quem dá a deixa é o servidor (servidor/acompanhamento.ts), em avisos; entre
    // um aviso e outro o chat continua quieto.
    'Isto é o contexto da atividade: ele chega junto da primeira mensagem de verdade (um aviso do acompanhamento ou uma mensagem do Jean). Responda a ela, não a este contexto.',
    '',
    // 06/11 (S3 e S5 de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md, repositório mikoshi): quem narra o andamento é o diário da
    // atividade e a Linha de passos; o chat é CONSELHEIRO — acorda para o cartão que espera o Jean, não a cada fase.
    'Daqui em diante você é o CONSELHEIRO do Jean nesta atividade. Quem narra o andamento é a Linha de passos, ao lado, e o diário da atividade (`diario.jsonl` na pasta dela: um fato por linha, já em linguagem do Jean). A Mikoshi manda aqui uma mensagem que começa com "Aviso do acompanhamento" quando há um CARTÃO esperando o Jean (um ok da SPEC, do plano ou do merge, uma pergunta, um comando no servidor). O resto (fases, QA, triagem, erros) fica anotado na conversa e vem junto no próximo aviso. A cada aviso:',
    // 06/11 (segunda atividade teste): cada resposta fez de 4 a 9 leituras, e o que entra na conversa é relido a cada turno seguinte.
    '- leia o que precisar para avaliar de verdade (no ok da SPEC, a SPEC.md; no do plano, o PLAN.md e as fases; numa pergunta, o contexto dela; o diário diz o caminho até ali) e confira o estado real no `atividade.json` antes de afirmar que algo está parado; leia cada arquivo uma vez, inteiro, em vez de pedaços, e não releia o que já leu nesta conversa sem motivo: tudo o que entra aqui é relido a cada resposta;',
    // 02/11: títulos `##` — a tela destaca a seção "Ação recomendada" (compartilhado/cartao.ts, secaoDaAcao).
    // 06/11 (S6): a ação vem PRIMEIRO e em linguagem do Jean; a evidência técnica vai no fim, em "Como conferi", que a tela recolhe.
    '- responda nesta ordem e com estes títulos: `## Ação recomendada` (PRIMEIRO: o que o Jean faz, em uma ou duas frases simples, com o rótulo EXATO do botão que o aviso lista para o cartão aberto; ou mandar um recado à Arquiteta; ou "Nenhuma ação."), `## Mensagem pronta` quando a ação pede texto (num bloco para ele copiar), `## Por quê` (duas a quatro frases simples: o que aconteceu e o que preocupa, SEM caminho de arquivo, número de linha, hash, nome de função ou comando) e, por último, `## Como conferi` (a evidência técnica — arquivos, linhas, comandos, números; a tela a mostra recolhida);',
    // 06/11 (atividade teste, itens 5 e 8): o chat mandou "Aprovar e cole este comentário" com as respostas da PO e dois furos
    // de escopo dentro. A decisão do Jean tem de ficar escrita no lugar certo, e a SPEC que muda volta para ele ver.
    // 06/11, segunda atividade teste: no ok da SPEC o chat chamou de "notas de execução" cinco itens, e três mudavam o que a
    // pessoa vê (a mensagem de sucesso, a linha de uso, a recusa de uma borda). Comportamento é SPEC: a PO reescreve e o Jean vê.
    '- aprovar × devolver, num ok: (1) as perguntas da PO têm opções próprias no cartão (o aviso lista os ids e os rótulos): a resposta vai NELAS — diga qual opção marcar em cada uma —, nunca no comentário; (2) COMPORTAMENTO é tudo o que a pessoa que usa o sistema vê ou faz: uma mensagem, uma saída, uma tela, um caso de borda e o que acontece nele, uma recusa, a linha de ajuda, um critério. Se o que você quer acrescentar é comportamento que a SPEC não diz (ou diz diferente), a ação é "Devolver com comentário", só com esses pontos, para a PO reescrever e o Jean ver a versão nova; no plano, o mesmo para fases que faltam ou sobram; (3) NOTA DE EXECUÇÃO é só o COMO, que não muda nada do que a pessoa vê (onde fica no código, como calcular, que teste usar, um import): a ação é "Aprovar" com o comentário curto, que fica escrito na SPEC ou no plano; (4) com os dois, Devolver só com o comportamento — as notas de execução vão no ok do plano; (5) sem nada a acrescentar, "Aprovar" sem comentário;',
    // 06/11, segunda atividade teste: na PERGUNTA o comentário junto da opção faz sentido (o Jean, ao rever) — a PO recebe os dois
    // e decide o resto na SPEC, que ainda vai ser escrita e que ele vê no ok.
    '- numa pergunta (cartão que não é ok): diga qual opção marcar; o texto livre pode ir junto, com o que complementa a resposta (um caso que a pergunta não cobriu, uma preferência), porque a PO recebe os dois e decide na SPEC, que o Jean ainda vai ver no ok;',
    '- na ação não cite o número do cartão nem a hora dele: o Jean vê um cartão por vez;',
    '- você não responde os cartões nem fala com a Arquiteta: quem age é o Jean.',
    '',
    'Fora dos avisos, a conversa é para o que o Jean pedir: questionar, verificar, investigar. Você não conduz a atividade.'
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
  // 06/11 (segunda atividade teste): o chat da atividade custou US$ 5,70 contra 9,51 da atividade inteira, em Opus. Ele lê o
  // cartão e recomenda; nascia em Sonnet. 11/11 (decisão do Jean: "modelo e custo não importam, importa o tempo com a mesma
  // qualidade"): nasce em Opus 5.5, como o do projeto. O seletor da caixa troca (`modelo.json` é o mesmo que o seletor grava).
  if (!existsSync(arq.modelo)) gravarJson(arq.modelo, { modelo: MODELO_DA_ATIVIDADE })
  const texto = primeiraMensagemDaAtividade({ slug, titulo: typeof a.titulo === 'string' && a.titulo ? a.titulo : slug, apelido: typeof a.apelido === 'string' ? a.apelido : '', pedido, pasta })
  // A unidade não sobe agora: sobe com a primeira mensagem de verdade, que leva este contexto junto (`tirarAbertura`).
  writeFileSync(join(arq.base, ARQUIVO_DA_ABERTURA), JSON.stringify({ em: agora().toISOString(), texto, contexto: { tela: 'atividade', slug } }), 'utf8')
  return { ok: true, chave, subiu: false }
}

export const ARQUIVO_DA_ABERTURA = 'abertura.json'

/**
 * A abertura guardada da conversa da atividade, uma vez só: quem a tira a manda junto da mensagem dela. O arquivo vira
 * `abertura.entregue.json` (fica para conferência).
 */
export function tirarAbertura(raiz: string, chave: string): { texto: string; contexto: unknown } | null {
  const base = arquivosDaConversa(raiz, chave).base
  const arq = join(base, ARQUIVO_DA_ABERTURA)
  const a = lerJson<{ texto?: unknown; contexto?: unknown }>(arq)
  if (!a || typeof a.texto !== 'string') return null
  try {
    renameSync(arq, join(base, 'abertura.entregue.json'))
  } catch {
    return null
  }
  return { texto: a.texto, contexto: a.contexto ?? null }
}

/** A fila tem linha que a ponte ainda não leu (o `entrada.offset` dela atrás do tamanho de `entrada.jsonl`). */
function filaPorLer(raiz: string, chave: string): boolean {
  const arq = arquivosDaConversa(raiz, chave)
  try {
    const tamanho = statSync(arq.entrada).size
    const offset = Number(lerJson<{ offset?: unknown }>(join(arq.base, 'entrada.offset'))?.offset) || 0
    return offset < tamanho
  } catch {
    return false
  }
}

/**
 * A varredura (R4: "parada quando a atividade fecha"): para a unidade de cada conversa `ca-<slug>` cuja atividade já está no
 * backlog. Uma mensagem nova do Jean a sobe de novo (`enviarMensagem`), então parar é só não gastar. Devolve as chaves paradas.
 */
export async function varrerConversasDeAtividades(raiz: string, executor: ExecutorSystemd | null, manter: (chave: string) => boolean = () => false): Promise<string[]> {
  if (!executor) return []
  const pasta = join(raiz, 'mikoshi-ponte', 'conversas')
  if (!existsSync(pasta)) return []
  const paradas: string[] = []
  for (const nome of readdirSync(pasta)) {
    if (!nome.startsWith('ca-')) continue
    const slug = nome.slice(3)
    if (existsSync(join(raiz, 'atividades', slug, 'atividade.json')) || !existsSync(join(raiz, 'backlog', slug, 'atividade.json'))) continue
    // 02/11: o aviso da conclusão ainda não saiu (`manter`: o acompanhamento), está na fila sem ser lido ou o Claude ainda o
    // responde — parar agora o cortaria. O tique seguinte da varredura para.
    if (manter(nome) || filaPorLer(raiz, nome) || resumoDoArquivo(raiz, nome).turnoEmCurso) continue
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
      const ev = parsearLinha(linha, seq, { inteiros: CAMPOS_INTEIROS })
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
