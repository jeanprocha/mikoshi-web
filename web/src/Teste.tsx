// As peças pequenas do modo teste (G30) que aparecem em várias telas: o selo TESTE e o link para a página Régua.

import type { MouseEvent, ReactNode } from 'react'
import { seloDoTeste, type TesteDaAtividade } from '../../compartilhado/teste.ts'
import { irPara } from './navegacao.ts'

/**
 * "TESTE · rodada 2 · até merge". Contorno cheio e tinta da própria ficha (nada de cor nem de tracejado, que é da ficha
 * registrada): o estado se diz em texto e em caixa alta condensada, como os outros selos.
 */
export function SeloTeste({ teste, className = '' }: { teste: Pick<TesteDaAtividade, 'rodada' | 'ate'>; className?: string }) {
  return (
    <span className={`selo-teste ${className}`.trim()} title="Rodada de teste: um dublê responde os cartões e a plataforma mede em vez de pedir o merge">
      {seloDoTeste(teste)}
    </span>
  )
}

/**
 * Um link para a Régua (ou para a régua de uma referência) que navega sem recarregar. Clique com Ctrl/Cmd/botão do meio
 * segue o comportamento do navegador (nova aba), por isso é um `<a>` de verdade.
 */
export function LinkDaRegua({ referencia, children, className }: { referencia?: string | null; children: ReactNode; className?: string }) {
  const href = referencia ? `/regua/${referencia}` : '/regua'
  const ir = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    irPara(href)
  }
  return (
    <a className={className ?? 'link'} href={href} onClick={ir}>
      {children}
    </a>
  )
}
