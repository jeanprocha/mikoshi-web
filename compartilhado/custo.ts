// O custo estimado de um evento `uso` a partir dos tokens (E2, a Conversa de projeto): a ponte da Conversa grava só
// `{modelo, entrada, saida, cacheEscrita, cacheLeitura}`, sem o `custoEstimadoUsd` que a ponte da Arquiteta calcula
// (`src/main/custos.ts` da mikoshi). A tabela é a mesma de lá — se uma mudar, a outra muda junto.
//
// Sem Node e sem DOM: a ficha da Conversa soma no servidor, a Frequência soma na perna no navegador.

export type TokensDoUso = { entrada?: number | null; saida?: number | null; cacheEscrita?: number | null; cacheLeitura?: number | null }

const PADRAO = 'claude-opus-5'
export const PRECOS_USD_POR_MILHAO: Record<string, { entrada: number; saida: number; leituraCache?: number }> = {
  // 12/11: os 5.5 caíam no Opus 5 (o começo do nome casava com 'claude-opus-5'). Preços oficiais de 03/11/2026; os 5.5 cobram a
  // leitura de cache a 0,05 da entrada.
  'claude-opus-5-5': { entrada: 4, saida: 20, leituraCache: 0.2 },
  'claude-sonnet-5-5': { entrada: 2, saida: 10, leituraCache: 0.1 },
  'claude-haiku-5-5': { entrada: 0.1, saida: 0.5 },
  'claude-opus-5': { entrada: 5, saida: 25 },
  'claude-sonnet-5': { entrada: 2, saida: 10 },
  'claude-haiku-4-5': { entrada: 1, saida: 5 },
  'claude-fable-5': { entrada: 10, saida: 50 },
  'claude-fable-5-1': { entrada: 10, saida: 50 }
}
const RAZAO_ESCRITA_CACHE = 1.25
const RAZAO_LEITURA_CACHE = 0.1

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/** O preço do modelo: o nome exato (sem o sufixo `[1m]`), ou a chave MAIS LONGA que é o começo dele (`claude-opus-5-5-20261001`), ou o padrão. */
function precoDe(bruto: string) {
  const modelo = bruto.replace(/\[[^\]]*\]$/, '').trim()
  const exato = PRECOS_USD_POR_MILHAO[modelo]
  if (exato) return exato
  const chave = Object.keys(PRECOS_USD_POR_MILHAO)
    .filter((k) => modelo.startsWith(`${k}-`))
    .sort((a, b) => b.length - a.length)[0]
  return (chave && PRECOS_USD_POR_MILHAO[chave]) || PRECOS_USD_POR_MILHAO[PADRAO]!
}

/** O custo em dólares de um `uso` pelos tokens dele (a mesma conta de `estimarCustoUsd` na mikoshi). */
export function estimarCustoUsd(modelo: string | null | undefined, uso: TokensDoUso): number {
  const preco = precoDe(modelo || PADRAO)
  const porMilhao = (tokens: unknown, precoPorMilhao: number) => (n(tokens) / 1e6) * precoPorMilhao
  return porMilhao(uso.entrada, preco.entrada) + porMilhao(uso.saida, preco.saida) + porMilhao(uso.cacheEscrita, preco.entrada * RAZAO_ESCRITA_CACHE) + porMilhao(uso.cacheLeitura, preco.leituraCache ?? preco.entrada * RAZAO_LEITURA_CACHE)
}
