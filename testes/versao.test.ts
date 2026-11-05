import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assinaturaDaPagina, conferirVersao, ehVersaoNova, versaoNova } from '../web/src/versao.ts'

const INDICE = `<!doctype html><html><head>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Barlow&display=swap" rel="stylesheet">
  <script type="module" crossorigin src="/assets/index-AAA.js"></script>
  <link rel="stylesheet" crossorigin href="/assets/index-BBB.css">
</head><body><div id="raiz"></div></body></html>`
const CARREGADA = '/assets/index-AAA.js /assets/index-BBB.css'

const respondendo = (corpo: string, status = 200) => (async () => new Response(corpo, { status })) as typeof fetch

test('a assinatura traz o script e a folha do build, e não as fontes', () => {
  assert.equal(assinaturaDaPagina(INDICE), CARREGADA)
})

test('o atributo pode vir em outra ordem: a folha continua contando', () => {
  assert.equal(assinaturaDaPagina('<link href="/assets/a.css" rel="stylesheet">'), '/assets/a.css')
})

test('o modo de desenvolvimento e uma página de erro não têm assinatura', () => {
  assert.equal(assinaturaDaPagina('<script type="module" src="/src/main.tsx"></script>'), '')
  assert.equal(assinaturaDaPagina('<html><body>Bad gateway</body></html>'), '')
})

test('só é versão nova com as duas assinaturas conhecidas e diferentes', () => {
  assert.equal(ehVersaoNova('a', 'b'), true)
  assert.equal(ehVersaoNova('a', 'a'), false)
  assert.equal(ehVersaoNova('', 'b'), false)
  assert.equal(ehVersaoNova('a', ''), false)
})

// Os casos dividem o estado do módulo, como as conferências de uma aba: a ordem abaixo é a de uma sessão.
test('conferir: só a troca do build no servidor liga o aviso, e o deploy desfeito o desliga', async () => {
  await conferirVersao(CARREGADA, respondendo(INDICE))
  assert.equal(versaoNova(), null, 'mesma versão')

  const novo = INDICE.replace('index-AAA.js', 'index-CCC.js')
  await conferirVersao(CARREGADA, respondendo(novo))
  assert.equal(versaoNova(), assinaturaDaPagina(novo), 'só o script mudou')

  await conferirVersao(CARREGADA, respondendo('<html>Bad gateway</html>'))
  assert.equal(versaoNova(), assinaturaDaPagina(novo), 'página sem build não muda o que se sabe')

  await conferirVersao(CARREGADA, respondendo(INDICE, 500))
  assert.equal(versaoNova(), assinaturaDaPagina(novo), 'erro não muda o que se sabe')

  await conferirVersao(CARREGADA, (async () => {
    throw new TypeError('sem rede')
  }) as typeof fetch)
  assert.equal(versaoNova(), assinaturaDaPagina(novo), 'sem rede não muda o que se sabe')

  await conferirVersao(CARREGADA, respondendo(INDICE))
  assert.equal(versaoNova(), null, 'o servidor voltou à versão da aba')
})

test('conferir: o desvio para o login não vira versão nova', async () => {
  // `redirect: 'manual'` devolve a resposta opaca, com status 0 e sem corpo.
  const desvio = (async () => ({ ok: false, status: 0, type: 'opaqueredirect', text: async () => '' }) as unknown as Response) as typeof fetch
  await conferirVersao(CARREGADA, desvio)
  assert.equal(versaoNova(), null)
})

test('conferir: a folha sozinha também conta, porque deploy só de estilo não muda o script', async () => {
  const novo = INDICE.replace('index-BBB.css', 'index-DDD.css')
  await conferirVersao(CARREGADA, respondendo(novo))
  assert.equal(versaoNova(), assinaturaDaPagina(novo))
  await conferirVersao(CARREGADA, respondendo(INDICE))
})
