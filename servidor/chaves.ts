// A trava das escritas: só um navegador que o Jean liberou pode escrever
// (responder à Arquiteta, abrir atividade).
//
// Por que existe: os agentes rodam na mesma VPS, com o mesmo usuário, e a
// plataforma escuta em 127.0.0.1. Sem trava, um agente que conseguisse fazer
// um POST local poderia aprovar o próprio plano.
//
// Como funciona:
//   - o navegador gera uma chave aleatória (32 bytes) e guarda só para ele;
//   - na VPS fica só o sha256 dela, em `~/acessos/_web/chaves.json` (600),
//     dentro do cofre que o envelope dos agentes já recusa tocar (G.22).
//     Ler esse arquivo não basta para escrever: o hash não é a chave;
//   - quem põe o hash lá é o Jean, pelo `servidor/chave.ts`, que exige um
//     terminal interativo e um "sim" digitado;
//   - cada escrita manda a chave no cabeçalho `x-mikoshi-chave`; o servidor
//     calcula o hash e compara com os liberados.
// Sem `chaves.json`, nenhuma escrita passa.
//
// O limite, dito com franqueza: agente e plataforma são o mesmo usuário Unix.
// Isto põe a escrita atrás do mesmo piso que protege os tokens do cofre; o
// isolamento completo pede rodar os agentes com outro usuário.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export type Chave = { nome: string; hash: string; criadaEm: string }

export const caminhoChaves = (raiz: string) => join(raiz, 'acessos', '_web', 'chaves.json')
export const CABECALHO = 'x-mikoshi-chave'
const TOKEN = /^[0-9a-f]{64}$/
export const HASH = /^[0-9a-f]{64}$/

export const hashDe = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex')

export function lerChaves(raiz: string): Chave[] {
  const arquivo = caminhoChaves(raiz)
  if (!existsSync(arquivo)) return []
  try {
    const j: unknown = JSON.parse(readFileSync(arquivo, 'utf8'))
    if (!Array.isArray(j)) return []
    return j.filter((c): c is Chave => !!c && typeof c === 'object' && typeof c.hash === 'string' && HASH.test(c.hash) && typeof c.nome === 'string')
  } catch {
    return []
  }
}

export function gravarChaves(raiz: string, chaves: Chave[]) {
  const arquivo = caminhoChaves(raiz)
  mkdirSync(dirname(arquivo), { recursive: true, mode: 0o700 })
  const temporario = `${arquivo}.${process.pid}-${Date.now()}`
  writeFileSync(temporario, JSON.stringify(chaves, null, 2) + '\n', { mode: 0o600 })
  renameSync(temporario, arquivo)
}

/** A chave liberada que corresponde ao token, ou `null`. */
export function chaveValida(raiz: string, token: unknown): Chave | null {
  if (typeof token !== 'string' || !TOKEN.test(token)) return null
  const h = Buffer.from(hashDe(token), 'hex')
  let achada: Chave | null = null
  // Compara com todas, em tempo constante, sem sair na primeira.
  for (const c of lerChaves(raiz)) if (timingSafeEqual(h, Buffer.from(c.hash, 'hex'))) achada = c
  return achada
}

// ------------------------------------------------------------------ a chave da conversa (05/12/2026)
//
// Decisão do Jean (02/12): o Claude Code é a conversa de trabalho, e ao pedir uma atividade ele confirma num botão do Claude e ela
// é aberta direto na plataforma. Quem abre é o servidor MCP da ponte (`ponte/mcp-escrita.mjs`, ferramenta `iniciar_atividade`), que
// roda na VPS e NÃO é um navegador: para passar pela mesma trava das escritas, ele tem a sua própria chave.
//
// - A chave é gerada AQUI, pelo comando `chave.ts conversa`, que exige terminal interativo e o "sim" do Jean, como liberar um
//   navegador. Ela nunca é impressa: vai para `~/acessos/_web/chave-do-claude-code` (600), dentro do cofre que o envelope dos
//   agentes da atividade recusa tocar, e só o hash entra no `chaves.json`. É isso que mantém a regra desta trava: um agente da
//   atividade não lê a chave, então não abre atividade nem aprova o próprio plano.
// - O ok de cada abertura não é esta chave: é o cartão de permissão do Claude Code, que a ferramenta obriga a cada chamada. A chave
//   só diz à plataforma que o pedido veio da conversa que o Jean liberou.
// - A mesma chave serve à resposta de cartão pela conversa (`responder_cartao`, também de 05/12): a trava das escritas não distingue
//   o que cada chave pode, então quem a tem pode tudo o que um navegador liberado pode. O que separa é, de novo, o cartão de permissão.
// - Revogar pelo nome (`chave.ts revogar "claude-code"`) apaga também o arquivo da chave.

export const NOME_DA_CHAVE_DA_CONVERSA = 'claude-code'
export const caminhoDaChaveDaConversa = (raiz: string) => join(raiz, 'acessos', '_web', 'chave-do-claude-code')

/** Gera a chave da conversa, guarda-a no cofre e libera o hash (trocando a anterior, se havia). Devolve só o hash: a chave não sai daqui. */
export function criarChaveDaConversa(raiz: string, agora: Date = new Date()): { hash: string; trocou: boolean } {
  const token = randomBytes(32).toString('hex')
  const arquivo = caminhoDaChaveDaConversa(raiz)
  mkdirSync(dirname(arquivo), { recursive: true, mode: 0o700 })
  const temporario = `${arquivo}.${process.pid}-${Date.now()}`
  writeFileSync(temporario, `${token}\n`, { mode: 0o600 })
  renameSync(temporario, arquivo)
  const outras = lerChaves(raiz).filter((c) => c.nome !== NOME_DA_CHAVE_DA_CONVERSA)
  const trocou = outras.length !== lerChaves(raiz).length
  gravarChaves(raiz, [...outras, { nome: NOME_DA_CHAVE_DA_CONVERSA, hash: hashDe(token), criadaEm: agora.toISOString() }])
  return { hash: hashDe(token), trocou }
}

/** Tira a chave da conversa: o hash do `chaves.json` e o arquivo do cofre. Devolve se havia alguma coisa para tirar. */
export function revogarChaveDaConversa(raiz: string): boolean {
  const chaves = lerChaves(raiz)
  const outras = chaves.filter((c) => c.nome !== NOME_DA_CHAVE_DA_CONVERSA)
  const arquivo = caminhoDaChaveDaConversa(raiz)
  const havia = outras.length !== chaves.length || existsSync(arquivo)
  if (outras.length !== chaves.length) gravarChaves(raiz, outras)
  rmSync(arquivo, { force: true })
  return havia
}
