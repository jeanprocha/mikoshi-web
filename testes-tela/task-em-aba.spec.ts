import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { AGORA } from './telas.ts'

// A task em aba (21/11): clicar numa task da lista abre a aba dela; a task que espera a PO mostra as perguntas com opções em rádio
// (a recomendada marcada) e o botão "Responder à PO"; o botão do meio fecha a aba; a seção "Status" existe. Só na mesa.
// A rolagem automática do botão do meio é ligada à força, como em abas-botao-do-meio.spec.ts.
test.use({ launchOptions: { args: ['--enable-blink-features=MiddleClickAutoscroll'] } })

const PASTA = process.env.CAPTURAS_TASK_EM_ABA ?? ''

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'a task em aba é só da mesa')
  await page.clock.setFixedTime(AGORA)
})

const aoVivo = async (page: import('@playwright/test').Page, caminho: string) => {
  await page.goto(`${caminho}?sem-transicao`)
  await page.locator('.task-bloco, .pagina-task').first().waitFor()
}

test('clicar numa task sem atividade abre a aba dela, e o botão do meio a fecha', async ({ page }) => {
  await aoVivo(page, '/p/laboratorio')
  const linha = page.locator('.task-bloco[data-task="22276.3"]')
  await linha.locator('.task-ficha').click()
  await expect(page).toHaveURL(/\/p\/laboratorio\/t\/22276\.3(\?|$)/)
  const aba = page.locator('.abas-trilho .aba-task')
  await expect(aba).toHaveCount(1)
  await expect(aba).toContainText('22276.3 · Produtos: buscar por código')
  await expect(aba.locator('[role="img"]')).toHaveAttribute('aria-label', 'aberta')
  await expect(page.locator('.pagina-task header h1')).toHaveText('Produtos: buscar por código')
  await expect(page.locator('.pagina-task .task-pagina-secao > h2', { hasText: 'Status' })).toBeVisible()
  await expect(page.locator('.task-passos li[aria-current="step"]')).toContainText('ENTREGA')
  if (PASTA) {
    mkdirSync(PASTA, { recursive: true })
    await page.screenshot({ path: `${PASTA}/task-aberta.png` })
  }
  await aba.locator('.aba-abrir').click({ button: 'middle' })
  await expect(aba).toHaveCount(0)
  // Fechar a aba que está na tela leva à Visão geral do projeto.
  await expect(page).toHaveURL(/\/p\/laboratorio(\?|$)/)
})

test('a task que espera a PO mostra as perguntas com as opções em rádio, a recomendada e o botão Responder à PO', async ({ page }) => {
  await aoVivo(page, '/p/laboratorio')
  await page.locator('.task-bloco[data-task="22276.6"] .task-ficha').click()
  await expect(page).toHaveURL(/\/t\/22276\.6(\?|$)/)
  const cartao = page.locator('.pedido-po')
  await expect(cartao.getByRole('heading', { name: 'A PO pergunta' })).toBeVisible()
  const opcoes = cartao.locator('.spec-opcao input[type="radio"]')
  await expect(opcoes).toHaveCount(3)
  await expect(cartao.locator('.spec-opcao .rec')).toHaveText('recomendada')
  // A recomendada já vem marcada; a segunda pergunta não tem opções e só o campo de resposta livre.
  await expect(cartao.getByRole('radio', { name: /Só a descrição/ })).toBeChecked()
  await expect(cartao.locator('.campo-texto textarea')).toHaveCount(2)
  await expect(cartao.getByRole('button', { name: 'Responder à PO' })).toBeVisible()
  // A ficha da atividade usa o branco de espera, e a task também.
  await expect(page.locator('.ficha-task')).toHaveClass(/espera/)
  if (PASTA) {
    mkdirSync(PASTA, { recursive: true })
    await page.screenshot({ path: `${PASTA}/task-espera.png` })
  }
})

test('a lista alinha a task que espera você com as outras, e a barra mostra a aba da task ao lado da da atividade', async ({ page }) => {
  await aoVivo(page, '/p/laboratorio')
  await page.locator('.task-bloco[data-status="espera-voce"]').first().waitFor()
  // Sem tipos do DOM neste projeto: o retângulo sai como objeto simples, lido por `getBoundingClientRect` dentro da página.
  const caixas: { status: string; left: number; right: number }[] = await page.locator('.task-bloco').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect()
      return { status: e.getAttribute('data-status') ?? '', left: r.left, right: r.right }
    })
  )
  const espera = caixas.find((c) => c.status === 'espera-voce')!
  const irma = caixas.find((c) => c.status === 'aberta')!
  expect(Math.round(espera.left)).toBe(Math.round(irma.left))
  expect(Math.round(espera.right)).toBe(Math.round(irma.right))
  const contêiner = await page.locator('.task-arvore').first().evaluate((e) => e.getBoundingClientRect().right)
  expect(espera.right).toBeLessThanOrEqual(contêiner + 0.5)
  if (PASTA) {
    mkdirSync(PASTA, { recursive: true })
    await page.screenshot({ path: `${PASTA}/lista.png` })
  }
})

test('a barra mostra a aba da task ao lado da aba da atividade', async ({ page }) => {
  // laboratorio: a atividade em curso entra na barra sozinha, e a task abre pelo endereço.
  await aoVivo(page, '/p/laboratorio/t/22276.3')
  await expect(page.locator('.abas-trilho .aba-task')).toHaveCount(1)
  await expect(page.locator('.abas-trilho .aba:not(.aba-task)[data-cor]')).toHaveCount(1)
  if (PASTA) {
    mkdirSync(PASTA, { recursive: true })
    await page.screenshot({ path: `${PASTA}/abas.png`, clip: { x: 0, y: 0, width: 1500, height: 120 } })
  }
})

test('a atividade ligada a uma task mostra o link "task <id>" que abre a aba da task', async ({ page }) => {
  await page.goto('/a/laboratorio-2026-10-16-tarefas-vencidas-simulada?sem-transicao')
  const link = page.locator('.link-da-task')
  await expect(link).toHaveText('task 22276.4')
  // A atividade tem um cartão aberto: a gaveta abre sozinha e deixa a mesa inerte. Fecha para poder clicar no link.
  await page.keyboard.press('Escape')
  await expect(page.locator('.mesa')).not.toHaveAttribute('inert', '')
  await link.click()
  await expect(page).toHaveURL(/\/p\/laboratorio\/t\/22276\.4(\?|$)/)
})

// O axe nas duas telas da task (a que espera a PO e a que tem a SPEC pronta): título de seção, rádio, botões desligados e a barra de abas.
for (const [nome, id] of [['espera a PO', '22276.6'], ['tem a SPEC pronta', '22276.3']] as const) {
  test(`axe: a tela da task que ${nome}`, async ({ page }) => {
    await aoVivo(page, `/p/laboratorio/t/${id}`)
    await page.locator('.task-passos').waitFor()
    // Só a tela da task e a barra de abas: o chat da esquerda tem a cobertura dele nas telas de sempre.
    const { violations } = await new AxeBuilder({ page }).include('.pagina-task').include('.abas').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(violations.map((v) => `${v.id} [${v.impact}] ${v.nodes.length}x: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
  })
}
