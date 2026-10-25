// A home: os números gerais, o pedido de uma atividade nova (escolhendo o
// projeto) e um cartão por projeto. O nome do projeto abre a página dele.

import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import type { Lista } from './dados.ts'
import { ESTADO, projeto, relativo, sigla } from './formatos.ts'
import { ARQUITETA, NovaAtividade } from './NovaAtividade.tsx'

export function Inicio(p: {
  projetos: ResumoProjeto[] | null
  erro: string | null
  lista: Lista | null
  agora: number
  pedirNo: { apelido: string; vez: number } | null
  aoAbrir: (slug: string) => void
  aoProjeto: (apelido: string) => void
  aoNovaNo: (apelido: string) => void
  aoMudar: () => void
}) {
  const { projetos, lista, agora } = p
  const esperam = lista?.emCurso.filter((a) => a.perguntaAberta !== null || a.estado === 'aguardando-ok').length ?? 0

  return (
    <main className="trabalho inicio">
      <header className="cab">
        <div className="ficha-grande" data-estado="concluida">
          <div className="ind">
            {projetos?.length ?? '—'}
            <small>projetos</small>
          </div>
          <div>
            <h1>Projetos da Arquiteta</h1>
            <div className="sub">Escreva um pedido para abrir uma atividade nova, ou abra um projeto para ver as atividades dele.</div>
          </div>
          <div className="campo">
            <span>Em curso</span>
            <b>{lista ? lista.emCurso.length : '—'}</b>
          </div>
          <div className="campo">
            <span>Esperam você</span>
            <b>{lista ? esperam : '—'}</b>
          </div>
          <div className="campo">
            <span>Concluídas</span>
            <b>{lista ? lista.backlog.length : '—'}</b>
          </div>
        </div>
      </header>

      <div className="inicio-corpo">
        <NovaAtividade projetos={projetos} erro={p.erro} lista={lista} pedirNo={p.pedirNo} aoAbrir={p.aoAbrir} aoMudar={p.aoMudar} />

        {projetos && projetos.length > 0 && (
          <section className="projetos" aria-label="Projetos">
            <h2 className="grupo-titulo">
              Projetos<b>{projetos.length}</b>
            </h2>
            <ul>
              {projetos.map((x) => (
                <li key={x.apelido}>
                  <article className="projeto" data-arquiteta={x.arquiteta}>
                    <header>
                      <span className="ind">{sigla(x.apelido)}</span>
                      <button className="nome" onClick={() => p.aoProjeto(x.apelido)} title={`Abrir o projeto ${projeto(x.apelido)}`}>
                        <strong>{projeto(x.apelido)}</strong>
                        <code>{x.pasta}</code>
                      </button>
                      <span className="estado-arq">{ARQUITETA[x.arquiteta]}</span>
                    </header>
                    {x.notas && <p className="notas">{x.notas}</p>}
                    <p className="contas">
                      {x.emCurso} em curso · {x.concluidas} {x.concluidas === 1 ? 'concluída' : 'concluídas'}
                      {x.ultimaEm && <> · última {relativo(x.ultimaEm, agora)}</>}
                    </p>
                    {x.recentes.length > 0 && (
                      <ul className="recentes">
                        {x.recentes.map((a) => (
                          <li key={a.slug}>
                            <button onClick={() => p.aoAbrir(a.slug)}>
                              <span>{a.titulo}</span>
                              <small>{a.respondida ? 'Respondida' : a.local === 'backlog' ? 'Concluída' : ESTADO[a.estado]}</small>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="acoes-projeto">
                      <button className="botao" onClick={() => p.aoProjeto(x.apelido)}>
                        Abrir projeto
                      </button>
                      <button className="botao" onClick={() => p.aoNovaNo(x.apelido)}>
                        Nova atividade aqui
                      </button>
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  )
}
