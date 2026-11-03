import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ehDaApi, type Janela, ehLoginExpirado, instalarGuardaDoLogin, LoginExpirado, loginExpirado, semServidor } from '../web/src/login.ts'

// 03/11: o login do Cloudflare que expira vira o aviso "recarregue", não "não consegui falar com o servidor".

test('ehLoginExpirado: o desvio opaco e o 401/403 que não é JSON são o Access; as recusas JSON da /api, não', () => {
  assert.equal(ehLoginExpirado({ type: 'opaqueredirect', status: 0, contentType: null }), true)
  assert.equal(ehLoginExpirado({ type: 'basic', status: 403, contentType: 'text/plain; charset=utf-8' }), true, 'a portaria da Mikoshi (JWT do Access vencido)')
  assert.equal(ehLoginExpirado({ type: 'basic', status: 401, contentType: 'text/html' }), true)
  assert.equal(ehLoginExpirado({ type: 'basic', status: 401, contentType: 'application/json; charset=utf-8' }), false, 'sem-chave da própria /api')
  assert.equal(ehLoginExpirado({ type: 'basic', status: 200, contentType: 'text/html' }), false)
})

test('ehDaApi: só a /api da mesma origem', () => {
  const o = 'https://mikoshi-vps.dev'
  assert.equal(ehDaApi('/api/atividades', o), true)
  assert.equal(ehDaApi('https://mikoshi-vps.dev/api/x', o), true)
  assert.equal(ehDaApi('/assets/a.js', o), false)
  assert.equal(ehDaApi('https://outra.dev/api/x', o), false)
})

test('instalarGuardaDoLogin: a /api vai sem seguir desvio; o desvio do Access marca, lança LoginExpirado e muda a frase das recusas', async () => {
  const pedidos: { url: string; redirect?: RequestInit['redirect'] }[] = []
  const resposta = (type: string, status: number, ct: string | null) => ({ type, status, ok: status >= 200 && status < 300, headers: { get: () => ct } }) as unknown as Response
  let proxima = resposta('basic', 200, 'application/json')
  const janela = {
    location: { origin: 'https://mikoshi-vps.dev' },
    fetch: async (u: Parameters<typeof fetch>[0], init?: RequestInit) => (pedidos.push({ url: String(u), redirect: init?.redirect }), proxima)
  } as unknown as Janela
  instalarGuardaDoLogin(janela)
  await janela.fetch('/api/lista')
  await janela.fetch('https://cdn.exemplo/x.js')
  assert.deepEqual(pedidos, [{ url: '/api/lista', redirect: 'manual' }, { url: 'https://cdn.exemplo/x.js', redirect: undefined }])
  assert.equal(semServidor('A resposta não foi entregue.'), 'Não consegui falar com o servidor. A resposta não foi entregue.')
  proxima = resposta('opaqueredirect', 0, null)
  await assert.rejects(janela.fetch('/api/atividades/x/responder', { method: 'POST' }), LoginExpirado)
  assert.equal(loginExpirado(), true)
  assert.equal(semServidor('A resposta não foi entregue.'), 'O login do Cloudflare expirou: recarregue a página e entre de novo. A resposta não foi entregue.')
})
