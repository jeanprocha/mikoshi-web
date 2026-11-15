import { expect, type Locator, type Page, test } from '@playwright/test'
import { abrir, telaDe } from './telas.ts'

// O botão de copiar do cartão copia a versão aberta: resumo ou completa, sem os botões do cartão nem a caixa alta da folha.

/** A área de transferência do Windows devolve CRLF. */
async function lerCopiado(page: Page): Promise<string> {
  const lido = await page.evaluate<string>('navigator.clipboard.readText()')
  return lido.replace(/\r\n/g, '\n')
}

/**
 * A área de transferência é a do sistema, uma só para o processo todo: o que um teste copiou ainda está lá quando o próximo
 * começa, e o rótulo "Copiado" muda antes de a gravação assíncrona terminar. Por isso cada cópia começa com a área zerada e a
 * leitura espera o texto aparecer, em vez de ler uma vez logo depois do clique (que devolvia o cartão do teste anterior).
 */
async function copiarE(page: Page, copiar: Locator): Promise<string> {
  await page.evaluate('navigator.clipboard.writeText("")')
  await expect.poll(() => lerCopiado(page)).toBe('')
  await copiar.click()
  await expect.poll(() => lerCopiado(page)).not.toBe('')
  return lerCopiado(page)
}

test('copiar o cartão: resumo e completo', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'o cartão é o mesmo no celular')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await abrir(page, telaDe('cartao-plano', false), false)
  const copiar = page.locator('.gaveta .pedido-copiar')

  const resumo = await copiarE(page, copiar)
  await expect(copiar).toHaveText('Copiado')
  expect(resumo).toContain('O plano de Renomear uma tarefa está esperando o seu ok.')
  expect(resumo).toContain('Decidiu sem você')
  expect(resumo).toMatch(/^- Mantive o formato/m)
  for (const fora of ['VER COMPLETO', 'Ver completo', 'DECIDIU SEM VOCÊ', 'APROVAR']) expect(resumo).not.toContain(fora)

  // 06/11: na gaveta o botão de abrir o completo mora no cabeçalho, à direita do Copiar.
  const alternar = page.locator('.gaveta .pedido-cab .pedido-alternar')
  await expect(alternar).toHaveText('Ver plano completo')
  const [caixaCopiar, caixaAlternar] = [await copiar.boundingBox(), await alternar.boundingBox()]
  expect(caixaAlternar!.x).toBeGreaterThan(caixaCopiar!.x + caixaCopiar!.width)
  expect(Math.abs(caixaAlternar!.y - caixaCopiar!.y)).toBeLessThan(1)
  await expect(page.locator('.gaveta .pedido-conteudo .spec-alternar')).toHaveCount(0)

  await alternar.click()
  const completo = await copiarE(page, copiar)
  expect(completo).not.toBe(resumo)
  // O completo do plano leva o registro inteiro; o resumo, não (06/11: o resumo por tópicos pode ser mais longo que o completo).
  expect(completo).toContain('Tudo o que a Mikoshi gerou')
  expect(resumo).not.toContain('Tudo o que a Mikoshi gerou')
  expect(completo).not.toContain('Ver resumo')

  await expect(alternar).toHaveText('Ver resumo')
  await alternar.click()
  expect(await copiarE(page, copiar)).toBe(resumo)
})

test('copiar o cartão: SPEC com perguntas, a opção marcada e a lista', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'o cartão é o mesmo no celular')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  // As fixtures não têm um ok de SPEC: a resposta do detalhe troca a pergunta aberta do plano por uma SPEC.
  // O fluxo ao vivo manda o detalhe de verdade (com o cartão do plano) logo que abre e, se chega depois da leitura trocada, desfaz o
  // disfarce: o cartão volta a ser o do plano e a cópia sai com o texto errado. Mudo, só a resposta trocada vale (como em celular-atividade.spec.ts).
  await page.route('**/api/atividades/demo-2026-10-16-renomear-uma-tarefa/eventos', (rota) => rota.fulfill({ status: 200, contentType: 'text/event-stream', body: ': mudo\n\n' }))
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
  await abrir(page, telaDe('cartao-plano', false), false)
  const copiar = page.locator('.gaveta .pedido-copiar')

  const resumo = await copiarE(page, copiar)
  await expect(copiar).toHaveText('Copiado')
  expect(resumo).toContain('O que vai ser feito\nFazer o endereço nascer no Ctrl-e.')
  expect(resumo).toContain('- Editar aparece só ao lado do endereço.')
  expect(resumo).toContain('1. Grava na hora?')
  expect(resumo).toContain('(x) Na hora (recomendada)')
  expect(resumo).toContain('( ) Ao criar a OS')
  expect(resumo).not.toContain('o ERP fica em dia')
  expect(resumo).not.toContain('ver os porquês')

  await page.locator('.gaveta .pedido-cab').getByRole('button', { name: 'Ver SPEC completa' }).click()
  const completo = await copiarE(page, copiar)
  expect(completo).not.toBe(resumo)
  expect(completo).toContain('o ERP fica em dia')
  expect(completo).toContain('Editar a OS já criada')
  expect(completo).toContain('- a · Grava na api/v1 · API')
  expect(completo).not.toContain('Ver resumo')
})

test('cabeçalho do cartão: o texto e os botões no mesmo eixo', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'no celular o cabeçalho quebra em duas linhas')
  await abrir(page, telaDe('cartao-merge', false), false)
  // O centro de cada caixa, que com a caixa aparada na altura da maiúscula é o centro da letra.
  const centros = await page.evaluate<number[]>(`[...document.querySelectorAll('.gaveta .pedido-cab :is(.forma, .pedido-quem > span, .pedido-natureza, .pedido-quando, .pedido-copiar > span, .pedido-alternar > span)')].map((e) => { const b = e.getBoundingClientRect(); return b.top + b.height / 2 })`)
  expect(centros.length).toBe(6)
  expect(Math.max(...centros) - Math.min(...centros)).toBeLessThan(0.6)
})
