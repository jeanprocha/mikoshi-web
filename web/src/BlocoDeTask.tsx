// O bloco ```task de uma fala do Claude no chat: um cartão pequeno com o botão que ENTREGA a task à Arquiteta. O texto da fala é
// dado, não ordem: a tela só desenha o botão (o bloco já passou pela validação em separarBlocosDeTask) e quem entrega é o clique do
// dono, pela mesma rota da tela do projeto (entregarTask → POST /api/projetos/<apelido>/tasks/<id>/entregar, com a chave do navegador).
// Diferente do botão do bloco `acao` (que só responde um cartão): este abre uma atividade e começa a gastar, então o texto do botão
// diz o ato e o estado é dito em texto. O estado é só da tela: recarregando, o botão volta, e a rota recusa o que já foi entregue.

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { TaskDoChat } from '../../compartilhado/cartao.ts'
import { entregarTask } from './dados.ts'

/**
 * Quem monta o chat pode dar um jeito de abrir a aba de uma atividade (a mesa dá; o celular não e fica só com o texto). Contexto
 * porque o cartão mora no fundo da árvore de falas, longe de quem sabe navegar.
 */
export const AbrirAtividadeDoChat = createContext<((slug: string) => void) | null>(null)

type Estado = { fase: 'pronto' } | { fase: 'entregando' } | { fase: 'entregue'; slug: string } | { fase: 'recusa'; mensagem: string }

export function BlocoDeTask({ task }: { task: TaskDoChat }) {
  const abrir = useContext(AbrirAtividadeDoChat)
  const [estado, setEstado] = useState<Estado>({ fase: 'pronto' })
  const cartao = useRef<HTMLDivElement>(null)
  const entregar_ = useRef<HTMLButtonElement>(null)
  const abrir_ = useRef<HTMLButtonElement>(null)

  // O foco não se perde com o clique: o botão some ao entregar e fica desabilitado enquanto espera. Entregue, vai para "Abrir a
  // atividade" (ou para o cartão, sem ele); recusado, volta ao botão, que está livre para uma nova tentativa.
  useEffect(() => {
    if (estado.fase === 'entregue') (abrir_.current ?? cartao.current)?.focus()
    if (estado.fase === 'recusa') entregar_.current?.focus()
  }, [estado.fase])

  async function entregar() {
    if (estado.fase === 'entregando') return
    setEstado({ fase: 'entregando' })
    const r = await entregarTask(task.projeto, task.id)
    // Recusa (Arquiteta ocupada, task que não está mais aberta, navegador sem chave): a mensagem do servidor, e o botão volta.
    if (!r.ok) return setEstado({ fase: 'recusa', mensagem: r.mensagem })
    setEstado({ fase: 'entregue', slug: r.slug })
  }

  return (
    <div className="acao-recomendada task-cartao" ref={cartao} tabIndex={-1}>
      <div className="task-cartao-id">
        Task {task.id} · {task.projeto}
      </div>
      {estado.fase !== 'entregue' && (
        <div className="acao-botoes">
          <button type="button" className="botao principal" ref={entregar_} disabled={estado.fase === 'entregando'} onClick={() => void entregar()}>
            {estado.fase === 'entregando' ? 'Entregando…' : `Entregar ${task.id} à Arquiteta`}
          </button>
        </div>
      )}
      {/* A região fica sempre no DOM: leitor de tela só anuncia mudança numa região que já existia. */}
      <p className="task-cartao-estado" aria-live="polite" data-fase={estado.fase}>
        {estado.fase === 'recusa' && (
          <>
            <strong>Não entregou.</strong> {estado.mensagem}
          </>
        )}
        {estado.fase === 'entregue' && (
          <>
            Entregue. A atividade abriu
            {abrir ? '.' : <> (<span className="task-cartao-slug">{estado.slug}</span>).</>}
          </>
        )}
      </p>
      {estado.fase === 'entregue' && abrir && (
        <div className="acao-botoes">
          <button type="button" className="botao" ref={abrir_} onClick={() => abrir(estado.slug)}>
            Abrir a atividade
          </button>
        </div>
      )}
    </div>
  )
}
