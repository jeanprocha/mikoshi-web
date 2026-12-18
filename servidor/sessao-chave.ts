// A chave da sessão da Arquiteta na VPS: de quem são `pedido.json`, `resposta.json`, `recado.json`, `pergunta.json`, `.jsonl` e
// os sinais de vida em `sessoes/` e em `executores/`. É o ÚNICO lugar que decide isto; nenhum outro módulo monta `arq-`/`at-` à mão.
//
//   sessão sem atividade (onboarding) ou projeto sem executor ......... arq-<apelido>   (uma por projeto, como sempre)
//   atividade de projeto com executor ................................. at-<slug>      (uma por atividade: marco 2, em paralelo)
//
// Por que só com executor: o tmux local de hoje e a ponte que o serve assumem UMA sessão por projeto (`arq-`); mudar a chave ali
// quebraria o que está em produção sem ganho. No executor cada atividade sobe na própria instância, então a chave pode ser dela.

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
  try {
    const lista: unknown = JSON.parse(readFileSync(join(raiz, 'mikoshi-web', 'projetos.json'), 'utf8'))
    if (!Array.isArray(lista)) return false
    const achado = lista.find((x) => x && typeof x === 'object' && (x as Record<string, unknown>).apelido === apelido) as Record<string, unknown> | undefined
    return executorValido(achado?.executor) !== null
  } catch {
    return false
  }
}

/**
 * A chave da sessão. Com executor e um slug válido, a da atividade. Slug que não cabe na chave (ponto, sublinhado, longo demais)
 * cai em `arq-`: é a chave de antes do marco 2, a única que a VPS já conhece, e uma chave `at-` torta nunca teria arquivo nenhum.
 * (`abrirAtividade` não deixa nascer atividade com esse slug em projeto com executor: ver `slugParaExecutor` em projetos.ts.)
 */
export function chaveDaSessao(raiz: string, apelido: string, slug?: string | null): string {
  // `typeof`: a regex coage número e objeto para texto (42 casaria), e a ponte (ponte/chave-da-sessao.mjs) só aceita texto.
  if (typeof slug === 'string' && SLUG_DA_CHAVE.test(slug) && projetoComExecutor(raiz, apelido)) return `at-${slug}`
  return chaveDoProjeto(apelido)
}

/** As atividades ATIVAS (pasta em `atividades/`, estado em `ESTADOS_ATIVOS`, `recebida` incluída), de todos os projetos. Lê direto o disco: é para contar, e o teto não pode depender de cache. */
export function atividadesAtivas(raiz: string): { slug: string; apelido: string }[] {
  const pasta = caminhos(raiz).atividades
  if (!existsSync(pasta)) return []
  const ativas: { slug: string; apelido: string }[] = []
  for (const nome of readdirSync(pasta)) {
    if (!SLUG_DA_CHAVE.test(nome)) continue
    try {
      const a = JSON.parse(readFileSync(join(pasta, nome, 'atividade.json'), 'utf8')) as { apelido?: unknown; estado?: unknown }
      if (typeof a.apelido === 'string' && ESTADOS_ATIVOS.includes(a.estado as never)) ativas.push({ slug: nome, apelido: a.apelido })
    } catch {
      // pasta sem atividade.json legível: não é desta conta
    }
  }
  return ativas.sort((x, y) => x.slug.localeCompare(y.slug))
}

export const slugsAtivos = (raiz: string, apelido: string): string[] => atividadesAtivas(raiz).filter((a) => a.apelido === apelido).map((a) => a.slug)

/** Todas as chaves de sessão do projeto: a das atividades ativas (com executor) mais a `arq-`, que o onboarding ainda usa. */
export function chavesDoProjeto(raiz: string, apelido: string): { chave: string; slug?: string }[] {
  const arq = { chave: chaveDoProjeto(apelido) }
  if (!projetoComExecutor(raiz, apelido)) return [arq]
  return [...slugsAtivos(raiz, apelido).map((slug) => ({ chave: `at-${slug}`, slug })), arq]
}
