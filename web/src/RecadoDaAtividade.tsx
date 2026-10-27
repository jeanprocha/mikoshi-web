// Falar com a Arquiteta durante a atividade, sem passar por um pedido de ok (2026-10-25).
//
// "Mandar recado" grava o `.recado.json` na VPS (servidor/recado.ts); a ponte o anexa ao resultado da próxima
// ferramenta que a Arquiteta chamar, sem interrompê-la. "Cancelar atividade" pede o motivo, confirma e manda o pedido
// pelo MESMO caminho: só a Arquiteta cancela (a plataforma não tem a sessão), então o pedido é uma frase que a manda
// chamar `cancelar_atividade`. Se a sessão estiver parada, o servidor a relança com o texto, e a tela diz qual dos dois
// caminhos foi o que aconteceu.

import { useState } from 'react'
import { ESTADOS_ATIVOS } from '../../compartilhado/tipos.ts'
import { escrever } from './dados.ts'

/** Os estados em que há um agente conduzindo a atividade (a registrada espera o Jean; as do backlog acabaram): a lista única de compartilhado/tipos.ts. */
export const aceitaRecado = (estado: string, local: string) => local === 'atividades' && (ESTADOS_ATIVOS as readonly string[]).includes(estado)

type Modo = 'fechado' | 'recado' | 'cancelar' | 'confirmar-cancelamento'
type Entrega = { mensagem: string; esperaResposta: boolean }

export function RecadoDaAtividade({ slug }: { slug: string }) {
  const [modo, setModo] = useState<Modo>('fechado')
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const cancelando = modo === 'cancelar' || modo === 'confirmar-cancelamento'
  const comTexto = texto.trim() !== ''

  function abrir(m: Modo) {
    setModo(m)
    setTexto('')
    setErro(null)
    setAviso(null)
  }

  async function enviar() {
    setEnviando(true)
    setErro(null)
    const r = await escrever<Entrega>(`/api/atividades/${slug}/${cancelando ? 'pedir-cancelamento' : 'recado'}`, cancelando ? { motivo: texto } : { texto })
    setEnviando(false)
    if (!r.ok) {
      // Na confirmação a recusa (sessão parada com pergunta, recado ainda não lido) volta para o campo, onde se lê o texto.
      if (modo === 'confirmar-cancelamento') setModo('cancelar')
      return setErro(r.mensagem)
    }
    setModo('fechado')
    setTexto('')
    setAviso(r.mensagem)
  }

  return (
    <section className="recado-atividade" aria-label="Falar com a Arquiteta">
      {modo === 'fechado' ? (
        <div className="recado-linha">
          <strong>Falar com a Arquiteta</strong>
          <button className="botao" onClick={() => abrir('recado')} title="Um recado que ela lê na próxima volta, sem ser interrompida">
            Mandar recado
          </button>
          <button className="botao" onClick={() => abrir('cancelar')} title="Pede à Arquiteta que encerre esta atividade sem concluir">
            Cancelar atividade
          </button>
        </div>
      ) : (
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
                <button className="botao" disabled={enviando} onClick={() => setModo('cancelar')}>
                  Voltar
                </button>
              </>
            ) : (
              <>
                <button className="botao principal" disabled={enviando || !comTexto} onClick={() => (cancelando ? setModo('confirmar-cancelamento') : void enviar())}>
                  {enviando ? 'Enviando…' : cancelando ? 'Pedir o cancelamento' : 'Mandar'}
                </button>
                <button className="botao" disabled={enviando} onClick={() => abrir('fechado')}>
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
