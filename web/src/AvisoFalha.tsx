// Quando a última sessão da Arquiteta num projeto morreu com erro: o aviso diz
// o erro e, se foi o login do Claude Code na VPS, o que fazer.
// Quando a ponte NÃO abriu a atividade porque a lista de repositórios da ficha está inválida (20/11), o aviso traz a mensagem
// dela inteira (o motivo e o que corrigir) e o caminho para a ficha, em vez do texto genérico de "a sessão caiu".

import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import { irPara } from './navegacao.ts'

export function AvisoFalha({ falhou, apelido }: { falhou: ResumoProjeto['falhou']; apelido?: string }) {
  if (!falhou) return null
  if (falhou.tipo === 'repositorios-invalidos')
    return (
      <div className="aviso-onboarding parado" role="alert" data-aviso="repositorios-invalidos">
        <b>A atividade não abriu</b>
        {falhou.em ? ` (${new Date(falhou.em).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })})` : ''}
        <p>{falhou.mensagem}</p>
        {apelido && (
          <p>
            <a
              className="link"
              href={`/p/${apelido}/config/integracoes`}
              onClick={(e) => {
                e.preventDefault()
                irPara(`/p/${apelido}/config/integracoes`)
              }}
            >
              Abrir a ficha do projeto (regras dos repositórios)
            </a>
          </p>
        )}
      </div>
    )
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
