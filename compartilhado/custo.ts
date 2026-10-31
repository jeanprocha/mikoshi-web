// O custo estimado de um evento `uso` a partir dos tokens (E2, a Conversa de projeto): a ponte da Conversa grava só
// `{modelo, entrada, saida, cacheEscrita, cacheLeitura}`, sem o `custoEstimadoUsd` que a ponte da Arquiteta calcula
// (`src/main/custos.ts` da mikoshi). A tabela é a mesma de lá — se uma mudar, a outra muda junto.
//
// Sem Node e sem DOM: a ficha da Conversa soma no servidor, a Frequência soma na perna no navegador.

export type TokensDoUso = { entrada?: number | null; saida?: number | null; cacheEscrita?: number | null; cacheLeitura?: number | null }

const PADRAO = 'claude-opus-5'
export const PRECOS_USD_POR_MILHAO: Record<string, { entrada: number; saida: number }> = {
  'claude-opus-5': { entrada: 5, saida: 25 },
  'claude-sonnet-5': { entrada: 2, saida: 10 },
  'claude-haiku-4-5': { entrada: 1, saida: 5 },
  'claude-fable-5': { entrada: 10, saida: 50 },
  'claude-fable-5-1': { entrada: 10, saida: 50 }
}
const RAZAO_ESCRITA_CACHE = 1.25
const RAZAO_LEITURA_CACHE = 0.1

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/** O preço do modelo: o nome exato, ou o começo dele (`claude-opus-5-20261001`), ou o padrão. */
function precoDe(modelo: string) {
  const exato = PRECOS_USD_POR_MILHAO[modelo]
  if (exato) return exato
  const chave = Object.keys(PRECOS_USD_POR_MILHAO).find((k) => modelo.startsWith(k))
  return (chave && PRECOS_USD_POR_MILHAO[chave]) || PRECOS_USD_POR_MILHAO[PADRAO]!
}

/** O custo em dólares de um `uso` pelos tokens dele (a mesma conta de `estimarCustoUsd` na mikoshi). */
export function estimarCustoUsd(modelo: string | null | undefined, uso: TokensDoUso): number {
  const preco = precoDe(modelo || PADRAO)
  const porMilhao = (tokens: unknown, precoPorMilhao: number) => (n(tokens) / 1e6) * precoPorMilhao
  return porMilhao(uso.entrada, preco.entrada) + porMilhao(uso.saida, preco.saida) + porMilhao(uso.cacheEscrita, preco.entrada * RAZAO_ESCRITA_CACHE) + porMilhao(uso.cacheLeitura, preco.entrada * RAZAO_LEITURA_CACHE)
}
