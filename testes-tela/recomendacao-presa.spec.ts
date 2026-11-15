import { expect, type Page, test } from '@playwright/test'
import { abrir, telaDe } from './telas.ts'

// Com cartão aberto a "Ação recomendada" desse cartão é o ÚLTIMO bloco do chat da atividade (depois das anotações e de tudo que chegou
// depois dela) e o único bloco amarelo: o aviso do cartão é neutro. No celular ela vem enxuta (sem "Por quê" nem "Como conferi"), com
// "Seguir recomendação" e "Ver cartão" lado a lado; sem recomendação, o bloco "Este pedido espera você" leva ao cartão. A mesa fica com
// o botão de rótulo real. O cartão aberto é o cmd-0411 do Laboratório (fixtures); a conversa entra pela rota do fluxo de eventos.

const LAB = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
const em = (m: number) => new Date(Date.UTC(2026, 10, 4, 11, m)).toISOString()

const ABERTURA = { em: em(0), event: 'conversa-aberta', apelido: `ca-${LAB}`, tipo: 'atividade', modelo: 'claude-opus-5', pasta: '/home/jean/projetos/laboratorio', permissoes: 'auto', retomada: false }
const AVISO = { em: em(11), ator: 'jean', event: 'texto', origem: 'acompanhamento', texto: 'Aviso do acompanhamento: pergunta.\n\n- **PERGUNTA** — o techlead pergunta se pode rodar `php artisan migrate --pretend`. Cartão aberto: id `cmd-0411`.' }
// Sem "pergunta", "pede seu ok" nem publicação sem cartão: o aviso sem nível, o neutro de sempre.
const AVISO_NEUTRO = { em: em(13), ator: 'jean', event: 'texto', origem: 'acompanhamento', texto: 'Aviso do acompanhamento: andamento.\n\n- **ANDAMENTO** — Fase 2 concluída.' }
const ALARME = { em: em(15), event: 'anotacao', origem: 'acompanhamento', texto: 'Anotado pelo acompanhamento: algo deu errado.\n\n- **ALGO DEU ERRADO** — o teste da fase 3 falhou.' }
const PAPO = [
  { em: em(30), ator: 'jean', event: 'texto', texto: 'e se a migração falhar?' },
  { em: em(31), event: 'turno-inicio' },
  { em: em(31), ator: 'claude', event: 'texto', texto: 'Nada muda no banco: o `--pretend` só imprime o SQL.' },
  { em: em(31), event: 'turno-fim', custoUsd: 0.04 }
]
const ACAO = ['## Ação recomendada', 'Liberar o comando.', '', '```acao', JSON.stringify({ cartao: 'cmd-0411', resposta: 'Executar' }), '```']
const RESTO = ['', '## Por quê', 'O --pretend não grava nada.', '', '## Como conferi', 'Li a migração: só cria uma coluna.']
const recomendacao = (linhas: string[]) => [{ em: em(12), event: 'turno-inicio' }, { em: em(12), ator: 'claude', event: 'texto', texto: linhas.join('\n') }, { em: em(12), event: 'turno-fim', custoUsd: 0.1 }]

async function conversa(page: Page, eventos: object[]) {
  const corpo = [ABERTURA, ...eventos].map((e, i) => ({ seq: i + 1, ...e })).map((e) => `event: evento\ndata: ${JSON.stringify(e)}\n\n`).join('')
  await page.route(`**/api/conversas/ca-${LAB}/eventos`, (rota) => rota.fulfill({ status: 200, contentType: 'text/event-stream', body: corpo }))
}

const abrirChat = (page: Page, celular: boolean) => abrir(page, telaDe('atividade-chat', celular), celular)
// Sem cartão aberto a mesa não tem gaveta para fechar (a tela de referência fecha uma): abre direto na conversa.
const abrirChatSemCartao = (page: Page, celular: boolean) => (celular ? abrirChat(page, true) : abrir(page, { nome: 'chat-sem-cartao', rota: `/a/${LAB}`, preparar: async (p) => void (await p.locator('.msg-linha').first().waitFor()) }, false))
const itens = (page: Page) => page.locator('.freq.chat li.msg-linha')
const ehCelular = (nome: string) => nome === 'celular'
type Alvo = ReturnType<Page['locator']>
// Sem a lib DOM neste projeto: o estilo calculado vem da janela do próprio elemento.
const css = (l: Alvo, propriedade: 'borderTopColor' | 'backgroundColor' | 'color') => l.evaluate((e, p) => e.ownerDocument.defaultView!.getComputedStyle(e)[p], propriedade)
const borda = (l: Alvo) => css(l, 'borderTopColor')

test('com o cartão aberto a recomendação é o último bloco, uma vez só, depois da anotação e do que veio depois dela', async ({ page }, info) => {
  const celular = ehCelular(info.project.name)
  await conversa(page, [AVISO, ...recomendacao([...ACAO, ...RESTO]), AVISO_NEUTRO, ALARME, ...PAPO])
  await abrirChat(page, celular)
  await expect(page.locator('.acao-recomendada')).toHaveCount(1)
  const ultimo = itens(page).last()
  await expect(ultimo.locator('.acao-recomendada')).toBeVisible()
  // O que veio depois (a anotação com alarme, a pergunta do Jean e a resposta do Claude) ficou ACIMA dela.
  const textos = await itens(page).allTextContents()
  const onde = (trecho: string) => textos.findIndex((t) => t.includes(trecho))
  expect(onde('o teste da fase 3 falhou')).toBeGreaterThan(-1)
  expect(onde('Nada muda no banco')).toBeGreaterThan(-1)
  expect(onde('Liberar o comando.')).toBe(textos.length - 1)
  expect(onde('o teste da fase 3 falhou')).toBeLessThan(onde('Liberar o comando.'))
  expect(onde('Nada muda no banco')).toBeLessThan(onde('Liberar o comando.'))
  await page.screenshot({ path: info.outputPath('recomendacao-ultima.png') })
  // A lista abre no fim: a recomendação está à vista, sem rolar.
  await expect(ultimo).toBeInViewport({ ratio: 0.9 })
  const lista = page.locator('.freq.chat')
  expect(await lista.evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight)).toBeLessThan(4)
})

test('respondido o cartão ela volta ao lugar na ordem do tempo', async ({ page }, info) => {
  const celular = ehCelular(info.project.name)
  await conversa(page, [AVISO, ...recomendacao([...ACAO, ...RESTO]), ...PAPO])
  // O detalhe sem pergunta aberta: o cartão foi respondido.
  await page.route(`**/api/atividades/${LAB}/eventos`, (rota) => rota.fulfill({ status: 200, contentType: 'text/event-stream', body: ': mudo\n\n' }))
  await page.route(`**/api/atividades/${LAB}`, async (rota) => {
    const r = await rota.fetch()
    const d = await r.json()
    d.resumo = { ...d.resumo, perguntaAberta: null }
    d.pergunta = null
    await rota.fulfill({ response: r, json: d })
  })
  await abrirChatSemCartao(page, celular)
  await expect(page.locator('.acao-recomendada')).toHaveCount(1)
  const textos = await itens(page).allTextContents()
  const onde = (trecho: string) => textos.findIndex((t) => t.includes(trecho))
  expect(onde('Liberar o comando.')).toBeLessThan(onde('Nada muda no banco'))
  await expect(itens(page).last()).toContainText('Nada muda no banco')
  await expect(page.locator('.cartao-espera')).toHaveCount(0)
})

test('um bloco amarelo só: o aviso do cartão é neutro e a ação recomendada leva o sinal', async ({ page }, info) => {
  const celular = ehCelular(info.project.name)
  await conversa(page, [AVISO, ...recomendacao([...ACAO, ...RESTO]), AVISO_NEUTRO])
  await abrirChat(page, celular)
  const pede = page.locator('.msg-linha.do-aviso[data-nivel="pede"] .msg-aviso')
  const neutro = page.locator('.msg-linha.do-aviso:not([data-nivel]) .msg-aviso')
  await expect(pede).toHaveCount(1)
  await expect(neutro).toHaveCount(1)
  // O contorno e o fundo do aviso que pede são os do aviso sem nível; a faixa da ação recomendada tem a cor do sinal.
  expect(await borda(pede)).toBe(await borda(neutro))
  expect(await css(pede, 'backgroundColor')).toBe(await css(neutro, 'backgroundColor'))
  expect(await borda(page.locator('.acao-recomendada'))).not.toBe(await borda(neutro))
  const rotulo = page.locator('.msg-linha.do-aviso[data-nivel="pede"] .aviso-rotulo')
  const rotuloNeutro = page.locator('.msg-linha.do-aviso:not([data-nivel]) .aviso-rotulo')
  expect(await css(rotulo, 'backgroundColor')).toBe(await css(rotuloNeutro, 'backgroundColor'))
  expect(await css(rotulo, 'color')).toBe(await css(rotuloNeutro, 'color'))
  if (celular) expect(await borda(page.locator('.acao-recomendada'))).toBe('rgb(255, 209, 0)')
})

test('mesa: o botão segue com o rótulo real, o "Por quê" e o "Como conferi" seguem recolhidos, e nada diz "Seguir recomendação" nem "Ver cartão"', async ({ page }, info) => {
  test.skip(ehCelular(info.project.name), 'a mesa')
  await conversa(page, [AVISO, ...recomendacao([...ACAO, ...RESTO]), ...PAPO])
  await abrirChat(page, false)
  const caixa = itens(page).last().locator('.acao-recomendada')
  await expect(caixa.getByRole('button', { name: 'Executar', exact: true })).toBeVisible()
  await expect(page.getByText('Seguir recomendação')).toHaveCount(0)
  await expect(page.getByText('Ver cartão')).toHaveCount(0)
  await expect(itens(page).last().locator('details.como-conferi summary')).toHaveText(['Por quê', 'Como conferi'])
})

test.describe('celular', () => {
  test.beforeEach(({}, info) => test.skip(!ehCelular(info.project.name), 'só a casca do celular'))

  test('a recomendação presa não mostra "Por quê" nem "Como conferi" e tem os dois botões lado a lado, de 44 px ou mais', async ({ page }) => {
    await conversa(page, [AVISO, ...recomendacao([...ACAO, ...RESTO]), ...PAPO])
    await abrirChat(page, true)
    const caixa = itens(page).last().locator('.acao-recomendada')
    await expect(caixa).toContainText('Liberar o comando.')
    await expect(itens(page).last().locator('details.como-conferi')).toHaveCount(0)
    await expect(page.getByText('O --pretend não grava nada.')).toHaveCount(0)
    const seguir = caixa.getByRole('button', { name: 'Seguir recomendação' })
    const ver = caixa.getByRole('button', { name: 'Ver cartão' })
    await expect(seguir).toHaveClass(/principal/)
    const a = (await seguir.boundingBox())!
    const b = (await ver.boundingBox())!
    expect(a.height).toBeGreaterThanOrEqual(44)
    expect(b.height).toBeGreaterThanOrEqual(44)
    expect(Math.abs(a.y - b.y)).toBeLessThan(2)
    expect(a.x).toBeLessThan(b.x)
    // Na largura inteira da caixa: os dois dividem a linha, sem sobra grande.
    const c = (await caixa.boundingBox())!
    expect(a.width + b.width + 8).toBeGreaterThanOrEqual(c.width - 26)
  })

  test('"Seguir recomendação" grava o que o botão do cartão gravava, e o "Respondido" diz o que foi feito de verdade', async ({ page }) => {
    await conversa(page, [AVISO, ...recomendacao([...ACAO, ...RESTO])])
    const gravados: unknown[] = []
    await page.route('**/api/atividades/*/responder', (rota) => {
      gravados.push(rota.request().postDataJSON())
      return rota.fulfill({ json: { ok: true } })
    })
    await abrirChat(page, true)
    await page.locator('.acao-recomendada').getByRole('button', { name: 'Seguir recomendação' }).click()
    await expect(page.locator('.acao-feita')).toHaveText('Respondido: Executar')
    expect(gravados).toEqual([{ tipo: 'pergunta', perguntaId: 'cmd-0411', opcao: 'Executar', texto: '' }])
  })

  test('"Ver cartão" leva ao cartão (#pedido)', async ({ page }) => {
    await conversa(page, [AVISO, ...recomendacao([...ACAO, ...RESTO])])
    await abrirChat(page, true)
    await page.locator('.acao-recomendada').getByRole('button', { name: 'Ver cartão' }).click()
    await expect(page).toHaveURL(/#pedido$/)
    await expect(page.locator('.c-pedido-rolagem .pedido')).toBeVisible()
  })

  test('recomendação sem marcador: só "Ver cartão"', async ({ page }) => {
    await conversa(page, [AVISO, ...recomendacao(['## Ação recomendada', 'Responda pelo cartão: o comando só lê.'])])
    await abrirChat(page, true)
    const caixa = itens(page).last().locator('.acao-recomendada')
    await expect(caixa).toContainText('Responda pelo cartão')
    await expect(caixa.getByRole('button')).toHaveText(['Ver cartão'])
  })

  test('com mais de um botão de ação os rótulos são os reais e o "Ver cartão" vem depois', async ({ page }) => {
    const dois = [...ACAO, '', '```acao', JSON.stringify({ cartao: 'cmd-0411', resposta: 'Não executar' }), '```']
    await conversa(page, [AVISO, ...recomendacao(dois)])
    await abrirChat(page, true)
    const caixa = itens(page).last().locator('.acao-recomendada')
    await expect(caixa.getByRole('button')).toHaveText(['Executar', 'Não executar', 'Ver cartão'])
    await expect(page.getByText('Seguir recomendação')).toHaveCount(0)
  })

  test('sem recomendação o último bloco diz "Este pedido espera você" e leva ao cartão, com o amarelo', async ({ page }, info) => {
    await conversa(page, [AVISO, ...PAPO])
    await abrirChat(page, true)
    await page.screenshot({ path: info.outputPath('sem-recomendacao.png') })
    await expect(page.locator('.acao-recomendada')).toHaveCount(0)
    const bloco = itens(page).last()
    await expect(bloco).toHaveClass(/cartao-espera/)
    await expect(bloco).toContainText('Techlead · Permissão')
    await expect(bloco).toContainText('Este pedido espera você.')
    expect(await borda(bloco.locator('.espera'))).toBe('rgb(255, 209, 0)')
    const ver = bloco.getByRole('button', { name: 'Ver cartão' })
    expect((await ver.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await expect(ver).toBeInViewport()
    await ver.click()
    await expect(page).toHaveURL(/#pedido$/)
    await expect(page.locator('.c-pedido-rolagem .pedido')).toBeVisible()
  })

  test('com o cartão respondido não sobra o bloco "Este pedido espera você"', async ({ page }) => {
    await conversa(page, [AVISO, ...PAPO])
    await page.route(`**/api/atividades/${LAB}/eventos`, (rota) => rota.fulfill({ status: 200, contentType: 'text/event-stream', body: ': mudo\n\n' }))
    await page.route(`**/api/atividades/${LAB}`, async (rota) => {
      const r = await rota.fetch()
      const d = await r.json()
      d.resumo = { ...d.resumo, perguntaAberta: null }
      d.pergunta = null
      await rota.fulfill({ response: r, json: d })
    })
    await abrirChat(page, true)
    await expect(page.locator('.cartao-espera')).toHaveCount(0)
  })

  test('a conversa aberta depois de Fases já está no fim, com a recomendação à vista', async ({ page }) => {
    await conversa(page, [AVISO, ...recomendacao([...ACAO, ...RESTO]), ...PAPO])
    await abrir(page, telaDe('atividade', true), true)
    await page.locator('.c-troca').getByRole('link', { name: /^Conversa/ }).click()
    // Escondida (Fases) e de volta: a conversa já montada com altura zero tem de reaparecer no fim.
    await page.locator('.c-troca').getByRole('link', { name: /^Fases/ }).click()
    await page.locator('.c-troca').getByRole('link', { name: /^Conversa/ }).click()
    await expect(itens(page).last().locator('.acao-recomendada')).toBeInViewport({ ratio: 0.9 })
  })
})
