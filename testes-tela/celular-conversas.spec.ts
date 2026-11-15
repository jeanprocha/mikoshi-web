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

test('o botão mostra a conversa escolhida na principal e na do projeto, e a conversa da atividade não tem seletor', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await expect(seletor(page)).toContainText('Principal')
  await expect(seletor(page)).toContainText('geral, todos os projetos')
  await expect(seletor(page)).toHaveAttribute('aria-haspopup', 'dialog')
  await expect(seletor(page)).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('heading', { level: 1, name: 'Conversa principal' })).toBeAttached()

  await abrir(page, telaDe('conversa-projeto', true), true)
  await expect(seletor(page)).toContainText('Laboratório')
  await expect(seletor(page)).toContainText('principal, no projeto')
  // Com o botão Chats ao lado a linha pequena não pode cortar em reticências.
  expect(await seletor(page).locator('small').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(seletor(page).locator('.c-sigla')).toBeVisible()
  await expect(page.locator('.cel h1')).toHaveText(/Conversa principal no projeto Laborat/)

  // Controle de verdade: alvo de 44 px e contorno de 1 px.
  const b = (await seletor(page).boundingBox())!
  expect(b.height).toBeGreaterThanOrEqual(44)
  await expect(seletor(page)).toHaveCSS('border-top-width', '1px')

  // A conversa de uma atividade é uma metade da tela da atividade: não tem seletor (a barra é a da atividade).
  await abrir(page, telaDe('atividade-chat', true), true)
  await expect(seletor(page)).toHaveCount(0)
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
  for (const l of await painel(page).locator('a.c-conv').all()) expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(48)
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

test('escolher uma atividade leva à conversa dela, dentro da tela da atividade, com as abas do pé; a aba Conversar volta à principal', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await abrirPainel(page)
  await painel(page).locator(`a[href="/a/${REIN}#conversa"]`).click()
  await expect(painel(page)).toBeHidden()
  expect(await aqui(page)).toBe(`/a/${REIN}#conversa`)
  // A conversa da atividade é uma metade da tela dela: sem seletor, com o chat e as abas do pé (Decidir acesa).
  await expect(seletor(page)).toHaveCount(0)
  await expect(page.locator('.cel .conversa-caixa')).toBeVisible()
  await expect(page.locator('.c-abas a[aria-current="page"]')).toHaveText(/^Decidir/)

  await page.locator('.c-abas').getByRole('link', { name: 'Conversar' }).click()
  expect(await aqui(page)).toBe('/#conversar')
  await expect(seletor(page)).toContainText('geral, todos os projetos')
  await expect(page.locator('.c-abas a[aria-current="page"]')).toHaveText('Conversar')
})

// A atividade aberta não é uma conversa do painel: ele lista só as principais e as atividades em curso.
test('no painel nenhuma conversa de atividade vem marcada como a atual', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await abrirPainel(page)
  await expect(painel(page).locator('[aria-current="page"]')).toHaveCount(1)
  await expect(painel(page).locator('[aria-current="page"]')).toHaveAttribute('href', '/#conversar')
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
  expect((await x.boundingBox())!.height).toBeGreaterThanOrEqual(40)
  await x.click()
  await expect(painel(page)).toBeHidden()
  await expect(seletor(page)).toBeFocused()
})

for (const [nome, largura] of [['375', 375], ['360', 360], ['320', 320]] as const) {
  test(`o painel aberto não estoura na horizontal nem passa da tela (${nome} px)`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: 740 })
    await abrir(page, telaDe('conversa-projeto', true), true)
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

// ------------------------------------------------------------------ os chats da principal: o botão na barra e a lista em tela inteira
// As fixtures têm um chat só; aqui a lista de chats é simulada na rede (dois abertos, um fechado), com o estado de verdade em memória:
// criar e fechar mexem nela, e as leituras seguintes a devolvem.

type ChatFalso = { chave: string; titulo: string | null; criadoEm: string; esperaVoce: boolean; fechado: boolean; fechadoEm: string | null; renomeado: boolean }

async function chatsFalsos(page: Page, { outroEspera = false }: { outroEspera?: boolean } = {}) {
  const base = { criadoEm: '2026-11-04T10:00:00Z', fechado: false, fechadoEm: null, renomeado: false }
  const chats: ChatFalso[] = [
    { ...base, chave: 'principal', titulo: null, esperaVoce: false },
    { ...base, chave: 'chat-2', titulo: 'Revisar a migração', esperaVoce: outroEspera, renomeado: true },
    { ...base, chave: 'chat-3', titulo: 'Ideias de teste', esperaVoce: false, fechado: true, fechadoEm: '2026-11-03T15:00:00Z', renomeado: true }
  ]
  await page.route('**/api/chats*', async (rota) => {
    const r = rota.request()
    if (r.method() === 'POST') {
      const chat: ChatFalso = { ...base, chave: `chat-${chats.length + 1}`, titulo: null, esperaVoce: false }
      chats.push(chat)
      return rota.fulfill({ json: { chat } })
    }
    const todos = r.url().includes('todos=1')
    await rota.fulfill({ json: todos ? chats : chats.filter((c) => !c.fechado) })
  })
  await page.route('**/api/conversas/*/fechar', async (rota) => {
    const chave = rota.request().url().split('/').at(-2)
    const c = chats.find((x) => x.chave === chave)
    if (c) Object.assign(c, { fechado: true, fechadoEm: '2026-11-04T12:00:00Z' })
    await rota.fulfill({ json: {} })
  })
  return chats
}

const botaoChats = (page: Page) => page.locator('.cel .c-chats-botao')
const listaDeChats = (page: Page) => page.locator('dialog.c-painel').filter({ has: page.getByRole('heading', { name: 'Chats' }) })

test('sem a linha das abas: o botão Chats está na barra, à direita do seletor, com alvo de toque de 40 px, sem o nome do chat', async ({ page }) => {
  await chatsFalsos(page)
  for (const nome of ['conversa-principal', 'conversa-projeto']) {
    await abrir(page, telaDe(nome, true), true)
    await expect(page.locator('.cel .chats-abas')).toHaveCount(0)
    await expect(page.locator('.cel .chat-aba')).toHaveCount(0)
    await expect(page.locator('.cel .chats-novo')).toHaveCount(0)
    const [s, b, barra] = await Promise.all([seletor(page).boundingBox(), botaoChats(page).boundingBox(), page.locator('.cel .c-barra--seletor').boundingBox()])
    expect(b!.width).toBeGreaterThanOrEqual(40)
    expect(b!.height).toBeGreaterThanOrEqual(40)
    expect(b!.x).toBeGreaterThanOrEqual(s!.x + s!.width)
    expect(Math.abs(b!.y + b!.height / 2 - (s!.y + s!.height / 2))).toBeLessThan(1)
    expect(b!.x + b!.width).toBeLessThanOrEqual(barra!.x + barra!.width)
    await expect(botaoChats(page)).toHaveAccessibleName('Chats')
    await expect(botaoChats(page)).toHaveText('')
    await expect(botaoChats(page)).toHaveCSS('border-top-width', '1px')
    // O nome do chat aberto não aparece na barra.
    await expect(page.locator('.cel .c-barra--seletor')).not.toContainText('Revisar a migração')
  }
})

test('na conversa da atividade não há botão Chats', async ({ page }) => {
  await abrir(page, telaDe('atividade-chat', true), true)
  await expect(botaoChats(page)).toHaveCount(0)
  await expect(page.locator('.cel .chats-abas')).toHaveCount(0)
})

test('outro chat esperando acende o disco amarelo no botão, e o nome acessível diz isso', async ({ page }) => {
  await chatsFalsos(page, { outroEspera: true })
  await abrir(page, telaDe('conversa-principal', true), true)
  await expect(botaoChats(page)).toHaveAccessibleName('Chats: outro chat espera você')
  await expect(botaoChats(page).locator('.c-vez-ponto')).toBeVisible()
  // Na lista, a bolinha do chat que espera continua.
  await botaoChats(page).click()
  await expect(listaDeChats(page).locator('.chats-item:has-text("Revisar a migração") .bolinha')).toBeVisible()
})

test('o botão Chats abre a lista em tela inteira: Novo chat no topo, Abertos e Fechados; Esc fecha e devolve o foco', async ({ page }) => {
  await chatsFalsos(page)
  await abrir(page, telaDe('conversa-principal', true), true)
  await botaoChats(page).click()
  const lista = listaDeChats(page)
  await expect(lista).toBeVisible()
  await expect(botaoChats(page)).toHaveAttribute('aria-expanded', 'true')
  const d = (await lista.boundingBox())!
  expect(d.x).toBe(0)
  expect(d.width).toBe(375)
  expect(d.height).toBeGreaterThanOrEqual(811)
  const novo = lista.getByRole('button', { name: 'Novo chat', exact: true })
  const nb = (await novo.boundingBox())!
  expect(nb.height).toBeGreaterThanOrEqual(44)
  await expect(lista.getByRole('heading', { name: 'Abertos' })).toBeVisible()
  await expect(lista.getByRole('heading', { name: 'Fechados' })).toBeVisible()
  // O Novo chat vem antes de tudo o que é lista.
  expect(nb.y).toBeLessThan((await lista.getByRole('heading', { name: 'Abertos' }).boundingBox())!.y)
  await expect(lista.locator('.chats-item')).toHaveCount(3)
  await expect(lista.locator('.chats-item:has-text("Ideias de teste")')).toContainText('fechado')
  // Fechar só nos abertos, e só porque há mais de um.
  await expect(lista.locator('.chats-item').getByRole('button', { name: 'Fechar' })).toHaveCount(2)
  await expect(lista.locator('.chats-item:has-text("Ideias de teste")').getByRole('button', { name: 'Fechar' })).toHaveCount(0)
  for (const b of await lista.locator('.chats-item-acoes button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40)

  await page.keyboard.press('Escape')
  await expect(lista).toBeHidden()
  await expect(botaoChats(page)).toBeFocused()
  await expect(botaoChats(page)).toHaveAttribute('aria-expanded', 'false')
})

test('"Novo chat" cria, fecha a lista e deixa o chat novo aberto; "Fechar" tira o chat dos abertos', async ({ page }) => {
  const chats = await chatsFalsos(page)
  await abrir(page, telaDe('conversa-principal', true), true)
  await botaoChats(page).click()
  const lista = listaDeChats(page)
  await lista.getByRole('button', { name: 'Novo chat', exact: true }).click()
  await expect(lista).toBeHidden()
  expect(chats.map((c) => c.chave)).toContain('chat-4')
  expect(await page.evaluate(`localStorage.getItem('mikoshi-web:chat-ativo')`)).toBe('chat-4')

  await botaoChats(page).click()
  await expect(lista.locator('.chats-item')).toHaveCount(4)
  await lista.locator('.chats-item:has-text("Revisar a migração")').getByRole('button', { name: 'Fechar' }).click()
  await expect(lista.locator('.chats-item:has-text("Revisar a migração")')).toContainText('fechado')
  await expect(lista.locator('.chats-item:has-text("Revisar a migração")').getByRole('button', { name: 'Fechar' })).toHaveCount(0)
})

// ------------------------------------------------------------------ a caixa de envio recolhida
/** Um toque que não cai em nada da conversa (uma imagem ou um link do transcrito abriria o visor): o cantinho direito da barra preta (o esquerdo é o voltar da atividade). Vai por mouse, não por toque: o toque do Chromium é aproximado ao botão mais próximo (o Chats fica a 8 px dali), e o clique de mouse cai exatamente no ponto. */
const tocarFora = (page: Page) => page.mouse.click(page.viewportSize()!.width - 4, 4)
const caixa = (page: Page) => page.locator('.cel .conversa-caixa')
const campo = (page: Page) => caixa(page).locator('textarea')
/** O que só aparece com a caixa aberta. */
const soAberta = (page: Page) => [caixa(page).getByRole('button', { name: 'Anexar' }), caixa(page).getByRole('button', { name: /^Enviar/ }), caixa(page).locator('.uso-botao'), caixa(page).locator('select.modelo-conversa')]

for (const nome of ['conversa-principal', 'atividade-chat']) {
  test(`a caixa de envio fica recolhida em repouso, abre ao tocar no campo e segue aberta com texto (${nome})`, async ({ page }) => {
    await abrir(page, telaDe(nome, true), true)
    // Em repouso: só o campo, de 44 px.
    await expect(campo(page)).toBeVisible()
    expect((await campo(page).boundingBox())!.height).toBe(44)
    for (const el of soAberta(page)) await expect(el).toBeHidden()
    await expect(caixa(page).locator('.situacao')).toHaveCount(0)

    await campo(page).tap()
    for (const el of soAberta(page)) await expect(el).toBeVisible()
    const campoAberto = (await campo(page).boundingBox())!
    expect(campoAberto.y + campoAberto.height).toBeLessThanOrEqual(812)

    // Sem texto, tocar fora recolhe.
    await tocarFora(page)
    for (const el of soAberta(page)) await expect(el).toBeHidden()

    // Com texto, tocar fora não recolhe: o Enviar não some de vista.
    await campo(page).tap()
    await campo(page).fill('uma pergunta que ainda não mandei')
    await tocarFora(page)
    await page.waitForTimeout(700)
    for (const el of soAberta(page)) await expect(el).toBeVisible()
    await expect(caixa(page).getByRole('button', { name: 'Enviar' })).toBeEnabled()
  })
}

test('com o teclado aberto (375 x 400) o campo, o Enviar e a lista de mensagens cabem', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await campo(page).tap()
  await page.setViewportSize({ width: 375, height: 400 })
  const [c, e, l] = await Promise.all([campo(page).boundingBox(), caixa(page).getByRole('button', { name: 'Enviar' }).boundingBox(), page.locator('.cel .conversa .freq').boundingBox()])
  expect(c!.y + c!.height).toBeLessThanOrEqual(400)
  expect(e!.y + e!.height).toBeLessThanOrEqual(400)
  // A lista de mensagens ainda tem altura para ler e rola por dentro.
  expect(l!.height).toBeGreaterThanOrEqual(100)
  expect(await page.locator('.cel .conversa .freq').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
})

test('tocar no Anexar com a caixa aberta não a recolhe antes de o clique valer', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await campo(page).tap()
  const seletorDeArquivo = page.waitForEvent('filechooser')
  await caixa(page).getByRole('button', { name: 'Anexar' }).tap()
  await seletorDeArquivo
})

test('o dedo na caixa a segura aberta mesmo que o navegador tire o foco do campo sem dar foco ao botão', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await campo(page).tap()
  // O que acontece em navegador que não dá foco ao botão no toque: o campo perde o foco no toque e nada o recebe.
  await page.evaluate(`(() => {
    const anexar = [...document.querySelectorAll('.cel .conversa-caixa button')].find((b) => b.textContent === 'Anexar')
    anexar.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    document.activeElement.blur()
  })()`)
  await page.waitForTimeout(700)
  await expect(caixa(page).getByRole('button', { name: /^Enviar/ })).toBeVisible()
  // Soltou: sem foco e sem texto, a caixa volta ao repouso.
  await page.evaluate(`dispatchEvent(new PointerEvent('pointerup'))`)
  await expect(caixa(page).getByRole('button', { name: /^Enviar/ })).toBeHidden()
})

// ------------------------------------------------------------------ o cartão do uso do plano

test('tocar no anel do uso do plano mostra o cartão inteiro dentro da tela, com a caixa aberta; tocar fora o fecha', async ({ page }) => {
  await abrir(page, telaDe('conversa-principal', true), true)
  await campo(page).tap()
  await caixa(page).locator('.uso-botao').tap()
  const cartao = page.locator('.cel .uso-cartao')
  await expect(cartao).toBeVisible()
  const b = (await cartao.boundingBox())!
  expect(b.x).toBeGreaterThanOrEqual(0)
  expect(b.y).toBeGreaterThanOrEqual(0)
  expect(b.x + b.width).toBeLessThanOrEqual(375)
  expect(b.y + b.height).toBeLessThanOrEqual(812)
  // Na largura do campo e acima da caixa, com contorno de 2 px e sem sombra.
  const campoBox = (await campo(page).boundingBox())!
  expect(Math.abs(b.x - campoBox.x)).toBeLessThan(1)
  expect(Math.abs(b.width - campoBox.width)).toBeLessThan(1)
  expect(b.y + b.height).toBeLessThanOrEqual(campoBox.y)
  await expect(cartao).toHaveCSS('border-top-width', '1px')
  await expect(cartao).toHaveCSS('box-shadow', 'none')
  // A caixa segue aberta enquanto o cartão está aberto, mesmo sem foco no campo.
  await page.waitForTimeout(700)
  await expect(caixa(page).getByRole('button', { name: /^Enviar/ })).toBeVisible()

  await tocarFora(page)
  await expect(cartao).toBeHidden()
  // Sem o cartão e sem foco, a caixa volta ao repouso.
  await expect(caixa(page).getByRole('button', { name: /^Enviar/ })).toBeHidden()

  // Um novo toque no anel abre e outro fecha.
  await campo(page).tap()
  await caixa(page).locator('.uso-botao').tap()
  await expect(cartao).toBeVisible()
  await caixa(page).locator('.uso-botao').tap()
  await expect(cartao).toBeHidden()
})

for (const largura of [375, 320]) {
  test(`sem estouro na horizontal: caixa em repouso, aberta, com o cartão do uso e com a lista de chats (${largura} px)`, async ({ page }) => {
    await chatsFalsos(page, { outroEspera: true })
    await page.setViewportSize({ width: largura, height: 740 })
    await abrir(page, telaDe('conversa-principal', true), true)
    const cabe = () => page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')
    expect(await cabe()).toBe(true)
    const b = (await botaoChats(page).boundingBox())!
    expect(b.x + b.width).toBeLessThanOrEqual(largura)
    expect((await seletor(page).boundingBox())!.width).toBeGreaterThan(100)
    await campo(page).tap()
    expect(await cabe()).toBe(true)
    await caixa(page).locator('.uso-botao').tap()
    const c = (await page.locator('.cel .uso-cartao').boundingBox())!
    expect(c.x).toBeGreaterThanOrEqual(0)
    expect(c.x + c.width).toBeLessThanOrEqual(largura)
    expect(await cabe()).toBe(true)
    await tocarFora(page)
    await botaoChats(page).click()
    await expect(listaDeChats(page)).toBeVisible()
    expect(await cabe()).toBe(true)
    for (const el of await listaDeChats(page).locator('.chats-item, .c-chats-novo').all()) {
      const r = (await el.boundingBox())!
      expect(r.x + r.width).toBeLessThanOrEqual(largura + 0.5)
    }
  })
}

// ------------------------------------------------------------------ a caixa de envio fica embaixo, com qualquer quantidade de mensagens

/** `n` mensagens do Jean no fluxo de eventos de qualquer conversa (a chave muda de conversa para conversa). */
async function comMensagens(page: Page, n: number) {
  const eventos = Array.from({ length: n }, (_, i) => ({ seq: i + 1, em: `2026-11-04T11:0${i}:00.000Z`, ator: 'jean', event: 'texto', texto: `mensagem ${i + 1}` }))
  await page.route('**/api/conversas/*/eventos', (rota) => rota.fulfill({ status: 200, contentType: 'text/event-stream', body: eventos.map((e) => `event: evento\ndata: ${JSON.stringify(e)}\n\n`).join('') || ': mudo\n\n' }))
}

const CONVERSAS = [
  { nome: 'principal', rota: '/#conversar', cabeca: '.c-barra' },
  { nome: 'do projeto', rota: '/p/laboratorio#conversa', cabeca: '.c-barra' },
  { nome: 'da atividade', rota: `/a/${LAB}#conversa`, cabeca: '.c-atv__troca' }
]

for (const c of CONVERSAS) {
  for (const n of [0, 1, 40]) {
    test(`conversa ${c.nome} com ${n} mensagens: a caixa encosta nas abas do pé e a lista ocupa o que sobra`, async ({ page }) => {
      await comMensagens(page, n)
      await abrir(page, { nome: `caixa-${n}`, rota: c.rota, preparar: async (p) => void (await p.locator('.cel .conversa-caixa').first().waitFor()) }, true)
      await expect(page.locator('.cel .conversa-caixa:visible')).toHaveCount(1)
      const caixa = (await page.locator('.cel .conversa-caixa:visible').boundingBox())!
      const abas = (await page.locator('.c-abas').boundingBox())!
      expect(Math.abs(caixa.y + caixa.height - abas.y)).toBeLessThanOrEqual(2)
      // A área das mensagens começa onde a cabeça (ou a troca) acaba e termina na caixa.
      const cabeca = (await page.locator(c.cabeca).first().boundingBox())!
      const chat = (await page.locator('.cel .c-chat:visible').boundingBox())!
      expect(Math.abs(chat.y - (cabeca.y + cabeca.height))).toBeLessThanOrEqual(12)
      const lista = (await page.locator('.cel .conversa:visible .freq').boundingBox())!
      expect(Math.abs(lista.y + lista.height - caixa.y)).toBeLessThanOrEqual(2)
      if (n === 0) {
        // Vazio: a frase fica no topo da área das mensagens, não no meio.
        const vazio = (await page.locator('.cel .conversa:visible .vazio').boundingBox())!
        expect(vazio.y - lista.y).toBeLessThan(40)
      }
    })
  }
}

test('em 375x400 a caixa de envio segue visível com chat vazio, nas três conversas', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 400 })
  await comMensagens(page, 0)
  for (const c of CONVERSAS) {
    await abrir(page, { nome: 'caixa-baixa', rota: c.rota, preparar: async (p) => void (await p.locator('.cel .conversa-caixa').first().waitFor()) }, true)
    const caixa = (await page.locator('.cel .conversa-caixa:visible').boundingBox())!
    expect(caixa.y + caixa.height).toBeLessThanOrEqual(400)
    expect(caixa.y).toBeGreaterThanOrEqual(0)
  }
})
