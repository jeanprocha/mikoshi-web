// O painel da sessão PRINCIPAL (§11 R1 e R6 de docs/CONVERSA-NA-WEB.md): a mesma conversa do Claude Code, sempre à vista,
// na home e em qualquer projeto, num painel à direita da altura da tela. Cada mensagem vai com a etiqueta de onde o Jean
// está (`contexto`). Recolhe numa faixa estreita (a tecla ]); a largura se arrasta pela alça da borda e fica lembrada no
// navegador. Na tela da atividade o painel some: o chat ali é o da atividade.

import { useEffect, useRef, useState } from 'react'
import type { ContextoDaConversa } from '../../compartilhado/tipos.ts'
import { Conversa, situacao } from './Conversa.tsx'
import { useConversa } from './dados.ts'

export const CHAVE_PRINCIPAL = 'principal'
const CHAVE_LARGURA = 'mikoshi-web:painel-largura'
const MIN = 320
const MAX = 760
const PADRAO = 440

function lerLargura(): number {
  try {
    const n = Number(localStorage.getItem(CHAVE_LARGURA))
    return Number.isFinite(n) && n >= MIN && n <= MAX ? n : PADRAO
  } catch {
    return PADRAO
  }
}

export function PainelPrincipal(p: { contexto: ContextoDaConversa; agora: number; recolhido: boolean; aoAlternar: () => void }) {
  const dados = useConversa(CHAVE_PRINCIPAL)
  const [largura, setLargura] = useState(lerLargura)
  const [arrastando, setArrastando] = useState(false)
  const alca = useRef<HTMLDivElement>(null)
  const sit = situacao(dados.estado)

  // A alça: arrastar muda a largura (a borda esquerda do painel); soltar grava.
  useEffect(() => {
    const a = alca.current
    if (!a) return
    let viva = false
    const mover = (e: PointerEvent) => {
      if (!viva) return
      setLargura(Math.min(MAX, Math.max(MIN, Math.round(window.innerWidth - e.clientX))))
    }
    const soltar = () => {
      if (!viva) return
      viva = false
      setArrastando(false)
      setLargura((l) => {
        try {
          localStorage.setItem(CHAVE_LARGURA, String(l))
        } catch {
          /* sem armazenamento: vale só nesta página */
        }
        return l
      })
    }
    const descer = (e: PointerEvent) => {
      e.preventDefault()
      viva = true
      setArrastando(true)
      a.setPointerCapture(e.pointerId)
    }
    a.addEventListener('pointerdown', descer)
    a.addEventListener('pointermove', mover)
    a.addEventListener('pointerup', soltar)
    a.addEventListener('pointercancel', soltar)
    return () => {
      a.removeEventListener('pointerdown', descer)
      a.removeEventListener('pointermove', mover)
      a.removeEventListener('pointerup', soltar)
      a.removeEventListener('pointercancel', soltar)
    }
  }, [p.recolhido])

  const r = p.recolhido
  return (
    <aside className="painel" aria-label="Conversa principal" data-recolhido={r || undefined} data-arrastando={arrastando || undefined} style={{ '--painel-l': `${largura}px` } as React.CSSProperties}>
      {r ? (
        <button className="painel-trilho" onClick={p.aoAlternar} aria-expanded={false} title="Abrir a conversa principal (tecla ])">
          <i className="bolinha" data-cor={sit.cor} aria-hidden="true" />
          <span className="painel-trilho-rotulo">Conversa</span>
          {dados.estado?.perguntaAberta ? <b className="painel-aviso">espera você</b> : dados.estado?.turnoEmCurso ? <b className="painel-aviso trabalhando">trabalhando</b> : null}
        </button>
      ) : (
        <>
          <div ref={alca} className="painel-alca" role="separator" aria-orientation="vertical" aria-label="Largura do painel da conversa" title="Arraste para mudar a largura" />
          <Conversa
            chave={CHAVE_PRINCIPAL}
            dados={dados}
            contexto={p.contexto}
            titulo="Conversa principal"
            descricao="Claude Code na VPS: a mesma conversa na home e em todos os projetos."
            agora={p.agora}
            vazio={{ titulo: 'Nada nesta conversa ainda.', texto: 'Escreva embaixo: a primeira mensagem abre a sessão principal do Claude Code na VPS. Ela sabe em que tela você está.' }}
            acoes={
              <button className="recolher" onClick={p.aoAlternar} aria-expanded={true} aria-label="Recolher a conversa" title="Recolher a conversa (tecla ])">
                »
              </button>
            }
          />
        </>
      )}
    </aside>
  )
}
