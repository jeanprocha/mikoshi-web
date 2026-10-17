import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { type ClienteAzure, urlSemUsuario } from '../servidor/azure.ts'
import type { ClienteGitHub } from '../servidor/github.ts'
import { clonar, criarProjeto, esperarClones, estadoGit, listarRepositorios, salvarGit } from '../servidor/gitprojeto.ts'
import { raizTemporaria } from './apoio.ts'

const PAT = 'a'.repeat(52)

/** Um repositório git local que faz o papel do Azure DevOps. */
function origem() {
  const fora = mkdtempSync(join(tmpdir(), 'mikoshi-azure-'))
  after(() => rmSync(fora, { recursive: true, force: true }))
  const bare = join(fora, 'api.git')
  const t = join(fora, 't')
  const g = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  g(['init', '-q', '--bare', '-b', 'main', bare])
  g(['init', '-q', '-b', 'main', t])
  writeFileSync(join(t, 'README.md'), '# api\n')
  g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'add', '.'], t)
  g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-q', '-m', 'um'], t)
  g(['push', '-q', bare, 'HEAD:refs/heads/main'], t)
  return bare
}

function azureFalso(urlClone = ''): ClienteAzure {
  return {
    testar: async (token, org) => (token === PAT && org === 'rein' ? { usuario: 'jean@rein.example' } : null),
    repositorios: async () => [
      { id: 'id-api', projeto: 'Ctrl-e 7', nome: 'ctrle7 api', urlWeb: '', urlClone, desativado: false },
      { id: 'id-velho', projeto: 'Ctrl-e 7', nome: 'legado', urlWeb: '', urlClone: 'x', desativado: true }
    ]
  }
}
const ghVazio: ClienteGitHub = { usuario: async () => null, repositorios: async () => [], urlDeClone: () => '' }

test('Azure DevOps: o endereço de clone perde o usuário embutido', () => {
  assert.equal(urlSemUsuario('https://rein@dev.azure.com/rein/Ctrl-e%207/_git/api'), 'https://dev.azure.com/rein/Ctrl-e%207/_git/api')
})

test('Azure DevOps: conectar testa organização e token e guarda na conta do projeto', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const r = (c: Record<string, unknown>) => salvarGit(raiz, 'rein', { provedor: 'azure', ...c }, ghVazio, azureFalso()).then((x) => (x.ok ? 'ok' : x.codigo))
  assert.equal(await r({ organizacao: 'dev.azure.com/rein', token: PAT }), 'organizacao-invalida')
  assert.equal(await r({ organizacao: 'rein', token: 'curto' }), 'token-invalido')
  assert.equal(await r({ organizacao: 'outra', token: PAT }), 'token-recusado')
  assert.equal(existsSync(join(raiz, 'acessos/_contas/web-rein.env')), false, 'nada gravado nas recusas')
  assert.equal(await r({ organizacao: 'rein', token: PAT }), 'ok')
  assert.match(readFileSync(join(raiz, 'acessos/_contas/web-rein.env'), 'utf8'), new RegExp(`^AZURE_DEVOPS_PAT=${PAT}$`, 'm'))
  const e = estadoGit(raiz, 'rein')
  assert.deepEqual(e.azure, { organizacao: 'rein', usuario: 'jean@rein.example' })
  assert.ok(!JSON.stringify(e).includes(PAT), 'o token não sai no estado')
})

test('Azure DevOps: a lista vem da organização e o clone sai por id, nunca por endereço da tela', async () => {
  const raiz = raizTemporaria()
  const bare = origem()
  criarProjeto(raiz, { nome: 'Rein' })
  const az = azureFalso(bare)
  await salvarGit(raiz, 'rein', { provedor: 'azure', organizacao: 'rein', token: PAT }, ghVazio, az)
  const l = await listarRepositorios(raiz, 'rein', ghVazio, az)
  assert.ok(l.ok)
  assert.deepEqual(l.ok && l.repositorios.map((x) => [x.provedor, x.id, x.dono, x.nome]), [['azure', 'id-api', 'Ctrl-e 7', 'ctrle7 api']], 'o desativado não aparece')

  const fora = await clonar(raiz, 'rein', { provedor: 'azure', id: 'nao-existe', urlClone: '/etc' }, ghVazio, az)
  assert.equal(!fora.ok && fora.codigo, 'repositorio-inexistente')
  const ok = await clonar(raiz, 'rein', { provedor: 'azure', id: 'id-api' }, ghVazio, az)
  assert.ok(ok.ok)
  await esperarClones()
  const pasta = join(raiz, 'projetos', 'rein', 'ctrle7-api')
  assert.ok(existsSync(join(pasta, 'README.md')), 'nome com espaço vira pasta sem espaço')
  assert.deepEqual(estadoGit(raiz, 'rein').repositorios.map((r) => [r.estado, r.branchBase]), [['pronto', 'main']])
})
