// A baia: as atividades como fichas de progresso de voo, agrupadas pelo que
// pedem do Jean. A ficha que pede você sai da baia (deslocada); a aberta
// ganha contorno. Cada ficha tem nome de View Transition, então quando uma
// atividade muda de grupo a ficha viaja de um grupo para o outro.

import type { Resumo } from '../../compartilhado/tipos.ts'
import type { Lista } from './dados.ts'
import { data, relativo, sigla, usd } from './formatos.ts'

type Grupo = [string, (a: Resumo) => boolean]
const pede = (a: Resumo) => a.local === 'atividades' && (a.perguntaAberta !== null || a.estado === 'aguardando-ok')
const GRUPOS: Grupo[] = [
  ['Esperam você', pede],
  ['Em execução', (a) => a.local === 'atividades' && !pede(a) && (a.estado === 'executando' || a.estado === 'spec')],
  ['Registradas', (a) => a.local === 'atividades' && a.estado === 'registrada'],
  ['Concluídas', (a) => a.local === 'backlog']
]

export function Baia(props: { lista: Lista | null; erro: string | null; aberta: string | null; agora: number; aoAbrir: (slug: string) => void; conexao: string }) {
  const todas = props.lista ? [...props.lista.emCurso, ...props.lista.backlog] : []
  return (
    <aside className="baia" aria-label="Atividades">
      <div className="topo">
        <span className="marca">MIKOSHI</span>
        <span className="relogio" title={props.conexao === 'reconectando' ? 'Sem conexão com o servidor; tentando de novo' : undefined}>
          {props.conexao === 'reconectando' ? 'reconectando…' : new Date(props.agora).toLocaleTimeString('pt-BR')}
        </span>
      </div>
      <div className="baias">
        {props.erro && !props.lista && <p className="vazio-baia">Não consegui ler a lista no servidor. Tento de novo em alguns segundos.</p>}
        {!props.lista && !props.erro && <p className="vazio-baia">Carregando as atividades…</p>}
        {props.lista &&
          GRUPOS.map(([titulo, filtro]) => {
            const itens = todas.filter(filtro)
            return (
              <section className="grupo" key={titulo}>
                <h2 className="grupo-titulo">
                  {titulo}
                  <b>{itens.length}</b>
                </h2>
                {itens.length ? (
                  <ul>
                    {itens.map((a) => (
                      <li key={a.slug}>
                        <Ficha a={a} aberta={a.slug === props.aberta} agora={props.agora} aoAbrir={props.aoAbrir} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="vazio-baia">Nenhuma agora.</p>
                )}
              </section>
            )
          })}
      </div>
    </aside>
  )
}

function Ficha({ a, aberta, agora, aoAbrir }: { a: Resumo; aberta: boolean; agora: number; aoAbrir: (slug: string) => void }) {
  const fixos = Array.from({ length: a.fases.total }, (_, i) => (i < a.fases.ok ? 'ok' : i < a.fases.ok + a.fases.emCurso ? 'curso' : ''))
  return (
    <button
      className={`ficha${pede(a) ? ' espera' : ''}`}
      data-estado={a.estado}
      aria-current={aberta}
      onClick={() => aoAbrir(a.slug)}
      style={{ viewTransitionName: aberta ? `l-${a.slug}` : `f-${a.slug}` }}
    >
      <span className="ind">
        {sigla(a.apelido)}
        <small>
          {a.fases.ok}/{a.fases.total}
        </small>
      </span>
      <span className="nome">
        <strong>{a.titulo}</strong>
        <span className="fixos" aria-label={`${a.fases.ok} de ${a.fases.total} fases prontas`}>
          {fixos.map((c, i) => (
            <i key={i} className={c} />
          ))}
        </span>
      </span>
      <span className="num">
        <b>{a.local === 'backlog' ? data(a.concluidaEm) : relativo(a.criadaEm, agora)}</b>
        {usd(a.custo.totalUsd)}
      </span>
    </button>
  )
}
