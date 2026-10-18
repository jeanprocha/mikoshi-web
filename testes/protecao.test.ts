import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { ClienteGitHub } from '../servidor/github.ts'
import { clonar, criarProjeto, esperarClones, estadoGit, salvarBranchBase, salvarGit } from '../servidor/gitprojeto.ts'
import { estadoOnboarding, pedidoDeOnboarding } from '../servidor/onboarding.ts'
import { lerProjetos } from '../servidor/projetos.ts'
import { aposTrocarBase, salvarRegrasRepositorio } from '../servidor/protecao.ts'
import { raizTemporaria } from './apoio.ts'

const TOKEN = 'ghp_' + 'a'.repeat(36)
const g = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString()

/** Um remoto com main e 6.6.0; só a 6.6.0 tem o config com "credenciais". */
function origem() {
  const fora = mkdtempSync(join(tmpdir(), 'mikoshi-protecao-'))
  after(() => rmSync(fora, { recursive: true, force: true }))
  const bare = join(fora, 'core.git')
  const t = join(fora, 't')
  g(['init', '-q', '--bare', '-b', 'main', bare])
  g(['init', '-q', '-b', 'main', t])
  const c = (m: string) => g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-q', '-m', m], t)
  writeFileSync(join(t, 'README.md'), '# core\n')
  g(['add', '.'], t)
  c('um')
  g(['push', '-q', bare, 'HEAD:refs/heads/main'], t)
  g(['checkout', '-q', '-b', '6.6.0'], t)
  mkdirSync(join(t, 'app', 'config'), { recursive: true })
  writeFileSync(join(t, 'app', 'config', 'config.php'), '<?php $senha = "fixture-nao-e-real";\n')
  g(['add', '.'], t)
  c('dois')
  g(['push', '-q', bare, 'HEAD:refs/heads/6.6.0'], t)
  return bare
}

async function projetoComCore() {
  const raiz = raizTemporaria()
  const bare = origem()
  const gh: ClienteGitHub = {
    usuario: async (t) => (t === TOKEN ? { login: 'jeanprocha', venceEm: null } : null),
    repositorios: async () => [{ dono: 'rein', nome: 'Core', privado: true, url: 'x', atualizadoEm: '2026-10-17T00:00:00Z' }],
    urlDeClone: () => bare
  }
  criarProjeto(raiz, { nome: 'Rein' })
  await salvarGit(raiz, 'rein', { token: TOKEN, identidade: { nome: 'Jean Pierre Rocha', email: 'jeanprocha89@gmail.com' } }, gh)
  assert.ok((await clonar(raiz, 'rein', { dono: 'rein', nome: 'Core' }, gh)).ok)
  await esperarClones()
  const pasta = estadoGit(raiz, 'rein').repositorios[0]!.pasta
  return { raiz, pasta, bare }
}

test('trocar a base leva o clone para ela; com mudança local, não mexe', async () => {
  const { raiz, pasta } = await projetoComCore()
  assert.equal(estadoGit(raiz, 'rein').repositorios[0]!.branchAtual, 'main')
  assert.ok((await salvarBranchBase(raiz, 'rein', { repositorio: 'Core', branchBase: '6.6.0' })).ok)
  const r = await aposTrocarBase(raiz, 'rein', 'Core')
  assert.equal(r.feito, true, r.mensagem)
  assert.equal(estadoGit(raiz, 'rein').repositorios[0]!.branchAtual, '6.6.0')

  // Mudança local num arquivo versionado: o clone fica onde está.
  assert.ok((await salvarBranchBase(raiz, 'rein', { repositorio: 'Core', branchBase: 'main' })).ok)
  writeFileSync(join(pasta, 'README.md'), '# mexido\n')
  const sujo = await aposTrocarBase(raiz, 'rein', 'Core')
  assert.equal(sujo.feito, false)
  assert.match(sujo.mensagem, /mudanças locais/)
  assert.equal(estadoGit(raiz, 'rein').repositorios[0]!.branchAtual, '6.6.0')
})

test('só leitura: commit e push recusados no próprio git; protegidos sem leitura e fora do onboarding', async () => {
  const { raiz, pasta } = await projetoComCore()
  await salvarBranchBase(raiz, 'rein', { repositorio: 'Core', branchBase: '6.6.0' })
  await aposTrocarBase(raiz, 'rein', 'Core')

  const ruim = await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: true, protegidos: ['../fora.php'] })
  assert.equal(!ruim.ok && ruim.codigo, 'caminho-invalido')
  const pastaInteira = await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: true, protegidos: ['app/config'] })
  assert.equal(!pastaInteira.ok && pastaInteira.codigo, 'caminho-e-pasta')

  const r = await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: true, protegidos: ['app/config/config.php', 'app/config/integracao.php'] })
  assert.ok(r.ok)
  assert.deepEqual(r.ok && r.notas, ['app/config/integracao.php não existe nesta branch (fica protegido quando aparecer)'])

  assert.equal(g(['config', '--local', 'remote.origin.pushurl'], pasta).trim(), 'somente-leitura://mikoshi-web')
  writeFileSync(join(pasta, 'novo.txt'), 'x\n')
  g(['add', 'novo.txt'], pasta)
  const commit = spawnSync('git', ['commit', '-q', '-m', 'tentativa'], { cwd: pasta, encoding: 'utf8' })
  assert.notEqual(commit.status, 0, 'o gancho recusa o commit')
  assert.match(commit.stderr, /só leitura/)
  const push = spawnSync('git', ['push', 'origin', 'HEAD'], { cwd: pasta, encoding: 'utf8' })
  assert.notEqual(push.status, 0, 'o push não tem para onde ir')
  g(['reset', '-q', 'HEAD', 'novo.txt'], pasta)
  rmSync(join(pasta, 'novo.txt'))

  if (process.platform !== 'win32') assert.equal(statSync(join(pasta, 'app/config/config.php')).mode & 0o777, 0, 'sem permissão nenhuma')
  assert.equal(g(['status', '--porcelain'], pasta).trim(), '', 'a permissão não aparece como mudança no git')
  assert.match(g(['ls-files', '-v', 'app/config/config.php'], pasta), /^S /, 'o protegido fica com skip-worktree: o git nem tenta ler')

  const ficha = readFileSync(join(raiz, 'acessos/rein/ACESSOS.md'), 'utf8')
  assert.match(ficha, /`Core`.*\*\*só leitura\*\*.*não leia.*`app\/config\/config\.php`/)
  const pedido = pedidoDeOnboarding(raiz, lerProjetos(raiz).find((p) => p.apelido === 'rein')!, false)
  assert.match(pedido, /SÓ LEITURA/)
  assert.match(pedido, /não leia, não abra, não cite.*app\/config\/config\.php/)
  assert.ok(!pedido.includes('fixture-nao-e-real'), 'o conteúdo do arquivo protegido nunca vai para o pedido')

  // Só leitura é referência: sem docs/.IA própria, não pede onboarding quando a do projeto existe.
  const iaProjeto = join(raiz, 'projetos', 'rein', 'docs', '.IA')
  mkdirSync(iaProjeto, { recursive: true })
  writeFileSync(join(iaProjeto, 'README.md'), '# Rein\n')
  assert.equal(estadoOnboarding(raiz, 'rein').falta, false, 'o Core só leitura não exige docs/.IA')
  assert.match(pedido, /só referência/)

  // Desligar o só leitura devolve o push e tira os ganchos; o protegido que saiu da lista volta a ser legível.
  const volta = await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: false, protegidos: [] })
  assert.ok(volta.ok)
  assert.equal(spawnSync('git', ['config', '--local', 'remote.origin.pushurl'], { cwd: pasta }).status, 1, 'pushurl removida')
  assert.match(readFileSync(join(pasta, 'app/config/config.php'), 'utf8'), /fixture/)
  assert.match(g(['ls-files', '-v', 'app/config/config.php'], pasta), /^H /, 'e o skip-worktree sai junto')
})
