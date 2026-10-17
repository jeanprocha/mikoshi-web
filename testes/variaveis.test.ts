import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { ClienteGitHub } from '../servidor/github.ts'
import { criarProjeto, salvarGit } from '../servidor/gitprojeto.ts'
import { criarServidor } from '../servidor/http.ts'
import { lerVariaveis, salvarVariavel } from '../servidor/variaveis.ts'
import { raizTemporaria } from './apoio.ts'

const SENHA = "s3nh4 com 'aspas' e espaço"

test('segredo: grava no segredos.env e nunca volta na leitura; o que não é segredo volta', () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Loja' })
  assert.deepEqual(salvarVariavel(raiz, 'loja', { acao: 'salvar', nome: 'prod_db_senha', ambiente: 'prod', grupo: 'banco', descricao: 'Senha do banco', segredo: true, valor: SENHA }), { ok: true })
  assert.deepEqual(salvarVariavel(raiz, 'loja', { acao: 'salvar', nome: 'PROD_DB_HOST', ambiente: 'prod', grupo: 'banco', descricao: 'Host do banco', segredo: false, valor: 'db.exemplo.com' }), { ok: true })

  const env = readFileSync(join(raiz, 'acessos/loja/segredos.env'), 'utf8')
  assert.match(env, /^PROD_DB_SENHA='s3nh4 com '\\''aspas'\\'' e espaço'$/m, 'aspa simples no estilo do shell')
  const estado = lerVariaveis(raiz, 'loja')
  assert.ok(!JSON.stringify(estado).includes('s3nh4'), 'o valor do segredo não sai')
  const senha = estado.itens.find((v) => v.nome === 'PROD_DB_SENHA')!
  assert.equal(senha.definida, true)
  assert.equal(senha.valor, undefined)
  assert.equal(estado.itens.find((v) => v.nome === 'PROD_DB_HOST')!.valor, 'db.exemplo.com')
  assert.equal(JSON.stringify(JSON.parse(readFileSync(join(raiz, 'acessos/loja/variaveis.json'), 'utf8'))).includes('s3nh4'), false, 'a metadata não guarda valor')

  // Editar só a descrição mantém o valor.
  assert.deepEqual(salvarVariavel(raiz, 'loja', { acao: 'salvar', nome: 'PROD_DB_SENHA', ambiente: 'prod', grupo: 'banco', descricao: 'Senha do Postgres' }), { ok: true })
  assert.match(readFileSync(join(raiz, 'acessos/loja/segredos.env'), 'utf8'), /^PROD_DB_SENHA='s3nh4/m)
  // Deixar de ser segredo sem valor novo mostraria o valor antigo: recusado.
  const mostrar = salvarVariavel(raiz, 'loja', { acao: 'salvar', nome: 'PROD_DB_SENHA', ambiente: 'prod', grupo: 'banco', descricao: '', segredo: false })
  assert.equal(!mostrar.ok && mostrar.codigo, 'deixar-de-ser-segredo')

  assert.deepEqual(salvarVariavel(raiz, 'loja', { acao: 'remover', nome: 'PROD_DB_SENHA' }), { ok: true })
  assert.doesNotMatch(readFileSync(join(raiz, 'acessos/loja/segredos.env'), 'utf8'), /PROD_DB_SENHA/)
  assert.deepEqual(lerVariaveis(raiz, 'loja').itens.map((v) => v.nome), ['PROD_DB_HOST'])
})

test('recusas: nome inválido, valor de várias linhas, valor faltando, projeto inexistente', () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Loja' })
  const r = (c: Record<string, unknown>) => {
    const x = salvarVariavel(raiz, 'loja', c)
    return x.ok ? 'ok' : x.codigo
  }
  assert.equal(r({ acao: 'salvar', nome: '1ABC', valor: 'x' }), 'nome-invalido')
  assert.equal(r({ acao: 'salvar', nome: 'A B', valor: 'x' }), 'nome-invalido')
  assert.equal(r({ acao: 'salvar', nome: 'CHAVE', valor: 'linha1\nlinha2' }), 'valor-invalido')
  assert.equal(r({ acao: 'salvar', nome: 'NOVA' }), 'valor-faltando')
  assert.equal(r({ acao: 'apagar-tudo', nome: 'X' }), 'acao-invalida')
  const fora = salvarVariavel(raiz, 'nao-existe', { acao: 'salvar', nome: 'X', valor: 'y' })
  assert.equal(!fora.ok && fora.codigo, 'projeto-inexistente')
})

test('variáveis escritas à mão no arquivo aparecem como segredo, sem valor', () => {
  const raiz = raizTemporaria()
  // laboratorio, nas fixtures, tem segredos.env à mão: CHAVE_DE_TESTE e OUTRA_CHAVE.
  const e = lerVariaveis(raiz, 'laboratorio')
  assert.deepEqual(e.itens.map((v) => [v.nome, v.segredo, v.valor]), [
    ['CHAVE_DE_TESTE', true, undefined],
    ['OUTRA_CHAVE', true, undefined]
  ])
  assert.ok(!JSON.stringify(e).includes('ficticio'))
})

test('ficha: a da tela ganha a seção com os nomes, sem valores; a escrita à mão não é tocada', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Loja' })
  const gh: ClienteGitHub = { usuario: async () => ({ login: 'jeanprocha', venceEm: null }), repositorios: async () => [], urlDeClone: () => '' }
  await salvarGit(raiz, 'loja', { token: 'ghp_' + 'a'.repeat(36) }, gh)
  salvarVariavel(raiz, 'loja', { acao: 'salvar', nome: 'HML_APP_SENHA', ambiente: 'hml', grupo: 'plataforma', descricao: 'Login do admin', segredo: true, valor: 'segredo-do-admin' })
  salvarVariavel(raiz, 'loja', { acao: 'salvar', nome: 'HML_APP_URL', ambiente: 'hml', grupo: 'plataforma', descricao: 'Endereço', segredo: false, valor: 'https://hml.exemplo.com' })
  const ficha = readFileSync(join(raiz, 'acessos/loja/ACESSOS.md'), 'utf8')
  assert.match(ficha, /## Variáveis de ambiente/)
  assert.match(ficha, /### Homologação\n\n- `HML_APP_SENHA` \(segredo\) — Login do admin/)
  assert.ok(!ficha.includes('segredo-do-admin') && !ficha.includes('hml.exemplo.com'), 'nenhum valor na ficha')
  // De novo: a seção é trocada, não duplicada.
  salvarVariavel(raiz, 'loja', { acao: 'remover', nome: 'HML_APP_URL' })
  const de_novo = readFileSync(join(raiz, 'acessos/loja/ACESSOS.md'), 'utf8')
  assert.equal(de_novo.split('## Variáveis de ambiente').length, 2)
  assert.doesNotMatch(de_novo, /HML_APP_URL/)

  const manual = readFileSync(join(raiz, 'acessos/laboratorio/ACESSOS.md'), 'utf8')
  salvarVariavel(raiz, 'laboratorio', { acao: 'salvar', nome: 'NOVA', segredo: true, valor: 'x' })
  assert.equal(readFileSync(join(raiz, 'acessos/laboratorio/ACESSOS.md'), 'utf8'), manual)
})

test('as rotas das variáveis passam pela trava', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Loja' })
  const sobe = async (autorizar?: () => boolean) => {
    const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, despachoMs: 0, ...(autorizar ? { autorizar } : {}) })
    await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
    after(() => {
      s.closeAllConnections()
      s.close()
    })
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  }
  const trancado = await sobe()
  assert.equal((await fetch(`${trancado}/api/projetos/loja/variaveis`)).status, 401)
  const post = (base: string) => fetch(`${base}/api/projetos/loja/variaveis`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ acao: 'salvar', nome: 'X', valor: 'y' }) })
  assert.equal((await post(trancado)).status, 401)
  const liberado = await sobe(() => true)
  assert.equal((await post(liberado)).status, 200)
  const lista = (await (await fetch(`${liberado}/api/projetos/loja/variaveis`)).json()) as { itens: { nome: string }[] }
  assert.deepEqual(lista.itens.map((v) => v.nome), ['X'])
})
