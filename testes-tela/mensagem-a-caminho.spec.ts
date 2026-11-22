import { expect, test } from '@playwright/test'
import { abrir } from './telas.ts'

// 22/11 (o Jean: "ao digitar demora aparecer o texto que enviei"): a web só põe a mensagem na fila; quem a escreve no transcrito é a
// ponte, quando o Claude a lê. Antes disso a caixa esvaziava e nada aparecia. Agora a mensagem entra no fim do chat assim que o
// servidor a aceita, marcada como a caminho, e a fala de verdade toma o lugar dela quando o transcrito a traz (pela hora da fila).
// O envio e o fluxo de eventos entram por rota: o servidor dos testes não tem quem suba a conversa, e o transcrito tem de chegar
// na hora que o teste escolhe.

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'o componente é o mesmo nos dois; basta a mesa'))

const EM_DA_FILA = '2026-11-04T11:59:30.000Z'
const TEXTO = 'Confere se a suíte do listar ainda passa.'
type Evento = Record<string, unknown> & { seq: number }
const sse = (eventos: Evento[]) => eventos.map((e) => `id: ${e.seq}\nevent: evento\ndata: ${JSON.stringify(e)}\n\n`).join('') || ': mudo\n\n'

const ANTES: Evento[] = [
  { seq: 1, em: '2026-11-04T11:00:00.000Z', ator: 'jean', event: 'texto', texto: 'Qual é o comando de teste do laboratório?' },
  { seq: 2, em: '2026-11-04T11:00:01.000Z', ator: 'claude', event: 'turno-inicio' },
  { seq: 3, em: '2026-11-04T11:00:20.000Z', ator: 'claude', event: 'texto', texto: 'É `node testar.mjs`.' },
  { seq: 4, em: '2026-11-04T11:00:21.000Z', ator: 'claude', event: 'turno-fim', custoUsd: 0.01 }
]

test('a mensagem enviada aparece no fim do chat na hora, a caminho, e a fala de verdade toma o lugar dela sem chegar de novo', async ({ page }) => {
  let pedidos = 0
  let chegou = false
  let entregue = false
  let enviado: unknown = null
  // O fluxo cai a cada resposta e a tela reconecta: a fala só vem depois que o teste diz que ela chegou.
  await page.route('**/api/conversas/*/eventos', (rota) => {
    pedidos++
    if (pedidos === 1) return rota.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(ANTES) })
    if (!chegou || entregue) return rota.fulfill({ status: 200, contentType: 'text/event-stream', body: sse([]) })
    entregue = true
    return rota.fulfill({ status: 200, contentType: 'text/event-stream', body: sse([{ seq: 5, em: EM_DA_FILA, ator: 'jean', event: 'texto', texto: TEXTO }]) })
  })
  await page.route('**/api/conversas/*/mensagem', async (rota) => {
    enviado = rota.request().postDataJSON()
    await rota.fulfill({ status: 202, json: { ok: true, entrega: 'gravado', subiu: false, em: EM_DA_FILA } })
  })

  await abrir(page, { nome: 'mensagem-a-caminho', rota: '/' }, false)
  const chat = page.locator('.conversa .freq.chat')
  await expect(chat.locator('.msg-linha.do-jean')).toHaveCount(1)

  const campo = page.locator('.conversa-caixa textarea')
  await campo.fill(TEXTO)
  await campo.press('Control+Enter')

  // Na hora: o balão no fim do chat, com o que falta à vista, e a caixa vazia.
  const aCaminho = chat.locator('.msg-linha.a-caminho')
  await expect(aCaminho).toHaveCount(1)
  await expect(aCaminho.locator('.fala')).toHaveText(TEXTO)
  await expect(aCaminho.locator('.msg-pe')).toHaveText(/enviando…|na fila/)
  await expect(aCaminho.locator('.msg-pe')).toHaveCSS('opacity', '1')
  await expect(campo).toHaveValue('')
  expect(enviado).toMatchObject({ texto: TEXTO })
  await expect(chat.locator('.msg-linha').last()).toHaveClass(/a-caminho/)
  expect(await chat.evaluate((f) => f.scrollHeight - f.scrollTop - f.clientHeight)).toBeLessThan(4)

  // O transcrito traz a fala com a hora da fila: uma mensagem só, no mesmo lugar, sem a animação de chegada.
  chegou = true
  await expect(aCaminho).toHaveCount(0, { timeout: 20_000 })
  const fala = chat.locator('.msg-linha.do-jean', { hasText: TEXTO })
  await expect(fala).toHaveCount(1)
  await expect(fala).toHaveClass(/ja-estava/)
  await expect(fala).not.toHaveClass(/chegou/)
  await expect(chat.locator('.msg-linha.do-jean')).toHaveCount(2)
})

test('a mensagem que o servidor recusa não aparece no chat: o texto fica na caixa, com o motivo', async ({ page }) => {
  await page.route('**/api/conversas/*/eventos', (rota) => rota.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(ANTES) }))
  await page.route('**/api/conversas/*/mensagem', (rota) => rota.fulfill({ status: 503, json: { erro: 'nao-subiu', mensagem: 'A mensagem ficou na fila, mas a Conversa não subiu.' } }))
  await abrir(page, { nome: 'mensagem-recusada', rota: '/' }, false)
  const campo = page.locator('.conversa-caixa textarea')
  await campo.fill(TEXTO)
  await campo.press('Control+Enter')
  await expect(page.locator('.conversa-caixa .recusa')).toHaveText('A mensagem ficou na fila, mas a Conversa não subiu.')
  await expect(campo).toHaveValue(TEXTO)
  await expect(page.locator('.conversa .freq.chat .msg-linha.a-caminho')).toHaveCount(0)
})
