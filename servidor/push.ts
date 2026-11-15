// 15/11 (pedido do Jean, avaliação da semana 09-14/11: 40 h de atividade esperando um cartão que ele só via ao abrir a tela): o aviso
// por push no celular. Sem dependência nova — a VPS roda o servidor direto do TypeScript, sem `npm install` — então o Web Push inteiro
// (VAPID, RFC 8292; conteúdo cifrado `aes128gcm`, RFC 8291) é feito com `node:crypto`.
//
// Onde fica o quê (tudo em `<raiz>/acessos/_web/`, o cofre que o envelope dos agentes recusa; nada disto vai para o repositório):
//   push-vapid.json        o par de chaves P-256 do servidor, gerado no primeiro uso (600)
//   push-assinaturas.json  os aparelhos que ligaram o aviso (o endpoint e as chaves de cada um)
//   push-avisados.json     o que já foi avisado (servidor/acompanhamento.ts, `avisarPorPush`)
//
// O recurso nasce desligado: sem assinatura nenhuma, nada é enviado e nem a chave é gerada pelo envio.

import { createCipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, type JsonWebKey, type KeyObject, randomBytes, sign, verify } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const pastaDoPush = (raiz: string) => join(raiz, 'acessos', '_web')
export const arquivoDaChave = (raiz: string) => join(pastaDoPush(raiz), 'push-vapid.json')
export const arquivoDasAssinaturas = (raiz: string) => join(pastaDoPush(raiz), 'push-assinaturas.json')

/** A linha do cabeçalho `sub` do VAPID: um contato que o serviço de push pode usar. Genérico de propósito (vai a Google e Apple); `MIKOSHI_PUSH_SUB` troca. */
const SUB_PADRAO = 'mailto:mikoshi-web@example.com'
/** Quanto o serviço de push guarda o aviso se o aparelho estiver fora do ar: depois disso o cartão já não é notícia. */
export const TTL_DO_AVISO_S = 6 * 3600
const VALIDADE_DO_JWT_S = 12 * 3600
/** Tamanho do registro de `aes128gcm` (RFC 8188): 4096 cabe o aviso inteiro em um só. */
const TAMANHO_DO_REGISTRO = 4096
const LIMITE_DE_ASSINATURAS = 20

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url')
const deB64u = (s: string) => Buffer.from(s, 'base64url')

// ------------------------------------------------------------------ chaves VAPID

export type ChavesVapid = { privada: JsonWebKey; publica: string; criadaEm: string }

/** O ponto público não comprimido (65 bytes, `04 || x || y`) de uma chave P-256 em JWK. */
const pontoDe = (jwk: JsonWebKey) => Buffer.concat([Buffer.from([4]), deB64u(String(jwk.x)), deB64u(String(jwk.y))])

function gravarJson(arquivo: string, dados: unknown) {
  mkdirSync(dirname(arquivo), { recursive: true, mode: 0o700 })
  const temporario = `${arquivo}.${process.pid}-${Date.now()}`
  writeFileSync(temporario, JSON.stringify(dados, null, 2) + '\n', { mode: 0o600 })
  renameSync(temporario, arquivo)
}

/** O par de chaves do servidor; gera e guarda no primeiro uso. */
export function chavesVapid(raiz: string): ChavesVapid {
  const arquivo = arquivoDaChave(raiz)
  if (existsSync(arquivo)) {
    try {
      const j = JSON.parse(readFileSync(arquivo, 'utf8')) as ChavesVapid
      if (j?.privada?.d && j.privada.x && j.privada.y && typeof j.publica === 'string') return j
    } catch {
      // arquivo quebrado: segue e gera outro (os aparelhos assinam de novo ao ligar)
    }
  }
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const privada = privateKey.export({ format: 'jwk' })
  const chaves: ChavesVapid = { privada, publica: b64u(pontoDe(privada)), criadaEm: new Date().toISOString() }
  gravarJson(arquivo, chaves)
  return chaves
}

/** O JWT ES256 do VAPID (RFC 8292): `aud` é a origem do serviço de push, `exp` até 24 h à frente. Assinatura crua r||s, como o JWS pede. */
export function jwtVapid(chaves: ChavesVapid, audiencia: string, agoraMs = Date.now(), sub = process.env.MIKOSHI_PUSH_SUB || SUB_PADRAO): string {
  const cabecalho = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const corpo = b64u(Buffer.from(JSON.stringify({ aud: audiencia, exp: Math.floor(agoraMs / 1000) + VALIDADE_DO_JWT_S, sub })))
  const assinatura = sign('sha256', Buffer.from(`${cabecalho}.${corpo}`), { key: createPrivateKey({ key: chaves.privada, format: 'jwk' }), dsaEncoding: 'ieee-p1363' })
  return `${cabecalho}.${corpo}.${b64u(assinatura)}`
}

/** Confere um JWT do VAPID contra a chave pública (o que o serviço de push faz); devolve o corpo ou `null`. Usado pelo teste. */
export function conferirJwtVapid(jwt: string, publica: string): { aud: string; exp: number; sub: string } | null {
  const partes = jwt.split('.')
  if (partes.length !== 3) return null
  const ponto = deB64u(publica)
  const chave = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(ponto.subarray(1, 33)), y: b64u(ponto.subarray(33, 65)) }, format: 'jwk' })
  const ok = verify('sha256', Buffer.from(`${partes[0]}.${partes[1]}`), { key: chave, dsaEncoding: 'ieee-p1363' }, deB64u(partes[2]!))
  return ok ? (JSON.parse(deB64u(partes[1]!).toString('utf8')) as { aud: string; exp: number; sub: string }) : null
}

// ------------------------------------------------------------------ conteúdo cifrado (RFC 8291, aes128gcm)

export type ChavesDoAparelho = { p256dh: string; auth: string }
/** `sal` e `efemera` existem só para o teste do Apêndice A da RFC 8291; no envio de verdade são sorteados a cada aviso. */
export type Injetaveis = { sal?: Buffer; efemera?: JsonWebKey }

function chaveDoAparelho(p256dh: string): KeyObject {
  const ponto = deB64u(p256dh)
  if (ponto.length !== 65 || ponto[0] !== 4) throw new Error('p256dh inválida')
  return createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(ponto.subarray(1, 33)), y: b64u(ponto.subarray(33, 65)) }, format: 'jwk' })
}

/**
 * O corpo da requisição de push: `sal(16) || rs(4) || idlen(1) || chave pública efêmera(65) || cifrado`. Um registro só; o texto leva
 * o delimitador `0x02` do último registro. A chave do conteúdo e o nonce saem do segredo ECDH com o `auth` do aparelho (RFC 8291 §3.4).
 */
export function cifrar(texto: Buffer, aparelho: ChavesDoAparelho, injetar: Injetaveis = {}): Buffer {
  if (texto.length > TAMANHO_DO_REGISTRO - 16 - 1) throw new Error('aviso grande demais para um registro')
  const uaPublica = deB64u(aparelho.p256dh)
  const auth = deB64u(aparelho.auth)
  const sal = injetar.sal ?? randomBytes(16)
  const efemeraJwk = injetar.efemera ?? generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' })
  const efemera = createPrivateKey({ key: efemeraJwk, format: 'jwk' })
  const asPublica = pontoDe(efemeraJwk)
  const segredo = diffieHellman({ privateKey: efemera, publicKey: chaveDoAparelho(aparelho.p256dh) })
  const chaveInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublica, asPublica])
  const ikm = Buffer.from(hkdfSync('sha256', segredo, auth, chaveInfo, 32))
  const cek = Buffer.from(hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: nonce\0'), 12))
  const cifra = createCipheriv('aes-128-gcm', cek, nonce)
  const cifrado = Buffer.concat([cifra.update(Buffer.concat([texto, Buffer.from([2])])), cifra.final(), cifra.getAuthTag()])
  const rs = Buffer.alloc(4)
  rs.writeUInt32BE(TAMANHO_DO_REGISTRO)
  return Buffer.concat([sal, rs, Buffer.from([asPublica.length]), asPublica, cifrado])
}

// ------------------------------------------------------------------ assinaturas

export type Assinatura = { endpoint: string; keys: ChavesDoAparelho; em: string }
export type Recusa = { ok: false; status: 400; codigo: string; mensagem: string }
const recusa = (codigo: string, mensagem: string): Recusa => ({ ok: false, status: 400, codigo, mensagem })

export function lerAssinaturas(raiz: string): Assinatura[] {
  try {
    const j: unknown = JSON.parse(readFileSync(arquivoDasAssinaturas(raiz), 'utf8'))
    return Array.isArray(j) ? j.filter((a): a is Assinatura => !!a && typeof a.endpoint === 'string' && typeof a.keys?.p256dh === 'string' && typeof a.keys?.auth === 'string') : []
  } catch {
    return []
  }
}

/** Só https, sem endereço de rede interna: o servidor vai fazer a requisição a este endereço, então ele não pode apontar para dentro da VPS. */
function endpointValido(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 2000) return false
  try {
    const u = new URL(endpoint)
    const h = u.hostname
    if (u.protocol !== 'https:' || u.username || u.password) return false
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local') || !h.includes('.')) return false
    if (/^[\d.]+$/.test(h) || h.includes(':')) return false
    return true
  } catch {
    return false
  }
}

/** Guarda (ou troca, pelo mesmo endpoint) a assinatura que o navegador devolveu (`PushSubscription.toJSON()`). */
export function assinar(raiz: string, corpo: unknown, agora = new Date()): { ok: true; total: number } | Recusa {
  const c = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>) : {}
  const keys = c.keys && typeof c.keys === 'object' ? (c.keys as Record<string, unknown>) : {}
  if (!endpointValido(c.endpoint)) return recusa('endpoint-invalido', 'O endereço de push do navegador não é aceito.')
  if (typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string' || deB64u(keys.auth).length !== 16) return recusa('chaves-invalidas', 'A assinatura veio sem as chaves do aparelho.')
  try {
    chaveDoAparelho(keys.p256dh)
  } catch {
    return recusa('chaves-invalidas', 'A chave do aparelho não é uma chave P-256 válida.')
  }
  const outras = lerAssinaturas(raiz).filter((a) => a.endpoint !== c.endpoint)
  if (outras.length >= LIMITE_DE_ASSINATURAS) return recusa('muitos-aparelhos', `Há ${LIMITE_DE_ASSINATURAS} aparelhos ligados; desligue algum antes.`)
  const todas = [...outras, { endpoint: c.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, em: agora.toISOString() }]
  gravarJson(arquivoDasAssinaturas(raiz), todas)
  return { ok: true, total: todas.length }
}

/** Tira uma ou mais assinaturas pelo endpoint. Relê o arquivo: não pisa numa assinatura que chegou durante um envio. */
export function removerAssinaturas(raiz: string, endpoints: readonly string[]): number {
  const todas = lerAssinaturas(raiz)
  const ficam = todas.filter((a) => !endpoints.includes(a.endpoint))
  if (ficam.length !== todas.length) gravarJson(arquivoDasAssinaturas(raiz), ficam)
  return todas.length - ficam.length
}

export function cancelar(raiz: string, corpo: unknown): { ok: true; total: number } | Recusa {
  const endpoint = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).endpoint : undefined
  if (typeof endpoint !== 'string' || !endpoint) return recusa('endpoint-invalido', 'Diga qual assinatura cancelar.')
  removerAssinaturas(raiz, [endpoint])
  return { ok: true, total: lerAssinaturas(raiz).length }
}

// ------------------------------------------------------------------ envio

/** O que o service worker recebe (`web/public/sw.js`): título e corpo da notificação, e o endereço que o clique abre. */
export type Aviso = { titulo: string; corpo: string; url: string; tag?: string }
export type OpcoesDeEnvio = { fetch?: typeof fetch; agora?: () => number; timeoutMs?: number } & Injetaveis
export type ResultadoDoEnvio = { tentadas: number; entregues: number; removidas: number }

/** Manda o aviso a todos os aparelhos. 404 e 410 (assinatura morta) saem da lista; qualquer outra falha só é contada. Nunca lança. */
export async function enviarAviso(raiz: string, aviso: Aviso, op: OpcoesDeEnvio = {}): Promise<ResultadoDoEnvio> {
  const r: ResultadoDoEnvio = { tentadas: 0, entregues: 0, removidas: 0 }
  const assinaturas = lerAssinaturas(raiz)
  if (!assinaturas.length) return r
  const buscar = op.fetch ?? fetch
  const mortas: string[] = []
  let chaves: ChavesVapid
  try {
    chaves = chavesVapid(raiz)
  } catch (err) {
    console.error('[mikoshi-web] push: sem chave VAPID', err)
    return r
  }
  const texto = Buffer.from(JSON.stringify(aviso))
  for (const a of assinaturas) {
    r.tentadas++
    try {
      const corpo = cifrar(texto, a.keys, op)
      const jwt = jwtVapid(chaves, new URL(a.endpoint).origin, op.agora?.())
      const resp = await buscar(a.endpoint, {
        method: 'POST',
        headers: { 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(TTL_DO_AVISO_S), urgency: 'high', authorization: `vapid t=${jwt}, k=${chaves.publica}` },
        body: new Uint8Array(corpo),
        signal: AbortSignal.timeout(op.timeoutMs ?? 10_000)
      })
      if (resp.status >= 200 && resp.status < 300) r.entregues++
      else if (resp.status === 404 || resp.status === 410) mortas.push(a.endpoint)
      else console.error(`[mikoshi-web] push: o serviço respondeu ${resp.status}`)
    } catch (err) {
      console.error('[mikoshi-web] push: falha ao enviar', String((err as Error)?.message ?? err))
    }
  }
  if (mortas.length) r.removidas = removerAssinaturas(raiz, mortas)
  return r
}
