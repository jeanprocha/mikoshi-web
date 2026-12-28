import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { ConfigRede } from '../compartilhado/tipos.ts'
import { aceitaEscrita, conjuntosDoProjeto, type Credenciais, escritaConfiguravel, type ExecutorBanco } from '../servidor/banco.ts'
import { agruparEsquema, ambientesDoConsole, atividadeQueSeguraAVpn, atividadesNaVpn, marcaDesligadaAMao, CONFERENCIA_VPN_MS, conferirVpns, consultarNoConsole, estadoDaVpn, ligarVpn, desligarVpn, usoDaTela, RENOVAR_VPN_MS, TRAFEGO_PISO_BYTES, VPN_OCIOSA_MS, VPN_REDE_SEGURANCA_S, zerarVpnsDoConsole, erroDoMariadb, type ExecutorConsulta, type ModoDaConsulta, PREVIA_VALE_MS, guardaDoConsole, argumentosDoCliente, lerXmlDoMariadb, MAX_LINHAS, TETO_DA_CELULA } from '../servidor/console-banco.ts'
import { criarProjeto } from '../servidor/gitprojeto.ts'
import { criarServidor } from '../servidor/http.ts'
import { type ExecutorRede, lerTrafegoDe, salvarRede } from '../servidor/rede.ts'
import { salvarVariavel } from '../servidor/variaveis.ts'
import { esperar, raizTemporaria } from './apoio.ts'

// A gaveta Banco (31/10): a guarda (leitura e escrita), a leitura do XML do MariaDB, o esquema, e as rotas com o banco e a VPN
// de mentira (a VPN sobe uma vez, fica de pé enquanto há consulta e cai sozinha quando o console fica ocioso).

const SENHA = 's3nh4-do-banco'

function redeFalsa() {
  // As suítes reusam o apelido `rein`; o estado da VPN que a web segura é do módulo, então cada rede falsa começa limpa.
  zerarVpnsDoConsole()
  const log: string[] = []
  const limites: (number | undefined)[] = []
  let dePe = false
  let bytes = 0
  const exec: ExecutorRede = {
    perfis: async () => ['ReinVPN'],
    snxDisponivel: () => true,
    dePe: async () => dePe,
    trafego: async () => (dePe ? bytes : null),
    subir: async (c: ConfigRede, opcoes) => {
      log.push(`subir ${c.perfil}`)
      limites.push(opcoes?.limiteS)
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
  return { exec, log, limites, usar: (b: number) => (bytes += b) }
}

const bancoDisponivel: ExecutorBanco = { disponiveis: async () => ['mariadb', 'sqlserver'], consultar: async () => ({ ok: true, versao: 'x', tabelas: 0 }) }

/** O banco de mentira: guarda o que recebeu e devolve o que o teste mandar. */
function consultaFalsa(resposta: (sql: string, max: number, modo: ModoDaConsulta) => Awaited<ReturnType<ExecutorConsulta>>) {
  const chamadas: { c: Credenciais; sql: string; max: number; modo: ModoDaConsulta }[] = []
  const exec: ExecutorConsulta = async (c, sql, max, modo = 'leitura') => {
    chamadas.push({ c, sql, max, modo })
    return resposta(sql, max, modo)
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

test('guarda do console: leitura ou escrita simples, uma instrução, sem comentário; o ";" do fim sai; não exige LIMIT', () => {
  const ok = (sql: string, d: 'mariadb' | 'sqlserver' = 'mariadb') => guardaDoConsole(sql, d)
  assert.deepEqual(ok('  select * from os3_os ;  '), { ok: true, sql: 'select * from os3_os', tipo: 'leitura' })
  assert.deepEqual(ok('WITH x AS (SELECT 1 AS a) SELECT a FROM x'), { ok: true, sql: 'WITH x AS (SELECT 1 AS a) SELECT a FROM x', tipo: 'leitura' })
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
  assert.match(motivo('SHOW TABLES')!, /SELECT ou WITH/)
  assert.match(motivo('DROP TABLE t')!, /DROP, ALTER, TRUNCATE/)
  assert.match(motivo('TRUNCATE t')!, /ficam fora/)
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

test('guarda da escrita: INSERT, UPDATE, DELETE (REPLACE só no MariaDB); a tabela e o WHERE que falta; DDL e truques ficam fora', () => {
  const g = (sql: string, d: 'mariadb' | 'sqlserver' = 'mariadb') => guardaDoConsole(sql, d)
  assert.deepEqual(g("UPDATE os3_os SET status = 'fechada' WHERE os_id = 7;"), { ok: true, sql: "UPDATE os3_os SET status = 'fechada' WHERE os_id = 7", tipo: 'escrita', tabela: 'os3_os', semWhere: false })
  assert.deepEqual(g('DELETE FROM `temp_osn`'), { ok: true, sql: 'DELETE FROM `temp_osn`', tipo: 'escrita', tabela: 'temp_osn', semWhere: true })
  assert.deepEqual(g("INSERT IGNORE INTO teste05.cliente (nome) VALUES ('Ana')"), { ok: true, sql: "INSERT IGNORE INTO teste05.cliente (nome) VALUES ('Ana')", tipo: 'escrita', tabela: 'teste05.cliente', semWhere: false })
  assert.deepEqual(g('INSERT INTO t2 SELECT * FROM t1'), { ok: true, sql: 'INSERT INTO t2 SELECT * FROM t1', tipo: 'escrita', tabela: 't2', semWhere: false })
  assert.equal((g("REPLACE INTO t (a) VALUES (1)") as { tabela?: string }).tabela, 't')
  assert.deepEqual(g('UPDATE TOP (10) [dbo].[os] SET a = 1 WHERE b = 2', 'sqlserver'), { ok: true, sql: 'UPDATE TOP (10) [dbo].[os] SET a = 1 WHERE b = 2', tipo: 'escrita', tabela: 'dbo.os', semWhere: false })
  const motivo = (sql: string, d: 'mariadb' | 'sqlserver' = 'mariadb') => {
    const r = guardaDoConsole(sql, d)
    return r.ok ? null : r.motivo
  }
  assert.match(motivo('REPLACE INTO t (a) VALUES (1)', 'sqlserver')!, /SELECT ou WITH/, 'REPLACE é do MariaDB')
  assert.match(motivo('UPDATE t SET a = 1; DROP TABLE t')!, /Uma instrução/)
  assert.match(motivo("UPDATE t SET obs = 'drop' WHERE id = 1")!, /DROP/, 'mesmo dentro de texto')
  assert.match(motivo('DELETE FROM t WHERE id IN (SELECT id FROM mysql.user)')!, /esquema "mysql"/)
  assert.match(motivo('UPDATE t SET a = SLEEP(5)')!, /SLEEP/)
  assert.match(motivo('MERGE INTO t USING s ON 1 = 1 WHEN MATCHED THEN DELETE', 'sqlserver')!, /SELECT ou WITH/)
  assert.match(motivo("INSERT INTO t SELECT * FROM s INTO OUTFILE '/tmp/x'")!, /OUTFILE/)
  assert.match(motivo('DELETE FROM t WHERE 1 = 1 -- tudo')!, /comentário/)
  assert.match(motivo('INSERT INTO t EXEC sp_who', 'sqlserver')!, /EXEC/)
})

test('guarda: barra invertida fora de aspas e aspa aberta são recusadas no MariaDB; dentro de aspas a barra continua valendo', () => {
  const motivo = (sql: string) => {
    const r = guardaDoConsole(sql, 'mariadb')
    return r.ok ? null : r.motivo
  }
  for (const sql of ['SELECT 1 \\r\n REPLACE t VALUES (1, 2)', 'UPDATE t SET v = 0 WHERE id = 9 \\r\n UPDATE t SET v = 5', 'SELECT 1 \\! true', "SELECT 'a' \\! true", "SELECT 'a\\\\' \\! true", 'SELECT `a\\` \\! true', 'DELETE FROM t WHERE id = 1 \\g'])
    assert.match(motivo(sql) ?? 'passou', /Barra invertida fora de aspas/, sql)
  for (const sql of ["SELECT 'aberta", 'SELECT "aberta', 'SELECT `aberta', "UPDATE t SET a = 'x\\' WHERE id = 1"]) assert.match(motivo(sql) ?? 'passou', /aspa aberta/, sql)
  for (const sql of ["SELECT 'O\\'Brien'", "SELECT * FROM t WHERE a LIKE '\\%'", 'SELECT "a\\"b"', "SELECT 'it''s', `c'd` FROM t", "UPDATE t SET p = 'C:\\\\x' WHERE id = 1"]) assert.equal(motivo(sql), null, sql)
  assert.equal(guardaDoConsole("SELECT 'C:\\'", 'sqlserver').ok, true, 'no SQL Server a barra não é escape nem comando')
})

test('cliente do console: não reconecta nem obedece a comando de barra, em qualquer modo; o SQL vai como veio', () => {
  assert.deepEqual(argumentosDoCliente('SELECT 1;\r\nSELECT 2;', 'ctrle7'), ['--xml', '--binary-mode', '--skip-reconnect', '-e', 'SELECT 1;\r\nSELECT 2;', 'ctrle7'])
  assert.deepEqual(argumentosDoCliente('SELECT 1;', null, ['--unbuffered']), ['--xml', '--binary-mode', '--skip-reconnect', '--unbuffered', '-e', 'SELECT 1;'])
  // Os dois executores de verdade (consulta e lote) montam os argumentos só por ela.
  const fonte = readFileSync(new URL('../servidor/console-banco.ts', import.meta.url), 'utf8')
  assert.equal(fonte.match(/rodar\(cli, \[`--defaults-file=\$\{arq\}`, \.\.\.argumentosDoCliente\(/g)?.length, 2)
  assert.equal(fonte.match(/rodar\(cli,/g)?.length, 2)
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

  const amb = (await (await fetch(`${base}/api/projetos/rein/console-banco`)).json()) as { ambientes: { prefixo: string; pronto: boolean; motivo: string | null; tipo: string | null; escrita: boolean }[]; vpn: string }
  assert.equal(amb.vpn, 'openvpn3')
  assert.deepEqual(
    amb.ambientes.map((a) => [a.prefixo, a.pronto, a.motivo, a.escrita]),
    [
      ['DEV_', false, 'falta o tipo do banco (Configuração → Base de dados)', true],
      ['HML_', true, null, true]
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
  const recusada = await postar(base, 'consulta', { prefixo: 'HML_', sql: 'DROP TABLE os3_os' })
  assert.equal(recusada.status, 400)
  assert.match(((await recusada.json()) as { mensagem: string }).mensagem, /DROP, ALTER/)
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

/** Um relógio de mentira: o teste anda o tempo com `passa`, sem esperar de verdade. */
function relogio(inicio = '2026-11-20T12:00:00Z') {
  let t = new Date(inicio).getTime()
  return { agora: () => new Date(t), passa: (ms: number) => (t += ms) }
}
const MIN = 60_000
const CFG = { tipo: 'openvpn3' as const, perfil: 'ReinVPN', alvos: [], ligarNaAtividade: false }

async function vpnDeTeste(extra: { avisos?: string[] } = {}) {
  const raiz = await projetoComBanco()
  const rede = redeFalsa()
  await salvarRede(raiz, 'rein', CFG, rede.exec)
  rede.log.length = 0
  const falsa = consultaFalsa(() => ({ ok: true, colunas: ['a'], linhas: [['1']], cortado: false }))
  const r = relogio()
  const o = { consulta: falsa.exec, rede: rede.exec, banco: bancoDisponivel, agora: r.agora, avisar: async (a: string, q: string) => void extra.avisos?.push(`${a} ${q}`) }
  /** Anda o tempo de conferência em conferência (como o tique de 30 s do servidor), com `uso` bytes de tráfego por tique. */
  const andar = async (ms: number, uso = 0) => {
    for (let gasto = 0; gasto < ms; gasto += CONFERENCIA_VPN_MS) {
      r.passa(CONFERENCIA_VPN_MS)
      rede.usar(uso)
      await conferirVpns(raiz, o)
    }
  }
  return { raiz, rede, falsa, r, o, andar }
}

test('VPN: sobe uma vez para várias consultas (mesmo juntas) e cada consulta adia a queda', async () => {
  const { raiz, rede, falsa, o, andar } = await vpnDeTeste()
  const juntas = await Promise.all([1, 2, 3].map(() => consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: 'SELECT 1' }, o)))
  assert.ok(juntas.every((r) => r.ok))
  assert.deepEqual(rede.log, ['subir ReinVPN'], 'três consultas juntas: a VPN subiu uma vez só')
  await andar(9 * MIN)
  await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: 'SELECT 1' }, o)
  await andar(9 * MIN)
  assert.ok(!rede.log.includes('descer'), 'a consulta aos 9 min adiou a queda')
  await andar(2 * MIN)
  assert.equal(rede.log.at(-1), 'descer', 'ociosa, a VPN que o console subiu cai')
  assert.equal(falsa.chamadas.length, 4)
  assert.ok(existsSync(join(raiz, 'mikoshi-web', 'consultas', 'rein.jsonl')))
})

test('VPN (a): ligada à mão e sem ação nenhuma, desliga aos 10 min, avisa e o estado traz o motivo', async () => {
  const avisos: string[] = []
  const { raiz, rede, r, o, andar } = await vpnDeTeste({ avisos })
  const ligou = await ligarVpn(raiz, 'rein', o)
  assert.ok(!('status' in ligou))
  assert.deepEqual([ligou.ligada, ligou.nossa, ligou.desligadaPorInatividadeEm], [true, true, null])
  assert.equal(ligou.caiEm, new Date(r.agora().getTime() + VPN_OCIOSA_MS).toISOString(), 'diz quando cai: 10 min depois do ligar')
  assert.equal(VPN_OCIOSA_MS, 10 * MIN)
  await andar(9 * MIN + 30_000)
  assert.ok(!rede.log.includes('descer'), 'aos 9,5 min ainda está de pé')
  await andar(30_000)
  assert.equal(rede.log.at(-1), 'descer', 'aos 10 min sem ação, desliga')
  const em = r.agora().toISOString()
  assert.deepEqual(avisos, [`rein ${em}`], 'o Jean é avisado uma vez, com a hora')
  const estado = await estadoDaVpn(raiz, 'rein', o)
  assert.ok(!('status' in estado))
  assert.deepEqual([estado.ligada, estado.nossa, estado.caiEm, estado.desligadaPorInatividadeEm], [false, false, null, em])
  // Ligar de novo apaga o motivo; desligar à mão também não deixa "inatividade".
  await ligarVpn(raiz, 'rein', o)
  assert.equal(((await estadoDaVpn(raiz, 'rein', o)) as { desligadaPorInatividadeEm: string | null }).desligadaPorInatividadeEm, null)
  // As fixtures têm uma atividade da REIN em curso: desligar pede a confirmação (13/12), que aqui vai junto.
  await desligarVpn(raiz, 'rein', o, { mesmoComAtividadeViva: true })
  assert.equal(((await estadoDaVpn(raiz, 'rein', o)) as { desligadaPorInatividadeEm: string | null }).desligadaPorInatividadeEm, null, 'desligada à mão não é inatividade')
})

// 05/12 (decisão do Jean: a VPN é compartilhada entre os projetos do mesmo perfil e fica ativa durante toda a atividade). REIN e Reforma
// Tributária dividem um perfil; a atividade de um projeto roda na VPN que o Jean "adotou" pelo botão do outro, e a regra dos 10 min a
// derrubava no meio. A marca "sem limite" é o que o script grava quando é uma atividade que liga a VPN.
test('VPN (05/12): a que uma atividade segura não cai pela regra dos 10 min, nem adotada pelo botão, nem com a atividade em outro projeto do mesmo perfil', async () => {
  const { raiz, rede, o, andar } = await vpnDeTeste()
  criarProjeto(raiz, { nome: 'Reforma' })
  await salvarRede(raiz, 'reforma', CFG, rede.exec)
  criarProjeto(raiz, { nome: 'Outro' })
  await salvarRede(raiz, 'outro', { ...CFG, perfil: 'OutraVPN' }, rede.exec)
  rede.log.length = 0
  const gravar = (apelido: string, estado: string) => {
    const pasta = join(raiz, 'atividades', `${apelido}-2026-12-04-x`)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido, slug: `${apelido}-2026-12-04-x`, estado }))
  }
  const marca = join(raiz, '.cache', 'vpn-reinvpn-limite.sem-limite')
  mkdirSync(join(raiz, '.cache'), { recursive: true })
  // A raiz das fixtures já vem com atividades da REIN em curso: aqui todas param, para o teste dizer quem segura a VPN.
  for (const slug of readdirSync(join(raiz, 'atividades'))) {
    const arq = join(raiz, 'atividades', slug, 'atividade.json')
    if (existsSync(arq)) writeFileSync(arq, JSON.stringify({ ...JSON.parse(readFileSync(arq, 'utf8')), estado: 'concluida' }))
  }

  // Quem segura: a marca E uma atividade em curso em qualquer projeto do mesmo perfil.
  gravar('reforma', 'executando')
  assert.equal(atividadeQueSeguraAVpn(raiz, CFG), null, 'sem a marca é a VPN do botão: ninguém a segura')
  writeFileSync(marca, 'x')
  assert.equal(atividadeQueSeguraAVpn(raiz, CFG), 'reforma-2026-12-04-x', 'a atividade da Reforma segura a VPN que a REIN também usa')
  assert.equal(atividadeQueSeguraAVpn(raiz, { ...CFG, perfil: 'OutraVPN' }), null, 'outro perfil é outra VPN')
  for (const parada of ['registrada', 'concluida', 'cancelada']) {
    gravar('reforma', parada)
    assert.equal(atividadeQueSeguraAVpn(raiz, CFG), null, `atividade ${parada} não segura`)
  }
  gravar('outro', 'executando')
  assert.equal(atividadeQueSeguraAVpn(raiz, CFG), null, 'atividade de projeto com outro perfil não segura')

  // O Jean adota a VPN pelo botão da REIN; a atividade da Reforma está rodando nela. Meia hora sem uso da tela e ela segue de pé.
  gravar('reforma', 'aguardando-ok')
  const ligou = await ligarVpn(raiz, 'rein', o)
  assert.ok(!('status' in ligou) && ligou.nossa)
  await andar(30 * MIN)
  assert.ok(!rede.log.includes('descer'), 'parada num cartão por 30 min, a VPN da atividade não cai por inatividade')
  const estado = await estadoDaVpn(raiz, 'rein', o)
  assert.ok(!('status' in estado))
  assert.deepEqual([estado.ligada, estado.nossa, estado.caiEm, estado.desligadaPorInatividadeEm], [true, false, null, null], 'segue ligada, mas deixou de ser da web: sem hora para cair')

  // Sem a marca (a VPN é só do botão), a regra dos 10 min continua valendo, com ou sem atividade em curso.
  rmSync(marca)
  await ligarVpn(raiz, 'rein', o)
  await andar(9 * MIN)
  assert.ok(!rede.log.includes('descer'))
  await andar(2 * MIN)
  assert.equal(rede.log.at(-1), 'descer', 'a VPN que só o botão ligou cai aos 10 min, como sempre')

  // E o botão de desligar segue sendo do Jean, mesmo com a atividade segurando — desde 13/12, com a confirmação dele.
  writeFileSync(marca, 'x')
  await ligarVpn(raiz, 'rein', o)
  rede.log.length = 0
  const semConfirmar = await desligarVpn(raiz, 'rein', o)
  assert.ok('status' in semConfirmar && semConfirmar.status === 409 && semConfirmar.codigo === 'atividade-viva', 'com a atividade da Reforma na VPN, pede confirmação')
  assert.deepEqual(rede.log, [], 'sem a confirmação, nada cai')
  await desligarVpn(raiz, 'rein', o, { mesmoComAtividadeViva: true })
  assert.deepEqual(rede.log, ['descer'], 'desligar à mão, confirmado, derruba')
})

// 13/12 (decisão do Jean): desligar à mão com atividade em curso pede confirmação; confirmado, a marca impede a ponte de religar até
// ele religar ou a atividade acabar. A ponte lê a marca pelo mesmo caminho (ponte/ambiente.mjs e src/main/estadoDaVpn.ts).
test('VPN (13/12): desligar com atividade em curso pede confirmação, grava a marca que a ponte lê e o ligar a apaga', async () => {
  const { raiz, rede, o } = await vpnDeTeste()
  criarProjeto(raiz, { nome: 'Reforma' })
  await salvarRede(raiz, 'reforma', { ...CFG, ligarNaAtividade: true }, rede.exec)
  criarProjeto(raiz, { nome: 'Outro' })
  await salvarRede(raiz, 'outro', { ...CFG, perfil: 'OutraVPN' }, rede.exec)
  const gravar = (apelido: string, estado: string) => {
    const pasta = join(raiz, 'atividades', `${apelido}-2026-12-13-x`)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido, slug: `${apelido}-2026-12-13-x`, titulo: `Atividade de ${apelido}`, estado }))
  }
  for (const slug of readdirSync(join(raiz, 'atividades'))) {
    const arq = join(raiz, 'atividades', slug, 'atividade.json')
    if (existsSync(arq)) writeFileSync(arq, JSON.stringify({ ...JSON.parse(readFileSync(arq, 'utf8')), estado: 'concluida' }))
  }
  const marca = join(raiz, '.cache', 'mikoshi-vpn-openvpn3-reinvpn.desligada-a-mao.json')
  assert.equal(marcaDesligadaAMao(raiz, CFG), marca, 'o caminho é o da ponte')
  assert.equal(marcaDesligadaAMao(raiz, { ...CFG, tipo: 'snx-rs', perfil: null }), join(raiz, '.cache', 'mikoshi-vpn-snx-rs.desligada-a-mao.json'))

  // Sem atividade em curso na VPN: desliga direto, sem marca. Atividade de projeto com OUTRO perfil não conta.
  gravar('outro', 'executando')
  await ligarVpn(raiz, 'rein', o)
  const direto = await desligarVpn(raiz, 'rein', o)
  assert.ok(!('status' in direto) && !direto.ligada && direto.desligadaAMao === null)
  assert.ok(!existsSync(marca), 'sem atividade na VPN, desligar não deixa marca')

  // Atividade da Reforma (mesmo perfil) em curso: a REIN pede confirmação, com o nome dela.
  gravar('reforma', 'spec')
  assert.deepEqual(atividadesNaVpn(raiz, CFG).map((a) => a.slug), ['reforma-2026-12-13-x'])
  await ligarVpn(raiz, 'rein', o)
  rede.log.length = 0
  const pede = await desligarVpn(raiz, 'rein', o)
  assert.ok('status' in pede && pede.status === 409 && pede.codigo === 'atividade-viva' && /Atividade de reforma/.test(pede.mensagem), JSON.stringify(pede))
  assert.deepEqual(rede.log, [])
  const desligou = await desligarVpn(raiz, 'rein', o, { mesmoComAtividadeViva: true })
  assert.deepEqual(rede.log, ['descer'])
  assert.ok(!('status' in desligou))
  assert.deepEqual(desligou.desligadaAMao?.atividades, ['reforma-2026-12-13-x'], 'o estado diz que foi à mão e com qual atividade')
  const gravada = JSON.parse(readFileSync(marca, 'utf8'))
  assert.deepEqual(gravada.atividades, [{ apelido: 'reforma', slug: 'reforma-2026-12-13-x' }])
  assert.equal(gravada.quando, desligou.desligadaAMao?.quando)
  const daReforma = await estadoDaVpn(raiz, 'reforma', o)
  assert.ok(!('status' in daReforma) && daReforma.ligaNaAbertura === true && daReforma.desligadaAMao !== null, 'a Reforma vê a opção dela e a mesma marca (a VPN é do perfil)')

  // A atividade acabou: a marca não vale mais (nem precisa ser apagada).
  gravar('reforma', 'concluida')
  assert.equal(((await estadoDaVpn(raiz, 'rein', o)) as { desligadaAMao: unknown }).desligadaAMao, null)
  // Ligou de novo: a marca sai.
  gravar('reforma', 'executando')
  assert.ok(((await estadoDaVpn(raiz, 'rein', o)) as { desligadaAMao: unknown }).desligadaAMao !== null)
  await ligarVpn(raiz, 'rein', o)
  assert.ok(!existsSync(marca), 'religar à mão apaga a marca: a atividade volta a poder ligar e segurar a VPN')
})

test('VPN (b): com tráfego acima do piso a cada conferência segue de pé depois de 30 min; só ruído abaixo do piso não segura', async () => {
  const { raiz, rede, o, andar } = await vpnDeTeste()
  await ligarVpn(raiz, 'rein', o)
  await andar(30 * MIN, TRAFEGO_PISO_BYTES)
  assert.ok(!rede.log.includes('descer'), '30 min de tráfego: segue de pé')
  assert.equal(((await estadoDaVpn(raiz, 'rein', o)) as { nossa: boolean }).nossa, true)
  // Ruído (keepalive, DNS, broadcast) abaixo do piso: não é uso, e a VPN cai 10 min depois do último tráfego de verdade.
  await andar(9 * MIN, TRAFEGO_PISO_BYTES - 1)
  assert.ok(!rede.log.includes('descer'))
  await andar(2 * MIN, TRAFEGO_PISO_BYTES - 1)
  assert.equal(rede.log.at(-1), 'descer', 'só ruído: cai 10 min depois da última ação')
})

test('VPN (c): o sinal de uso da tela aos 9 min anda o prazo; cai 10 min depois dele', async () => {
  const { raiz, rede, r, o, andar } = await vpnDeTeste()
  await ligarVpn(raiz, 'rein', o)
  await andar(9 * MIN)
  const sinal = usoDaTela(raiz, 'rein', o)
  assert.ok(sinal.ok)
  assert.equal(sinal.caiEm, new Date(r.agora().getTime() + 10 * MIN).toISOString())
  assert.equal(((await estadoDaVpn(raiz, 'rein', o)) as { caiEm: string }).caiEm, sinal.caiEm, 'o horário previsto anda a cada ação')
  await andar(9 * MIN)
  assert.ok(!rede.log.includes('descer'), '18 min depois de ligar, mas 9 depois do sinal: de pé')
  await andar(MIN)
  assert.equal(rede.log.at(-1), 'descer', '10 min depois do sinal: cai')
})

test('VPN (d): a VPN ligada por outro nunca é derrubada pela regra, nem o sinal da tela a adota', async () => {
  const { raiz, rede, o, andar } = await vpnDeTeste()
  await rede.exec.subir(CFG) // um agente, uma atividade ou um teste
  rede.log.length = 0
  rede.limites.length = 0
  await andar(40 * MIN)
  assert.deepEqual(rede.log, [], 'nem derruba nem mexe no prazo dela')
  assert.deepEqual(usoDaTela(raiz, 'rein', o), { ok: true, caiEm: null })
  await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: 'SELECT 1' }, o)
  await andar(40 * MIN)
  assert.deepEqual(rede.log, [], 'a consulta numa VPN que não é nossa também não rearma nem derruba')
  const estado = (await estadoDaVpn(raiz, 'rein', o)) as { ligada: boolean; nossa: boolean; caiEm: string | null }
  assert.deepEqual([estado.ligada, estado.nossa, estado.caiEm], [true, false, null])
})

test('VPN (e): a rede de segurança do script nunca fica abaixo do prazo ocioso e é rearmada enquanto a VPN é nossa', async () => {
  // O script derruba VPN_REDE_SEGURANCA_S depois do último `subir`; o último `subir` tem no máximo RENOVAR + CONFERÊNCIA de idade.
  assert.ok(VPN_REDE_SEGURANCA_S * 1000 > VPN_OCIOSA_MS + RENOVAR_VPN_MS + CONFERENCIA_VPN_MS, 'sobra folga sobre o prazo ocioso')
  assert.ok(RENOVAR_VPN_MS + CONFERENCIA_VPN_MS < 5 * MIN, 'o vpn.sh do snx-rs (5 min fixos) também é rearmado a tempo')
  const { raiz, rede, o, andar } = await vpnDeTeste()
  await ligarVpn(raiz, 'rein', o)
  assert.deepEqual(rede.limites, [VPN_REDE_SEGURANCA_S], 'subiu pedindo a rede de segurança de 15 min')
  await andar(30 * MIN, TRAFEGO_PISO_BYTES) // só tráfego: ninguém clica, e o script não pode derrubar por conta própria
  const rearmes = rede.limites.length - 1
  assert.ok(rearmes >= 7, `30 min de uso rearmam a cada ~4 min (foram ${rearmes})`)
  assert.ok(rede.limites.every((l) => l !== undefined && l * 1000 > VPN_OCIOSA_MS), 'todo `subir` leva um limite acima de 10 min')
})

test('VPN (f): ler o estado sozinho, ou a tela sem sinal, não renova o prazo', async () => {
  const { raiz, rede, o, andar } = await vpnDeTeste()
  await ligarVpn(raiz, 'rein', o)
  const antes = ((await estadoDaVpn(raiz, 'rein', o)) as { caiEm: string }).caiEm
  for (let i = 0; i < 30; i++) {
    // O botão relê o estado a cada 20 s; aqui uma leitura por conferência basta para provar que ler não adia.
    await andar(CONFERENCIA_VPN_MS)
    assert.equal(((await estadoDaVpn(raiz, 'rein', o)) as { caiEm: string | null }).caiEm ?? antes, antes, 'o horário previsto não anda sozinho')
    if (rede.log.includes('descer')) break
  }
  assert.equal(rede.log.at(-1), 'descer', 'só leitura: cai 10 min depois do ligar')
})

test('VPN: conferência que vê o túnel fora larga a posse; contador de bytes que recomeça não é uso', async () => {
  const { raiz, rede, o, andar } = await vpnDeTeste()
  await ligarVpn(raiz, 'rein', o)
  await andar(MIN, TRAFEGO_PISO_BYTES)
  await rede.exec.descer(CFG) // caiu por outro lado (o script, outra aba)
  rede.log.length = 0
  await andar(11 * MIN)
  assert.deepEqual(rede.log, [], 'não derruba de novo nem diz "inatividade" por uma queda que não foi a regra')
  const estado = (await estadoDaVpn(raiz, 'rein', o)) as { nossa: boolean; desligadaPorInatividadeEm: string | null }
  assert.deepEqual([estado.nossa, estado.desligadaPorInatividadeEm], [false, null])
})

test('tráfego do túnel: soma rx e tx de /sys/class/net/<interface>/statistics; nome estranho e interface ausente dão null', () => {
  const base = raizTemporaria()
  mkdirSync(join(base, 'tun0', 'statistics'), { recursive: true })
  writeFileSync(join(base, 'tun0', 'statistics', 'rx_bytes'), '1000\n')
  writeFileSync(join(base, 'tun0', 'statistics', 'tx_bytes'), '234\n')
  assert.equal(lerTrafegoDe('tun0', base), 1234)
  assert.equal(lerTrafegoDe('tun9', base), null)
  assert.equal(lerTrafegoDe('../tun0', base), null, 'o nome vem de saída de script: nunca sai da pasta')
})

test('rota do sinal de uso da tela: precisa da chave e só adia a VPN que é da web', async () => {
  const raiz = await projetoComBanco()
  const rede = redeFalsa()
  await salvarRede(raiz, 'rein', CFG, rede.exec)
  const falsa = consultaFalsa(() => ({ ok: true, colunas: ['a'], linhas: [['1']], cortado: false }))
  const base = await servidor(raiz, { consulta: falsa.exec, rede: rede.exec })
  const post = (a: string) => fetch(`${base}/api/projetos/rein/vpn/${a}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  assert.deepEqual(await (await post('uso')).json(), { ok: true, caiEm: null }, 'sem VPN nossa: nada a adiar')
  await post('ligar')
  const uso = (await (await post('uso')).json()) as { ok: boolean; caiEm: string }
  assert.ok(uso.ok && Date.parse(uso.caiEm) > Date.now())
  await post('desligar')
  const sem = await servidor(raiz, { autorizar: false, consulta: falsa.exec, rede: rede.exec })
  assert.equal((await fetch(`${sem}/api/projetos/rein/vpn/uso`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401)
})

test('erro do MariaDB: sai a consulta ecoada, fica a linha do ERROR', () => {
  const eco = "--------------\nSELECT * FROM x LIMIT 1\n--------------\n\nERROR 1146 (42S02) at line 1: Table 'teste05.x' doesn't exist\n"
  assert.equal(erroDoMariadb(eco), "ERROR 1146 (42S02) at line 1: Table 'teste05.x' doesn't exist")
  assert.equal(erroDoMariadb('cliente saiu com 1'), 'cliente saiu com 1')
})

test('escrita: prévia desfaz e diz quantas linhas; gravar só depois da prévia da mesma instrução; produção fica só leitura; o registro marca', async () => {
  const raiz = await projetoComBanco()
  const v = (nome: string, valor: string, segredo = false) => assert.deepEqual(salvarVariavel(raiz, 'rein', { acao: 'salvar', nome, ambiente: 'prod', grupo: 'banco', descricao: 't', segredo, valor }), { ok: true })
  v('PROD_DB_HOST', '10.0.0.1')
  v('PROD_DB_BASE', 'ctrle7')
  v('PROD_DB_USUARIO', 'app')
  v('PROD_DB_SENHA', 'outra', true)
  v('PROD_DB_TIPO', 'mariadb')
  const rede = redeFalsa()
  const falsa = consultaFalsa((_sql, _max, modo) => (modo === 'leitura' ? { ok: true, colunas: ['a'], linhas: [['1']], cortado: false } : { ok: true, colunas: [], linhas: [], cortado: false, afetadas: 3 }))
  let agora = new Date('2026-10-31T15:00:00Z')
  const o = { consulta: falsa.exec, rede: rede.exec, banco: bancoDisponivel, ociosaMs: 60_000, agora: () => agora }
  const UPD = "UPDATE os3_os SET status = 'fechada' WHERE os_id = 7"

  // Produção: a escrita não chega ao banco.
  const prod = await consultarNoConsole(raiz, 'rein', { prefixo: 'PROD_', sql: UPD }, o)
  assert.ok(!prod.ok && prod.status === 409 && prod.codigo === 'so-leitura')
  const amb = await ambientesDoConsole(raiz, 'rein', bancoDisponivel)
  assert.ok(amb.ok)
  assert.deepEqual(amb.ambientes.map((a) => [a.prefixo, a.escrita]), [['DEV_', true], ['HML_', true], ['PROD_', false]])

  // Gravar sem prévia: recusado, sem tocar no banco.
  const cedo = await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: UPD, gravar: true }, o)
  assert.ok(!cedo.ok && cedo.codigo === 'sem-previa')
  assert.equal(falsa.chamadas.length, 0)

  // Prévia: roda em modo prévia e volta o que mudaria.
  const previa = await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: UPD + ';' }, o)
  assert.ok(previa.ok)
  assert.deepEqual(previa.resultado.escrita, { modo: 'previa', afetadas: 3, tabela: 'os3_os', semWhere: false })
  assert.deepEqual(falsa.chamadas.map((c) => c.modo), ['previa'])

  // Outra instrução não aproveita a prévia; a mesma (sem o ";") grava, uma vez.
  const outra = await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: UPD.replace('7', '8'), gravar: true }, o)
  assert.ok(!outra.ok && outra.codigo === 'sem-previa')
  const gravada = await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: UPD, gravar: true }, o)
  assert.ok(gravada.ok)
  assert.deepEqual(gravada.resultado.escrita, { modo: 'gravada', afetadas: 3, tabela: 'os3_os', semWhere: false })
  const deNovo = await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: UPD, gravar: true }, o)
  assert.ok(!deNovo.ok && deNovo.codigo === 'sem-previa', 'a prévia vale para um gravar só')

  // A prévia vence em 10 minutos.
  await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: UPD }, o)
  agora = new Date(agora.getTime() + PREVIA_VALE_MS + 1000)
  const vencida = await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: UPD, gravar: true }, o)
  assert.ok(!vencida.ok && vencida.codigo === 'sem-previa')

  // A leitura continua em modo leitura; o registro marca prévia e gravada com as linhas afetadas.
  await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_', sql: 'SELECT 1' }, o)
  assert.equal(falsa.chamadas.at(-1)!.modo, 'leitura')
  const log = readFileSync(join(raiz, 'mikoshi-web', 'consultas', 'rein.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(log.map((l) => [l.escrita ?? 'leitura', l.afetadas ?? l.linhas]), [['previa', 3], ['gravada', 3], ['previa', 3], ['leitura', 1]])
})

test('escrita: DEV_ e HML_ escrevem; segundo banco (HML_CORE_, DEV_X_) desligado só lê, e a leitura nele funciona', async () => {
  const raiz = await projetoComBanco()
  const v = (nome: string, valor: string, segredo = false, ambiente = 'hml') => assert.deepEqual(salvarVariavel(raiz, 'rein', { acao: 'salvar', nome, ambiente, grupo: 'banco', descricao: 't', segredo, valor }), { ok: true })
  v('HML_CORE_DB_HOST', '192.168.2.89')
  v('HML_CORE_DB_BASE', 'core')
  v('HML_CORE_DB_USUARIO', 'leitor')
  v('HML_CORE_DB_SENHA', SENHA, true)
  v('HML_CORE_DB_TIPO', 'mariadb')
  v('DEV_X_DB_HOST', '192.168.2.91', false, 'dev')
  const amb = await ambientesDoConsole(raiz, 'rein', bancoDisponivel)
  assert.ok(amb.ok)
  assert.deepEqual(amb.ambientes.map((a) => [a.prefixo, a.escrita]).sort(), [['DEV_', true], ['DEV_X_', false], ['HML_', true], ['HML_CORE_', false]])

  const falsa = consultaFalsa((_sql, _max, modo) => (modo === 'leitura' ? { ok: true, colunas: ['a'], linhas: [['1']], cortado: false } : { ok: true, colunas: [], linhas: [], cortado: false, afetadas: 3 }))
  const o = { consulta: falsa.exec, rede: redeFalsa().exec, banco: bancoDisponivel, ociosaMs: 60_000 }
  const UPD = "UPDATE os3_os SET status = 'fechada' WHERE os_id = 7"
  const previa = await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_CORE_', sql: UPD }, o)
  assert.ok(!previa.ok && previa.status === 409 && previa.codigo === 'so-leitura')
  const gravar = await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_CORE_', sql: UPD, gravar: true }, o)
  assert.ok(!gravar.ok && gravar.status === 409 && gravar.codigo === 'so-leitura')
  assert.equal(previa.mensagem, 'Este ambiente é só leitura. A escrita vale nos bancos principais de DEV e HML; num segundo banco deles, só depois de ligada em Configuração → Base de dados.')
  assert.equal(falsa.chamadas.length, 0, 'a escrita recusada não chega ao banco')
  const leitura = await consultarNoConsole(raiz, 'rein', { prefixo: 'HML_CORE_', sql: 'SELECT 1' }, o)
  assert.ok(leitura.ok)
  assert.equal(falsa.chamadas.at(-1)!.modo, 'leitura')
})

test('regra da escrita: principal sempre; segundo banco só com DB_ESCRITA=sim; produção e geral nunca, nem com a variável', () => {
  for (const p of ['DEV_', 'HML_']) {
    for (const v of [null, 'sim', 'nao']) assert.equal(aceitaEscrita(p, v), true, `${p} ${v}`)
    assert.equal(escritaConfiguravel(p), false, p)
  }
  for (const p of ['HML_CORE_', 'DEV_X_', 'HML_A_B_']) {
    assert.equal(escritaConfiguravel(p), true, p)
    for (const v of ['sim', ' SIM ', 'Sim']) assert.equal(aceitaEscrita(p, v), true, `${p} ${v}`)
    for (const v of [null, undefined, '', 'nao', 's', '1', 'true', 'simm']) assert.equal(aceitaEscrita(p, v), false, `${p} ${v}`)
  }
  for (const p of ['PROD_', 'PROD_CORE_', '', 'CORE_', 'HML', 'HMLX_', 'HML__', 'XHML_CORE_', 'PROD_HML_', 'HML_core_']) {
    assert.equal(escritaConfiguravel(p), false, p)
    assert.equal(aceitaEscrita(p, 'sim'), false, p)
  }
})

/** Um segundo banco de homologação, produção e geral, os três completos. */
function somarBancos(raiz: string) {
  for (const [prefixo, ambiente] of [['HML_CORE_', 'hml'], ['PROD_', 'prod'], ['', 'geral']] as const)
    for (const [campo, valor] of [['HOST', '10.0.0.1'], ['BASE', 'core'], ['USUARIO', 'app'], ['SENHA', SENHA], ['TIPO', 'mariadb']] as const)
      assert.deepEqual(salvarVariavel(raiz, 'rein', { acao: 'salvar', nome: `${prefixo}DB_${campo}`, ambiente, grupo: 'banco', descricao: 't', segredo: campo === 'SENHA', valor }), { ok: true })
}

test('rota da escrita: liga e desliga o segundo banco; o console e os ambientes acompanham; o resto recusa; sem a chave nada', async () => {
  const raiz = await projetoComBanco()
  somarBancos(raiz)
  const rede = redeFalsa()
  const falsa = consultaFalsa((_sql, _max, modo) => (modo === 'leitura' ? { ok: true, colunas: ['a'], linhas: [['1']], cortado: false } : { ok: true, colunas: [], linhas: [], cortado: false, afetadas: 3 }))
  const base = await servidor(raiz, { consulta: falsa.exec, rede: rede.exec })
  const mudar = (corpo: unknown, onde = base, projeto = 'rein') => fetch(`${onde}/api/projetos/${projeto}/banco/escrita`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  const UPD = "UPDATE os3_os SET status = 'fechada' WHERE os_id = 7"
  const escrever = (gravar = false, prefixo = 'HML_CORE_') => postar(base, 'consulta', { prefixo, sql: UPD, gravar })
  const marcas = async () => {
    const amb = (await (await fetch(`${base}/api/projetos/rein/console-banco`)).json()) as { ambientes: { prefixo: string; escrita: boolean }[] }
    return Object.fromEntries(amb.ambientes.map((a) => [a.prefixo, a.escrita]))
  }
  const env = () => readFileSync(join(raiz, 'acessos/rein/segredos.env'), 'utf8')

  assert.equal((await marcas())['HML_CORE_'], false)
  assert.equal((await escrever()).status, 409)

  const ligou = await mudar({ prefixo: 'HML_CORE_', escrita: true })
  assert.equal(ligou.status, 200)
  const estado = (await ligou.json()) as { conjuntos: { prefixo: string; escrita: boolean; escritaConfiguravel: boolean }[]; vpn: string; tiposDisponiveis: string[] }
  assert.deepEqual(estado.tiposDisponiveis, ['mariadb', 'sqlserver'])
  assert.deepEqual(
    estado.conjuntos.map((c) => [c.prefixo, c.escrita, c.escritaConfiguravel]).sort(),
    [['', false, false], ['DEV_', true, false], ['HML_', true, false], ['HML_CORE_', true, true], ['PROD_', false, false]]
  )
  assert.ok(!JSON.stringify(estado).includes(SENHA), 'a senha nunca sai')
  assert.match(env(), /^HML_CORE_DB_ESCRITA='sim'$/m)
  assert.equal((await marcas())['HML_CORE_'], true)
  assert.equal((await escrever()).status, 200)
  assert.equal((await escrever(true)).status, 200)
  assert.deepEqual(falsa.chamadas.map((c) => c.modo), ['previa', 'gravar'])

  // Desligar tira a variável, e uma prévia que ficou não vale para gravar.
  assert.equal((await escrever()).status, 200)
  assert.equal((await mudar({ prefixo: 'HML_CORE_', escrita: false })).status, 200)
  assert.doesNotMatch(env(), /DB_ESCRITA/)
  assert.equal((await marcas())['HML_CORE_'], false)
  const recusada = await escrever(true)
  assert.equal(recusada.status, 409)
  assert.equal(((await recusada.json()) as { erro: string }).erro, 'so-leitura')
  assert.equal(falsa.chamadas.length, 3)

  // Principal, produção e geral não se configuram; a variável posta à mão em produção e no geral não libera nada.
  for (const prefixo of ['DEV_', 'HML_', 'PROD_', '']) {
    const r = await mudar({ prefixo, escrita: true })
    assert.equal(r.status, 409, prefixo)
    assert.match(((await r.json()) as { mensagem: string }).mensagem, /não se configura/)
  }
  assert.doesNotMatch(env(), /DB_ESCRITA/)
  for (const nome of ['PROD_DB_ESCRITA', 'DB_ESCRITA'])
    assert.deepEqual(salvarVariavel(raiz, 'rein', { acao: 'salvar', nome, ambiente: 'prod', grupo: 'banco', descricao: 't', segredo: false, valor: 'sim' }), { ok: true })
  assert.deepEqual(conjuntosDoProjeto(raiz, 'rein').filter((c) => c.prefixo === '' || c.prefixo === 'PROD_').map((c) => c.escrita), [false, false])
  for (const prefixo of ['PROD_', '']) assert.equal((await escrever(false, prefixo)).status, 409, prefixo)

  assert.equal((await mudar({ prefixo: 'HML_NAO_', escrita: true })).status, 404)
  assert.equal((await mudar({ prefixo: 'HML_CORE_', escrita: 'sim' })).status, 400)
  assert.equal((await mudar({ prefixo: 'HML_CORE_', escrita: true }, base, 'nao-existe')).status, 404)
  const sem = await servidor(raiz, { autorizar: false, consulta: falsa.exec, rede: rede.exec })
  assert.equal((await mudar({ prefixo: 'HML_CORE_', escrita: true }, sem)).status, 401)
  const deFora = await fetch(`${base}/api/projetos/rein/banco/escrita`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://outro.example' }, body: '{}' })
  assert.equal(deFora.status, 403)
  assert.doesNotMatch(env(), /HML_CORE_DB_ESCRITA/)

  const log = readFileSync(join(raiz, 'mikoshi-web', 'consultas', 'rein.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(log.filter((l) => l.acao).map((l) => [l.acao, l.prefixo]), [['escrita-ligada', 'HML_CORE_'], ['escrita-desligada', 'HML_CORE_']])
})

test('botão VPN: estado, ligar (sobe ou adota e rearma), desligar; erro de subida fica vermelho até dar certo; sem a chave nada', async () => {
  const raiz = await projetoComBanco()
  const rede = redeFalsa()
  const cfgRede = { tipo: 'openvpn3' as const, perfil: 'ReinVPN', alvos: [], ligarNaAtividade: false }
  const falsa = consultaFalsa(() => ({ ok: true, colunas: ['a'], linhas: [['1']], cortado: false }))
  const base = await servidor(raiz, { consulta: falsa.exec, rede: rede.exec })
  const estado = async () => (await (await fetch(`${base}/api/projetos/rein/vpn`)).json()) as { tipo: string; nome: string | null; ligada: boolean; nossa: boolean; caiEm: string | null; erro: string | null; desligadaPorInatividadeEm: string | null }
  const acao = (a: string, corpo = '{}') => fetch(`${base}/api/projetos/rein/vpn/${a}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corpo })
  // As fixtures têm uma atividade da REIN em curso: desligar pede a confirmação do Jean (13/12), que a tela manda assim.
  const CONFIRMADO = JSON.stringify({ mesmoComAtividadeViva: true })

  // Sem VPN configurada: o botão não aparece (tipo "nenhuma") e ligar é recusado.
  assert.equal((await estado()).tipo, 'nenhuma')
  assert.equal((await acao('ligar')).status, 409)

  await salvarRede(raiz, 'rein', cfgRede, rede.exec)
  rede.log.length = 0
  assert.deepEqual(await estado(), { tipo: 'openvpn3', nome: 'ReinVPN', ligada: false, nossa: false, caiEm: null, erro: null, desligadaPorInatividadeEm: null, ligaNaAbertura: false, desligadaAMao: null })
  const ligou = (await (await acao('ligar')).json()) as Awaited<ReturnType<typeof estado>>
  assert.deepEqual([ligou.ligada, ligou.nossa, ligou.erro], [true, true, null])
  assert.ok(ligou.caiEm && Date.parse(ligou.caiEm) > Date.now(), 'diz quando cai sozinha')
  assert.deepEqual(rede.log, ['subir ReinVPN'])
  // Ligar de novo com ela de pé só rearma o homem-morto (um subir a mais, sem cair).
  await acao('ligar')
  assert.deepEqual(rede.log, ['subir ReinVPN', 'subir ReinVPN'])
  const recusou = await acao('desligar')
  assert.equal(recusou.status, 409, 'com atividade em curso, desligar sem confirmação é recusado')
  assert.match(((await recusou.json()) as { mensagem: string }).mensagem, /Tarefas vencidas|rein-2026-10-27/i, 'a recusa diz qual atividade perde a VPN')
  assert.equal(rede.log.at(-1), 'subir ReinVPN', 'e nada caiu')
  const desligou = (await (await acao('desligar', CONFIRMADO)).json()) as Awaited<ReturnType<typeof estado>> & { desligadaAMao: { atividades: string[] } | null }
  assert.deepEqual([desligou.ligada, desligou.nossa, desligou.caiEm], [false, false, null])
  assert.equal(rede.log.at(-1), 'descer')
  assert.deepEqual(desligou.desligadaAMao?.atividades, ['rein-2026-10-27-tarefas-vencidas-na-listagem'], 'confirmado, fica a marca com a atividade que perdeu a VPN')

  // De pé por outro: aparece ligada, mas não é da web; ligar adota.
  await rede.exec.subir(cfgRede)
  assert.deepEqual([(await estado()).ligada, (await estado()).nossa], [true, false])
  assert.equal(((await (await acao('ligar')).json()) as { nossa: boolean }).nossa, true)
  await acao('desligar', CONFIRMADO)

  // A subida que falha deixa o erro até a próxima subida boa.
  const subirBom = rede.exec.subir
  rede.exec.subir = async () => ({ ok: false, linhas: ['VPN ReinVPN: não conectou em 60 s.'] })
  const falhou = await acao('ligar')
  assert.equal(falhou.status, 503)
  assert.deepEqual([(await estado()).ligada, (await estado()).erro], [false, 'VPN ReinVPN: não conectou em 60 s.'])
  rede.exec.subir = subirBom
  await acao('ligar')
  assert.equal((await estado()).erro, null)
  await acao('desligar', CONFIRMADO)

  // Sem a chave: nem o estado, nem ligar.
  const sem = await servidor(raiz, { autorizar: false, consulta: falsa.exec, rede: rede.exec })
  assert.equal((await fetch(`${sem}/api/projetos/rein/vpn`)).status, 401)
  assert.equal((await fetch(`${sem}/api/projetos/rein/vpn/ligar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401)
})
