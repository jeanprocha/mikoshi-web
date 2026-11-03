// 03/11 (pedido do Jean): o uso do plano do Claude (o anel ao lado do modelo, no rodapé do chat). Quem pergunta à Anthropic é
// o script da ponte (`~/mikoshi-ponte/uso-do-plano.mjs`, uma sessão do Agent SDK sem mensagem); este módulo o roda a cada
// 5 minutos e serve o arquivo que ele grava. Fora da VPS (sem o script) não há uso: a tela esconde o anel.

import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type UsoDoPlano, usoDoArquivo } from '../compartilhado/usoDoPlano.ts'

export const arquivoDoUso = (raiz: string) => join(raiz, 'mikoshi-ponte', 'uso-do-plano.json')
export const scriptDoUso = (raiz: string) => join(raiz, 'mikoshi-ponte', 'uso-do-plano.mjs')

/** O uso que a ponte gravou por último; `null` sem arquivo, com erro do SDK ou fora da forma. */
export function lerUsoDoPlano(raiz: string): UsoDoPlano | null {
  try {
    return usoDoArquivo(JSON.parse(readFileSync(arquivoDoUso(raiz), 'utf8')))
  } catch {
    return null
  }
}

/** Roda o script da ponte (que regrava o arquivo). Sem o script, não faz nada. Devolve se rodou sem erro. */
export function atualizarUsoDoPlano(raiz: string): Promise<boolean> {
  const script = scriptDoUso(raiz)
  if (!existsSync(script)) return Promise.resolve(false)
  return new Promise((ok) => execFile(process.execPath, [script], { cwd: join(raiz, 'mikoshi-ponte'), timeout: 90_000 }, (erro) => ok(!erro)))
}
