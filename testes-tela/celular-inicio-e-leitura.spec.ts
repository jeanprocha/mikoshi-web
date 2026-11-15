import { expect, type Page, test } from '@playwright/test'
import { abrir, telaDe } from './telas.ts'

// Só a casca do celular. Duas regras que já saíram erradas com dado real:
// 1. a linha de cada projeto no Início separa quem espera você, quem está em curso e quem só está registrada;
// 2. o aviso "Só leitura" (navegador sem a chave liberada) não pode cobrir as abas do pé. Os avisos do topo não são fixos: entram
//    numa coluna acima da casca, e a casca começa onde eles terminam.

test.beforeEach(({}, info) => test.skip(info.project.name !== 'celular', 'só a casca do celular'))

test('Início: atividade só registrada conta como "registrada", nunca como "em curso"', async ({ page }) => {
  // Os dados de exemplo não têm registrada num projeto da lista: acrescenta duas ao sandbox (que dizia "nada em curso") e uma ao Demo,
  // que já tem uma atividade esperando você. A regra: cada coisa com o seu nome, omitindo o que for zero.
  await page.route('**/api/atividades', async (rota) => {
    const r = await rota.fetch()
    const lista = await r.json()
    const modelo = lista.emCurso[0]
    const registrada = (apelido: string, n: number) => ({ ...modelo, apelido, slug: `${apelido}-registrada-${n}`, titulo: `Registrada ${n}`, estado: 'registrada', perguntaAberta: null, fases: { ok: 0, total: 0 } })
    lista.emCurso.push(registrada('sandbox', 1), registrada('sandbox', 2), registrada('demo', 3))
    await rota.fulfill({ response: r, json: lista })
  })
  await abrir(page, telaDe('home', true), true)
  const linha = (apelido: string) => page.locator(`a.c-proj[href="/p/${apelido}"] small`)
  await expect(linha('sandbox')).toHaveText('2 registradas')
  await expect(linha('demo')).toHaveText('1 espera você · 1 registrada')
  await expect(linha('laboratorio')).toHaveText('1 espera você')
  // Só nos projetos deste teste: o Início agora lista também os apelidos que existem só pelas atividades (VPS teste, Ctrl-e), e
  // esses têm atividade em curso de verdade.
  await expect(page.locator('a.c-proj:is([href="/p/sandbox"], [href="/p/demo"]) small', { hasText: 'em curso' })).toHaveCount(0)
})

test('Registradas do projeto: as 8 aparecem na tela própria, a mais recente primeiro, e os botões são de toque, sem caixa-alta', async ({ page }) => {
  await page.route('**/api/atividades', async (rota) => {
    const r = await rota.fetch()
    const lista = await r.json()
    const modelo = lista.emCurso[0]
    for (let n = 1; n <= 8; n++) lista.emCurso.push({ ...modelo, apelido: 'sandbox', slug: `sandbox-reg-${n}`, titulo: `Registrada ${n}`, estado: 'registrada', perguntaAberta: null, fases: { ok: 0, total: 0 }, criadaEm: `2026-11-0${n}T10:00:00Z` })
    await rota.fulfill({ response: r, json: lista })
  })
  await abrir(page, { nome: 'projeto-8-registradas', rota: '/p/sandbox#registradas' }, true)
  const cartoes = page.locator('.c-registrada')
  await expect(cartoes).toHaveCount(8)
  // A mais recente primeiro.
  await expect(cartoes.first().locator('h3')).toHaveText('Registrada 8')
  // A tela própria mostra todas, sem "Mostrar as outras".
  await expect(page.getByRole('button', { name: /Mostrar/ })).toHaveCount(0)
  for (const b of await cartoes.first().locator('.registrada-acoes .botao').all()) {
    expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40)
    expect(await b.evaluate('(el) => getComputedStyle(el).textTransform')).not.toBe('uppercase')
  }
  // A confirmação do cancelamento cabe em 360 px: os dois botões e a nota dentro da tela.
  await page.setViewportSize({ width: 360, height: 740 })
  await cartoes.first().getByRole('button', { name: 'Cancelar' }).click()
  for (const nome of ['Confirmar o cancelamento', 'Voltar']) {
    const b = (await cartoes.first().getByRole('button', { name: nome }).boundingBox())!
    expect(b.x).toBeGreaterThanOrEqual(0)
    expect(b.x + b.width).toBeLessThanOrEqual(360)
    expect(b.height).toBeGreaterThanOrEqual(44)
  }
})

/** O navegador ainda sem a chave: o servidor de testes libera tudo, então a resposta é trocada. */
const semChave = (page: Page) => page.route('**/api/chave', (rota) => rota.fulfill({ json: { liberado: false, nome: null } }))

for (const tela of ['home', 'cartao-comando', 'conversa-principal', 'projeto', 'atividade']) {
  test(`Só leitura: em "${tela}" o aviso não cobre nada tocável e as abas continuam livres`, async ({ page }) => {
    await semChave(page)
    await abrir(page, telaDe(tela, true), true)
    const aviso = page.locator('.so-leitura')
    await expect(aviso).toBeVisible()
    const a = (await aviso.boundingBox())!
    expect(a.height).toBeGreaterThanOrEqual(40)
    expect(a.width).toBeGreaterThanOrEqual(370)
    // A casca começa onde a tira termina: nada tocável fica por baixo dela (um controle rolado para fora de um painel não conta).
    const casca = (await page.locator('.cel').boundingBox())!
    expect(casca.y).toBeGreaterThanOrEqual(a.y + a.height - 0.5)
    expect(casca.y + casca.height).toBeLessThanOrEqual(page.viewportSize()!.height + 0.5)
    // As abas do pé (quando a tela as tem) respondem ao toque: o ponto central de cada uma é ela mesma.
    for (const aba of await page.locator('.c-abas a').all()) {
      const b = (await aba.boundingBox())!
      const dono = await page.evaluate<string>(`(document.elementFromPoint(${b.x + b.width / 2}, ${b.y + b.height / 2}).closest('a') || {}).textContent || ''`)
      expect(dono).toContain((await aba.innerText()).trim().split('\n')[0]!)
    }
  })
}

test('Só leitura: o diálogo cabe em 360 px e o comando fica legível', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await semChave(page)
  await abrir(page, telaDe('home', true), true)
  await page.locator('.so-leitura').click()
  // O "Novo projeto" também é um `dialog.liberar` (fechado): só o aberto é o desta tela.
  const d = (await page.locator('dialog.liberar[open]').boundingBox())!
  expect(d.x).toBeGreaterThanOrEqual(0)
  expect(d.x + d.width).toBeLessThanOrEqual(360)
  expect(d.y + d.height).toBeLessThanOrEqual(740)
  await expect(page.getByRole('button', { name: 'Fechar' })).toBeVisible()
})

test('Os três avisos do topo juntos (360 × 740): nenhum cobre o outro, a casca começa abaixo e as abas seguem tocáveis', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await semChave(page)
  // Login expirado: a /api devolve HTML com 401 (a página de bloqueio do Access), que a guarda do login reconhece.
  await page.route('**/api/atividades', (rota) => rota.fulfill({ status: 401, contentType: 'text/html', body: '<html>login</html>' }))
  // Versão nova: o index.html que o servidor entrega no fetch (não na navegação) aponta outros arquivos do build.
  await page.route(
    (url) => url.pathname === '/',
    (rota) => (rota.request().resourceType() === 'document' ? rota.fallback() : rota.fulfill({ status: 200, contentType: 'text/html', body: '<script type="module" src="/assets/index-versao-nova.js"></script>' }))
  )
  await abrir(page, telaDe('home', true), true)
  const avisos = [page.locator('.aviso-login'), page.locator('.aviso-versao'), page.locator('.so-leitura')]
  for (const a of avisos) await expect(a).toBeVisible()
  const caixas = await Promise.all(avisos.map(async (a) => (await a.boundingBox())!))
  // Em coluna, na ordem da gravidade: cada um começa onde o anterior termina, sem cruzar.
  for (let i = 1; i < caixas.length; i++) expect(caixas[i]!.y).toBeGreaterThanOrEqual(caixas[i - 1]!.y + caixas[i - 1]!.height - 0.5)
  for (const c of caixas) expect(c.x + c.width).toBeLessThanOrEqual(360.5)
  const ultimo = caixas.at(-1)!
  const casca = (await page.locator('.cel').boundingBox())!
  expect(casca.y).toBeGreaterThanOrEqual(ultimo.y + ultimo.height - 0.5)
  expect(casca.y + casca.height).toBeLessThanOrEqual(740.5)
  // O que sobra para a casca ainda é uma tela usável, não uma fresta.
  expect(casca.height).toBeGreaterThanOrEqual(300)
  // Cada controle dos avisos e cada aba do pé respondem ao toque no seu centro.
  const alvos = [...(await page.locator('.aviso-login button, .aviso-versao button, .so-leitura').all()), ...(await page.locator('.c-abas a').all())]
  expect(alvos.length).toBeGreaterThanOrEqual(7)
  for (const alvo of alvos) {
    const b = (await alvo.boundingBox())!
    expect(b.height).toBeGreaterThanOrEqual(40)
    const dono = await page.evaluate<boolean>(`(() => { const el = document.elementFromPoint(${b.x + b.width / 2}, ${b.y + b.height / 2}); return !!el && !!el.closest('button, a, .so-leitura') })()`)
    expect(dono).toBe(true)
  }
})

test('Início: só a sigla leva a cor do projeto; o trajeto sai em tinta, o pedido é etiqueta da vez e o erro é etiqueta de erro', async ({ page }) => {
  // O Início mistura projetos: a cor de linha fica na sigla e o trajeto em tinta, para o amarelo e o vermelho não disputarem com ela.
  // Os dados de exemplo não trazem atividade com erro: uma em execução no sandbox, com a sessão da Arquiteta dele caída, é o que o sinal lê como erro.
  await page.route('**/api/atividades', async (rota) => {
    const r = await rota.fetch()
    const lista = await r.json()
    lista.emCurso.push({ ...lista.emCurso[0], apelido: 'sandbox', slug: 'sandbox-com-erro', titulo: 'Atividade com erro', estado: 'executando', perguntaAberta: null, fases: { ok: 1, total: 3, emCurso: 0 } })
    await rota.fulfill({ response: r, json: lista })
  })
  await page.route('**/api/projetos', async (rota) => {
    const r = await rota.fetch()
    const projetos = await r.json()
    const alvo = projetos.find((p: { apelido: string }) => p.apelido === 'sandbox')
    if (alvo) alvo.falhou = { mensagem: 'A sessão caiu: o login expirou', em: '2026-11-04T10:00:00Z', login: true }
    await rota.fulfill({ response: r, json: projetos })
  })
  await abrir(page, telaDe('home', true), true)
  // Fundo calculado de um elemento do primeiro cartão; a tinta, resolvida pelo navegador no mesmo formato (rgb).
  const fundo = (seletor: string) => page.evaluate<string>(`getComputedStyle(document.querySelector(".c-decidir .c-parada ${seletor}")).backgroundColor`)
  const tinta = await page.evaluate<string>(`(() => { const t = document.createElement("i"); t.style.color = getComputedStyle(document.querySelector(".cel")).getPropertyValue("--tinta"); document.body.append(t); const c = getComputedStyle(t).color; t.remove(); return c })()`)
  expect(await fundo('.c-trajeto__feito')).toBe(tinta)
  expect(await fundo('.c-sigla')).not.toBe(tinta)
  await expect(page.locator('.c-decidir .c-parada__pede .c-etiqueta--vez').first()).toBeVisible()
  await expect(page.locator('.c-decidir .c-etiqueta--erro', { hasText: 'Parada por erro' })).toHaveCount(1)
})

test('Letra do celular: base de 12 px, nada de texto abaixo de 11 px, campo a partir de 14 px, abas e botão principal com alvo de 44 px e controles de 40 px', async ({ page }) => {
  await abrir(page, telaDe('home', true), true)
  // A base é 75% do tamanho do navegador (12 px com o padrão de 16): é o número do bloco "Densidade" que regula a letra da casca.
  const px = (seletor: string) => page.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector(${JSON.stringify(seletor)})).fontSize)`)
  expect(await px('html')).toBe(12)
  const corpo = await px('body')
  expect(corpo).toBe(12)
  // Piso de leitura: varre os nós de texto visíveis. `font-size: 0` é o rótulo escondido do trajeto curto, de propósito, e fica de fora.
  const miudos = await page.evaluate<string[]>(`(() => {
    const achados = []
    const andador = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let no = andador.nextNode(); no; no = andador.nextNode()) {
      const el = no.parentElement
      if (!el || !no.textContent.trim() || el.closest('script, style, noscript')) continue
      const estilo = getComputedStyle(el)
      const caixa = el.getBoundingClientRect()
      if (estilo.visibility === 'hidden' || estilo.display === 'none' || caixa.width === 0 || caixa.height === 0) continue
      const tamanho = parseFloat(estilo.fontSize)
      if (tamanho > 0 && tamanho < 11) achados.push(el.className + ' ' + tamanho + 'px: ' + no.textContent.trim().slice(0, 30))
    }
    return achados
  })()`)
  expect(miudos).toEqual([])
  // As abas do pé são o alvo de toque mais usado: a letra menor não pode encolhê-las.
  const abas = page.locator('.c-abas a')
  for (let i = 0; i < (await abas.count()); i++) expect((await abas.nth(i).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  // O botão principal do Início e os controles comuns: 44 px no primeiro, 40 px nos outros (o dono trocou o zoom de foco do iOS, que pede 16 px, por densidade).
  const principal = page.locator('.c-parada .c-botao--larga').first()
  await expect(principal).toHaveText('Decidir')
  // A atividade que espera abre na Conversa, onde a recomendação fica por último; o cartão se alcança por lá ("Ver cartão").
  await expect(principal).toHaveAttribute('href', /\/a\/[^#]+#conversa$/)
  expect((await principal.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  const comuns = page.locator('.cel .c-botao:visible, .cel .c-seguir:visible, .cel a.c-proj:visible')
  const n = Math.min(await comuns.count(), 3)
  expect(n).toBeGreaterThanOrEqual(1)
  for (let i = 0; i < n; i++) expect((await comuns.nth(i).boundingBox())!.height).toBeGreaterThanOrEqual(40)
  // Campo de texto: 14 px, o que o dono pediu para a casca (o iOS dá zoom no foco abaixo de 16 px; aceito de propósito).
  await abrir(page, { nome: 'pedir', rota: '/#pedir', preparar: async (p) => void (await p.locator('.cel textarea').first().waitFor()) }, true)
  expect(await px('.cel textarea')).toBeGreaterThanOrEqual(14)
})

test('as faixas do sistema: topo, pé, fundo do documento e as cores do manifesto são o mesmo preto, nos dois temas', async ({ page, request }) => {
  // O Chrome instalado pinta as faixas dele (hora e gesto de navegação) com theme_color/background_color, que não variam por tema.
  // Se a faixa da casca mudar de cor num dos temas, aparece uma tira cinza ao lado do preto.
  const manifesto = await (await request.get('/manifest.json')).json()
  await abrir(page, telaDe('home', true), true)
  for (const esquema of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: esquema })
    const cores = await page.evaluate(`({
      topo: getComputedStyle(document.querySelector('.c-faixa')).backgroundColor,
      abas: getComputedStyle(document.querySelector('.c-abas')).backgroundColor,
      html: getComputedStyle(document.documentElement).backgroundColor,
      tema: document.querySelector('meta[name=theme-color]').getAttribute('content')
    })`)
    const c = cores as { topo: string; abas: string; html: string; tema: string }
    expect(c, esquema).toEqual({ topo: 'rgb(0, 0, 0)', abas: 'rgb(0, 0, 0)', html: 'rgb(0, 0, 0)', tema: '#000000' })
    expect(manifesto.theme_color).toBe(c.tema)
    expect(manifesto.background_color).toBe(c.tema)
  }
})

test('largura de 600 px: o fundo do documento é a faixa, mas as laterais da coluna seguem sendo o "fora"', async ({ page }, info) => {
  await page.setViewportSize({ width: 600, height: 812 })
  await abrir(page, telaDe('home', true), true)
  const cores = (await page.evaluate(`({
    html: getComputedStyle(document.documentElement).backgroundColor,
    corpo: getComputedStyle(document.body).backgroundColor,
    coluna: document.querySelector('#raiz > .cel').getBoundingClientRect().width
  })`)) as { html: string; corpo: string; coluna: number }
  expect(cores.html).toBe('rgb(0, 0, 0)')
  expect(cores.corpo).toBe('rgb(222, 222, 217)')
  expect(cores.coluna).toBeLessThanOrEqual(450)
  await page.screenshot({ path: info.outputPath('largura-600.png') })
})
