// 06/11: a leitura do diário da atividade e do resumo do plano, que o detalhe leva à tela. Separada do tique
// (servidor/diario.ts) para o detalhe (servidor/atividades.ts) não importar quem o importa.

import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { entradaDoArquivo, type EntradaDoDiario, type NivelDoDiario } from '../compartilhado/diario.ts'

export const arquivoDoDiario = (pasta: string) => join(pasta, 'diario.jsonl')
export const arquivoDoResumoDoPlano = (pasta: string) => join(pasta, 'resumo-do-plano.json')

const cache = new Map<string, { marca: string; entradas: EntradaDoDiario[] }>()

/** Todas as entradas do diário, em ordem de hora; vazio sem arquivo. Relido só quando o arquivo mudou. */
export function lerDiario(pasta: string): EntradaDoDiario[] {
  const arq = arquivoDoDiario(pasta)
  let marca = ''
  try {
    const s = statSync(arq)
    marca = `${s.size}:${s.mtimeMs}`
  } catch {
    return []
  }
  const guardado = cache.get(arq)
  if (guardado && guardado.marca === marca) return guardado.entradas
  const entradas: EntradaDoDiario[] = []
  for (const l of readFileSync(arq, 'utf8').split('\n')) {
    if (!l.trim()) continue
    try {
      const e = entradaDoArquivo(JSON.parse(l))
      if (e) entradas.push(e)
    } catch {
      // linha cortada (gravação em curso): fica para a próxima leitura
    }
  }
  entradas.sort((a, b) => a.em.localeCompare(b.em))
  cache.set(arq, { marca, entradas })
  return entradas
}

/** As entradas até o nível pedido (a tela recebe 1 e 2; o técnico fica no arquivo). */
export function diarioParaATela(pasta: string, nivelMaximo: NivelDoDiario = 2): EntradaDoDiario[] {
  // O texto vai cortado: o detalhe é reenviado a cada mudança, e o texto inteiro (o cartão, a resposta do chat) está no arquivo.
  return lerDiario(pasta)
    .filter((e) => e.nivel <= nivelMaximo)
    .map((e) => (e.texto && e.texto.length > TEXTO_NA_TELA ? { ...e, texto: `${e.texto.slice(0, TEXTO_NA_TELA)}…` } : e))
}

const TEXTO_NA_TELA = 2_000

/**
 * O que a fase entrega, para o redator: o nome e o TESTE (o que precisa valer no fim). A instrução não serve: quando a fase é
 * refeita, a plataforma troca a instrução pela correção ("tire a citação à plataforma"), e na prova da 6.2 o resumo das fases 1
 * e 2 virou o da correção. A fase de ambiente não tem teste de código: vai a instrução.
 */
export function textoDaFase(f: { nome: string; instrucao?: unknown; teste?: unknown; tipo?: unknown }): string {
  const corpo = f.tipo !== 'ambiente' && typeof f.teste === 'string' && f.teste.trim() ? f.teste : typeof f.instrucao === 'string' ? f.instrucao : ''
  return `${f.nome}\n${corpo.slice(0, 400)}`
}

/** A chave de uma fase no resumo: muda quando o nome ou o teste mudam (a frase velha não vale para a fase nova). */
export function chaveDaFase(f: { numero: number; nome: string; instrucao?: unknown; teste?: unknown; tipo?: unknown }): string {
  const h = createHash('sha1').update(textoDaFase(f)).digest('hex').slice(0, 10)
  return `${f.numero}:${h}`
}

/** O arquivo cru do resumo: chave da fase → frase. */
export function lerResumoCru(pasta: string): Record<string, string> {
  try {
    const o = JSON.parse(readFileSync(arquivoDoResumoDoPlano(pasta), 'utf8')) as unknown
    return o && typeof o === 'object' ? (Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => typeof e[1] === 'string')) as Record<string, string>) : {}
  } catch {
    return {}
  }
}

/** A frase de cada fase do plano atual (número → frase), só das que têm frase para a versão de agora. */
export function resumoDoPlano(pasta: string, fases: readonly { numero: number; nome: string; instrucao?: unknown }[]): Record<number, string> {
  const cru = lerResumoCru(pasta)
  const r: Record<number, string> = {}
  for (const f of fases) {
    const frase = cru[chaveDaFase(f)]
    if (frase) r[f.numero] = frase
  }
  return r
}
