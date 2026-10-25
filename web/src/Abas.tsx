// A barra de abas da workstation: Visão geral fixa à esquerda, a Configuração
// logo depois quando aberta (pelo atalho da Visão geral; fecha no ×), uma aba por
// atividade (o quadrado diz o estado: cheio e claro quando espera você,
// pulsando quando roda, tracejado quando só registrada, vazio quando
// concluída) e o "+" no fim, que abre a aba de atividade nova. Como no
// navegador: × ou o botão do meio fecha a aba.

import { useEffect, useRef } from 'react'
import type { Resumo } from '../../compartilhado/tipos.ts'
import type { Ativa } from './abas.ts'
import { pede } from './Ficha.tsx'
import { ESTADO, projeto, sigla } from './formatos.ts'

function estadoDaAba(a: Resumo): string {
  if (pede(a)) return 'espera'
  if (a.local === 'backlog') return 'concluida'
  if (a.estado === 'executando' || a.estado === 'spec') return 'roda'
  return 'registrada'
}
const LEGENDA: Record<string, string> = { espera: 'espera você', concluida: 'concluída', roda: 'rodando', registrada: 'registrada' }

export function Abas(p: {
  apelido: string
  abas: Resumo[]
  ativa: Ativa
  registrado: boolean
  aoGeral: () => void
  config: boolean
  aoConfig: () => void
  aoFecharConfig: () => void
  aoAbrir: (slug: string) => void
  aoFechar: (a: Resumo) => void
  aoNova: () => void
}) {
  const barra = useRef<HTMLDivElement>(null)

  // A aba ativa sempre à vista, mesmo com a barra rolada.
  useEffect(() => {
    barra.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [p.ativa, p.abas.length])

  return (
    <nav className="abas" aria-label={`Abas da workstation ${projeto(p.apelido)}`}>
      <span className="ws" title={`Workstation ${projeto(p.apelido)}`}>
        {sigla(p.apelido)}
      </span>
      <div className="abas-trilho" role="tablist" ref={barra}>
        <button role="tab" className="aba geral" aria-selected={p.ativa === 'geral'} onClick={p.aoGeral}>
          <span className="aba-titulo">Visão geral</span>
        </button>
        {(p.config || p.ativa === 'config') && (
          <div
            className="aba geral aba-config"
            role="tab"
            aria-selected={p.ativa === 'config'}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault()
                p.aoFecharConfig()
              }
            }}
          >
            <button className="aba-abrir" onClick={p.aoConfig}>
              <span className="aba-titulo">Configuração</span>
            </button>
            <button className="aba-fechar" onClick={p.aoFecharConfig} aria-label="Fechar a aba Configuração" title="Fechar a aba">
              ×
            </button>
          </div>
        )}
        {p.abas.map((a) => {
          const estado = estadoDaAba(a)
          return (
            <div
              key={a.slug}
              className="aba"
              data-estado={estado}
              role="tab"
              aria-selected={p.ativa === a.slug}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  p.aoFechar(a)
                }
              }}
            >
              <button className="aba-abrir" onClick={() => p.aoAbrir(a.slug)} title={`${a.titulo} · ${a.respondida ? 'Respondida' : a.local === 'backlog' ? 'Concluída' : ESTADO[a.estado]}`}>
                <span className="marca-aba" aria-label={LEGENDA[estado]} />
                <span className="aba-titulo">{a.titulo}</span>
              </button>
              <button className="aba-fechar" onClick={() => p.aoFechar(a)} aria-label={`Fechar a aba ${a.titulo}`} title="Fechar a aba">
                ×
              </button>
            </div>
          )
        })}
        {p.registrado && (
          <button role="tab" className="aba nova-aba" aria-selected={p.ativa === 'nova'} onClick={p.aoNova} aria-label="Nova atividade" title="Nova atividade neste projeto">
            +
          </button>
        )}
      </div>
    </nav>
  )
}
