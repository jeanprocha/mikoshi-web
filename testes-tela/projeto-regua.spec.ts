import { expect, test } from '@playwright/test'

// A tela do projeto depois dos pedidos de 22/11: o número e o filtro "Finalizadas" valem também para as atividades CONCLUÍDAS que
// nenhuma task cita; a descrição do projeto mora no cabeçalho, no lugar de "Arquiteta: …"; e o status da Arquiteta é só uma bolinha
// no fim da linha das abas, com o texto no `title`. Só na mesa.

test('Finalizadas conta e mostra as concluídas sem task; a descrição vai no cabeçalho; a Arquiteta é uma bolinha na linha das abas', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'a régua e a barra de abas são da mesa')
  await page.goto('/p/laboratorio?sem-transicao')
  const cab = page.locator('.tasks-cab')
  await expect(cab.locator('.tasks-cab-notas')).toContainText('O laboratorio da Mikoshi')
  await expect(cab).not.toContainText('Arquiteta:')
  await expect(page.locator('.proj-notas')).toHaveCount(0)

  // A bolinha: no fim da barra, com a palavra no title e no aria-label.
  const bola = page.locator('.abas .abas-arquiteta')
  await expect(bola).toHaveAttribute('title', /^Arquiteta: /)
  await expect(bola).toHaveAttribute('aria-label', /^Arquiteta: /)
  await expect(bola).toHaveText('')
  const barra = (await page.locator('.abas').boundingBox())!
  const caixa = (await bola.boundingBox())!
  expect(Math.abs(caixa.x + caixa.width - (barra.x + barra.width))).toBeLessThan(2)

  // O número de Finalizadas soma as tasks finalizadas e as atividades concluídas que nenhuma task cita.
  const resposta = await page.request.get('/api/projetos/laboratorio/tasks')
  const dados = (await resposta.json()) as { tasks: { status: string }[] }
  const tasksFinalizadas = dados.tasks.filter((t) => t.status === 'finalizada').length
  const grupoConcluidas = page.locator('.tasks-sem-task section[aria-label="Concluídas"]')
  const concluidas = Number(await grupoConcluidas.locator('.grupo-titulo b').innerText())
  expect(concluidas).toBeGreaterThan(0)
  const botao = cab.locator('.tasks-regua button', { hasText: 'Finalizadas' })
  await expect(botao.locator('b')).toHaveText(String(tasksFinalizadas + concluidas))

  // Com o filtro ligado: as concluídas aparecem; os outros grupos de atividade e a linha das pendências, não.
  await botao.click()
  await expect(botao).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.tasks-sem-task section[aria-label="Concluídas"]')).toBeVisible()
  await expect(page.locator('.tasks-sem-task section[aria-label="Esperam você"], .tasks-sem-task section[aria-label="Em execução"], .tasks-sem-task section[aria-label="Registradas"]')).toHaveCount(0)
  await expect(page.locator('.task-pe-grupo')).not.toContainText('Pendências')
  // O mouse ainda está em cima do botão recém-ligado: o fundo tem de ser o do filtro ligado, não o do hover (era escuro sobre escuro).
  const fundoDoLigado = () => page.evaluate(`(() => getComputedStyle(document.querySelector('.tasks-regua button[aria-pressed="true"]')).backgroundColor)()`) as Promise<string>
  // As duas leituras esperam a transição de cor do botão (150 ms) assentar; lida no meio dela, a cor é um valor de passagem.
  await page.mouse.move(0, 0)
  await page.waitForTimeout(400)
  const semOMouse = await fundoDoLigado()
  await botao.hover()
  await page.waitForTimeout(400)
  expect(await fundoDoLigado()).toBe(semOMouse)
  // Limpar o filtro devolve todos os grupos.
  await botao.click()
  await expect(botao).toHaveAttribute('aria-pressed', 'false')
})
