import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { ConfigRede } from '../compartilhado/tipos.ts'
import type { Credenciais, ExecutorBanco } from '../servidor/banco.ts'
import { agruparEsquema, consultarNoConsole, erroDoMariadb, type ExecutorConsulta, guardaDoConsole, lerXmlDoMariadb, MAX_LINHAS, TETO_DA_CELULA } from '../servidor/console-banco.ts'
import { criarProjeto } from '../servidor/gitprojeto.ts'
import { criarServidor } from '../servidor/http.ts'
import { type ExecutorRede, salvarRede } from '../servidor/rede.ts'
import { salvarVariavel } from '../servidor/variaveis.ts'
import { esperar, raizTemporaria } from './apoio.ts'

// A gaveta Banco (31/10, fase 1): a guarda de leitura, a leitura do XML do MariaDB, o esquema, e as rotas com o banco e a VPN
// de mentira (a VPN sobe uma vez, fica de pé enquanto há consulta e cai sozinha quando o console fica ocioso).

const SENHA = 's3nh4-do-banco'

function redeFalsa() {
  const log: string[] = []
  let dePe = false
  const exec: ExecutorRede = {
    perfis: async () => ['ReinVPN'],
    snxDisponivel: () => true,
    dePe: async () => dePe,
    subir: async (c: ConfigRede) => {
      log.push(`subir ${c.perfil}`)
      dePe = true
      return { ok: true, linhas: ['rota: 192.168.2.0/24'] }
    },
    descer: async () => {
      log.push('descer')
      dePe = false
      return { linhas: [] }
    },
    tcp: async () => true
  }
  return { exec, log }
}

const bancoDisponivel: ExecutorBanco = { disponiveis: async () => ['mariadb', 'sqlserver'], consultar: async () => ({ ok: true, versao: 'x', tabelas: 0 }) }

/** O banco de mentira: guarda o que recebeu e devolve o que o teste mandar. */
function consultaFalsa(resposta: (sql: string, max: number) => Awaited<ReturnType<ExecutorConsulta>>) {
  const chamadas: { c: Credenciais; sql: string; max: number }[] = []
  const exec: ExecutorConsulta = async (c, sql, max) => {
    chamadas.push({ c, sql, max })
    return resposta(sql, max)
  }
  return { exec, chamadas }
}

async function projetoComBanco(tipo = 'mariadb') {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const v = (nome: string, valor: string, segredo = false, ambiente = 'hml') => assert.deepEqual(salvarVariavel(raiz, 'rein', { acao: 'salvar', nome, ambiente, grupo: 'banco', descricao: 't', segredo, valor }), { ok: true })
  v('HML_DB_HOST', '192.168.2.89')
  v('HML_DB_BASE', 'ctrle7')
  v('HML_DB_USUARIO', 'leitor')
  v('HML_DB_SENHA', SENHA, true)
  v('HML_DB_TIPO', tipo)
  v('DEV_DB_HOST', '192.168.2.90', false, 'dev')
  return raiz
}

async function servidor(raiz: string, o: { autorizar?: boolean; consulta: ExecutorConsulta; rede: ExecutorRede; ociosaMs?: number }) {
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, despachoMs: 0, varreduraMs: 0, checarSessao: async () => false, autorizar: () => o.autorizar ?? true, systemd: null, terminal: null, banco: bancoDisponivel, rede: o.rede, consultaBanco: o.consulta, vpnOciosaMs: o.ociosaMs ?? 60_000 })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}
const postar = (base: string, acao: string, corpo: unknown) => fetch(`${base}/api/projetos/rein/console-banco/${acao}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })

test('guarda do console: só leitura, uma instrução, sem comentário; o ";" do fim sai; não exige LIMIT', () => {
  const ok = (sql: string, d: 'mariadb' | 'sqlserver' = 'mariadb') => guardaDoConsole(sql, d)
  assert.deepEqual(ok('  select * from os3_os ;  '), { ok: true, sql: 'select * from os3_os' })
  assert.deepEqual(ok('WITH x AS (SELECT 1 AS a) SELECT a FROM x'), { ok: true, sql: 'WITH x AS (SELECT 1 AS a) SELECT a FROM x' })
  assert.equal(ok('SELECT created_at, updated FROM t').ok, true, '"created" e "updated" não são CREATE nem UPDATE')
  const motivo = (sql: unknown, d: 'mariadb' | 'sqlserver' = 'mariadb') => {
    const r = guardaDoConsole(sql, d)
    return r.ok ? null : r.motivo
  }
  assert.match(motivo('')!, /Escreva/)
  assert.match(motivo(5)!, /Escreva/)
  assert.match(motivo('SELECT 1; SELECT 2')!, /Uma instrução/)
  assert.match(motivo('SELECT 1 -- x')!, /comentário/)
  assert.match(motivo('SELECT /* x */ 1')!, /comentário/)
  assert.match(motivo('SELECT 1 # x')!, /comentário/)
  assert.equal(motivo('SELECT 1 # x', 'sqlserver'), null, '"#" só é comentário no MariaDB')
  assert.match(motivo('UPDATE t SET a = 1')!, /começa com SELECT/)
  assert.match(motivo('SHOW TABLES')!, /começa com SELECT/)
  assert.match(motivo('SELECT * INTO nova FROM t')!, /INTO/)
  assert.match(motivo('SELECT * FROM t FOR UPDATE')!, /UPDATE/)
  assert.match(motivo('SELECT DELETE_FLAG FROM t WHERE x = 1') ?? 'passou', /passou/, 'DELETE_FLAG não é DELETE')
  assert.match(motivo("SELECT * FROM t WHERE acao = 'delete'")!, /DELETE/, 'mesmo dentro de texto (avisado na mensagem)')
  assert.match(motivo('SELECT LOAD_FILE(\'/etc/passwd\')')!, /LOAD_FILE/)
  assert.match(motivo('SELECT SLEEP(10)')!, /SLEEP/)
  assert.match(motivo('SELECT * FROM mysql.user')!, /esquema "mysql"/)
  assert.match(motivo('SELECT * FROM t', 'sqlserver') ?? 'passou', /passou/)
  assert.match(motivo('SELECT * FROM sp_who', 'sqlserver')!, /stored procedure/)
  assert.match(motivo('SELECT xp_cmdshell', 'sqlserver')!, /estendida/)
  assert.match(motivo(`SELECT '${'x'.repeat(20_001)}'`)!, /longa demais/)
})

test('XML do MariaDB: NULL é NULL, texto vazio é vazio, entidades e quebras de linha voltam; colunas na ordem', () => {
  const xml = `<?xml version="1.0"?>
<resultset statement="SELECT ..." xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <row>
	<field name="id">1</field>
	<field name="nome">A &amp; B &lt;c&gt; &quot;d&quot;</field>
	<field name="obs" xsi:nil="true" />
	<field name="vazio"></field>
  </row>
  <row>
	<field name="id">2</field>
	<field name="nome">linha 1
linha 2 &#233;</field>
	<field name="obs">NULL</field>
	<field name="vazio"></field>
  </row>
</resultset>`
  assert.deepEqual(lerXmlDoMariadb(xml), {
    colunas: ['id', 'nome', 'obs', 'vazio'],
    linhas: [
      ['1', 'A & B <c> "d"', null, ''],
      ['2', 'linha 1\nlinha 2 é', 'NULL', '']
    ]
  })
  assert.deepEqual(lerXmlDoMariadb('<?xml version="1.0"?>\n<resultset statement="x"></resultset>'), { colunas: [], linhas: [] })
})

test('esquema: as linhas viram tabelas com colunas, visão marcada, chave e nulidade', () => {
  assert.deepEqual(
    agruparEsquema([
      ['os3_os', 'os_id', 'int(11)', 'NO', 'PRI', 'BASE TABLE'],
      ['os3_os', 'obs', 'text', 'YES', '', 'BASE TABLE'],
      ['v_abertas', 'os_id', 'int(11)', 'NO', '', 'VIEW'],
      [null, 'x', 'int', 'NO', '', 'BASE TABLE']
    ]),
    [
      { nome: 'os3_os', tipo: 'tabela', colunas: [{ nome: 'os_id', tipo: 'int(11)', nula: false, chave: 'PRI' }, { nome: 'obs', tipo: 'text', nula: true, chave: null }] },
      { nome: 'v_abertas', tipo: 'visao', colunas: [{ nome: 'os_id', tipo: 'int(11)', nula: false, chave: null }] }
    ]
  )
})

test('rotas: os ambientes vêm com o que falta; sem a chave nada abre; a consulta passa pela guarda, usa as credenciais do ambiente e volta no máximo 500 linhas', async () => {
  const raiz = await projetoComBanco()
  const rede = redeFalsa()
  await salvarRede(raiz, 'rein', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: [] }, rede.exec)
  const falsa = consultaFalsa((sql, max) => ({ ok: true, colunas: ['id', 'obs'], linhas: Array.from({ length: max + 1 }, (_, i) => [String(i), i === 0 ? 'x'.repeat(TETO_DA_CELULA + 10) : null]).slice(0, max), cortado: true }))
  const base = await servidor(raiz, { consulta: falsa.exec, rede: rede.exec })

  const amb = (await (await fetch(`${base}/api/projetos/rein/console-banco`)).json()) as { ambientes: { prefixo: string; pronto: boolean; motivo: string | null; tipo: string | null }[]; vpn: string }
  assert.equal(amb.vpn, 'openvpn3')
  assert.deepEqual(
    amb.ambientes.map((a) => [a.prefixo, a.pronto, a.motivo]),
    [
      ['DEV_', false, 'falta o tipo do banco (Configuração → Base de dados)'],
      ['HML_', true, null]
    ]
  )
  assert.ok(!JSON.stringify(amb).includes(SENHA), 'a senha nunca sai')

  const r = await postar(base, 'consulta', { prefixo: 'HML_', sql: 'SELECT id, obs FROM os3_os;' })
  assert.equal(r.status, 200)
  const { resultado } = (await r.json()) as { resultado: { colunas: string[]; linhas: (string | null)[][]; cortado: boolean; max: number; celulasCortadas: number; alvo: string; rede: string[] } }
  assert.deepEqual(falsa.chamadas[0]!.c, { tipo: 'mariadb', host: '192.168.2.89', porta: 3306, base: 'ctrle7', usuario: 'leitor', senha: SENHA })
  assert.equal(falsa.chamadas[0]!.sql, 'SELECT id, obs FROM os3_os', 'o banco recebe a consulta guardada, sem o ";"')
  assert.equal(falsa.chamadas[0]!.max, MAX_LINHAS)
  assert.deepEqual([resultado.colunas, resultado.linhas.length, resultado.cortado, resultado.max, resultado.celulasCortadas], [['id', 'obs'], MAX_LINHAS, true, MAX_LINHAS, 1])
  assert.ok(resultado.linhas[0]![1]!.endsWith('…') && resultado.linhas[0]![1]!.length === TETO_DA_CELULA + 1)
  assert.equal(resultado.linhas[1]![1], null, 'NULL chega como null')
  assert.match(resultado.alvo, /HML_ · MariaDB\/MySQL · 192\.168\.2\.89\/ctrle7/)
  assert.ok(resultado.rede.length > 0, 'a VPN subiu nesta consulta')

  // A guarda recusa antes de chegar ao banco.
  const recusada = await postar(base, 'consulta', { prefixo: 'HML_', sql: 'DELETE FROM os3_os' })
  assert.equal(recusada.status, 400)
  assert.match(((await recusada.json()) as { mensagem: string }).mensagem, /SELECT ou WITH/)
  assert.equal(falsa.chamadas.length, 1)
  // Ambiente incompleto e projeto inexistente.
  assert.equal((await postar(base, 'consulta', { prefixo: 'DEV_', sql: 'SELECT 1' })).status, 409)
  assert.equal((await fetch(`${base}/api/projetos/nao-existe/console-banco`)).status, 404)

  // Sem a chave do navegador: nem os ambientes, nem o esquema, nem a consulta.
  const sem = await servidor(raiz, { autorizar: false, consulta: falsa.exec, rede: rede.exec })
  assert.equal((await fetch(`${sem}/api/projetos/rein/console-banco`)).status, 401)
  assert.equal((await postar(sem, 'consulta', { prefixo: 'HML_', sql: 'SELECT 1' })).status, 401)
  assert.equal((await postar(sem, 'esquema', { prefixo: 'HML_' })).status, 401)
})

test('rotas: o erro do banco volta sem a senha; o esquema agrupa; cada consulta vai para o registro do projeto', async () => {
  const raiz = await projetoComBanco()
  const rede = redeFalsa()
  const falsa = consultaFalsa((sql) => (sql.includes('information_schema') ? { ok: true, colunas: [], linhas: [['os3_os', 'os_id', 'int(11)', 'NO', 'PRI', 'BASE TABLE']], cortado: false } : { ok: false, erro: `Access denied for user 'leitor' using password ${SENHA}` }))
  const base = await servidor(raiz, { consulta: falsa.exec, rede: rede.exec })
  const e = await postar(base, 'esquema', { prefixo: 'HML_' })
  assert.equal(e.status, 200)
  assert.deepEqual(((await e.json()) as { tabelas: { nome: string }[] }).tabelas.map((t) => t.nome), ['os3_os'])
  assert.equal(falsa.chamadas[0]!.max, 50_000, 'o esquema não sofre o corte de 500')
  const r = await postar(base, 'consulta', { prefixo: 'HML_', sql: 'SELECT * FROM os3_os' })
  assert.equal(r.status, 502)
  const msg = ((await r.json()) as { mensagem: string }).mensagem
  assert.ok(msg.includes('••••') && !msg.includes(SENHA), msg)
  const log = readFileSync(join(raiz, 'mikoshi-web', 'consultas', 'rein.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(log.length, 1, 'o esquema não vai para o registro; a consulta vai')
  assert.deepEqual([log[0].prefixo, log[0].sql, log[0].ok], ['HML_', 'SELECT * FROM os3_os', false])
  assert.ok(!JSON.stringify(log).includes(SENHA))
})

test('VPN: sobe uma vez para várias consultas (mesmo juntas), fica de pé e cai sozinha quando o console fica ocioso', async () => {
  const raiz = await projetoComBanco()
  const rede = redeFalsa()
  await salvarRede(raiz, 'rein', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: [] }, rede.exec)
  rede.log.length = 0
  const falsa = consultaFalsa(() => ({ ok: true, colunas: ['a'], linhas: [['1']], cortado: false }))
  const opcoes = { consulta: falsa.exec, rede: rede.exec, banco: bancoDisponivel, ociosaMs: 150 }
  const juntas = await Promise.all([1, 2, 3].map(() => consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: 'SELECT 1' }, opcoes)))
  assert.ok(juntas.every((r) => r.ok))
  assert.deepEqual(rede.log, ['subir ReinVPN'], 'três consultas juntas: a VPN subiu uma vez só')
  await esperar(80)
  await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: 'SELECT 1' }, opcoes)
  await esperar(100)
  assert.deepEqual(rede.log, ['subir ReinVPN'], 'a consulta nova adiou a queda')
  await esperar(150)
  assert.deepEqual(rede.log, ['subir ReinVPN', 'descer'], 'ociosa, a VPN que o console subiu cai')
  assert.ok(existsSync(join(raiz, 'mikoshi-web', 'consultas', 'rein.jsonl')))
})

test('erro do MariaDB: sai a consulta ecoada, fica a linha do ERROR', () => {
  const eco = "--------------\nSELECT * FROM x LIMIT 1\n--------------\n\nERROR 1146 (42S02) at line 1: Table 'teste05.x' doesn't exist\n"
  assert.equal(erroDoMariadb(eco), "ERROR 1146 (42S02) at line 1: Table 'teste05.x' doesn't exist")
  assert.equal(erroDoMariadb('cliente saiu com 1'), 'cliente saiu com 1')
})
