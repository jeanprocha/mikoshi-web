import assert from 'node:assert/strict'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { lerConfiguracao } from '../servidor/configuracao.ts'
import { raizTemporaria, subirServidor } from './apoio.ts'

test('configuração: ficha, política, conta e segredos só pelos nomes', () => {
  const raiz = raizTemporaria()
  const c = lerConfiguracao(raiz, 'laboratorio')
  assert.equal(c.projeto?.pasta, '/home/jean/projetos/laboratorio')
  assert.equal(c.ficha?.caminho, '~/acessos/laboratorio/ACESSOS.md')
  assert.deepEqual(c.ficha?.politica?.deploy, 'jean')
  assert.equal(c.ficha?.erroPolitica, null)
  assert.ok(!c.ficha?.documento.includes('```json'), 'a política sai do documento: a tela mostra à parte')
  assert.deepEqual(c.conta, { nome: 'pessoal', caminho: '~/acessos/_contas/pessoal.env', nomes: ['GITHUB_PAT', 'VERCEL_TOKEN'] })
  assert.deepEqual(c.segredos.nomes, ['CHAVE_DE_TESTE', 'OUTRA_CHAVE'])
  assert.ok(!JSON.stringify(c).includes('ficticio'), 'nenhum valor de .env sai')
})

test('configuração: sem ficha e com política quebrada', () => {
  const raiz = raizTemporaria()
  const sem = lerConfiguracao(raiz, 'sandbox')
  assert.equal(sem.ficha, null)
  assert.equal(sem.segredos.nomes, null)
  assert.equal(sem.conta, null)
  writeFileSync(join(raiz, 'acessos/laboratorio/ACESSOS.md'), '# x\n\n```json\n{ quebrado\n```\n')
  const quebrada = lerConfiguracao(raiz, 'laboratorio')
  assert.equal(quebrada.ficha?.politica, null)
  assert.match(quebrada.ficha?.erroPolitica ?? '', /não abre/)
  assert.equal(quebrada.conta, null)
  rmSync(join(raiz, 'acessos/laboratorio/ACESSOS.md'))
  writeFileSync(join(raiz, 'acessos/laboratorio/ACESSOS.md'), '# só texto\n')
  assert.match(lerConfiguracao(raiz, 'laboratorio').ficha?.erroPolitica ?? '', /não tem o bloco/)
})

test('GET /api/projetos/:apelido/configuracao', async () => {
  const raiz = raizTemporaria()
  const base = await subirServidor(raiz)
  const r = await fetch(`${base}/api/projetos/laboratorio/configuracao`)
  assert.equal(r.status, 200)
  const texto = await r.text()
  assert.ok(!texto.includes('ficticio'))
  assert.equal(JSON.parse(texto).conta.nome, 'pessoal')
  assert.equal((await fetch(`${base}/api/projetos/..%2Facessos/configuracao`)).status, 404)
})
