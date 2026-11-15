// Qual fala do Claude é a recomendação do cartão que ESPERA a pessoa. Função pura, fora do componente, para a regra ter teste:
// a Frequência prende essa fala no fim do chat enquanto o cartão está aberto (o que a pessoa tem de decidir fica onde o olho
// termina), e solta de volta ao lugar dela na ordem do tempo quando o cartão fecha.

import { secaoDaAcao, separarAcoes } from '../../compartilhado/cartao.ts'
import type { Linha } from '../../compartilhado/linhas.ts'
import type { Pergunta } from '../../compartilhado/tipos.ts'

/** A mesma folga do aviso do cartão (Frequencia.tsx): o aviso e a fala podem chegar uns segundos antes de o cartão gravar a hora dele. */
export const FOLGA_DO_CARTAO_MS = 5000

/**
 * O id da linha que é a recomendação do cartão aberto, ou `null`.
 * 1) a fala mais recente do Claude cujo marcador `acao` aponta para o id do cartão;
 * 2) na falta, a mais recente que traz a seção "Ação recomendada" sem marcador nenhum e chegou depois de o cartão nascer.
 * Fala com marcador de OUTRO cartão nunca vale pelo passo 2: é a recomendação de um cartão antigo e fica onde está.
 */
export function recomendacaoDoCartao(linhas: readonly Linha[], pergunta: Pergunta | null): string | null {
  if (!pergunta) return null
  const desde = pergunta.em ? Date.parse(pergunta.em) - FOLGA_DO_CARTAO_MS : null
  let porSecao: string | null = null
  for (let i = linhas.length - 1; i >= 0; i--) {
    const l = linhas[i]!
    if (l.tipo !== 'fala' || l.ator === 'jean' || l.aviso || l.anotado || l.marco) continue
    const { texto, acoes } = separarAcoes(l.texto)
    if (acoes.some((a) => a.cartao === pergunta.id)) return l.id
    if (porSecao || acoes.length > 0 || !secaoDaAcao(texto)) continue
    if (desde === null || !l.em || Date.parse(l.em) >= desde) porSecao = l.id
  }
  return porSecao
}
