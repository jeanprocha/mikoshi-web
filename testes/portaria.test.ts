import assert from 'node:assert/strict'
import { generateKeyPairSync, type JsonWebKey, sign } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { conferirToken, criarPortaria, lerConfigAccess, veioPelaCloudflare } from '../servidor/portaria.ts'
import { raizTemporaria } from './apoio.ts'

// A portaria da internet (31/10): o token do Cloudflare Access é conferido pela própria Mikoshi em todo pedido que chega pela
// Cloudflare; o túnel SSH segue sem ele. As chaves do "time" são geradas aqui (o teste não fala com a Cloudflare).

const AUD = 'c62b39d619b548cb26456e2d930b91cebf77979867f6f28d8ce306af20cbd8a6'
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const JWK: JsonWebKey = { ...(publicKey.export({ format: 'jwk' }) as JsonWebKey), kid: 'k1', alg: 'RS256' }
const outra = generateKeyPairSync('rsa', { modulusLength: 2048 })
const agoraS = Math.floor(Date.now() / 1000)

function token(corpo: Record<string, unknown>, o: { kid?: string; alg?: string; chave?: typeof privateKey } = {}) {
  const h = Buffer.from(JSON.stringify({ alg: o.alg ?? 'RS256', kid: o.kid ?? 'k1', typ: 'JWT' })).toString('base64url')
  const p = Buffer.from(JSON.stringify(corpo)).toString('base64url')
  const s = sign('RSA-SHA256', Buffer.from(`${h}.${p}`), o.chave ?? privateKey).toString('base64url')
  return `${h}.${p}.${s}`
}
const BOM = { iss: 'https://mikoshi-vps.cloudflareaccess.com', aud: [AUD], email: 'jeanprocha89@gmail.com', exp: agoraS + 3600, nbf: agoraS - 10, iat: agoraS - 10 }
const cfg = { equipe: 'mikoshi-vps', aud: AUD, emails: ['jeanprocha89@gmail.com'] }
const chaves = async (kid: string) => (kid === 'k1' ? JWK : null)

test('token do Access: assinatura, emissor, aplicação, validade e e-mail', async () => {
  const motivo = async (t: string, c = cfg) => {
    const r = await conferirToken(t, c, chaves, agoraS)
    return r.ok ? `ok ${r.email}` : r.motivo
  }
  assert.equal(await motivo(token(BOM)), 'ok jeanprocha89@gmail.com')
  assert.equal(await motivo(token({ ...BOM, email: 'JeanProcha89@Gmail.com' })), 'ok jeanprocha89@gmail.com', 'e-mail sem diferença de maiúsculas')
  assert.equal(await motivo(token(BOM, { chave: outra.privateKey })), 'assinatura inválida')
  const [h, , s] = token(BOM).split('.')
  assert.equal(await motivo(`${h}.${Buffer.from(JSON.stringify({ ...BOM, email: 'outro@x.com' })).toString('base64url')}.${s}`), 'assinatura inválida', 'corpo trocado')
  assert.equal(await motivo(token(BOM, { kid: 'k9' })), 'chave do token desconhecida')
  assert.match(await motivo(token(BOM, { alg: 'none' })), /algoritmo none/)
  assert.equal(await motivo(token({ ...BOM, iss: 'https://outro.cloudflareaccess.com' })), 'emissor errado')
  assert.equal(await motivo(token({ ...BOM, aud: ['a'.repeat(64)] })), 'token de outra aplicação')
  assert.equal(await motivo(token({ ...BOM, exp: agoraS - 120 })), 'token vencido')
  assert.equal(await motivo(token({ ...BOM, nbf: agoraS + 600 })), 'token ainda não vale')
  assert.match(await motivo(token({ ...BOM, email: 'intruso@x.com' })), /fora da lista/)
  assert.equal(await motivo(token({ ...BOM, email: 'intruso@x.com' }), { ...cfg, emails: [] }), 'ok intruso@x.com', 'sem lista, o Access decide quem')
  assert.equal(await motivo('a.b'), 'token malformado')
})

test('configuração e origem: sem access.json fecha; só os cabeçalhos da Cloudflare marcam o pedido da internet', () => {
  const raiz = raizTemporaria()
  assert.equal(lerConfigAccess(raiz), null)
  mkdirSync(join(raiz, 'acessos', '_web'), { recursive: true })
  writeFileSync(join(raiz, 'acessos', '_web', 'access.json'), JSON.stringify({ equipe: 'mikoshi-vps', aud: 'curta' }))
  assert.equal(lerConfigAccess(raiz), null, 'AUD inválida não vale')
  writeFileSync(join(raiz, 'acessos', '_web', 'access.json'), JSON.stringify({ equipe: 'mikoshi-vps', aud: AUD, emails: ['Jean@X.com'] }))
  assert.deepEqual(lerConfigAccess(raiz), { equipe: 'mikoshi-vps', aud: AUD, emails: ['jean@x.com'] })
  const req = (headers: Record<string, string>) => ({ headers }) as unknown as IncomingMessage
  assert.equal(veioPelaCloudflare(req({ host: '127.0.0.1:47840' })), false)
  assert.equal(veioPelaCloudflare(req({ host: 'app.mikoshi-vps.dev', 'cf-ray': 'x' })), true)
  assert.equal(veioPelaCloudflare(req({ 'cf-connecting-ip': '1.2.3.4' })), true)
})

test('portaria: chaves em cache, kid novo busca de novo (com intervalo), token pelo cabeçalho ou pelo cookie', async () => {
  const raiz = raizTemporaria()
  mkdirSync(join(raiz, 'acessos', '_web'), { recursive: true })
  const req = (headers: Record<string, string>) => ({ headers }) as unknown as IncomingMessage
  let buscas = 0
  let agora = Date.now()
  const portaria = criarPortaria(raiz, async () => (buscas++, [JWK]), () => agora)
  assert.deepEqual(await portaria(req({ 'cf-ray': 'x', 'cf-access-jwt-assertion': token(BOM) })), { ok: false, motivo: 'acesso pela internet não configurado (~/acessos/_web/access.json)' })
  writeFileSync(join(raiz, 'acessos', '_web', 'access.json'), JSON.stringify(cfg))
  assert.deepEqual(await portaria(req({ 'cf-ray': 'x' })), { ok: false, motivo: 'sem token do Access' })
  assert.equal((await portaria(req({ 'cf-ray': 'x', 'cf-access-jwt-assertion': token(BOM) }))).ok, true)
  assert.equal((await portaria(req({ 'cf-ray': 'x', cookie: `a=1; CF_Authorization=${token(BOM)}` }))).ok, true, 'o cookie também vale')
  assert.equal(buscas, 1, 'as chaves ficam em cache')
  agora += 31_000
  await portaria(req({ 'cf-ray': 'x', 'cf-access-jwt-assertion': token(BOM, { kid: 'k2' }) }))
  await portaria(req({ 'cf-ray': 'x', 'cf-access-jwt-assertion': token(BOM, { kid: 'k2' }) }))
  assert.equal(buscas, 2, 'kid desconhecido busca de novo, mas não a cada pedido')
  agora += 3_700_000
  await portaria(req({ 'cf-ray': 'x', 'cf-access-jwt-assertion': token({ ...BOM, exp: Math.floor(agora / 1000) + 60 }) }))
  assert.equal(buscas, 3, 'depois de uma hora renova')
})

test('servidor: pela Cloudflare sem token é 403 (até a página); com token passa; o túnel SSH segue sem token; a origem pública vale', async () => {
  const raiz = raizTemporaria()
  mkdirSync(join(raiz, 'acessos', '_web'), { recursive: true })
  writeFileSync(join(raiz, 'acessos', '_web', 'access.json'), JSON.stringify(cfg))
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, despachoMs: 0, varreduraMs: 0, checarSessao: async () => false, autorizar: () => true, systemd: null, terminal: null, portaria: criarPortaria(raiz, async () => [JWK]) })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const pelaCf = { 'cf-ray': 'abc-GRU', 'cf-connecting-ip': '200.1.2.3', 'x-forwarded-host': 'app.mikoshi-vps.dev' }
  assert.equal((await fetch(`${base}/api/atividades`)).status, 200, 'túnel SSH: como antes')
  const sem = await fetch(`${base}/api/atividades`, { headers: pelaCf })
  assert.equal(sem.status, 403)
  assert.match(await sem.text(), /Acesso negado/)
  assert.equal((await fetch(`${base}/`, { headers: pelaCf })).status, 403, 'nem a página abre')
  assert.equal((await fetch(`${base}/api/atividades`, { headers: { ...pelaCf, 'cf-access-jwt-assertion': token({ ...BOM, email: 'intruso@x.com' }) } })).status, 403)
  assert.equal((await fetch(`${base}/api/atividades`, { headers: { ...pelaCf, 'cf-access-jwt-assertion': token(BOM) } })).status, 200)
  // Escrita pela internet: a origem é o endereço público, que chega no X-Forwarded-Host quando o Host é o do túnel.
  const escrita = await fetch(`${base}/api/chats`, { method: 'POST', headers: { ...pelaCf, 'cf-access-jwt-assertion': token(BOM), origin: 'https://app.mikoshi-vps.dev', 'content-type': 'application/json' }, body: '{}' })
  assert.notEqual(escrita.status, 403, 'a origem pública não é barrada como outra origem')
  const forasteira = await fetch(`${base}/api/chats`, { method: 'POST', headers: { ...pelaCf, 'cf-access-jwt-assertion': token(BOM), origin: 'https://malicioso.example', 'content-type': 'application/json' }, body: '{}' })
  assert.equal(forasteira.status, 403, 'outra origem continua barrada')
})
