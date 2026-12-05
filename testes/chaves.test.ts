import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { caminhoChaves, caminhoDaChaveDaConversa, chaveValida, criarChaveDaConversa, gravarChaves, hashDe, lerChaves, NOME_DA_CHAVE_DA_CONVERSA, revogarChaveDaConversa } from '../servidor/chaves.ts'
import { criarServidor } from '../servidor/http.ts'
import { DEMO, raizTemporaria } from './apoio.ts'

const token = () => randomBytes(32).toString('hex')

test('chaves: só o hash fica no arquivo, e só o token certo vale', () => {
  const raiz = raizTemporaria()
  const t = token()
  assert.deepEqual(lerChaves(raiz), [], 'sem arquivo, nenhuma')
  gravarChaves(raiz, [{ nome: 'PC', hash: hashDe(t), criadaEm: '2026-10-16T12:00:00.000Z' }])
  const gravado = readFileSync(caminhoChaves(raiz), 'utf8')
  assert.ok(!gravado.includes(t), 'o token não vai para o disco')
  assert.equal(chaveValida(raiz, t)?.nome, 'PC')
  assert.equal(chaveValida(raiz, hashDe(t)), null, 'o hash não serve de chave')
  assert.equal(chaveValida(raiz, token()), null)
  assert.equal(chaveValida(raiz, 'curta'), null)
  assert.equal(chaveValida(raiz, undefined), null)
  writeFileSync(caminhoChaves(raiz), 'não é json')
  assert.equal(chaveValida(raiz, t), null, 'arquivo estragado não libera nada')
})

async function servidor(raiz: string) {
  // Sem `autorizar`: a trava de verdade, lendo ~/acessos/_web/chaves.json da raiz.
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, checarSessao: async () => false, lancar: async () => {} })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}

const postar = (url: string, corpo: unknown, chave?: string) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(chave ? { 'x-mikoshi-chave': chave } : {}) }, body: JSON.stringify(corpo) })

test('trava: sem chave liberada, nenhuma escrita passa e nada é gravado', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const p = JSON.parse(readFileSync(join(raiz, 'mikoshi-ponte/sessoes/arq-demo.pergunta.json'), 'utf8'))
  const gate = { tipo: 'gate', perguntaId: p.id, decisao: 'aprovar', comentario: '' }

  // Um processo local sem cabeçalho de origem (o caso de um agente na VPS).
  const semNada = await postar(`${base}/api/atividades/${DEMO}/responder`, gate)
  assert.equal(semNada.status, 401)
  assert.equal(((await semNada.json()) as { erro: string }).erro, 'sem-chave')
  assert.equal((await postar(`${base}/api/atividades/${DEMO}/responder`, gate, token())).status, 401, 'chave inventada')
  assert.equal((await postar(`${base}/api/projetos/sandbox/atividades`, { pedido: 'x' })).status, 401)
  assert.equal(existsSync(join(raiz, 'mikoshi-ponte/sessoes/arq-demo.resposta.json')), false)
  assert.equal(existsSync(join(raiz, 'mikoshi-ponte/sessoes/arq-sandbox.pedido.json')), false)

  const estado = (await (await fetch(`${base}/api/chave`)).json()) as { liberado: boolean }
  assert.equal(estado.liberado, false)
})

test('trava: com o navegador liberado, escreve; revogado, para de novo', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const t = token()
  gravarChaves(raiz, [{ nome: 'PC do Jean', hash: hashDe(t), criadaEm: new Date().toISOString() }])

  const estado = (await (await fetch(`${base}/api/chave`, { headers: { 'x-mikoshi-chave': t } })).json()) as { liberado: boolean; nome: string }
  assert.deepEqual(estado, { liberado: true, nome: 'PC do Jean' })
  assert.equal((await postar(`${base}/api/projetos/sandbox/atividades`, { pedido: 'duplicar' }, t)).status, 202)

  gravarChaves(raiz, [])
  assert.equal((await postar(`${base}/api/projetos/sandbox/atividades`, { pedido: 'duplicar' }, t)).status, 401, 'revogada vale na hora')
})

// 05/12 (decisão do Jean, 02/12: o Claude Code abre a atividade, com o ok dele num botão do Claude). O servidor MCP da ponte não é
// um navegador: passa pela MESMA trava, com uma chave própria que só o comando interativo `chave.ts conversa` gera.
test('chave da conversa: fica no cofre com permissão só do dono, o chaves.json guarda só o hash, e ela abre atividade pela mesma trava', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const doPc = token()
  gravarChaves(raiz, [{ nome: 'PC do Jean', hash: hashDe(doPc), criadaEm: '2026-10-16T12:00:00.000Z' }])

  const r = criarChaveDaConversa(raiz, new Date('2026-12-05T12:00:00.000Z'))
  const arquivo = caminhoDaChaveDaConversa(raiz)
  const daConversa = readFileSync(arquivo, 'utf8').trim()
  assert.match(daConversa, /^[0-9a-f]{64}$/, 'a chave é um token do mesmo formato das dos navegadores')
  assert.equal(statSync(arquivo).mode & 0o777, 0o600, 'só o dono lê o arquivo da chave')
  assert.deepEqual([r.hash, r.trocou], [hashDe(daConversa), false], 'quem chama recebe só o hash')
  assert.ok(!readFileSync(caminhoChaves(raiz), 'utf8').includes(daConversa), 'a chave não vai para o chaves.json')
  assert.deepEqual(
    lerChaves(raiz).map((c) => [c.nome, c.criadaEm]),
    [
      ['PC do Jean', '2026-10-16T12:00:00.000Z'],
      [NOME_DA_CHAVE_DA_CONVERSA, '2026-12-05T12:00:00.000Z']
    ],
    'o navegador que já estava liberado continua'
  )
  assert.equal(chaveValida(raiz, daConversa)?.nome, 'claude-code')

  // É assim que a ponte chama: sem navegador, sem Origin, com a chave no cabeçalho.
  const abriu = await fetch(`${base}/api/projetos/sandbox/atividades`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mikoshi-chave': daConversa }, body: JSON.stringify({ pedido: 'Duplicar tarefa\n\nQuero duplicar uma tarefa pela lista.' }) })
  assert.equal(abriu.status, 202)
  assert.equal(typeof ((await abriu.json()) as { slug?: string }).slug, 'string', 'a atividade nasceu e o nome dela volta')

  // Trocar a chave: a antiga deixa de valer, e segue havendo uma entrada só.
  const r2 = criarChaveDaConversa(raiz)
  const nova = readFileSync(arquivo, 'utf8').trim()
  assert.ok(r2.trocou && nova !== daConversa)
  assert.equal(chaveValida(raiz, daConversa), null, 'a chave antiga não vale mais')
  assert.equal(lerChaves(raiz).filter((c) => c.nome === NOME_DA_CHAVE_DA_CONVERSA).length, 1)

  // Revogar tira o hash E o arquivo; o navegador não é tocado.
  assert.equal(revogarChaveDaConversa(raiz), true)
  assert.equal(existsSync(arquivo), false, 'o arquivo da chave sai do cofre')
  assert.equal(chaveValida(raiz, nova), null)
  assert.equal(chaveValida(raiz, doPc)?.nome, 'PC do Jean')
  assert.equal((await postar(`${base}/api/projetos/sandbox/atividades`, { pedido: 'duplicar' }, nova)).status, 401, 'revogada, a conversa não abre mais atividade')
  assert.equal(revogarChaveDaConversa(raiz), false, 'revogar de novo não tem o que tirar')
})
