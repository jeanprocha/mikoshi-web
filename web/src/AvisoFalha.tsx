// Quando a última sessão da Arquiteta num projeto morreu com erro: o aviso diz
// o erro e, se foi o login do Claude Code na VPS, o que fazer.

import type { ResumoProjeto } from '../../compartilhado/tipos.ts'

export function AvisoFalha({ falhou }: { falhou: ResumoProjeto['falhou'] }) {
  if (!falhou) return null
  return (
    <div className="aviso-onboarding parado" role="alert">
      <b>A última sessão da Arquiteta neste projeto caiu</b>
      {falhou.em ? ` (${new Date(falhou.em).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })})` : ''}: <code>{falhou.mensagem}</code>
      {falhou.login ? (
        <p>
          O login do Claude Code na VPS expirou, e nenhuma sessão da Arquiteta roda até você entrar de novo. No seu terminal, rode <code>ssh -t mikoshi claude</code>, digite <code>/login</code> e siga o endereço que ele mostrar. Depois, entregue o pedido de novo.
        </p>
      ) : (
        <p>Nada foi feito nesta sessão. Veja o erro acima e entregue o pedido de novo quando der.</p>
      )}
    </div>
  )
}
