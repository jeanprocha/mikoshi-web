import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { AGORA } from './telas.ts'

// A task em aba (21/11): clicar numa task da lista abre a aba dela; a task que espera a PO mostra as perguntas com opções em rádio
// (a recomendada marcada) e o botão "Responder à PO"; o botão do meio fecha a aba; o status fica na ficha e as ações na fileira de Terminal e Banco. Só na mesa.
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
  // 22/11: as faixas "Status" e "Caminho" saíram. O status por extenso fica sob o número, dentro da ficha com o nome da task, e as
  // ações vão na fileira de Terminal e Banco, com a mesma cara; a que tira a task da lista tem o texto em vermelho.
  const cab = page.locator('.cab-task')
  await expect(cab.locator('.ficha-task .ind')).toContainText('aberta')
  await expect(page.locator('.cab-rotulo, .task-trilha, .task-agora-depois')).toHaveCount(0)
  await expect(page.locator('.task-pagina-secao[data-secao="status"]')).toHaveCount(0)
  const acoes = cab.locator('.cab-acoes')
  await expect(acoes.locator('.chamar-banco + .chamar-acao, .chamar-banco ~ .chamar-acao').first()).toBeVisible()
  const entregar = acoes.getByRole('button', { name: /Entregar à Arquiteta/ })
  const cancelar = acoes.getByRole('button', { name: /Cancelar task/ })
  await expect(entregar).toBeVisible()
  await expect(cancelar).toBeVisible()
  await expect(cancelar).toHaveClass(/chamar-pasta/)
  await expect(cancelar).toHaveClass(/perigo/)
  // Vermelho de verdade: a cor do rótulo é a do token de vermelho da mesa, e não é a do vizinho (Banco).
  const [doCancelar, doToken, doBanco] = (await page.evaluate(`(() => {
    const sonda = document.createElement('i')
    sonda.style.color = 'var(--sinal-vermelho)'
    document.body.append(sonda)
    const token = getComputedStyle(sonda).color
    sonda.remove()
    const cor = (s) => getComputedStyle(document.querySelector(s)).color
    return [cor('.cab-task .cab-acoes .perigo strong'), token, cor('.cab-task .cab-acoes .chamar-banco strong')]
  })()`)) as string[]
  expect(doCancelar).toBe(doToken)
  expect(doCancelar).not.toBe(doBanco)
  // Mesma altura dos vizinhos: é um botão da mesma fileira, não um botão menor ao lado.
  const alturas = await acoes.locator('.chamar-pasta').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
  expect(new Set(alturas).size).toBe(1)
  await expect(cancelar).toHaveAttribute('title', /sai da lista de abertas/)
  // "Detalhes", como na ficha da atividade: recolhida mostra só o nome; aberta, a origem e as atividades ligadas.
  const detalhes = cab.getByRole('button', { name: /detalhes da task/ })
  if ((await detalhes.getAttribute('aria-expanded')) === 'true') await detalhes.click()
  await expect(cab.locator('.ficha-task-ligadas')).toHaveCount(0)
  await detalhes.click()
  await expect(detalhes).toHaveAttribute('aria-expanded', 'true')
  await expect(cab.locator('.ficha-task-ligadas')).toContainText('Atividades ligadas')
  await expect(cab.locator('.ficha-task .sub')).toContainText('origem')
  // Histórico e Atividades ligadas não são mais seções da página.
  await expect(page.locator('.task-pagina-secao[data-secao="historico"], .task-pagina-secao[data-secao="atividades"]')).toHaveCount(0)
  // Sem SPEC a seção some; com SPEC ela aparece (esta task tem).
  await expect(page.locator('.task-pagina-secao[data-secao="spec"]')).toBeVisible()
  // 22/11: a SPEC é uma folha da largura da coluna, com cada parte do molde no seu lugar, e não um documento corrido de 72 caracteres.
  const folha = page.locator('.folha-spec')
  await expect(folha.locator('.folha-spec-titulo')).toHaveText('Produtos: buscar por código')
  await expect(folha.locator('.folha-spec-cab .task-quieto')).toContainText('tipo desenvolvimento')
  await expect(folha.locator('.folha-spec-bloco.objetivo')).toContainText('Buscar um produto pelo código')
  const criterios = folha.locator('.folha-spec-criterios > li')
  await expect(criterios.locator('.folha-spec-id')).toHaveText(['C1', 'C2', 'C3'])
  await expect(criterios.locator('.folha-spec-prova')).toHaveText(['API', 'API', 'tela'])
  await expect(criterios.nth(0)).not.toContainText('prova:')
  await expect(folha.getByRole('heading', { name: 'Dentro 2' })).toBeVisible()
  await expect(folha.getByRole('heading', { name: 'Fora 2' })).toBeVisible()
  await expect(folha.getByRole('heading', { name: 'Já estava decidido 2' })).toBeVisible()
  await expect(folha.locator('.folha-spec-bloco.da-po')).toHaveCount(0)
  await expect(folha.locator('.folha-spec-passos > li')).toHaveCount(3)
  // A folha ocupa a coluna inteira e nada escapa dela pelos lados.
  const larguras = (await page.evaluate(`(() => { const f = document.querySelector('.folha-spec'); const s = f.closest('.task-pagina-secao'); return [f.getBoundingClientRect().width, s.getBoundingClientRect().width, f.scrollWidth - f.clientWidth] })()`)) as number[]
  expect(Math.abs(larguras[0]! - larguras[1]!)).toBeLessThan(1.5)
  expect(larguras[2]).toBeLessThanOrEqual(0)
  if (PASTA) {
    mkdirSync(PASTA, { recursive: true })
    await page.screenshot({ path: `${PASTA}/v2-task-aberta.png` })
  }
  await aba.locator('.aba-abrir').click({ button: 'middle' })
  await expect(aba).toHaveCount(0)
  // Fechar a aba que está na tela leva à Visão geral do projeto.
  await expect(page).toHaveURL(/\/p\/laboratorio(\?|$)/)
})

test('a task que espera a PO: perguntas no formato da dock (opções marcáveis, recomendada já marcada), cabeçalho fixo e sem o comentário repetido', async ({ page }) => {
  await aoVivo(page, '/p/laboratorio')
  await page.locator('.task-bloco[data-task="22276.6"] .task-ficha').click()
  await expect(page).toHaveURL(/\/t\/22276\.6(\?|$)/)
  const cartao = page.locator('.pedido-po')
  await expect(cartao.getByRole('heading', { name: 'A PO pergunta' })).toBeVisible()
  await expect(cartao.locator('.po-pergunta-n')).toHaveText(['Pergunta 1 de 3', 'Pergunta 2 de 3', 'Pergunta 3 de 3'])
  const coluna0 = page.locator('main.pagina-task')
  // Pergunta 1: três opções; a recomendada já vem marcada, com o selo, e o porquê embaixo do rótulo.
  const q1 = cartao.locator('.po-pergunta').nth(0)
  await expect(q1.getByRole('radio')).toHaveCount(3)
  const rec = q1.getByRole('radio', { name: /Só a descrição/ })
  await expect(rec).toHaveAttribute('aria-checked', 'true')
  await expect(rec.locator('.rec')).toHaveText('recomendada')
  await expect(rec.locator('.marca')).toHaveText('marcada')
  await expect(rec.locator('.porque')).toContainText('O preço tem tabela própria')
  // Pergunta 2: nada além do campo de resposta livre.
  await expect(cartao.locator('.po-pergunta').nth(1).getByRole('radio')).toHaveCount(0)
  // Pergunta 3: sem opções, mas com a recomendação como UMA opção já marcada e com o selo.
  const q3 = cartao.locator('.po-pergunta').nth(2).getByRole('radio')
  await expect(q3).toHaveCount(1)
  await expect(q3).toHaveAttribute('aria-checked', 'true')
  await expect(q3).toContainText('Só o gestor, como já é no cadastro de produtos.')
  await expect(q3.locator('.rec')).toHaveText('recomendada')
  await expect(cartao.locator('.campo-texto textarea')).toHaveCount(3)
  await expect(cartao.getByRole('button', { name: 'Responder à PO' })).toBeVisible()
  // Clicar em outra opção MARCA (não envia) e desmarca a anterior; escrever outra resposta esmaece a marcada.
  await q1.getByRole('radio', { name: /Só o preço/ }).click()
  await expect(q1.getByRole('radio', { name: /Só o preço/ })).toHaveAttribute('aria-checked', 'true')
  await expect(rec).toHaveAttribute('aria-checked', 'false')
  await q1.locator('textarea').fill('Muda os dois.')
  await expect(q1.getByRole('radio', { name: /Só o preço/ })).toHaveAttribute('aria-checked', 'false')
  await expect(q1.locator('.opcao.esmaecida')).toHaveCount(1)
  // A ficha usa o branco de espera, como a da atividade.
  await expect(page.locator('.ficha-task')).toHaveClass(/espera/)
  await expect(page.locator('.cab-task').getByText('espera você').first()).toBeVisible()
  // Desmarca a escolha e volta ao estado inicial para a captura.
  await q1.locator('textarea').fill('')
  await q1.getByRole('radio', { name: /Só a descrição/ }).click()
  await coluna0.evaluate((el) => el.scrollTo(0, 0))
  await page.mouse.move(5, 5)
  await page.waitForTimeout(400)
  if (PASTA) {
    mkdirSync(PASTA, { recursive: true })
    await page.screenshot({ path: `${PASTA}/v2-task-espera.png` })
  }
  // O cabeçalho é fixo: rolando a coluna até o fim ele segue no topo dela, e o comentário das perguntas abertas não se repete.
  const coluna = page.locator('main.pagina-task')
  await coluna.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  const topoDaColuna = (await coluna.boundingBox())!.y
  const topoDoCab = (await page.locator('.cab-task').boundingBox())!.y
  expect(Math.abs(topoDoCab - topoDaColuna)).toBeLessThan(1.5)
  const comentarios = page.locator('.task-pagina-secao[data-secao="comentarios"]')
  await expect(comentarios).toContainText('O serviço tem preço fixo ou por hora?')
  await expect(comentarios).not.toContainText('Quem pode criar um serviço novo')
  // 22/11: a rodada antiga (pergunta da PO e resposta do dono) é UM bloco, com a pergunta e a resposta lado a lado; a resposta não
  // se repete como comentário solto, nem com o texto da pergunta de novo na frente.
  const rodada = comentarios.locator('.task-rodada')
  await expect(rodada).toHaveCount(1)
  await expect(rodada.locator('.task-rodada-cab')).toContainText('PO perguntou')
  await expect(rodada.locator('.task-rodada-cab')).toContainText('Você respondeu')
  await expect(rodada.locator('.task-rodada-perguntas > li')).toHaveCount(1)
  await expect(rodada.locator('.task-rodada-pergunta > p')).toHaveText('O serviço tem preço fixo ou por hora?')
  await expect(rodada.locator('.task-rodada-resposta > p')).toHaveText('Preço fixo.')
  await expect(comentarios.locator('.task-comentario')).toHaveCount(0)
  await expect(comentarios).not.toContainText('— Resposta:')
  if (PASTA) await page.screenshot({ path: `${PASTA}/v2-task-espera-rolada.png` })
  // O foco de teclado não fica por baixo do cabeçalho: o último campo, focado de cima, aparece abaixo dele.
  await coluna.evaluate((el) => el.scrollTo(0, 0))
  await cartao.locator('.campo-texto textarea').last().evaluate((el) => (el as unknown as { focus(): void }).focus())
  const caixa = (await cartao.locator('.campo-texto textarea').last().boundingBox())!
  const fundoDoCab = (await page.locator('.cab-task').boundingBox())!
  expect(caixa.y).toBeGreaterThanOrEqual(fundoDoCab.y + fundoDoCab.height - 1)
})

test('a task registrada tem Iniciar essa task, Registrar como task e Descartar no cabeçalho', async ({ page }) => {
  await aoVivo(page, '/p/laboratorio/t/P1')
  const cab = page.locator('.cab-task')
  // 22/11: a pendência se chama registrada, e dentro dela há as duas saídas (iniciar agora ou registrar como task) e o descarte.
  await expect(cab.locator('.ficha-task .ind')).toContainText('registrada')
  await expect(cab.getByRole('button', { name: 'Iniciar essa task' })).toBeVisible()
  await expect(cab.getByRole('button', { name: 'Registrar como task' })).toBeVisible()
  await expect(cab.getByRole('button', { name: 'Descartar' })).toBeVisible()
  await expect(cab.getByRole('button', { name: /Priorizar/ })).toHaveCount(0)
  await expect(cab.getByRole('button', { name: /Registrar como task/ })).toHaveAttribute('title', /vira task nova e entra na fila da PO/)
  await expect(cab.getByRole('button', { name: /Iniciar essa task/ })).toHaveAttribute('title', /Começa agora/)
  await expect(cab.getByRole('button', { name: /Descartar/ })).toHaveClass(/perigo/)
  await expect(cab.getByRole('button', { name: /Registrar como task/ })).not.toHaveClass(/perigo/)
  if (PASTA) {
    mkdirSync(PASTA, { recursive: true })
    await page.screenshot({ path: `${PASTA}/v2-task-pendencia.png` })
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

// Com o módulo das tasks (as fixtures não o têm: a resposta da lista é ajustada aqui), o campo de comentário existe e fica preso no pé
// da coluna, como o campo de texto dos chats, mesmo com a página rolada até o topo.
test('o campo de comentário fica preso no pé da coluna da task', async ({ page }, info) => {
  test.skip(info.project.name === 'celular', 'a tela da task é só da mesa')
  await page.route(/\/api\/projetos\/laboratorio\/tasks$/, async (rota) => {
    const r = await rota.fetch()
    await rota.fulfill({ response: r, json: { ...(await r.json()), moduloDasTasks: true } })
  })
  await aoVivo(page, '/p/laboratorio/t/22276.3')
  const campo = page.locator('.task-comentar-fixo')
  await expect(campo.getByRole('textbox', { name: 'Comentário nesta task' })).toBeVisible()
  await expect(campo.getByRole('button', { name: 'Enviar comentário' })).toBeDisabled()
  const coluna = (await page.locator('.pagina-task').boundingBox())!
  const caixa = (await campo.boundingBox())!
  // O pé do campo coincide com o pé da coluna (a página tem mais conteúdo abaixo: sem o "preso", ele estaria fora da vista).
  expect(Math.abs(caixa.y + caixa.height - (coluna.y + coluna.height))).toBeLessThan(2)
  await campo.getByRole('textbox').fill('Um comentário de teste')
  await expect(campo.getByRole('button', { name: 'Enviar comentário' })).toBeEnabled()
  // Os botões de ação também ligam com o módulo presente.
  await expect(page.locator('.cab-task .cab-acoes').getByRole('button', { name: /Entregar à Arquiteta/ })).toBeEnabled()
})

// O axe nas telas da task (a que espera a PO, a que tem a SPEC pronta e a que as atividades citam): título de seção, rádio, botões desligados e a barra de abas.
for (const [nome, id] of [['espera a PO', '22276.6'], ['tem a SPEC pronta', '22276.3'], ['é citada por atividades', '22276.4']] as const) {
  test(`axe: a tela da task que ${nome}`, async ({ page }) => {
    await aoVivo(page, `/p/laboratorio/t/${id}`)
    await page.locator('.cab-task .expandir').waitFor()
    // Só a tela da task e a barra de abas: o chat da esquerda tem a cobertura dele nas telas de sempre.
    const { violations } = await new AxeBuilder({ page }).include('.pagina-task').include('.abas').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(violations.map((v) => `${v.id} [${v.impact}] ${v.nodes.length}x: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
  })
}

// 28/11: as atividades que CITAM a task no texto (a ponte grava `.citacoes.json`), ligadas ou não a ela. A 22276.4 tem quatro (ver
// servidor.ts); a 22276.3 não tem nenhuma, e a seção nem aparece.
test('a task mostra as atividades que a citam, com o estado em palavras, e o clique abre a atividade', async ({ page }) => {
  await aoVivo(page, '/p/laboratorio/t/22276.4')
  const secao = page.locator('.task-pagina-secao[data-secao="citadas"]')
  await expect(secao.getByRole('heading', { name: 'Atividades que citam esta task' })).toBeVisible()
  await expect(secao).toContainText('4 atividades citam esta task, 1 concluída.')
  const linhas = secao.locator('li')
  await expect(linhas).toHaveCount(4)
  await expect(linhas.nth(0)).toContainText('Busca por código na listagem de produtos')
  await expect(linhas.nth(0)).toContainText('em andamento · 20/11')
  await expect(linhas.nth(1)).toContainText('concluída · 18/11')
  await expect(linhas.nth(2)).toContainText('cancelada · 15/11')
  await expect(linhas.nth(3)).toContainText('registrada · 12/11')
  // 28/11: a lista do projeto NÃO mostra a contagem: a linha de status da task já enche a coluna estreita e uma frase a mais a faria
  // quebrar e crescer. A contagem vai na resposta da lista (`citacoes`) para quando houver lugar; por ora só a tela da task a mostra.
  await page.goto('/p/laboratorio?sem-transicao')
  await expect(page.locator('.task-bloco[data-task="22276.4"]')).toBeVisible()
  await expect(page.locator('.task-citacoes')).toHaveCount(0)
  await page.goto('/p/laboratorio/t/22276.4?sem-transicao')
  await page.locator('.task-pagina-secao[data-secao="citadas"] li').nth(1).getByRole('button').click()
  await expect(page).toHaveURL(/\/a\/laboratorio-2026-11-18-busca-por-codigo-api/)
})

test('a task sem citações não mostra a seção nem a contagem', async ({ page }) => {
  await aoVivo(page, '/p/laboratorio/t/22276.3')
  await expect(page.locator('.pagina-task header h1')).toHaveText('Produtos: buscar por código')
  await expect(page.locator('.task-pagina-secao[data-secao="comentarios"]')).toBeVisible()
  await expect(page.locator('.task-pagina-secao[data-secao="citadas"]')).toHaveCount(0)
})
