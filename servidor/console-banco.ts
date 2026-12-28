// A gaveta Banco (31/10): um console SQL na web, para o banco de cada ambiente do projeto (as variáveis `<prefixo>DB_*` da
// Configuração → Base de dados, as mesmas do "Testar conexão"). A tela lista os ambientes, mostra as tabelas e colunas e roda
// consultas; este módulo é o lado do servidor.
//
// A escrita (fase 3, pedido do Jean em 31/10) vale só em DEV_ e HML_ (e num segundo banco deles em que o dono a ligou,
// servidor/banco.ts#aceitaEscrita) e só INSERT, UPDATE, DELETE (e REPLACE no MariaDB), uma
// instrução por vez; DROP, ALTER, TRUNCATE, CREATE e afins continuam fora em qualquer ambiente. Ela anda em dois passos: a
// PRÉVIA roda a instrução numa transação e desfaz (a tela mostra quantas linhas ela muda), e o GRAVAR roda de novo com COMMIT —
// e só aceita a mesma instrução que teve prévia nos últimos 10 minutos, para uma chamada solta à rota não gravar às cegas.
// A prévia só é confiável em tabela com transação (InnoDB; no SQL Server, todas): na REIN as 313 tabelas são InnoDB (31/10).
//
// A leitura, em três camadas:
//   1. a GUARDA (`guardaDoConsole`): uma instrução só, SELECT ou WITH, sem comentário, sem INTO, sem palavra de escrita, de
//      administração ou de leitura de arquivo — as mesmas regras da guarda dos agentes (mikoshi, src/main/ambientes.ts#guardaSql),
//      menos o LIMIT/TOP obrigatório: aqui o servidor corta as linhas;
//   2. a TRANSAÇÃO: no MariaDB a consulta roda dentro de `START TRANSACTION READ ONLY` e termina em ROLLBACK; no SQL Server,
//      dentro de uma transação desfeita no fim;
//   3. o CORTE: no MariaDB `sql_select_limit`, no SQL Server o PHP para de ler — no máximo MAX_LINHAS voltam.
// A senha nunca vai na linha de comando: no MariaDB vai num arquivo de opções 600 apagado no fim; no SQL Server, e a consulta
// também, vão pelo ambiente do processo do PHP. Toda mensagem de erro passa pelo filtro que troca a senha por ••••.
//
// A VPN do projeto sobe na primeira consulta (ou no botão da tela) e fica de pé enquanto houver AÇÃO: consulta no console,
// tráfego pelo túnel ou o Jean mexendo na tela do projeto. Passados `VPN_OCIOSA_MS` sem nenhuma, a conferência periódica
// (`conferirVpns`) a derruba e guarda o motivo. O desligamento automático do script (o "homem-morto") fica só como rede de
// segurança para o serviço morrer com a VPN de pé: maior que o prazo ocioso e rearmado por nós enquanto a VPN é nossa.
// O LOTE (28/12, decisão do Jean): até 20 escritas que só fazem sentido juntas (limpar massa de teste) numa transação só, tudo ou
// nada (`gravarLoteNoConsole`). Instrução por instrução, uma conexão caída no meio deixava o dado pela metade (duas vezes no dia).
// Vale só onde a escrita acima vale, com a mesma guarda, só no MariaDB. Cada instrução diz quantas linhas espera mudar: a prévia roda
// sempre, e a gravação tem, dentro da própria transação, uma guarda que dá erro antes do COMMIT se algum número for outro.
//
// Cada consulta vai para `mikoshi-web/consultas/<projeto>.jsonl` (quando, ambiente, SQL, linhas, tempo),
// e o liga/desliga da escrita de um segundo banco também.
// Todas as rotas pedem a chave do navegador liberado (o dado do banco é do cliente).

import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type AmbienteDoConsole, type ColunaDoEsquema, type ConfigRede, ESTADOS_ATIVOS, type EstadoAtividade, type EstadoBanco, type EstadoDaVpn, type ResultadoDoConsole, type ResultadoDoLote, type TabelaDoEsquema, type TipoBanco } from '../compartilhado/tipos.ts'
import { BASE_RE, conjuntosDoProjeto, type Credenciais, estadoBanco, type ExecutorBanco, HOST_RE, NOME_TIPO, opcaoMariadb, PORTA_PADRAO } from './banco.ts'
import { lerProjetos } from './projetos.ts'
import { type ExecutorRede, lerConfigRede } from './rede.ts'
import { salvarVariavel, valoresDoProjeto } from './variaveis.ts'

export const MAX_LINHAS = 500
/** O teto de uma célula na tela: um texto maior chega cortado (a tela diz que cortou). */
export const TETO_DA_CELULA = 4000
export const LIMITE_SQL = 20_000
/**
 * Quanto a VPN ligada pela web fica de pé sem NENHUMA ação (consulta, tráfego, tela em uso). Pedido do Jean (20/11): os 5 min
 * fixos derrubavam a VPN no meio do trabalho; agora ela dura enquanto ele (ou a rede) a usa.
 */
export const VPN_OCIOSA_MS = 10 * 60_000
/** De quanto em quanto tempo o servidor confere o tráfego e o prazo ocioso das VPNs que a web segura. */
export const CONFERENCIA_VPN_MS = 30_000
/**
 * O desligamento automático do script (VPN_LIMITE, em segundos) enquanto a VPN é nossa. Precisa ser MAIOR que o prazo ocioso
 * mais o intervalo de rearme e a conferência, senão o script derrubaria a VPN antes da regra dos 10 min (ver o teste).
 */
export const VPN_REDE_SEGURANCA_S = 15 * 60
/**
 * De quanto em quanto tempo rearmamos esse desligamento do script enquanto a VPN é nossa. O vpn.sh do snx-rs tem o dele fixo
 * em 5 min (não aceita VPN_LIMITE): 4 min + a conferência de 30 s cabem nele.
 */
export const RENOVAR_VPN_MS = 4 * 60_000
/**
 * Quantos bytes (rx + tx) por conferência o túnel precisa mexer para contar como uso. O keepalive do openvpn3 corre dentro do
 * canal UDP e nem aparece na interface do túnel. Medido na VPS em 20/11, com a VPN da REIN de pé durante uma atividade, em
 * janelas de 30 s: 0 bytes com o túnel parado; de 430 a 1.340 bytes em janelas sem trabalho visível (resto de conexão ou
 * keepalive de conexão aberta, não identificado); de 2,9 a 9,1 KiB com uso. 2 KiB separa os dois grupos: conexão esquecida
 * aberta não segura a VPN, e uma consulta, um ssh ou um curl seguram. Se o ruído de outro cliente passar disso, o número sobe aqui.
 */
export const TRAFEGO_PISO_BYTES = 2048

export type DialetoSql = 'mariadb' | 'sqlserver'

/** Quanto tempo a prévia de uma escrita vale para o "Gravar". */
export const PREVIA_VALE_MS = 10 * 60_000

export type Recusa = { ok: false; status: 400 | 404 | 409 | 500 | 502 | 503; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

// ------------------------------------------------------------------ a guarda

/** As mesmas da guarda dos agentes: escrita, permissão, administração, tempo, outra fonte de dados e troca de contexto. */
const PALAVRAS_PROIBIDAS = ['INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'TRUNCATE', 'MERGE', 'GRANT', 'REVOKE', 'DENY', 'BACKUP', 'RESTORE', 'SHUTDOWN', 'RECONFIGURE', 'DBCC', 'KILL', 'WAITFOR', 'OPENROWSET', 'OPENQUERY', 'OPENDATASOURCE', 'BULK', 'CREATE', 'USE', 'EXEC', 'EXECUTE']
/** No MariaDB/MySQL: ler arquivo do servidor, segurar a conexão, travar. */
const PALAVRAS_PROIBIDAS_MARIADB = ['LOAD_FILE', 'SLEEP', 'BENCHMARK', 'GET_LOCK', 'RELEASE_LOCK', 'RELEASE_ALL_LOCKS', 'LOCK']

/** As palavras de escrita que a escrita do console aceita (o resto da lista continua proibido nela). */
const DML = ['INSERT', 'UPDATE', 'DELETE']

/** A instrução guardada: uma leitura, ou uma escrita com a tabela que ela muda (quando dá para ler) e se falta o WHERE. */
export type Instrucao = { ok: true; sql: string; tipo: 'leitura' } | { ok: true; sql: string; tipo: 'escrita'; tabela: string | null; semWhere: boolean }

// O nome de uma tabela como aparece depois de INTO/UPDATE/FROM: `a`, [a], a, com esquema opcional (b.a).
const PARTE = String.raw`(?:\x60[^\x60]+\x60|\[[^\]]+\]|[\w$]+)`
const NOME = String.raw`(${PARTE}(?:\s*\.\s*${PARTE})?)`
const ALVO_DA_ESCRITA = [
  new RegExp(String.raw`^(?:INSERT|REPLACE)\s+(?:(?:LOW_PRIORITY|DELAYED|HIGH_PRIORITY|IGNORE)\s+)*(?:INTO\s+)?${NOME}`, 'i'),
  new RegExp(String.raw`^UPDATE\s+(?:(?:LOW_PRIORITY|IGNORE)\s+)*(?:TOP\s*\(\s*\d+\s*\)\s*)?${NOME}`, 'i'),
  new RegExp(String.raw`^DELETE\s+(?:(?:LOW_PRIORITY|QUICK|IGNORE)\s+)*(?:TOP\s*\(\s*\d+\s*\)\s*)?(?:FROM\s+)?${NOME}`, 'i')
]
const semAspas = (nome: string) => nome.replace(/[\x60[\]\s]/g, '')

/**
 * O texto FORA das aspas de um SQL do MariaDB, ou o motivo da recusa. O cliente `mariadb` obedece a comandos de barra (`\r` reconecta,
 * e o que vem depois roda em autocommit, até em modo leitura; `\!` abre um shell) e uma aspa aberta engole o resto do script. Dentro
 * de aspas a barra é escape e continua valendo. Serve também para procurar palavra sem cair no conteúdo de um texto.
 */
function foraDasAspas(sql: string): { motivo: string } | { semTextos: string } {
  let semTextos = ''
  let aspa = ''
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]!
    if (aspa) {
      if (ch === '\\' && aspa !== '`') i++
      else if (ch === aspa) {
        aspa = ''
        semTextos += ' '
      }
    } else if (ch === "'" || ch === '"' || ch === '`') aspa = ch
    else if (ch === '\\') return { motivo: 'Barra invertida fora de aspas não é aceita: é comando do cliente do banco.' }
    else semTextos += ch
  }
  return aspa ? { motivo: 'Há uma aspa aberta: feche o texto antes de rodar.' } : { semTextos }
}

/**
 * A instrução do console, ou o motivo da recusa (a tela mostra o motivo). Aceita um `;` no fim (é o hábito), não aceita um no
 * meio. A leitura é SELECT/WITH e não exige LIMIT/TOP (quem corta as linhas é o servidor); a escrita é INSERT, UPDATE ou DELETE
 * (e REPLACE no MariaDB) — se o ambiente aceita escrita, quem decide é `consultarNoConsole`.
 */
export function guardaDoConsole(sql: unknown, dialeto: DialetoSql): Instrucao | { ok: false; motivo: string } {
  if (typeof sql !== 'string') return { ok: false, motivo: 'Escreva a consulta.' }
  const q = sql.trim().replace(/;\s*$/, '').trim()
  if (!q) return { ok: false, motivo: 'Escreva a consulta.' }
  if (q.length > LIMITE_SQL) return { ok: false, motivo: `Consulta longa demais (${q.length} caracteres; o limite é ${LIMITE_SQL}).` }
  if (q.includes(';')) return { ok: false, motivo: 'Uma instrução por vez: sem ";" no meio.' }
  if (q.includes('--') || q.includes('/*') || q.includes('*/') || (dialeto === 'mariadb' && q.includes('#'))) return { ok: false, motivo: 'Tire os comentários: o console não aceita comentário (ele pode esconder o que a consulta faz).' }
  if (dialeto === 'mariadb') {
    const f = foraDasAspas(q)
    if ('motivo' in f) return { ok: false, motivo: f.motivo }
  }
  const leitura = /^(?:SELECT|WITH)\b/i.test(q)
  const escrita = new RegExp(`^(?:INSERT|UPDATE|DELETE${dialeto === 'mariadb' ? '|REPLACE' : ''})\\b`, 'i').test(q)
  if (!leitura && !escrita) return { ok: false, motivo: 'O console lê com SELECT ou WITH e escreve (onde o ambiente aceita escrita) com INSERT, UPDATE ou DELETE. DROP, ALTER, TRUNCATE, CREATE e afins ficam fora.' }
  if (leitura && /\bINTO\b/i.test(q)) return { ok: false, motivo: 'Sem INTO: "SELECT … INTO" cria tabela ou arquivo.' }
  if (escrita && /\bINTO\s+(?:OUT|DUMP)FILE\b/i.test(q)) return { ok: false, motivo: 'Sem INTO OUTFILE/DUMPFILE: grava arquivo no servidor do banco.' }
  for (const p of PALAVRAS_PROIBIDAS) {
    if (escrita && DML.includes(p)) continue
    if (new RegExp(`\\b${p}\\b`, 'i').test(q)) return { ok: false, motivo: leitura ? `Só leitura: "${p}" não é aceito (mesmo dentro de texto).` : `"${p}" não é aceito: a escrita do console é só INSERT, UPDATE e DELETE (mesmo dentro de texto).` }
  }
  if (dialeto === 'mariadb') {
    for (const p of PALAVRAS_PROIBIDAS_MARIADB) if (new RegExp(`\\b${p}\\b`, 'i').test(q)) return { ok: false, motivo: `"${p}" não é aceito: no MariaDB lê arquivo, segura a conexão ou trava linha.` }
    if (/(?:\bmysql\b|`mysql`)\s*\./i.test(q)) return { ok: false, motivo: 'O esquema "mysql" (usuários e senhas do banco) fica fora.' }
  } else {
    if (/\bsp_\w*/i.test(q)) return { ok: false, motivo: 'Sem stored procedure (sp_…): ela pode escrever.' }
    if (/\bxp_\w*/i.test(q)) return { ok: false, motivo: 'Sem procedure estendida (xp_…): ela roda fora do banco.' }
  }
  if (leitura) return { ok: true, sql: q, tipo: 'leitura' }
  const alvo = ALVO_DA_ESCRITA.map((re) => re.exec(q)).find(Boolean)
  return { ok: true, sql: q, tipo: 'escrita', tabela: alvo ? semAspas(alvo[1]!) : null, semWhere: /^(?:UPDATE|DELETE)\b/i.test(q) && !/\bWHERE\b/i.test(q) }
}

// ------------------------------------------------------------------ o executor (de verdade, na VPS)

/** `afetadas` só na escrita: as linhas que a instrução mudou (na prévia, as que mudaria). */
export type RespostaDoExecutor = { ok: true; colunas: string[]; linhas: (string | null)[][]; cortado: boolean; afetadas?: number | null } | { ok: false; erro: string }
/** leitura: transação só de leitura; previa: a escrita roda e é desfeita; gravar: a escrita roda e fica. */
export type ModoDaConsulta = 'leitura' | 'previa' | 'gravar'
/** Roda uma instrução JÁ GUARDADA (ou uma interna, como o esquema), devolvendo no máximo `max` linhas. Injetável: o teste não tem banco. */
export type ExecutorConsulta = (c: Credenciais, sql: string, max: number, modo?: ModoDaConsulta) => Promise<RespostaDoExecutor>

function rodar(cmd: string, args: string[], env: NodeJS.ProcessEnv, ms: number): Promise<{ codigo: number; saida: string; erro: string }> {
  return new Promise((ok) => {
    execFile(cmd, args, { timeout: ms, maxBuffer: 64 * 1024 * 1024, env }, (e, stdout, stderr) => {
      ok({ codigo: e ? (typeof (e as { code?: unknown }).code === 'number' ? (e as { code: number }).code : 124) : 0, saida: String(stdout), erro: String(stderr) })
    })
  })
}

const desfazerXml = (t: string) =>
  t.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (_m, e: string) => (e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'amp' ? '&' : e === 'quot' ? '"' : e === 'apos' ? "'" : String.fromCodePoint(e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))))

/** A saída `--xml` do cliente MariaDB: as linhas, com NULL distinto do texto "NULL" e as colunas na ordem da primeira linha. */
export function lerXmlDoMariadb(xml: string): { colunas: string[]; linhas: (string | null)[][] } {
  const colunas: string[] = []
  const linhas: (string | null)[][] = []
  for (const r of xml.matchAll(/<row>([\s\S]*?)<\/row>/g)) {
    const linha: (string | null)[] = []
    for (const f of r[1]!.matchAll(/<field name="([^"]*)"(\s+xsi:nil="true"\s*\/>|\s*\/>|>([\s\S]*?)<\/field>)/g)) {
      if (linhas.length === 0) colunas.push(desfazerXml(f[1]!))
      linha.push(f[2]!.includes('xsi:nil') ? null : f[3] === undefined ? '' : desfazerXml(f[3]))
    }
    linhas.push(linha)
  }
  return { colunas, linhas }
}

const PHP_CONSOLE = `$h=getenv("MK_H");$d="sqlsrv:Server=".$h.",".getenv("MK_P").";LoginTimeout=10;TrustServerCertificate=1".(getenv("MK_B")!==""?";Database=".getenv("MK_B"):"");
try{$p=new PDO($d,getenv("MK_U"),getenv("MK_S"),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::SQLSRV_ATTR_QUERY_TIMEOUT=>60]);
$p->beginTransaction();$st=$p->query(getenv("MK_Q"));$max=(int)getenv("MK_M");$cols=[];
for($i=0;$i<$st->columnCount();$i++){$m=$st->getColumnMeta($i);$cols[]=($m["name"]??"")!==""?$m["name"]:("coluna ".($i+1));}
$rows=[];$cortado=false;while(($r=$st->fetch(PDO::FETCH_NUM))!==false){if(count($rows)>=$max){$cortado=true;break;}$rows[]=array_map(function($v){return $v===null?null:(is_string($v)?$v:(string)$v);},$r);}
$st->closeCursor();$p->rollBack();
echo json_encode(["colunas"=>$cols,"linhas"=>$rows,"cortado"=>$cortado],JSON_INVALID_UTF8_SUBSTITUTE|JSON_UNESCAPED_UNICODE);
}catch(Throwable $e){fwrite(STDERR,$e->getMessage());exit(1);}`

// A escrita no SQL Server: numa transação que só fica se MK_G for "1"; o PDO devolve as linhas afetadas.
const PHP_ESCRITA = `$h=getenv("MK_H");$d="sqlsrv:Server=".$h.",".getenv("MK_P").";LoginTimeout=10;TrustServerCertificate=1".(getenv("MK_B")!==""?";Database=".getenv("MK_B"):"");
try{$p=new PDO($d,getenv("MK_U"),getenv("MK_S"),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::SQLSRV_ATTR_QUERY_TIMEOUT=>60]);
$p->exec("SET LOCK_TIMEOUT 15000");$p->beginTransaction();$n=$p->exec(getenv("MK_Q"));
if(getenv("MK_G")==="1"){$p->commit();}else{$p->rollBack();}
echo json_encode(["afetadas"=>$n===false?null:$n]);
}catch(Throwable $e){try{if(isset($p)&&$p->inTransaction())$p->rollBack();}catch(Throwable $x){}fwrite(STDERR,$e->getMessage());exit(1);}`

// Com --xml o cliente ecoa a consulta entre tracejados antes do erro; a tela só precisa da linha do ERROR.
export function erroDoMariadb(texto: string): string {
  const linhas = texto.split('\n').map((l) => l.trim())
  const i = linhas.findIndex((l) => l.startsWith('ERROR'))
  return (i >= 0 ? linhas.slice(i).filter(Boolean).join('\n') : texto).trim()
}

/**
 * Os argumentos do cliente que roda o SQL do console (depois do `--defaults-file`). As duas travas valem para QUALQUER modo, leitura
 * inclusive, e não dependem da guarda: `--binary-mode` desliga os comandos de barra e `--skip-reconnect` impede o resto do script de
 * rodar numa conexão nova, fora da transação.
 */
export function argumentosDoCliente(script: string, base: string | null | undefined, extras: string[] = []): string[] {
  return ['--xml', '--binary-mode', '--skip-reconnect', ...extras, '-e', script, ...(base ? [base] : [])]
}

export const consultaDeVerdade: ExecutorConsulta = async (c, sql, max, modo = 'leitura') => {
  const PATH = process.env.PATH ?? '/usr/bin:/bin'
  if (c.tipo === 'mariadb') {
    const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-console-'))
    try {
      const arq = join(pasta, 'cliente.cnf')
      writeFileSync(arq, `[client]\nhost=${c.host}\nport=${c.porta}\nuser=${opcaoMariadb(c.usuario)}\npassword=${opcaoMariadb(c.senha)}\nconnect-timeout=10\n`, { mode: 0o600 })
      const cli = existsSync('/usr/bin/mariadb') ? 'mariadb' : 'mysql'
      // A leitura (já guardada, sem ";") roda numa transação só de leitura, com o corte de linhas do próprio servidor. A escrita
      // roda numa transação que termina em ROLLBACK (prévia) ou COMMIT (gravar); se ela falhar, o cliente para ali e a conexão
      // fecha sem COMMIT, então nada fica.
      const script =
        modo === 'leitura'
          ? `SET SESSION TRANSACTION READ ONLY; START TRANSACTION READ ONLY; SET SESSION sql_select_limit=${max + 1}; ${sql}; ROLLBACK;`
          : `SET SESSION innodb_lock_wait_timeout=15; START TRANSACTION; ${sql}; SELECT ROW_COUNT() AS afetadas; ${modo === 'gravar' ? 'COMMIT' : 'ROLLBACK'};`
      // `--defaults-file` primeiro: o cliente NÃO lê o `~/.my.cnf` (um `init-command` ali rodaria antes da transação de leitura acima, sem guarda
      // nenhuma); o ambiente fecha `MYSQL_HOME` e o login file do cliente MySQL.
      const r = await rodar(cli, [`--defaults-file=${arq}`, ...argumentosDoCliente(script, c.base)], { PATH, MYSQL_HOME: pasta, MYSQL_TEST_LOGIN_FILE: join(pasta, 'sem-mylogin.cnf') }, 90_000)
      if (r.codigo !== 0) return { ok: false, erro: erroDoMariadb(r.erro || r.saida || `o cliente saiu com ${r.codigo}`) }
      const { colunas, linhas } = lerXmlDoMariadb(r.saida)
      if (modo !== 'leitura') {
        const n = Number(linhas.at(-1)?.[0])
        return { ok: true, colunas: [], linhas: [], cortado: false, afetadas: Number.isFinite(n) ? n : null }
      }
      return { ok: true, colunas, linhas: linhas.slice(0, max), cortado: linhas.length > max }
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  }
  if (c.tipo === 'sqlserver' && modo !== 'leitura') {
    const env = { PATH, MK_H: c.host, MK_P: String(c.porta), MK_B: c.base ?? '', MK_U: c.usuario, MK_S: c.senha, MK_Q: sql, MK_G: modo === 'gravar' ? '1' : '0' }
    const r = await rodar('php', ['-r', PHP_ESCRITA], env, 90_000)
    if (r.codigo !== 0) return { ok: false, erro: (r.erro || r.saida || `o PHP saiu com ${r.codigo}`).trim() }
    try {
      const j = JSON.parse(r.saida) as { afetadas: number | null }
      return { ok: true, colunas: [], linhas: [], cortado: false, afetadas: typeof j.afetadas === 'number' ? j.afetadas : null }
    } catch {
      return { ok: false, erro: 'O PHP devolveu algo que não é JSON.' }
    }
  }
  if (c.tipo === 'sqlserver') {
    const env = { PATH, MK_H: c.host, MK_P: String(c.porta), MK_B: c.base ?? '', MK_U: c.usuario, MK_S: c.senha, MK_Q: sql, MK_M: String(max) }
    const r = await rodar('php', ['-r', PHP_CONSOLE], env, 90_000)
    if (r.codigo !== 0) return { ok: false, erro: (r.erro || r.saida || `o PHP saiu com ${r.codigo}`).trim() }
    try {
      const j = JSON.parse(r.saida) as { colunas: string[]; linhas: (string | null)[][]; cortado: boolean }
      return { ok: true, colunas: j.colunas, linhas: j.linhas, cortado: j.cortado }
    } catch {
      return { ok: false, erro: 'O PHP devolveu algo que não é JSON.' }
    }
  }
  return { ok: false, erro: 'PostgreSQL ainda não tem cliente na VPS.' }
}

// ------------------------------------------------------------------ o lote no MariaDB

export type ComandoDoLote = { sql: string; linhasEsperadas: number }
export type ModoDoLote = 'previa' | 'gravar'
/**
 * `guarda`: os números não bateram na hora de gravar e a transação caiu sem COMMIT. `incerta`: todas as instruções rodaram e o erro
 * veio depois, sem ser o da guarda (a conexão caiu no COMMIT, por exemplo): não dá para afirmar que nada ficou.
 */
export type RespostaDoLote = { ok: true; afetadas: (number | null)[] } | { ok: false; erro: string; falha?: 'guarda' | 'incerta'; afetadas?: (number | null)[] }
/** Roda o lote JÁ GUARDADO numa transação só. Injetável, como o `ExecutorConsulta`. */
export type ExecutorLote = (c: Credenciais, comandos: ComandoDoLote[], modo: ModoDoLote) => Promise<RespostaDoLote>

/**
 * O script do lote. O `ROW_COUNT()` é guardado logo depois de cada instrução (a seguinte o apaga) numa variável de sessão, e o
 * SELECT dela sai na hora: pelo que já saiu se sabe até onde o script foi. No modo gravar, a guarda antes do COMMIT é uma subconsulta
 * que devolve duas linhas (erro 1242) só quando algum número difere: o cliente para no erro e a conexão fecha sem COMMIT. A variável
 * impede o servidor de resolver a subconsulta antes da hora. NULL em qualquer comparação cai no lado do erro.
 */
export function scriptDoLote(comandos: ComandoDoLote[], modo: ModoDoLote): string {
  const passos = comandos.map((c, i) => {
    // Só inteiro entra no texto da guarda: nada que veio de fora como texto.
    if (!Number.isInteger(c.linhasEsperadas)) throw new Error('linhasEsperadas precisa ser inteiro')
    return `${c.sql}; SET @mk_a${i + 1} = ROW_COUNT(); SELECT @mk_a${i + 1} AS mk_a${i + 1};`
  })
  const fim =
    modo === 'gravar'
      ? [
          `SET @mk_dif = IF(${comandos.map((c, i) => `@mk_a${i + 1} = ${c.linhasEsperadas}`).join(' AND ')}, 0, 1);`,
          'SELECT (SELECT 1 FROM (SELECT 1 UNION ALL SELECT 2) mk_x WHERE @mk_dif = 1) AS mk_guarda;',
          'COMMIT;'
        ]
      : ['ROLLBACK;']
  return ['SET SESSION innodb_lock_wait_timeout=15;', 'START TRANSACTION;', ...passos, ...fim].join(' ')
}

/** As linhas afetadas que o script já tinha mostrado, na ordem das instruções (`null` onde ele não chegou). */
function afetadasDoLote(xml: string, total: number): (number | null)[] {
  const vistas = new Map([...xml.matchAll(/<field name="mk_a(\d+)">(-?\d+)<\/field>/g)].map((m) => [Number(m[1]), Number(m[2])]))
  return Array.from({ length: total }, (_, i) => vistas.get(i + 1) ?? null)
}

export const loteDeVerdade: ExecutorLote = async (c, comandos, modo) => {
  if (c.tipo !== 'mariadb') return { ok: false, erro: 'O lote só existe para MariaDB.' }
  const PATH = process.env.PATH ?? '/usr/bin:/bin'
  const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-console-'))
  try {
    const arq = join(pasta, 'cliente.cnf')
    writeFileSync(arq, `[client]\nhost=${c.host}\nport=${c.porta}\nuser=${opcaoMariadb(c.usuario)}\npassword=${opcaoMariadb(c.senha)}\nconnect-timeout=10\n`, { mode: 0o600 })
    const cli = existsSync('/usr/bin/mariadb') ? 'mariadb' : 'mysql'
    // Além das travas de `argumentosDoCliente`, sem as quais não há "tudo ou nada": `--unbuffered` faz o que já rodou aparecer mesmo que
    // o processo seja morto, e é por isso que se distingue o "nada foi gravado" do "não sei".
    const r = await rodar(cli, [`--defaults-file=${arq}`, ...argumentosDoCliente(scriptDoLote(comandos, modo), c.base, ['--unbuffered'])], { PATH, MYSQL_HOME: pasta, MYSQL_TEST_LOGIN_FILE: join(pasta, 'sem-mylogin.cnf') }, 90_000)
    const afetadas = afetadasDoLote(r.saida, comandos.length)
    const todas = afetadas.every((n) => n !== null)
    if (r.codigo !== 0) {
      const erro = erroDoMariadb(r.erro || `o cliente saiu com ${r.codigo}`)
      // O COMMIT só é enviado depois que o último número apareceu: sem ele, a transação não fechou.
      if (modo !== 'gravar' || !todas) return { ok: false, erro, afetadas }
      const daGuarda = /ERROR 1242\b/.test(erro) && afetadas.some((n, i) => n !== comandos[i]!.linhasEsperadas)
      return { ok: false, erro, falha: daGuarda ? 'guarda' : 'incerta', afetadas }
    }
    // Saiu bem sem mostrar os números: não há o que afirmar.
    if (!todas) return { ok: false, erro: 'O cliente não devolveu as linhas afetadas.', ...(modo === 'gravar' ? { falha: 'incerta' as const } : {}), afetadas }
    return { ok: true, afetadas }
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

// ------------------------------------------------------------------ as credenciais de um ambiente

type Alvo = { cred: Credenciais; dialeto: DialetoSql; escrita: boolean; limpar: (t: string) => string; rotulo: string }

function alvoDo(raiz: string, apelido: string, prefixo: unknown): Alvo | Recusa {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  if (typeof prefixo !== 'string') return recusa(400, 'ambiente-invalido', 'Escolha o ambiente.')
  const conj = conjuntosDoProjeto(raiz, apelido).find((x) => x.prefixo === prefixo)
  if (!conj) return recusa(404, 'banco-inexistente', 'Não achei esse banco nas variáveis do projeto.')
  if (!conj.tipo) return recusa(409, 'sem-tipo', 'Este banco ainda não tem o tipo: escolha em Configuração → Base de dados.')
  if (conj.tipo === 'postgres') return recusa(409, 'sem-cliente', 'PostgreSQL ainda não tem cliente na VPS.')
  if (conj.falta.length) return recusa(409, 'credenciais-incompletas', `Falta ${conj.falta.join(', ')} em ${conj.prefixo || 'geral'}DB_*.`)
  if (!HOST_RE.test(conj.host!)) return recusa(400, 'host-invalido', 'O host do banco tem caracteres estranhos.')
  if (conj.base && !BASE_RE.test(conj.base)) return recusa(400, 'base-invalida', 'O nome da base tem caracteres estranhos.')
  const porta = conj.porta ? Number(conj.porta) : PORTA_PADRAO[conj.tipo]
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) return recusa(400, 'porta-invalida', 'A porta do banco não é um número válido.')
  const senha = valoresDoProjeto(raiz, apelido).get(`${conj.prefixo}DB_SENHA`) ?? ''
  return {
    cred: { tipo: conj.tipo, host: conj.host!, porta, base: conj.base, usuario: conj.usuario!, senha },
    dialeto: conj.tipo,
    escrita: conj.escrita,
    limpar: (t: string) => (senha ? t.split(senha).join('••••') : t).slice(0, 1500),
    rotulo: `${conj.prefixo || 'geral'} · ${NOME_TIPO[conj.tipo]} · ${conj.host}${conj.base ? `/${conj.base}` : ''}`
  }
}

// ------------------------------------------------------------------ a VPN, de pé enquanto o console é usado

const filas = new Map<string, Promise<unknown>>()
/** Uma coisa por projeto de cada vez: duas consultas juntas não sobem a VPN duas vezes. */
function emFila<T>(apelido: string, fn: () => Promise<T>): Promise<T> {
  const antes = filas.get(apelido) ?? Promise.resolve()
  const agora = antes.catch(() => undefined).then(fn)
  filas.set(
    apelido,
    agora.catch(() => undefined)
  )
  return agora
}

/** Os projetos cuja VPN foi a web que subiu (ou adotou pelo botão): só desses a regra dos 10 min vale. */
const nossas = new Set<string>()
/** A última ação (consulta, tráfego, tela, ligar) de cada VPN nossa, em ms: daqui sai o prazo ocioso e o `caiEm`. */
const ultimaAcao = new Map<string, number>()
/** Quando rearmamos por último o desligamento automático do script. */
const renovadas = new Map<string, number>()
/** O último total de bytes visto no túnel; a diferença para o atual é o tráfego da conferência. */
const trafegoVisto = new Map<string, number>()
/** A VPN que a regra derrubou por inatividade, até alguém ligar ou desligar à mão (a tela mostra o aviso). */
const caiuPorInatividade = new Map<string, string>()
/** A última subida que falhou, por projeto (o botão VPN fica vermelho até uma subida dar certo ou alguém desligar). */
const errosDaVpn = new Map<string, string>()

const agoraMs = (o: OpcoesDoConsole) => (o.agora ?? (() => new Date()))().getTime()

function esquecerVpn(apelido: string) {
  nossas.delete(apelido)
  ultimaAcao.delete(apelido)
  renovadas.delete(apelido)
  trafegoVisto.delete(apelido)
}

/** Só para os testes: as suítes reusam o apelido do projeto entre casos. */
export function zerarVpnsDoConsole() {
  for (const a of [...nossas]) esquecerVpn(a)
  caiuPorInatividade.clear()
  errosDaVpn.clear()
}

/** Registra uma ação sobre a VPN do projeto (só conta se a VPN é nossa). Devolve o instante em que ela passa a cair. */
export function registrarAcaoNaVpn(apelido: string, o: OpcoesDoConsole): string | null {
  if (!nossas.has(apelido)) return null
  const agora = agoraMs(o)
  ultimaAcao.set(apelido, agora)
  return new Date(agora + (o.ociosaMs ?? VPN_OCIOSA_MS)).toISOString()
}

/** Rearma o desligamento automático do script (o `subir` de uma VPN já de pé só faz isso). Falhar não derruba nada: a VPN está de pé. */
async function rearmarRede(cfg: ConfigRede, apelido: string, o: OpcoesDoConsole) {
  renovadas.set(apelido, agoraMs(o))
  await o.rede.subir(cfg, { limiteS: VPN_REDE_SEGURANCA_S }).catch(() => undefined)
}

/** Garante a VPN do projeto (se ele tem uma). Se foi a web que a subiu, ela cai depois de `ociosaMs` sem ação (ver `conferirVpns`). */
async function garantirRede(raiz: string, apelido: string, o: OpcoesDoConsole): Promise<{ ok: boolean; linhas: string[] }> {
  const { rede } = o
  const ociosaMs = o.ociosaMs ?? VPN_OCIOSA_MS
  const cfg = lerConfigRede(raiz, apelido)
  if (cfg.tipo === 'nenhuma') return { ok: true, linhas: [] }
  const linhas: string[] = []
  if (!(await rede.dePe(cfg))) {
    const s = await rede.subir(cfg, { limiteS: VPN_REDE_SEGURANCA_S })
    linhas.push(...s.linhas)
    if (!s.ok) {
      await rede.descer(cfg).catch(() => undefined)
      errosDaVpn.set(apelido, s.linhas.at(-1) ?? 'A VPN não subiu.')
      return { ok: false, linhas: [...linhas, 'A VPN não subiu.'] }
    }
    errosDaVpn.delete(apelido)
    caiuPorInatividade.delete(apelido)
    linhas.push(`VPN de pé (cai ${Math.round(ociosaMs / 60_000)} min depois da última ação).`)
    nossas.add(apelido)
    trafegoVisto.delete(apelido)
    renovadas.set(apelido, agoraMs(o))
  } else if (nossas.has(apelido) && agoraMs(o) - (renovadas.get(apelido) ?? 0) >= (o.renovarMs ?? RENOVAR_VPN_MS)) {
    await rearmarRede(cfg, apelido, o)
  }
  // Uma consulta é ação: adia o prazo ocioso.
  registrarAcaoNaVpn(apelido, o)
  return { ok: true, linhas }
}

/**
 * A atividade que SEGURA esta VPN, ou `null` (05/12, decisão do Jean: a VPN é compartilhada entre os projetos do mesmo perfil e fica
 * ativa durante toda a atividade). Segura quando as duas coisas valem:
 *  - existe a marca "sem limite" do perfil (`~/.cache/vpn-<perfil>-limite.sem-limite`, gravada pelo `vpn-openvpn3.sh subir` com
 *    VPN_LIMITE=0; o mesmo nome de `marcaSemLimite` em ponte/ambiente.mjs): foi uma atividade que a ligou, ou que a tomou do botão;
 *  - algum projeto que usa o MESMO perfil tem atividade em curso. REIN e Reforma Tributária dividem um perfil: a VPN é uma só.
 * Sem isto, a regra dos 10 min derrubava no meio da atividade a VPN que o Jean tinha "adotado" pelo botão em qualquer um dos projetos.
 */
export function atividadeQueSeguraAVpn(raiz: string, cfg: ConfigRede): string | null {
  if (cfg.tipo !== 'openvpn3' || !cfg.perfil) return null
  const unidade = `vpn-${cfg.perfil.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-limite`
  if (!existsSync(join(raiz, '.cache', `${unidade}.sem-limite`))) return null
  const doPerfil = new Set(
    lerProjetos(raiz)
      .map((p) => p.apelido)
      .filter((a) => {
        const c = lerConfigRede(raiz, a)
        return c.tipo === 'openvpn3' && c.perfil === cfg.perfil
      })
  )
  let pastas: string[] = []
  try {
    pastas = readdirSync(join(raiz, 'atividades'))
  } catch {
    return null
  }
  for (const slug of pastas.sort()) {
    try {
      const a = JSON.parse(readFileSync(join(raiz, 'atividades', slug, 'atividade.json'), 'utf8')) as { apelido?: string; estado?: string }
      if (a.apelido && doPerfil.has(a.apelido) && ESTADOS_ATIVOS.includes(a.estado as EstadoAtividade)) return slug
    } catch {
      // pasta sem atividade.json legível: não é atividade
    }
  }
  return null
}

/**
 * A conferência periódica (a cada `CONFERENCIA_VPN_MS`, ligada no http.ts): para cada VPN nossa, lê o tráfego do túnel (mudou
 * mais que o piso desde a última conferência? é ação), rearma o desligamento do script quando está na hora e, passado o prazo
 * ocioso sem nenhuma ação, derruba a VPN e guarda o motivo. A VPN ligada por outro (agente, atividade, teste) nunca entra aqui:
 * só mexe nas que estão em `nossas`. Devolve os projetos cuja VPN caiu por inatividade.
 */
export async function conferirVpns(raiz: string, o: OpcoesDoConsole): Promise<string[]> {
  const caidas: string[] = []
  for (const apelido of [...nossas]) {
    await emFila(apelido, async () => {
      if (!nossas.has(apelido)) return
      const cfg = lerConfigRede(raiz, apelido)
      if (cfg.tipo === 'nenhuma' || !(await o.rede.dePe(cfg).catch(() => false))) return esquecerVpn(apelido)
      // A VPN que uma atividade segura deixa de ser "nossa": sai da regra dos 10 min SEM cair, e quem a derruba é o fim da atividade
      // (a ponte). O botão desta tela continua desligando à mão.
      const dona = atividadeQueSeguraAVpn(raiz, cfg)
      if (dona) {
        console.log(`[mikoshi-web] ${apelido}: a VPN ${cfg.perfil ?? ''} fica com a atividade ${dona} (sem queda por inatividade)`)
        return esquecerVpn(apelido)
      }
      const total = await o.rede.trafego?.(cfg).catch(() => null)
      if (typeof total === 'number') {
        const antes = trafegoVisto.get(apelido)
        trafegoVisto.set(apelido, total)
        // Contador que voltou atrás é interface nova (a VPN recomeçou): só vira a nova referência, não é uso.
        if (antes !== undefined && total >= antes && total - antes >= TRAFEGO_PISO_BYTES) registrarAcaoNaVpn(apelido, o)
      }
      const agora = agoraMs(o)
      if (agora - (ultimaAcao.get(apelido) ?? agora) >= (o.ociosaMs ?? VPN_OCIOSA_MS)) {
        const quando = new Date(agora).toISOString()
        esquecerVpn(apelido)
        caiuPorInatividade.set(apelido, quando)
        await o.rede.descer(cfg).catch(() => undefined)
        console.log(`[mikoshi-web] ${apelido}: VPN desligada por inatividade às ${quando} (${Math.round((o.ociosaMs ?? VPN_OCIOSA_MS) / 60_000)} min sem uso)`)
        caidas.push(apelido)
        await o.avisar?.(apelido, quando)
      } else if (agora - (renovadas.get(apelido) ?? 0) >= (o.renovarMs ?? RENOVAR_VPN_MS)) {
        await rearmarRede(cfg, apelido, o)
      }
    }).catch((e: unknown) => console.error('[mikoshi-web] conferência da VPN falhou', e))
  }
  return caidas
}

/** `POST …/vpn/uso`: o Jean está mexendo na tela do projeto. Só adia o prazo se a VPN é nossa; não mexe na rede. */
export function usoDaTela(raiz: string, apelido: string, o: OpcoesDoConsole): { ok: true; caiEm: string | null } | Recusa {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  return { ok: true, caiEm: registrarAcaoNaVpn(apelido, o) }
}

// ------------------------------------------------------------------ a VPN que a atividade usa e o desligar à mão (13/12)

/** Duas fichas apontam para a MESMA VPN? A openvpn3 é uma por perfil; a snx-rs, uma só na máquina (como em ponte/ambiente.mjs). */
const mesmaVpn = (a: ConfigRede, b: ConfigRede): boolean =>
  (a.tipo === 'snx-rs' && b.tipo === 'snx-rs') || (a.tipo === 'openvpn3' && b.tipo === 'openvpn3' && !!a.perfil && a.perfil === b.perfil)

/**
 * A marca "o Jean desligou à mão" (13/12, decisão dele): o mesmo caminho e o mesmo formato de `marcaDesligadaAMao` em ponte/ambiente.mjs
 * e em src/main/estadoDaVpn.ts, que a leem. Uma por VPN. `null` sem VPN.
 */
export function marcaDesligadaAMao(raiz: string, cfg: ConfigRede): string | null {
  if (cfg.tipo === 'openvpn3' && cfg.perfil) return join(raiz, '.cache', `mikoshi-vpn-openvpn3-${cfg.perfil.toLowerCase().replace(/[^a-z0-9-]/g, '-')}.desligada-a-mao.json`)
  if (cfg.tipo === 'snx-rs') return join(raiz, '.cache', 'mikoshi-vpn-snx-rs.desligada-a-mao.json')
  return null
}

const SLUG_VALIDO = /^[a-z0-9][a-z0-9._-]{0,200}$/i

/** O `atividade.json` de uma atividade em curso, ou `null` (a mesma regra de `atividadeQueSeguraAVpn`). */
function atividadeEmCurso(raiz: string, slug: string): { apelido?: string; titulo?: string; estado?: string } | null {
  if (!SLUG_VALIDO.test(slug)) return null
  try {
    const a = JSON.parse(readFileSync(join(raiz, 'atividades', slug, 'atividade.json'), 'utf8')) as { apelido?: string; titulo?: string; estado?: string }
    return ESTADOS_ATIVOS.includes(a.estado as EstadoAtividade) ? a : null
  } catch {
    return null
  }
}

/**
 * As atividades em curso de todo projeto que usa a MESMA VPN (13/12): são elas que perdem o banco e os hosts se a VPN cair agora.
 * REIN e Reforma Tributária dividem um perfil, então uma atividade de qualquer das duas conta.
 */
export function atividadesNaVpn(raiz: string, cfg: ConfigRede): Array<{ apelido: string; slug: string; titulo: string }> {
  if (cfg.tipo === 'nenhuma') return []
  const daVpn = new Set(
    lerProjetos(raiz)
      .map((p) => p.apelido)
      .filter((a) => mesmaVpn(lerConfigRede(raiz, a), cfg))
  )
  let pastas: string[] = []
  try {
    pastas = readdirSync(join(raiz, 'atividades'))
  } catch {
    return []
  }
  const vivas: Array<{ apelido: string; slug: string; titulo: string }> = []
  for (const slug of pastas.sort()) {
    const a = atividadeEmCurso(raiz, slug)
    if (a?.apelido && daVpn.has(a.apelido)) vivas.push({ apelido: a.apelido, slug, titulo: String(a.titulo ?? slug) })
  }
  return vivas
}

/** A marca de desligada à mão que ainda vale: só as atividades dela que seguem em curso. Sem nenhuma, a marca já não vale. */
function desligadaAMaoQueVale(raiz: string, cfg: ConfigRede): { quando: string | null; atividades: string[] } | null {
  const arq = marcaDesligadaAMao(raiz, cfg)
  if (!arq) return null
  try {
    const m = JSON.parse(readFileSync(arq, 'utf8')) as { quando?: unknown; atividades?: Array<{ slug?: unknown }> }
    const vivas = (Array.isArray(m.atividades) ? m.atividades : []).map((a) => a?.slug).filter((s): s is string => typeof s === 'string' && atividadeEmCurso(raiz, s) !== null)
    return vivas.length ? { quando: typeof m.quando === 'string' ? m.quando : null, atividades: vivas } : null
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ o botão VPN da atividade

const nomeDaVpn = (raiz: string, apelido: string) => {
  const cfg = lerConfigRede(raiz, apelido)
  return cfg.tipo === 'openvpn3' ? cfg.perfil : cfg.tipo === 'snx-rs' ? 'VPN da DKT' : null
}

/**
 * `GET …/vpn`: a VPN do projeto está de pé? Se foi a web que subiu e ela já caiu (o script, o botão em outra aba), larga a posse.
 * Ler o estado NUNCA conta como ação: a tela lê a cada 20 s sozinha, e isso manteria a VPN de pé para sempre.
 */
export async function estadoDaVpn(raiz: string, apelido: string, o: OpcoesDoConsole): Promise<EstadoDaVpn | Recusa> {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const cfg = lerConfigRede(raiz, apelido)
  if (cfg.tipo === 'nenhuma') return { tipo: 'nenhuma', nome: null, ligada: false, nossa: false, caiEm: null, erro: null, desligadaPorInatividadeEm: null, ligaNaAbertura: false, desligadaAMao: null }
  const ligada = await o.rede.dePe(cfg).catch(() => false)
  if (!ligada && nossas.has(apelido)) esquecerVpn(apelido)
  const nossa = ligada && nossas.has(apelido)
  const ultima = ultimaAcao.get(apelido)
  return {
    tipo: cfg.tipo,
    nome: nomeDaVpn(raiz, apelido),
    ligada,
    nossa,
    caiEm: nossa && ultima !== undefined ? new Date(ultima + (o.ociosaMs ?? VPN_OCIOSA_MS)).toISOString() : null,
    erro: ligada ? null : (errosDaVpn.get(apelido) ?? null),
    desligadaPorInatividadeEm: ligada ? null : (caiuPorInatividade.get(apelido) ?? null),
    ligaNaAbertura: cfg.ligarNaAtividade,
    desligadaAMao: ligada ? null : desligadaAMaoQueVale(raiz, cfg)
  }
}

/**
 * `POST …/vpn/ligar`: sobe a VPN (ou, se já estava de pé, adota e rearma) e a deixa com a web: ela fica de pé enquanto houver
 * ação e cai sozinha 10 min depois da última (consulta, tráfego, tela, ou este "ligar"). O script segue com a rede de segurança.
 */
export async function ligarVpn(raiz: string, apelido: string, o: OpcoesDoConsole): Promise<EstadoDaVpn | Recusa> {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const cfg = lerConfigRede(raiz, apelido)
  if (cfg.tipo === 'nenhuma') return recusa(409, 'sem-vpn', 'Este projeto não tem VPN (Configuração → Rede).')
  const r = await emFila(apelido, async () => {
    if (await o.rede.dePe(cfg).catch(() => false)) {
      // De pé por outro (um agente, um teste): passa a ser da web e o `subir` rearma o homem-morto.
      nossas.add(apelido)
      renovadas.delete(apelido)
      trafegoVisto.delete(apelido)
    }
    caiuPorInatividade.delete(apelido)
    // 13/12: o Jean religou — a marca de "desligada à mão" sai, e a atividade volta a poder ligá-la e segurá-la.
    const marca = marcaDesligadaAMao(raiz, cfg)
    if (marca) rmSync(marca, { force: true })
    return garantirRede(raiz, apelido, { ...o, renovarMs: 0 })
  })
  if (!r.ok) return recusa(503, 'vpn', `A VPN não subiu: ${r.linhas.slice(-3).join(' · ')}`)
  return estadoDaVpn(raiz, apelido, o)
}

/**
 * `POST …/vpn/desligar`: derruba a VPN do projeto (seja de quem for) e limpa a posse e o erro.
 *
 * 13/12 (decisão do Jean): com atividade em curso que usa esta VPN (neste projeto ou noutro do mesmo perfil), recusa com 409
 * `atividade-viva` e o nome de cada uma, e só derruba com `{ mesmoComAtividadeViva: true }` — a tela pede a confirmação dele. Confirmado,
 * grava a marca "desligada à mão" com essas atividades: a ponte não a religa sozinha (nem a abertura, nem o vigia, nem as ferramentas)
 * até ele religar ou elas acabarem.
 */
export async function desligarVpn(raiz: string, apelido: string, o: OpcoesDoConsole, corpo?: unknown): Promise<EstadoDaVpn | Recusa> {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const cfg = lerConfigRede(raiz, apelido)
  if (cfg.tipo === 'nenhuma') return recusa(409, 'sem-vpn', 'Este projeto não tem VPN (Configuração → Rede).')
  const presas = atividadesNaVpn(raiz, cfg)
  const confirmou = !!corpo && typeof corpo === 'object' && (corpo as { mesmoComAtividadeViva?: unknown }).mesmoComAtividadeViva === true
  if (presas.length && !confirmou)
    return recusa(
      409,
      'atividade-viva',
      `${presas.length === 1 ? 'A atividade' : 'As atividades'} ${presas.map((a) => `"${a.titulo}" (${a.apelido})`).join(', ')} ${presas.length === 1 ? 'está usando' : 'estão usando'} esta VPN. Desligar agora tira o banco e os hosts do cliente no meio do trabalho, e a Mikoshi não a religa sozinha até você religar ou a atividade acabar.`
    )
  await emFila(apelido, async () => {
    esquecerVpn(apelido)
    errosDaVpn.delete(apelido)
    caiuPorInatividade.delete(apelido)
    await o.rede.descer(cfg).catch(() => undefined)
    const marca = marcaDesligadaAMao(raiz, cfg)
    if (marca && presas.length) {
      mkdirSync(join(marca, '..'), { recursive: true })
      writeFileSync(marca, JSON.stringify({ quando: (o.agora?.() ?? new Date()).toISOString(), por: apelido, atividades: presas.map(({ apelido: ap, slug }) => ({ apelido: ap, slug })) }, null, 2) + '\n')
    }
  })
  return estadoDaVpn(raiz, apelido, o)
}

// ------------------------------------------------------------------ o que as rotas chamam

export type OpcoesDoConsole = { consulta: ExecutorConsulta; /** Sem ele, o `loteDeVerdade`. */ lote?: ExecutorLote; rede: ExecutorRede; banco: ExecutorBanco; ociosaMs?: number; renovarMs?: number; agora?: () => Date; /** Quem avisa o Jean (push) que a VPN caiu por inatividade. */ avisar?: (apelido: string, quando: string) => Promise<unknown> }

/** `GET …/console-banco`: os ambientes do projeto, com o que falta para cada um funcionar. */
export async function ambientesDoConsole(raiz: string, apelido: string, banco: ExecutorBanco): Promise<{ ok: true; ambientes: AmbienteDoConsole[]; vpn: string } | Recusa> {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const disponiveis = await banco.disponiveis().catch(() => [] as TipoBanco[])
  const ambientes = conjuntosDoProjeto(raiz, apelido).map((c): AmbienteDoConsole => {
    const motivo = !c.tipo ? 'falta o tipo do banco (Configuração → Base de dados)' : c.falta.length ? `falta ${c.falta.join(', ')}` : !disponiveis.includes(c.tipo) ? `a VPS não tem cliente de ${NOME_TIPO[c.tipo]}` : null
    return { prefixo: c.prefixo, ambiente: c.ambiente, tipo: c.tipo, host: c.host, base: c.base, usuario: c.usuario, pronto: motivo === null, motivo, escrita: c.escrita }
  })
  return { ok: true, ambientes, vpn: lerConfigRede(raiz, apelido).tipo }
}

const SQL_ESQUEMA: Record<DialetoSql, string> = {
  mariadb:
    'SELECT c.TABLE_NAME, c.COLUMN_NAME, c.COLUMN_TYPE, c.IS_NULLABLE, c.COLUMN_KEY, t.TABLE_TYPE FROM information_schema.COLUMNS c JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME WHERE c.TABLE_SCHEMA = DATABASE() ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION',
  sqlserver:
    "SELECT c.TABLE_SCHEMA + '.' + c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE, c.IS_NULLABLE, '', t.TABLE_TYPE FROM INFORMATION_SCHEMA.COLUMNS c JOIN INFORMATION_SCHEMA.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION"
}

/** As tabelas e colunas da base, agrupadas: `[TABELA, COLUNA, TIPO, NULA, CHAVE, TIPO_DA_TABELA]` por linha. */
export function agruparEsquema(linhas: (string | null)[][]): TabelaDoEsquema[] {
  const tabelas = new Map<string, TabelaDoEsquema>()
  for (const [tabela, coluna, tipo, nula, chave, tipoTabela] of linhas) {
    if (!tabela || !coluna) continue
    let t = tabelas.get(tabela)
    if (!t) {
      t = { nome: tabela, tipo: /VIEW/i.test(tipoTabela ?? '') ? 'visao' : 'tabela', colunas: [] }
      tabelas.set(tabela, t)
    }
    const c: ColunaDoEsquema = { nome: coluna, tipo: tipo ?? '', nula: /^YES$/i.test(nula ?? ''), chave: chave ? chave : null }
    t.colunas.push(c)
  }
  return [...tabelas.values()]
}

/** `POST …/console-banco/esquema {prefixo}`: as tabelas e colunas do ambiente. */
export function esquemaDoConsole(raiz: string, apelido: string, corpo: unknown, o: OpcoesDoConsole): Promise<{ ok: true; tabelas: TabelaDoEsquema[]; rede: string[] } | Recusa> {
  const alvo = alvoDo(raiz, apelido, (corpo as Record<string, unknown> | null)?.prefixo)
  if ('ok' in alvo) return Promise.resolve(alvo)
  return emFila(apelido, async () => {
    const rede = await garantirRede(raiz, apelido, o)
    if (!rede.ok) return recusa(503, 'vpn', `A VPN do projeto não subiu: ${rede.linhas.join(' · ')}`)
    const r = await o.consulta(alvo.cred, SQL_ESQUEMA[alvo.dialeto], 50_000).catch((e: unknown) => ({ ok: false as const, erro: String((e as Error)?.message ?? e) }))
    if (!r.ok) return recusa(502, 'banco', alvo.limpar(r.erro))
    return { ok: true, tabelas: agruparEsquema(r.linhas), rede: rede.linhas.map(alvo.limpar) }
  })
}

const SO_LEITURA = 'Este ambiente é só leitura. A escrita vale nos bancos principais de DEV e HML; num segundo banco deles, só depois de ligada em Configuração → Base de dados.'

/** As prévias que valem para o "Gravar": projeto + ambiente + instrução → quando rodou. */
const previas = new Map<string, number>()

/**
 * `POST …/console-banco/consulta {prefixo, sql, gravar?}`: a instrução guardada, registrada no log do projeto. A leitura volta no
 * máximo MAX_LINHAS linhas; a escrita (só onde o banco a aceita) roda como prévia, ou grava se `gravar` vier e a mesma instrução teve prévia.
 */
export function consultarNoConsole(raiz: string, apelido: string, corpo: unknown, o: OpcoesDoConsole): Promise<{ ok: true; resultado: ResultadoDoConsole } | Recusa> {
  const dados = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const alvo = alvoDo(raiz, apelido, dados.prefixo)
  if ('ok' in alvo) return Promise.resolve(alvo)
  const g = guardaDoConsole(dados.sql, alvo.dialeto)
  if (!g.ok) return Promise.resolve(recusa(400, 'consulta-recusada', g.motivo))
  const prefixo = dados.prefixo as string
  const agora = o.agora ?? (() => new Date())
  const chaveDaPrevia = `${apelido}\n${prefixo}\n${g.sql}`
  let modo: ModoDaConsulta = 'leitura'
  if (g.tipo === 'escrita') {
    if (!alvo.escrita) return Promise.resolve(recusa(409, 'so-leitura', SO_LEITURA))
    modo = dados.gravar === true ? 'gravar' : 'previa'
    const quando = previas.get(chaveDaPrevia)
    if (modo === 'gravar' && (quando === undefined || agora().getTime() - quando > PREVIA_VALE_MS)) return Promise.resolve(recusa(409, 'sem-previa', 'Rode a prévia antes de gravar: a mesma instrução, nos últimos 10 minutos.'))
  }
  return emFila(apelido, async () => {
    const inicio = Date.now()
    const rede = await garantirRede(raiz, apelido, o)
    if (!rede.ok) return recusa(503, 'vpn', `A VPN do projeto não subiu: ${rede.linhas.join(' · ')}`)
    const r = await o.consulta(alvo.cred, g.sql, MAX_LINHAS, modo).catch((e: unknown) => ({ ok: false as const, erro: String((e as Error)?.message ?? e) }))
    const ms = Date.now() - inicio
    const marca = modo === 'leitura' ? {} : { escrita: modo === 'gravar' ? 'gravada' : 'previa' }
    registrar(raiz, apelido, { em: agora().toISOString(), prefixo, sql: g.sql, ...marca, ok: r.ok, ms, ...(r.ok ? (modo === 'leitura' ? { linhas: r.linhas.length, cortado: r.cortado } : { afetadas: r.afetadas ?? null }) : { erro: alvo.limpar(r.erro) }) })
    if (!r.ok) return recusa(502, 'banco', alvo.limpar(r.erro))
    if (g.tipo === 'escrita') {
      if (modo === 'gravar') previas.delete(chaveDaPrevia)
      else previas.set(chaveDaPrevia, agora().getTime())
      const escrita = { modo: modo === 'gravar' ? ('gravada' as const) : ('previa' as const), afetadas: r.afetadas ?? null, tabela: g.tabela, semWhere: g.semWhere }
      return { ok: true, resultado: { colunas: [], linhas: [], cortado: false, max: MAX_LINHAS, celulasCortadas: 0, ms, alvo: alvo.rotulo, rede: rede.linhas.map(alvo.limpar), escrita } }
    }
    let celulasCortadas = 0
    const linhas = r.linhas.map((l) =>
      l.map((v) => {
        if (v !== null && v.length > TETO_DA_CELULA) {
          celulasCortadas++
          return `${v.slice(0, TETO_DA_CELULA)}…`
        }
        return v
      })
    )
    return { ok: true, resultado: { colunas: r.colunas, linhas, cortado: r.cortado, max: MAX_LINHAS, celulasCortadas, ms, alvo: alvo.rotulo, rede: rede.linhas.map(alvo.limpar) } }
  })
}

// ------------------------------------------------------------------ o lote (tudo ou nada)

export const MAX_COMANDOS_DO_LOTE = 20
export const MAX_LINHAS_POR_COMANDO = 500
export const MAX_LINHAS_DO_LOTE = 2000

type PedidoDoLote = { comandos: (ComandoDoLote & { tabela: string | null })[]; porque: string; card: string | null; origem: string | null }

/** O corpo do lote conferido, antes de qualquer contato com a VPN ou com o banco. */
function lerLote(dados: Record<string, unknown>): PedidoDoLote | Recusa {
  const nao = (codigo: string, mensagem: string) => recusa(400, codigo, `${mensagem} Nada foi gravado.`)
  const lista = dados.comandos
  if (!Array.isArray(lista) || lista.length < 1 || lista.length > MAX_COMANDOS_DO_LOTE) return nao('lote-invalido', `Mande de 1 a ${MAX_COMANDOS_DO_LOTE} instruções em "comandos".`)
  const comandos: PedidoDoLote['comandos'] = []
  let soma = 0
  for (const [i, item] of lista.entries()) {
    const c = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const onde = `Instrução ${i + 1}:`
    const g = guardaDoConsole(c.sql, 'mariadb')
    if (!g.ok) return nao('consulta-recusada', `${onde} ${g.motivo}`)
    if (g.tipo !== 'escrita') return nao('leitura-no-lote', `${onde} é uma leitura, e o lote é só INSERT, UPDATE, DELETE e REPLACE.`)
    // As variáveis `@mk_` são as da guarda do COMMIT: uma instrução não pode mexer nelas.
    if (/@\s*[`'"]?mk_/i.test(g.sql)) return nao('consulta-recusada', `${onde} As variáveis "@mk_" são da própria trava do lote.`)
    // O WHERE é procurado fora das aspas: `SET obs = 'where'` passa no `semWhere` da guarda.
    const e = foraDasAspas(g.sql)
    if ('motivo' in e) return nao('consulta-recusada', `${onde} ${e.motivo}`)
    if (g.semWhere || (/^(?:UPDATE|DELETE)\b/i.test(g.sql) && !/\bWHERE\b/i.test(e.semTextos))) return nao('sem-where', `${onde} UPDATE ou DELETE sem WHERE não entra no lote.`)
    const n = c.linhasEsperadas
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_LINHAS_POR_COMANDO) return nao('linhas-invalidas', `${onde} "linhasEsperadas" é um número inteiro de 1 a ${MAX_LINHAS_POR_COMANDO}.`)
    soma += n
    comandos.push({ sql: g.sql, linhasEsperadas: n, tabela: g.tabela })
  }
  if (soma > MAX_LINHAS_DO_LOTE) return nao('linhas-demais', `O lote espera mudar ${soma} linhas; o limite é ${MAX_LINHAS_DO_LOTE}.`)
  const porque = typeof dados.porque === 'string' ? dados.porque.trim() : ''
  if (porque.length < 20 || porque.length > 400) return nao('porque-invalido', 'Diga o porquê do lote, de 20 a 400 caracteres.')
  let card: string | null = null
  if (dados.card !== undefined) {
    card = typeof dados.card === 'string' || typeof dados.card === 'number' ? String(dados.card) : ''
    if (!/^\d{3,9}$/.test(card)) return nao('card-invalido', 'O card é só o número, de 3 a 9 dígitos.')
  }
  let origem: string | null = null
  if (dados.origem !== undefined) {
    if (typeof dados.origem !== 'string' || !/^[a-z0-9-]{1,30}$/.test(dados.origem)) return nao('origem-invalida', 'A origem vai até 30 caracteres: letras minúsculas, números e hífen.')
    origem = dados.origem
  }
  return { comandos, porque, card, origem }
}

/**
 * `POST …/console-banco/lote {prefixo, comandos: [{sql, linhasEsperadas}], gravar?, porque, card?, origem?}`: a prévia do lote inteiro
 * roda SEMPRE (e é desfeita); com `gravar: true` e os números batendo, roda de novo com COMMIT, na mesma chamada. Não pede a prévia
 * anterior da rota de consulta: aqui quem impede a gravação às cegas são os números esperados.
 */
export function gravarLoteNoConsole(raiz: string, apelido: string, corpo: unknown, o: OpcoesDoConsole): Promise<{ ok: true; resultado: ResultadoDoLote } | Recusa> {
  const dados = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const alvo = alvoDo(raiz, apelido, dados.prefixo)
  if ('ok' in alvo) return Promise.resolve(alvo)
  if (!alvo.escrita) return Promise.resolve(recusa(409, 'so-leitura', SO_LEITURA))
  if (alvo.dialeto !== 'mariadb') return Promise.resolve(recusa(409, 'lote-sem-suporte', 'O lote só existe para MariaDB por enquanto. Nada foi gravado.'))
  const pedido = lerLote(dados)
  if ('ok' in pedido) return Promise.resolve(pedido)
  const { comandos, porque, card, origem } = pedido
  const prefixo = dados.prefixo as string
  const gravar = dados.gravar === true
  const agora = o.agora ?? (() => new Date())
  const executar = o.lote ?? loteDeVerdade
  return emFila(apelido, async () => {
    const inicio = Date.now()
    const rede = await garantirRede(raiz, apelido, o)
    if (!rede.ok) return recusa(503, 'vpn', `A VPN do projeto não subiu: ${rede.linhas.join(' · ')} Nada foi gravado.`)
    const lote = randomBytes(4).toString('hex')
    const rodarModo = (modo: ModoDoLote) =>
      executar(alvo.cred, comandos.map(({ sql, linhasEsperadas }) => ({ sql, linhasEsperadas })), modo).catch(
        // Uma exceção durante a gravação não diz em que ponto parou.
        (e: unknown): RespostaDoLote => ({ ok: false, erro: String((e as Error)?.message ?? e), ...(modo === 'gravar' ? { falha: 'incerta' as const } : {}) })
      )
    const anotar = (escrita: 'previa' | 'gravada' | 'desfeita' | 'incerta', ok: boolean, afetadas: (number | null)[] | undefined, erro?: string) => {
      const ms = Date.now() - inicio
      comandos.forEach((c, i) =>
        registrar(raiz, apelido, { em: agora().toISOString(), prefixo, sql: c.sql, escrita, ok, ms, afetadas: afetadas?.[i] ?? null, linhasEsperadas: c.linhasEsperadas, ...(erro ? { erro: alvo.limpar(erro) } : {}), lote, n: i + 1, de: comandos.length, porque, ...(card ? { card } : {}), ...(origem ? { origem } : {}) })
      )
    }
    const resposta = (modo: 'previa' | 'gravado', confere: boolean, afetadas: (number | null)[]) => ({
      ok: true as const,
      resultado: { modo, lote, confere, comandos: comandos.map((c, i) => ({ afetadas: afetadas[i] ?? null, linhasEsperadas: c.linhasEsperadas, tabela: c.tabela })), ms: Date.now() - inicio, alvo: alvo.rotulo, rede: rede.linhas.map(alvo.limpar) }
    })
    const numeros = (afetadas: (number | null)[]) => comandos.map((c, i) => `instrução ${i + 1}: ${afetadas[i] ?? '?'} (esperava ${c.linhasEsperadas})`).join('; ')

    const previa = await rodarModo('previa')
    if (!previa.ok) {
      anotar(gravar ? 'desfeita' : 'previa', false, previa.afetadas, previa.erro)
      return recusa(502, 'banco', `${alvo.limpar(previa.erro)}\nNada foi gravado.`)
    }
    const confere = comandos.every((c, i) => previa.afetadas[i] === c.linhasEsperadas)
    if (!gravar) {
      anotar('previa', true, previa.afetadas)
      return resposta('previa', confere, previa.afetadas)
    }
    if (!confere) {
      const mensagem = `As linhas não conferem — ${numeros(previa.afetadas)}. Nada foi gravado.`
      anotar('desfeita', false, previa.afetadas, mensagem)
      return recusa(409, 'linhas-diferentes', mensagem)
    }
    const r = await rodarModo('gravar')
    if (!r.ok) {
      anotar(r.falha === 'incerta' ? 'incerta' : 'desfeita', false, r.afetadas, r.erro)
      if (r.falha === 'incerta') return recusa(502, 'gravacao-incerta', `${alvo.limpar(r.erro)}\nO erro veio depois de todas as instruções rodarem: NÃO sei se o lote foi gravado. Confira no banco antes de tentar de novo.`)
      if (r.falha === 'guarda') return recusa(409, 'lote-desfeito', `O dado mudou entre a prévia e a gravação — ${numeros(r.afetadas ?? [])}. O lote foi desfeito: nada foi gravado.`)
      return recusa(502, 'banco', `${alvo.limpar(r.erro)}\nNada foi gravado.`)
    }
    anotar('gravada', true, r.afetadas)
    return resposta('gravado', true, r.afetadas)
  })
}

/**
 * `POST …/banco/escrita {prefixo, escrita}`: liga ou desliga a escrita num segundo banco de DEV ou HML e devolve os bancos como
 * o `GET …/banco`. Desligar REMOVE a variável: sem ela a regra lê desligado, e não sobra valor para alguém reaproveitar.
 */
export async function configurarEscritaDoBanco(raiz: string, apelido: string, corpo: unknown, banco: ExecutorBanco): Promise<({ ok: true } & EstadoBanco) | Recusa> {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const conj = conjuntosDoProjeto(raiz, apelido).find((x) => x.prefixo === c.prefixo)
  if (!conj) return recusa(404, 'banco-inexistente', 'Não achei esse banco nas variáveis do projeto.')
  if (!conj.escritaConfiguravel) return recusa(409, 'escrita-fixa', 'A escrita deste banco não se configura: os principais DEV_ e HML_ sempre aceitam; produção e geral nunca.')
  if (typeof c.escrita !== 'boolean') return recusa(400, 'escrita-invalida', 'Diga se a escrita fica ligada ou desligada.')
  const nome = `${conj.prefixo}DB_ESCRITA`
  const r = salvarVariavel(
    raiz,
    apelido,
    c.escrita ? { acao: 'salvar', nome, ambiente: conj.ambiente, grupo: 'banco', descricao: 'Banco de dados: aceita escrita', segredo: false, valor: 'sim' } : { acao: 'remover', nome }
  )
  if (!r.ok) return r
  registrar(raiz, apelido, { em: new Date().toISOString(), prefixo: conj.prefixo, acao: c.escrita ? 'escrita-ligada' : 'escrita-desligada' })
  return { ok: true, ...(await estadoBanco(raiz, apelido, banco)) }
}

/** O registro das consultas: uma linha por consulta, sem resultado (só o tamanho). */
function registrar(raiz: string, apelido: string, linha: Record<string, unknown>) {
  try {
    const pasta = join(raiz, 'mikoshi-web', 'consultas')
    mkdirSync(pasta, { recursive: true })
    appendFileSync(join(pasta, `${apelido}.jsonl`), JSON.stringify(linha) + '\n', 'utf8')
  } catch {
    // o registro não pode derrubar a consulta
  }
}
