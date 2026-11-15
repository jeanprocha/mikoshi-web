import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { arquivoDaChave, assinar, cancelar, chavesVapid, cifrar, conferirJwtVapid, enviarAviso, jwtVapid, lerAssinaturas } from '../servidor/push.ts'
import { raizTemporaria } from './apoio.ts'
import { aparelho, b64, b64u, decifrar } from './apoio-push.ts'

// 15/11: o aviso por push sem dependência — `node:crypto` faz o Web Push inteiro. O vetor é o Apêndice A da RFC 8291.

test('cifrar: o vetor do Apêndice A da RFC 8291 sai byte a byte', () => {
  const uaPublica = b64('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4')
  const asPublica = b64('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8')
  const efemera = { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: b64u(asPublica.subarray(1, 33)), y: b64u(asPublica.subarray(33, 65)) }
  const corpo = cifrar(Buffer.from('When I grow up, I want to be a watermelon'), { p256dh: b64u(uaPublica), auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { sal: b64('DGv6ra1nlYgDCS1FRnbzlw'), efemera })
  assert.equal(
    b64u(corpo),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
  )
})

test('cifrar: o aparelho decifra o que o servidor cifrou (sal e chave efêmera sorteados)', () => {
  const a = aparelho()
  const texto = Buffer.from(JSON.stringify({ titulo: 'Ctrl-e · ok do plano', corpo: 'Aprovar as 4 fases?', url: '/a/x' }))
  const corpo = cifrar(texto, a.assinatura.keys)
  assert.notDeepEqual(cifrar(texto, a.assinatura.keys), corpo, 'cada aviso usa sal e chave efêmera novos')
  assert.equal(corpo.readUInt32BE(16), 4096)
  assert.equal(corpo[20], 65)
  assert.deepEqual(decifrar(corpo, a), texto)
})

test('cifrar: aviso maior que um registro é recusado em vez de cortado', () => {
  assert.throws(() => cifrar(Buffer.alloc(4080), aparelho().assinatura.keys), /grande demais/)
  assert.doesNotThrow(() => cifrar(Buffer.alloc(4079), aparelho().assinatura.keys), 'o limite exato cabe')
})

test('VAPID: a chave nasce no primeiro uso, fica na pasta de dados com permissão 600 e o JWT verifica com a pública', () => {
  const raiz = raizTemporaria()
  assert.equal(existsSync(arquivoDaChave(raiz)), false)
  const chaves = chavesVapid(raiz)
  assert.ok(existsSync(arquivoDaChave(raiz)))
  assert.equal(chavesVapid(raiz).publica, chaves.publica, 'a segunda leitura é a mesma chave')
  if (process.platform !== 'win32') assert.equal(statSync(arquivoDaChave(raiz)).mode & 0o777, 0o600)
  assert.equal(b64(chaves.publica).length, 65)
  assert.equal(b64(chaves.publica)[0], 4)

  const agora = Date.parse('2026-11-15T12:00:00Z')
  const jwt = jwtVapid(chaves, 'https://push.exemplo.test', agora)
  const cabecalho = JSON.parse(b64(jwt.split('.')[0]!).toString('utf8')) as { typ: string; alg: string }
  assert.deepEqual(cabecalho, { typ: 'JWT', alg: 'ES256' })
  const corpo = conferirJwtVapid(jwt, chaves.publica)
  assert.ok(corpo, 'a assinatura confere com a chave pública')
  assert.equal(corpo.aud, 'https://push.exemplo.test')
  assert.ok(corpo.exp > agora / 1000 && corpo.exp <= agora / 1000 + 24 * 3600, 'exp até 24 h à frente')
  assert.match(corpo.sub, /^(mailto:|https:\/\/)/)
  // JWT adulterado não passa.
  const partes = jwt.split('.')
  const outro = Buffer.from(JSON.stringify({ ...corpo, aud: 'https://outro.exemplo.test' })).toString('base64url')
  assert.equal(conferirJwtVapid(`${partes[0]}.${outro}.${partes[2]}`, chaves.publica), null)
})

test('assinar e cancelar: guarda, troca pelo mesmo endpoint, recusa o que não é https público e tira', () => {
  const raiz = raizTemporaria()
  const a = aparelho()
  assert.deepEqual(lerAssinaturas(raiz), [])
  assert.deepEqual(assinar(raiz, a.assinatura), { ok: true, total: 1 })
  assert.deepEqual(assinar(raiz, a.assinatura), { ok: true, total: 1 }, 'o mesmo aparelho não duplica')
  assert.deepEqual(assinar(raiz, aparelho('https://push.exemplo.test/envio/outro').assinatura), { ok: true, total: 2 })
  for (const ruim of ['http://push.exemplo.test/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://10.0.0.5/x', 'https://servidor-interno/x', 'https://u:s@push.exemplo.test/x', 'lixo'])
    assert.equal(assinar(raiz, { ...a.assinatura, endpoint: ruim }).ok, false, ruim)
  assert.equal(assinar(raiz, { endpoint: a.assinatura.endpoint, keys: { p256dh: 'AAAA', auth: a.assinatura.keys.auth } }).ok, false, 'chave que não é um ponto P-256')
  assert.equal(assinar(raiz, { endpoint: a.assinatura.endpoint, keys: { p256dh: a.assinatura.keys.p256dh, auth: 'curto' } }).ok, false)
  assert.equal(assinar(raiz, null).ok, false)
  assert.deepEqual(cancelar(raiz, { endpoint: a.assinatura.endpoint }), { ok: true, total: 1 })
  assert.equal(lerAssinaturas(raiz)[0]!.endpoint, 'https://push.exemplo.test/envio/outro')
  assert.equal(cancelar(raiz, {}).ok, false)
})

test('enviarAviso: sem assinatura não faz nada (nem gera chave); com ela manda o cabeçalho certo; 410 e 404 tiram da lista', async () => {
  const raiz = raizTemporaria()
  const chamadas: { url: string; init: RequestInit }[] = []
  let status = 201
  const falso = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init })
    return new Response(null, { status })
  }) as unknown as typeof fetch
  const aviso = { titulo: 'Laboratório · pergunta', corpo: 'Posso apagar?', url: '/a/lab' }

  assert.deepEqual(await enviarAviso(raiz, aviso, { fetch: falso }), { tentadas: 0, entregues: 0, removidas: 0 })
  assert.equal(chamadas.length, 0)
  assert.equal(existsSync(arquivoDaChave(raiz)), false, 'nasce desligado: nada é gerado sem assinatura')

  const a = aparelho('https://push.exemplo.test/envio/a')
  const b = aparelho('https://push.exemplo.test/envio/b')
  assinar(raiz, a.assinatura)
  assinar(raiz, b.assinatura)
  assert.deepEqual(await enviarAviso(raiz, aviso, { fetch: falso }), { tentadas: 2, entregues: 2, removidas: 0 })
  const h = chamadas[0]!.init.headers as Record<string, string>
  assert.equal(chamadas[0]!.init.method, 'POST')
  assert.equal(h['content-encoding'], 'aes128gcm')
  assert.equal(h.urgency, 'high')
  assert.ok(Number(h.ttl) > 0)
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h.authorization!)
  assert.ok(m, 'Authorization: vapid t=…, k=…')
  assert.equal(m[2], chavesVapid(raiz).publica)
  assert.equal(conferirJwtVapid(m[1]!, m[2]!)?.aud, 'https://push.exemplo.test')

  status = 410
  assert.deepEqual(await enviarAviso(raiz, aviso, { fetch: falso }), { tentadas: 2, entregues: 0, removidas: 2 })
  assert.deepEqual(lerAssinaturas(raiz), [])

  assinar(raiz, a.assinatura)
  status = 404
  assert.equal((await enviarAviso(raiz, aviso, { fetch: falso })).removidas, 1)
  assinar(raiz, a.assinatura)
  status = 500
  assert.deepEqual(await enviarAviso(raiz, aviso, { fetch: falso }), { tentadas: 1, entregues: 0, removidas: 0 })
  assert.equal(lerAssinaturas(raiz).length, 1, 'erro do serviço não tira a assinatura')
  const quebra = (async () => {
    throw new Error('rede caiu')
  }) as unknown as typeof fetch
  assert.deepEqual(await enviarAviso(raiz, aviso, { fetch: quebra }), { tentadas: 1, entregues: 0, removidas: 0 }, 'erro de envio nunca sobe')
})

test('rotas: GET /api/push/chave; assinar e cancelar pedem a chave do navegador', async () => {
  const raiz = raizTemporaria()
  let liberado = false
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => liberado, acompanhamentoMs: 0, diarioMs: 0, despachoMs: 0, varreduraMs: 0, usoDoPlanoMs: 0, systemd: null })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  try {
    const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
    const chave = (await (await fetch(`${base}/api/push/chave`)).json()) as { chave: string }
    assert.equal(chave.chave, chavesVapid(raiz).publica)
    const a = aparelho()
    const post = (caminho: string, corpo: unknown) => fetch(`${base}${caminho}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
    assert.equal((await post('/api/push/assinar', a.assinatura)).status, 401, 'sem a chave liberada não assina')
    assert.deepEqual(lerAssinaturas(raiz), [])
    liberado = true
    const r = await post('/api/push/assinar', a.assinatura)
    assert.equal(r.status, 200)
    assert.equal(lerAssinaturas(raiz).length, 1)
    assert.equal((await post('/api/push/assinar', { endpoint: 'http://x.test/', keys: a.assinatura.keys })).status, 400)
    assert.equal((await post('/api/push/cancelar', { endpoint: a.assinatura.endpoint })).status, 200)
    assert.deepEqual(lerAssinaturas(raiz), [])
    assert.equal(readFileSync(arquivoDaChave(raiz), 'utf8').includes('"d"'), true, 'a privada fica só no arquivo de dados')
  } finally {
    s.closeAllConnections()
    s.close()
  }
})
