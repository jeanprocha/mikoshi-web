// O executor remoto: nos projetos com `"executor": "<nome>"` no projetos.json, a sessão da Arquiteta roda em outra máquina
// (um notebook atrás de NAT, dentro de uma instância isolada) em vez de num tmux desta VPS.
//
// A web NUNCA fala com essa máquina. O contrato é só de arquivos, sob `<raiz>/mikoshi-ponte/executores/`, que o executor
// (serviço do notebook, que abre a conexão para cá) lê e espelha com o disco da VPS:
//   <nome>.json              batimento do executor, regravado a cada 10 s: { nome, em, versao, ativas } e, desde a versão 2 (marco 2),
//                            { bloqueadas, teto: { porProjeto, total }, porProjeto: { <apelido>: { ativas, bloqueadas } } }
//   fila/<chave>.json        pedido de lançamento, que a WEB grava: { id, chave, apelido, slug?, modelo, sessao, em, origem }
//   fila/falhas/<chave>.json o pedido que o executor não conseguiu lançar, com `erro`
//   vivas/<chave>.json       sinal de vida da sessão, regravado a cada 10 s: { chave, apelido, slug?, instancia, ponte, em, pedidoId }
// A `<chave>` é `arq-<apelido>` (sessão sem atividade) ou `at-<slug>` (uma atividade; marco 2): ver `servidor/sessao-chave.ts`.
//
// Tudo aqui lê e escreve arquivo local, recebe a `raiz` e o relógio por parâmetro e NUNCA lança: um arquivo ausente, vazio
// ou corrompido vale como "sem sinal". Errar para o lado de "fora do ar" é o seguro (a atividade nova é recusada com uma
// mensagem clara); errar para "no ar" faria o dono esperar uma sessão que ninguém subiu.

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Projeto } from '../compartilhado/tipos.ts'
import { lerProjetos, type Lancar } from './projetos.ts'
import type { ChecarSessao } from './respostas.ts'
import { caminhos } from './config.ts'
import { atividadesAtivas, chaveDaSessao, chaveDoProjeto, executorEfetivo, SLUG_DA_CHAVE } from './sessao-chave.ts'

/** O executor regrava o batimento a cada 10 s; passados 45 s sem ele, está fora do ar (quatro batimentos perdidos). */
export const BATIMENTO_VALIDO_MS = 45_000
/** Pedido na fila há menos que isto conta como "sessão subindo": cobre o intervalo entre gravar o pedido e o primeiro sinal de vida. */
export const FILA_VALIDA_MS = 120_000

export type Relogio = () => number

export type PedidoDeLancamento = { chave: string; apelido: string; /** Só a atividade de projeto com executor (marco 2): `chave` é então `at-<slug>`. */ slug?: string; modelo: string; sessao: string }

export const pastaDosExecutores = (raiz: string) => join(raiz, 'mikoshi-ponte', 'executores')

// Nomes e chaves viram nome de arquivo: nada de `/` nem de coisa que saia da pasta.
const seguro = (t: string) => t.replace(/[^A-Za-z0-9._-]/g, '_')
const arquivoDoBatimento = (raiz: string, nome: string) => join(pastaDosExecutores(raiz), `${seguro(nome)}.json`)
const arquivoDaFila = (raiz: string, chave: string) => join(pastaDosExecutores(raiz), 'fila', `${seguro(chave)}.json`)
const arquivoDaFalha = (raiz: string, chave: string) => join(pastaDosExecutores(raiz), 'fila', 'falhas', `${seguro(chave)}.json`)
const arquivoDaViva = (raiz: string, chave: string) => join(pastaDosExecutores(raiz), 'vivas', `${seguro(chave)}.json`)

function lerObjeto(arquivo: string): Record<string, unknown> | null {
  try {
    const j: unknown = JSON.parse(readFileSync(arquivo, 'utf8'))
    return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Há quantos ms o ISO passou; `null` se não for uma data. Data no futuro (relógios das máquinas diferem) vale como "agora", até o mesmo limite. */
function idadeDe(em: unknown, agora: number): number | null {
  if (typeof em !== 'string') return null
  const t = Date.parse(em)
  return Number.isFinite(t) ? agora - t : null
}

const fresca = (idade: number | null, limite: number) => idade !== null && idade < limite && idade > -limite

/** O nome do executor do projeto, ou `null` (projeto comum, ou projeto que não existe). */
export function executorDoProjeto(raiz: string, apelido: string): string | null {
  return lerProjetos(raiz).find((p) => p.apelido === apelido)?.executor ?? null
}

/** Se o executor deu sinal há pouco, e há quanto tempo foi o último batimento (`null` = nunca, ou ilegível). */
export function situacaoDoExecutor(raiz: string, nome: string, agora: Relogio = Date.now): { noAr: boolean; semBatimentoHaMs: number | null } {
  const idade = idadeDe(lerObjeto(arquivoDoBatimento(raiz, nome))?.em, agora())
  return { noAr: fresca(idade, BATIMENTO_VALIDO_MS), semBatimentoHaMs: idade }
}

export const executorNoAr = (raiz: string, nome: string, agora: Relogio = Date.now) => situacaoDoExecutor(raiz, nome, agora).noAr

/** `em` do pedido que espera na fila (nunca lido por quem o executor ainda não apagou), ou `null`. */
export function pedidoNaFila(raiz: string, chave: string): { id: string; em: string } | null {
  const p = lerObjeto(arquivoDaFila(raiz, chave))
  return p && typeof p.em === 'string' ? { id: typeof p.id === 'string' ? p.id : '', em: p.em } : null
}

/**
 * A sessão remota está viva: o sinal de vida diz `de-pe` e é recente, OU há um pedido de lançamento na fila há menos de
 * 120 s (a sessão está subindo, e sem isto a web acharia a Arquiteta livre e deixaria abrir outra por cima).
 */
export function sessaoRemotaViva(raiz: string, chave: string, agora: Relogio = Date.now): boolean {
  const viva = lerObjeto(arquivoDaViva(raiz, chave))
  if (viva?.ponte === 'de-pe' && fresca(idadeDe(viva.em, agora()), BATIMENTO_VALIDO_MS)) return true
  const fila = pedidoNaFila(raiz, chave)
  return fila !== null && fresca(idadeDe(fila.em, agora()), FILA_VALIDA_MS)
}

/**
 * Grava o pedido de lançamento: temporário + rename, porque o executor lê a fila por polling e não pode ver o arquivo
 * pela metade. Um pedido novo sobrescreve o anterior da mesma chave (só interessa o mais novo). Devolve o `id`.
 */
export function enfileirarLancamento(raiz: string, p: PedidoDeLancamento, agora: Relogio = Date.now): string {
  const arquivo = arquivoDaFila(raiz, p.chave)
  mkdirSync(join(pastaDosExecutores(raiz), 'fila'), { recursive: true })
  const id = `${agora()}-${randomUUID().slice(0, 8)}`
  const temporario = `${arquivo}.web-${process.pid}-${agora()}`
  writeFileSync(temporario, JSON.stringify({ id, chave: p.chave, apelido: p.apelido, ...(p.slug ? { slug: p.slug } : {}), modelo: p.modelo, sessao: p.sessao, em: new Date(agora()).toISOString(), origem: 'web' }) + '\n', 'utf8')
  renameSync(temporario, arquivo)
  return id
}

/** A última falha de lançamento da chave (o executor moveu o pedido para `fila/falhas/`), com a hora dela; `null` se não há. */
export function falhaDeLancamento(raiz: string, chave: string): { erro: string; em: string } | null {
  const arquivo = arquivoDaFalha(raiz, chave)
  const j = lerObjeto(arquivo)
  if (!j) return null
  const erro = typeof j.erro === 'string' && j.erro.trim() ? j.erro.trim() : 'o executor não conseguiu subir a sessão'
  // A hora da falha é a de quando o executor a gravou (o `em` do arquivo é o do pedido, que é mais velho).
  let em: string
  try {
    em = statSync(arquivo).mtime.toISOString()
  } catch {
    em = typeof j.em === 'string' ? j.em : new Date(0).toISOString()
  }
  return { erro, em }
}

/** A mensagem para o dono quando o projeto tem executor e ele está fora do ar; `null` quando o projeto não tem executor ou ele está no ar. */
export function recusaDoExecutor(raiz: string, projeto: Pick<Projeto, 'apelido' | 'executor'>, agora: Relogio = Date.now): string | null {
  if (!projeto.executor) return null
  const s = situacaoDoExecutor(raiz, projeto.executor, agora)
  if (s.noAr) return null
  return `O executor "${projeto.executor}" do projeto ${projeto.apelido} está fora do ar (${s.semBatimentoHaMs === null ? 'nunca deu sinal' : `sem batimento há ${duracao(s.semBatimentoHaMs)}`}). Ligue o executor e tente de novo.`
}

function duracao(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 90) return `${s} s`
  const m = Math.round(s / 60)
  return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`
}

// ------------------------------------------------------------------ o teto de atividades em paralelo

/** O teto que o executor anuncia no batimento. `total: null` = o executor não limita a soma dos projetos. */
export type TetoDoExecutor = { porProjeto: number; total: number | null }

/** Batimento sem `teto` (versão 1, anterior ao marco 2): uma atividade por projeto, que é o comportamento de antes. */
const TETO_DA_VERSAO_1: TetoDoExecutor = { porProjeto: 1, total: null }

const inteiroPositivo = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1

/**
 * Lê `teto` do batimento. Campo ausente, torto ou fora de `>= 1` vale como o da versão 1 para aquele número: errar para o lado do
 * teto menor é o seguro (recusa uma abertura a mais, nunca deixa passar uma a mais que o executor não aguenta). Vale mesmo com o
 * batimento velho: com o executor fora do ar a abertura já é recusada antes, e a tela ainda mostra o último teto conhecido.
 */
export function tetoDoExecutor(raiz: string, nome: string): TetoDoExecutor {
  const t = lerObjeto(arquivoDoBatimento(raiz, nome))?.teto
  if (!t || typeof t !== 'object' || Array.isArray(t)) return TETO_DA_VERSAO_1
  const { porProjeto, total } = t as Record<string, unknown>
  return { porProjeto: inteiroPositivo(porProjeto) ? porProjeto : TETO_DA_VERSAO_1.porProjeto, total: inteiroPositivo(total) ? total : null }
}

/** Quantas atividades ativas (recebida incluída) o projeto tem, quantas as de todos os projetos do mesmo executor, e os tetos. */
export type SituacaoDoParalelo = { vivas: number; teto: number; total: number; tetoTotal: number | null }

/**
 * As `registrada`s que acabaram de ser lançadas: pedido fresco na fila ou sinal de vida em `vivas/at-<slug>.json`. O estado delas só vira
 * ativo quando a Arquiteta da instância chama `assumir_atividade`, e até lá não estariam em `atividadesAtivas`: dois lançamentos
 * seguidos passariam pelo mesmo teto. Pelas mesmas janelas de frescor da sessão remota (`sessaoRemotaViva`).
 */
function registradasLancadas(raiz: string, agora: Relogio): { slug: string; apelido: string }[] {
  const pasta = caminhos(raiz).atividades
  if (!existsSync(pasta)) return []
  const lancadas: { slug: string; apelido: string }[] = []
  for (const nome of readdirSync(pasta)) {
    if (!SLUG_DA_CHAVE.test(nome)) continue
    try {
      const a = JSON.parse(readFileSync(join(pasta, nome, 'atividade.json'), 'utf8')) as { apelido?: unknown; estado?: unknown }
      if (typeof a.apelido === 'string' && a.estado === 'registrada' && sessaoRemotaViva(raiz, `at-${nome}`, agora)) lancadas.push({ slug: nome, apelido: a.apelido })
    } catch {
      // pasta sem atividade.json legível: não é desta conta
    }
  }
  return lancadas
}

export function situacaoDoParalelo(raiz: string, projeto: Pick<Projeto, 'apelido' | 'executor'>, agora: Relogio = Date.now): SituacaoDoParalelo | null {
  if (!projeto.executor) return null
  const doMesmoExecutor = new Set(lerProjetos(raiz).filter((p) => p.executor === projeto.executor).map((p) => p.apelido))
  // Só a pista `instancia` ocupa a instância: a atividade da pista `vps` roda na VPS, uma por vez, e não pode gastar vaga do teto.
  const ativas = [...atividadesAtivas(raiz).filter((a) => a.pista === 'instancia'), ...registradasLancadas(raiz, agora)]
  const teto = tetoDoExecutor(raiz, projeto.executor)
  return {
    vivas: ativas.filter((a) => a.apelido === projeto.apelido).length,
    teto: teto.porProjeto,
    total: ativas.filter((a) => doMesmoExecutor.has(a.apelido)).length,
    tetoTotal: teto.total
  }
}

export type RecusaDeTeto = { codigo: 'teto-do-projeto' | 'teto-do-executor'; mensagem: string }

const atividades = (n: number) => `${n} ${n === 1 ? 'atividade viva' : 'atividades vivas'}`

/**
 * A recusa de uma abertura que passaria do teto, ou `null` se cabe. Roda ANTES de gravar qualquer coisa, e quem chama não pode ter
 * um `await` entre esta conferência e a criação da pasta da atividade (que é o que passa a contar): é o que impede duas aberturas
 * no mesmo instante de passarem as duas pelo mesmo número.
 */
export function recusaDeTeto(raiz: string, projeto: Pick<Projeto, 'apelido' | 'executor'>): RecusaDeTeto | null {
  const s = situacaoDoParalelo(raiz, projeto)
  if (!s) return null
  if (s.vivas >= s.teto) return { codigo: 'teto-do-projeto', mensagem: `O projeto ${projeto.apelido} já tem ${atividades(s.vivas)} e o teto do executor "${projeto.executor}" é ${s.teto} por projeto. Espere uma terminar para abrir outra.` }
  if (s.tetoTotal !== null && s.total >= s.tetoTotal) return { codigo: 'teto-do-executor', mensagem: `O executor "${projeto.executor}" já tem ${atividades(s.total)} (somando os projetos dele) e o teto é ${s.tetoTotal}. Espere uma terminar para abrir outra.` }
  return null
}

/**
 * `checar` por projeto: com executor EFETIVO (o projeto tem e a atividade é da pista `instancia`, ou não há atividade: o onboarding), o
 * sinal de vida da chave; senão o tmux de hoje, intacto (que só tem a sessão `arq-` do projeto e ignora o slug). `onde: 'vps'` força o
 * tmux: é como a abertura da pista `vps` pergunta se a VPS está ocupada sem confundir com a `arq-` remota do onboarding.
 */
export function checarPorProjeto(raiz: string, tmux: ChecarSessao, agora: Relogio = Date.now): ChecarSessao {
  return (apelido, slug, onde) => {
    if (onde === 'vps') return tmux(apelido, slug)
    return executorEfetivo(raiz, apelido, slug) ? Promise.resolve(sessaoRemotaViva(raiz, chaveDaSessao(raiz, apelido, slug), agora)) : tmux(apelido, slug)
  }
}

/**
 * `lancar` por projeto: com executor, enfileira o pedido (o executor sobe a sessão quando puder, até depois de uma queda);
 * sem, o tmux de hoje. A `chave` é `arq-<apelido>` ou `at-<slug>` e o apelido vem de `alvo`, nunca da chave.
 * `alvo.pista === 'vps'` é a atividade da pista `vps`: tmux mesmo com executor no projeto. O onboarding (sem atividade) NÃO leva a marca
 * e continua na fila, com a mesma chave `arq-`: por isso a pista vem no alvo e não se deduz da chave.
 */
export function lancarPorProjeto(raiz: string, tmux: Lancar, agora: Relogio = Date.now): Lancar {
  return async (chave, modelo, sessao, alvo) => {
    if (alvo.pista === 'vps' || !executorDoProjeto(raiz, alvo.apelido)) return tmux(chave, modelo, sessao, alvo)
    // O contrato da fila exige `chave === (slug ? 'at-'+slug : 'arq-'+apelido)`: um pedido com a chave de outra sessão faria o executor
    // subir (ou apagar) a sessão errada. Melhor falhar aqui, alto, do que gravar um pedido que o executor leria torto.
    const esperada = alvo.slug ? `at-${alvo.slug}` : chaveDoProjeto(alvo.apelido)
    if (chave !== esperada) throw new Error(`a chave ${chave} não é a de ${alvo.slug ?? alvo.apelido} (esperava ${esperada})`)
    enfileirarLancamento(raiz, { chave, apelido: alvo.apelido, ...(alvo.slug ? { slug: alvo.slug } : {}), modelo, sessao }, agora)
  }
}
