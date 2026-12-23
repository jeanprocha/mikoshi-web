// O `pedido.json` de um projeto com UM repositório: `projeto.repositorios` continua ausente (a ponte vê a pasta única), mas o executor
// do notebook ganha `repositoriosDoExecutor`, no nível de cima, para saber onde está o clone e qual é a base.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { caminhos } from '../servidor/config.ts'
import { atualizarPastaDoProjeto, criarProjeto, gravarPoliticaDaTela } from '../servidor/gitprojeto.ts'
import { chaveDe, lancarArquiteta, lerProjetos } from '../servidor/projetos.ts'
import { raizTemporaria } from './apoio.ts'

type Repo = { nome: string; base?: string; somenteLeitura?: boolean; protegidos?: string[]; semGit?: boolean }

/** Projeto de mentira com os repositórios dados (`.git` falso: basta existir) e o pedido gravado por `lancarArquiteta`. */
async function pedidoDe(repos: Repo[], comRepositorios = true) {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Loja' })
  const lista = repos.map((r) => {
    const pasta = join(raiz, 'projetos', 'loja', r.nome)
    mkdirSync(r.semGit ? pasta : join(pasta, '.git'), { recursive: true })
    return { url: `https://github.com/x/${r.nome}`, pasta, ...(r.base ? { branchBase: r.base } : {}), ...(r.somenteLeitura ? { somenteLeitura: true } : {}), ...(r.protegidos ? { protegidos: r.protegidos } : {}) }
  })
  gravarPoliticaDaTela(raiz, 'loja', 'Loja', (pol) => ({ ...pol, git: { ...((pol.git as object) ?? {}), repositorios: lista } }))
  atualizarPastaDoProjeto(raiz, 'loja')
  const projeto = lerProjetos(raiz).find((p) => p.apelido === 'loja')!
  await lancarArquiteta(raiz, projeto, 'faça x', 'faça x', async () => {}, { comRepositorios })
  const pedido = JSON.parse(readFileSync(join(caminhos(raiz).sessoes, `${chaveDe('loja')}.pedido.json`), 'utf8'))
  return { raiz, pedido, pasta: (nome: string) => join(raiz, 'projetos', 'loja', nome) }
}

test('um repositório: o pedido leva repositoriosDoExecutor com pasta e base, e projeto.repositorios segue ausente', async () => {
  const { pedido, pasta } = await pedidoDe([{ nome: 'App', base: 'develop' }])
  assert.deepEqual(pedido.repositoriosDoExecutor, [{ nome: 'App', pasta: pasta('App'), branchBase: 'develop' }])
  assert.equal(pedido.projeto.repositorios, undefined)
  assert.equal(pedido.projeto.pasta, pasta('App'))
})

test('um repositório com regras: protegidos e somenteLeitura vão junto', async () => {
  const { pedido } = await pedidoDe([{ nome: 'App', base: 'main', somenteLeitura: true, protegidos: ['.env', 'infra/'] }])
  assert.equal(pedido.repositoriosDoExecutor[0].somenteLeitura, true)
  assert.deepEqual(pedido.repositoriosDoExecutor[0].protegidos, ['.env', 'infra/'])
})

test('o onboarding (comRepositorios falso) também leva o campo do executor', async () => {
  const { pedido, pasta } = await pedidoDe([{ nome: 'App', base: 'main' }], false)
  assert.deepEqual(pedido.repositoriosDoExecutor, [{ nome: 'App', pasta: pasta('App'), branchBase: 'main' }])
  assert.equal(pedido.projeto.repositorios, undefined)
})

test('dois repositórios: igual a hoje, lista em projeto.repositorios e nada de repositoriosDoExecutor', async () => {
  const { pedido, pasta } = await pedidoDe([{ nome: 'Api', base: 'develop' }, { nome: 'Web', base: 'main' }])
  assert.equal('repositoriosDoExecutor' in pedido, false)
  assert.deepEqual(pedido.projeto.repositorios, [
    { nome: 'Api', pasta: pasta('Api'), branchBase: 'develop' },
    { nome: 'Web', pasta: pasta('Web'), branchBase: 'main' }
  ])
})

test('zero repositórios prontos (nenhum, ou o único sem .git): sem o campo', async () => {
  assert.equal('repositoriosDoExecutor' in (await pedidoDe([])).pedido, false)
  const { pedido } = await pedidoDe([{ nome: 'App', semGit: true }])
  assert.equal('repositoriosDoExecutor' in pedido, false)
  assert.equal(pedido.projeto.repositorios, undefined)
})
