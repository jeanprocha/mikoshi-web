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

import { createHash, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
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
