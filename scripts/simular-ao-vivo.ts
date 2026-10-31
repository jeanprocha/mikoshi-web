// Sobe o servidor da fase 1 sobre uma CÓPIA das fixtures e faz a atividade
// viva do laboratório "acontecer agora": desloca os horários do JSONL vivo para
// que o último evento seja de alguns segundos atrás, e depois acrescenta, um
// por um, os eventos reais que vieram em seguida na atividade original (o
// resto da fase 4), com a hora de agora. Quando a fase 4 termina, marca a fase
// como ok no atividade.json e põe a 5 em curso. Tudo pelo caminho real: a tela
// recebe pelo SSE, como vai receber da VPS.
//
// Uso: npm run simular   (ou npm run dev, que sobe isto e o Vite juntos)
// Nada nas fixtures do repositório é alterado.

import { appendFileSync, cpSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import type { ClienteGitHub } from '../servidor/github.ts'
import { criarServidor } from '../servidor/http.ts'
import { criadorDePtyDeSimulacao } from '../servidor/terminal.ts'
import type { ExecutorConsulta } from '../servidor/console-banco.ts'
import { salvarRede } from '../servidor/rede.ts'
import { salvarVariavel } from '../servidor/variaveis.ts'
import { estadoOnboarding } from '../servidor/onboarding.ts'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))

const INTERVALO_MS = Number(process.env.SIMULAR_INTERVALO_MS ?? 2500)
const PORTA = Number(process.env.MIKOSHI_PORTA ?? 47840)

// Pasta fixa, recriada a cada início: no Windows o processo morto à força não
// passa pela limpeza do SIGINT, e uma pasta nova por execução se acumulava.
// O nome leva a porta: duas instâncias (MIKOSHI_PORTA diferentes) não podem dividir a pasta.
const raiz = join(tmpdir(), `mikoshi-simulacao-${PORTA}`)
rmSync(raiz, { recursive: true, force: true })
cpSync('fixtures/raiz', raiz, { recursive: true })
const limpar = () => rmSync(raiz, { recursive: true, force: true })

const vivo = join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-laboratorio.jsonl')
const ativ = join(raiz, 'atividades', 'laboratorio-2026-10-16-tarefas-vencidas-simulada', 'atividade.json')
const demo = join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.jsonl')
const EM = /"em":"([^"]+)"/g

/** Desloca todos os `em` do arquivo para o último cair em `ultimo`. */
function aproximar(arquivo: string, ultimo: number) {
  const texto = readFileSync(arquivo, 'utf8')
  const ems = [...texto.matchAll(EM)].map((m) => Date.parse(m[1]!)).filter(Number.isFinite)
  const delta = ultimo - Math.max(...ems)
  writeFileSync(arquivo, texto.replace(EM, (_, em: string) => `"em":"${new Date(Date.parse(em) + delta).toISOString()}"`))
  return delta
}
const agora = Date.now()
aproximar(vivo, agora - 15_000)
aproximar(demo, agora - 6 * 60_000)
aproximar(join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-laboratorio.pergunta.json'), agora - 15_000)
aproximar(join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.pergunta.json'), agora - 6 * 60_000)
for (const [arquivo, delta] of [
  [ativ, 0],
  [join(raiz, 'atividades', 'demo-2026-10-16-renomear-uma-tarefa', 'atividade.json'), 0]
] as const) {
  const a = JSON.parse(readFileSync(arquivo, 'utf8'))
  a.criadaEm = new Date(agora - (arquivo === ativ ? 8 : 25) * 60_000 + delta).toISOString()
  writeFileSync(arquivo, JSON.stringify(a, null, 2))
}

// G.29: as três vivas dos agentes (scripts/montar-vivas.mjs) também "acontecem agora": o último evento de cada uma cai
// 20 s atrás, e a atividade nasce no primeiro evento. Os projetos delas (ctrle2, vps-teste, rein) não estão no registro das
// fixtures, então a sessão da Arquiteta é desconhecida e a tela não as acusa de paradas.
const DOS_AGENTES = ['ctrle2', 'vps-teste', 'rein']
for (const apelido of DOS_AGENTES) {
  const jsonl = join(raiz, 'mikoshi-ponte', 'sessoes', `arq-${apelido}.jsonl`)
  aproximar(jsonl, agora - 20_000)
  const primeiro = Date.parse(/"em":"([^"]+)"/.exec(readFileSync(jsonl, 'utf8'))![1]!)
  for (const pasta of readdirSync(join(raiz, 'atividades')).filter((p) => p.startsWith(`${apelido}-`))) {
    const arq = join(raiz, 'atividades', pasta, 'atividade.json')
    const a = JSON.parse(readFileSync(arq, 'utf8'))
    // A registrada que a pendência virou nasceu depois do fechamento.
    a.criadaEm = new Date(a.estado === 'registrada' ? agora - 2 * 60_000 : primeiro).toISOString()
    writeFileSync(arq, JSON.stringify(a, null, 2))
  }
}

// Os próximos eventos reais: linhas 300 a 377 da atividade original (fim da fase 4).
const proximos = readFileSync(join('fixtures/raiz/backlog/laboratorio-2026-09-15-tarefas-vencidas-na-listagem/sessao.jsonl'), 'utf8')
  .split('\n')
  .slice(300, 378)
  .filter((l) => l.trim())

// Fora da VPS não há tmux: a simulação guarda quais "sessões" estão de pé.
// laboratorio e demo começam com a Arquiteta rodando (têm pergunta aberta); o
// sandbox das fixtures começa livre, para abrir uma atividade nova pela home.
const vivas = new Set(['laboratorio', 'demo', 'rein'])
/** Atividades abertas pela home nesta simulação: apelido → arquivo do atividade.json. */
const abertas = new Map<string, string>()

// ------------------------------------------------------------------ a Arquiteta, na abertura
// Faz, em poucos segundos, o começo do que a Arquiteta de verdade faz depois do
// `iniciar`: registra a atividade, escreve a SPEC e pede o ok do plano.
const sessoesDir = join(raiz, 'mikoshi-ponte', 'sessoes')
const fluxo = (apelido: string, ev: Record<string, unknown>) => appendFileSync(join(sessoesDir, `arq-${apelido}.jsonl`), JSON.stringify({ em: new Date().toISOString(), ...ev }) + '\n')
const slugDe = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)

const onboardings = new Set<string>()

function concluirOnboarding(apelido: string, arqAtividade: string) {
  const e = estadoOnboarding(raiz, apelido)
  for (const pastaIA of [e.projeto.pasta, ...e.repositorios.map((r) => join(r.pasta, '.IA'))]) {
    mkdirSync(join(pastaIA, 'state'), { recursive: true })
    writeFileSync(join(pastaIA, 'index.md'), `# .IA (simulação)\n\nEscrita pelo onboarding de mentira.\n`)
    writeFileSync(join(pastaIA, 'state', 'session.md'), 'Nada vivo agora.\n')
  }
  const a = JSON.parse(readFileSync(arqAtividade, 'utf8'))
  a.estado = 'concluida'
  a.concluidaEm = new Date().toISOString()
  for (const f of a.fases) f.estado = 'ok'
  writeFileSync(arqAtividade, JSON.stringify(a, null, 2))
  fluxo(apelido, { event: 'texto', tipo: 'marco', texto: 'Escrevi a .IA do projeto e de cada repositório. O pedido que esperava pode começar.' })
  const pasta = dirname(arqAtividade)
  cpSync(join(sessoesDir, `arq-${apelido}.jsonl`), join(pasta, 'sessao.jsonl'))
  renameSync(pasta, join(raiz, 'backlog', basename(pasta)))
  abertas.delete(apelido)
  onboardings.delete(apelido)
  vivas.delete(apelido)
  console.log(`[simulação] o onboarding de ${apelido} terminou; a sessão está livre`)
}

async function arquitetaFalsa(chave: string) {
  const apelido = chave.replace(/^arq-/, '')
  vivas.add(apelido)
  const abertura = JSON.parse(readFileSync(join(sessoesDir, `${chave}.pedido.json`), 'utf8')) as { pedidoBase64: string; teste?: { referencia: string } }
  const pedido = Buffer.from(abertura.pedidoBase64, 'base64').toString('utf8')
  const ehOnboarding = pedido.startsWith('Onboarding do projeto')
  if (ehOnboarding) onboardings.add(apelido)
  else onboardings.delete(apelido)
  const palavras = pedido.replace(/\s+/g, ' ').split(' ').slice(0, 7).join(' ')
  const titulo = ehOnboarding ? (/Título da atividade: "([^"]+)"/.exec(pedido)?.[1] ?? 'Onboarding') : palavras.charAt(0).toUpperCase() + palavras.slice(1).replace(/[.,;:]+$/, '')
  const hoje = new Date().toISOString().slice(0, 10)
  const slug = `${apelido}-${hoje}-${slugDe(titulo)}`
  const pasta = join(raiz, 'atividades', slug)
  const arq = join(pasta, 'atividade.json')
  console.log(`[simulação] a "Arquiteta" do ${apelido} recebeu o pedido: ${palavras}…`)
  fluxo(apelido, { event: 'sessao', sessionId: `simulada-${Date.now()}`, modelo: 'claude-opus-5' })

  setTimeout(() => {
    mkdirSync(pasta, { recursive: true })
    const a = { apelido, slug, titulo, objetivo: pedido, estado: 'spec', fases: [] as unknown[], criadaEm: new Date().toISOString(), pasta: `/home/jean/atividades/${slug}`, ...(abertura.teste ? { teste: { ...abertura.teste, rodada: 1, regua: `~/regua/${abertura.teste.referencia}/rodada-1` } } : {}) }
    writeFileSync(arq, JSON.stringify(a, null, 2))
    abertas.set(apelido, arq)
    fluxo(apelido, { event: 'atividade', resumo: { projeto: apelido, titulo, estado: 'spec', slug, fases: [], custoTotalUsd: 0 } })
    fluxo(apelido, { event: 'texto', tipo: 'marco', texto: `Registrei a atividade **${titulo}**. Vou ler o projeto e escrever a SPEC.` })
  }, 2500)

  setTimeout(() => {
    const a = JSON.parse(readFileSync(arq, 'utf8'))
    a.estado = 'aguardando-ok'
    a.fases = [
      { numero: 1, nome: 'O comando e os testes', estado: 'pendente', tentativa: 1, depende: [] },
      { numero: 2, nome: 'README', estado: 'pendente', tentativa: 1, depende: [1] }
    ]
    writeFileSync(arq, JSON.stringify(a, null, 2))
    writeFileSync(join(pasta, 'SPEC.md'), `# ${titulo}\n\n## Pedido\n\n${pedido}\n\n## Critérios\n\n- C1 (simulado) o comando faz o que o pedido diz.\n`)
    fluxo(apelido, { event: 'atividade', resumo: { projeto: apelido, titulo, estado: 'aguardando-ok', slug, fases: a.fases, custoTotalUsd: 0 } })
    const pergunta = {
      id: String(Date.now()),
      tipo: 'gate-plano',
      texto: `Plano de **${titulo}** pronto para o seu ok.\n\n2 fases. A SPEC está na pasta da atividade.`,
      frase: `O plano de ${titulo} está esperando o seu ok.`,
      fases: a.fases.map((f: { numero: number; nome: string }) => ({ numero: f.numero, nome: f.nome })),
      decisoes: ['Simulação: nada é executado de verdade.'],
      em: new Date().toISOString()
    }
    writeFileSync(join(sessoesDir, `${chave}.pergunta.json`), JSON.stringify(pergunta, null, 2))
    fluxo(apelido, { event: 'pergunta', ...pergunta })
    console.log(`[simulação] a "Arquiteta" do ${apelido} pediu o ok do plano`)
  }, 7000)
}

// ------------------------------------------------------------------ um GitHub de mentira
// Aceita qualquer token com cara de token do GitHub e oferece dois repositórios
// que, por baixo, são repositórios git locais nesta pasta temporária.
const origem = join(raiz, '_github-falso')
for (const nome of ['loja-web', 'loja-api']) {
  const bare = join(origem, `${nome}.git`)
  const trab = join(origem, `${nome}-trabalho`)
  const git = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  git(['init', '-q', '--bare', '-b', 'main', bare])
  git(['init', '-q', '-b', 'main', trab])
  writeFileSync(join(trab, 'README.md'), `# ${nome}

Repositório de mentira da simulação.
`)
  git(['-c', 'user.name=sim', '-c', 'user.email=sim@sim', 'add', '.'], trab)
  git(['-c', 'user.name=sim', '-c', 'user.email=sim@sim', 'commit', '-q', '-m', 'primeiro'], trab)
  git(['push', '-q', bare, 'HEAD:refs/heads/main', 'HEAD:refs/heads/develop'], trab)
}
const githubFalso: ClienteGitHub = {
  usuario: async (t) => (/^(ghp_|github_pat_)/.test(t) ? { login: 'jeanprocha', venceEm: null } : null),
  repositorios: async () => [
    { dono: 'jeanprocha', nome: 'loja-web', privado: true, url: 'https://github.com/jeanprocha/loja-web', atualizadoEm: new Date().toISOString() },
    { dono: 'jeanprocha', nome: 'loja-api', privado: true, url: 'https://github.com/jeanprocha/loja-api', atualizadoEm: new Date().toISOString() }
  ],
  urlDeClone: (_dono, nome) => join(origem, `${nome}.git`)
}

// Vercel e Railway de mentira: qualquer token de 16+ caracteres que comece com "ok" passa.
const servicoFalso = (usuario: string, projetos: string[]) => ({ testar: async (t: string) => (t.startsWith('ok') ? { usuario } : null), projetos: async () => projetos })
const servicosFalsos = { vercel: servicoFalso('jeanprocha', ['loja-site', 'loja-painel', 'curriculo']), railway: servicoFalso('jean@example.com', ['loja-api']) }

// VPN e banco de mentira: a VPN "sobe" em 1,5 s, só 192.168.2.89:22 responde, e o banco entra se tiver senha.
const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
let vpnDePe = false
const redeFalsa = {
  perfis: async () => ['ReinVPN'],
  snxDisponivel: () => true,
  dePe: async () => vpnDePe,
  subir: async () => (await pausa(1500), (vpnDePe = true), { ok: true, linhas: ['VPN ReinVPN: de pé; cai sozinha em 5 min (300 s).', '  rota: 10.11.0.0/24', '  rota: 192.168.2.0/24'] }),
  descer: async () => ((vpnDePe = false), { linhas: ['VPN ReinVPN: derrubada.'] }),
  tcp: async (h: string, p: number) => (await pausa(300), vpnDePe && h === '192.168.2.89' && p === 22)
}
// 31/10: o laboratório com VPN, para o botão VPN da atividade aparecer na simulação.
await salvarRede(raiz, 'laboratorio', { tipo: 'openvpn3', perfil: 'ReinVPN', alvos: ['192.168.2.89:22'] }, redeFalsa)
const bancoFalso = {
  disponiveis: async () => ['mariadb', 'sqlserver'] as ('mariadb' | 'sqlserver')[],
  consultar: async (c: { senha: string }) => (await pausa(800), c.senha ? { ok: true as const, versao: '10.6.23-MariaDB', tabelas: 276 } : { ok: false as const, erro: 'Access denied' })
}

// 31/10: a gaveta Banco na simulação. O laboratório ganha um banco de homologação (MariaDB) e um de DEV sem tipo, e o
// "banco" responde com um esquema e linhas inventadas — para a tela ser vista no PC, onde não há banco nem VPN.
for (const [nome, valor, segredo, ambiente] of [
  ['HML_DB_HOST', '192.168.2.89', false, 'hml'],
  ['HML_DB_BASE', 'ctrle7', false, 'hml'],
  ['HML_DB_USUARIO', 'leitor', false, 'hml'],
  ['HML_DB_SENHA', 'senha-de-mentira', true, 'hml'],
  ['HML_DB_TIPO', 'mariadb', false, 'hml'],
  ['DEV_DB_HOST', '192.168.2.90', false, 'dev']
] as const)
  salvarVariavel(raiz, 'laboratorio', { acao: 'salvar', nome, ambiente, grupo: 'banco', descricao: 'Banco de dados (simulação)', segredo, valor })

const ESQUEMA_FALSO: (string | null)[][] = [
  ['os3_os', 'os_id', 'int(11)', 'NO', 'PRI', 'BASE TABLE'],
  ['os3_os', 'cliente_id', 'int(11)', 'NO', 'MUL', 'BASE TABLE'],
  ['os3_os', 'status', 'varchar(20)', 'NO', '', 'BASE TABLE'],
  ['os3_os', 'aberta_em', 'datetime', 'NO', '', 'BASE TABLE'],
  ['os3_os', 'obs', 'text', 'YES', '', 'BASE TABLE'],
  ['cliente', 'cliente_id', 'int(11)', 'NO', 'PRI', 'BASE TABLE'],
  ['cliente', 'nome', 'varchar(120)', 'NO', '', 'BASE TABLE'],
  ['cliente', 'cidade', 'varchar(60)', 'YES', '', 'BASE TABLE'],
  ['temp_osn', 'numtemp', 'int(11)', 'NO', 'PRI', 'BASE TABLE'],
  ['temp_osn', 'os_id', 'int(11)', 'YES', '', 'BASE TABLE'],
  ['v_os_abertas', 'os_id', 'int(11)', 'NO', '', 'VIEW'],
  ['v_os_abertas', 'cliente', 'varchar(120)', 'NO', '', 'VIEW']
]
const consultaFalsa: ExecutorConsulta = async (_c, sql, max, modo = 'leitura') => {
  await pausa(500)
  if (modo !== 'leitura') return { ok: true, colunas: [], linhas: [], cortado: false, afetadas: /\bWHERE\b/i.test(sql) ? 3 : 620 }
  if (/information_schema/i.test(sql)) return { ok: true, colunas: ['t', 'c', 'tipo', 'nula', 'chave', 'tt'], linhas: ESQUEMA_FALSO, cortado: false }
  if (/nao_existe/i.test(sql)) return { ok: false, erro: "ERROR 1146 (42S02) at line 1: Table 'ctrle7.nao_existe' doesn't exist" }
  const total = /cliente/i.test(sql) ? 3 : 620
  const linhas = Array.from({ length: Math.min(total, max) }, (_, i) => [String(1000 + i), String((i % 7) + 1), ['aberta', 'fechada', 'cancelada'][i % 3]!, `2026-10-${String((i % 28) + 1).padStart(2, '0')} 0${i % 10}:15:00`, i % 4 === 0 ? null : `observação ${i}`])
  return { ok: true, colunas: ['os_id', 'cliente_id', 'status', 'aberta_em', 'obs'], linhas, cortado: total > max }
}

// G30: as referências e a régua das fixtures (só leitura), a menos que MIKOSHI_REFERENCIAS / MIKOSHI_REGUA apontem para outra pasta.
const servidor = criarServidor({ raiz, porta: PORTA, host: '127.0.0.1', pastaWeb: null, referencias: resolve(process.env.MIKOSHI_REFERENCIAS ?? 'fixtures/referencias'), regua: resolve(process.env.MIKOSHI_REGUA ?? 'fixtures/regua') }, {
  checarSessao: async (a) => vivas.has(a),
  terminal: criadorDePtyDeSimulacao(),
  lancar: arquitetaFalsa,
  github: githubFalso,
  servicos: servicosFalsos,
  rede: redeFalsa,
  banco: bancoFalso,
  consultaBanco: consultaFalsa,
  // Na simulação a escrita fica aberta; SIMULAR_COM_CHAVE=1 liga a trava de verdade
  // (servidor/chaves.ts) sobre a pasta temporária, para testar o "Liberar escrita".
  ...(process.env.SIMULAR_COM_CHAVE === '1' ? {} : { autorizar: () => true })
})

// ------------------------------------------------------------------ a ponte, na resposta
// Faz o que `ponte-arquiteta.mjs#perguntar` faz quando a resposta chega: confere
// o id, apaga resposta e pergunta, e escreve o evento `resposta` no JSONL. No ok
// do plano da demo, aprovar põe a atividade para executar; devolver faz a
// "Arquiteta" refazer o plano e pedir o ok de novo alguns segundos depois.
const sessoes = join(raiz, 'mikoshi-ponte', 'sessoes')
const atividadeDemo = join(raiz, 'atividades', 'demo-2026-10-16-renomear-uma-tarefa', 'atividade.json')
function lerJson<T>(arquivo: string): T | null {
  try {
    return JSON.parse(readFileSync(arquivo, 'utf8')) as T
  } catch {
    return null
  }
}
type PerguntaArquivo = { id: string; tipo: string; texto: string; [c: string]: unknown }
const ponte = setInterval(() => {
  for (const apelido of ['laboratorio', 'demo', 'rein', ...abertas.keys()]) {
    const arqResposta = join(sessoes, `arq-${apelido}.resposta.json`)
    const arqPergunta = join(sessoes, `arq-${apelido}.pergunta.json`)
    const r = lerJson<{ id?: string; texto?: string; aprovado?: boolean }>(arqResposta)
    const p = lerJson<PerguntaArquivo>(arqPergunta)
    if (!r || !p || (r.id && r.id !== p.id)) continue
    rmSync(arqResposta, { force: true })
    rmSync(arqPergunta, { force: true })
    const aprovado = r.aprovado === true
    appendFileSync(join(sessoes, `arq-${apelido}.jsonl`), JSON.stringify({ em: new Date().toISOString(), event: 'resposta', id: p.id, tipo: p.tipo, texto: String(r.texto ?? ''), aprovado }) + '\n')
    console.log(`[simulação] a ponte leu a resposta de ${apelido}: ${String(r.texto ?? '').slice(0, 80)}`)
    if (p.tipo === 'gate-merge' && aprovado) {
      const concluida = lerJson<Record<string, unknown>>(atividadeRein)
      if (concluida) writeFileSync(atividadeRein, JSON.stringify({ ...concluida, estado: 'concluida', concluidaEm: new Date().toISOString() }, null, 2))
      console.log('[simulação] merge autorizado; a atividade da rein concluiu')
    }
    if (p.tipo !== 'gate-plano') continue
    const arqAtividade = apelido === 'demo' ? atividadeDemo : abertas.get(apelido)
    if (!arqAtividade) continue
    const a = lerJson<{ estado: string; fases: { numero: number; estado: string }[] }>(arqAtividade)
    if (!a) continue
    if (aprovado) {
      a.estado = 'executando'
      if (a.fases[0]) a.fases[0].estado = 'em-curso'
      writeFileSync(arqAtividade, JSON.stringify(a, null, 2))
      appendFileSync(join(sessoes, `arq-${apelido}.jsonl`), JSON.stringify({ em: new Date().toISOString(), event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } }) + '\n')
      // O onboarding "faz o trabalho": escreve a .IA, conclui e libera a sessão,
      // e o despacho do servidor sobe o pedido que esperava na fila.
      if (onboardings.has(apelido)) setTimeout(() => concluirOnboarding(apelido, arqAtividade), 6000)
    } else {
      setTimeout(() => {
        const nova = { ...p, id: String(Date.now()), texto: `Refiz o plano com o seu comentário: "${String(r.texto ?? '')}".\n\n${p.texto}`, em: new Date().toISOString() }
        writeFileSync(arqPergunta, JSON.stringify(nova, null, 2))
        appendFileSync(join(sessoes, `arq-${apelido}.jsonl`), JSON.stringify({ event: 'pergunta', ...nova }) + '\n')
        console.log('[simulação] a "Arquiteta" refez o plano e pediu o ok de novo')
      }, 4000)
    }
  }
}, 300)
servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`[simulação] servidor em http://127.0.0.1:${PORTA} sobre ${raiz}`)
  console.log(`[simulação] um evento a cada ${INTERVALO_MS} ms (${proximos.length} no total)`)
})

let i = 0
const t = setInterval(() => {
  const linha = proximos[i++]
  if (!linha) {
    clearInterval(t)
    const a = JSON.parse(readFileSync(ativ, 'utf8'))
    const f4 = a.fases.find((f: { numero: number }) => f.numero === 4)
    const f5 = a.fases.find((f: { numero: number }) => f.numero === 5)
    if (f4) Object.assign(f4, { estado: 'ok', concluidaEm: new Date().toTimeString().slice(0, 5) })
    if (f5) Object.assign(f5, { estado: 'em-curso', emCursoDesde: new Date().toTimeString().slice(0, 5) })
    writeFileSync(ativ, JSON.stringify(a, null, 2))
    console.log('[simulação] fase 4 concluída no atividade.json; fim do roteiro')
    return
  }
  appendFileSync(vivo, linha.replace(EM, `"em":"${new Date().toISOString()}"`) + '\n')
}, INTERVALO_MS)

// G.29: doze segundos depois de a simulação subir, o fechamento da `rein` termina o review e pede o ok do merge — com a
// QA aprovada ao lado, para o cartão do merge mostrar "QA: N de M critérios provados". Aprovar conclui a atividade.
const atividadeRein = join(raiz, 'atividades', 'rein-2026-10-27-tarefas-vencidas-na-listagem', 'atividade.json')
const gateDoMerge = setTimeout(() => {
  const a = lerJson<Record<string, unknown>>(atividadeRein)
  if (!a) return
  a.estado = 'aguardando-merge'
  writeFileSync(atividadeRein, JSON.stringify(a, null, 2))
  const pergunta = {
    id: String(Date.now()),
    tipo: 'gate-merge',
    texto: [
      'Pronto para o merge de **Tarefas vencidas na listagem**.',
      '**Fica de fora:** o README sobre `--vencidas` com `--todas` virou a atividade registrada rein-2026-10-27-readme-vencidas-e-todas.',
      // G.29 bloco 1b: o bloco que `blocoDaDocumentacaoNoCartao` (ponte) escreve, à letra — o cartão o mostra estruturado.
      '**Documentação escrita pela arquiteta (documentar):**\n- d-1 (base de conhecimento): `docs/.IA/decisoes/0004-estado-vencida-na-listagem.md` — A atividade criou o estado "vencida" na listagem e o fechamento não pode dizer "nada a documentar".',
      '**Roteiro para você testar:**\n\n1. `node bin/tarefa.js listar --vencidas`\n2. `node bin/tarefa.js listar --ordem prazo`'
    ].join('\n\n'),
    frase: 'O merge de Tarefas vencidas na listagem espera o seu ok.',
    repositorios: [
      {
        nome: 'laboratorio',
        branch: 'mikoshi/rein-2026-10-27-tarefas-vencidas',
        base: 'main',
        commits: [
          { sha: '4be1c07', assunto: 'vencida() e ordenarPorPrazo() no domínio' },
          { sha: '9a77d3e', assunto: 'marca "vencida" na linha da listagem' },
          { sha: 'c20f8b1', assunto: 'listar --vencidas e --ordem prazo na porta' }
        ]
      }
    ],
    em: new Date().toISOString()
  }
  writeFileSync(join(sessoes, 'arq-rein.pergunta.json'), JSON.stringify(pergunta, null, 2))
  appendFileSync(join(sessoes, 'arq-rein.jsonl'), JSON.stringify({ event: 'pergunta', ator: 'arquiteta', ...pergunta }) + '\n')
  console.log('[simulação] a "Arquiteta" da rein terminou o review e pediu o ok do merge (com a QA aprovada)')
}, 12_000)

for (const sinal of ['SIGINT', 'SIGTERM'] as const)
  process.on(sinal, () => {
    clearInterval(t)
    clearInterval(ponte)
    clearTimeout(gateDoMerge)
    servidor.closeAllConnections()
    servidor.close()
    limpar()
    process.exit(0)
  })
