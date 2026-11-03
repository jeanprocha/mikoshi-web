// 03/11 (pedido do Jean): quando o login do Cloudflare Access expira, toda chamada à /api volta como um desvio para a página
// de login (outro domínio) — o fetch falhava com "Não consegui falar com o servidor" e parecia que a Mikoshi tinha caído. A
// guarda aqui reconhece o desvio, marca "login expirado" uma vez para a tela inteira (a faixa no topo pede para recarregar)
// e as mensagens de erro passam a dizer o que de fato aconteceu.
//
// `ehLoginExpirado` é pura (o teste a cobre); `instalarGuardaDoLogin` troca o `fetch` do navegador, no main.tsx, antes da tela.

/** O que o fetch devolveu, só o que a regra olha. */
export type RespostaVista = { type: string; status: number; contentType: string | null }

/**
 * A resposta é o Access pedindo login? Um desvio (com `redirect: 'manual'` o navegador o devolve opaco, status 0) ou um 401/403
 * que não é JSON — a /api da Mikoshi sempre responde JSON, inclusive nas recusas; a página de bloqueio do Access é HTML.
 */
export function ehLoginExpirado(r: RespostaVista): boolean {
  if (r.type === 'opaqueredirect') return true
  return (r.status === 401 || r.status === 403) && !(r.contentType ?? '').includes('json')
}

/** Só as chamadas da própria /api passam pela guarda (o resto — CDN, fontes — segue como sempre). */
export function ehDaApi(url: string, origem: string): boolean {
  try {
    const u = new URL(url, origem)
    return u.origin === origem && u.pathname.startsWith('/api/')
  } catch {
    return false
  }
}

let expirado = false
const ouvintes = new Set<() => void>()

/** O login expirou nesta página (só volta a `false` recarregando, que é o remédio). */
export const loginExpirado = (): boolean => expirado

export function marcarLoginExpirado() {
  if (expirado) return
  expirado = true
  for (const o of ouvintes) o()
}

/** Para o `useSyncExternalStore` da faixa. */
export function ouvirLogin(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte)
  return () => ouvintes.delete(ouvinte)
}

/** A frase das recusas por rede: com o login expirado, diz isso em vez do "não consegui falar com o servidor". */
export function semServidor(complemento = ''): string {
  const resto = complemento ? ` ${complemento}` : ''
  return expirado ? `O login do Cloudflare expirou: recarregue a página e entre de novo.${resto}` : `Não consegui falar com o servidor.${resto}`
}

/** O erro que a guarda lança no lugar da resposta do Access: quem chamou cai no mesmo caminho de "sem servidor". */
export class LoginExpirado extends TypeError {
  constructor() {
    super('O login do Cloudflare expirou: recarregue a página e entre de novo.')
  }
}

/**
 * Troca o `fetch` da página: as chamadas à /api vão com `redirect: 'manual'` (o desvio para o login não é seguido — seguido, o
 * navegador o barra por CORS e sobra um erro mudo). Viu o login: marca e lança `LoginExpirado`. Uma falha de rede comum
 * pergunta à /api/saude, também sem seguir desvio, se era o login.
 */
/** O que a guarda usa da janela: o fetch e a origem. Tipo mínimo, para o teste (sem DOM) passar uma janela de mentira. */
export type Janela = { fetch: typeof fetch; location: { origin: string } }

export function instalarGuardaDoLogin(w: Janela = globalThis as unknown as Janela) {
  const original = w.fetch.bind(w)
  const conferir = async () => {
    try {
      const r = await original('/api/saude', { redirect: 'manual' })
      if (ehLoginExpirado({ type: r.type, status: r.status, contentType: r.headers.get('content-type') })) marcarLoginExpirado()
    } catch {
      // sem rede de verdade: não é o login
    }
  }
  w.fetch = async (entrada: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
    if (!ehDaApi(url, w.location.origin)) return original(entrada, init)
    let r: Response
    try {
      r = await original(entrada, { ...init, redirect: init?.redirect ?? 'manual' })
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') void conferir()
      throw err
    }
    if (ehLoginExpirado({ type: r.type, status: r.status, contentType: r.headers.get('content-type') })) {
      marcarLoginExpirado()
      throw new LoginExpirado()
    }
    return r
  }
}
