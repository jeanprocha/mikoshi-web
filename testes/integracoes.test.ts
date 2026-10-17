import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { lerConfiguracao } from '../servidor/configuracao.ts'
import { criarProjeto } from '../servidor/gitprojeto.ts'
import { criarServidor } from '../servidor/http.ts'
import { type Clientes, estadoIntegracoes, projetosDoServico, salvarIntegracao } from '../servidor/integracoes.ts'
import { raizTemporaria } from './apoio.ts'

const VERCEL = 'v'.repeat(24)
const RAILWAY = '1234abcd-'.repeat(4)

const falsos: Clientes = {
  vercel: { testar: async (t) => (t === VERCEL ? { usuario: 'jeanprocha' } : null), projetos: async () => ['site', 'painel'] },
  railway: { testar: async (t) => (t === RAILWAY ? { usuario: 'jean@example.com' } : null), projetos: async () => ['api'] }
}

const ficha = (raiz: string, apelido: string) => {
  const doc = readFileSync(join(raiz, 'acessos', apelido, 'ACESSOS.md'), 'utf8')
  return JSON.parse(/```json\n([\s\S]*?)\n```/.exec(doc)![1]!) as { conta: string; integracoes: Record<string, { nivel: string; projetos?: string[]; usuario?: string }> }
}

test('Vercel e Railway: o token é testado, vai para a conta do projeto e a política para a ficha', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Site' })
  const r = (c: Record<string, unknown>) => salvarIntegracao(raiz, 'site', c, falsos).then((x) => (x.ok ? 'ok' : x.codigo))
  assert.equal(await r({ servico: 'netlify', token: VERCEL }), 'servico-invalido')
  assert.equal(await r({ servico: 'vercel', token: 'curto' }), 'token-invalido')
  assert.equal(await r({ servico: 'vercel', token: 'x'.repeat(24) }), 'token-recusado')
  assert.equal(await r({ servico: 'vercel', nivel: 'leitura' }), 'sem-token', 'não liga sem conectar')
  assert.equal(existsSync(join(raiz, 'acessos/_contas/web-site.env')), false, 'nada gravado nas recusas')

  assert.equal(await r({ servico: 'vercel', token: VERCEL }), 'ok')
  assert.equal(await r({ servico: 'railway', token: RAILWAY, nivel: 'total', projetos: ['api'] }), 'ok')
  assert.equal(await r({ servico: 'vercel', nivel: 'leitura', projetos: ['site', 'site'] }), 'ok')
  assert.equal(await r({ servico: 'vercel', projetos: ['../etc'] }), 'projetos-invalidos')
  assert.equal(await r({ servico: 'vercel', nivel: 'dono' }), 'nivel-invalido')

  const env = readFileSync(join(raiz, 'acessos/_contas/web-site.env'), 'utf8')
  assert.match(env, new RegExp(`^VERCEL_TOKEN=${VERCEL}$`, 'm'))
  assert.match(env, new RegExp(`^RAILWAY_API_TOKEN=${RAILWAY}$`, 'm'))
  const f = ficha(raiz, 'site')
  assert.equal(f.conta, 'web-site')
  assert.deepEqual(f.integracoes.vercel, { nivel: 'leitura', usuario: 'jeanprocha', projetos: ['site'] })
  assert.deepEqual(f.integracoes.railway, { nivel: 'total', usuario: 'jean@example.com', projetos: ['api'] })

  const e = estadoIntegracoes(raiz, 'site')
  assert.deepEqual(e.vercel, { conectado: true, usuario: 'jeanprocha', nivel: 'leitura', projetos: ['site'] })
  assert.ok(e.gerenciavel)
  assert.ok(!JSON.stringify(e).includes(VERCEL) && !JSON.stringify(e).includes(RAILWAY), 'o token não sai no estado')
  const cfg = lerConfiguracao(raiz, 'site')
  assert.deepEqual(cfg.integracoes.railway.projetos, ['api'], 'a configuração (que não pede chave) já traz as integrações')
  assert.ok(!JSON.stringify(cfg).includes(VERCEL) && !JSON.stringify(cfg).includes(RAILWAY), 'sem nenhum token')
  assert.equal(await r({ servico: 'vercel', projetos: [] }), 'ok')
  assert.equal('projetos' in ficha(raiz, 'site').integracoes.vercel!, false, 'lista vazia: sem limite')
  const l = await projetosDoServico(raiz, 'site', 'vercel', falsos)
  assert.deepEqual(l.ok && l.projetos, ['site', 'painel'])
})

test('Vercel e Railway: ficha feita à mão não muda pela tela, mas aparece como está', async () => {
  const raiz = raizTemporaria()
  const antes = readFileSync(join(raiz, 'acessos/_contas/pessoal.env'), 'utf8')
  const r = await salvarIntegracao(raiz, 'laboratorio', { servico: 'vercel', token: VERCEL }, falsos)
  assert.equal(!r.ok && r.codigo, 'ficha-manual')
  assert.equal(readFileSync(join(raiz, 'acessos/_contas/pessoal.env'), 'utf8'), antes)
  const e = estadoIntegracoes(raiz, 'laboratorio')
  assert.equal(e.gerenciavel, false)
  assert.equal(e.vercel.conectado, true, 'o token da conta compartilhada conta como conectado')
  assert.equal(e.railway.conectado, false)
})

test('Vercel e Railway: as rotas passam pela trava', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Site' })
  let liberado = false
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => liberado, servicos: falsos })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const post = (corpo: unknown) => fetch(`${base}/api/projetos/site/integracoes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  assert.equal((await post({ servico: 'vercel', token: VERCEL })).status, 401)
  assert.equal((await fetch(`${base}/api/projetos/site/integracoes`)).status, 401)
  assert.equal((await fetch(`${base}/api/projetos/site/integracoes/vercel/projetos`)).status, 401)
  assert.equal(existsSync(join(raiz, 'acessos/_contas/web-site.env')), false)

  liberado = true
  assert.equal((await fetch(`${base}/api/projetos/site/integracoes/vercel/projetos`)).status, 409, 'sem token ainda')
  assert.equal((await post({ servico: 'vercel', token: VERCEL, nivel: 'leitura' })).status, 200)
  const e = (await (await fetch(`${base}/api/projetos/site/integracoes`)).json()) as { vercel: { conectado: boolean; nivel: string } }
  assert.deepEqual([e.vercel.conectado, e.vercel.nivel], [true, 'leitura'])
  assert.deepEqual(await (await fetch(`${base}/api/projetos/site/integracoes/vercel/projetos`)).json(), ['site', 'painel'])
  assert.equal((await fetch(`${base}/api/projetos/nao-existe/integracoes`)).status, 404)
})
