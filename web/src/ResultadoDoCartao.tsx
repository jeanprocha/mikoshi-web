// 09/11 (pedido do Jean): o pé do aviso e da recomendação cujo cartão já foi respondido — o que era o cartão ("Arquiteta ·
// Aprovação do plano"), o que ele fez ("Você respondeu: Plano aprovado") e o "Ver na dock", que reabre o cartão para leitura.
// O mesmo pé fecha o cartão respondido na dock, sem o botão.

import type { CartaoRespondido, RespostaDoCartao } from '../../compartilhado/avisos.ts'
import { quemDoPedido, rotuloCompletoDoPedido } from '../../compartilhado/pedido.ts'
import type { Pergunta } from '../../compartilhado/tipos.ts'
import { ATOR, dataExata, haTempo } from './formatos.ts'

/** Pede à tela da atividade (App) que abra um cartão na dock: sem `id`, o que espera o Jean; com ele, um já respondido. */
export const EVENTO_VER_CARTAO = 'mikoshi:ver-cartao'
export const verCartao = (id?: string) => dispatchEvent(new CustomEvent(EVENTO_VER_CARTAO, { detail: id ? { id } : null }))

/** "Arquiteta · Aprovação do plano" — o mesmo nome da aba da dock quando o cartão esperava o Jean. */
export const rotuloDoCartao = (p: Pergunta | null): string => (p ? rotuloCompletoDoPedido(p, quemDoPedido(p), ATOR) : 'Cartão')

export function ResultadoDoCartao({ c, agora, comVer = true }: { c: { id: string; pergunta: Pergunta | null; resposta: RespostaDoCartao } | CartaoRespondido; agora: number; comVer?: boolean }) {
  const r = c.resposta
  return (
    <div className="cartao-resultado">
      <span className="cartao-era">{rotuloDoCartao(c.pergunta)}</span>
      <p className="cartao-feito">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
        </svg>
        <span>
          {r.peloDuble ? 'Respondido pelo dublê' : r.peloPrazo ? 'Prazo vencido, a Arquiteta seguiu a recomendação' : 'Você respondeu'}: <strong>{r.rotulo}</strong>
        </span>
        {r.em && (
          <time dateTime={r.em} title={dataExata(r.em)}>
            {haTempo(r.em, agora)}
          </time>
        )}
        {comVer && c.pergunta && (
          <button type="button" className="link" onClick={() => verCartao(c.id)}>
            Ver na dock
          </button>
        )}
      </p>
    </div>
  )
}

/**
 * 09/11 (pedido do Jean): o turno de um cartão já respondido vira isto, no lugar do aviso — e a recomendação, o que o Claude conferiu
 * e o fim do turno somem. Três coisas e nada mais: o que era o cartão, o que o Jean fez e o "Ver na dock". Cinza: não pede nada.
 */
export function CartaoResolvido({ c, nova, agora, rotuloVer }: { c: CartaoRespondido; nova: boolean; agora: number; /** O celular troca "Ver na dock" (lá não há dock) pelo texto que vem do contexto da conversa. */ rotuloVer?: string }) {
  const r = c.resposta
  return (
    <li className={`msg-linha cartao-resolvido${nova ? ' chegou' : ''}`}>
      <div className="resolvido">
        <span className="cartao-era">{rotuloDoCartao(c.pergunta)}</span>
        <p className="cartao-feito">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
          </svg>
          <span>
            {r.peloDuble ? 'Respondido pelo dublê' : r.peloPrazo ? 'Prazo vencido, a Arquiteta seguiu a recomendação' : 'Você respondeu'}: <strong>{r.rotulo}</strong>
          </span>
          {r.em && (
            <time dateTime={r.em} title={dataExata(r.em)}>
              {haTempo(r.em, agora)}
            </time>
          )}
        </p>
        {c.pergunta && (
          <button type="button" className="link" onClick={() => verCartao(c.id)}>
            {rotuloVer ?? 'Ver na dock'}
          </button>
        )}
      </div>
    </li>
  )
}
