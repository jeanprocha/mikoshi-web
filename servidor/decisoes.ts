// As decisões em vigor de um projeto: o que o Jean decidiu e que muda como a
// Arquiteta lê um pedido ("por ora todo teste da homologação é logado no
// usuário Suporte"). Até 2026-10-22 isso só existia na conversa em que foi
// dito, e a Arquiteta reinterpretava a palavra do pedido do jeito dela.
//
//   ~/acessos/<apelido>/decisoes.json   { decisoes: [{ id, texto, desde }] }
//
// A ponte da Arquiteta (mikoshi, src/main/contextoDoProjeto.ts) lê este
// arquivo ao começar cada sessão e põe a lista no prompt. Só a tela escreve:
// a Arquiteta sugere, o Jean registra.

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { lerProjetos } from './projetos.ts'

export type Decisao = { id: string; texto: string; desde: string }
export type Recusa = { ok: false; status: 400 | 404 | 409; codigo: string; mensagem: string }

/** Os mesmos tetos que a ponte aplica: o que passa daqui seria cortado no prompt. */
export const LIMITE_TEXTO = 400
export const MAX_DECISOES = 20

const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })
const arquivo = (raiz: string, apelido: string) => join(raiz, 'acessos', apelido, 'decisoes.json')

export function lerDecisoes(raiz: string, apelido: string): Decisao[] {
  const arq = arquivo(raiz, apelido)
  if (!existsSync(arq)) return []
  try {
    const j = JSON.parse(readFileSync(arq, 'utf8')) as { decisoes?: unknown }
    return Array.isArray(j?.decisoes)
      ? (j.decisoes as Decisao[]).filter((d) => d && typeof d.id === 'string' && typeof d.texto === 'string' && typeof d.desde === 'string')
      : []
  } catch {
    return []
  }
}

function gravar(raiz: string, apelido: string, decisoes: Decisao[]) {
  const arq = arquivo(raiz, apelido)
  mkdirSync(dirname(arq), { recursive: true, mode: 0o700 })
  const temporario = `${arq}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, JSON.stringify({ decisoes }, null, 2) + '\n', { mode: 0o600 })
  renameSync(temporario, arq)
}

/** `{ acao: 'adicionar', texto }` ou `{ acao: 'remover', id }`. */
export function salvarDecisao(raiz: string, apelido: string, corpo: unknown, hoje = new Date()): { ok: true; decisoes: Decisao[] } | Recusa {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const atuais = lerDecisoes(raiz, apelido)

  if (c.acao === 'remover') {
    if (typeof c.id !== 'string' || !atuais.some((d) => d.id === c.id)) return recusa(404, 'decisao-inexistente', 'Essa decisão não está mais na lista.')
    const decisoes = atuais.filter((d) => d.id !== c.id)
    gravar(raiz, apelido, decisoes)
    return { ok: true, decisoes }
  }
  if (c.acao !== 'adicionar') return recusa(400, 'acao-invalida', 'Ação desconhecida.')

  const texto = typeof c.texto === 'string' ? c.texto.trim().replace(/\s+/g, ' ') : ''
  if (!texto) return recusa(400, 'texto-vazio', 'Escreva a decisão.')
  if (texto.length > LIMITE_TEXTO) return recusa(400, 'texto-longo', `Uma decisão vai até ${LIMITE_TEXTO} caracteres: uma frase, não um documento.`)
  if (atuais.length >= MAX_DECISOES) return recusa(409, 'lista-cheia', `São no máximo ${MAX_DECISOES} decisões: tire uma que já não vale.`)
  const decisoes = [...atuais, { id: randomUUID(), texto, desde: hoje.toISOString().slice(0, 10) }]
  gravar(raiz, apelido, decisoes)
  return { ok: true, decisoes }
}
