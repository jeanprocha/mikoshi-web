import { expect, type Page, test } from '@playwright/test'
import { abrir, TELAS } from './telas.ts'

// O botão de copiar do cartão copia a versão aberta: resumo ou completa, sem os botões do cartão nem a caixa alta da folha.

/** A área de transferência do Windows devolve CRLF. */
async function lerCopiado(page: Page): Promise<string> {
  const lido = await page.evaluate<string>('navigator.clipboard.readText()')
  return lido.replace(/\r\n/g, '\n')
}

test('copiar o cartão: resumo e completo', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'o cartão é o mesmo no celular')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await abrir(page, TELAS.find((t) => t.nome === 'cartao-plano')!, false)
  const copiar = page.locator('.gaveta .pedido-copiar')
  const lido = () => lerCopiado(page)

  await copiar.click()
  await expect(copiar).toHaveText('Copiado')
  const resumo = await lido()
  expect(resumo).toContain('O plano de Renomear uma tarefa está esperando o seu ok.')
  expect(resumo).toContain('Decidiu sem você')
  expect(resumo).toMatch(/^- Mantive o formato/m)
  for (const fora of ['VER COMPLETO', 'Ver completo', 'DECIDIU SEM VOCÊ', 'APROVAR']) expect(resumo).not.toContain(fora)

  await page.getByRole('button', { name: 'Ver completo' }).click()
  await copiar.click()
  await expect.poll(lido).not.toBe(resumo)
  const completo = await lido()
  expect(completo.length).toBeGreaterThan(resumo.length)
  expect(completo).not.toContain('Ver resumo')

  await page.getByRole('button', { name: 'Ver resumo' }).click()
  await copiar.click()
  await expect.poll(lido).toBe(resumo)
})

test('copiar o cartão: SPEC com perguntas, a opção marcada e a lista', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'o cartão é o mesmo no celular')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  // As fixtures não têm um ok de SPEC: a resposta do detalhe troca a pergunta aberta do plano por uma SPEC.
  await page.route('**/api/atividades/demo-2026-10-16-renomear-uma-tarefa', async (rota) => {
    const r = await rota.fetch()
    const d = await r.json()
    d.pergunta = {
      ...d.pergunta,
      tipo: 'gate-spec',
      texto: 'A PO quer o seu ok.',
      decisoes: undefined,
      spec: {
        objetivo: 'Fazer o endereço nascer no Ctrl-e.',
        dentro: ['Incluir endereço'],
        fora: ['Editar a OS já criada'],
        criterios: [{ id: 'a', texto: 'Grava na api/v1', provaPor: 'api' }],
        decisoes: ['Editar aparece só ao lado do endereço.'],
        naoVerificado: ['Instalação sem o campo'],
        perguntas: [{ id: 'p1', texto: 'Grava na hora?', recomendacao: 'Na hora', opcoes: [{ rotulo: 'Na hora', porque: 'o ERP fica em dia' }, { rotulo: 'Ao criar a OS', porque: 'um passo só' }] }]
      }
    }
    await rota.fulfill({ response: r, json: d })
  })
  await abrir(page, TELAS.find((t) => t.nome === 'cartao-plano')!, false)
  const copiar = page.locator('.gaveta .pedido-copiar')
  const lido = () => lerCopiado(page)

  await copiar.click()
  await expect(copiar).toHaveText('Copiado')
  const resumo = await lido()
  expect(resumo).toContain('O que vai ser feito\nFazer o endereço nascer no Ctrl-e.')
  expect(resumo).toContain('- Editar aparece só ao lado do endereço.')
  expect(resumo).toContain('1. Grava na hora?')
  expect(resumo).toContain('(x) Na hora (recomendada)')
  expect(resumo).toContain('( ) Ao criar a OS')
  expect(resumo).not.toContain('o ERP fica em dia')
  expect(resumo).not.toContain('ver os porquês')

  await page.getByRole('button', { name: 'Ver SPEC completa' }).click()
  await copiar.click()
  await expect.poll(lido).not.toBe(resumo)
  const completo = await lido()
  expect(completo).toContain('o ERP fica em dia')
  expect(completo).toContain('Editar a OS já criada')
  expect(completo).toContain('- a · Grava na api/v1 · API')
  expect(completo).not.toContain('Ver resumo')
})
