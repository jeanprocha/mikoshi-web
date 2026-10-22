// As decisões em vigor do projeto (servidor/decisoes.ts). Cada uma é uma
// frase que muda como a Arquiteta lê um pedido; a ponte põe a lista no prompt
// dela ao começar cada sessão. Só o Jean escreve aqui: a Arquiteta sugere.

import { useEffect, useState } from 'react'
import { escrever } from './dados.ts'

type Decisao = { id: string; texto: string; desde: string }
const LIMITE = 400

export function ConfigDecisoes({ apelido, aoMudar }: { apelido: string; aoMudar: (n: number) => void }) {
  const [decisoes, setDecisoes] = useState<Decisao[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    let vivo = true
    fetch(`/api/projetos/${apelido}/decisoes`, { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { decisoes: Decisao[] }) => {
        if (!vivo) return
        setDecisoes(j.decisoes)
        aoMudar(j.decisoes.length)
      })
      .catch(() => vivo && setErro('Não consegui ler as decisões no servidor.'))
    return () => {
      vivo = false
    }
  }, [apelido, aoMudar])

  async function mandar(corpo: Record<string, unknown>) {
    setOcupado(true)
    setErro(null)
    const r = await escrever<{ decisoes: Decisao[] }>(`/api/projetos/${apelido}/decisoes`, corpo)
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem), false
    setDecisoes(r.decisoes)
    aoMudar(r.decisoes.length)
    return true
  }

  return (
    <section className="cfg-bloco" aria-label="Decisões em vigor">
      <div className="rotulo">Decisões</div>
      <div className="corpo">
        {decisoes === null && !erro && <p className="cfg-nada">Lendo…</p>}
        {decisoes && decisoes.length === 0 && <p className="cfg-nada">Nenhuma decisão ainda.</p>}
        {decisoes && decisoes.length > 0 && (
          <ul className="var-lista">
            {decisoes.map((d) => (
              <li key={d.id} className="var-linha">
                <div className="var-cab decisao-cab">
                  <span className="var-desc decisao-texto">{d.texto}</span>
                  <span className="var-valor">{d.desde}</span>
                  <span className="var-acoes">
                    <button className="link" disabled={ocupado} onClick={() => void mandar({ acao: 'remover', id: d.id })}>
                      tirar
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="cfg-linha-form decisao-nova">
          <input
            className="campo-nome"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && texto.trim() && !ocupado) void mandar({ acao: 'adicionar', texto }).then((ok) => ok && setTexto(''))
            }}
            placeholder="ex.: Por ora todo teste da homologação é logado no usuário Suporte."
            maxLength={LIMITE}
            aria-label="Nova decisão"
          />
          <button className="botao principal" disabled={ocupado || !texto.trim()} onClick={() => void mandar({ acao: 'adicionar', texto }).then((ok) => ok && setTexto(''))}>
            Registrar
          </button>
        </div>
        {erro && (
          <p className="recusa" role="alert">
            {erro}
          </p>
        )}
      </div>
    </section>
  )
}
