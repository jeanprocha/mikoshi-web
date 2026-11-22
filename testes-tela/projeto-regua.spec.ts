import { expect, test } from '@playwright/test'

// A tela do projeto depois dos pedidos de 22/11. Task, atividade e tarefa são a mesma coisa: a lista é por CATEGORIA (esperam você,
// executando, novas e abertas, registradas, concluídas), a atividade que nenhuma task cita entra na categoria dela, e a régua filtra
// por elas. "Esperam você" e "Executando" só existem na régua quando há alguma. Três desenhos: a linha cheia, a linha tracejada da
// registrada e o cartão pequeno da concluída. No cabeçalho, "Registrar uma task" e "Iniciar uma task" no lugar de "Nova task" e
// "Nova atividade". A descrição do projeto mora no cabeçalho e a Arquiteta é uma bolinha no fim da linha das abas. Só na mesa.

test('a lista do projeto é por categoria, a régua filtra por elas e some com o que está zerado', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'a régua e a barra de abas são da mesa')
  await page.goto('/p/laboratorio?sem-transicao')
  const cab = page.locator('.tasks-cab')
  await expect(cab.locator('.tasks-cab-notas')).toContainText('O laboratorio da Mikoshi')
  await expect(cab).not.toContainText('Arquiteta:')

  // A bolinha: no fim da barra, com a palavra no title e no aria-label.
  const bola = page.locator('.abas .abas-arquiteta')
  await expect(bola).toHaveAttribute('title', /^Arquiteta: /)
  await expect(bola).toHaveText('')
  const barra = (await page.locator('.abas').boundingBox())!
  const caixa = (await bola.boundingBox())!
  expect(Math.abs(caixa.x + caixa.width - (barra.x + barra.width))).toBeLessThan(2)

  // Os dois jeitos de uma task nascer por aqui. (Nas fixtures a ponte não tem o módulo das tasks: "Registrar uma task" não aparece.)
  await expect(cab.getByRole('button', { name: 'Iniciar uma task' })).toBeVisible()
  await expect(cab.getByRole('button', { name: /Nova atividade|Nova task/ })).toHaveCount(0)

  // A régua: os nomes novos, e "Executando" fora porque não há nenhuma.
  const regua = cab.locator('.tasks-regua button')
  await expect(regua.locator('span')).toHaveText(['Esperam você', 'Novas e abertas', 'Registradas', 'Concluídas'])
  await expect(cab).not.toContainText(/Finalizadas|Pendências/)

  // Sem filtro: uma seção por categoria, com o título, o número (o mesmo da régua) e os itens.
  const categorias = page.locator('.task-categoria')
  await expect(categorias).toHaveCount(4)
  for (const nome of ['Esperam você', 'Novas e abertas', 'Registradas', 'Concluídas']) {
    const n = await page.locator(`.task-categoria[aria-label="${nome}"] .task-grupo-titulo b`).innerText()
    await expect(cab.locator('.tasks-regua button', { hasText: nome }).locator('b')).toHaveText(n)
  }
  await expect(page.locator('.tasks-sem-task, .task-pe-grupo')).toHaveCount(0)

  // Novas e abertas andam juntas, com corpo diferente: a aberta é a ficha cheia, a nova é só o contorno contínuo.
  const abertas = page.locator('.task-categoria[aria-label="Novas e abertas"]')
  const estilo = (seletor: string) => page.evaluate(`(() => { const c = getComputedStyle(document.querySelector('${seletor}')); return [c.borderTopStyle, c.backgroundColor] })()`) as Promise<[string, string]>
  const [, fundoDaAberta] = await estilo('.task-bloco[data-status="aberta"]')
  const [tracoDaNova, fundoDaNova] = await estilo('.task-bloco[data-status="nova"]')
  await expect(abertas.locator('.task-bloco[data-status="aberta"]').first()).toBeVisible()
  expect(tracoDaNova).toBe('solid')
  expect(fundoDaNova).not.toBe(fundoDaAberta)

  // Registradas: tracejadas e na largura toda da lista, com a palavra nova no lugar de "pendência".
  const registradas = page.locator('.task-categoria[aria-label="Registradas"]')
  await expect(registradas.locator('.task-bloco').first()).toContainText('registrada')
  expect((await estilo('.task-categoria[aria-label="Registradas"] .task-bloco'))[0]).toBe('dashed')
  const larguraDaLista = (await registradas.locator('.task-arvore').boundingBox())!.width
  expect(Math.abs((await registradas.locator('.task-bloco').first().boundingBox())!.width - larguraDaLista)).toBeLessThan(1.5)

  // Concluídas: o cartão pequeno, com as tasks concluídas e as atividades concluídas na mesma lista.
  const concluidas = page.locator('.task-categoria[aria-label="Concluídas"]')
  await expect(concluidas.locator('ul.fichas-linhas .ficha-linha').first()).toBeVisible()
  await expect(concluidas.locator('.ficha-de-task').first()).toBeVisible()
  await expect(concluidas.locator('.task-bloco')).toHaveCount(0)
  // Na lista das concluídas o custo não importa: fica só a data. O começo do cartão é o código da task; a atividade que não tem
  // task não tem código, e o cartão dela começa pelo título (antes mostrava as fases, "7/7").
  await expect(concluidas).not.toContainText('US$')
  await expect(concluidas.locator('.ficha-de-task .ind').first()).toHaveText(/^(T\d+|\d+(\.\d+)?)$/)
  await expect(concluidas.locator('.ficha-sem-codigo').first()).toBeVisible()
  await expect(concluidas.locator('.ficha-sem-codigo .ind')).toHaveCount(0)
  // A registrada que é task mostra o código dela no começo da linha.
  await expect(registradas.locator('.task-bloco .task-id').first()).toHaveText(/^P\d+$/)

  // Com o filtro ligado só fica a categoria dele; clicar de novo devolve todas.
  const botao = cab.locator('.tasks-regua button', { hasText: 'Concluídas' })
  await botao.click()
  await expect(botao).toHaveAttribute('aria-pressed', 'true')
  await expect(categorias).toHaveCount(1)
  await expect(categorias).toHaveAttribute('aria-label', 'Concluídas')
  // O mouse ainda está em cima do botão recém-ligado: o fundo tem de ser o do filtro ligado, não o do hover (era escuro sobre escuro).
  const fundoDoLigado = () => page.evaluate(`(() => getComputedStyle(document.querySelector('.tasks-regua button[aria-pressed="true"]')).backgroundColor)()`) as Promise<string>
  // As duas leituras esperam a transição de cor do botão (150 ms) assentar; lida no meio dela, a cor é um valor de passagem.
  await page.mouse.move(0, 0)
  await page.waitForTimeout(400)
  const semOMouse = await fundoDoLigado()
  await botao.hover()
  await page.waitForTimeout(400)
  expect(await fundoDoLigado()).toBe(semOMouse)
  await botao.click()
  await expect(botao).toHaveAttribute('aria-pressed', 'false')
  await expect(categorias).toHaveCount(4)
})

test('a atividade que nenhuma task cita entra na categoria dela, com a cara das tasks', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'a lista do projeto é da mesa')
  // O projeto rein das fixtures não tem tasks: tudo o que ele mostra são atividades.
  await page.goto('/p/rein?sem-transicao')
  await page.locator('.task-categoria').first().waitFor()
  const registrada = page.locator('.task-categoria[aria-label="Registradas"] .task-bloco[data-atividade]').first()
  await expect(registrada).toContainText('registrada · ainda sem rodar')
  await expect(registrada).toHaveAttribute('data-status', 'pendencia')
  // Quem espera você ou executa é uma linha cheia, como a task, e o clique abre a aba da atividade.
  const viva = page.locator('.task-categoria:is([aria-label="Esperam você"], [aria-label="Executando"]) .task-bloco[data-atividade]').first()
  await expect(viva).toBeVisible()
  const slug = await viva.getAttribute('data-atividade')
  await viva.locator('.task-ficha').click()
  await expect(page).toHaveURL(new RegExp(`/a/${slug}`))
})
