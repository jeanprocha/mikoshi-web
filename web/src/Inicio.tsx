// A home: os números gerais, o pedido de uma atividade nova (escolhendo o
// projeto) e um cartão por projeto. O nome do projeto abre a página dele.

import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import { ROTULO_ENCERRADA } from '../../compartilhado/dispensa.ts'
import type { Lista } from './dados.ts'
import { pede } from './Ficha.tsx'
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
  const esperam = lista?.emCurso.filter(pede).length ?? 0
  // 30/10 (pedido do Jean): quem pede você vem primeiro, depois quem trabalha, depois quem está livre; dentro de cada
  // grupo, o projeto mais recente antes. Antes a lista seguia a ordem do registro.
  const ORDEM: Record<string, number> = { 'espera-voce': 0, trabalhando: 1 }
  const ordenados = [...(projetos ?? [])].sort((a, b) => (ORDEM[a.arquiteta] ?? 2) - (ORDEM[b.arquiteta] ?? 2) || Date.parse(b.ultimaEm ?? '') - Date.parse(a.ultimaEm ?? '') || 0)
  const esperamNo = (apelido: string) => lista?.emCurso.filter((a) => a.apelido === apelido && pede(a)).length ?? 0

  return (
    <main className="trabalho inicio pagina-inicio">
      <header className="cab">
        <div className="ficha-grande ficha-projeto" data-estado="concluida">
          <div className="ind">
            {projetos?.length ?? '—'}
            <small>projetos</small>
          </div>
          <div className="titulo">
            <h1>Projetos da Arquiteta</h1>
            <div className="sub">Escreva um pedido para abrir uma atividade nova, ou abra um projeto para ver as atividades dele.</div>
          </div>
          <div className="kpis">
            <div className="campo">
              <span>Em curso</span>
              <b>{lista ? lista.emCurso.length : '—'}</b>
            </div>
            <div className="campo" data-pede={lista ? esperam > 0 : undefined}>
              <span>Esperam você</span>
              <b>{lista ? esperam : '—'}</b>
            </div>
            <div className="campo">
              <span>Concluídas</span>
              <b>{lista ? lista.backlog.length : '—'}</b>
            </div>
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
              {ordenados.map((x) => {
                const pedem = esperamNo(x.apelido)
                return (
                  <li key={x.apelido}>
                    {/* O cartão do projeto (30/10): cabeçalho que abre o projeto, a régua de três números, as notas em duas
                        linhas, as três atividades recentes e uma ação só — "Abrir projeto" era o mesmo clique do nome. */}
                    <article className="projeto" data-arquiteta={x.arquiteta}>
                      <header>
                        <span className="ind">{sigla(x.apelido)}</span>
                        <button className="nome" onClick={() => p.aoProjeto(x.apelido)} title={`Abrir o projeto ${projeto(x.apelido)}`}>
                          <strong>{projeto(x.apelido)}</strong>
                          <code>{x.pasta}</code>
                        </button>
                        <span className="estado-arq">{ARQUITETA[x.arquiteta]}</span>
                      </header>
                      <div className="kpis">
                        <div className="kpi">
                          <span>Em curso</span>
                          <b>{x.emCurso}</b>
                        </div>
                        <div className="kpi" data-pede={pedem > 0}>
                          <span>Esperam você</span>
                          <b>{lista ? pedem : '—'}</b>
                        </div>
                        <div className="kpi">
                          <span>Concluídas</span>
                          <b>{x.concluidas}</b>
                        </div>
                        <div className="kpi ultima">
                          <span>Última há</span>
                          {/* "há 47 dias" cortava em "há 47 di…" na célula: o "há" vai para o rótulo. */}
                          <b>{x.ultimaEm ? relativo(x.ultimaEm, agora).replace(/^há /, '') : '—'}</b>
                        </div>
                      </div>
                      {x.notas && <p className="notas">{x.notas}</p>}
                      {x.recentes.length > 0 && (
                        <ul className="recentes">
                          {x.recentes.map((a) => (
                            <li key={a.slug}>
                              <button onClick={() => p.aoAbrir(a.slug)}>
                                <span>{a.titulo}</span>
                                <small>{a.respondida ? 'Respondida' : a.encerradaSemCodigo ? ROTULO_ENCERRADA : a.local === 'backlog' ? 'Concluída' : ESTADO[a.estado]}</small>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="acoes-projeto">
                        <button className="botao" onClick={() => p.aoNovaNo(x.apelido)}>
                          Nova atividade aqui
                        </button>
                        <button className="link abrir-projeto" onClick={() => p.aoProjeto(x.apelido)}>
                          todas as atividades →
                        </button>
                      </div>
                    </article>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </div>
    </main>
  )
}
