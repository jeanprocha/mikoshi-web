// O endereço da casca do celular. O caminho é o mesmo da mesa (/, /p/<apelido>, /p/<apelido>/nova, /a/<slug>), para um link
// aberto no computador cair na mesma coisa. O que só existe no celular (as abas do pé e as partes da atividade) vai depois do
// `#`, que a mesa ignora: /#conversar, /#pedir, /#ler, /a/<slug>#pedido, #conversa, #docs e #doc=<caminho>.

import { type AnchorHTMLAttributes, createElement, useEffect, useState } from 'react'

export type ParteDaAtividade = 'resumo' | 'pedido' | 'conversa' | 'docs'

export type Visao =
  | { tela: 'inicio' }
  | { tela: 'conversar' }
  | { tela: 'ler' }
  | { tela: 'pedir'; apelido: string | null }
  | { tela: 'projeto'; apelido: string }
  | { tela: 'atividade'; slug: string; parte: ParteDaAtividade; doc: string | null }
  /** Configuração e Régua ainda não têm tela no celular: seguem na mesa. */
  | { tela: 'mesa' }

export function visaoDoEndereco(): Visao {
  const caminho = location.pathname
  const marca = decodeURIComponent(location.hash.slice(1))
  const a = /^\/a\/([a-z0-9][a-z0-9-]{0,159})\/?$/.exec(caminho)
  if (a) {
    const slug = a[1]!
    if (marca.startsWith('doc=')) return { tela: 'atividade', slug, parte: 'docs', doc: marca.slice(4) }
    const parte: ParteDaAtividade = marca === 'pedido' || marca === 'conversa' || marca === 'docs' ? marca : 'resumo'
    return { tela: 'atividade', slug, parte, doc: null }
  }
  const p = /^\/p\/([a-z0-9][a-z0-9._-]{0,40})(?:\/(nova|config|conversa)(?:\/[a-z]{1,20})?)?\/?$/.exec(caminho)
  if (p) return p[2] === 'nova' ? { tela: 'pedir', apelido: p[1]! } : p[2] === 'config' ? { tela: 'mesa' } : { tela: 'projeto', apelido: p[1]! }
  if (/^\/regua(\/|$)/.test(caminho)) return { tela: 'mesa' }
  if (marca === 'conversar') return { tela: 'conversar' }
  if (marca === 'ler') return { tela: 'ler' }
  if (marca === 'pedir') return { tela: 'pedir', apelido: null }
  return { tela: 'inicio' }
}

const aqui = () => location.pathname + location.hash
/** Quantos passos a pessoa deu dentro da casca: com zero, "voltar" não tem para onde ir no histórico e usa o padrão da tela. */
const fundo = (): number => (typeof history.state?.cel === 'number' ? history.state.cel : 0)

/** Vai a um endereço da casca sem recarregar. Mantém o `?…` (as capturas de tela usam `?sem-transicao`). */
export function ir(para: string, substituir = false) {
  if (para === aqui()) return
  const [caminho = '/', marca] = para.split('#')
  const url = `${caminho}${location.search}${marca ? `#${marca}` : ''}`
  if (substituir) history.replaceState({ cel: fundo() }, '', url)
  else history.pushState({ cel: fundo() + 1 }, '', url)
  dispatchEvent(new PopStateEvent('popstate'))
}

/** Volta para a tela de onde a pessoa veio; aberta direto por um link, vai para o padrão dela. */
export function voltar(padrao: string) {
  if (fundo() > 0) history.back()
  else ir(padrao, true)
}

export function useVisao(): Visao {
  const [visao, setVisao] = useState<Visao>(visaoDoEndereco)
  useEffect(() => {
    const ler = () => setVisao(visaoDoEndereco())
    addEventListener('popstate', ler)
    addEventListener('hashchange', ler)
    return () => {
      removeEventListener('popstate', ler)
      removeEventListener('hashchange', ler)
    }
  }, [])
  return visao
}

/** Um link de verdade (abre em outra aba, copia o endereço) que, no toque comum, troca de tela sem recarregar. */
export function Elo({ para, onClick, ...resto }: { para: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return createElement('a', {
    ...resto,
    href: para,
    onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
      onClick?.(e)
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      ir(para)
    }
  })
}

/** O largura em que a casca do celular entra: a mesma em que a mesa já virava uma coluna só. */
export const CONSULTA_CELULAR = '(max-width: 860px)'

export function useCelular(): boolean {
  const [celular, setCelular] = useState(() => matchMedia(CONSULTA_CELULAR).matches)
  useEffect(() => {
    const m = matchMedia(CONSULTA_CELULAR)
    const ouvir = () => setCelular(m.matches)
    m.addEventListener('change', ouvir)
    return () => m.removeEventListener('change', ouvir)
  }, [])
  return celular
}
