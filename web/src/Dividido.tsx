// A tela dividida em dois lados com o divisor no meio (31/10): o chat à esquerda e, à direita, o conteúdo da tela (home,
// projeto ou a Linha de passos da atividade). O divisor se arrasta para dar mais largura a um lado; duplo clique volta ao meio;
// com o foco nele, as setas ← → ajustam. A largura é uma só para as três telas e fica lembrada no navegador. Em tela estreita
// os lados empilham e o divisor some. No celular (31/10, pedido do Jean) aparece um lado por vez — a página primeiro — e uma
// barra embaixo troca entre a página e o chat; os dois lados seguem montados (o chat não perde o que estava escrito).

import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from 'react'

const CHAVE = 'mikoshi-web:divisao'
/** O lado esquerdo vai de um quarto a três quartos da largura. */
const MIN = 25
const MAX = 75
const MEIO = 50

const limitar = (n: number) => Math.min(MAX, Math.max(MIN, n))

function lembrada(): number {
  try {
    const n = Number(localStorage.getItem(CHAVE))
    return Number.isFinite(n) && n >= MIN && n <= MAX ? n : MEIO
  } catch {
    return MEIO
  }
}

function guardar(n: number) {
  try {
    localStorage.setItem(CHAVE, String(Math.round(n * 10) / 10))
  } catch {
    /* sem armazenamento: vale só nesta página */
  }
}

export function Dividido(p: { className?: string; esquerda: ReactNode; direita: ReactNode; /** O nome do lado da página na barra do celular. */ rotulo?: string }) {
  const [esq, setEsq] = useState(lembrada)
  const [lado, setLado] = useState<'pagina' | 'chat'>('pagina')
  const [arrastando, setArrastando] = useState(false)
  const raiz = useRef<HTMLDivElement>(null)
  const atual = useRef(esq)
  atual.current = esq

  const mudar = (n: number) => {
    const v = limitar(n)
    atual.current = v
    setEsq(v)
  }

  function descer(e: PointerEvent<HTMLDivElement>) {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setArrastando(true)
  }
  function mover(e: PointerEvent<HTMLDivElement>) {
    if (!arrastando || !raiz.current) return
    const r = raiz.current.getBoundingClientRect()
    if (r.width > 0) mudar(((e.clientX - r.left) / r.width) * 100)
  }
  function soltar() {
    if (!arrastando) return
    setArrastando(false)
    guardar(atual.current)
  }
  function tecla(e: KeyboardEvent<HTMLDivElement>) {
    const passo = e.shiftKey ? 8 : 2
    if (e.key === 'ArrowLeft') mudar(atual.current - passo)
    else if (e.key === 'ArrowRight') mudar(atual.current + passo)
    else if (e.key === 'Home') mudar(MIN)
    else if (e.key === 'End') mudar(MAX)
    else if (e.key === 'Enter') mudar(MEIO)
    else return
    e.preventDefault()
    guardar(atual.current)
  }

  return (
    <>
    <div ref={raiz} className={`dividido${p.className ? ` ${p.className}` : ''}`} data-lado={lado} data-arrastando={arrastando || undefined} style={{ '--e': `${esq}fr`, '--d': `${100 - esq}fr` } as React.CSSProperties}>
      {p.esquerda}
      <div
        className="divisor"
        role="separator"
        aria-orientation="vertical"
        aria-label="Largura dos dois lados"
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={Math.round(esq)}
        tabIndex={0}
        title="Arraste para ajustar a largura dos lados. Duplo clique volta ao meio."
        onPointerDown={descer}
        onPointerMove={mover}
        onPointerUp={soltar}
        onPointerCancel={soltar}
        onDoubleClick={() => {
          mudar(MEIO)
          guardar(MEIO)
        }}
        onKeyDown={tecla}
      />
      {p.direita}
    </div>
    <nav className="troca-lado" aria-label="Trocar entre a página e o chat">
      <button aria-pressed={lado === 'pagina'} onClick={() => setLado('pagina')}>
        {p.rotulo ?? 'Página'}
      </button>
      <button aria-pressed={lado === 'chat'} onClick={() => setLado('chat')}>
        Chat
      </button>
    </nav>
    </>
  )
}
