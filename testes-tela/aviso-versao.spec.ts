import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { abrir, telaDe } from './telas.ts'

// A aba está na versão anterior: o index.html que o fetch recebe aponta para outro build. A navegação da página continua no real,
// senão ela mesma "nasceria" na versão nova.

const novaNoServidor = (page: Page) =>
  page.route(/^https?:\/\/[^/]+\/$/, async (rota) => {
    if (rota.request().resourceType() !== 'fetch') return rota.fallback()
    const r = await rota.fetch()
    await rota.fulfill({ response: r, body: (await r.text()).replace(/\/assets\/index-[^"]+\.js/, '/assets/index-NOVA.js') })
  })

const conferirDeNovo = (page: Page) => page.evaluate(`window.dispatchEvent(new Event('focus'))`)

test('sem deploy novo não há aviso', async ({ page }, info) => {
  await abrir(page, telaDe('home', info.project.name === 'celular'), info.project.name === 'celular')
  const lido = page.waitForResponse((r) => new URL(r.url()).pathname === '/' && r.request().resourceType() === 'fetch')
  await conferirDeNovo(page)
  await lido
  await expect(page.locator('.aviso-versao')).toHaveCount(0)
})

test('versão nova: avisa com a gaveta aberta, sem cobrir os botões do cartão', async ({ page }, info) => {
  await novaNoServidor(page)
  await abrir(page, telaDe('cartao-comando', info.project.name === 'celular'), info.project.name === 'celular')
  const aviso = page.locator('.aviso-versao')
  await expect(aviso).toContainText('Saiu uma versão nova da Mikoshi.')
  await page.screenshot({ path: info.outputPath('aviso.png') })

  const { violations } = await new AxeBuilder({ page }).include('.aviso-versao').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => v.id)).toEqual([])

  const caixa = await aviso.boundingBox()
  const cobre = (a: NonNullable<typeof caixa>, b: NonNullable<typeof caixa>) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  if (info.project.name === 'celular') {
    // Sem gaveta: o pé do cartão (comentário e botões) é o que o aviso não pode cobrir, 
    // e o aviso fica à vista (a barra das abas do pé fica por baixo dele, sem tomar o lugar dos botões).
    for (const botao of await page.locator('.c-pedido-rolagem .pedido-pe button').all()) expect(cobre(caixa!, (await botao.boundingBox())!)).toBe(false)
    return
  }
  const fechar = await page.locator('.gaveta button', { hasText: 'Fechar' }).boundingBox()
  for (const botao of await page.locator('.gaveta .pedido-pe button').all()) expect(cobre(caixa!, (await botao.boundingBox())!)).toBe(false)
  expect(cobre(caixa!, fechar!)).toBe(false)
})

test('"Agora não" some até o próximo deploy, e Recarregar recarrega', async ({ page }, info) => {
  await novaNoServidor(page)
  await abrir(page, telaDe('home', info.project.name === 'celular'), info.project.name === 'celular')
  const aviso = page.locator('.aviso-versao')
  await page.getByRole('button', { name: 'Agora não' }).click()
  await expect(aviso).toHaveCount(0)

  // A mesma versão, conferida de novo, não volta a avisar.
  const lido = page.waitForResponse((r) => new URL(r.url()).pathname === '/' && r.request().resourceType() === 'fetch')
  await conferirDeNovo(page)
  await lido
  await page.waitForTimeout(100)
  await expect(aviso).toHaveCount(0)

  // Outro deploy depois: avisa outra vez.
  await page.unroute(/^https?:\/\/[^/]+\/$/)
  await page.route(/^https?:\/\/[^/]+\/$/, async (rota) => {
    if (rota.request().resourceType() !== 'fetch') return rota.fallback()
    const r = await rota.fetch()
    await rota.fulfill({ response: r, body: (await r.text()).replace(/\/assets\/index-[^"]+\.js/, '/assets/index-OUTRA.js') })
  })
  await conferirDeNovo(page)
  await expect(aviso).toBeVisible()

  await page.evaluate(`window.__semRecarga = true`)
  await page.getByRole('button', { name: 'Recarregar' }).click()
  await page.waitForFunction(`window.__semRecarga === undefined`)
})
