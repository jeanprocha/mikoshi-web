import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { abrir, TELAS } from './telas.ts'

// 09/11 (pedido do Jean): no chat da atividade, o aviso cujo cartão já foi respondido e a recomendação que veio depois dele perdem a
// cor de "pede você" e dizem o que foi feito. O aviso do cartão que ainda espera continua amarelo. O servidor de teste traz os dois:
// o cartão cmd-0311, respondido com "Executar", e o cmd-0411, aberto.

test('aviso e recomendação de cartão respondido: sem cor, com o que foi feito', async ({ page }, info) => {
  await abrir(page, TELAS.find((t) => t.nome === 'atividade-chat')!, info.project.name === 'celular')
  const feito = page.locator('.msg-linha.do-aviso[data-nivel="feito"]')
  await expect(feito).toHaveCount(1)
  await expect(feito).toContainText('ligar a VPN da REIN')
  // Duas informações: o que era o cartão (o nome da aba da dock) e o que o Jean fez.
  await expect(feito.locator('.cartao-era')).toHaveText(/Techlead · Permissão/i)
  await expect(feito.locator('.cartao-feito')).toHaveText(/Você respondeu: Executar/)

  const acao = page.locator('.acao-recomendada.feita')
  await expect(acao).toHaveCount(1)
  await expect(acao).toContainText('Clique em Executar.')
  await expect(acao.locator('.cartao-feito')).toHaveText(/Você respondeu: Executar/)

  // O que ainda espera o Jean segue chamando: o aviso do cmd-0411 amarelo, a recomendação dele com a tinta âmbar.
  await expect(page.locator('.msg-linha.do-aviso[data-nivel="pede"]')).toContainText('migrate --pretend')
  await expect(page.locator('.acao-recomendada:not(.feita)')).toContainText('Liberar o comando.')

  // Sem tinta: o fundo do aviso e o da caixa da ação respondidos são transparentes, e o rótulo não usa a cor do sinal.
  // Sem DOM no tsconfig da raiz: o getComputedStyle do navegador entra pelo globalThis.
  type ComEstilo = { getComputedStyle: (e: unknown) => { backgroundColor: string } }
  const fundo = (sel: string) => page.locator(sel).first().evaluate((e) => (globalThis as unknown as ComEstilo).getComputedStyle(e).backgroundColor)
  expect(await fundo('.msg-linha.do-aviso[data-nivel="feito"] .msg-aviso')).toBe('rgba(0, 0, 0, 0)')
  expect(await fundo('.acao-recomendada.feita')).toBe('rgba(0, 0, 0, 0)')
  expect(await fundo('.acao-recomendada:not(.feita)')).not.toBe('rgba(0, 0, 0, 0)')

  await feito.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('aviso-respondido.png') })
  const { violations } = await new AxeBuilder({ page }).include('.msg-linha.do-aviso[data-nivel="feito"]').include('.acao-recomendada.feita').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
})

test('"Ver na dock" do cartão respondido abre a cópia dele na dock, só para leitura', async ({ page }, info) => {
  await abrir(page, TELAS.find((t) => t.nome === 'atividade-chat')!, info.project.name === 'celular')
  await page.locator('.msg-linha.do-aviso[data-nivel="feito"]').getByRole('button', { name: 'Ver na dock' }).click()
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
