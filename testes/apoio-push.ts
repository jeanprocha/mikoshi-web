import { createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync } from 'node:crypto'

// 15/11: o lado do navegador, de mentira, para os testes do push: o aparelho que assina e o que decifra o aviso.

export const b64 = (s: string) => Buffer.from(s, 'base64url')
export const b64u = (b: Buffer) => b.toString('base64url')

export type Aparelho = ReturnType<typeof aparelho>

/** Um aparelho: o par de chaves e o `auth` que o navegador guardaria, e a assinatura que ele mandaria ao servidor. */
export function aparelho(endpoint = 'https://push.exemplo.test/envio/abc') {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = privateKey.export({ format: 'jwk' })
  const p256dh = b64u(Buffer.concat([Buffer.from([4]), b64(jwk.x!), b64(jwk.y!)]))
  const auth = b64u(Buffer.alloc(16, 7))
  return { privateKey, jwk, assinatura: { endpoint, keys: { p256dh, auth } } }
}

/** O que o navegador faz com o corpo do push: o segredo ECDH, o HKDF e o AES-128-GCM (RFC 8291 §3.4). Devolve o texto sem o delimitador. */
export function decifrar(corpo: Buffer, a: Aparelho): Buffer {
  const sal = corpo.subarray(0, 16)
  const idlen = corpo[20]!
  const asPublica = corpo.subarray(21, 21 + idlen)
  const cifrado = corpo.subarray(21 + idlen)
  const segredo = diffieHellman({ privateKey: createPrivateKey({ key: a.jwk, format: 'jwk' }), publicKey: createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(asPublica.subarray(1, 33)), y: b64u(asPublica.subarray(33, 65)) }, format: 'jwk' }) })
  const ikm = Buffer.from(hkdfSync('sha256', segredo, b64(a.assinatura.keys.auth), Buffer.concat([Buffer.from('WebPush: info\0'), b64(a.assinatura.keys.p256dh), asPublica]), 32))
  const cek = Buffer.from(hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, sal, Buffer.from('Content-Encoding: nonce\0'), 12))
  const d = createDecipheriv('aes-128-gcm', cek, nonce)
  d.setAuthTag(cifrado.subarray(cifrado.length - 16))
  const claro = Buffer.concat([d.update(cifrado.subarray(0, cifrado.length - 16)), d.final()])
  if (claro[claro.length - 1] !== 2) throw new Error('sem o delimitador do último registro')
  return claro.subarray(0, claro.length - 1)
}
