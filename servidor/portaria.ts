// A portaria da internet (31/10): a Mikoshi web abre em https://app.mikoshi-vps.dev pelo Cloudflare Tunnel, atrás do Cloudflare
// Access (só o Jean, login GitHub com 2FA). O Access já barra quem não entrou, e o cloudflared confere o token na rota ("Protect
// with Access"); esta é a terceira conferência, do lado da própria Mikoshi: todo pedido que chegou pela Cloudflare tem de trazer
// um token do Access válido — assinado pelas chaves do time, para esta aplicação (AUD), dentro da validade e, se a configuração
// listar e-mails, de um deles. Se a rota um dia perder a proteção, a Mikoshi continua fechada.
//
// Pedidos que não vêm pela Cloudflare (o túnel SSH do PC, 127.0.0.1) seguem como antes: a VPS só escuta em 127.0.0.1, então só
// chega aqui quem está na própria VPS ou no túnel SSH — e escrever continua pedindo a chave do navegador.
//
// A configuração é `~/acessos/_web/access.json` ({ "equipe": "mikoshi-vps", "aud": "<tag>", "emails": ["..."] }), nada secreto.
// Sem ela, todo pedido pela Cloudflare é recusado (fecha por padrão).

import { createPublicKey, type JsonWebKey, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'

export type ConfigAccess = { equipe: string; aud: string; emails: string[] }
export type ResultadoPortaria = { ok: true; email: string | null } | { ok: false; motivo: string }
/** Devolve as chaves públicas do time (o JWKS de `<equipe>.cloudflareaccess.com/cdn-cgi/access/certs`). Injetável no teste. */
export type BuscarChaves = (equipe: string) => Promise<JsonWebKey[]>
export type Portaria = (req: IncomingMessage) => Promise<ResultadoPortaria>

const EQUIPE_RE = /^[a-z0-9][a-z0-9-]{0,62}$/
const AUD_RE = /^[a-f0-9]{64}$/
/** Folga para relógios um pouco diferentes (segundos). */
const FOLGA_S = 60

export function lerConfigAccess(raiz: string): ConfigAccess | null {
  try {
    const j = JSON.parse(readFileSync(join(raiz, 'acessos', '_web', 'access.json'), 'utf8')) as Partial<ConfigAccess>
    if (typeof j.equipe !== 'string' || !EQUIPE_RE.test(j.equipe) || typeof j.aud !== 'string' || !AUD_RE.test(j.aud)) return null
    const emails = Array.isArray(j.emails) ? j.emails.filter((e): e is string => typeof e === 'string').map((e) => e.toLowerCase()) : []
    return { equipe: j.equipe, aud: j.aud, emails }
  } catch {
    return null
  }
}

/** O pedido passou pela Cloudflare? A borda dela sempre põe estes cabeçalhos, e quem está fora não consegue tirá-los. */
export function veioPelaCloudflare(req: IncomingMessage): boolean {
  const h = req.headers
  return h['cf-ray'] !== undefined || h['cf-connecting-ip'] !== undefined || h['cf-visitor'] !== undefined || h['cf-access-jwt-assertion'] !== undefined
}

function tokenDo(req: IncomingMessage): string | null {
  const h = req.headers['cf-access-jwt-assertion']
  if (typeof h === 'string' && h) return h
  const cookie = req.headers.cookie ?? ''
  const m = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(cookie)
  return m ? decodeURIComponent(m[1]!) : null
}

const b64url = (s: string) => Buffer.from(s, 'base64url')
function json64(s: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(b64url(s).toString('utf8')) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Confere um token do Access contra a configuração e as chaves do time. Não lança: todo problema vira um motivo. */
export async function conferirToken(token: string, cfg: ConfigAccess, chaves: (kid: string) => Promise<JsonWebKey | null>, agoraS: number): Promise<ResultadoPortaria> {
  const partes = token.split('.')
  if (partes.length !== 3) return { ok: false, motivo: 'token malformado' }
  const [h64, p64, s64] = partes as [string, string, string]
  const cab = json64(h64)
  const corpo = json64(p64)
  if (!cab || !corpo) return { ok: false, motivo: 'token malformado' }
  if (cab.alg !== 'RS256') return { ok: false, motivo: `algoritmo ${String(cab.alg)} não aceito` }
  if (typeof cab.kid !== 'string') return { ok: false, motivo: 'token sem kid' }
  const jwk = await chaves(cab.kid)
  if (!jwk) return { ok: false, motivo: 'chave do token desconhecida' }
  let assinaturaOk = false
  try {
    assinaturaOk = verify('RSA-SHA256', Buffer.from(`${h64}.${p64}`), createPublicKey({ key: jwk, format: 'jwk' }), b64url(s64))
  } catch {
    assinaturaOk = false
  }
  if (!assinaturaOk) return { ok: false, motivo: 'assinatura inválida' }
  if (corpo.iss !== `https://${cfg.equipe}.cloudflareaccess.com`) return { ok: false, motivo: 'emissor errado' }
  const aud = Array.isArray(corpo.aud) ? corpo.aud : [corpo.aud]
  if (!aud.includes(cfg.aud)) return { ok: false, motivo: 'token de outra aplicação' }
  if (typeof corpo.exp !== 'number' || corpo.exp + FOLGA_S < agoraS) return { ok: false, motivo: 'token vencido' }
  if (typeof corpo.nbf === 'number' && corpo.nbf - FOLGA_S > agoraS) return { ok: false, motivo: 'token ainda não vale' }
  const email = typeof corpo.email === 'string' ? corpo.email.toLowerCase() : null
  if (cfg.emails.length && (!email || !cfg.emails.includes(email))) return { ok: false, motivo: `e-mail ${email ?? '(nenhum)'} fora da lista` }
  return { ok: true, email }
}

export const buscarChavesDeVerdade: BuscarChaves = async (equipe) => {
  const r = await fetch(`https://${equipe}.cloudflareaccess.com/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw new Error(`certs ${r.status}`)
  const j = (await r.json()) as { keys?: JsonWebKey[] }
  return Array.isArray(j.keys) ? j.keys : []
}

/**
 * A portaria: lê a configuração a cada pedido (mudar o arquivo vale na hora) e guarda as chaves do time por uma hora; um kid
 * desconhecido busca de novo (a Cloudflare troca as chaves de tempos em tempos), no máximo uma vez a cada 30 s.
 */
export function criarPortaria(raiz: string, buscar: BuscarChaves = buscarChavesDeVerdade, agora: () => number = Date.now): Portaria {
  let cache: { equipe: string; em: number; chaves: Map<string, JsonWebKey> } | null = null
  let ultimaBusca = 0
  async function chave(equipe: string, kid: string): Promise<JsonWebKey | null> {
    const t = agora()
    const velho = !cache || cache.equipe !== equipe || t - cache.em > 3_600_000
    if (velho || (!cache!.chaves.has(kid) && t - ultimaBusca > 30_000)) {
      ultimaBusca = t
      const lista = await buscar(equipe)
      cache = { equipe, em: t, chaves: new Map(lista.filter((k) => typeof k.kid === 'string').map((k) => [k.kid as string, k])) }
    }
    return cache!.chaves.get(kid) ?? null
  }
  return async (req) => {
    const cfg = lerConfigAccess(raiz)
    if (!cfg) return { ok: false, motivo: 'acesso pela internet não configurado (~/acessos/_web/access.json)' }
    const token = tokenDo(req)
    if (!token) return { ok: false, motivo: 'sem token do Access' }
    try {
      return await conferirToken(token, cfg, (kid) => chave(cfg.equipe, kid), Math.floor(agora() / 1000))
    } catch (e) {
      return { ok: false, motivo: `não consegui buscar as chaves do Access: ${(e as Error).message}` }
    }
  }
}
