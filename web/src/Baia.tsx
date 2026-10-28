// A baia: só os projetos, um por linha. Clicar abre a página do projeto, com as
// atividades dele; o "+" no fim da linha abre a mesma página com o cursor no
// pedido de uma atividade nova. O projeto que tem atividade esperando o Jean
// sai da fila (deslocado, claro), como a ficha que pede você; o que tem a
// Arquiteta trabalhando ganha o ponto que pulsa. A marca MIKOSHI leva à home.
// O botão do topo recolhe a baia numa faixa estreita, só com as siglas e os
// mesmos sinais de estado; a escolha fica lembrada no navegador.

import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import type { Lista } from './dados.ts'
import { pede } from './Ficha.tsx'
import { projeto as nomeDoProjeto, sigla } from './formatos.ts'

type Linha = { apelido: string; registrado: ResumoProjeto | null; emCurso: number; esperam: number; concluidas: number }

/** Projetos do registro, na ordem dele, e no fim os apelidos que só aparecem em atividades antigas. */
function linhas(lista: Lista | null, projetos: ResumoProjeto[] | null): Linha[] {
  const por = new Map<string, Linha>()
  const linha = (apelido: string, registrado: ResumoProjeto | null = null) => {
    let l = por.get(apelido)
    if (!l) por.set(apelido, (l = { apelido, registrado, emCurso: 0, esperam: 0, concluidas: 0 }))
    return l
  }
  for (const p of projetos ?? []) linha(p.apelido, p)
  for (const a of lista?.emCurso ?? []) {
    const l = linha(a.apelido)
    l.emCurso++
    if (pede(a)) l.esperam++
  }
  for (const a of lista?.backlog ?? []) linha(a.apelido).concluidas++
  return [...por.values()]
}

export function Baia(props: {
  lista: Lista | null
  projetos: ResumoProjeto[] | null
  erro: string | null
  /** O projeto da página aberta, ou o da atividade aberta. */
  atual: string | null
  /** Recolhida, a baia vira uma faixa estreita com as siglas. */
  recolhida: boolean
  aoRecolher: () => void
  agora: number
  aoProjeto: (apelido: string) => void
  aoInicio: () => void
  /** G30: a página Régua (as rodadas de teste), no pé da baia. */
  reguaAberta: boolean
  aoRegua: () => void
  aoNovaNo: (apelido: string) => void
  aoNovoProjeto: () => void
  conexao: string
}) {
  const todas = linhas(props.lista, props.projetos)
  const r = props.recolhida
  return (
    <aside className="baia" aria-label="Projetos" data-recolhida={r || undefined}>
      <div className="topo">
        <button className="marca" onClick={props.aoInicio} title="Início: todos os projetos e o pedido de uma atividade nova">
          {r ? 'M' : 'MIKOSHI'}
        </button>
        {!r && (
          <span className="relogio" title={props.conexao === 'reconectando' ? 'Sem conexão com o servidor; tentando de novo' : undefined}>
            {props.conexao === 'reconectando' ? 'reconectando…' : new Date(props.agora).toLocaleTimeString('pt-BR')}
          </span>
        )}
        <button className="recolher" onClick={props.aoRecolher} aria-expanded={!r} aria-label={r ? 'Expandir o menu' : 'Recolher o menu'} title={`${r ? 'Expandir' : 'Recolher'} o menu (tecla [)`}>
          {r ? '»' : '«'}
        </button>
      </div>
      <div className="baias">
        {!r && (
          <h2 className="grupo-titulo">
            Projetos<b>{todas.length || ''}</b>
          </h2>
        )}
        {props.erro && !props.lista && <p className="vazio-baia">Não consegui ler a lista no servidor. Tento de novo em alguns segundos.</p>}
        {!props.lista && !props.projetos && !props.erro && <p className="vazio-baia">Carregando os projetos…</p>}
        <ul className="lista-projetos">
          {todas.map((l) => {
            const arq = l.registrado?.arquiteta
            const nome = nomeDoProjeto(l.apelido)
            return (
              <li key={l.apelido} className="linha-projeto" data-espera={l.esperam > 0 || undefined} data-arquiteta={arq}>
                <button
                  className="proj"
                  aria-current={props.atual === l.apelido ? 'page' : undefined}
                  onClick={() => props.aoProjeto(l.apelido)}
                  title={r ? `${nome}${l.esperam > 0 ? ' · espera você' : arq === 'trabalhando' ? ' · Arquiteta trabalhando' : ''}` : undefined}
                  aria-label={r ? nome : undefined}
                >
                  <span className="ind">{sigla(l.apelido)}</span>
                  <span className="nome">
                    <strong>{nome}</strong>
                    <small>
                      {l.esperam > 0 ? `${l.esperam} ${l.esperam === 1 ? 'espera' : 'esperam'} você · ` : ''}
                      {l.emCurso} em curso · {l.concluidas} {l.concluidas === 1 ? 'concluída' : 'concluídas'}
                    </small>
                  </span>
                  {arq === 'trabalhando' && <span className="vivo" title="A Arquiteta está trabalhando" />}
                </button>
                {l.registrado && !r && (
                  <button className="novo" onClick={() => props.aoNovaNo(l.apelido)} title={`Nova atividade em ${nome}`} aria-label={`Nova atividade em ${nome}`}>
                    +
                  </button>
                )}
              </li>
            )
          })}
          {props.projetos && (
            <li className="linha-projeto linha-novo-projeto">
              <button className="proj novo-projeto" onClick={props.aoNovoProjeto} title="Criar um projeto novo" aria-label={r ? 'Novo projeto' : undefined}>
                <span className="ind" aria-hidden="true">
                  +
                </span>
                <span className="nome">
                  <strong>Novo projeto</strong>
                  <small>só o nome; o resto na Configuração</small>
                </span>
              </button>
            </li>
          )}
        </ul>
      </div>
      {/* G30: a Régua fica no pé da baia, fora da lista de projetos: não é de projeto nenhum, compara rodadas de teste de referências. */}
      <button className="ir-inicio ir-regua" aria-current={props.reguaAberta ? 'page' : undefined} onClick={props.aoRegua} title="A Régua: as rodadas de teste de cada referência, lado a lado" aria-label={r ? 'Régua' : undefined}>
        <span className="mais" aria-hidden="true">
          R
        </span>
        <span>
          <strong>Régua</strong>
          <small>rodadas de teste</small>
        </span>
      </button>
    </aside>
  )
}
