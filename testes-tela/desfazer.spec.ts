import { expect, type Page, test } from '@playwright/test'
import { abrir, type Tela } from './telas.ts'

// No celular a resposta de um pedido espera 5 s com o "Desfazer" antes de sair, e sai na hora se a página for ocultada (quem usa
// guarda o celular logo depois de tocar). O POST é interceptado: o servidor de testes nunca recebe uma resposta de verdade.

test.skip(({ viewport }) => (viewport?.width ?? 0) > 860, 'o Desfazer é só da casca do celular')

const LAB = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
const tela: Tela = { nome: 'pedido-desfazer', rota: `/a/${LAB}#pedido`, preparar: async (p) => void (await p.locator('.c-pedido-rolagem .pedido').waitFor()) }

async function abrirPedido(page: Page) {
  const chamadas: unknown[] = []
  await page.route('**/api/atividades/*/responder', async (rota) => {
    if (rota.request().method() !== 'POST') return rota.fallback()
    chamadas.push(rota.request().postDataJSON())
    await rota.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })
  await abrir(page, tela, true)
  return chamadas
}

const barra = (page: Page) => page.locator('.c-desfazer')
const executar = (page: Page) => page.locator('.c-pedido-rolagem .pedido').getByRole('button', { name: 'Executar', exact: true })

test('Desfazer: a barra aparece sem enviar nada; desfeita, o cartão volta a aceitar resposta', async ({ page }) => {
  const chamadas = await abrirPedido(page)
  await executar(page).click()
  await expect(barra(page)).toContainText('Resposta: Executar')
  expect(chamadas).toHaveLength(0)

  await barra(page).getByRole('button', { name: 'Desfazer' }).click()
  await expect(barra(page)).toHaveCount(0)
  // Passa do prazo original: desfeita, nada pode sair depois.
  await page.waitForTimeout(5500)
  expect(chamadas).toHaveLength(0)
  await expect(executar(page)).toBeEnabled()
})

test('sem desfazer, sai exatamente uma chamada, com o corpo que o cartão monta', async ({ page }) => {
  const chamadas = await abrirPedido(page)
  await executar(page).click()
  await expect(barra(page)).toBeVisible()
  expect(chamadas).toHaveLength(0)
  await expect.poll(() => chamadas.length, { timeout: 9000 }).toBe(1)
  await page.waitForTimeout(1500)
  expect(chamadas).toHaveLength(1)
  expect(chamadas[0]).toMatchObject({ tipo: 'pergunta', perguntaId: 'cmd-0411', opcao: 'Executar' })
})

test('página oculta com resposta pendente: sai na hora, uma vez só', async ({ page }) => {
  const chamadas = await abrirPedido(page)
  await executar(page).click()
  await expect(barra(page)).toBeVisible()
  expect(chamadas).toHaveLength(0)

  await page.evaluate(`Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange'))`)
  await expect.poll(() => chamadas.length, { timeout: 2000 }).toBe(1)
  // O fim do tempo e um segundo evento não podem mandar de novo.
  await page.evaluate(`document.dispatchEvent(new Event('visibilitychange'))`)
  await page.waitForTimeout(5500)
  expect(chamadas).toHaveLength(1)
  expect(chamadas[0]).toMatchObject({ tipo: 'pergunta', perguntaId: 'cmd-0411', opcao: 'Executar' })
})
