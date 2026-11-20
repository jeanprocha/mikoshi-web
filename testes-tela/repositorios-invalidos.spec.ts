import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { abrir } from './telas.ts'

// 20/11: a ponte não abre a atividade quando a lista de repositórios da ficha está inválida e grava um `erro` com
// `tipo: 'repositorios-invalidos'`. O servidor lê esse evento do registro da sessão e entrega em `falhou` (com o tipo e a mensagem
// inteira); aqui ele vem pelo `/api/projetos`. O dono precisa ler a mensagem toda, em destaque, com o caminho para a ficha.

const MENSAGEM =
  'A atividade não abriu: a lista de repositórios da ficha do projeto está inválida (Core: "escrita só em" tem 201 caminhos (o máximo é 200)). Corrija a lista na ficha do projeto (regras dos repositórios) e abra a atividade de novo.'

test('lista de repositórios inválida: o aviso mostra a mensagem inteira, em destaque, com o caminho para a ficha', async ({ page }, info) => {
  const celular = info.project.name === 'celular'
  await page.route('**/api/projetos', async (rota) => {
    const r = await rota.fetch()
    const projetos = await r.json()
    const alvo = projetos.find((p: { apelido: string }) => p.apelido === 'laboratorio')
    alvo.falhou = { mensagem: MENSAGEM, em: '2026-11-20T10:00:00Z', login: false, tipo: 'repositorios-invalidos' }
    await rota.fulfill({ response: r, json: projetos })
  })
  await abrir(page, { nome: 'repositorios-invalidos', rota: '/p/laboratorio' }, celular)
  const aviso = page.getByRole('alert').filter({ hasText: 'A atividade não abriu' })
  await expect(aviso).toBeVisible()
  if (!celular) {
    // Na mesa o texto vem inteiro, sem corte.
    await expect(aviso).toContainText(MENSAGEM.slice(MENSAGEM.indexOf('a lista de repositórios')))
  } else {
    // No celular a frase de erro é a primeira linha da mensagem, que também é inteira (a mensagem não tem quebra de linha).
    await expect(aviso).toContainText('Corrija a lista na ficha do projeto')
  }
  const link = aviso.getByRole('link', { name: /regras dos repositórios/ })
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(/\/p\/laboratorio\/config\/integracoes/)
})

test('lista de repositórios inválida: o aviso passa no axe', async ({ page }, info) => {
  const celular = info.project.name === 'celular'
  await page.route('**/api/projetos', async (rota) => {
    const r = await rota.fetch()
    const projetos = await r.json()
    projetos.find((p: { apelido: string }) => p.apelido === 'laboratorio').falhou = { mensagem: MENSAGEM, em: '2026-11-20T10:00:00Z', login: false, tipo: 'repositorios-invalidos' }
    await rota.fulfill({ response: r, json: projetos })
  })
  await abrir(page, { nome: 'repositorios-invalidos', rota: '/p/laboratorio' }, celular)
  await expect(page.getByRole('alert').filter({ hasText: 'A atividade não abriu' })).toBeVisible()
  const r = await new AxeBuilder({ page }).include('[role="alert"]').withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(r.violations.map((v) => v.id)).toEqual([])
})
