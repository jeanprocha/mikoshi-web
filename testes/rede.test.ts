import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { ConfigRede } from '../compartilhado/tipos.ts'
import { conjuntosDoProjeto, type Credenciais, type ExecutorBanco, opcaoMariadb, testarBanco } from '../servidor/banco.ts'
import { criarProjeto } from '../servidor/gitprojeto.ts'
import { criarServidor } from '../servidor/http.ts'
import { type ExecutorRede, lerConfigRede, salvarRede, testarRede } from '../servidor/rede.ts'
import { salvarVariavel } from '../servidor/variaveis.ts'
import { raizTemporaria } from './apoio.ts'

/** Uma VPN de mentira que anota o que fizeram com ela. */
function redeFalsa(o: { jaDePe?: boolean; sobe?: boolean; responde?: string[] } = {}) {
  const log: string[] = []
  let dePe = o.jaDePe ?? false
  const exec: ExecutorRede = {
    perfis: async () => ['ReinVPN'],
    snxDisponivel: () => true,
    dePe: async () => dePe,
    subir: async (c: ConfigRede) => {
      log.push(`subir ${c.tipo} ${c.perfil}`)
      if (o.sobe === false) return { ok: false, linhas: ['não conectou'] }
      dePe = true
      return { ok: true, linhas: ['rota: 192.168.2.0/24'] }
    },
    descer: async () => {
      log.push('descer')
      dePe = false
      return { linhas: ['derrubada'] }
    },
    tcp: async (h, p) => {
      log.push(`tcp ${h}:${p} ${dePe ? 'com' : 'sem'} vpn`)
      return (o.responde ?? []).includes(`${h}:${p}`)
    }
  }
  return { exec, log }
}

const SENHA = 'p"a\\ss#1'
function bancoFalso(saida: Awaited<ReturnType<ExecutorBanco['consultar']>>) {
  const chamadas: Credenciais[] = []
  const exec: ExecutorBanco = {
    disponiveis: async () => ['mariadb', 'sqlserver'],
    consultar: async (c) => {
      chamadas.push(c)
      return saida
    }
  }
  return { exec, chamadas }
}

function projetoComBanco() {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const v = (nome: string, valor: string, segredo = false) => assert.deepEqual(salvarVariavel(raiz, 'rein', { acao: 'salvar', nome, ambiente: 'dev', grupo: 'banco', descricao: 't', segredo, valor }), { ok: true })
  v('DEV_DB_HOST', '192.168.2.89')
  v('DEV_DB_BASE', 'ctrle7')
  v('DEV_DB_USUARIO', 'leitor')
  v('DEV_DB_SENHA', SENHA, true)
  return raiz
}

test('rede: a VPN preparada antes (~/acessos/rein/vpn) não rouba o nome do projeto', () => {
  const raiz = raizTemporaria()
  mkdirSync(join(raiz, 'acessos/rein/vpn'), { recursive: true })
  const r = criarProjeto(raiz, { nome: 'Rein' })
  assert.equal(r.ok && r.projeto.apelido, 'rein')
})

test('rede: só tipos conhecidos, perfil importado e alvos host:porta', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const { exec } = redeFalsa()
  const r = (c: Record<string, unknown>) => salvarRede(raiz, 'rein', c, exec).then((x) => (x.ok ? 'ok' : x.codigo))
  assert.equal(await r({ tipo: 'wireguard' }), 'tipo-invalido')
  assert.equal(await r({ tipo: 'openvpn3', perfil: 'Outra' }), 'perfil-inexistente')
  assert.equal(await r({ tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['192.168.2.89'] }), 'alvo-invalido')
  assert.equal(await r({ tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['a;rm -rf /:22'] }), 'alvo-invalido')
  assert.equal(await r({ tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['192.168.2.89:22', '192.168.2.89:22', 'banco.rein:3306'] }), 'ok')
  assert.deepEqual(lerConfigRede(raiz, 'rein'), { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['192.168.2.89:22', 'banco.rein:3306'], ligarNaAtividade: false })
  assert.match(readFileSync(join(raiz, 'acessos/rein/vpn/alvos'), 'utf8'), /^192\.168\.2\.89:22$/m, 'o vpn-rein da linha de comando usa os mesmos alvos')
})

// 13/12 (decisão do Jean): por projeto, a VPN liga quando a atividade abre. A ponte lê a opção do mesmo config.json (ponte/ambiente.mjs).
test('rede (13/12): "ligar quando a atividade abrir" é por projeto, sobrevive a quem salva sem ela e some sem VPN', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  criarProjeto(raiz, { nome: 'Reforma' })
  const { exec } = redeFalsa()
  const cfg = { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: [] }
  assert.deepEqual(await salvarRede(raiz, 'rein', { ...cfg, ligarNaAtividade: true }, exec), { ok: true })
  await salvarRede(raiz, 'reforma', cfg, exec)
  assert.equal(lerConfigRede(raiz, 'rein').ligarNaAtividade, true)
  assert.equal(lerConfigRede(raiz, 'reforma').ligarNaAtividade, false, 'mesmo perfil, outro projeto: a opção é de cada um')
  assert.equal(JSON.parse(readFileSync(join(raiz, 'acessos/rein/vpn/config.json'), 'utf8')).ligarNaAtividade, true, 'gravada no config.json que a ponte lê')
  // Uma tela que não conhece a opção (o celular, uma aba antiga) salva sem ela: a opção fica como estava.
  await salvarRede(raiz, 'rein', { ...cfg, alvos: ['banco.rein:3306'] }, exec)
  assert.deepEqual(lerConfigRede(raiz, 'rein'), { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['banco.rein:3306'], ligarNaAtividade: true })
  await salvarRede(raiz, 'rein', { ...cfg, ligarNaAtividade: false }, exec)
  assert.equal(lerConfigRede(raiz, 'rein').ligarNaAtividade, false, 'desmarcar grava false')
  await salvarRede(raiz, 'rein', { ...cfg, ligarNaAtividade: true }, exec)
  await salvarRede(raiz, 'rein', { tipo: 'nenhuma', ligarNaAtividade: true }, exec)
  assert.equal(lerConfigRede(raiz, 'rein').ligarNaAtividade, false, 'sem VPN não há o que ligar')
  assert.equal(lerConfigRede(raiz, 'inexistente').ligarNaAtividade, false)
})

test('rede: o teste sobe a VPN, confere os alvos e derruba; se já estava de pé, deixa', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const a = redeFalsa({ responde: ['192.168.2.89:22'] })
  await salvarRede(raiz, 'rein', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['192.168.2.89:22', '192.168.2.90:3306'] }, a.exec)
  const r = await testarRede(raiz, 'rein', a.exec)
  assert.ok(r.ok)
  assert.equal(r.ok && r.resultado.ok, false, 'um alvo não respondeu')
  assert.deepEqual(a.log, ['subir openvpn3 ReinVPN', 'tcp 192.168.2.89:22 com vpn', 'tcp 192.168.2.90:3306 com vpn', 'descer'])
  assert.deepEqual(r.ok && r.resultado.etapas.filter((e) => e.ok !== null).map((e) => e.ok), [true, true, false])

  const b = redeFalsa({ jaDePe: true, responde: ['192.168.2.89:22', '192.168.2.90:3306'] })
  const r2 = await testarRede(raiz, 'rein', b.exec)
  assert.equal(r2.ok && r2.resultado.ok, true)
  assert.ok(!b.log.includes('descer') && !b.log.some((l) => l.startsWith('subir')), 'quem já estava de pé fica de pé')

  const c = redeFalsa({ sobe: false })
  const r3 = await testarRede(raiz, 'rein', c.exec)
  assert.equal(r3.ok && r3.resultado.ok, false)
  assert.ok(!c.log.some((l) => l.startsWith('tcp')), 'sem VPN, nem tenta os alvos')
  assert.equal(c.log.at(-1), 'descer', 'e limpa o que sobrou')
})

test('banco: monta os bancos pelas variáveis, sem a senha', () => {
  const raiz = projetoComBanco()
  const [c] = conjuntosDoProjeto(raiz, 'rein')
  assert.deepEqual(c, { prefixo: 'DEV_', ambiente: 'dev', host: '192.168.2.89', porta: null, base: 'ctrle7', usuario: 'leitor', temSenha: true, tipo: null, escrita: true, escritaConfiguravel: false, falta: [] })
  assert.ok(!JSON.stringify(conjuntosDoProjeto(raiz, 'rein')).includes('ss#1'))
})

test('banco: o teste usa as credenciais salvas pela VPN do projeto, guarda o tipo e nunca devolve a senha', async () => {
  const raiz = projetoComBanco()
  const rede = redeFalsa()
  await salvarRede(raiz, 'rein', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: [] }, rede.exec)
  const sem = await testarBanco(raiz, 'rein', { prefixo: 'DEV_' }, bancoFalso({ ok: true, versao: 'x', tabelas: 1 }).exec, rede.exec)
  assert.equal(!sem.ok && sem.codigo, 'sem-tipo')

  const b = bancoFalso({ ok: true, versao: '10.6.23-MariaDB', tabelas: 276 })
  const r = await testarBanco(raiz, 'rein', { prefixo: 'DEV_', tipo: 'mariadb' }, b.exec, rede.exec)
  assert.ok(r.ok && r.resultado.ok)
  assert.deepEqual(b.chamadas[0], { tipo: 'mariadb', host: '192.168.2.89', porta: 3306, base: 'ctrle7', usuario: 'leitor', senha: SENHA })
  assert.deepEqual(rede.log, ['subir openvpn3 ReinVPN', 'descer'])
  assert.equal(r.ok && r.resultado.tabelas, 276)
  assert.equal(conjuntosDoProjeto(raiz, 'rein')[0]!.tipo, 'mariadb', 'o tipo escolhido fica salvo')

  const erro = bancoFalso({ ok: false, erro: `Access denied for user 'leitor' (senha ${SENHA})` })
  const r2 = await testarBanco(raiz, 'rein', { prefixo: 'DEV_' }, erro.exec, redeFalsa().exec)
  assert.ok(r2.ok && !r2.resultado.ok)
  assert.ok(!JSON.stringify(r2).includes(SENHA), 'a senha some de qualquer mensagem')
  assert.match(JSON.stringify(r2), /••••/)
})

test('banco: o arquivo de opções do MariaDB escapa aspas e barras', () => {
  assert.equal(opcaoMariadb(SENHA), '"p\\"a\\\\ss#1"')
})

test('rede e banco: as rotas passam pela trava', async () => {
  const raiz = projetoComBanco()
  let liberado = false
  const rede = redeFalsa({ responde: ['192.168.2.89:22'] })
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, autorizar: () => liberado, rede: rede.exec, banco: bancoFalso({ ok: true, versao: 'v', tabelas: 2 }).exec })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}/api/projetos/rein`
  const post = (u: string, corpo: unknown) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  assert.equal((await post('/rede', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['192.168.2.89:22'] })).status, 401)
  assert.equal((await post('/testar-rede', {})).status, 401)
  assert.equal((await post('/testar-banco', { prefixo: 'DEV_', tipo: 'mariadb' })).status, 401)
  assert.equal((await fetch(base + '/rede')).status, 401)
  assert.equal((await fetch(base + '/banco')).status, 401)
  assert.equal(rede.log.length, 0, 'sem a chave, nada sobe')
  assert.equal(existsSync(join(raiz, 'acessos/rein/vpn/config.json')), false)

  liberado = true
  assert.equal((await post('/rede', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['192.168.2.89:22'] })).status, 200)
  const t = (await (await post('/testar-rede', {})).json()) as { resultado: { ok: boolean } }
  assert.equal(t.resultado.ok, true)
  const e = (await (await fetch(base + '/banco')).json()) as { conjuntos: unknown[]; vpn: string; tiposDisponiveis: string[] }
  assert.deepEqual([e.conjuntos.length, e.vpn, e.tiposDisponiveis], [1, 'openvpn3', ['mariadb', 'sqlserver']])
  const b = (await (await post('/testar-banco', { prefixo: 'DEV_', tipo: 'mariadb' })).json()) as { resultado: { ok: boolean; tabelas: number } }
  assert.deepEqual([b.resultado.ok, b.resultado.tabelas], [true, 2])
})
