import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { after, test } from 'node:test'
import type { ClienteGitHub } from '../servidor/github.ts'
import { apelidoDe, criarProjeto, esperarClones, estadoGit, salvarGit } from '../servidor/gitprojeto.ts'
import { criarServidor } from '../servidor/http.ts'
import { lerProjetos } from '../servidor/projetos.ts'
import { raizTemporaria } from './apoio.ts'

const TOKEN = 'ghp_' + 'a'.repeat(36)

/** Um GitHub falso: aceita só TOKEN, e o "clone" aponta para um repositório local. */
function githubFalso(origem = ''): ClienteGitHub {
  return {
    usuario: async (t) => (t === TOKEN ? { login: 'jeanprocha', venceEm: null } : null),
    repositorios: async () => [{ dono: 'jeanprocha', nome: 'app', privado: true, url: 'https://github.com/jeanprocha/app', atualizadoEm: '2026-10-16T00:00:00Z' }],
    urlDeClone: () => origem
  }
}

const ficha = (raiz: string, a: string) => readFileSync(join(raiz, 'acessos', a, 'ACESSOS.md'), 'utf8')
const politica = (raiz: string, a: string) => JSON.parse(/```json\s*\n([\s\S]*?)\n```/.exec(ficha(raiz, a))![1]!)

test('criar projeto: só o nome; o apelido sai dele e não repete', () => {
  const raiz = raizTemporaria()
  assert.equal(apelidoDe('Ctrl-e 2: Campo'), 'ctrl-e-2-campo')
  const r = criarProjeto(raiz, { nome: 'Loja da Ana' })
  assert.ok(r.ok)
  assert.equal(r.ok && r.projeto.apelido, 'loja-da-ana')
  assert.ok(existsSync(join(raiz, 'projetos', 'loja-da-ana')))
  assert.equal(lerProjetos(raiz).find((p) => p.apelido === 'loja-da-ana')?.nome, 'Loja da Ana')
  const de_novo = criarProjeto(raiz, { nome: 'Loja da Ana' })
  assert.equal(de_novo.ok && de_novo.projeto.apelido, 'loja-da-ana-2')
  assert.equal(criarProjeto(raiz, { nome: '   ' }).ok, false)
  assert.equal(criarProjeto(raiz, { nome: '!!!' }).ok, false)
})

test('conectar o GitHub: testa o token, grava na conta do projeto e cria a ficha com o nível padrão', async () => {
  const raiz = raizTemporaria()
  const r = criarProjeto(raiz, { nome: 'Loja' })
  assert.ok(r.ok)
  assert.equal((await salvarGit(raiz, 'loja', { token: 'ghp_' + 'b'.repeat(36) }, githubFalso())).ok, false, 'token que o GitHub recusa')
  assert.equal((await salvarGit(raiz, 'loja', { token: 'isto não é token' }, githubFalso())).ok, false)
  assert.equal(existsSync(join(raiz, 'acessos/_contas/web-loja.env')), false, 'nada gravado na recusa')

  assert.deepEqual(await salvarGit(raiz, 'loja', { token: TOKEN }, githubFalso()), { ok: true })
  assert.match(readFileSync(join(raiz, 'acessos/_contas/web-loja.env'), 'utf8'), /^GITHUB_PAT=ghp_a+\n$/)
  const p = politica(raiz, 'loja')
  assert.equal(p.conta, 'web-loja')
  assert.equal(p.git.usuario, 'jeanprocha')
  assert.equal(p.git.nivel, 'branch-da-atividade')
  assert.equal(p.deploy, 'jean')
  const e = estadoGit(raiz, 'loja')
  assert.equal(e.conectado, true)
  assert.equal(e.usuario, 'jeanprocha')
  assert.ok(!JSON.stringify(e).includes(TOKEN), 'o token não sai no estado')
})

test('níveis viram a política que a ponte já entende; "só local" ainda recusa', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Loja' })
  const gh = githubFalso()
  await salvarGit(raiz, 'loja', { nivel: 'abre-pr' }, gh)
  assert.deepEqual([politica(raiz, 'loja').integracoes.github.nivel, politica(raiz, 'loja').deploy], ['total', 'jean'])
  await salvarGit(raiz, 'loja', { nivel: 'merge-autonomo' }, gh)
  assert.deepEqual([politica(raiz, 'loja').integracoes.github.nivel, politica(raiz, 'loja').deploy], ['total', 'autonomo'])
  await salvarGit(raiz, 'loja', { nivel: 'branch-da-atividade' }, gh)
  assert.deepEqual([politica(raiz, 'loja').integracoes.github.nivel, politica(raiz, 'loja').deploy], ['leitura', 'jean'])
  const local = await salvarGit(raiz, 'loja', { nivel: 'so-local' }, gh)
  assert.equal(!local.ok && local.codigo, 'nivel-indisponivel')
  assert.equal(estadoGit(raiz, 'loja').nivel, 'branch-da-atividade')
})

test('a ficha escrita à mão com outra conta fica só para ler; o documento da ficha se mantém', async () => {
  const raiz = raizTemporaria()
  // laboratorio, nas fixtures, tem ficha à mão apontando a conta "pessoal".
  const r = await salvarGit(raiz, 'laboratorio', { nivel: 'abre-pr' }, githubFalso())
  assert.equal(!r.ok && r.codigo, 'ficha-manual')
  assert.equal(estadoGit(raiz, 'laboratorio').gerenciavel, false)
  assert.equal(estadoGit(raiz, 'laboratorio').nivel, 'branch-da-atividade', 'github "leitura" e deploy "jean"')

  criarProjeto(raiz, { nome: 'Loja' })
  await salvarGit(raiz, 'loja', { token: TOKEN }, githubFalso())
  writeFileSync(join(raiz, 'acessos/loja/ACESSOS.md'), ficha(raiz, 'loja') + '\n## Banco\n\nPostgres na Railway.\n')
  await salvarGit(raiz, 'loja', { identidade: { nome: 'Jean', email: 'jean@example.com' } }, githubFalso())
  assert.match(ficha(raiz, 'loja'), /## Banco\n\nPostgres na Railway\./, 'o resto do documento não some')
  assert.deepEqual(politica(raiz, 'loja').git.identidade, { nome: 'Jean', email: 'jean@example.com' })
  assert.equal((await salvarGit(raiz, 'loja', { identidade: { nome: 'Jean', email: 'sem-arroba' } }, githubFalso())).ok, false)
})

test('clonar: o repositório vem com o helper do projeto na frente e a identidade, e vira a pasta do projeto', async () => {
  const raiz = raizTemporaria()
  // Um "GitHub" local: repositório bare com um commit.
  const fora = mkdtempSync(join(tmpdir(), 'mikoshi-origem-'))
  after(() => rmSync(fora, { recursive: true, force: true }))
  const bare = join(fora, 'app.git')
  const trabalho = join(fora, 'trabalho')
  const g = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  g(['init', '-q', '--bare', '-b', 'main', bare])
  g(['init', '-q', trabalho])
  writeFileSync(join(trabalho, 'README.md'), '# app\n')
  g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'add', '.'], trabalho)
  g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-q', '-m', 'primeiro'], trabalho)
  g(['push', '-q', bare, 'HEAD:refs/heads/main'], trabalho)

  criarProjeto(raiz, { nome: 'App' })
  const gh = githubFalso(bare)
  await salvarGit(raiz, 'app', { token: TOKEN, identidade: { nome: 'Jean', email: 'jean@example.com' } }, gh)

  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => true, github: gh })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const repos = (await (await fetch(`${base}/api/projetos/app/github/repositorios`)).json()) as { nome: string }[]
  assert.equal(repos[0]!.nome, 'app')
  const r = await fetch(`${base}/api/projetos/app/repositorios`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dono: 'jeanprocha', nome: 'app' }) })
  assert.equal(r.status, 202)
  await esperarClones()

  const pasta = join(raiz, 'projetos', 'app', 'app')
  assert.ok(existsSync(join(pasta, 'README.md')))
  const helpers = execFileSync('git', ['config', '--local', '--get-all', 'credential.helper'], { cwd: pasta }).toString().split('\n').filter((_, i, a) => i < a.length - 1)
  assert.deepEqual(helpers, ['', `${join(raiz, 'acessos', 'bin', 'git-credencial-conta.sh')} web-app`])
  assert.equal(execFileSync('git', ['config', '--local', 'user.email'], { cwd: pasta }).toString().trim(), 'jean@example.com')
  assert.equal(lerProjetos(raiz).find((p) => p.apelido === 'app')?.pasta, pasta, 'com um repositório só, ele é a pasta onde a Arquiteta trabalha')
  const e = estadoGit(raiz, 'app')
  assert.deepEqual(e.repositorios.map((x) => [x.estado, x.branchBase]), [['pronto', 'main']], 'a base começa na branch padrão do remoto')
  const de_novo = await fetch(`${base}/api/projetos/app/repositorios`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dono: 'jeanprocha', nome: 'app' }) })
  assert.equal(de_novo.status, 409)
})

test('as escritas da configuração passam pela trava', async () => {
  const raiz = raizTemporaria()
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, github: githubFalso() })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const post = (u: string, corpo: unknown) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  assert.equal((await post('/api/projetos', { nome: 'X' })).status, 401)
  assert.equal((await post('/api/projetos/sandbox/git', { token: TOKEN })).status, 401)
  assert.equal((await post('/api/projetos/sandbox/repositorios', { dono: 'a', nome: 'b' })).status, 401)
  assert.equal((await fetch(`${base}/api/projetos/sandbox/github/repositorios`)).status, 401)
  assert.equal(existsSync(join(raiz, 'projetos', 'x')), false)
  assert.equal(existsSync(join(raiz, 'acessos/_contas/sandbox.env')), false)
})

test('a conta do projeto nunca é uma conta feita à mão: o caso do projeto "Pessoal"', async () => {
  const raiz = raizTemporaria()
  // A conta compartilhada, feita à mão, com o token de outros projetos.
  const pessoal = join(raiz, 'acessos/_contas/pessoal.env')
  const antes = readFileSync(pessoal, 'utf8')
  const r = criarProjeto(raiz, { nome: 'Pessoal' })
  assert.equal(r.ok && r.projeto.apelido, 'pessoal')
  assert.deepEqual(await salvarGit(raiz, 'pessoal', { token: TOKEN }, githubFalso()), { ok: true })
  assert.equal(readFileSync(pessoal, 'utf8'), antes, 'a conta pessoal não muda')
  assert.match(readFileSync(join(raiz, 'acessos/_contas/web-pessoal.env'), 'utf8'), /^GITHUB_PAT=ghp_a+\n$/)
  assert.equal(politica(raiz, 'pessoal').conta, 'web-pessoal')

  // Uma conta web-<apelido> que a tela não criou também não é tocada.
  criarProjeto(raiz, { nome: 'Outro' })
  writeFileSync(join(raiz, 'acessos/_contas/web-outro.env'), 'GITHUB_PAT=de-outra-origem\n')
  const alheia = await salvarGit(raiz, 'outro', { token: TOKEN }, githubFalso())
  assert.equal(!alheia.ok && alheia.codigo, 'conta-alheia')
  assert.equal(readFileSync(join(raiz, 'acessos/_contas/web-outro.env'), 'utf8'), 'GITHUB_PAT=de-outra-origem\n')
  assert.equal(existsSync(join(raiz, 'acessos/outro/ACESSOS.md')), false)

  // Nomes reservados ganham outro apelido.
  const bin = criarProjeto(raiz, { nome: 'bin' })
  assert.equal(bin.ok && bin.projeto.apelido, 'bin-2')
})

test('sem repositório principal: dois repositórios, a base de cada um e a atividade com a lista de repositórios', async () => {
  const raiz = raizTemporaria()
  const fora = mkdtempSync(join(tmpdir(), 'mikoshi-varios-'))
  after(() => rmSync(fora, { recursive: true, force: true }))
  const g = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  const bare = (nome: string) => {
    const b = join(fora, `${nome}.git`)
    const t = join(fora, `${nome}-t`)
    g(['init', '-q', '--bare', '-b', 'main', b])
    g(['init', '-q', '-b', 'main', t])
    writeFileSync(join(t, 'README.md'), `# ${nome}
`)
    g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'add', '.'], t)
    g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-q', '-m', 'um'], t)
    g(['push', '-q', b, 'HEAD:refs/heads/main', 'HEAD:refs/heads/develop'], t)
    return b
  }
  const origens: Record<string, string> = { api: bare('api'), web: bare('web') }
  const gh: ClienteGitHub = { usuario: async () => ({ login: 'jeanprocha', venceEm: null }), repositorios: async () => [], urlDeClone: (_d, n) => origens[n]! }
  criarProjeto(raiz, { nome: 'Rein' })
  await salvarGit(raiz, 'rein', { token: TOKEN }, gh)
  const { clonar, branchesDoRepositorio, salvarBranchBase } = await import('../servidor/gitprojeto.ts')
  assert.ok((await clonar(raiz, 'rein', { dono: 'x', nome: 'api' }, gh)).ok)
  await esperarClones()
  assert.equal(lerProjetos(raiz).find((p) => p.apelido === 'rein')?.pasta, join(raiz, 'projetos', 'rein', 'api'), 'um só: a pasta é ele')
  assert.ok((await clonar(raiz, 'rein', { dono: 'x', nome: 'web' }, gh)).ok)
  await esperarClones()
  assert.equal(lerProjetos(raiz).find((p) => p.apelido === 'rein')?.pasta, join(raiz, 'projetos', 'rein'), 'vários: a pasta do projeto, acima deles')

  const b = await branchesDoRepositorio(raiz, 'rein', 'api')
  assert.ok(b.ok)
  assert.deepEqual(b.ok && b.branches, ['develop', 'main'])
  // Com ambientes.json escrito pelo onboarding, a base vai para todos os ambientes dele.
  mkdirSync(join(raiz, 'projetos/rein/api/.IA/environment'), { recursive: true })
  writeFileSync(join(raiz, 'projetos/rein/api/.IA/environment/ambientes.json'), JSON.stringify({ hml: { host: 'x', pasta: 'y', branchBase: 'main' }, prod: { host: 'x', pasta: 'y', branchBase: 'main' } }))
  assert.deepEqual(await salvarBranchBase(raiz, 'rein', { repositorio: 'api', branchBase: 'develop' }), { ok: true, ambientesAtualizados: 2 })
  const amb = JSON.parse(readFileSync(join(raiz, 'projetos/rein/api/.IA/environment/ambientes.json'), 'utf8'))
  assert.deepEqual([amb.hml.branchBase, amb.prod.branchBase], ['develop', 'develop'])
  assert.deepEqual(estadoGit(raiz, 'rein').repositorios.map((r) => [basename(r.pasta), r.branchBase]), [['api', 'develop'], ['web', 'main']])
  const inexistente = await salvarBranchBase(raiz, 'rein', { repositorio: 'api', branchBase: 'release' })
  assert.equal(!inexistente.ok && inexistente.codigo, 'branch-inexistente')

  // Com a .IA pronta, a atividade comum abre e leva a lista de repositórios à Arquiteta.
  for (const p of ['projetos/rein/docs/.IA', 'projetos/rein/api/docs/.IA', 'projetos/rein/web/docs/.IA']) {
    mkdirSync(join(raiz, p, 'environment'), { recursive: true })
    writeFileSync(join(raiz, p, 'README.md'), '# .IA\n')
    writeFileSync(join(raiz, p, 'environment', 'ambientes.json'), '{}\n')
  }
  const { salvarRegrasRepositorio } = await import('../servidor/protecao.ts')
  assert.ok((await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'web', somenteLeitura: true, protegidos: [] })).ok)
  const { abrirAtividade, chaveDe } = await import('../servidor/projetos.ts')
  const { caminhos } = await import('../servidor/config.ts')
  const lancados: string[] = []
  const r = await abrirAtividade(raiz, 'rein', { pedido: 'x' }, async () => false, async (chave) => void lancados.push(chave))
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(lancados, [chaveDe('rein')])
  const pedido = JSON.parse(readFileSync(join(caminhos(raiz).sessoes, `${chaveDe('rein')}.pedido.json`), 'utf8'))
  assert.equal(pedido.projeto.pasta, join(raiz, 'projetos', 'rein'))
  assert.deepEqual(pedido.projeto.repositorios, [
    { nome: 'api', pasta: join(raiz, 'projetos', 'rein', 'api'), branchBase: 'develop' },
    { nome: 'web', pasta: join(raiz, 'projetos', 'rein', 'web'), branchBase: 'main', somenteLeitura: true }
  ])

  // `baseDaVerdade` é escrito à mão na ficha: chega à Arquiteta só no repositório que o tem, e regravar as regras da tela não o perde.
  const { gravarPoliticaDaTela, repositoriosDaArquiteta } = await import('../servidor/gitprojeto.ts')
  gravarPoliticaDaTela(raiz, 'rein', 'rein', (pol) => {
    const git = (pol.git ?? {}) as { repositorios?: Array<{ pasta: string }> }
    return { ...pol, git: { ...git, repositorios: (git.repositorios ?? []).map((x) => (basename(x.pasta) === 'api' ? { ...x, baseDaVerdade: true } : x)) } }
  })
  assert.deepEqual(repositoriosDaArquiteta(raiz, 'rein'), [
    { nome: 'api', pasta: join(raiz, 'projetos', 'rein', 'api'), branchBase: 'develop', baseDaVerdade: true },
    { nome: 'web', pasta: join(raiz, 'projetos', 'rein', 'web'), branchBase: 'main', somenteLeitura: true }
  ])
  assert.ok((await salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'api', somenteLeitura: false, protegidos: [] })).ok)
  assert.equal(repositoriosDaArquiteta(raiz, 'rein').find((x) => x.nome === 'api')?.baseDaVerdade, true, 'a regravação das regras mantém o campo')

  // 19/12 (task 22577): `baseAndaSozinha` liga na ponte o merge commit quando a base do repositório recebe commits de fora (a 6.6.1 do Core).
  const regras = (extra: Record<string, unknown>) => salvarRegrasRepositorio(raiz, 'rein', { repositorio: 'api', somenteLeitura: false, protegidos: [], ...extra })
  const daFicha = () => estadoGit(raiz, 'rein').repositorios.find((x) => basename(x.pasta) === 'api')!
  const daArquiteta = () => repositoriosDaArquiteta(raiz, 'rein').find((x) => x.nome === 'api')!
  const naPolitica = () => (politica(raiz, 'rein').git.repositorios as Array<{ pasta: string; baseAndaSozinha?: boolean }>).find((x) => basename(x.pasta) === 'api')!
  const ganchos = join(raiz, 'projetos', 'rein', 'api', '.git', 'hooks')
  assert.ok((await regras({ baseAndaSozinha: true })).ok)
  assert.equal(daFicha().baseAndaSozinha, true, 'a leitura (estadoGit, de onde o conector lê) traz o campo')
  assert.equal(naPolitica().baseAndaSozinha, true, 'e a ficha o guarda')
  assert.equal(daArquiteta().baseAndaSozinha, true, 'e ele chega à Arquiteta')
  assert.equal(daArquiteta().baseDaVerdade, true, 'sem tirar o que já estava')
  assert.ok(!existsSync(join(ganchos, 'pre-push')) && !existsSync(join(ganchos, 'pre-commit')), 'o campo sozinho não instala gancho nenhum')
  // A tela de hoje salva o objeto sem o campo: ele tem de sobreviver (ao contrário de `mergeDoJean`, que ausente desliga).
  assert.ok((await regras({})).ok)
  assert.equal(daArquiteta().baseAndaSozinha, true, 'salvar outra regra sem mandar o campo o mantém')
  assert.equal(naPolitica().baseAndaSozinha, true)
  // `false` apaga o campo da ficha (ela não acumula `false`) e da lista da Arquiteta.
  assert.ok((await regras({ baseAndaSozinha: false })).ok)
  assert.equal(naPolitica().baseAndaSozinha, undefined)
  assert.ok(!ficha(raiz, 'rein').includes('baseAndaSozinha'), 'nem o nome do campo fica na ficha')
  assert.ok(!('baseAndaSozinha' in daArquiteta()) && daFicha().baseAndaSozinha === undefined)
  // As recusas: nada é gravado.
  const comLeitura = await regras({ somenteLeitura: true, baseAndaSozinha: true })
  assert.equal(!comLeitura.ok && comLeitura.codigo, 'regra-invalida')
  const comPr = await regras({ mergeDoJean: true, baseAndaSozinha: true })
  assert.equal(!comPr.ok && comPr.codigo, 'regra-invalida')
  assert.match(!comPr.ok ? comPr.mensagem : '', /merge do Jean sem pastas de escrita/)
  const naoBooleano = await regras({ baseAndaSozinha: 'sim' })
  assert.equal(!naoBooleano.ok && naoBooleano.codigo, 'regra-invalida')
  assert.ok(!ficha(raiz, 'rein').includes('baseAndaSozinha') && daFicha().somenteLeitura !== true && !daFicha().mergeDoJean, 'nenhuma das recusas gravou nada')
  // Com pasta de escrita o merge é da plataforma e a marca vale.
  assert.ok((await regras({ mergeDoJean: true, escritaSoEm: ['api/v1'], baseAndaSozinha: true })).ok)
  assert.equal(daArquiteta().baseAndaSozinha, true)
  // Ficha que passaria a só leitura com a marca que já tinha: a marca cai, e a nota diz (a ponte recusaria a lista inteira).
  const viraLeitura = await regras({ somenteLeitura: true })
  assert.ok(viraLeitura.ok && viraLeitura.notas.some((n) => n.includes('base anda sozinha')))
  assert.ok(!ficha(raiz, 'rein').includes('baseAndaSozinha'))
  // O conector manda o estado inteiro, com o `true` que já estava: o mesmo caminho, sem recusa (a recusa é só de quem LIGA).
  assert.ok((await regras({ baseAndaSozinha: true })).ok)
  const doConector = await regras({ somenteLeitura: true, baseAndaSozinha: true })
  assert.ok(doConector.ok && doConector.notas.some((n) => n.includes('base anda sozinha')))
  assert.ok(!ficha(raiz, 'rein').includes('baseAndaSozinha'))
})
