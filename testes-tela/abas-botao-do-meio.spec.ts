import { expect, test } from '@playwright/test'

// O botão do meio fecha a aba, como no navegador. O defeito de 21/11 só aparecia onde o navegador tem a rolagem automática do botão
// do meio (Chrome e Edge no Windows, por padrão; no Linux ela vem desligada): por isso o teste a liga à força. Com ela, quem não
// cancela o `mousedown` nunca recebe o `auxclick`, e a aba ficava aberta.
test.use({ launchOptions: { args: ['--enable-blink-features=MiddleClickAutoscroll'] } })

const ATIVIDADE = 'ctrle2-2026-10-27-renomear-uma-tarefa'

test('o botão do meio fecha a aba da atividade, mesmo com a rolagem automática do navegador', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'a barra de abas é só da mesa')
  await page.goto(`/a/${ATIVIDADE}`)
  const abas = page.locator('.abas-trilho .aba[data-cor]')
  await expect(abas).toHaveCount(1)
  await page.locator('.aba[data-atual] .aba-abrir').click({ button: 'middle' })
  await expect(abas).toHaveCount(0)
  // Fechar a aba que está na tela leva à Visão geral do projeto dela.
  await expect(page).toHaveURL(/\/p\/ctrle2$/)
})

test('o botão do meio fecha a aba Configuração', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'a barra de abas é só da mesa')
  await page.goto('/p/laboratorio/config')
  const config = page.locator('.abas-trilho .aba-config')
  await expect(config).toHaveCount(1)
  await config.locator('.aba-abrir').click({ button: 'middle' })
  await expect(config).toHaveCount(0)
})

test('Terminal e Banco abrem a partir do cabeçalho do projeto, e o foco volta para o botão', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'no celular Terminal e Banco ficam nas ferramentas')
  await page.goto('/p/laboratorio')
  const terminal = page.locator('.pagina-projeto .chamar-terminal')
  await terminal.click()
  await expect(terminal).toHaveAttribute('aria-expanded', 'true')
  await page.locator('#terminal-gaveta .fechar').click()
  await expect(terminal).toBeFocused()
  const banco = page.locator('.pagina-projeto .chamar-banco')
  await banco.click()
  // O banco é o do projeto da tela, sem atividade aberta.
  await expect(page.locator('#banco-gaveta')).toContainText('Banco · Laboratório')
  await page.locator('#banco-gaveta .fechar').click()
  await expect(banco).toBeFocused()
})
