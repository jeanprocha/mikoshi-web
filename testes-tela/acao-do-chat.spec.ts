import { expect, type Page, test } from '@playwright/test'
import { abrir } from './telas.ts'

// O botão da "Ação recomendada" do chat é o atalho da recomendação do Claude: com comentário, tem de dizer que ele vai junto
// ("Aprovar + comentário"), e a confirmação não pode dizer que a PESSOA escreveu o comentário (quem escreveu foi o Claude).
// O cartão aberto é o do merge da REIN (merge-0411, nas fixtures); a fala do Claude com o marcador `acao` entra pela rota do
// fluxo de eventos da conversa da atividade, porque as fixtures não têm uma com comentário. Roda no celular: o componente é o mesmo da mesa.
// No celular a recomendação presa no fim do chat chama o botão de "Seguir recomendação" (e leva o "Ver cartão" ao lado); o clique, a
// confirmação, o que se grava e o "Respondido" são os do botão com o rótulo do cartão. A mesa fica com o rótulo real (recomendacao-presa.spec.ts).

test.beforeEach(({}, info) => test.skip(info.project.name !== 'celular', 'o componente é o mesmo nos dois; basta a casca do celular'))

const REIN = 'rein-2026-10-27-tarefas-vencidas-na-listagem'

/** A conversa da atividade com uma fala do Claude que recomenda `acao` (um bloco ```acao) no cartão merge-0411. */
async function comAcao(page: Page, acao: { resposta: string; comentario?: string }) {
  const texto = ['## Ação recomendada', 'Aprove o merge.', '', '```acao', JSON.stringify({ cartao: 'merge-0411', ...acao }), '```'].join('\n')
  const eventos = [
    { seq: 1, em: '2026-11-04T11:00:00.000Z', event: 'conversa-aberta', apelido: `ca-${REIN}`, tipo: 'atividade', modelo: 'claude-opus-5', pasta: '/home/jean/projetos/laboratorio', permissoes: 'auto', retomada: false },
    { seq: 2, em: '2026-11-04T11:01:00.000Z', event: 'turno-inicio' },
    { seq: 3, em: '2026-11-04T11:02:00.000Z', ator: 'claude', event: 'texto', texto },
    { seq: 4, em: '2026-11-04T11:02:00.000Z', event: 'turno-fim', custoUsd: 0.02 }
  ]
  await page.route(`**/api/conversas/ca-${REIN}/eventos`, (rota) =>
    rota.fulfill({ status: 200, contentType: 'text/event-stream', body: eventos.map((e) => `event: evento\ndata: ${JSON.stringify(e)}\n\n`).join('') })
  )
}

const abrirChat = (page: Page) => abrir(page, { nome: 'acao-do-chat', rota: `/a/${REIN}#conversa` }, true).then(() => page.locator('.acao-recomendada').waitFor())

test('a ação com comentário vira "Seguir recomendação"; a confirmação diz que o comentário vai junto, tem os três botões e grava o comentário', async ({ page }) => {
  await comAcao(page, { resposta: 'Aprovar', comentario: 'Conferi a listagem no teste05, pode seguir.' })
  await abrirChat(page)
  const botao = page.locator('.acao-recomendada').getByRole('button', { name: 'Seguir recomendação' })
  await expect(botao).toBeVisible()
  await expect(page.locator('.acao-recomendada').getByRole('button', { name: 'Aprovar + comentário' })).toHaveCount(0)
  // O comentário inteiro segue no title.
  await expect(botao).toHaveAttribute('title', /Conferi a listagem no teste05/)

  await botao.click()
  const confirmar = page.locator('.acao-confirmar')
  await expect(confirmar).toBeVisible()
  await expect(confirmar.locator('b')).toHaveText(/^O comentário vai junto\. Aprovar faz o merge agora\./)
  await expect(confirmar).not.toContainText('Você escreveu')
  await expect(confirmar.getByRole('button')).toHaveText(['Aprovar + comentário', 'Devolver com este comentário', 'Cancelar'])
  await expect(confirmar.getByRole('button', { name: 'Aprovar + comentário' })).toHaveClass(/principal/)
  await expect(confirmar.getByRole('button', { name: 'Devolver com este comentário' })).not.toHaveClass(/principal/)

  // Cancelar volta ao estado inicial.
  await confirmar.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.locator('.acao-confirmar')).toHaveCount(0)
  await expect(botao).toBeEnabled()

  // Aprovar + comentário grava o comentário do marcador, e o "Respondido" diz o que foi feito de verdade (o rótulo do cartão).
  const gravados: unknown[] = []
  await page.route(`**/api/atividades/${REIN}/responder`, (rota) => {
    gravados.push(rota.request().postDataJSON())
    return rota.fulfill({ json: { ok: true } })
  })
  await botao.click()
  await page.locator('.acao-confirmar').getByRole('button', { name: 'Aprovar + comentário' }).click()
  await expect(page.locator('.acao-feita')).toHaveText('Respondido: Aprovar + comentário')
  expect(gravados).toHaveLength(1)
  expect(gravados[0]).toMatchObject({ tipo: 'gate', decisao: 'aprovar', comentario: 'Conferi a listagem no teste05, pode seguir.' })
})

test('a ação sem comentário também é "Seguir recomendação", e o "Ver cartão" fica ao lado', async ({ page }) => {
  await comAcao(page, { resposta: 'Aprovar' })
  await abrirChat(page)
  await expect(page.locator('.acao-recomendada').getByRole('button', { name: 'Seguir recomendação' })).toBeVisible()
  await expect(page.locator('.acao-recomendada').getByRole('button', { name: 'Ver cartão' })).toBeVisible()
  await expect(page.locator('.acao-recomendada').getByRole('button', { name: 'Aprovar', exact: true })).toHaveCount(0)
  await expect(page.locator('.acao-recomendada').getByRole('button', { name: /\+ comentário/ })).toHaveCount(0)
})

test('o aviso do merge ("parece pedir mudança") mantém a ênfase de hoje e ganha o Cancelar', async ({ page }) => {
  await comAcao(page, { resposta: 'Aprovar', comentario: 'Corrija o texto do botão antes de seguir.' })
  await abrirChat(page)
  await page.locator('.acao-recomendada').getByRole('button', { name: 'Seguir recomendação' }).click()
  const confirmar = page.locator('.acao-confirmar')
  await expect(confirmar.locator('b')).toHaveText(/^Este comentário parece pedir mudança/)
  await expect(confirmar.getByRole('button')).toHaveText(['Aprovar mesmo assim', 'Devolver com este comentário', 'Cancelar'])
  await expect(confirmar.getByRole('button', { name: 'Devolver com este comentário' })).toHaveClass(/principal/)
  await expect(confirmar.getByRole('button', { name: 'Aprovar mesmo assim' })).not.toHaveClass(/principal/)
})
