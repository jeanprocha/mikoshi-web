import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { ClienteGitHub } from '../servidor/github.ts'
import { clonar, criarProjeto, esperarClones, estadoGit, salvarBranchBase, salvarGit } from '../servidor/gitprojeto.ts'
import { gravarPoliticaDaTela } from '../servidor/gitprojeto.ts'
import { LIMITES_DA_FICHA } from '../servidor/limites-da-ficha.ts'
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

test('escrita só em api/v1 e merge do Jean: o git recusa commit fora da pasta e push na base; a branch da atividade passa', async () => {
  const { raiz, pasta, bare } = await projetoComCore()
  await salvarBranchBase(raiz, 'rein', { repositorio: 'Core', branchBase: '6.6.0' })
  await aposTrocarBase(raiz, 'rein', 'Core')
  const misturado = await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: true, protegidos: [], escritaSoEm: ['api/v1'] })
  assert.equal(!misturado.ok && misturado.codigo, 'regra-invalida', 'só leitura e pasta de escrita juntos não')
  const fora = await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: false, protegidos: [], escritaSoEm: ['../fora'] })
  assert.equal(!fora.ok && fora.codigo, 'caminho-invalido')
  const r = await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: false, protegidos: [], escritaSoEm: ['api/v1/'], mergeDoJean: true })
  assert.ok(r.ok)
  const repo = estadoGit(raiz, 'rein').repositorios[0]!
  assert.deepEqual([repo.escritaSoEm, repo.mergeDoJean], [['api/v1'], true])

  const ident = ['-c', 'user.name=x', '-c', 'user.email=x@x']
  g(['checkout', '-q', '-b', 'mikoshi/rota-clientes'], pasta)
  writeFileSync(join(pasta, 'README.md'), '# fora da api/v1\n')
  g(['add', 'README.md'], pasta)
  const recusado = spawnSync('git', [...ident, 'commit', '-q', '-m', 'fora'], { cwd: pasta, encoding: 'utf8' })
  assert.notEqual(recusado.status, 0, 'commit fora de api/v1 tem de falhar')
  assert.match(recusado.stderr, /só escreve em api\/v1/)
  g(['reset', '-q', 'HEAD', 'README.md'], pasta)
  g(['checkout', '--', 'README.md'], pasta)

  mkdirSync(join(pasta, 'api', 'v1'), { recursive: true })
  writeFileSync(join(pasta, 'api', 'v1', 'clientes.php'), '<?php // rota\n')
  g(['add', 'api/v1/clientes.php'], pasta)
  g([...ident, 'commit', '-q', '-m', 'rota de clientes'], pasta)

  const naBase = spawnSync('git', ['push', '-q', 'origin', 'HEAD:refs/heads/6.6.0'], { cwd: pasta, encoding: 'utf8' })
  assert.notEqual(naBase.status, 0, 'push na base tem de falhar')
  // Com pastas de escrita (repositório de outra equipe) o merge é da plataforma, com o ok do Jean (2026-10-25): a mensagem diz isso.
  assert.match(naBase.stderr, /feito pela plataforma \(Mikoshi\) com o ok do Jean no cartão de merge/)
  assert.match(naBase.stderr, /agente nenhum empurra/)
  const branch = spawnSync('git', ['push', '-q', 'origin', 'mikoshi/rota-clientes'], { cwd: pasta, encoding: 'utf8' })
  assert.equal(branch.status, 0, branch.stderr)
  assert.match(g(['--git-dir', bare, 'branch', '--list', 'mikoshi/rota-clientes']), /mikoshi\/rota-clientes/)

  // O gancho NÃO lê variável de ambiente nenhuma: nenhum trinco escrito nele. Uma variável qualquer não o abre...
  const gancho = readFileSync(join(pasta, '.git', 'hooks', 'pre-push'), 'utf8')
  assert.ok(gancho.split('\n').slice(0, 3).includes('# mikoshi-web: escrita só em algumas pastas'), 'a marca que a ponte confere está nas três primeiras linhas')
  assert.doesNotMatch(gancho, /\$\{?[A-Z_]{4,}/, 'o gancho não consulta variável de ambiente')
  const comVariavel = spawnSync('git', ['push', '-q', 'origin', 'HEAD:refs/heads/6.6.0'], { cwd: pasta, encoding: 'utf8', env: { ...process.env, MIKOSHI_MERGE: '1', MIKOSHI_PLATAFORMA: '1', SKIP_HOOKS: '1' } })
  assert.notEqual(comVariavel.status, 0, 'variável de ambiente não abre o gancho')
  // ...e o único jeito de passar é o `--no-verify` do push da plataforma, que a ponte só usa depois do ok no cartão de merge.
  const daPlataforma = spawnSync('git', ['push', '-q', '--no-verify', 'origin', 'HEAD:refs/heads/6.6.0'], { cwd: pasta, encoding: 'utf8' })
  assert.equal(daPlataforma.status, 0, daPlataforma.stderr)
  assert.equal(g(['--git-dir', bare, 'rev-parse', 'refs/heads/6.6.0']).trim(), g(['rev-parse', 'HEAD'], pasta).trim())
})

test('merge do Jean sem pastas de escrita: o gancho segue dizendo que o merge é por PR', async () => {
  const { raiz, pasta } = await projetoComCore()
  await salvarBranchBase(raiz, 'rein', { repositorio: 'Core', branchBase: '6.6.0' })
  await aposTrocarBase(raiz, 'rein', 'Core')
  const r = await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: false, protegidos: [], mergeDoJean: true })
  assert.ok(r.ok)
  g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-q', '--allow-empty', '-m', 'à frente da base'], pasta)
  const naBase = spawnSync('git', ['push', '-q', 'origin', 'HEAD:refs/heads/6.6.0'], { cwd: pasta, encoding: 'utf8' })
  assert.notEqual(naBase.status, 0)
  assert.match(naBase.stderr, /merge na base deste repositório é do Jean, por PR/)
})

// 17/11 (REIN, Ctrl-e acha o C7): a entrada de "escrita só em" pode ser um arquivo; e a regra salva vai para a sessão que está rodando.
test('escrita só em com um ARQUIVO: o commit dele passa, o do vizinho não; e a lista com a regra nova vai para a sessão do projeto', async () => {
  const { raiz, pasta } = await projetoComCore()
  const sessoes = join(raiz, 'mikoshi-ponte', 'sessoes')
  mkdirSync(sessoes, { recursive: true })
  const antes = Date.now()
  const r = await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: false, protegidos: [], escritaSoEm: ['api/v1', 'includes/classes/utilitarios/EmbutidoC7.php'] })
  assert.ok(r.ok)
  assert.deepEqual(estadoGit(raiz, 'rein').repositorios[0]!.escritaSoEm, ['api/v1', 'includes/classes/utilitarios/EmbutidoC7.php'])

  const ident = ['-c', 'user.name=x', '-c', 'user.email=x@x']
  g(['checkout', '-q', '-b', 'feat/c7-por-base'], pasta)
  mkdirSync(join(pasta, 'includes', 'classes', 'utilitarios'), { recursive: true })
  writeFileSync(join(pasta, 'includes', 'classes', 'utilitarios', 'EmbutidoC7.php'), '<?php // liberado\n')
  writeFileSync(join(pasta, 'includes', 'classes', 'utilitarios', 'Outro.php'), '<?php // vizinho\n')
  g(['add', 'includes/classes/utilitarios/Outro.php'], pasta)
  const vizinho = spawnSync('git', [...ident, 'commit', '-q', '-m', 'vizinho'], { cwd: pasta, encoding: 'utf8' })
  assert.notEqual(vizinho.status, 0, 'o arquivo vizinho, fora da lista, tem de ser recusado')
  g(['reset', '-q', 'HEAD', 'includes/classes/utilitarios/Outro.php'], pasta)
  g(['add', 'includes/classes/utilitarios/EmbutidoC7.php'], pasta)
  const liberado = spawnSync('git', [...ident, 'commit', '-q', '-m', 'arquivo da lista'], { cwd: pasta, encoding: 'utf8' })
  assert.equal(liberado.status, 0, liberado.stderr)

  // O arquivo da sessão: a hora e a lista como a Arquiteta a recebe (vazia com um repositório só, como no pedido de abertura).
  const aviso = JSON.parse(readFileSync(join(sessoes, 'arq-rein.repositorios.json'), 'utf8')) as { em: string; repositorios: unknown[] }
  assert.ok(Date.parse(aviso.em) >= antes - 1000, aviso.em)
  assert.ok(Array.isArray(aviso.repositorios))
})

// 20/11: a ponte não abre a atividade se a lista de repositórios da ficha passar dos tetos dela (`validarRepositorios`).
// A ficha recusa ao salvar, com a contagem e o teto, e no teto exato passa.
test('a ficha trava os tetos da ponte: números copiados, escrita só em e protegidos recusam acima e passam no limite', async () => {
  assert.deepEqual(LIMITES_DA_FICHA, { repositorios: 20, protegidos: 50, escritaSoEm: 200, caminho: 300, nome: 60 }, 'mudou na ponte? mude aqui junto')
  const { raiz } = await projetoComCore()
  const regras = (extra: Record<string, unknown>) => salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'Core', somenteLeitura: false, ...extra })

  const muitosEscrita = Array.from({ length: 201 }, (_, i) => `api/v1/p${i}`)
  const e201 = await regras({ protegidos: [], escritaSoEm: muitosEscrita })
  assert.equal(!e201.ok && e201.codigo, 'escrita-so-em-demais')
  assert.equal(!e201.ok && e201.mensagem, "201 caminhos em 'escrita só em'; o teto é 200.")
  assert.ok((await regras({ protegidos: [], escritaSoEm: muitosEscrita.slice(0, 200) })).ok, '200 passa')
  assert.equal(estadoGit(raiz, 'rein').repositorios[0]!.escritaSoEm?.length, 200)

  const muitosProtegidos = Array.from({ length: 51 }, (_, i) => `segredos/s${i}.php`)
  const p51 = await regras({ protegidos: muitosProtegidos, escritaSoEm: [] })
  assert.equal(!p51.ok && p51.codigo, 'protegidos-demais')
  assert.equal(!p51.ok && p51.mensagem, '51 arquivos em "protegidos"; o teto é 50.')
  assert.ok((await regras({ protegidos: muitosProtegidos.slice(0, 50), escritaSoEm: [] })).ok, '50 passa')

  // Uma ficha válida de hoje (poucas regras) continua salvando.
  assert.ok((await regras({ protegidos: ['app/config/config.php'], escritaSoEm: ['api/v1'], mergeDoJean: true })).ok)
})

test('a ficha recusa o 21º repositório e a base que a ponte recusaria; com 20 no total, passa', async () => {
  const raiz = raizTemporaria()
  const bare = origem()
  const gh: ClienteGitHub = {
    usuario: async (t) => (t === TOKEN ? { login: 'jeanprocha', venceEm: null } : null),
    repositorios: async () => [],
    urlDeClone: () => bare
  }
  criarProjeto(raiz, { nome: 'Rein' })
  await salvarGit(raiz, 'rein', { token: TOKEN, identidade: { nome: 'Jean Pierre Rocha', email: 'jeanprocha89@gmail.com' } }, gh)
  const ficha = (n: number) =>
    gravarPoliticaDaTela(raiz, 'rein', 'Rein', (pol) => ({
      ...pol,
      git: { ...((pol.git ?? {}) as object), repositorios: Array.from({ length: n }, (_, i) => ({ url: `https://x/r${i}.git`, pasta: join(raiz, 'projetos', 'rein', `r${i}`) })) }
    }))
  ficha(20)
  const r21 = await clonar(raiz, 'rein', { dono: 'rein', nome: 'Novo' }, gh)
  assert.equal(!r21.ok && r21.codigo, 'repositorios-demais')
  assert.match(!r21.ok ? r21.mensagem : '', /21 repositórios no projeto; o teto é 20/)
  ficha(19)
  assert.ok((await clonar(raiz, 'rein', { dono: 'rein', nome: 'Novo' }, gh)).ok, 'o 20º passa')
  await esperarClones()
  const nome = await clonar(raiz, 'rein', { dono: 'rein', nome: 'a'.repeat(61) }, gh)
  assert.ok(!nome.ok, 'nome acima de 60 caracteres: a ponte recusaria')
  const base = await salvarBranchBase(raiz, 'rein', { repositorio: 'Novo', branchBase: '-main' })
  assert.equal(!base.ok && base.codigo, 'branch-invalida')
})
