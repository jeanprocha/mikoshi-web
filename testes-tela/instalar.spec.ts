import { expect, test } from '@playwright/test'

// O que o Chrome exige para oferecer "Instalar app": manifesto servido como JSON, ícones PNG nos tamanhos declarados e o link no
// index.html. O que o teste não alcança é o login de terceiro que fica na frente do site em produção (por isso o crossorigin).

type Icone = { src: string; sizes: string; type: string; purpose: string }

test('o manifesto traz o que a instalação pede', async ({ request }) => {
  const r = await request.get('/manifest.json')
  expect(r.status()).toBe(200)
  expect(r.headers()['content-type']).toContain('json')
  const m = await r.json()
  expect(m.display).toBe('standalone')
  expect(m.start_url).toBe('/')
  expect((m.icons as Icone[]).map((i) => `${i.sizes} ${i.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable'])
})

test('cada ícone do manifesto é um PNG do tamanho declarado', async ({ page, request }) => {
  const m = await (await request.get('/manifest.json')).json()
  await page.goto('/')
  for (const icone of m.icons as Icone[]) {
    const r = await request.get(icone.src)
    expect(r.status(), icone.src).toBe(200)
    expect(r.headers()['content-type'], icone.src).toContain('image/png')
    const lado = Number(icone.sizes.split('x')[0])
    // Em texto: o tsconfig dos testes não traz os tipos do DOM (o mesmo jeito do aviso-versao.spec.ts).
    const medida = await page.evaluate<number[]>(`new Promise((ok, erro) => {
      const img = new Image()
      img.onload = () => ok([img.naturalWidth, img.naturalHeight])
      img.onerror = () => erro(new Error('não carregou'))
      img.src = ${JSON.stringify(icone.src)}
    })`)
    expect(medida, icone.src).toEqual([lado, lado])
  }
})

test('o index.html liga o manifesto com credenciais e define a cor do tema', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute('crossorigin', 'use-credentials')
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', '/manifest.json')
  await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', '#000000')
  await expect(page.locator('link[rel=apple-touch-icon]')).toHaveAttribute('href', '/apple-touch-icon.png')
})

test('o Chromium lê o manifesto sem erros', async ({ page }) => {
  await page.goto('/')
  const cdp = await page.context().newCDPSession(page)
  const { url, errors } = await cdp.send('Page.getAppManifest')
  expect(url).toContain('/manifest.json')
  expect(errors).toEqual([])
})
