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

const vpnLigada = (page: Page, nossa = true) => page.route('**/api/projetos/*/vpn', (rota) => rota.fulfill({ json: { tipo: 'openvpn3', nome: 'Rede do laboratório', ligada: true, nossa, caiEm: nossa ? '2026-11-04T12:05:00Z' : null, erro: null, desligadaPorInatividadeEm: null } }))
/** Conta os sinais de "tela em uso" (POST …/vpn/uso) que a página manda. */
const contarUsos = async (page: Page) => {
  const usos: string[] = []
  await page.route('**/api/projetos/*/vpn/uso', (rota) => {
    usos.push(`${rota.request().method()} ${new URL(rota.request().url()).pathname}`)
    return rota.fulfill({ json: { ok: true, caiEm: null } })
  })
  return usos
}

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
  await expect(painel(page).getByRole('button', { name: /Manter mais 10 min/ })).toBeVisible()
})

test('VPN derrubada por inatividade: o painel diz que ficou 10 minutos sem uso', async ({ page }) => {
  await page.route('**/api/projetos/*/vpn', (rota) => rota.fulfill({ json: { tipo: 'openvpn3', nome: 'Rede do laboratório', ligada: false, nossa: false, caiEm: null, erro: null, desligadaPorInatividadeEm: '2026-11-04T12:00:00Z' } }))
  await abrir(page, telaDe('atividade', true), true)
  await opcoes(page).tap()
  // O seletor abre sozinho uma vez, com o motivo.
  await expect(painel(page).getByRole('status').filter({ hasText: 'ficou 10 minutos sem uso' })).toBeVisible()
})

test('VPN nossa: um toque na página manda um sinal de uso e o segundo, logo depois, não manda outro', async ({ page }) => {
  await vpnLigada(page)
  const usos = await contarUsos(page)
  await abrir(page, telaDe('atividade', true), true)
  await opcoes(page).tap()
  await expect(painel(page).locator('.vpn')).toBeVisible()
  await page.touchscreen.tap(5, 5)
  await expect.poll(() => usos.length).toBe(1)
  await page.touchscreen.tap(8, 8)
  await page.waitForTimeout(500)
  expect(usos).toEqual([`POST /api/projetos/${usos[0]!.split('/')[3]}/vpn/uso`])
})

test('VPN que não é nossa: o toque na página não manda sinal de uso', async ({ page }) => {
  await vpnLigada(page, false)
  const usos = await contarUsos(page)
  await abrir(page, telaDe('atividade', true), true)
  await opcoes(page).tap()
  await expect(painel(page).locator('.vpn')).toBeVisible()
  await page.touchscreen.tap(5, 5)
  await page.waitForTimeout(500)
  expect(usos).toEqual([])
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

test('o corpo não tem mais as entradas antigas, e a troca fica logo abaixo do estado, sem a chamada amarela', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  await expect(page.locator('.c-atv__corpo .c-bloco--links')).toHaveCount(0)
  await expect(page.locator('.c-atv__corpo').getByText('Terminal na VPS')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Mandar recado' })).toBeHidden()

  // O LAB tem um cartão aberto: a troca tem só duas opções e a Conversa leva a marca da vez (é lá que se decide).
  await expect(troca(page).getByRole('link')).toHaveText([/^Fases/, /^Conversa/])
  await expect(troca(page).getByRole('link', { name: /^Conversa/ }).locator('.c-vez-ponto')).toBeVisible()
  await expect(troca(page).getByRole('link', { name: /^Conversa/ })).toHaveCSS('background-color', 'rgb(255, 209, 0)')
  await expect(troca(page).getByRole('link', { name: /^Fases/ })).toHaveAttribute('aria-current', 'page')
  // A cabeça é a sigla, o título e a frase de estado: o trajeto das seis paradas não está nesta tela.
  await expect(page.locator('.c-cabeca h1')).toBeVisible()
  await expect(page.locator('.c-cabeca .c-estado-frase').first()).toBeVisible()
  await expect(page.locator('.c-trajeto')).toHaveCount(0)
  const topo = async (seletor: string) => (await page.locator(seletor).first().boundingBox())!.y
  // A Conversa na troca faz o papel da chamada amarela, que saiu: o estado, a troca e depois as fases.
  await expect(page.locator('.c-chama')).toHaveCount(0)
  expect(await topo('.c-estado-frase')).toBeLessThan(await topo('.c-atv__troca'))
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
  // Escolhida, a Conversa fica cheia (preta) e ainda leva o disco da vez.
  await expect(troca(page).getByRole('link', { name: 'Conversa' })).toHaveCSS('background-color', 'rgb(17, 17, 17)')
  await expect(troca(page).getByRole('link', { name: 'Conversa' }).locator('.c-vez-ponto')).toBeVisible()
  await expect(page.locator('.cel .msg-linha').first()).toBeVisible()
  await expect(page.locator('.cel .conversa-caixa textarea')).toBeVisible()
  await expect(page.locator('.c-atv__corpo .c-bloco h2', { hasText: 'Fases' })).toHaveCount(0)
  // A cabeça encolhida: título em uma linha, sem trajeto e sem o "Agora: …".
  await expect(page.locator('.c-cabeca h1')).toHaveCSS('white-space', 'nowrap')
  await expect(page.locator('.c-trajeto')).toHaveCount(0)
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
  await expect(page.locator('.c-trajeto')).toHaveCount(0)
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

test('nas três vistas as abas do pé aparecem, com Decidir acesa', async ({ page }) => {
  for (const nome of ['atividade', 'atividade-chat', 'cartao-comando']) {
    await abrir(page, telaDe(nome, true), true)
    await expect(page.locator('.c-abas')).toBeVisible()
    await expect(page.locator('.c-abas a[aria-current="page"]')).toHaveText(/^Decidir/)
  }
})

// ------------------------------------------------------------------ o pedido, uma vista da tela da atividade

const DEMO = 'demo-2026-10-16-renomear-uma-tarefa'
const REIN = 'rein-2026-10-27-tarefas-vencidas-na-listagem'
const cartao = (page: Page) => page.locator('.c-pedido-rolagem .pedido')

test('#pedido é a tela da atividade com a vista do cartão: barra, troca sem opção escolhida, cartão e abas do pé', async ({ page }) => {
  await abrir(page, telaDe('cartao-comando', true), true)
  await expect(page.locator('.c-barra strong')).toHaveText('Atividade')
  await expect(opcoes(page)).toBeVisible()
  await expect(page.locator('.cel h1')).toContainText('Tarefas vencidas')
  // A troca só tem Fases e Conversa e nenhuma está escolhida: um toque volta a qualquer uma.
  await expect(troca(page).getByRole('link')).toHaveText([/^Fases/, /^Conversa/])
  await expect(troca(page).locator('[aria-current]')).toHaveCount(0)
  await expect(cartao(page)).toBeVisible()
  await expect(page.locator('.c-abas')).toBeVisible()
  // O nome do pedido e o tempo, que a barra preta do pedido mostrava, agora no topo do miolo.
  await expect(page.locator('.c-pedido-topo strong')).toHaveText('Comando no servidor')
  await expect(page.locator('.c-pedido-topo .c-dado')).toHaveText(/há/)
  // A cabeça fica curta, como na Conversa, e sem trajeto.
  await expect(page.locator('.c-trajeto')).toHaveCount(0)
  await expect(page.locator('.c-estado-frase--fase')).toBeHidden()
  await expect(page.locator('.cel h1')).toHaveCSS('white-space', 'nowrap')
})

test('sem pedido aberto a troca tem duas opções', async ({ page }) => {
  await concluida(page)
  await abrir(page, telaDe('atividade', true), true)
  await expect(troca(page).getByRole('link')).toHaveText([/^Fases/, /^Conversa$/])
  await expect(troca(page).locator('.c-vez-ponto')).toHaveCount(0)
})

test('o texto digitado no cartão sobrevive a uma ida ao chat e à volta pelo "Ver cartão"', async ({ page }) => {
  await abrir(page, telaDe('cartao-comando', true), true)
  const campo = cartao(page).locator('textarea')
  await campo.fill('só se for na homologação')
  await troca(page).getByRole('link', { name: 'Conversa' }).click()
  expect(await aqui(page)).toBe(`/a/${LAB}#conversa`)
  await expect(page.locator('.cel .acao-recomendada')).toBeVisible()
  await expect(cartao(page)).toBeHidden()
  await expect(troca(page).getByRole('link', { name: 'Conversa' })).toBeFocused()
  await page.locator('.cel .acao-recomendada').getByRole('button', { name: 'Ver cartão' }).click()
  expect(await aqui(page)).toBe(`/a/${LAB}#pedido`)
  await expect(campo).toBeVisible()
  await expect(campo).toHaveValue('só se for na homologação')
})

test('a Conversa não escolhida fica amarela e a escolhida fica cheia, com o disco nas duas; Fases nunca leva a marca', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  const conversa = troca(page).getByRole('link', { name: /^Conversa/ })
  await expect(conversa).toHaveCSS('background-color', 'rgb(255, 209, 0)')
  await expect(conversa.locator('.c-vez-ponto')).toBeVisible()
  await expect(troca(page).getByRole('link', { name: /^Fases/ }).locator('.c-vez-ponto')).toHaveCount(0)
  await conversa.click()
  await expect(conversa).toHaveCSS('background-color', 'rgb(17, 17, 17)')
  await expect(conversa.locator('.c-vez-ponto')).toBeVisible()
})

test('no cartão (#pedido) a Conversa segue amarela, e Fases volta com um toque', async ({ page }) => {
  await abrir(page, telaDe('cartao-comando', true), true)
  await expect(troca(page).getByRole('link', { name: /^Conversa/ })).toHaveCSS('background-color', 'rgb(255, 209, 0)')
  await troca(page).getByRole('link', { name: /^Fases/ }).click()
  expect(await aqui(page)).toBe(`/a/${LAB}`)
})

test('responder pelo cartão dentro da tela da atividade continua mostrando o Desfazer', async ({ page }) => {
  await page.route('**/api/atividades/*/responder', (rota) => (rota.request().method() === 'POST' ? rota.fulfill({ status: 200, contentType: 'application/json', body: '{}' }) : rota.fallback()))
  await abrir(page, telaDe('cartao-comando', true), true)
  await cartao(page).getByRole('button', { name: 'Executar', exact: true }).click()
  await expect(page.locator('.c-desfazer')).toContainText('Resposta: Executar')
  await page.locator('.c-desfazer').getByRole('button', { name: 'Desfazer' }).click()
  await expect(page.locator('.c-desfazer')).toHaveCount(0)
})

for (const [nome, rota] of [['comando', `/a/${LAB}#pedido`], ['plano', `/a/${DEMO}#pedido`], ['merge', `/a/${REIN}#pedido`]] as const) {
  test(`as opções do cartão de ${nome} ficam presas acima das abas do pé, à vista`, async ({ page }) => {
    await abrir(page, { nome: `pedido-${nome}`, rota, preparar: async (p) => void (await p.locator('.c-pedido-rolagem .pedido').waitFor()) }, true)
    const abas = (await page.locator('.c-abas').boundingBox())!
    const botoes = cartao(page).locator('button:visible')
    const ultimo = (await botoes.last().boundingBox())!
    expect(ultimo.y + ultimo.height).toBeLessThanOrEqual(abas.y + 1)
    // E a área de leitura que sobra não é um fiapo.
    const area = (await page.locator('.c-atv__pedido').boundingBox())!
    expect(area.height).toBeGreaterThan(260)
  })
}

test('em 375x400 a cabeça e a troca somem na vista Pedido, e o cartão segue à vista', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 400 })
  await abrir(page, { nome: 'pedido-baixo', rota: `/a/${LAB}#pedido`, preparar: async (p) => void (await p.locator('.c-pedido-rolagem .pedido').waitFor()) }, true)
  await expect(page.locator('.c-cabeca')).toBeHidden()
  await expect(page.locator('.c-atv__troca')).toBeHidden()
  await expect(cartao(page)).toBeVisible()
})

test('passos com título de três linhas não se encostam: pelo menos 8 px entre os blocos', async ({ page }) => {
  const longo = 'Uma fase com um título muito longo que ocupa três linhas inteiras na tela do celular e não pode encostar na fase seguinte'
  await page.route(`**/api/atividades/${LAB}`, async (rota) => {
    const r = await rota.fetch()
    const d = await r.json()
    d.atividade.fases = d.atividade.fases.map((f: { nome: string }) => ({ ...f, nome: longo }))
    await rota.fulfill({ response: r, json: d })
  })
  await page.route(`**/api/atividades/${LAB}/eventos`, (rota) => rota.fulfill({ status: 200, contentType: 'text/event-stream', body: ': mudo\n\n' }))
  await abrir(page, telaDe('atividade', true), true)
  // Sem linhas a lista é só das fases do plano, todas a fazer, e cada uma leva o nome longo.
  const titulos = page.locator('.c-passo__titulo')
  const n = await titulos.count()
  expect(n).toBeGreaterThan(2)
  expect((await titulos.first().boundingBox())!.height).toBeGreaterThan(40)
  const passos = page.locator('.c-passo')
  const caixas = []
  for (let i = 0; i < n; i++) caixas.push((await passos.nth(i).boundingBox())!)
  for (let i = 1; i < n; i++) expect(caixas[i]!.y - (caixas[i - 1]!.y + caixas[i - 1]!.height)).toBeGreaterThanOrEqual(8)
  // O disco fica no topo do bloco do título.
  const disco = (await page.locator('.c-passo__disco').first().boundingBox())!
  expect(Math.abs(disco.y - caixas[0]!.y)).toBeLessThanOrEqual(8)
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
    await abrir(page, telaDe('cartao-comando', true), true)
    await semEstouro(page)
    // As três opções da troca cabem em uma linha, sem corte.
    for (const el of await troca(page).getByRole('link').all()) expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  })
}

// ------------------------------------------------------------------ a aba Fases mostra o fluxo inteiro

const etapas = (page: Page) => page.locator('.c-fases .c-passo__etapa').allTextContents()
const passo = (page: Page, etapa: string, nome?: string) =>
  page
    .locator('.c-fases > li')
    .filter({ has: page.locator('.c-passo__etapa', { hasText: new RegExp(`^${etapa}$`) }) })
    .filter(nome ? { hasText: nome } : {})
    .first()
/** A atividade da REIN tem o fluxo completo (plano, techlead, seis fases, QA e fechamento): a lista só está pronta com o décimo item. */
const fluxoDaRein = { nome: 'fluxo-rein', rota: `/a/${REIN}`, preparar: async (p: Page) => void (await p.locator('.c-fases > li').nth(9).waitFor()) }

test('a troca diz só "Fases", sem a contagem, e o resumo do topo traz fases feitas, duração e devs', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  await expect(troca(page).getByRole('link').first()).toHaveText(/^Fases$/)
  await expect(page.locator('.c-troca__n')).toHaveCount(0)
  const resumo = page.locator('.c-passos__resumo')
  await expect(resumo).toContainText(/^3\/6 fases/)
  await expect(resumo).toContainText('no total')
  await expect(resumo).toContainText('devs')
})

test('a lista é o fluxo inteiro, em ordem de hora, e não só as fases do dev', async ({ page }) => {
  await abrir(page, fluxoDaRein, true)
  expect(await etapas(page)).toEqual(['PLAN', 'DEV', 'DEV 1', 'DEV 2', 'DEV 3', 'DEV 4', 'DEV 5', 'DEV 6', 'QA', 'FECHAMENTO'])
  await expect(page.locator('.c-passos__resumo')).toContainText(/^6\/6 fases/)
  // A perna que acabou diz "feito"; a fase do dev, "passou"; a segunda tentativa aparece na linha; os números vão em mono.
  await expect(passo(page, 'PLAN')).toContainText('feito')
  await expect(passo(page, 'DEV 1')).toContainText('passou')
  // A perna feita também tem o disco cheio com o "ok" (a classe `.perna` da mesa a esconderia).
  await expect(passo(page, 'PLAN').locator('.c-passo__disco')).toHaveClass(/ok/)
  await expect(passo(page, 'PLAN').locator('.c-passo__disco svg')).toBeVisible()
  await expect(passo(page, 'DEV 3')).toContainText(/tentativa\s2/)
  await expect(passo(page, 'DEV 3').locator('.c-passo__dado').first()).toHaveCSS('font-family', /Mono/)
  // A etapa não se repete no nome (QA).
  await expect(passo(page, 'QA').locator('.c-passo__titulo')).toHaveText('QA')
  // Só o passo em que a atividade está leva a marca de passo atual.
  await expect(page.locator('.c-fases > li[aria-current="step"]')).toHaveCount(1)
  await expect(passo(page, 'FECHAMENTO')).toHaveAttribute('aria-current', 'step')
})

test('numa atividade em curso o passo atual diz "em andamento" e os que não começaram, "a fazer"', async ({ page }) => {
  await abrir(page, telaDe('atividade', true), true)
  await expect(page.locator('.c-fases > li[aria-current="step"]')).toContainText('DEV 4')
  await expect(passo(page, 'DEV 4')).toContainText('em andamento')
  await expect(passo(page, 'DEV 5')).toContainText('a fazer')
  await expect(passo(page, 'DEV 6')).toContainText('a fazer')
  // O que ainda não começou diz o que promete, em tom de espera.
  await expect(passo(page, 'DEV 5').locator('.c-passo__ultima')).toHaveClass(/pendente/)
  // Disco: cheio com o "ok" (feita), anel com o número (em curso), anel cinza com o número (a fazer).
  await expect(passo(page, 'DEV 1').locator('.c-passo__disco')).toHaveClass(/ok/)
  await expect(passo(page, 'DEV 1').locator('.c-passo__disco svg')).toBeVisible()
  await expect(passo(page, 'DEV 4').locator('.c-passo__disco')).toHaveClass(/vai/)
  await expect(passo(page, 'DEV 4').locator('.c-passo__disco')).toHaveText('4')
  await expect(passo(page, 'DEV 5').locator('.c-passo__disco')).toHaveText('5')
})

test('os passos nascem fechados; a fase do dev abre com o teste e o diff, e a perna com a última ação inteira e a parcela dos devs', async ({ page }) => {
  await abrir(page, fluxoDaRein, true)
  await expect(page.locator('.c-fases details[open]')).toHaveCount(0)
  const fase = passo(page, 'DEV 3')
  await fase.locator('summary').click()
  await expect(fase.locator('details')).toHaveAttribute('open', '')
  await expect(fase.locator('.c-fases__corpo')).toContainText('Teste passou.')
  const diff = fase.getByRole('link', { name: 'Ver o diff' })
  await expect(diff).toBeVisible()
  await diff.click()
  expect(await aqui(page)).toBe(`/a/${REIN}#doc=fases/fase-3.diff`)

  await abrir(page, fluxoDaRein, true)
  const plano = passo(page, 'PLAN')
  await plano.locator('summary').click()
  await expect(plano.locator('.c-passo__inteira')).toContainText('o Jean aprovou')
  const techlead = passo(page, 'DEV', 'Techlead')
  await techlead.locator('summary').click()
  await expect(techlead.locator('.c-passo__devs')).toContainText(/dos quais .* dos devs/)
})

test('teste que falhou aparece com o disco de erro e "teste falhou"', async ({ page }) => {
  await page.goto('/')
  // Lê o fluxo de verdade uma vez e o devolve com o teste da fase 6 vermelho e a fase de volta a "em curso".
  const cru = await page.evaluate(
    (url) =>
      new Promise<{ tipo: string; dados: string }[]>((ok) => {
        const es = new EventSource(url)
        const vistos: { tipo: string; dados: string }[] = []
        let calma: ReturnType<typeof setTimeout> | undefined
        const fechar = () => {
          clearTimeout(calma)
          calma = setTimeout(() => (es.close(), ok(vistos)), 500)
        }
        for (const tipo of ['atividade', 'evento']) es.addEventListener(tipo, (m) => (vistos.push({ tipo, dados: (m as MessageEvent).data }), fechar()))
      }),
    `/api/atividades/${REIN}/eventos`
  )
  const fase6EmCurso = (fases: { numero: number }[]) => fases.map((f) => (f.numero === 6 ? { ...f, estado: 'em-curso' } : f))
  const corpo = cru
    .map(({ tipo, dados }) => {
      const d = JSON.parse(dados)
      if (tipo === 'evento' && d.event === 'teste-da-fase' && d.numero === 6) d.codigo = 1
      if (tipo === 'atividade') d.atividade.fases = fase6EmCurso(d.atividade.fases)
      return `event: ${tipo}\ndata: ${JSON.stringify(d)}\n\n`
    })
    .join('')
  await page.route(`**/api/atividades/${REIN}/eventos`, (rota) => rota.fulfill({ status: 200, contentType: 'text/event-stream', body: corpo }))
  await page.route(`**/api/atividades/${REIN}`, async (rota) => {
    const r = await rota.fetch()
    const d = await r.json()
    d.atividade.fases = fase6EmCurso(d.atividade.fases)
    await rota.fulfill({ response: r, json: d })
  })
  await abrir(page, { ...fluxoDaRein, nome: 'fluxo-rein-falha' }, true)
  const fase = passo(page, 'DEV 6')
  await expect(fase.locator('.c-passo__disco')).toHaveClass(/falha/)
  await expect(fase.locator('.c-passo__disco svg')).toBeVisible()
  await expect(fase.locator('.c-passo__disco')).toHaveCSS('background-color', 'rgb(212, 0, 42)')
  await expect(fase.locator('.c-passo__quem')).toContainText('teste falhou')
  // As outras fases seguem sem erro.
  await expect(page.locator('.c-passo__disco.falha')).toHaveCount(1)
})

test('com o passo em curso fora da tela, abrir a aba rola até ele, sem ficar sob a troca que gruda no topo', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 480 })
  await abrir(page, telaDe('atividade', true), true)
  const atual = page.locator('.c-fases > li[aria-current="step"]')
  await expect(atual).toBeVisible()
  await expect
    .poll(async () => {
      const alvo = (await atual.boundingBox())!
      const fixa = (await page.locator('.c-atv__troca').boundingBox())!
      return alvo.y >= fixa.y + fixa.height - 1 && alvo.y + alvo.height <= 480
    })
    .toBe(true)
})

test('atividade que ainda não começou diz isso, sem lista', async ({ page }) => {
  await abrir(page, { nome: 'registrada', rota: '/a/dkt-2026-10-15-exemplo-registrado-sem-fases', preparar: async (p) => void (await p.locator('.cel h1').waitFor()) }, true)
  await expect(page.locator('.c-atv__corpo')).toContainText('Esta atividade ainda não começou.')
  await expect(page.locator('.c-fases')).toHaveCount(0)
})

for (const largura of [375, 320]) {
  test(`o fluxo inteiro não estoura em ${largura} px, fechado e com todos os passos abertos, e a troca cabe`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: 812 })
    await abrir(page, fluxoDaRein, true)
    await semEstouro(page)
    for (const li of await page.locator('.c-fases > li').all()) await li.locator('summary').click()
    await semEstouro(page)
    for (const li of await page.locator('.c-fases > li').all()) {
      const c = (await li.boundingBox())!
      expect(c.x + c.width).toBeLessThanOrEqual(largura)
    }
    for (const el of await troca(page).getByRole('link').all()) expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  })
}
