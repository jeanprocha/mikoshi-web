import { expect, type Page, test } from '@playwright/test'
import { abrir, telaDe } from './telas.ts'

// O seletor de conversa da casca do celular: o botão na barra preta mostra a conversa escolhida e o painel em tela inteira lista a
// Principal, os projetos e, sob cada projeto, as atividades em curso. Os dados vêm das fixtures (testes-tela/servidor.ts).

test.beforeEach(({}, info) => test.skip(info.project.name !== 'celular', 'só a casca do celular'))

const LAB = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
const REIN = 'rein-2026-10-27-tarefas-vencidas-na-listagem'
const DEMO = 'demo-2026-10-16-renomear-uma-tarefa'
// Registrada não tem conversa: nunca entra no painel.
const REGISTRADA = 'rein-2026-10-27-readme-vencidas-e-todas'

/** Há telas escondidas montadas (o Terminal): tudo é buscado dentro da casca, e o botão só conta o da tela visível. */
const seletor = (page: Page) => page.locator('.cel .c-seletor')
const painel = (page: Page) => page.locator('dialog.c-painel')

/** O estado do endereço, sem a query de captura. */
const aqui = (page: Page) => page.evaluate('location.pathname + location.hash') as Promise<string>

async function abrirPainel(page: Page) {
  await seletor(page).click()
  await expect(painel(page)).toBeVisible()
}

test('o botão mostra a conversa escolhida em cada uma das três conversas', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await expect(seletor(page)).toContainText('Principal')
  await expect(seletor(page)).toContainText('geral, todos os projetos')
  await expect(seletor(page)).toHaveAttribute('aria-haspopup', 'dialog')
  await expect(seletor(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('heading', { level: 1, name: 'Conversa principal' })).toBeAttached()

  await abrir(page, telaDe('conversa-projeto', true), true)
  await expect(seletor(page)).toContainText('Laboratório')
  await expect(seletor(page)).toContainText('principal, com a etiqueta do projeto')
  await expect(seletor(page).locator('.c-sigla')).toBeVisible()
  await expect(page.locator('.cel h1')).toHaveText(/Conversa principal no projeto Laborat/)

  await abrir(page, telaDe('atividade-chat', true), true)
  await expect(seletor(page)).toContainText('Tarefas vencidas na listagem')
  await expect(seletor(page)).toContainText('conversa da atividade')
  // O voltar continua, separado do seletor.
  await expect(page.getByRole('link', { name: 'Voltar para a atividade' })).toBeVisible()
  // Controle de verdade: alvo de 48 px e contorno de 2 px.
  const b = (await seletor(page).boundingBox())!
  expect(b.height).toBeGreaterThanOrEqual(48)
  await expect(seletor(page)).toHaveCSS('border-top-width', '2px')
})

test('o painel lista a Principal, os projetos e as atividades em curso sob o projeto certo, e marca a atual', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await abrirPainel(page)
  await expect(seletor(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(painel(page).getByRole('heading', { name: 'Conversar com' })).toBeVisible()

  // A atual é a Principal, e o foco já está nela.
  const atual = painel(page).locator('[aria-current="page"]')
  await expect(atual).toHaveCount(1)
  await expect(atual).toHaveAttribute('href', '/#conversar')
  await expect(atual).toBeFocused()
  await expect(painel(page).getByRole('link', { name: /^Principal/ })).toBeVisible()

  // Cada projeto leva a sua conversa; cada atividade em curso fica no grupo do projeto dela.
  const grupo = (apelido: string) => painel(page).locator(`.c-conv-grupo:has(> a[href="/p/${apelido}#conversa"])`)
  for (const apelido of ['laboratorio', 'rein', 'demo']) await expect(grupo(apelido)).toHaveCount(1)
  await expect(grupo('laboratorio').locator(`a[href="/a/${LAB}#conversa"]`)).toBeVisible()
  await expect(grupo('rein').locator(`a[href="/a/${REIN}#conversa"]`)).toBeVisible()
  await expect(grupo('demo').locator(`a[href="/a/${DEMO}#conversa"]`)).toBeVisible()
  // Nunca a atividade de outro projeto nem a que só está registrada.
  await expect(grupo('laboratorio').locator(`a[href="/a/${REIN}#conversa"]`)).toHaveCount(0)
  await expect(painel(page).locator(`a[href="/a/${REGISTRADA}#conversa"]`)).toHaveCount(0)

  // A parada da atividade e a etiqueta de quem espera você (a do Demo está no plano, aguardando o ok).
  await expect(grupo('demo').locator(`a[href="/a/${DEMO}#conversa"]`)).toContainText('espera você')
  await expect(grupo('laboratorio').locator(`a[href="/a/${LAB}#conversa"]`)).toContainText(/Fase \d+\/\d+/)

  // SPEC e QA são siglas: a parada da Ctrl-e (em QA) não vira "Qa". A linha do projeto é só a sigla e o nome.
  await expect(painel(page).locator('a[href^="/a/ctrle2-"] small')).toHaveText('QA')
  await expect(painel(page).locator('.c-conv--projeto small')).toHaveCount(0)

  // Os projetos com atividade em curso vêm antes dos sem atividade.
  const projetos = await painel(page).locator('.c-conv--projeto').evaluateAll((els) => els.map((e) => ({ href: e.getAttribute('href'), atividades: e.parentElement!.querySelectorAll('.c-conv--atividade').length })))
  const primeiroSem = projetos.findIndex((p) => p.atividades === 0)
  if (primeiroSem >= 0) expect(projetos.slice(primeiroSem).every((p) => p.atividades === 0)).toBe(true)

  // Toque de 56 px em toda linha.
  for (const l of await painel(page).locator('a.c-conv').all()) expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(56)
})

test('escolher um projeto leva à conversa dele, com a aba Conversar acesa, o painel fechado e a mesma sessão', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  // O chat é o mesmo ao trocar: um marcador no elemento sobrevive só se ele não foi remontado.
  await page.locator('.cel .c-chat .chats').evaluate((el) => el.setAttribute('data-marca', 'mesma'))
  await abrirPainel(page)
  await painel(page).locator('a[href="/p/laboratorio#conversa"]').click()
  await expect(painel(page)).toBeHidden()
  expect(await aqui(page)).toBe('/p/laboratorio#conversa')
  await expect(page.locator('.c-abas a[aria-current="page"]')).toHaveText('Conversar')
  await expect(page.locator('.c-abas')).toBeVisible()
  await expect(seletor(page)).toContainText('Laboratório')
  await expect(page.locator('.cel .c-chat .chats')).toHaveAttribute('data-marca', 'mesma')
  // E de volta: a atual agora é o projeto.
  await abrirPainel(page)
  await expect(painel(page).locator('[aria-current="page"]')).toHaveAttribute('href', '/p/laboratorio#conversa')
})

test('escolher uma atividade leva à conversa dela; de dentro dela, "Principal" volta a /#conversar', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await abrirPainel(page)
  await painel(page).locator(`a[href="/a/${REIN}#conversa"]`).click()
  await expect(painel(page)).toBeHidden()
  expect(await aqui(page)).toBe(`/a/${REIN}#conversa`)
  await expect(seletor(page)).toContainText('Tarefas vencidas na listagem')
  // A conversa da atividade não tem abas do pé.
  await expect(page.locator('.c-abas')).toHaveCount(0)

  await abrirPainel(page)
  await expect(painel(page).locator('[aria-current="page"]')).toHaveAttribute('href', `/a/${REIN}#conversa`)
  await painel(page).getByRole('link', { name: /^Principal/ }).click()
  await expect(painel(page)).toBeHidden()
  expect(await aqui(page)).toBe('/#conversar')
  await expect(seletor(page)).toContainText('geral, todos os projetos')
  await expect(page.locator('.c-abas a[aria-current="page"]')).toHaveText('Conversar')
})

test('a conversa da atividade que já saiu das em curso continua na lista, e a escolhida só fecha o painel', async ({ page }) => {
  // Concluída (no backlog): o painel não a perde e marca como a atual.
  await page.route('**/api/atividades', async (rota) => {
    const r = await rota.fetch()
    const lista = await r.json()
    lista.emCurso = lista.emCurso.map((a: { slug: string }) => (a.slug === LAB ? { ...a, estado: 'concluida' } : a))
    await rota.fulfill({ response: r, json: lista })
  })
  await abrir(page, telaDe('atividade-chat', true), true)
  await abrirPainel(page)
  const atual = painel(page).locator('[aria-current="page"]')
  await expect(atual).toHaveAttribute('href', `/a/${LAB}#conversa`)
  await atual.click()
  await expect(painel(page)).toBeHidden()
  expect(await aqui(page)).toBe(`/a/${LAB}#conversa`)
})

test('o X e o Esc fecham o painel e devolvem o foco ao botão do seletor', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await abrirPainel(page)
  await page.keyboard.press('Escape')
  await expect(painel(page)).toBeHidden()
  await expect(seletor(page)).toBeFocused()
  await expect(seletor(page)).toHaveAttribute('aria-expanded', 'false')

  await abrirPainel(page)
  const x = painel(page).getByRole('button', { name: 'Fechar' })
  expect((await x.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  await x.click()
  await expect(painel(page)).toBeHidden()
  await expect(seletor(page)).toBeFocused()
})

for (const [nome, largura] of [['375', 375], ['360', 360], ['320', 320]] as const) {
  test(`o painel aberto não estoura na horizontal nem passa da tela (${nome} px)`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: 740 })
    await abrir(page, telaDe('atividade-chat', true), true)
    await abrirPainel(page)
    expect(await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true)
    const d = (await painel(page).boundingBox())!
    expect(d.x).toBeGreaterThanOrEqual(0)
    expect(d.x + d.width).toBeLessThanOrEqual(largura + 0.5)
    expect(d.height).toBeGreaterThanOrEqual(739)
    // O corpo rola por dentro; nenhum título passa da largura da linha.
    for (const t of await painel(page).locator('.c-conv__txt').all()) {
      const b = (await t.boundingBox())!
      expect(b.x + b.width).toBeLessThanOrEqual(largura + 0.5)
    }
  })
}
