// As colunas da página Régua (G30): o que se compara entre rodadas da mesma referência, e quem é o melhor e o pior em cada
// uma. A tabela da tela é só desenho em cima disto; a regra de "melhor" mora aqui para ser testada sem React.
//
// Sem Node e sem DOM.

import type { RodadaDaRegua } from './teste.ts'

export type ColunaDaRegua = {
  id: string
  rotulo: string
  /** `menor`: menos é melhor (tempo, custo, cartões); `maior`: mais é melhor (placar, nota do juiz); `null`: só informa, não se destaca. */
  direcao: 'menor' | 'maior' | null
  /** O número que se compara; `null` quando a rodada não tem a medida. */
  valor: (r: RodadaDaRegua) => number | null
}

const fracao = (ok: number | undefined, total: number | undefined) => (ok === undefined || total === undefined || total === 0 ? null : ok / total)

export const COLUNAS: readonly ColunaDaRegua[] = [
  { id: 'min', rotulo: 'Min sem espera', direcao: 'menor', valor: (r) => r.medidas?.duracaoSemEsperaMs ?? null },
  { id: 'custo', rotulo: 'Custo', direcao: 'menor', valor: (r) => r.medidas?.custoUsd ?? null },
  { id: 'conducao', rotulo: 'Condução', direcao: 'menor', valor: (r) => r.medidas?.conducaoPct ?? null },
  { id: 'cartoes', rotulo: 'Cartões ao Jean', direcao: 'menor', valor: (r) => r.medidas?.cartoes ?? null },
  { id: 'observacoes', rotulo: 'Observações', direcao: 'menor', valor: (r) => r.medidas?.observacoes ?? null },
  // O número de fases depende do pedido e do plano, não é bom nem ruim por si: aparece, sem destaque.
  { id: 'fases', rotulo: 'Fases', direcao: null, valor: (r) => r.medidas?.fases ?? null },
  { id: 'tentativas', rotulo: 'Tentativas', direcao: 'menor', valor: (r) => r.medidas?.tentativas ?? null },
  { id: 'qa', rotulo: 'QA', direcao: 'menor', valor: (r) => r.medidas?.qaRodadas ?? null },
  { id: 'reviews', rotulo: 'Reviews', direcao: 'menor', valor: (r) => r.medidas?.reviews ?? null },
  { id: 'placar', rotulo: 'Placar', direcao: 'maior', valor: (r) => fracao(r.medidas?.placar?.ok, r.medidas?.placar?.total) },
  { id: 'juiz', rotulo: 'Juiz', direcao: 'maior', valor: (r) => r.juiz?.nota ?? null }
]

export type Destaques = { melhor: ReadonlySet<number>; pior: ReadonlySet<number> }

/**
 * Por coluna, os números das rodadas que são a melhor e a pior. Só destaca com ao menos duas rodadas medidas e valores
 * diferentes: com uma rodada só, ou todas iguais, não há melhor nem pior — marcar seria inventar.
 */
export function destaquesDe(rodadas: readonly RodadaDaRegua[]): Record<string, Destaques> {
  const saida: Record<string, Destaques> = {}
  for (const c of COLUNAS) {
    const vazio: Destaques = { melhor: new Set(), pior: new Set() }
    saida[c.id] = vazio
    if (!c.direcao) continue
    const medidas = rodadas.map((r) => ({ n: r.n, v: c.valor(r) })).filter((x): x is { n: number; v: number } => x.v !== null)
    if (new Set(medidas.map((x) => x.v)).size < 2) continue
    const valores = medidas.map((x) => x.v)
    const melhorValor = c.direcao === 'menor' ? Math.min(...valores) : Math.max(...valores)
    const piorValor = c.direcao === 'menor' ? Math.max(...valores) : Math.min(...valores)
    saida[c.id] = { melhor: new Set(medidas.filter((x) => x.v === melhorValor).map((x) => x.n)), pior: new Set(medidas.filter((x) => x.v === piorValor).map((x) => x.n)) }
  }
  return saida
}
