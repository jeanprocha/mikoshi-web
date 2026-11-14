// O Terminal e o Banco no celular: telas inteiras que reaproveitam as gavetas de hoje (`GavetaTerminal`, `GavetaBanco`) sem
// mexer nelas. A gaveta antiga só se mostra sob `.mesa.terminal-aberto ~ …` (a mesa não existe na casca), então o CSS de
// ferramentas.css a põe no fluxo da tela; aqui ficam a barra preta, o `h1` que recebe o foco e o encaixe na altura visível.

import { type RefObject, useEffect, useRef } from 'react'
import { GavetaBanco } from '../GavetaBanco.tsx'
import { GavetaTerminal } from '../GavetaTerminal.tsx'
import { projeto } from '../formatos.ts'
import { Barra } from './pecas.tsx'
import { voltar } from './rota.ts'
import './ferramentas.css'

/**
 * Com o teclado aberto o Chrome do celular costuma encolher só a janela visível, não a da página (a `.cel` segue com 100% da
 * altura e o teclado cobre o pé da tela, onde fica o xterm ou o botão de rodar). Este efeito copia a altura visível para
 * `--vv-alto` e o CSS limita a tela a ela; o xterm já reage à mudança de tamanho da própria caixa (ResizeObserver) e se ajusta.
 * Onde o navegador já encolhe a página, as duas alturas são iguais e a variável sai.
 */
function useAlturaVisivel(tela: RefObject<HTMLElement | null>, ativo: boolean) {
  useEffect(() => {
    const vv = window.visualViewport
    const el = tela.current
    if (!ativo || !vv || !el) return
    const medir = () => {
      if (Math.abs(vv.height - window.innerHeight) > 80) el.style.setProperty('--vv-alto', `${Math.round(vv.height)}px`)
      else el.style.removeProperty('--vv-alto')
    }
    medir()
    vv.addEventListener('resize', medir)
    return () => {
      vv.removeEventListener('resize', medir)
      el.style.removeProperty('--vv-alto')
    }
  }, [tela, ativo])
}

/**
 * O terminal. A casca o mantém montado depois da primeira abertura (os shells e as telas xterm vivem no componente), com
 * `aberto` falso quando outra tela está na frente: aí a tela sai do layout (`hidden`) e do foco e do toque (`inert`), como a
 * gaveta antiga fazia com `visibility: hidden`.
 */
export function TerminalDoCelular({ aberto }: { aberto: boolean }) {
  const tela = useRef<HTMLDivElement>(null)
  useAlturaVisivel(tela, aberto)
  return (
    <div className="c-tela c-ferr c-ferr--terminal" ref={tela} hidden={!aberto} inert={!aberto}>
      <Barra titulo="Terminal" lateral="na VPS" voltarPara="/" />
      <h1 className="c-so-leitor" tabIndex={-1}>
        Terminal na VPS
      </h1>
      <GavetaTerminal aberta={aberto} aoFechar={() => voltar('/')} />
    </div>
  )
}

/** O console SQL de um projeto. Não fica montado fora da tela: o SQL de cada ambiente já é guardado no navegador pela gaveta. */
export function BancoDoCelular({ apelido }: { apelido: string }) {
  const tela = useRef<HTMLDivElement>(null)
  useAlturaVisivel(tela, true)
  const volta = '/p/' + apelido
  return (
    <div className="c-tela c-ferr c-ferr--banco" ref={tela}>
      <Barra titulo="Banco" lateral={projeto(apelido)} voltarPara={volta} />
      <h1 className="c-so-leitor" tabIndex={-1}>
        Banco de dados de {projeto(apelido)}
      </h1>
      <GavetaBanco aberta apelido={apelido} aoFechar={() => voltar(volta)} />
    </div>
  )
}
