// A gaveta Banco (31/10, fase 1): um console SQL de leitura na web, para o banco de cada ambiente do projeto (as variáveis
// `<prefixo>DB_*` da Configuração → Base de dados, as mesmas do "Testar conexão"). A tela lista os ambientes, mostra as tabelas
// e colunas e roda consultas; este módulo é o lado do servidor.
//
// Só leitura, em três camadas:
//   1. a GUARDA (`guardaDoConsole`): uma instrução só, SELECT ou WITH, sem comentário, sem INTO, sem palavra de escrita, de
//      administração ou de leitura de arquivo — as mesmas regras da guarda dos agentes (mikoshi, src/main/ambientes.ts#guardaSql),
//      menos o LIMIT/TOP obrigatório: aqui o servidor corta as linhas;
//   2. a TRANSAÇÃO: no MariaDB a consulta roda dentro de `START TRANSACTION READ ONLY` e termina em ROLLBACK; no SQL Server,
//      dentro de uma transação desfeita no fim;
//   3. o CORTE: no MariaDB `sql_select_limit`, no SQL Server o PHP para de ler — no máximo MAX_LINHAS voltam.
// A senha nunca vai na linha de comando: no MariaDB vai num arquivo de opções 600 apagado no fim; no SQL Server, e a consulta
// também, vão pelo ambiente do processo do PHP. Toda mensagem de erro passa pelo filtro que troca a senha por ••••.
//
// A VPN do projeto sobe na primeira consulta e fica de pé enquanto o console é usado: cai 10 minutos depois da última, se foi
// este módulo que a subiu. Cada consulta vai para `mikoshi-web/consultas/<projeto>.jsonl` (quando, ambiente, SQL, linhas, tempo).
// Todas as rotas pedem a chave do navegador liberado (o dado do banco é do cliente).

import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AmbienteDoConsole, ColunaDoEsquema, ResultadoDoConsole, TabelaDoEsquema, TipoBanco } from '../compartilhado/tipos.ts'
import { BASE_RE, conjuntosDoProjeto, type Credenciais, type ExecutorBanco, HOST_RE, NOME_TIPO, opcaoMariadb, PORTA_PADRAO } from './banco.ts'
import { lerProjetos } from './projetos.ts'
import { type ExecutorRede, lerConfigRede } from './rede.ts'
import { valoresDoProjeto } from './variaveis.ts'

export const MAX_LINHAS = 500
/** O teto de uma célula na tela: um texto maior chega cortado (a tela diz que cortou). */
export const TETO_DA_CELULA = 4000
export const LIMITE_SQL = 20_000
/** Quanto a VPN que o console subiu fica de pé depois da última consulta. */
export const VPN_OCIOSA_MS = 10 * 60_000

export type DialetoSql = 'mariadb' | 'sqlserver'

export type Recusa = { ok: false; status: 400 | 404 | 409 | 500 | 502 | 503; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

// ------------------------------------------------------------------ a guarda

/** As mesmas da guarda dos agentes: escrita, permissão, administração, tempo, outra fonte de dados e troca de contexto. */
const PALAVRAS_PROIBIDAS = ['INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'TRUNCATE', 'MERGE', 'GRANT', 'REVOKE', 'DENY', 'BACKUP', 'RESTORE', 'SHUTDOWN', 'RECONFIGURE', 'DBCC', 'KILL', 'WAITFOR', 'OPENROWSET', 'OPENQUERY', 'OPENDATASOURCE', 'BULK', 'CREATE', 'USE', 'EXEC', 'EXECUTE']
/** No MariaDB/MySQL: ler arquivo do servidor, segurar a conexão, travar. */
const PALAVRAS_PROIBIDAS_MARIADB = ['LOAD_FILE', 'SLEEP', 'BENCHMARK', 'GET_LOCK', 'RELEASE_LOCK', 'RELEASE_ALL_LOCKS', 'LOCK']

/**
 * A consulta do console, ou o motivo da recusa (a tela mostra o motivo). Aceita um `;` no fim (é o hábito), não aceita um no
 * meio. Diferente da guarda dos agentes, não exige LIMIT/TOP: quem corta as linhas é o servidor.
 */
export function guardaDoConsole(sql: unknown, dialeto: DialetoSql): { ok: true; sql: string } | { ok: false; motivo: string } {
  if (typeof sql !== 'string') return { ok: false, motivo: 'Escreva a consulta.' }
  const q = sql.trim().replace(/;\s*$/, '').trim()
  if (!q) return { ok: false, motivo: 'Escreva a consulta.' }
  if (q.length > LIMITE_SQL) return { ok: false, motivo: `Consulta longa demais (${q.length} caracteres; o limite é ${LIMITE_SQL}).` }
  if (q.includes(';')) return { ok: false, motivo: 'Uma instrução por vez: sem ";" no meio.' }
  if (q.includes('--') || q.includes('/*') || q.includes('*/') || (dialeto === 'mariadb' && q.includes('#'))) return { ok: false, motivo: 'Tire os comentários: o console não aceita comentário (ele pode esconder o que a consulta faz).' }
  if (!/^(?:SELECT|WITH)\b/i.test(q)) return { ok: false, motivo: 'Só leitura: a consulta começa com SELECT ou WITH.' }
  if (/\bINTO\b/i.test(q)) return { ok: false, motivo: 'Sem INTO: "SELECT … INTO" cria tabela ou arquivo.' }
  for (const p of PALAVRAS_PROIBIDAS) if (new RegExp(`\\b${p}\\b`, 'i').test(q)) return { ok: false, motivo: `Só leitura: "${p}" não é aceito (mesmo dentro de texto).` }
  if (dialeto === 'mariadb') {
    for (const p of PALAVRAS_PROIBIDAS_MARIADB) if (new RegExp(`\\b${p}\\b`, 'i').test(q)) return { ok: false, motivo: `"${p}" não é aceito: no MariaDB lê arquivo, segura a conexão ou trava linha.` }
    if (/(?:\bmysql\b|`mysql`)\s*\./i.test(q)) return { ok: false, motivo: 'O esquema "mysql" (usuários e senhas do banco) fica fora.' }
  } else {
    if (/\bsp_\w*/i.test(q)) return { ok: false, motivo: 'Sem stored procedure (sp_…): ela pode escrever.' }
    if (/\bxp_\w*/i.test(q)) return { ok: false, motivo: 'Sem procedure estendida (xp_…): ela roda fora do banco.' }
  }
  return { ok: true, sql: q }
}

// ------------------------------------------------------------------ o executor (de verdade, na VPS)

export type RespostaDoExecutor = { ok: true; colunas: string[]; linhas: (string | null)[][]; cortado: boolean } | { ok: false; erro: string }
/** Roda uma consulta JÁ GUARDADA (ou uma interna, como o esquema), devolvendo no máximo `max` linhas. Injetável: o teste não tem banco. */
export type ExecutorConsulta = (c: Credenciais, sql: string, max: number) => Promise<RespostaDoExecutor>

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

// Com --xml o cliente ecoa a consulta entre tracejados antes do erro; a tela só precisa da linha do ERROR.
export function erroDoMariadb(texto: string): string {
  const linhas = texto.split('\n').map((l) => l.trim())
  const i = linhas.findIndex((l) => l.startsWith('ERROR'))
  return (i >= 0 ? linhas.slice(i).filter(Boolean).join('\n') : texto).trim()
}

export const consultaDeVerdade: ExecutorConsulta = async (c, sql, max) => {
  const PATH = process.env.PATH ?? '/usr/bin:/bin'
  if (c.tipo === 'mariadb') {
    const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-console-'))
    try {
      const arq = join(pasta, 'cliente.cnf')
      writeFileSync(arq, `[client]\nhost=${c.host}\nport=${c.porta}\nuser=${opcaoMariadb(c.usuario)}\npassword=${opcaoMariadb(c.senha)}\nconnect-timeout=10\n`, { mode: 0o600 })
      const cli = existsSync('/usr/bin/mariadb') ? 'mariadb' : 'mysql'
      // A consulta (já guardada, sem ";") roda numa transação só de leitura, com o corte de linhas do próprio servidor.
      const script = `SET SESSION TRANSACTION READ ONLY; START TRANSACTION READ ONLY; SET SESSION sql_select_limit=${max + 1}; ${sql}; ROLLBACK;`
      const r = await rodar(cli, [`--defaults-extra-file=${arq}`, '--xml', '-e', script, ...(c.base ? [c.base] : [])], { PATH }, 90_000)
      if (r.codigo !== 0) return { ok: false, erro: erroDoMariadb(r.erro || r.saida || `o cliente saiu com ${r.codigo}`) }
      const { colunas, linhas } = lerXmlDoMariadb(r.saida)
      return { ok: true, colunas, linhas: linhas.slice(0, max), cortado: linhas.length > max }
    } finally {
      rmSync(pasta, { recursive: true, force: true })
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

// ------------------------------------------------------------------ as credenciais de um ambiente

type Alvo = { cred: Credenciais; dialeto: DialetoSql; limpar: (t: string) => string; rotulo: string }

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

const subidasAqui = new Map<string, ReturnType<typeof setTimeout> | null>()

/** Garante a VPN do projeto (se ele tem uma). Se foi o console que a subiu, ela cai depois de `ociosaMs` sem consulta. */
async function garantirRede(raiz: string, apelido: string, rede: ExecutorRede, ociosaMs: number): Promise<{ ok: boolean; linhas: string[] }> {
  const cfg = lerConfigRede(raiz, apelido)
  if (cfg.tipo === 'nenhuma') return { ok: true, linhas: [] }
  const linhas: string[] = []
  if (!(await rede.dePe(cfg))) {
    const s = await rede.subir(cfg)
    linhas.push(...s.linhas)
    if (!s.ok) {
      await rede.descer(cfg).catch(() => undefined)
      return { ok: false, linhas: [...linhas, 'A VPN não subiu.'] }
    }
    linhas.push('VPN de pé (cai 10 min depois da última consulta).')
    subidasAqui.set(apelido, null)
  }
  if (subidasAqui.has(apelido)) {
    const t = subidasAqui.get(apelido)
    if (t) clearTimeout(t)
    const novo = setTimeout(() => {
      subidasAqui.delete(apelido)
      void rede.descer(cfg).catch(() => undefined)
    }, ociosaMs)
    novo.unref?.()
    subidasAqui.set(apelido, novo)
  }
  return { ok: true, linhas }
}

// ------------------------------------------------------------------ o que as rotas chamam

export type OpcoesDoConsole = { consulta: ExecutorConsulta; rede: ExecutorRede; banco: ExecutorBanco; ociosaMs?: number; agora?: () => Date }

/** `GET …/console-banco`: os ambientes do projeto, com o que falta para cada um funcionar. */
export async function ambientesDoConsole(raiz: string, apelido: string, banco: ExecutorBanco): Promise<{ ok: true; ambientes: AmbienteDoConsole[]; vpn: string } | Recusa> {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const disponiveis = await banco.disponiveis().catch(() => [] as TipoBanco[])
  const ambientes = conjuntosDoProjeto(raiz, apelido).map((c): AmbienteDoConsole => {
    const motivo = !c.tipo ? 'falta o tipo do banco (Configuração → Base de dados)' : c.falta.length ? `falta ${c.falta.join(', ')}` : !disponiveis.includes(c.tipo) ? `a VPS não tem cliente de ${NOME_TIPO[c.tipo]}` : null
    return { prefixo: c.prefixo, ambiente: c.ambiente, tipo: c.tipo, host: c.host, base: c.base, usuario: c.usuario, pronto: motivo === null, motivo }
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
    const rede = await garantirRede(raiz, apelido, o.rede, o.ociosaMs ?? VPN_OCIOSA_MS)
    if (!rede.ok) return recusa(503, 'vpn', `A VPN do projeto não subiu: ${rede.linhas.join(' · ')}`)
    const r = await o.consulta(alvo.cred, SQL_ESQUEMA[alvo.dialeto], 50_000).catch((e: unknown) => ({ ok: false as const, erro: String((e as Error)?.message ?? e) }))
    if (!r.ok) return recusa(502, 'banco', alvo.limpar(r.erro))
    return { ok: true, tabelas: agruparEsquema(r.linhas), rede: rede.linhas.map(alvo.limpar) }
  })
}

/** `POST …/console-banco/consulta {prefixo, sql}`: a consulta guardada, no máximo MAX_LINHAS linhas, registrada no log do projeto. */
export function consultarNoConsole(raiz: string, apelido: string, corpo: unknown, o: OpcoesDoConsole): Promise<{ ok: true; resultado: ResultadoDoConsole } | Recusa> {
  const dados = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const alvo = alvoDo(raiz, apelido, dados.prefixo)
  if ('ok' in alvo) return Promise.resolve(alvo)
  const g = guardaDoConsole(dados.sql, alvo.dialeto)
  if (!g.ok) return Promise.resolve(recusa(400, 'consulta-recusada', g.motivo))
  const agora = o.agora ?? (() => new Date())
  return emFila(apelido, async () => {
    const inicio = Date.now()
    const rede = await garantirRede(raiz, apelido, o.rede, o.ociosaMs ?? VPN_OCIOSA_MS)
    if (!rede.ok) return recusa(503, 'vpn', `A VPN do projeto não subiu: ${rede.linhas.join(' · ')}`)
    const r = await o.consulta(alvo.cred, g.sql, MAX_LINHAS).catch((e: unknown) => ({ ok: false as const, erro: String((e as Error)?.message ?? e) }))
    const ms = Date.now() - inicio
    registrar(raiz, apelido, { em: agora().toISOString(), prefixo: dados.prefixo as string, sql: g.sql, ok: r.ok, ms, ...(r.ok ? { linhas: r.linhas.length, cortado: r.cortado } : { erro: alvo.limpar(r.erro) }) })
    if (!r.ok) return recusa(502, 'banco', alvo.limpar(r.erro))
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
