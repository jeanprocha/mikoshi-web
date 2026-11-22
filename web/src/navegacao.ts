// O endereço da tela e as View Transitions entre telas. Cada projeto é uma
// workstation (uma por vez na tela) e cada atividade é uma aba dentro dela:
//   /                  a home: todas as workstations e o pedido escolhendo o projeto
//   /p/<apelido>       a workstation na aba Visão geral
//   /p/<apelido>/t/<id> a workstation na aba de uma task (T1, P3, 22276, 22276.4)
//   /p/<apelido>/nova  a workstation na aba de atividade nova (o "+")
//   /p/<apelido>/config[/<seção>] a workstation na aba Configuração, numa seção
//   /a/<slug>          a workstation da atividade, com a aba dela aberta
//   /regua[/<referencia>] a Régua (G30): as rodadas de teste de cada referência, lado a lado

import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { caminho, doCaminho, type Rota } from './rotas.ts'

const reduz = matchMedia('(prefers-reduced-motion: reduce)')
// `?sem-transicao` desliga as View Transitions (capturas de tela, painel oculto).
const desligada = new URLSearchParams(location.search).has('sem-transicao')

/** Muda o DOM dentro de uma View Transition quando o navegador e a preferência deixam. */
export function transicao(fn: () => void) {
  const doc = document as Document & { startViewTransition?: (f: () => void) => unknown }
  if (!doc.startViewTransition || reduz.matches || desligada || document.visibilityState !== 'visible') return fn()
  doc.startViewTransition(() => flushSync(fn))
}

export type { Rota }

export function useRota(): [Rota, (r: Rota, substituir?: boolean) => void] {
  const [rota, setRota] = useState<Rota>(() => doCaminho(location.pathname))
  useEffect(() => {
    const voltar = () => transicao(() => setRota(doCaminho(location.pathname)))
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
