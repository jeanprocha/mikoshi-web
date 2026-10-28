// Falar com a Arquiteta durante a atividade, sem passar por um pedido de ok (2026-10-25).
//
// "Mandar recado" grava o `.recado.json` na VPS (servidor/recado.ts); a ponte o anexa ao resultado da próxima
// ferramenta que a Arquiteta chamar, sem interrompê-la. "Cancelar atividade" pede o motivo, confirma e manda o pedido
// pelo MESMO caminho: só a Arquiteta cancela (a plataforma não tem a sessão), então o pedido é uma frase que a manda
// chamar `cancelar_atividade`. Se a sessão estiver parada, o servidor a relança com o texto, e a tela diz qual dos dois
// caminhos foi o que aconteceu.
//
// 28/10: os dois botões moram no cabeçalho, ao lado do Documentos (BotoesDoRecado); o formulário abre abaixo do
// cabeçalho (RecadoDaAtividade). O modo vive no Trabalho, que é quem liga um ao outro.

import { useState } from 'react'
import { ESTADOS_ATIVOS } from '../../compartilhado/tipos.ts'
import { escrever } from './dados.ts'

/** Os estados em que há um agente conduzindo a atividade (a registrada espera o Jean; as do backlog acabaram): a lista única de compartilhado/tipos.ts. */
export const aceitaRecado = (estado: string, local: string) => local === 'atividades' && (ESTADOS_ATIVOS as readonly string[]).includes(estado)

export type ModoDoRecado = 'fechado' | 'recado' | 'cancelar' | 'confirmar-cancelamento'
type Entrega = { mensagem: string; esperaResposta: boolean }

/** Os dois botões do cabeçalho. O marcado é o do formulário aberto embaixo. */
export function BotoesDoRecado({ modo, aoAbrir }: { modo: ModoDoRecado; aoAbrir: (m: 'recado' | 'cancelar') => void }) {
  const cancelando = modo === 'cancelar' || modo === 'confirmar-cancelamento'
  return (
    <div className="recado-botoes" role="group" aria-label="Falar com a Arquiteta">
      <button className="botao" aria-pressed={modo === 'recado'} onClick={() => aoAbrir('recado')} title="Um recado que ela lê na próxima volta, sem ser interrompida">
        Mandar recado
      </button>
      <button className="botao" aria-pressed={cancelando} onClick={() => aoAbrir('cancelar')} title="Pede à Arquiteta que encerre esta atividade sem concluir">
        Cancelar atividade
      </button>
    </div>
  )
}

/** O formulário do recado ou do cancelamento, e o aviso do que aconteceu. Nada aberto e nada a dizer: não aparece. */
export function RecadoDaAtividade({ slug, modo, aoMudarModo }: { slug: string; modo: ModoDoRecado; aoMudarModo: (m: ModoDoRecado) => void }) {
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const cancelando = modo === 'cancelar' || modo === 'confirmar-cancelamento'
  const comTexto = texto.trim() !== ''

  async function enviar() {
    setEnviando(true)
    setErro(null)
    const r = await escrever<Entrega>(`/api/atividades/${slug}/${cancelando ? 'pedir-cancelamento' : 'recado'}`, cancelando ? { motivo: texto } : { texto })
    setEnviando(false)
    if (!r.ok) {
      // Na confirmação a recusa (sessão parada com pergunta, recado ainda não lido) volta para o campo, onde se lê o texto.
      if (modo === 'confirmar-cancelamento') aoMudarModo('cancelar')
      return setErro(r.mensagem)
    }
    aoMudarModo('fechado')
    setTexto('')
    setAviso(r.mensagem)
  }

  if (modo === 'fechado' && !aviso && !erro) return null
  return (
    <section className="recado-atividade" aria-label="Falar com a Arquiteta">
      {modo !== 'fechado' && (
        <div className="recado-form">
          <label className="campo-texto">
            <span>{cancelando ? 'Por que cancelar' : 'Mandar recado'}</span>
            <textarea
              className="comentario"
              value={texto}
              disabled={enviando || modo === 'confirmar-cancelamento'}
              onChange={(e) => setTexto(e.target.value)}
              placeholder={cancelando ? 'O motivo, em poucas palavras. A Arquiteta o registra na história da atividade.' : 'Escreva o que ela deve levar em conta. Ela lê na próxima volta, sem parar o que está fazendo.'}
              maxLength={4000}
              autoFocus
            />
          </label>
          <div className="recado-acoes">
            {modo === 'confirmar-cancelamento' ? (
              <>
                <span className="nota">Isto manda a Arquiteta encerrar a atividade sem concluir. Confirma?</span>
                <button className="botao principal" disabled={enviando} onClick={() => void enviar()}>
                  {enviando ? 'Enviando…' : 'Sim, cancelar a atividade'}
                </button>
                <button className="botao" disabled={enviando} onClick={() => aoMudarModo('cancelar')}>
                  Voltar
                </button>
              </>
            ) : (
              <>
                <button className="botao principal" disabled={enviando || !comTexto} onClick={() => (cancelando ? aoMudarModo('confirmar-cancelamento') : void enviar())}>
                  {enviando ? 'Enviando…' : cancelando ? 'Pedir o cancelamento' : 'Mandar'}
                </button>
                <button className="botao" disabled={enviando} onClick={() => aoMudarModo('fechado')}>
                  Fechar
                </button>
                {cancelando && <span className="nota">Só a Arquiteta cancela: o pedido vai a ela como um recado, e ela encerra a atividade (o que foi tentado fica registrado).</span>}
              </>
            )}
          </div>
        </div>
      )}
      {aviso && (
        <p className="recado-aviso" role="status">
          {aviso}
        </p>
      )}
      {erro && (
        <p className="recusa" role="alert">
          {erro}
        </p>
      )}
    </section>
  )
}
