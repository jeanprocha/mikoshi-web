// A chave da sessão da Arquiteta na VPS: de quem são `pedido.json`, `resposta.json`, `recado.json`, `pergunta.json`, `.jsonl` e
// os sinais de vida em `sessoes/` e em `executores/`. É o ÚNICO lugar que decide isto; nenhum outro módulo monta `arq-`/`at-` à mão.
//
//   sessão sem atividade (onboarding), projeto sem executor, ou atividade da pista `vps` ... arq-<apelido>   (uma por projeto, como sempre)
//   atividade da pista `instancia` de projeto com executor ............................... at-<slug>      (uma por atividade: marco 2, em paralelo)
//
// Por que só na instância: o tmux local de hoje e a ponte que o serve assumem UMA sessão por projeto (`arq-`); mudar a chave ali
// quebraria o que está em produção sem ganho. No executor cada atividade sobe na própria instância, então a chave pode ser dela.
//
// Duas pistas no mesmo projeto com executor: cada atividade grava `pista` no `atividade.json` ao nascer. `"vps"` roda na VPS como se o
// projeto não tivesse executor (tmux, `arq-`, uma por vez); qualquer outra coisa (ausente, torta, ilegível) vale `"instancia"`, que é o
// caminho de antes. A decisão mora SÓ aqui e a ponte (ponte/chave-da-sessao.mjs) repete a mesma regra: os dois lados têm de dar a mesma chave.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ESTADOS_ATIVOS } from '../compartilhado/tipos.ts'
import { caminhos } from './config.ts'

/** O slug que cabe numa chave `at-`: o mesmo das pastas de atividade (até 160 caracteres), nada de ponto, sublinhado ou barra. */
export const SLUG_DA_CHAVE = /^[a-z0-9][a-z0-9-]{0,159}$/

/** `arq-<apelido>`: o que `chaveDe` sempre deu. O saneamento é o mesmo, porque a chave vira nome de arquivo. */
export const chaveDoProjeto = (apelido: string) => `arq-${apelido.replace(/[^A-Za-z0-9._-]/g, '_')}`

/** Nome de executor que cabe num caminho (o mesmo da ponte). Nome fora disso vale como SEM executor, em todo lugar: ele vira nome de arquivo em `executores/`. */
export const NOME_DE_EXECUTOR = /^[A-Za-z0-9._-]{1,40}$/

/** O nome do executor, se for válido; senão `null`. */
export const executorValido = (nome: unknown): string | null => (typeof nome === 'string' && NOME_DE_EXECUTOR.test(nome) ? nome : null)

/**
 * O projeto tem executor VÁLIDO no projetos.json (e portanto atividades em paralelo). Lê o arquivo direto e compara o apelido como está,
 * como a ponte (ponte/chave-da-sessao.mjs) faz: passar por `lerProjetos` descartaria apelido fora do padrão e a chave divergiria entre os dois lados.
 * Arquivo ausente ou ruim, e projeto que não existe, valem como sem executor.
 */
export function projetoComExecutor(raiz: string, apelido: string): boolean {
  return executorDoProjetoNoDisco(raiz, apelido) !== null
}

export type Pista = 'vps' | 'instancia'

/** A pista que um `atividade.json` já lido declara: só o texto exato `"vps"` manda para a VPS; `"VPS"`, `1`, `null` e ausente valem `"instancia"` (o caminho de antes). */
export const pistaDoJson = (a: unknown): Pista => (a && typeof a === 'object' && (a as Record<string, unknown>).pista === 'vps' ? 'vps' : 'instancia')

/**
 * A pista gravada no `atividade.json` da atividade, em `atividades/` e, se não estiver lá, em `backlog/` (uma atividade fechada segue
 * com a pista dela: o histórico e a resposta que ainda chegam leem a chave certa). Ilegível ou ausente vale `"instancia"`.
 * Só lê o disco para slug que cabe na chave: o slug vem de URL e de pasta, e nada daqui pode sair de `atividades/` e `backlog/`.
 */
export function pistaGravada(raiz: string, slug: string): Pista {
  if (typeof slug !== 'string' || !SLUG_DA_CHAVE.test(slug)) return 'instancia'
  const c = caminhos(raiz)
  for (const pasta of [c.atividades, c.backlog]) {
    const arquivo = join(pasta, slug, 'atividade.json')
    if (!existsSync(arquivo)) continue
    try {
      return pistaDoJson(JSON.parse(readFileSync(arquivo, 'utf8')))
    } catch {
      return 'instancia'
    }
  }
  return 'instancia'
}

/** O nome do executor do projeto (VÁLIDO), ou `null` se o projeto não tem. */
export function executorDoProjetoNoDisco(raiz: string, apelido: string): string | null {
  try {
    const lista: unknown = JSON.parse(readFileSync(join(raiz, 'mikoshi-web', 'projetos.json'), 'utf8'))
    if (!Array.isArray(lista)) return null
    const achado = lista.find((x) => x && typeof x === 'object' && (x as Record<string, unknown>).apelido === apelido) as Record<string, unknown> | undefined
    return executorValido(achado?.executor)
  } catch {
    return null
  }
}

/**
 * A pista efetiva: projeto sem executor, nenhuma (`null`: o comportamento de sempre); com executor, `"vps"` só se a atividade
 * declara, senão `"instancia"`. Sem slug (sessão que não é de atividade) a pista do projeto é `"instancia"`: é lá que o onboarding roda.
 */
export function pistaEfetiva(raiz: string, apelido: string, slug?: string | null): Pista | null {
  if (executorDoProjetoNoDisco(raiz, apelido) === null) return null
  return typeof slug === 'string' ? pistaGravada(raiz, slug) : 'instancia'
}

/** O executor EFETIVO: o do projeto na pista `instancia` (e na sessão sem atividade); nenhum na pista `vps` ou sem executor no projeto. */
export function executorEfetivo(raiz: string, apelido: string, slug?: string | null): string | null {
  const e = executorDoProjetoNoDisco(raiz, apelido)
  return e !== null && pistaEfetiva(raiz, apelido, slug) === 'instancia' ? e : null
}

/**
 * A chave da sessão. Com executor efetivo e um slug válido, a da atividade. Slug que não cabe na chave (ponto, sublinhado, longo demais)
 * cai em `arq-`: é a chave de antes do marco 2, a única que a VPS já conhece, e uma chave `at-` torta nunca teria arquivo nenhum.
 * (`abrirAtividade` não deixa nascer atividade com esse slug em projeto com executor: ver `slugParaExecutor` em projetos.ts.)
 */
export function chaveDaSessao(raiz: string, apelido: string, slug?: string | null): string {
  // `typeof`: a regex coage número e objeto para texto (42 casaria), e a ponte (ponte/chave-da-sessao.mjs) só aceita texto.
  if (typeof slug === 'string' && SLUG_DA_CHAVE.test(slug) && executorEfetivo(raiz, apelido, slug) !== null) return `at-${slug}`
  return chaveDoProjeto(apelido)
}

/** As atividades ATIVAS (pasta em `atividades/`, estado em `ESTADOS_ATIVOS`, `recebida` incluída), de todos os projetos. Lê direto o disco: é para contar, e o teto não pode depender de cache. */
export function atividadesAtivas(raiz: string): { slug: string; apelido: string; pista: Pista }[] {
  const pasta = caminhos(raiz).atividades
  if (!existsSync(pasta)) return []
  const ativas: { slug: string; apelido: string; pista: Pista }[] = []
  for (const nome of readdirSync(pasta)) {
    if (!SLUG_DA_CHAVE.test(nome)) continue
    try {
      const a = JSON.parse(readFileSync(join(pasta, nome, 'atividade.json'), 'utf8')) as { apelido?: unknown; estado?: unknown }
      if (typeof a.apelido === 'string' && ESTADOS_ATIVOS.includes(a.estado as never)) ativas.push({ slug: nome, apelido: a.apelido, pista: pistaDoJson(a) })
    } catch {
      // pasta sem atividade.json legível: não é desta conta
    }
  }
  return ativas.sort((x, y) => x.slug.localeCompare(y.slug))
}

/** Todas as chaves de sessão do projeto: a das atividades ativas da instância (com executor) mais a `arq-`, que o onboarding e a pista `vps` usam. */
export function chavesDoProjeto(raiz: string, apelido: string): { chave: string; slug?: string }[] {
  const arq = { chave: chaveDoProjeto(apelido) }
  if (!projetoComExecutor(raiz, apelido)) return [arq]
  return [...atividadesAtivas(raiz).filter((a) => a.apelido === apelido && a.pista === 'instancia').map(({ slug }) => ({ chave: `at-${slug}`, slug })), arq]
}
