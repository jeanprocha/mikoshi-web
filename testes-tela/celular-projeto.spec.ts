import { expect, type Page, test } from '@playwright/test'
import { abrir, telaDe } from './telas.ts'

// A tela do projeto da casca do celular e a tela das registradas e concluídas: a ordem (botões, o que anda, detalhes, entradas), as
// contagens dos detalhes, a troca entre as duas listas sem empilhar histórico e o filtro que só aparece com mais de 12 linhas.
// Os dados vêm das fixtures (testes-tela/servidor.ts); o que elas não têm é injetado pela rota da lista.

test.beforeEach(({}, info) => test.skip(info.project.name !== 'celular', 'só a casca do celular'))

/** O estado do endereço, sem a query de captura. */
const aqui = (page: Page) => page.evaluate('location.pathname + location.hash') as Promise<string>

/** Acrescenta ao projeto `sandbox` (que as fixtures deixam sem atividade) registradas e concluídas, com custo. */
async function comAtividades(page: Page, registradas: number, concluidas: number) {
  await page.route('**/api/atividades', async (rota) => {
    const r = await rota.fetch()
    const lista = await r.json()
    const modelo = lista.emCurso[0]
    const base = { ...modelo, apelido: 'sandbox', perguntaAberta: null, fases: { ok: 0, total: 0 } }
    for (let n = 1; n <= registradas; n++) lista.emCurso.push({ ...base, slug: `sandbox-reg-${n}`, titulo: `Registrada ${n}`, estado: 'registrada', criadaEm: `2026-11-0${n}T10:00:00Z`, custo: { ...modelo.custo, totalUsd: 0 } })
    const dia = (n: number) => `2026-10-${String(n).padStart(2, '0')}T10:00:00Z`
    // Títulos com acento: o filtro tem de achar "Reunião" digitando "reuniao".
    for (let n = 1; n <= concluidas; n++) lista.backlog.push({ ...base, slug: `sandbox-conc-${n}`, titulo: n === 3 ? 'Reunião semanal' : `Concluída ${n}`, estado: 'concluida', criadaEm: dia(n), concluidaEm: dia(n), custo: { ...modelo.custo, totalUsd: 1.5 } })
    await rota.fulfill({ response: r, json: lista })
  })
}

/** Nada vaza para os lados: o documento não é mais largo que a janela. */
const semEstouro = async (page: Page) => {
  const [largura, janela] = (await page.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')) as [number, number]
  expect(largura).toBeLessThanOrEqual(janela)
}

test('a tela do projeto: botões, o que anda, detalhes e entradas, nessa ordem, e a barra diz só "Projeto"', async ({ page }) => {
  await abrir(page, telaDe('projeto', true), true)
  await expect(page.locator('.c-barra strong')).toHaveText('Projeto')
  await expect(page.locator('.c-barra small')).toHaveCount(0)
  // Nada de listas de registradas ou concluídas aqui, nem o "Mostrar as outras".
  await expect(page.locator('.c-registrada, .c-concluida')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Mostrar/ })).toHaveCount(0)

  const topo = async (seletor: string) => (await page.locator(seletor).first().boundingBox())!.y
  const botoes = await topo('.cel .c-cabeca .c-botoes')
  const suaVez = await topo('.c-titulo-secao:has-text("Sua vez")')
  const detalhes = await topo('.c-detalhes')
  const entradas = await topo('.c-bloco--links')
  expect(botoes).toBeLessThan(suaVez)
  expect(suaVez).toBeLessThan(detalhes)
  expect(detalhes).toBeLessThan(entradas)

  // O Laboratório das fixtures tem uma atividade esperando você, nenhuma em curso e três concluídas.
  const fato = (rotulo: string) => page.locator('.c-fatos-proj > div', { has: page.locator('dt', { hasText: new RegExp(`^${rotulo}$`) }) })
  await expect(page.locator('dl.c-fatos-proj')).toBeVisible()
  await expect(fato('Arquiteta').locator('dd')).toHaveText(/livre|trabalhando|espera você/)
  await expect(fato('Esperam você').locator('dd')).toHaveText('1')
  await expect(fato('Esperam você').locator('.c-vez-ponto')).toBeVisible()
  await expect(fato('Concluídas').locator('dd')).toHaveText('3')
  await expect(fato('Registradas')).toHaveCount(0)
  await expect(fato('Pasta').locator('dd')).toHaveText('/home/jean/projetos/laboratorio')
  // As notas moram dentro dos detalhes.
  await expect(page.locator('.c-detalhes .c-detalhes__notas')).toContainText('CLI de tarefas em Node puro')
  await expect(page.locator('.c-cabeca .c-detalhes__notas, .c-cabeca .c-estado-frase')).toHaveCount(0)

  // As entradas, na ordem de hoje, com a nova na frente.
  await expect(page.locator('.c-bloco--links .c-seguir')).toHaveText([/Registradas e concluídas\s*3 concluídas/, /Configuração/, /Banco do projeto/, /Terminal na VPS/])
})

test('os detalhes de um projeto com registradas, concluídas e custo trazem as contagens e a entrada diz quantas são', async ({ page }) => {
  await comAtividades(page, 2, 14)
  await abrir(page, { nome: 'sandbox', rota: '/p/sandbox' }, true)
  const fato = (rotulo: string) => page.locator('.c-fatos-proj > div', { has: page.locator('dt', { hasText: new RegExp(`^${rotulo}$`) }) }).locator('dd')
  await expect(fato('Registradas')).toHaveText('2')
  await expect(fato('Concluídas')).toHaveText('14')
  await expect(fato('Esperam você')).toHaveCount(0)
  await expect(fato('Em curso')).toHaveCount(0)
  // 14 concluídas de US$ 1,50.
  await expect(fato('Custo somado')).toContainText('21')
  await expect(page.locator('.c-bloco--links .c-seguir').first()).toContainText('2 registradas · 14 concluídas')
  await expect(page.locator('.c-bloco--links .c-seguir').first()).toHaveAttribute('href', '/p/sandbox#registradas')
})

test('a entrada abre a tela das listas, a troca não empilha histórico e o voltar vai ao projeto', async ({ page }) => {
  await comAtividades(page, 2, 14)
  await abrir(page, { nome: 'sandbox', rota: '/p/sandbox' }, true)
  await page.locator('.c-bloco--links .c-seguir').first().click()
  expect(await aqui(page)).toBe('/p/sandbox#registradas')
  await expect(page.locator('.cel h1')).toContainText('sandbox')
  await expect(page.locator('.c-registrada')).toHaveCount(2)
  await expect(page.locator('.c-registrada h3').first()).toHaveText('Registrada 2')
  await expect(page.locator('.c-troca a[aria-current="page"]')).toHaveText(/Registradas\s*2/)
  await expect(page.locator('.c-troca a').nth(1)).toHaveText(/Concluídas\s*14/)
  // Até 12 linhas não há filtro, e são só as registradas (2).
  await expect(page.getByRole('searchbox', { name: 'Filtrar pelo título' })).toHaveCount(0)
  await expect(page).toHaveTitle('Registradas · sandbox · Mikoshi')

  await page.locator('.c-troca a').nth(1).click()
  expect(await aqui(page)).toBe('/p/sandbox#concluidas')
  await expect(page.locator('.c-troca a[aria-current="page"]')).toHaveText(/Concluídas\s*14/)
  await expect(page.locator('.c-concluida')).toHaveCount(14)
  await expect(page).toHaveTitle('Concluídas · sandbox · Mikoshi')
  // Cheia a escolhida, só com contorno a outra.
  await expect(page.locator('.c-troca a.c-botao--cheio')).toHaveCount(1)

  // A aba Decidir segue acesa.
  await expect(page.locator('.c-abas a[aria-current="page"]')).toHaveText(/Decidir/)

  // Um voltar só: a troca substituiu a entrada, então volta direto ao projeto.
  await page.goBack()
  expect(await aqui(page)).toBe('/p/sandbox')
  await expect(page.locator('.c-detalhes')).toBeVisible()
})

test('abrir uma concluída leva à atividade, e o voltar retorna à lista de concluídas', async ({ page }) => {
  await abrir(page, telaDe('projeto', true), true)
  // O Laboratório não tem registrada: a entrada cai direto nas concluídas.
  await page.locator('.c-bloco--links .c-seguir').first().click()
  expect(await aqui(page)).toBe('/p/laboratorio#concluidas')
  const primeira = page.locator('.c-concluida').first()
  const destino = await primeira.getAttribute('href')
  expect(destino).toMatch(/^\/a\//)
  await primeira.click()
  expect(await aqui(page)).toBe(destino)
  await page.goBack()
  expect(await aqui(page)).toBe('/p/laboratorio#concluidas')
  await expect(page.locator('.c-concluida')).toHaveCount(3)
  // A barra preta também volta: ao projeto.
  await page.getByRole('link', { name: 'Voltar' }).click()
  expect(await aqui(page)).toBe('/p/laboratorio')
})

test('o filtro só aparece com mais de 12 linhas e acha o título sem diferenciar maiúsculas nem acentos', async ({ page }) => {
  await comAtividades(page, 0, 14)
  await abrir(page, { nome: 'filtro', rota: '/p/sandbox#concluidas' }, true)
  const campo = page.getByRole('searchbox', { name: 'Filtrar pelo título' })
  await expect(campo).toBeVisible()
  await expect(page.locator('.c-concluida')).toHaveCount(14)
  // A mais recente primeiro.
  await expect(page.locator('.c-concluida strong').first()).toHaveText('Concluída 14')
  await campo.fill('REUNIAO')
  await expect(page.locator('.c-concluida')).toHaveCount(1)
  await expect(page.locator('.c-concluida strong')).toHaveText('Reunião semanal')
  await campo.fill('zzz')
  await expect(page.locator('.c-concluida')).toHaveCount(0)
  await expect(page.getByText('Nenhuma com esse título.')).toBeVisible()
  await campo.fill('')
  await expect(page.locator('.c-concluida')).toHaveCount(14)
  const b = (await campo.boundingBox())!
  expect(b.height).toBeGreaterThanOrEqual(40)
})

test('lista vazia diz a frase, e o endereço de uma lista sem nada mostra a outra', async ({ page }) => {
  await abrir(page, { nome: 'vazia', rota: '/p/sandbox#registradas' }, true)
  await expect(page.getByText('Nenhuma registrada neste projeto.')).toBeVisible()

  // Sem registrada e com concluída: #registradas mostra as concluídas.
  await comAtividades(page, 0, 3)
  await abrir(page, { nome: 'so-concluidas', rota: '/p/sandbox#registradas' }, true)
  await expect(page.locator('.c-concluida')).toHaveCount(3)
  await expect(page.locator('.c-troca a[aria-current="page"]')).toHaveText(/Concluídas\s*3/)
})

for (const largura of [375, 320]) {
  test(`sem estouro horizontal em ${largura} px: o projeto e as duas listas`, async ({ page }) => {
    await comAtividades(page, 2, 14)
    await page.setViewportSize({ width: largura, height: 740 })
    for (const rota of ['/p/sandbox', '/p/sandbox#registradas', '/p/sandbox#concluidas']) {
      await abrir(page, { nome: 'largura', rota }, true)
      await semEstouro(page)
    }
    await abrir(page, telaDe('projeto', true), true)
    await semEstouro(page)
  })
}
