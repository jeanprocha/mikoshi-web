import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { abrir, telaDe } from './telas.ts'

// 09/11 (pedido do Jean): no chat da atividade, o aviso e a recomendação de um cartão levam o nome dele por título; respondido o
// cartão, o turno inteiro vira um cartão curto e cinza (o que era, o que o Jean fez, "Ver na dock"). O servidor de teste traz os dois:
// o cartão cmd-0311, respondido com "Executar", e o cmd-0411, aberto.

test('cartão respondido: o turno vira um cartão curto e cinza; o que espera tem o título e a cor', async ({ page }, info) => {
  await abrir(page, telaDe('atividade-chat', info.project.name === 'celular'), info.project.name === 'celular')
  // Respondido: três coisas e nada mais — o que era, o que o Jean fez e o "Ver na dock".
  const curto = page.locator('.msg-linha.cartao-resolvido')
  await expect(curto).toHaveCount(1)
  await expect(curto.locator('.cartao-era')).toHaveText(/Techlead · Permissão/i)
  await expect(curto.locator('.cartao-feito')).toHaveText(/Você respondeu: Executar/)
  // No celular não há dock: o mesmo botão diz "Ver cartão".
  await expect(curto.getByRole('button', { name: info.project.name === 'celular' ? 'Ver cartão' : 'Ver na dock' })).toBeVisible()
  // O resto do turno sumiu: o aviso longo, a recomendação, o porquê.
  await expect(page.getByText('ligar a VPN da REIN na VPS')).toHaveCount(0)
  await expect(page.getByText('Clique em Executar.')).toHaveCount(0)
  await expect(page.getByText('Sem a VPN a fase 1')).toHaveCount(0)

  // O que espera: o aviso e a recomendação com o nome do cartão por título, e as cores de sempre.
  const aviso = page.locator('.msg-linha.do-aviso[data-nivel="pede"]')
  await expect(aviso.locator('.aviso-rotulo')).toHaveText(/Techlead · Permissão/i)
  await expect(aviso).toContainText('migrate --pretend')
  const titulo = page.locator('.fala-titulo')
  await expect(titulo).toHaveCount(1)
  await expect(titulo).toHaveText(/Techlead · Permissão/i)
  await expect(page.locator('.acao-recomendada')).toContainText('Liberar o comando.')

  await curto.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('cartao-curto.png') })
  const { violations } = await new AxeBuilder({ page }).include('.msg-linha.cartao-resolvido').include('.msg-linha.do-aviso[data-nivel="pede"]').include('.fala-titulo').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
})

test('12/11: a mensagem pronta quebra a linha e nasce com 3 linhas; o "Por quê" nasce recolhido', async ({ page }, info) => {
  await abrir(page, telaDe('atividade-chat', info.project.name === 'celular'), info.project.name === 'celular')
  const bloco = page.locator('.bloco-codigo').filter({ hasText: 'pendencia_ctrle' })
  const pre = bloco.locator('pre')
  const medida = () => pre.evaluate((el) => ({ alto: el.clientHeight, todo: el.scrollHeight, largo: el.scrollWidth, cabe: el.clientWidth }))
  const fechado = await medida()
  expect(fechado.largo).toBeLessThanOrEqual(fechado.cabe + 1)
  expect(fechado.todo).toBeGreaterThan(fechado.alto)
  expect(fechado.alto).toBeLessThan(110)
  await bloco.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('mensagem-pronta-fechada.png') })
  await bloco.getByRole('button', { name: 'Ver tudo' }).click()
  await expect(bloco.getByRole('button', { name: 'Ver menos' })).toHaveAttribute('aria-expanded', 'true')
  const aberto = await medida()
  expect(aberto.alto).toBeGreaterThan(fechado.alto)
  await bloco.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('mensagem-pronta.png') })

  const porque = page.locator('details.como-conferi').filter({ has: page.locator('summary', { hasText: 'Por quê' }) })
  // No celular a recomendação presa não traz o "Por quê" (a decisão cabe na tela; o resto está no cartão).
  if (info.project.name === 'celular') return void (await expect(porque).toHaveCount(0))
  await expect(porque).toHaveCount(1)
  await expect(porque).not.toHaveAttribute('open')
  await expect(page.getByText('negar só atrasa a fase 3')).toBeHidden()
  await porque.locator('summary').click()
  await expect(page.getByText('negar só atrasa a fase 3')).toBeVisible()
})

test('"Ver na dock" do cartão respondido abre a cópia dele na dock, só para leitura', async ({ page }, info) => {
  // No celular não há dock: a casca guarda o cartão numa tela própria (#pedido) e não reabre um cartão já respondido. O que este teste
  // mede é a gaveta da mesa.
  test.skip(info.project.name === 'celular', 'a dock é só da mesa')
  await abrir(page, telaDe('atividade-chat', info.project.name === 'celular'), info.project.name === 'celular')
  await page.locator('.msg-linha.cartao-resolvido').getByRole('button', { name: 'Ver na dock' }).click()
  const cartao = page.locator('#gaveta .pedido.respondido')
  await expect(cartao).toContainText('Posso ligar a VPN da REIN na VPS?')
  await expect(page.locator('#gaveta .indice .aba-respondido')).toHaveText(/Respondido · Techlead/)
  await expect(cartao.locator('textarea')).toHaveCount(0)
  await expect(cartao.locator('.opcao.escolhida')).toHaveText(/Executar/)
  for (const opcao of await cartao.locator('.opcao').all()) await expect(opcao).toBeDisabled()
  await expect(cartao.locator('.pedido-pe .cartao-feito')).toHaveText(/Você respondeu: Executar/)
  await page.screenshot({ path: info.outputPath('cartao-respondido.png') })
  const { violations } = await new AxeBuilder({ page }).include('#gaveta').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])

  // O cartão que espera o Jean continua a uma aba, e o "Ver na dock" do aviso dele volta para ele.
  await page.locator('#gaveta .indice .aba-pedido:not(.aba-respondido)').click()
  await expect(page.locator('#gaveta .pedido:not(.respondido) textarea')).toHaveCount(1)
})

test('celular: o botão do aviso do pedido aberto diz "Ver cartão" e leva à vista do cartão (#pedido)', async ({ page }, info) => {
  test.skip(info.project.name !== 'celular', 'no desktop o botão abre a gaveta (teste acima)')
  await abrir(page, telaDe('atividade-chat', true), true)
  const aviso = page.locator('.msg-linha.do-aviso[data-nivel="pede"]')
  await expect(aviso.getByRole('button', { name: 'Ver na dock' })).toHaveCount(0)
  await aviso.getByRole('button', { name: 'Ver cartão' }).click()
  await expect(page).toHaveURL(/#pedido$/)
  await expect(page.locator('.c-pedido-rolagem .pedido')).toBeVisible()
})

test('a mesa continua com "Ver na dock" e nunca mostra "Ver cartão" nem "Abrir o pedido"', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'o rótulo do celular é o do teste acima')
  await abrir(page, telaDe('atividade-chat', false), false)
  const aviso = page.locator('.msg-linha.do-aviso[data-nivel="pede"]')
  await expect(aviso.getByRole('button', { name: 'Ver na dock' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Abrir o pedido' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Ver cartão' })).toHaveCount(0)
})
