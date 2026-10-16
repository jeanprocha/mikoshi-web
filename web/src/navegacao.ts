// Endereço da atividade aberta (/a/<slug>) e as View Transitions entre telas.

import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'

const reduz = matchMedia('(prefers-reduced-motion: reduce)')
// `?sem-transicao` desliga as View Transitions (capturas de tela, painel oculto).
const desligada = new URLSearchParams(location.search).has('sem-transicao')

/** Muda o DOM dentro de uma View Transition quando o navegador e a preferência deixam. */
export function transicao(fn: () => void) {
  const doc = document as Document & { startViewTransition?: (f: () => void) => unknown }
  if (!doc.startViewTransition || reduz.matches || desligada || document.visibilityState !== 'visible') return fn()
  doc.startViewTransition(() => flushSync(fn))
}

const doEndereco = () => {
  const m = /^\/a\/([a-z0-9][a-z0-9-]{0,159})\/?$/.exec(location.pathname)
  return m ? m[1]! : null
}

export function useSlug(): [string | null, (slug: string, substituir?: boolean) => void] {
  const [slug, setSlug] = useState<string | null>(doEndereco)
  useEffect(() => {
    const voltar = () => transicao(() => setSlug(doEndereco()))
    addEventListener('popstate', voltar)
    return () => removeEventListener('popstate', voltar)
  }, [])
  const ir = (novo: string, substituir = false) => {
    if (novo === slug) return
    const url = `/a/${novo}${location.search}`
    if (substituir) {
      history.replaceState(null, '', url)
      setSlug(novo)
      return
    }
    history.pushState(null, '', url)
    transicao(() => setSlug(novo))
  }
  return [slug, ir]
}
