// O endereço da tela e as View Transitions entre telas. Cada projeto é uma
// workstation (uma por vez na tela) e cada atividade é uma aba dentro dela:
//   /                  a home: todas as workstations e o pedido escolhendo o projeto
//   /p/<apelido>       a workstation na aba Visão geral
//   /p/<apelido>/nova  a workstation na aba de atividade nova (o "+")
//   /p/<apelido>/config[/<seção>] a workstation na aba Configuração, numa seção
//   /a/<slug>          a workstation da atividade, com a aba dela aberta
//   /regua[/<referencia>] a Régua (G30): as rodadas de teste de cada referência, lado a lado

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

// 30/10 (docs/CONVERSA-NA-WEB.md): `/p/<apelido>/conversa` é a aba Conversa do projeto — o Claude Code puro, na VPS, dentro da web.
export type Rota = { tipo: 'inicio' } | { tipo: 'projeto'; apelido: string } | { tipo: 'nova'; apelido: string } | { tipo: 'config'; apelido: string; secao?: string } | { tipo: 'conversa'; apelido: string } | { tipo: 'atividade'; slug: string } | { tipo: 'regua'; referencia?: string }

function doEndereco(): Rota {
  const g = /^\/regua(?:\/([A-Za-z0-9][A-Za-z0-9._-]{0,79}))?\/?$/.exec(location.pathname)
  if (g) return g[1] ? { tipo: 'regua', referencia: g[1] } : { tipo: 'regua' }
  const a = /^\/a\/([a-z0-9][a-z0-9-]{0,159})\/?$/.exec(location.pathname)
  if (a) return { tipo: 'atividade', slug: a[1]! }
  const p = /^\/p\/([a-z0-9][a-z0-9._-]{0,40})(?:\/(nova|config|conversa)(?:\/([a-z]{1,20}))?)?\/?$/.exec(location.pathname)
  if (p) return p[2] === 'nova' ? { tipo: 'nova', apelido: p[1]! } : p[2] === 'config' ? { tipo: 'config', apelido: p[1]!, ...(p[3] ? { secao: p[3] } : {}) } : p[2] === 'conversa' ? { tipo: 'conversa', apelido: p[1]! } : { tipo: 'projeto', apelido: p[1]! }
  return { tipo: 'inicio' }
}

const caminho = (r: Rota) =>
  r.tipo === 'regua' ? (r.referencia ? `/regua/${r.referencia}` : '/regua') : r.tipo === 'atividade' ? `/a/${r.slug}` : r.tipo === 'projeto' ? `/p/${r.apelido}` : r.tipo === 'nova' ? `/p/${r.apelido}/nova` : r.tipo === 'conversa' ? `/p/${r.apelido}/conversa` : r.tipo === 'config' ? `/p/${r.apelido}/config${r.secao ? `/${r.secao}` : ''}` : '/'

export function useRota(): [Rota, (r: Rota, substituir?: boolean) => void] {
  const [rota, setRota] = useState<Rota>(doEndereco)
  useEffect(() => {
    const voltar = () => transicao(() => setRota(doEndereco()))
    addEventListener('popstate', voltar)
    return () => removeEventListener('popstate', voltar)
  }, [])
  const ir = (nova: Rota, substituir = false) => {
    if (caminho(nova) === caminho(rota)) return
    const url = `${caminho(nova)}${location.search}`
    if (substituir) {
      history.replaceState(null, '', url)
      setRota(nova)
      return
    }
    history.pushState(null, '', url)
    transicao(() => setRota(nova))
  }
  return [rota, ir]
}

/**
 * Vai a um endereço da própria tela sem recarregar, de quem não tem o `ir` do App (um link dentro da Frequência ou da ficha).
 * Empilha o endereço e avisa o `useRota` pelo mesmo evento que o botão Voltar dispara.
 */
export function irPara(caminhoNovo: string) {
  if (location.pathname === caminhoNovo) return
  history.pushState(null, '', `${caminhoNovo}${location.search}`)
  dispatchEvent(new PopStateEvent('popstate'))
}
