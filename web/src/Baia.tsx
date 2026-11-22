// A baia: só os projetos, um por linha. Clicar abre a página do projeto, com as
// atividades dele; o "+" no fim da linha abre a mesma página com o cursor no
// pedido de uma atividade nova. O projeto que tem atividade esperando o Jean
// sai da fila (deslocado, claro), como a ficha que pede você; o que tem a
// Arquiteta trabalhando ganha o ponto que pulsa. A marca MIKOSHI leva à home.
// O botão do topo recolhe a baia numa faixa estreita, só com as siglas e os
// mesmos sinais de estado; a escolha fica lembrada no navegador.
//
// No celular (31/10, pedido do Jean) a baia é só a barra do topo — o M (a home) e o botão do menu —, e o menu (projetos, novo
// projeto, Régua) abre como uma gaveta que vem da direita e cobre a altura toda; escolher qualquer coisa nele fecha a gaveta.

import { useEffect, useState } from 'react'
import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import type { Lista } from './dados.ts'
import { pede } from './Ficha.tsx'
import { projeto as nomeDoProjeto, sigla } from './formatos.ts'

type Linha = { apelido: string; registrado: ResumoProjeto | null; emCurso: number; esperam: number; concluidas: number }

/** A largura de celular: a mesma do @media (max-width: 860px) da folha de estilos. */
export const CELULAR = '(max-width: 860px)'
export function useCelular(): boolean {
  const [e, setE] = useState(() => typeof matchMedia === 'function' && matchMedia(CELULAR).matches)
  useEffect(() => {
    const m = matchMedia(CELULAR)
    const mudou = () => setE(m.matches)
    m.addEventListener('change', mudou)
    return () => m.removeEventListener('change', mudou)
  }, [])
  return e
}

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
  /** No celular: a gaveta do menu aberta. */
  menuAberto: boolean
  aoMenu: (aberto: boolean) => void
}) {
  const todas = linhas(props.lista, props.projetos)
  const celular = useCelular()
  // No celular a baia não recolhe: o menu inteiro mora na gaveta.
  const r = props.recolhida && !celular
  const aberto = celular && props.menuAberto
  const { aoMenu } = props
  // Escolher qualquer coisa no menu do celular fecha a gaveta.
  const e = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
    if (celular) aoMenu(false)
    fn(...a)
  }
  useEffect(() => {
    if (!aberto) return
    const esc = (ev: KeyboardEvent) => ev.key === 'Escape' && aoMenu(false)
    addEventListener('keydown', esc)
    setTimeout(() => document.querySelector<HTMLElement>('.baia-menu .proj')?.focus(), 60)
    return () => removeEventListener('keydown', esc)
  }, [aberto, aoMenu])
  // Passou para tela larga com a gaveta aberta: ela fecha.
  useEffect(() => {
    if (!celular && props.menuAberto) aoMenu(false)
  }, [celular, props.menuAberto, aoMenu])
  return (
    <aside className="baia" aria-label="Projetos" data-recolhida={r || undefined}>
      <div className="topo">
        <button className="marca" onClick={e(props.aoInicio)} title="Início: todos os projetos e o pedido de uma atividade nova">
          {r || celular ? 'M' : 'MIKOSHI'}
        </button>
        {!r && !celular && (
          <span className="relogio" title={props.conexao === 'reconectando' ? 'Sem conexão com o servidor; tentando de novo' : undefined}>
            {props.conexao === 'reconectando' ? 'reconectando…' : new Date(props.agora).toLocaleTimeString('pt-BR')}
          </span>
        )}
        {celular ? (
          <button className="recolher abrir-menu" onClick={() => aoMenu(true)} aria-expanded={aberto} aria-controls="baia-menu" aria-label="Abrir o menu: projetos e Régua">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2 4h12M2 8h12M2 12h12" fill="none" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </button>
        ) : (
          <button className="recolher" onClick={props.aoRecolher} aria-expanded={!r} aria-label={r ? 'Expandir o menu' : 'Recolher o menu'} title={`${r ? 'Expandir' : 'Recolher'} o menu (tecla [)`}>
            {r ? '»' : '«'}
          </button>
        )}
      </div>
      {aberto && <div className="veu-menu" aria-hidden="true" onClick={() => aoMenu(false)} />}
      <div className="baia-menu" id="baia-menu" data-aberto={aberto || undefined} role={celular ? 'dialog' : undefined} aria-modal={aberto || undefined} aria-label={celular ? 'Menu' : undefined} inert={celular && !aberto}>
      {celular && (
        <div className="baia-menu-cab">
          <strong>Menu</strong>
          <span className="relogio">{props.conexao === 'reconectando' ? 'reconectando…' : new Date(props.agora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
          <button className="recolher" onClick={() => aoMenu(false)} aria-label="Fechar o menu">
            ×
          </button>
        </div>
      )}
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
                  onClick={e(() => props.aoProjeto(l.apelido))}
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
                  <button className="novo" onClick={e(() => props.aoNovaNo(l.apelido))} title={`Iniciar uma task em ${nome}`} aria-label={`Iniciar uma task em ${nome}`}>
                    +
                  </button>
                )}
              </li>
            )
          })}
          {props.projetos && (
            <li className="linha-projeto linha-novo-projeto">
              <button className="proj novo-projeto" onClick={e(props.aoNovoProjeto)} title="Criar um projeto novo" aria-label={r ? 'Novo projeto' : undefined}>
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
      <button className="ir-inicio ir-regua" aria-current={props.reguaAberta ? 'page' : undefined} onClick={e(props.aoRegua)} title="A Régua: as rodadas de teste de cada referência, lado a lado" aria-label={r ? 'Régua' : undefined}>
        <span className="mais" aria-hidden="true">
          R
        </span>
        <span>
          <strong>Régua</strong>
          <small>rodadas de teste</small>
        </span>
      </button>
      </div>
    </aside>
  )
}
