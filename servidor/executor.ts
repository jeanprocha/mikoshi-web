// O executor remoto: nos projetos com `"executor": "<nome>"` no projetos.json, a sessão da Arquiteta roda em outra máquina
// (um notebook atrás de NAT, dentro de uma instância isolada) em vez de num tmux desta VPS.
//
// A web NUNCA fala com essa máquina. O contrato é só de arquivos, sob `<raiz>/mikoshi-ponte/executores/`, que o executor
// (serviço do notebook, que abre a conexão para cá) lê e espelha com o disco da VPS:
//   <nome>.json              batimento do executor, regravado a cada 10 s: { nome, em, versao, ativas }
//   fila/<chave>.json        pedido de lançamento, que a WEB grava: { id, chave, apelido, modelo, sessao, em, origem }
//   fila/falhas/<chave>.json o pedido que o executor não conseguiu lançar, com `erro`
//   vivas/<chave>.json       sinal de vida da sessão, regravado a cada 10 s: { chave, apelido, instancia, ponte, em, pedidoId }
//
// Tudo aqui lê e escreve arquivo local, recebe a `raiz` e o relógio por parâmetro e NUNCA lança: um arquivo ausente, vazio
// ou corrompido vale como "sem sinal". Errar para o lado de "fora do ar" é o seguro (a atividade nova é recusada com uma
// mensagem clara); errar para "no ar" faria o dono esperar uma sessão que ninguém subiu.

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Projeto } from '../compartilhado/tipos.ts'
import { lerProjetos, type Lancar } from './projetos.ts'
import type { ChecarSessao } from './respostas.ts'

/** O executor regrava o batimento a cada 10 s; passados 45 s sem ele, está fora do ar (quatro batimentos perdidos). */
export const BATIMENTO_VALIDO_MS = 45_000
/** Pedido na fila há menos que isto conta como "sessão subindo": cobre o intervalo entre gravar o pedido e o primeiro sinal de vida. */
export const FILA_VALIDA_MS = 120_000

export type Relogio = () => number

export type PedidoDeLancamento = { chave: string; apelido: string; modelo: string; sessao: string }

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
  writeFileSync(temporario, JSON.stringify({ id, chave: p.chave, apelido: p.apelido, modelo: p.modelo, sessao: p.sessao, em: new Date(agora()).toISOString(), origem: 'web' }) + '\n', 'utf8')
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

/** `checar` por projeto: com executor, o sinal de vida; sem, o tmux de hoje, intacto. */
export function checarPorProjeto(raiz: string, tmux: ChecarSessao, agora: Relogio = Date.now): ChecarSessao {
  return (apelido) => (executorDoProjeto(raiz, apelido) ? Promise.resolve(sessaoRemotaViva(raiz, `arq-${seguro(apelido)}`, agora)) : tmux(apelido))
}

/**
 * `lancar` por projeto: com executor, enfileira o pedido (o executor sobe a sessão quando puder, até depois de uma queda);
 * sem, o tmux de hoje. A `chave` é `arq-<apelido>` (`chaveDe`).
 */
export function lancarPorProjeto(raiz: string, tmux: Lancar, agora: Relogio = Date.now): Lancar {
  return async (chave, modelo, sessao = '') => {
    const apelido = chave.replace(/^arq-/, '')
    if (!executorDoProjeto(raiz, apelido)) return tmux(chave, modelo, sessao)
    enfileirarLancamento(raiz, { chave, apelido, modelo, sessao }, agora)
  }
}
