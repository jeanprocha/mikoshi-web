import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { ClienteGitHub } from '../servidor/github.ts'
import { clonar, criarProjeto, esperarClones, salvarGit } from '../servidor/gitprojeto.ts'
import { despachar, estadoOnboarding, iaDoProjeto, lerFila, pedidoDeOnboarding } from '../servidor/onboarding.ts'
import { abrirAtividade, lerProjetos } from '../servidor/projetos.ts'
import { raizTemporaria } from './apoio.ts'

const TOKEN = 'ghp_' + 'a'.repeat(36)

/** Um projeto criado pela tela, com um repositório de verdade clonado de um bare local. */
async function projetoComRepo() {
  const raiz = raizTemporaria()
  const fora = mkdtempSync(join(tmpdir(), 'mikoshi-onb-'))
  after(() => rmSync(fora, { recursive: true, force: true }))
  const bare = join(fora, 'app.git')
  const trab = join(fora, 'trab')
  const g = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  g(['init', '-q', '--bare', '-b', 'main', bare])
  g(['init', '-q', '-b', 'main', trab])
  writeFileSync(join(trab, 'README.md'), '# app\n')
  g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'add', '.'], trab)
  g(['-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-q', '-m', 'um'], trab)
  g(['push', '-q', bare, 'HEAD:refs/heads/main'], trab)
  const gh: ClienteGitHub = { usuario: async () => ({ login: 'jeanprocha', venceEm: null }), repositorios: async () => [], urlDeClone: () => bare }
  criarProjeto(raiz, { nome: 'App' })
  await salvarGit(raiz, 'app', { token: TOKEN }, gh)
  assert.ok((await clonar(raiz, 'app', { dono: 'jeanprocha', nome: 'app' }, gh)).ok)
  await esperarClones()
  const repo = join(raiz, 'projetos', 'app', 'app')
  return { raiz, repo }
}

const lancadas: string[] = []
const lancar = async (chave: string) => void lancadas.push(chave)
const pedidoGravado = (raiz: string) => JSON.parse(readFileSync(join(raiz, 'mikoshi-ponte/sessoes/arq-app.pedido.json'), 'utf8'))
const b64 = (t: string) => Buffer.from(t, 'base64').toString('utf8')
/** Uma docs/.IA pronta: o README.md do padrão da REIN e o environment/ da Mikoshi. */
const criarIA = (pasta: string) => {
  mkdirSync(join(pasta, 'environment'), { recursive: true })
  writeFileSync(join(pasta, 'README.md'), '# .IA\n')
  writeFileSync(join(pasta, 'environment', 'ambientes.json'), '{}\n')
}

test('docs/.IA que já existe sem o environment/ ainda pede onboarding; a .IA antiga na raiz ainda vale', async () => {
  const { raiz, repo } = await projetoComRepo()
  criarIA(iaDoProjeto(raiz, 'app'))
  mkdirSync(join(repo, 'docs', '.IA'), { recursive: true })
  writeFileSync(join(repo, 'docs', '.IA', 'README.md'), '# padrão da REIN\n')
  const e = estadoOnboarding(raiz, 'app')
  assert.deepEqual(e.repositorios.map((r) => [r.pronta, r.ambiente]), [[true, false]])
  assert.equal(e.falta, true, 'falta o environment/ da Mikoshi')
  assert.match(pedidoDeOnboarding(raiz, lerProjetos(raiz).find((x) => x.apelido === 'app')!), /docs\/\.IA existe \(não reescreva\), FALTA o environment\//)

  // A .IA antiga (raiz, index.md) de um projeto que ainda não migrou continua valendo.
  rmSync(join(repo, 'docs'), { recursive: true })
  mkdirSync(join(repo, '.IA', 'environment'), { recursive: true })
  writeFileSync(join(repo, '.IA', 'index.md'), '# v3\n')
  writeFileSync(join(repo, '.IA', 'environment', 'ambientes.json'), '{}\n')
  assert.equal(estadoOnboarding(raiz, 'app').falta, false)
  assert.equal(estadoOnboarding(raiz, 'app').repositorios[0]!.ia, join(repo, '.IA'))
})

test('exclude antigo: ".IA/" sem âncora vira "/.IA/", sem duplicar e sem mexer no resto', async () => {
  const { repo } = await projetoComRepo()
  const { garantirExcludeDaIA } = await import('../servidor/gitprojeto.ts')
  const arq = join(repo, '.git/info/exclude')
  writeFileSync(arq, '# do git\n*.local\n# o que é só da Mikoshi nesta máquina não é versionado\n.IA/\ndocs/.IA/environment/\ndocs/.IA/state/\ndocs/.IA/rascunho/\n')
  garantirExcludeDaIA(repo)
  garantirExcludeDaIA(repo)
  const linhas = readFileSync(arq, 'utf8').split('\n')
  assert.deepEqual(linhas, ['# do git', '*.local', '# o que é só da Mikoshi nesta máquina não é versionado', '/.IA/', 'docs/.IA/environment/', 'docs/.IA/state/', 'docs/.IA/rascunho/', ''])
})

test('detecção: projeto novo sem .IA precisa de onboarding; projeto antigo nunca entra', async () => {
  const { raiz, repo } = await projetoComRepo()
  const e = estadoOnboarding(raiz, 'app')
  assert.equal(e.aplica, true)
  assert.equal(e.falta, true)
  assert.deepEqual(e.repositorios.map((r) => r.pronta), [false])
  const exclude = readFileSync(join(repo, '.git/info/exclude'), 'utf8')
  assert.match(exclude, /^docs\/\.IA\/environment\/$/m, 'o environment/ (caminhos da VPS) fica fora do git')
  assert.doesNotMatch(exclude, /^docs\/\.IA\/$/m, 'a docs/.IA em si é versionada')
  assert.match(exclude, /^\/\.IA\/$/m, 'a .IA antiga só na raiz, ancorada')
  assert.doesNotMatch(exclude, /^\.IA\/$/m, 'sem âncora, ".IA/" esconderia a docs/.IA também (REIN, 2026-10-18)')
  // Na prática: um documento novo da docs/.IA aparece no git; o da .IA antiga, na raiz, não.
  mkdirSync(join(repo, 'docs', '.IA', 'decisoes'), { recursive: true })
  writeFileSync(join(repo, 'docs', '.IA', 'decisoes', 'nova.md'), '# nova\n')
  mkdirSync(join(repo, '.IA'), { recursive: true })
  writeFileSync(join(repo, '.IA', 'velha.md'), '# velha\n')
  const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: repo, encoding: 'utf8' })
  assert.match(status, /docs\/\.IA\/decisoes\/nova\.md/, status)
  assert.doesNotMatch(status, /^\?\? \.IA\//m, status)
  rmSync(join(repo, 'docs', '.IA', 'decisoes'), { recursive: true })
  rmSync(join(repo, '.IA'), { recursive: true })

  criarIA(join(repo, 'docs', '.IA'))
  assert.equal(estadoOnboarding(raiz, 'app').falta, true, 'ainda falta a do projeto')
  criarIA(iaDoProjeto(raiz, 'app'))
  assert.equal(estadoOnboarding(raiz, 'app').falta, false)

  assert.equal(estadoOnboarding(raiz, 'laboratorio').aplica, false)
  assert.equal(estadoOnboarding(raiz, 'laboratorio').falta, false)
})

test('primeiro pedido: vai para a fila e o onboarding sobe na frente, sem a mensagem do Jean', async () => {
  const { raiz } = await projetoComRepo()
  const r = await abrirAtividade(raiz, 'app', { pedido: 'Acrescente uma linha no README.' }, async () => false, lancar)
  assert.ok(r.ok && r.onboarding)
  const p = pedidoGravado(raiz)
  assert.match(b64(p.pedidoBase64), /Onboarding do projeto App/)
  assert.match(b64(p.pedidoBase64), /NÃO muda código/)
  assert.match(b64(p.pedidoBase64), /Um pedido do Jean espera numa fila/, 'com pedido na fila, o texto diz que há')
  assert.ok(b64(p.pedidoBase64).includes('Este projeto é pequeno (1 arquivo versionado)'))
  assert.match(b64(p.pedidoBase64), /NO MÁXIMO 3 fases/)
  assert.match(b64(p.pedidoBase64), /Opus só no review final/)
  assert.equal(p.mensagemJeanBase64, undefined, 'o gate não mostra o pedido do Jean como se fosse este')
  const f = lerFila(raiz, 'app')
  assert.deepEqual(f.pedidos.map((x) => x.pedido), ['Acrescente uma linha no README.'])
  assert.ok(f.onboardingEm)
  // A semente: as pastas do esqueleto v3, sem arquivo nenhum, para iniciar_atividade não recusar.
  const { existsSync, readdirSync } = await import('node:fs')
  for (const pastaIA of [iaDoProjeto(raiz, 'app'), join(raiz, 'projetos', 'app', 'app', 'docs', '.IA')]) {
    assert.ok(existsSync(join(pastaIA, 'decisoes')) && existsSync(join(pastaIA, 'environment')), pastaIA)
    assert.equal(existsSync(join(pastaIA, 'README.md')), false)
  }
  assert.match(b64(p.pedidoBase64), /docs\/\.IA\/environment\//, 'o pedido manda criar o environment/ local')
  assert.equal(estadoOnboarding(raiz, 'app').falta, true, 'só pastas não contam como .IA pronta')
  void readdirSync
})

test('despacho: espera a Arquiteta terminar e só então sobe o pedido da fila', async () => {
  const { raiz, repo } = await projetoComRepo()
  await abrirAtividade(raiz, 'app', { pedido: 'Acrescente uma linha no README.' }, async () => false, lancar)

  assert.deepEqual(await despachar(raiz, async () => true, lancar), [], 'Arquiteta ainda rodando')
  writeFileSync(join(raiz, 'mikoshi-ponte/sessoes/arq-app.pergunta.json'), '{"id":"1","tipo":"gate-plano","texto":"ok?"}')
  assert.deepEqual(await despachar(raiz, async () => false, lancar), [], 'com pergunta aberta, espera')
  rmSync(join(raiz, 'mikoshi-ponte/sessoes/arq-app.pergunta.json'))

  // O onboarding escreveu a .IA e terminou.
  criarIA(join(repo, 'docs', '.IA'))
  criarIA(iaDoProjeto(raiz, 'app'))
  assert.deepEqual(await despachar(raiz, async () => false, lancar), ['app: pedido da fila'])
  const p = pedidoGravado(raiz)
  assert.equal(b64(p.pedidoBase64), 'Acrescente uma linha no README.')
  assert.equal(b64(p.mensagemJeanBase64), 'Acrescente uma linha no README.')
  assert.deepEqual(lerFila(raiz, 'app').pedidos, [])
  assert.deepEqual(await despachar(raiz, async () => false, lancar), [], 'fila vazia: nada mais')
})

test('sub-atividade só registrada não trava a fila nem esconde a pergunta solta (REIN, 2026-10-21)', async () => {
  const { raiz, repo } = await projetoComRepo()
  await abrirAtividade(raiz, 'app', { pedido: 'Acrescente uma linha no README.' }, async () => false, lancar)
  criarIA(join(repo, 'docs', '.IA'))
  criarIA(iaDoProjeto(raiz, 'app'))
  // Uma sub-atividade esperando a vez, como as que a Arquiteta registra para depois.
  const sub = join(raiz, 'atividades', 'app-2026-10-21-sub')
  mkdirSync(sub, { recursive: true })
  writeFileSync(join(sub, 'atividade.json'), JSON.stringify({ slug: 'app-2026-10-21-sub', apelido: 'app', titulo: 'Sub', estado: 'registrada', criadaEm: '2026-10-21T00:00:00.000Z', fases: [] }))

  // A pergunta feita antes de abrir a atividade aparece na Visão geral.
  writeFileSync(join(raiz, 'mikoshi-ponte/sessoes/arq-app.pergunta.json'), '{"id":"9","tipo":"pergunta","texto":"qual?"}')
  const { resumirProjetos } = await import('../servidor/projetos.ts')
  const app = (await resumirProjetos(raiz, async () => true)).find((x) => x.apelido === 'app')!
  assert.equal(app.perguntaSolta?.id, '9', 'a registrada não é dona da pergunta')
  rmSync(join(raiz, 'mikoshi-ponte/sessoes/arq-app.pergunta.json'))

  // E o pedido da fila sobe, em vez de esperar para sempre.
  assert.deepEqual(await despachar(raiz, async () => false, lancar), ['app: pedido da fila'])
})

test('despacho: onboarding que terminou sem a .IA bloqueia a fila em vez de repetir', async () => {
  const { raiz } = await projetoComRepo()
  await abrirAtividade(raiz, 'app', { pedido: 'x' }, async () => false, lancar)
  const antes = lancadas.length
  assert.deepEqual(await despachar(raiz, async () => false, lancar), ['app: bloqueado'])
  assert.equal(lancadas.length, antes, 'não subiu nada')
  assert.match(lerFila(raiz, 'app').bloqueio ?? '', /ainda falta a \.IA de: a do projeto, app/)
  assert.deepEqual(await despachar(raiz, async () => false, lancar), [], 'bloqueada fica parada')
})

test('pedido com a .IA pronta vai direto, sem onboarding', async () => {
  const { raiz, repo } = await projetoComRepo()
  criarIA(join(repo, 'docs', '.IA'))
  criarIA(iaDoProjeto(raiz, 'app'))
  const r = await abrirAtividade(raiz, 'app', { pedido: 'direto' }, async () => false, lancar)
  assert.ok(r.ok && !r.onboarding)
  assert.equal(b64(pedidoGravado(raiz).pedidoBase64), 'direto')
  assert.deepEqual(lerFila(raiz, 'app').pedidos, [])
})

test('a rota de abertura avisa a tela quando o pedido foi para a fila do onboarding', async () => {
  const { raiz } = await projetoComRepo()
  const { criarServidor } = await import('../servidor/http.ts')
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => true, checarSessao: async () => false, lancar, despachoMs: 0 })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const porta = (s.address() as { port: number }).port
  const r = await fetch(`http://127.0.0.1:${porta}/api/projetos/app/atividades`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pedido: 'x' }) })
  assert.equal(r.status, 202)
  assert.equal(((await r.json()) as { onboarding: boolean }).onboarding, true)
})

test('onboarding disparado direto não diz que há pedido na fila', async () => {
  const { raiz } = await projetoComRepo()
  const { pedidoDeOnboarding } = await import('../servidor/onboarding.ts')
  const { lerProjetos } = await import('../servidor/projetos.ts')
  const texto = pedidoDeOnboarding(raiz, lerProjetos(raiz).find((p) => p.apelido === 'app')!)
  assert.match(texto, /Não há pedido do Jean esperando/)
  assert.doesNotMatch(texto, /espera numa fila/)
})

test('o botão só manda "refazer" quando a .IA já existe', async () => {
  const { raiz, repo } = await projetoComRepo()
  const { criarServidor } = await import('../servidor/http.ts')
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => true, checarSessao: async () => false, lancar, despachoMs: 0 })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const porta = (s.address() as { port: number }).port
  const botao = () => fetch(`http://127.0.0.1:${porta}/api/projetos/app/onboarding`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ acao: 'refazer' }) })

  assert.equal((await botao()).status, 202)
  assert.doesNotMatch(b64(pedidoGravado(raiz).pedidoBase64), /pediu para refazer/, '.IA faltando: é o primeiro onboarding')

  criarIA(join(repo, 'docs', '.IA'))
  criarIA(iaDoProjeto(raiz, 'app'))
  assert.equal((await botao()).status, 202)
  assert.match(b64(pedidoGravado(raiz).pedidoBase64), /pediu para refazer/, '.IA pronta: é revisão')
})

test('testes de navegador: detecta Playwright e Cypress por arquivo', async () => {
  const { testesDeNavegador } = await import('../servidor/onboarding.ts')
  const { mkdtempSync } = await import('node:fs')
  const nova = () => {
    const d = mkdtempSync(join(tmpdir(), 'mikoshi-nav-'))
    after(() => rmSync(d, { recursive: true, force: true }))
    return d
  }
  const a = nova()
  writeFileSync(join(a, 'package.json'), JSON.stringify({ devDependencies: { '@playwright/test': '^1.50.0' }, scripts: { 'test:e2e': 'playwright test', test: 'vitest run' } }))
  assert.deepEqual(testesDeNavegador(a), { ferramenta: 'Playwright', onde: 'package.json', script: 'test:e2e' })
  const b = nova()
  writeFileSync(join(b, 'playwright.config.ts'), 'export default {}\n')
  assert.deepEqual(testesDeNavegador(b), { ferramenta: 'Playwright', onde: 'playwright.config.ts', script: null })
  const c = nova()
  writeFileSync(join(c, 'package.json'), JSON.stringify({ devDependencies: { cypress: '^13' }, scripts: { e2e: 'cypress run' } }))
  assert.deepEqual(testesDeNavegador(c), { ferramenta: 'Cypress', onde: 'package.json', script: 'e2e' })
  const d = nova()
  writeFileSync(join(d, 'package.json'), JSON.stringify({ devDependencies: { vitest: '^2' } }))
  assert.equal(testesDeNavegador(d), null)
})

test('o pedido de onboarding manda rodar e registrar os testes de navegador só quando existem', async () => {
  const { raiz, repo } = await projetoComRepo()
  const { pedidoDeOnboarding } = await import('../servidor/onboarding.ts')
  const { lerProjetos } = await import('../servidor/projetos.ts')
  const projeto = () => lerProjetos(raiz).find((p) => p.apelido === 'app')!
  const sem = pedidoDeOnboarding(raiz, projeto())
  assert.doesNotMatch(sem, /Testes de navegador/)
  assert.match(sem, /\n5\. Ao concluir/)

  writeFileSync(join(repo, 'package.json'), JSON.stringify({ devDependencies: { '@playwright/test': '^1.50.0' }, scripts: { 'test:e2e': 'playwright test' } }))
  const com = pedidoDeOnboarding(raiz, projeto())
  assert.match(com, /5\. Testes de navegador\. `app` tem Playwright \(package\.json, script `npm run test:e2e`\)/)
  assert.match(com, /npx playwright test --reporter=line/)
  assert.match(com, /registre o comando EXATO em `comandosDeTeste`/)
  assert.match(com, /NÃO registre/)
  assert.match(com, /\n6\. Ao concluir/)
  assert.equal(estadoOnboarding(raiz, 'app').repositorios[0]!.navegador?.ferramenta, 'Playwright')
})

test('repositório com escrita só numa pasta (o Ctrl-e em api/v1) é referência para o onboarding: não pede .IA', async () => {
  const { raiz, repo } = await projetoComRepo()
  criarIA(iaDoProjeto(raiz, 'app'))
  assert.equal(estadoOnboarding(raiz, 'app').falta, true, 'repositório comum sem .IA pede onboarding')
  const { salvarRegrasRepositorio } = await import('../servidor/protecao.ts')
  assert.ok((await salvarRegrasRepositorio(raiz, 'app', { repositorio: 'app', somenteLeitura: false, protegidos: [], escritaSoEm: ['api/v1'], mergeDoJean: true })).ok)
  const e = estadoOnboarding(raiz, 'app')
  assert.equal(e.falta, false, 'com escrita só em api/v1, o repositório é de outra equipe: sem .IA nossa')
  assert.match(pedidoDeOnboarding(raiz, lerProjetos(raiz).find((x) => x.apelido === 'app')!), /SÓ LEITURA, só referência/)
  void repo
})

test('projeto pronto só com o CLAUDE.md na raiz (padrão das duas bases): a .IA da raiz pode ter só environment/ e state/', async () => {
  const { raiz, repo } = await projetoComRepo()
  criarIA(join(repo, 'docs', '.IA'))
  // A semente do onboarding planta só pastas na .IA do projeto: sem README, ela não conta como pronta...
  mkdirSync(join(iaDoProjeto(raiz, 'app'), 'environment'), { recursive: true })
  mkdirSync(join(iaDoProjeto(raiz, 'app'), 'state'), { recursive: true })
  const antes = estadoOnboarding(raiz, 'app')
  assert.equal(antes.projeto.pronta, false)
  assert.equal(antes.falta, true)
  // ...mas o CLAUDE.md na raiz do projeto, que é o que o padrão novo manda ter, sim.
  writeFileSync(join(raiz, 'projetos', 'app', 'CLAUDE.md'), '# App\n')
  const depois = estadoOnboarding(raiz, 'app')
  assert.equal(depois.projeto.pronta, true)
  assert.equal(depois.falta, false)
  // O antigo continua valendo (README.md ou index.md na .IA).
  rmSync(join(raiz, 'projetos', 'app', 'CLAUDE.md'))
  criarIA(iaDoProjeto(raiz, 'app'))
  assert.equal(estadoOnboarding(raiz, 'app').projeto.pronta, true)
  // E o projeto que não é da tela nunca entra, com ou sem CLAUDE.md.
  assert.equal(estadoOnboarding(raiz, 'laboratorio').falta, false)
})

test('pedido de onboarding segue as duas bases: sem REGRAS-NEGOCIO na .IA, CLAUDE.md no projeto, base da verdade não é escrita aqui', async () => {
  const { raiz } = await projetoComRepo()
  const projeto = () => lerProjetos(raiz).find((x) => x.apelido === 'app')!
  const texto = pedidoDeOnboarding(raiz, projeto())
  assert.match(texto, /BASE DA VERDADE .*esta atividade NÃO a escreve/)
  assert.match(texto, /NADA gerado do zero/)
  assert.match(texto, /docs\/\.IA\/\` com \`README\.md\`.*\`ARMADILHAS\.md\`.*\`decisoes\/\`/)
  assert.match(texto, /não crie REGRAS-NEGOCIO\.md/)
  assert.doesNotMatch(texto, /\`REGRAS-NEGOCIO\.md\` \(as regras do domínio/, 'o texto velho pedia as regras de negócio na .IA')
  assert.ok(texto.includes(`O PROJETO (a pasta \`${join(raiz, 'projetos', 'app')}/\``), 'diz onde mora o CLAUDE.md do projeto')
  assert.match(texto, /tem só o `CLAUDE\.md` na raiz, pelo molde do §9 \(até 80 linhas/)
  assert.match(texto, /Não crie README, REGRAS-NEGOCIO nem ARMADILHAS ali/)
  assert.doesNotMatch(texto, /A \.IA DO PROJETO mora em/)
  // Com o CLAUDE.md do projeto já escrito, o pedido manda acrescentar, não refazer.
  writeFileSync(join(raiz, 'projetos', 'app', 'CLAUDE.md'), '# App\n')
  assert.match(pedidoDeOnboarding(raiz, projeto()), /O projeto JÁ TEM documentação .*não reescreva/)
})
