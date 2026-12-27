// O "Testar conexão" do banco de cada ambiente, com as credenciais salvas nas
// variáveis do projeto (servidor/variaveis.ts): <prefixo>DB_HOST, DB_PORTA,
// DB_BASE, DB_USUARIO, DB_SENHA e DB_TIPO, onde o prefixo é o do ambiente
// (DEV_, HML_, PROD_ ou nenhum) mais o identificador opcional (DEV_ERP_). Há ainda
// <prefixo>DB_ESCRITA, que liga a escrita num segundo banco de DEV ou HML (`aceitaEscrita`).
//
// Só lê: a versão do servidor e quantas tabelas a base tem. Se o projeto tem
// VPN, ela sobe antes e cai depois (servidor/rede.ts#comRede).
//
// A senha nunca vai na linha de comando nem para a tela: no MariaDB/MySQL vai
// num arquivo de opções 600 numa pasta temporária 700, apagada no fim; no SQL
// Server vai pelo ambiente do processo do PHP. Toda mensagem de erro passa por
// um filtro que troca a senha, se aparecer, por ••••.

import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AmbienteVar, ConjuntoBanco, EstadoBanco, EtapaTeste, ResultadoBanco, TipoBanco } from '../compartilhado/tipos.ts'
import { lerProjetos } from './projetos.ts'
import { comRede, type ExecutorRede, lerConfigRede, type Recusa } from './rede.ts'
import { metasDoProjeto, salvarVariavel, valoresDoProjeto } from './variaveis.ts'

const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

export const TIPOS_BANCO: TipoBanco[] = ['mariadb', 'sqlserver', 'postgres']
export const NOME_TIPO: Record<TipoBanco, string> = { mariadb: 'MariaDB/MySQL', sqlserver: 'SQL Server', postgres: 'PostgreSQL' }
const CAMPO = /^([A-Z0-9_]*?)DB_(HOST|PORTA|BASE|USUARIO|SENHA|TIPO|ESCRITA)$/
export const HOST_RE = /^[A-Za-z0-9.-]{1,253}$/
export const BASE_RE = /^[A-Za-z0-9_$-]{1,64}$/
const HOST = HOST_RE
const BASE = BASE_RE

export type Credenciais = { tipo: TipoBanco; host: string; porta: number; base: string | null; usuario: string; senha: string }
export type ExecutorBanco = {
  disponiveis(): Promise<TipoBanco[]>
  consultar(c: Credenciais): Promise<{ ok: true; versao: string; tabelas: number } | { ok: false; erro: string }>
}

function rodar(cmd: string, args: string[], env: NodeJS.ProcessEnv, ms: number): Promise<{ codigo: number; saida: string; erro: string }> {
  return new Promise((ok) => {
    execFile(cmd, args, { timeout: ms, maxBuffer: 64 * 1024, env }, (e, stdout, stderr) => {
      ok({ codigo: e ? (typeof (e as { code?: unknown }).code === 'number' ? (e as { code: number }).code : 124) : 0, saida: String(stdout), erro: String(stderr) })
    })
  })
}

/** Um valor no arquivo de opções do cliente MariaDB, entre aspas e escapado. */
export const opcaoMariadb = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

const PHP_SQLSRV = `$h=getenv("MK_H");$d="sqlsrv:Server=".$h.",".getenv("MK_P").";LoginTimeout=10;TrustServerCertificate=1".(getenv("MK_B")!==""?";Database=".getenv("MK_B"):"");
try{$p=new PDO($d,getenv("MK_U"),getenv("MK_S"));$v=$p->query("SELECT @@VERSION")->fetchColumn();$n=$p->query("SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES")->fetchColumn();echo strtok($v,"\\n"),"\\n",$n,"\\n";}catch(Throwable $e){fwrite(STDERR,$e->getMessage());exit(1);}`

export const bancoDeVerdade: ExecutorBanco = {
  async disponiveis() {
    const t: TipoBanco[] = []
    if (existsSync('/usr/bin/mariadb') || existsSync('/usr/bin/mysql')) t.push('mariadb')
    const php = await rodar('php', ['-m'], process.env, 10_000)
    if (php.codigo === 0 && /^pdo_sqlsrv$/m.test(php.saida)) t.push('sqlserver')
    return t
  },
  async consultar(c) {
    if (c.tipo === 'mariadb') {
      const pasta = mkdtempSync(join(tmpdir(), 'mikoshi-banco-'))
      try {
        const arq = join(pasta, 'cliente.cnf')
        writeFileSync(arq, `[client]\nhost=${c.host}\nport=${c.porta}\nuser=${opcaoMariadb(c.usuario)}\npassword=${opcaoMariadb(c.senha)}\nconnect-timeout=10\n`, { mode: 0o600 })
        const cli = existsSync('/usr/bin/mariadb') ? 'mariadb' : 'mysql'
        const sql = 'SELECT VERSION(); SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE();'
        // `--defaults-file` (primeiro argumento) SUBSTITUI os arquivos de opções do usuário; `--defaults-extra-file` os somaria ao `~/.my.cnf`,
        // onde um agente com o mesmo usuário do sistema pode ter posto um `init-command`. O ambiente fecha `MYSQL_HOME` e o login file.
        const r = await rodar(cli, [`--defaults-file=${arq}`, '-N', '-B', '-e', sql, ...(c.base ? [c.base] : [])], { PATH: process.env.PATH ?? '/usr/bin:/bin', MYSQL_HOME: pasta, MYSQL_TEST_LOGIN_FILE: join(pasta, 'sem-mylogin.cnf') }, 30_000)
        if (r.codigo !== 0) return { ok: false, erro: (r.erro || r.saida || `o cliente saiu com ${r.codigo}`).trim() }
        const [versao, n] = r.saida.trim().split('\n')
        return { ok: true, versao: (versao ?? '').trim(), tabelas: Number(n ?? 0) || 0 }
      } finally {
        rmSync(pasta, { recursive: true, force: true })
      }
    }
    if (c.tipo === 'sqlserver') {
      const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', MK_H: c.host, MK_P: String(c.porta), MK_B: c.base ?? '', MK_U: c.usuario, MK_S: c.senha }
      const r = await rodar('php', ['-r', PHP_SQLSRV], env, 30_000)
      if (r.codigo !== 0) return { ok: false, erro: (r.erro || r.saida || `o PHP saiu com ${r.codigo}`).trim() }
      const [versao, n] = r.saida.trim().split('\n')
      return { ok: true, versao: (versao ?? '').trim(), tabelas: Number(n ?? 0) || 0 }
    }
    return { ok: false, erro: 'PostgreSQL ainda não tem cliente na VPS.' }
  }
}

const ambienteDoPrefixo = (p: string): AmbienteVar => (p.startsWith('DEV_') ? 'dev' : p.startsWith('HML_') ? 'hml' : p.startsWith('PROD_') ? 'prod' : 'geral')

const bancoPrincipal = (prefixo: string) => prefixo === 'DEV_' || prefixo === 'HML_'

/** Um SEGUNDO banco de desenvolvimento ou de homologação (`HML_CORE_`): o único caso em que a escrita se liga e desliga. */
export const escritaConfiguravel = (prefixo: string) => /^(DEV|HML)_([A-Z0-9]+_)+$/.test(prefixo)

/**
 * Onde o console e o chat escrevem. Os bancos principais (prefixo exato `DEV_` e `HML_`) aceitam sempre. Um segundo banco deles
 * só quando o dono ligou (`<prefixo>DB_ESCRITA=sim`): ele entra no projeto para ser lido, e liberar a escrita é decisão do
 * dono, por banco, tomada na Configuração. Produção, "geral" e o resto nunca aceitam, com ou sem a variável.
 */
export const aceitaEscrita = (prefixo: string, variavel: string | null | undefined) =>
  bancoPrincipal(prefixo) || (escritaConfiguravel(prefixo) && variavel?.trim().toLowerCase() === 'sim')

/** Os bancos do projeto, um por prefixo, sem a senha. */
export function conjuntosDoProjeto(raiz: string, apelido: string): ConjuntoBanco[] {
  const env = valoresDoProjeto(raiz, apelido)
  const metas = new Map(metasDoProjeto(raiz, apelido).map((m) => [m.nome, m]))
  const porPrefixo = new Map<string, Map<string, string>>()
  for (const nome of new Set([...env.keys(), ...metas.keys()])) {
    const m = CAMPO.exec(nome)
    if (!m) continue
    const g = porPrefixo.get(m[1]!) ?? new Map<string, string>()
    g.set(m[2]!, nome)
    porPrefixo.set(m[1]!, g)
  }
  return [...porPrefixo.entries()]
    .filter(([, campos]) => campos.has('HOST'))
    .map(([prefixo, campos]) => {
      const valor = (c: string) => {
        const n = campos.get(c)
        const v = n ? env.get(n) : undefined
        return v && v !== '' ? v : null
      }
      const tipo = valor('TIPO')
      const conj: ConjuntoBanco = {
        prefixo,
        ambiente: metas.get(campos.get('HOST')!)?.ambiente ?? ambienteDoPrefixo(prefixo),
        host: valor('HOST'),
        porta: valor('PORTA'),
        base: valor('BASE'),
        usuario: valor('USUARIO'),
        temSenha: valor('SENHA') !== null,
        tipo: TIPOS_BANCO.includes(tipo as TipoBanco) ? (tipo as TipoBanco) : null,
        escrita: aceitaEscrita(prefixo, valor('ESCRITA')),
        escritaConfiguravel: escritaConfiguravel(prefixo),
        falta: []
      }
      conj.falta = [!conj.host && 'host', !conj.usuario && 'usuário', !conj.temSenha && 'senha'].filter(Boolean) as string[]
      return conj
    })
    .sort((a, b) => a.prefixo.localeCompare(b.prefixo))
}

export async function estadoBanco(raiz: string, apelido: string, exec: ExecutorBanco): Promise<EstadoBanco> {
  return { conjuntos: conjuntosDoProjeto(raiz, apelido), vpn: lerConfigRede(raiz, apelido).tipo, tiposDisponiveis: await exec.disponiveis().catch(() => []) }
}

export const PORTA_PADRAO: Record<TipoBanco, number> = { mariadb: 3306, sqlserver: 1433, postgres: 5432 }

export async function testarBanco(raiz: string, apelido: string, corpo: unknown, banco: ExecutorBanco, rede: ExecutorRede): Promise<{ ok: true; resultado: ResultadoBanco } | Recusa> {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const conj = conjuntosDoProjeto(raiz, apelido).find((x) => x.prefixo === c.prefixo)
  if (!conj) return recusa(404, 'banco-inexistente', 'Não achei esse banco nas variáveis do projeto.')
  let tipo = conj.tipo
  if (c.tipo !== undefined) {
    if (!TIPOS_BANCO.includes(c.tipo as TipoBanco)) return recusa(400, 'tipo-invalido', 'Tipo de banco desconhecido.')
    tipo = c.tipo as TipoBanco
    if (tipo !== conj.tipo) {
      const r = salvarVariavel(raiz, apelido, { acao: 'salvar', nome: `${conj.prefixo}DB_TIPO`, ambiente: conj.ambiente, grupo: 'banco', descricao: 'Banco de dados: tipo', segredo: false, valor: tipo })
      if (!r.ok) return r
    }
  }
  if (!tipo) return recusa(400, 'sem-tipo', 'Escolha o tipo do banco.')
  if (conj.falta.length) return recusa(409, 'credenciais-incompletas', `Falta ${conj.falta.join(', ')} em ${conj.prefixo || 'geral'}DB_*.`)
  if (!(await banco.disponiveis()).includes(tipo)) return recusa(409, 'sem-cliente', `A VPS ainda não tem cliente de ${NOME_TIPO[tipo]}.`)
  if (!HOST.test(conj.host!)) return recusa(400, 'host-invalido', 'O host do banco tem caracteres estranhos.')
  if (conj.base && !BASE.test(conj.base)) return recusa(400, 'base-invalida', 'O nome da base tem caracteres estranhos.')
  const porta = conj.porta ? Number(conj.porta) : PORTA_PADRAO[tipo]
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) return recusa(400, 'porta-invalida', 'A porta do banco não é um número válido.')

  const env = valoresDoProjeto(raiz, apelido)
  const senha = env.get(`${conj.prefixo}DB_SENHA`) ?? ''
  const limpar = (t: string) => (senha ? t.split(senha).join('••••') : t).slice(0, 400)
  const inicio = Date.now()
  const etapas: EtapaTeste[] = []
  let versao: string | null = null
  let tabelas: number | null = null
  let entrou = false
  const r = await comRede(raiz, apelido, rede, etapas, async () => {
    const q = await banco.consultar({ tipo, host: conj.host!, porta, base: conj.base, usuario: conj.usuario!, senha }).catch((e: unknown) => ({ ok: false as const, erro: String((e as Error).message ?? e) }))
    if (q.ok) {
      entrou = true
      versao = limpar(q.versao)
      tabelas = q.tabelas
      etapas.push({ texto: `entrou em ${conj.host}:${porta}${conj.base ? `/${conj.base}` : ''} como ${conj.usuario}`, ok: true })
      etapas.push({ texto: `${NOME_TIPO[tipo!]} ${versao}${conj.base ? ` · ${tabelas} tabela${tabelas === 1 ? '' : 's'}` : ''}`, ok: null })
    } else etapas.push({ texto: limpar(q.erro), ok: false })
  })
  if (!r.ok && r.codigo === 'ocupado') return recusa(409, 'ocupado', 'Já tem um teste rodando neste projeto. Espere ele terminar.')
  return { ok: true, resultado: { ok: entrou, etapas: etapas.map((e) => ({ ...e, texto: limpar(e.texto) })), versao, tabelas, ms: Date.now() - inicio } }
}
