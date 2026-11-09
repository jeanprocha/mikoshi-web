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
  await expect(feito.locator('.cartao-resultado')).toHaveText(/Você respondeu: Executar/)

  const acao = page.locator('.acao-recomendada.feita')
  await expect(acao).toHaveCount(1)
  await expect(acao).toContainText('Clique em Executar.')
  await expect(acao.locator('.cartao-resultado')).toHaveText(/Você respondeu: Executar/)

  // O que ainda espera o Jean segue chamando: o aviso do cmd-0411 amarelo, a recomendação dele com a tinta âmbar.
  await expect(page.locator('.msg-linha.do-aviso[data-nivel="pede"]')).toContainText('migrate --pretend')
  await expect(page.locator('.acao-recomendada:not(.feita)')).toContainText('Liberar o comando.')

  // Sem tinta: o fundo do aviso e o da caixa da ação respondidos são transparentes, e o rótulo não usa a cor do sinal.
  const fundo = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundColor)
  expect(await fundo('.msg-linha.do-aviso[data-nivel="feito"] .msg-aviso')).toBe('rgba(0, 0, 0, 0)')
  expect(await fundo('.acao-recomendada.feita')).toBe('rgba(0, 0, 0, 0)')
  expect(await fundo('.acao-recomendada:not(.feita)')).not.toBe('rgba(0, 0, 0, 0)')

  await feito.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('aviso-respondido.png') })
  const { violations } = await new AxeBuilder({ page }).include('.msg-linha.do-aviso[data-nivel="feito"]').include('.acao-recomendada.feita').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
})
