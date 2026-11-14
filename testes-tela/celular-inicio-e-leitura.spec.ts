import { expect, type Page, test } from '@playwright/test'
import { abrir, telaDe } from './telas.ts'

// Só a casca do celular. Duas regras que já saíram erradas com dado real:
// 1. a linha de cada projeto no Início separa quem espera você, quem está em curso e quem só está registrada;
// 2. o aviso "Só leitura" (navegador sem a chave liberada) não pode cobrir as abas do pé.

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
  await expect(page.locator('a.c-proj small', { hasText: 'em curso' })).toHaveCount(0)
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
    expect(a.height).toBeGreaterThanOrEqual(44)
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
  const d = (await page.locator('dialog.liberar').boundingBox())!
  expect(d.x).toBeGreaterThanOrEqual(0)
  expect(d.x + d.width).toBeLessThanOrEqual(360)
  expect(d.y + d.height).toBeLessThanOrEqual(740)
  await expect(page.getByRole('button', { name: 'Fechar' })).toBeVisible()
})
