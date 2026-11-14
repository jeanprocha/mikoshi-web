import { expect, type Page, test } from '@playwright/test'
import { abrir, telaDe } from './telas.ts'

// A tela da atividade da casca do celular: a barra com o botão de opções (e o painel com custo, VPN, entradas de trabalho, recado e
// cancelamento), a cabeça, a troca Fases/Conversa e os dois corpos. Os dados vêm das fixtures (testes-tela/servidor.ts); o que elas
// não têm (atividade concluída, VPN ligada, o envio do recado) entra pelas rotas.

test.beforeEach(({}, info) => test.skip(info.project.name !== 'celular', 'só a casca do celular'))

const LAB = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'

const aqui = (page: Page) => page.evaluate('location.pathname + location.hash') as Promise<string>
const painel = (page: Page) => page.locator('dialog.c-painel')
const opcoes = (page: Page) => page.getByRole('button', { name: /^Opções da atividade/ })
const troca = (page: Page) => page.locator('.c-atv__troca .c-troca')

/** Nada vaza para os lados: o documento não é mais largo que a janela. */
const semEstouro = async (page: Page) => {
  const [largura, janela] = (await page.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')) as [number, number]
  expect(largura).toBeLessThanOrEqual(janela)
}

/** A atividade do Laboratório como concluída: nada espera e nenhum agente a conduz. */
async function concluida(page: Page) {
  // O fluxo ao vivo manda o detalhe de verdade logo que abre e, chegando depois da leitura, desfaria o disfarce: ele fica mudo.
  await page.route(`**/api/atividades/${LAB}/eventos`, (rota) => rota.fulfill({ status: 200, contentType: 'text/event-stream', body: ': mudo\n\n' }))
  await page.route(`**/api/atividades/${LAB}`, async (rota) => {
    const r = await rota.fetch()
    const d = await r.json()
    d.resumo = { ...d.resumo, estado: 'concluida', perguntaAberta: null }
    d.pergunta = null
    await rota.fulfill({ response: r, json: d })
  })
}

const vpnLigada = (page: Page) => page.route('**/api/projetos/*/vpn', (rota) => rota.fulfill({ json: { tipo: 'openvpn3', nome: 'Rede do laboratório', ligada: true, nossa: true, caiEm: '2026-11-04T12:05:00Z', erro: null } }))

test('a barra não mostra mais o custo e traz o botão de opções, de pelo menos 40 px', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  await expect(page.locator('.c-barra strong')).toHaveText('Atividade')
  await expect(page.locator('.c-barra small')).toHaveCount(0)
  await expect(page.locator('.c-barra')).not.toContainText('US$')
  const b = (await opcoes(page).boundingBox())!
  expect(b.width).toBeGreaterThanOrEqual(40)
  expect(b.height).toBeGreaterThanOrEqual(40)
  await expect(opcoes(page)).toHaveAttribute('aria-haspopup', 'dialog')
  await expect(opcoes(page)).toHaveAttribute('aria-expanded', 'false')
  // O título da atividade segue sendo o h1 da tela.
  await expect(page.locator('.cel h1')).toContainText('Tarefas vencidas')
})

test('o painel de uma atividade em curso traz custo, entradas, recado e cancelamento, e o Esc o fecha devolvendo o foco', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  await opcoes(page).tap()
  await expect(painel(page)).toBeVisible()
  await expect(painel(page).getByRole('heading', { name: 'Opções' })).toBeVisible()
  await expect(opcoes(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(painel(page).locator('.c-opcoes__custo')).toContainText('Custo')
  await expect(painel(page).locator('.c-opcoes__valor')).toHaveText(/\$/)
  await expect(painel(page).getByRole('link', { name: /^Documentos \(\d+\)$/ })).toBeVisible()
  await expect(painel(page).getByRole('link', { name: 'Banco do projeto' })).toHaveAttribute('href', '/p/laboratorio#banco')
  await expect(painel(page).getByRole('link', { name: 'Terminal na VPS' })).toHaveAttribute('href', '/#terminal')
  await expect(painel(page).getByRole('button', { name: 'Mandar recado' })).toBeVisible()
  await expect(painel(page).getByRole('button', { name: 'Cancelar atividade' })).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(painel(page)).toBeHidden()
  await expect(opcoes(page)).toBeFocused()
  await expect(opcoes(page)).toHaveAttribute('aria-expanded', 'false')

  // O X também fecha e devolve o foco.
  await opcoes(page).tap()
  await painel(page).getByRole('button', { name: 'Fechar' }).tap()
  await expect(painel(page)).toBeHidden()
  await expect(opcoes(page)).toBeFocused()
})

test('numa atividade concluída o painel não tem recado nem cancelamento', async ({ page }) => {
  await concluida(page)
  await abrir(page, telaDe('atividade', true), true)
  await opcoes(page).tap()
  await expect(painel(page).getByRole('link', { name: /^Documentos/ })).toBeVisible()
  await expect(painel(page).getByRole('button', { name: 'Mandar recado' })).toHaveCount(0)
  await expect(painel(page).getByRole('button', { name: 'Cancelar atividade' })).toHaveCount(0)
})

test('com a VPN ligada o botão leva o ponto e o aviso, e o painel mostra o estado da VPN', async ({ page }) => {
  await vpnLigada(page)
  await abrir(page, telaDe('atividade', true), true)
  await expect(opcoes(page)).toHaveAccessibleName('Opções da atividade: VPN ligada')
  await expect(opcoes(page).locator('.c-opcoes-ponto')).toBeVisible()
  // O corpo da tela não tem mais o bloco da VPN.
  await expect(page.locator('.c-atv__corpo .vpn')).toHaveCount(0)

  await opcoes(page).tap()
  const vpn = painel(page).locator('.vpn')
  await expect(vpn).toBeVisible()
  await expect(vpn).toContainText('VPN')
  await expect(vpn).toContainText('ligada')
  // Abre o seletor, onde se liga, desliga e prorroga.
  await vpn.getByRole('button').first().tap()
  await expect(painel(page).getByRole('switch', { name: 'Desligar a VPN' })).toBeVisible()
  await expect(painel(page).getByRole('button', { name: /Manter mais 5 min/ })).toBeVisible()
})

test('sem VPN ligada o botão fica sem ponto', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  await expect(opcoes(page)).toHaveAccessibleName('Opções da atividade')
  await expect(opcoes(page).locator('.c-opcoes-ponto')).toHaveCount(0)
})

test('"Documentos" fecha o painel e leva a #docs', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  await opcoes(page).tap()
  await painel(page).getByRole('link', { name: /^Documentos/ }).click()
  await expect(painel(page)).toBeHidden()
  expect(await aqui(page)).toBe(`/a/${LAB}#docs`)
})

test('o recado abre o formulário dentro do painel e, entregue, fecha o painel e deixa o aviso na tela', async ({ page }) => {
  await page.route(`**/api/atividades/${LAB}/recado`, (rota) => rota.fulfill({ json: { mensagem: 'Recado gravado: a Arquiteta lê na próxima volta.', esperaResposta: false } }))
  await abrir(page, telaDe('atividade', true), true)
  await opcoes(page).tap()
  await painel(page).getByRole('button', { name: 'Mandar recado' }).tap()
  const campo = painel(page).getByRole('textbox')
  await expect(campo).toBeVisible()
  await campo.fill('Confira também o caso do prazo vazio.')
  await painel(page).getByRole('button', { name: 'Mandar', exact: true }).tap()
  await expect(painel(page)).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'Recado gravado' })).toBeVisible()

  // O cancelamento mantém a confirmação.
  await opcoes(page).tap()
  await painel(page).getByRole('button', { name: 'Cancelar atividade' }).tap()
  await painel(page).getByRole('textbox').fill('Não vale mais.')
  await painel(page).getByRole('button', { name: 'Pedir o cancelamento' }).tap()
  await expect(painel(page).getByText('Confirma?')).toBeVisible()
  await expect(painel(page).getByRole('button', { name: 'Sim, cancelar a atividade' })).toBeVisible()
})

test('o corpo não tem mais as entradas antigas, e a troca Fases/Conversa fica logo abaixo do estado, depois da chamada', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  await expect(page.locator('.c-atv__corpo .c-bloco--links')).toHaveCount(0)
  await expect(page.locator('.c-atv__corpo').getByText('Terminal na VPS')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Mandar recado' })).toBeHidden()

  await expect(troca(page).getByRole('link')).toHaveText([/^Fases/, /^Conversa$/])
  await expect(troca(page).getByRole('link', { name: /^Fases/ })).toHaveAttribute('aria-current', 'page')
  const topo = async (seletor: string) => (await page.locator(seletor).first().boundingBox())!.y
  // O LAB espera você: a chamada amarela fica ACIMA da troca, e a troca acima das fases.
  await expect(page.locator('.c-chama')).toBeVisible()
  expect(await topo('.c-estado-frase')).toBeLessThan(await topo('.c-chama'))
  expect(await topo('.c-chama')).toBeLessThan(await topo('.c-atv__troca'))
  expect(await topo('.c-atv__troca')).toBeLessThan(await topo('.c-atv__corpo .c-bloco h2'))
})

test('/a/<slug> mostra as fases e /a/<slug>#conversa mostra o chat com a caixa de envio', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  await expect(page.locator('.c-atv__corpo .c-bloco h2', { hasText: 'Fases' })).toBeAttached()
  // O título "Fases" não se repete à vista: a troca já diz; o h2 existe só para o leitor de tela.
  await expect(page.locator('.c-atv__corpo .c-bloco h2:not(.c-so-leitor)')).toHaveCount(0)
  await expect(page.locator('.cel .conversa-caixa')).toHaveCount(0)

  await abrir(page, telaDe('atividade-chat', true), true)
  await expect(troca(page).getByRole('link', { name: 'Conversa' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('.cel .msg-linha').first()).toBeVisible()
  await expect(page.locator('.cel .conversa-caixa textarea')).toBeVisible()
  await expect(page.locator('.c-atv__corpo .c-bloco h2', { hasText: 'Fases' })).toHaveCount(0)
  // A cabeça encolhida: título em uma linha, trajeto curto, sem o "Agora: …".
  await expect(page.locator('.c-cabeca h1')).toHaveCSS('white-space', 'nowrap')
  await expect(page.locator('.c-cabeca .c-trajeto--curto')).toBeVisible()
  await expect(page.locator('.c-estado-frase--fase')).toBeHidden()
})

test('o que se digitou na Conversa continua lá depois de ir a Fases e voltar, e escondida ela não ocupa a tela', async ({ page }) => {
  await abrir(page, telaDe('atividade-chat', true), true)
  const campo = page.locator('.cel .conversa-caixa textarea')
  await campo.tap()
  await campo.fill('rascunho que ainda não mandei')

  await troca(page).getByRole('link', { name: /^Fases/ }).click()
  expect(await aqui(page)).toBe(`/a/${LAB}`)
  // Escondida: fora da vista, fora do foco e do leitor, sem altura e sem empurrar as fases.
  await expect(campo).toBeHidden()
  await expect(page.locator('.c-atv__conversa')).toHaveAttribute('inert', '')
  await expect(page.locator('.c-atv__conversa')).toBeHidden()
  await expect(page.locator('.c-estado-frase--fase')).toBeVisible()
  await expect(page.locator('.c-cabeca .c-trajeto--curto')).toHaveCount(0)
  await expect(page.locator('.c-atv__corpo .c-bloco h2', { hasText: 'Fases' })).toBeAttached()

  await troca(page).getByRole('link', { name: 'Conversa' }).click()
  await expect(campo).toBeVisible()
  await expect(campo).toHaveValue('rascunho que ainda não mandei')
})

test('trocar muda o endereço sem empilhar histórico e mantém o foco na troca', async ({ page }) => {
  await abrir(page, telaDe('home', true), true)
  // O endereço que a casca monta ao tocar numa atividade: um passo a mais no histórico.
  await page.evaluate(`(() => { history.pushState({ cel: 1 }, '', '/a/${LAB}' + location.search); dispatchEvent(new PopStateEvent('popstate')) })()`)
  await expect(troca(page)).toBeVisible()

  await troca(page).getByRole('link', { name: 'Conversa' }).click()
  expect(await aqui(page)).toBe(`/a/${LAB}#conversa`)
  await expect(troca(page).getByRole('link', { name: 'Conversa' })).toBeFocused()
  await troca(page).getByRole('link', { name: /^Fases/ }).click()
  expect(await aqui(page)).toBe(`/a/${LAB}`)
  await expect(troca(page).getByRole('link', { name: /^Fases/ })).toBeFocused()

  // Voltar UMA vez sai da atividade.
  await page.goBack()
  expect(await aqui(page)).toBe('/')
})

test('na Conversa as abas do pé aparecem com Decidir acesa; no pedido continuam escondidas', async ({ page }) => {
  await abrir(page, telaDe('atividade-chat', true), true)
  await expect(page.locator('.c-abas')).toBeVisible()
  await expect(page.locator('.c-abas a[aria-current="page"]')).toHaveText(/^Decidir/)
  await abrir(page, telaDe('cartao-comando', true), true)
  await expect(page.locator('.c-abas')).toHaveCount(0)
})

test('com a tela baixa a cabeça e a troca somem e a caixa de envio segue à vista', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 400 })
  await abrir(page, telaDe('atividade-chat', true), true)
  await expect(page.locator('.c-cabeca')).toBeHidden()
  await expect(page.locator('.c-atv__troca')).toBeHidden()
  const campo = page.locator('.cel .conversa-caixa textarea')
  await expect(campo).toBeVisible()
  const c = (await campo.boundingBox())!
  expect(c.y + c.height).toBeLessThanOrEqual(400)
  // Há mensagens à vista entre a barra e a caixa.
  const barra = (await page.locator('.c-barra').boundingBox())!
  const lista = (await page.locator('.cel .conversa .freq').boundingBox())!
  expect(lista.y).toBeGreaterThanOrEqual(barra.y + barra.height - 1)
  expect(lista.height).toBeGreaterThan(80)
})

for (const largura of [375, 320]) {
  test(`sem estouro horizontal em ${largura} px, nas fases, na conversa e com o painel aberto`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: 812 })
    await abrir(page, telaDe('atividade', true), true)
    await semEstouro(page)
    await opcoes(page).tap()
    await semEstouro(page)
    await painel(page).getByRole('button', { name: 'Fechar' }).tap()
    await abrir(page, telaDe('atividade-chat', true), true)
    await semEstouro(page)
  })
}
