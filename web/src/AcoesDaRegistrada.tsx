// A atividade só registrada ("ainda sem rodar") pede uma decisão do Jean: assumir já ou cancelar.
//
// Assumir manda à Arquiteta do projeto o pedido `Assuma a atividade registrada "<título>"` pelo MESMO caminho da caixa
// de Nova atividade (dados.ts#abrirAtividade): a plataforma grava a casca `recebida`, a Arquiteta lê o pedido, assume a
// registrada e fecha a casca. A tela abre na aba da casca na hora, como na Nova atividade.
// Cancelar fecha a registrada sem rodar (servidor/cancelamento.ts); pede um segundo clique para confirmar.

import { useState } from 'react'
import { pedidoDeAssumir } from '../../compartilhado/sinal.ts'
import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import { abrirAtividade, escrever } from './dados.ts'

type Situacao = { fase: 'pronto' } | { fase: 'assumindo' } | { fase: 'confirmando' } | { fase: 'cancelando' } | { fase: 'erro'; mensagem: string }

export function AcoesDaRegistrada(p: { slug: string; apelido: string; titulo: string; arquiteta?: ResumoProjeto['arquiteta']; aoAbrir: (slug: string) => void; aoMudar: () => void }) {
  const [s, setS] = useState<Situacao>({ fase: 'pronto' })
  const ocupada = p.arquiteta !== undefined && p.arquiteta !== 'livre'
  const ocupado = s.fase === 'assumindo' || s.fase === 'cancelando'

  async function assumir() {
    setS({ fase: 'assumindo' })
    const r = await abrirAtividade(p.apelido, pedidoDeAssumir(p.titulo))
    if (!r.ok) return setS({ fase: 'erro', mensagem: r.mensagem })
    p.aoMudar()
    // Sem slug (projeto no onboarding: o pedido espera na fila), não há aba para abrir.
    if (r.slug) p.aoAbrir(r.slug)
    else setS({ fase: 'pronto' })
  }

  async function cancelar() {
    setS({ fase: 'cancelando' })
    const r = await escrever(`/api/atividades/${p.slug}/cancelar`, {})
    if (!r.ok) return setS({ fase: 'erro', mensagem: r.mensagem })
    p.aoMudar()
  }

  return (
    <section className="registrada-acoes" aria-label="O que fazer com esta atividade">
      <button className="botao principal" disabled={ocupado || s.fase === 'confirmando' || ocupada} onClick={() => void assumir()} title={ocupada ? 'A Arquiteta do projeto está ocupada' : 'Pede à Arquiteta que assuma esta atividade agora'}>
        {s.fase === 'assumindo' ? 'Entregando…' : 'Assumir agora'}
      </button>
      {s.fase === 'confirmando' ? (
        <>
          <button className="botao" onClick={() => void cancelar()}>
            Confirmar o cancelamento
          </button>
          <button className="botao" onClick={() => setS({ fase: 'pronto' })}>
            Voltar
          </button>
        </>
      ) : (
        <button className="botao" disabled={ocupado} onClick={() => setS({ fase: 'confirmando' })}>
          {s.fase === 'cancelando' ? 'Cancelando…' : 'Cancelar'}
        </button>
      )}
      {ocupada && s.fase !== 'confirmando' && <p className="nota">A Arquiteta de {p.apelido} está {p.arquiteta === 'trabalhando' ? 'trabalhando' : 'esperando uma resposta sua'}: uma atividade por vez. Assuma quando ela terminar.</p>}
      {s.fase === 'confirmando' && <p className="nota">Cancelar fecha esta atividade sem rodar e a manda para o backlog. Não dá para desfazer pela tela.</p>}
      {s.fase === 'erro' && (
        <p className="recusa" role="alert">
          {s.mensagem}
        </p>
      )}
    </section>
  )
}
