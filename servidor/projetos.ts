// Os projetos e a abertura de uma atividade nova, sem o app da v1.
//
// Projetos: `<raiz>/mikoshi-web/projetos.json` (`[{ apelido, pasta, notas? }]`),
// semeado a partir do registro da v1 (`~/Mikoshi/projetos/*/projeto.json` no
// PC, só os de host VPS). Sem o arquivo, cada pasta de `<raiz>/projetos/` vira
// um projeto com o próprio nome de apelido, que é como os da VPS já estão.
//
// Abrir uma atividade faz na VPS o que `trabalho.ts#entregarAArquiteta` +
// `executarDestacado` da v1 fazem por ssh, na mesma ordem:
//
//   1. recusa se a sessão tmux `mikoshi-arq-<apelido>` já está de pé;
//   2. grava `sessoes/arq-<apelido>.pedido.json` (a abertura `iniciar`);
//   3. apaga interromper, visto, pergunta, resposta e recado da sessão anterior;
//   4. zera `sessoes/arq-<apelido>.jsonl`;
//   5. sobe `tmux new-session -d -s mikoshi-arq-<apelido> "rodar-arquiteta.sh arq-<apelido> '<modelo>' ''"`.
//
// O tmux sobe por `systemd-run --user --scope`: se o servidor do tmux nascesse
// dentro do serviço mikoshi-web, um `systemctl restart` (cada implantação)
// mataria a Arquiteta junto. O `ponte/vigia.mjs` da v1 já sobe a sessão fora
// do ssh, pelo cron, então esse ambiente é conhecido.

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Projeto, ResumoProjeto } from '../compartilhado/tipos.ts'
import { type PedidoDeTeste, pedidoDeTesteDe } from '../compartilhado/teste.ts'
import { ESTADOS_ATIVOS, lerPergunta, listar, type ReterCartao } from './atividades.ts'
import { caminhos } from './config.ts'
import { lerReferencia } from './teste.ts'
import { type RepositorioDaArquiteta, repositoriosDaArquiteta } from './gitprojeto.ts'
import { enfileirar, estadoOnboarding, lancarOnboarding } from './onboarding.ts'
import { falhaDeLancamento, recusaDoExecutor } from './executor.ts'
import type { ChecarSessao } from './respostas.ts'

/** O mesmo `MODELO_ARQUITETA` da v1 (`trabalho.ts`): a Arquiteta é sempre Opus. */
export const MODELO_ARQUITETA = process.env.MIKOSHI_MODELO_ARQUITETA || 'claude-opus-5-5'
export const LIMITE_PEDIDO = 20_000
const APELIDO = /^[a-z0-9][a-z0-9._-]{0,40}$/

/** Sobe a sessão tmux da Arquiteta; o pedido e os arquivos já estão prontos. */
/** `sessao`: o id da sessão a retomar (a Arquiteta continua a conversa); vazio, sessão nova. */
export type Lancar = (chave: string, modelo: string, sessao?: string) => Promise<void>

export const chaveDe = (apelido: string) => `arq-${apelido.replace(/[^A-Za-z0-9._-]/g, '_')}`

export function lerProjetos(raiz: string): Projeto[] {
  const arquivo = join(raiz, 'mikoshi-web', 'projetos.json')
  let crus: unknown[] = []
  if (existsSync(arquivo)) {
    try {
      const j: unknown = JSON.parse(readFileSync(arquivo, 'utf8'))
      crus = Array.isArray(j) ? j : []
    } catch {
      crus = []
    }
  } else {
    const pasta = join(raiz, 'projetos')
    try {
      crus = readdirSync(pasta)
        .filter((n) => statSync(join(pasta, n)).isDirectory())
        .map((n) => ({ apelido: n, pasta: join(pasta, n) }))
    } catch {
      crus = []
    }
  }
  const vistos = new Set<string>()
  const projetos: Projeto[] = []
  for (const c of crus) {
    if (!c || typeof c !== 'object') continue
    const { apelido, pasta, notas, nome, criadoEm, executor } = c as Record<string, unknown>
    if (typeof apelido !== 'string' || typeof pasta !== 'string') continue
    const a = apelido.toLowerCase()
    if (!APELIDO.test(a) || vistos.has(a)) continue
    vistos.add(a)
    projetos.push({
      apelido: a,
      pasta,
      ...(typeof notas === 'string' && notas.trim() ? { notas: notas.trim() } : {}),
      ...(typeof nome === 'string' && nome.trim() ? { nome: nome.trim() } : {}),
      ...(typeof criadoEm === 'string' ? { criadoEm } : {}),
      // Precisa sobreviver à leitura: `criarProjeto` e companhia regravam o registro a partir daqui, e perder o campo mandaria o projeto de volta ao tmux.
      ...(typeof executor === 'string' && executor.trim() ? { executor: executor.trim() } : {})
    })
  }
  return projetos.sort((x, y) => x.apelido.localeCompare(y.apelido))
}

/** Cada projeto com o que a home mostra: como está a Arquiteta, contagens e as atividades recentes. (A Conversa por projeto saiu daqui em 31/10, §11 R7: a sessão principal tem o próprio SSE.) */
export async function resumirProjetos(raiz: string, checar: ChecarSessao, reter?: ReterCartao): Promise<ResumoProjeto[]> {
  const { emCurso, backlog } = listar(raiz, reter)
  const sessoes = caminhos(raiz).sessoes
  return Promise.all(
    lerProjetos(raiz).map(async (p): Promise<ResumoProjeto> => {
      const deste = [...emCurso, ...backlog].filter((a) => a.apelido === p.apelido)
      const recentes = [...deste].sort((x, y) => Date.parse(y.criadaEm) - Date.parse(x.criadaEm))
      const andando = emCurso.filter((a) => a.apelido === p.apelido && ESTADOS_ATIVOS.includes(a.estado))
      // 12/11: o cartão que a tela ainda segura (o chat avaliando) não conta como "espera você".
      const pergunta = existsSync(join(sessoes, `${chaveDe(p.apelido)}.pergunta.json`)) && !(andando.length > 0 && !andando.some((a) => a.perguntaAberta))
      const viva = await checar(p.apelido)
      return {
        ...p,
        arquiteta: pergunta ? 'espera-voce' : viva ? 'trabalhando' : 'livre',
        emCurso: deste.filter((a) => a.local === 'atividades').length,
        concluidas: deste.filter((a) => a.local === 'backlog').length,
        ultimaEm: recentes[0]?.criadaEm ?? null,
        recentes: recentes.slice(0, 3).map((a) => ({ slug: a.slug, titulo: a.titulo, estado: a.estado, local: a.local, criadaEm: a.criadaEm, ...(a.respondida ? { respondida: a.respondida } : {}), ...(a.encerradaSemCodigo ? { encerradaSemCodigo: a.encerradaSemCodigo } : {}) })),
        falhou: viva ? null : ultimaFalha(raiz, p.apelido),
        // Só atividade ANDANDO dona a pergunta: as só registradas (sub-atividades esperando a vez) não.
        // Contá-las escondia a pergunta feita antes de abrir a atividade (REIN, 2026-10-21).
        perguntaSolta: pergunta && !andando.length ? lerPergunta(raiz, p.apelido) : null,
        onboarding: (() => {
          const o = estadoOnboarding(raiz, p.apelido)
          return { falta: o.falta, naFila: o.fila.pedidos.length, bloqueio: o.fila.bloqueio }
        })()
      }
    })
  )
}

/** `raizDoEnvelope` da v1: o chão da sessão é o HOME do dono da pasta. */
export function homeDe(pasta: string): string {
  const m = pasta.match(/^(\/home\/[^/]+|\/root)(?:\/|$)/)
  return m ? m[1]! : '/home/jean'
}

/** A abertura `iniciar` que a `ponte-arquiteta.mjs` lê do stdin, no formato da v1. */
export function abertura(p: Projeto, pedido: string, mensagemDoJean: string | null = pedido, repositorios: RepositorioDaArquiteta[] = [], teste?: PedidoDeTeste): string {
  const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64')
  // Na v1 o `pedido` é redigido pelo roteador e a mensagem literal vai à parte;
  // aqui quem escreve é o Jean, então os dois são o mesmo texto. Sem mensagem
  // (o onboarding automático), o campo sai: a v1 aceita a ausência.
  return (
    JSON.stringify({
      cmd: 'iniciar',
      pedidoBase64: b64(pedido),
      ...(mensagemDoJean ? { mensagemJeanBase64: b64(mensagemDoJean) } : {}),
      // Com dois ou mais, a Arquiteta trabalha em vários repositórios: cada fase no seu.
      projeto: { apelido: p.apelido, pasta: p.pasta, ...(repositorios.length >= 2 ? { repositorios } : {}) },
      home: homeDe(p.pasta),
      // G30: a rodada de teste. A ponte lê este campo, marca `atividade.json.teste` (com a rodada e a pasta da régua) e liga o dublê.
      ...(teste ? { teste } : {})
    }) + '\n'
  )
}

const slugDoTexto = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')

/**
 * 21/11 (B5): o pedido `/exec-spec REIN` + documento virava pasta `rein-<data>-exec-spec-rein-<título>`: o comando entrava no nome.
 * Quando o texto abre com `/exec-spec` ou `/exec-plan`, o nome sai do título do documento (a primeira linha não vazia depois da linha do
 * comando, sem o `# `); sem documento ou sem título aproveitável, fica o texto inteiro como sempre.
 */
export function textoDoNome(pedido: string): string {
  const [comando = '', ...resto] = pedido.trimStart().split('\n')
  if (!/^\/exec-(spec|plan)(\s|$)/.test(comando)) return pedido
  const titulo = resto.map((l) => l.trim()).find(Boolean)?.replace(/^#+\s*/, '').trim()
  return titulo && slugDoTexto(titulo) ? titulo : pedido
}

/**
 * A atividade nasce no envio (2026-10-22). Antes ela só existia quando a
 * Arquiteta chamava `iniciar_atividade`, minutos depois: a tela demorava a
 * mostrar que havia trabalho, e uma pergunta feita antes da SPEC caía na Visão
 * geral como "pergunta solta". Agora a plataforma grava a pasta com o pedido,
 * no estado `recebida`; a Arquiteta assume esta mesma (mikoshi,
 * `atividades.ts#assumirRecebida`) ou, se era só uma pergunta, a ponte a fecha
 * como respondida. O slug segue a regra da ponte: `<apelido>-<data>-<texto>`.
 */
export function criarRecebida(raiz: string, apelido: string, pedido: string, agora = new Date()): { slug: string; pasta: string } {
  const c = caminhos(raiz)
  const pad = (n: number) => String(n).padStart(2, '0')
  const data = `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}`
  const texto = slugDoTexto(textoDoNome(pedido)) || 'atividade'
  // Uma recebida que ficou para trás (a sessão caiu antes de a Arquiteta decidir) não pode virar a dona deste
  // pedido: a Arquiteta assume a ativa mais antiga. Ela fecha como respondida (o mesmo fim que a ponte dá à recebida
  // que não virou trabalho: concluída com `respondida`, nunca cancelada) e vai para o backlog, com o porquê.
  for (const s of existsSync(c.atividades) ? readdirSync(c.atividades) : []) {
    const arq = join(c.atividades, s, 'atividade.json')
    try {
      const a = JSON.parse(readFileSync(arq, 'utf8')) as { apelido?: string; estado?: string }
      if (a.apelido !== apelido || a.estado !== 'recebida') continue
      writeFileSync(arq, JSON.stringify({ ...a, estado: 'concluida', respondida: true, concluidaEm: agora.toISOString(), pasta: join(c.backlog, s) }, null, 2), 'utf8')
      writeFileSync(join(c.atividades, s, 'historico.md'), `${readFileSync(join(c.atividades, s, 'historico.md'), 'utf8')}\n## Respondida\n\nUm pedido novo chegou antes de a Arquiteta decidir o que este era; este fechou sem virar trabalho.\n`, 'utf8')
      mkdirSync(c.backlog, { recursive: true })
      renameSync(join(c.atividades, s), join(c.backlog, s))
    } catch {
      // pasta sem atividade.json legível: não é desta conta
    }
  }
  const base = `${apelido}-${data}-${texto}`
  let slug = base
  for (let n = 2; existsSync(join(c.atividades, slug)) || existsSync(join(c.backlog, slug)); n++) slug = `${base}-${n}`
  const pasta = join(c.atividades, slug)
  mkdirSync(pasta, { recursive: true })
  const titulo = pedido.replace(/\s+/g, ' ').trim()
  writeFileSync(
    join(pasta, 'atividade.json'),
    JSON.stringify(
      {
        apelido,
        slug,
        titulo: titulo.length > 80 ? `${titulo.slice(0, 79)}…` : titulo,
        objetivo: pedido.trim(),
        estado: 'recebida',
        fases: [],
        criadaEm: agora.toISOString(),
        custoFasesUsd: 0,
        pasta
      },
      null,
      2
    ),
    'utf8'
  )
  writeFileSync(join(pasta, 'historico.md'), `# Pedido recebido\n\n> ${pedido.trim().replace(/\n/g, '\n> ')}\n`, 'utf8')
  return { slug, pasta }
}

export type ResultadoAbrir =
  | { ok: true; chave: string; em: string; onboarding?: boolean; slug?: string }
  | { ok: false; status: 400 | 404 | 409 | 500 | 503; codigo: string; mensagem: string }

export async function abrirAtividade(raiz: string, apelido: string, corpo: unknown, checar: ChecarSessao, lancar: Lancar, opcoes: { /** A pasta das referências do modo teste (servidor/config.ts#pastaDasReferencias). */ referencias?: string } = {}): Promise<ResultadoAbrir> {
  const projeto = lerProjetos(raiz).find((p) => p.apelido === apelido)
  if (!projeto) return { ok: false, status: 404, codigo: 'projeto-inexistente', mensagem: 'Projeto não encontrado.' }
  const dados = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>) : {}
  // G30: a rodada de teste. O pedido é o `pedido.md` da referência, lido aqui no servidor: o texto que a tela mostra é só
  // para ler, e uma rodada comparável com as anteriores não pode depender do que o navegador mandou.
  let teste: PedidoDeTeste | undefined
  let cru: unknown = dados.pedido
  if (dados.teste !== undefined && dados.teste !== null) {
    const t = pedidoDeTesteDe(dados.teste)
    if (!t.ok) return { ok: false, status: 400, codigo: 'teste-invalido', mensagem: t.mensagem }
    const ref = lerReferencia(opcoes.referencias ?? join(raiz, 'mikoshi-ponte', 'referencias'), t.teste.referencia)
    if (!ref) return { ok: false, status: 404, codigo: 'referencia-inexistente', mensagem: `Não achei a referência ${t.teste.referencia} (precisa de um pedido.md na pasta das referências).` }
    teste = t.teste
    cru = ref.pedido
  }
  if (typeof cru !== 'string' || !cru.trim()) return { ok: false, status: 400, codigo: 'pedido-invalido', mensagem: 'Escreva o que a Arquiteta deve fazer.' }
  if (cru.length > LIMITE_PEDIDO) return { ok: false, status: 400, codigo: 'pedido-invalido', mensagem: `O pedido vai até ${LIMITE_PEDIDO} caracteres.` }
  const pedido = cru.trim()

  // Projeto com executor fora do ar: recusa ANTES de criar a atividade e de gravar o pedido. Aceitar deixaria uma `recebida`
  // esperando uma sessão que ninguém sobe. (Responder cartão e mandar recado não passam por aqui: ficam gravados e o executor atende ao voltar.)
  const foraDoAr = recusaDoExecutor(raiz, projeto)
  if (foraDoAr) return { ok: false, status: 503, codigo: 'executor-fora-do-ar', mensagem: foraDoAr }

  if (await checar(apelido))
    return {
      ok: false,
      status: 409,
      codigo: 'arquiteta-ocupada',
      mensagem: `A Arquiteta já está trabalhando no ${apelido}. Espere ela terminar ou responda o que ela perguntou.`
    }

  // Projeto novo sem .IA: o pedido espera na fila e o onboarding vai na frente.
  const precisa = estadoOnboarding(raiz, apelido).falta
  // A fila do onboarding guarda só o texto do pedido: a marca de teste se perderia no caminho, e a rodada subiria como
  // atividade comum, com o Jean de verdade respondendo e o merge pedido. Melhor recusar do que rodar errado.
  if (teste && precisa) return { ok: false, status: 409, codigo: 'teste-sem-onboarding', mensagem: 'Este projeto ainda não tem a documentação (.IA): faça o onboarding antes de abrir uma rodada de teste.' }
  // A atividade do pedido nasce antes de a Arquiteta subir (ela a encontra ao começar). No onboarding, não:
  // o pedido espera na fila e quem roda primeiro é a atividade do onboarding.
  const recebida = precisa ? null : criarRecebida(raiz, apelido, pedido)
  try {
    if (precisa) {
      enfileirar(raiz, apelido, pedido)
      await lancarOnboarding(raiz, projeto, lancar)
    } else await lancarArquiteta(raiz, projeto, pedido, pedido, lancar, { comRepositorios: true, ...(teste ? { teste } : {}) })
  } catch (err) {
    if (recebida) rmSync(recebida.pasta, { recursive: true, force: true })
    const msg = String(err instanceof Error ? err.message : err).slice(0, 300)
    return { ok: false, status: 500, codigo: 'falha-ao-lancar', mensagem: `Não consegui subir a Arquiteta: ${msg}` }
  }
  return { ok: true, chave: chaveDe(apelido), em: new Date().toISOString(), ...(precisa ? { onboarding: true } : {}), ...(recebida ? { slug: recebida.slug } : {}) }
}

/**
 * Grava o pedido e sobe a Arquiteta, na ordem da v1: pedido, limpeza dos
 * sentinelas da sessão anterior (o `.aviso.json` fica: é o outbox), `.jsonl`
 * zerado e o tmux. Quem chama já conferiu que a sessão está livre.
 *
 * `comRepositorios`: atividade comum leva a lista de repositórios do projeto.
 * O onboarding não leva — a .IA do projeto mora acima dos repositórios, fora
 * de qualquer um, e no modo de vários repositórios toda fase tem o seu.
 */
export async function lancarArquiteta(raiz: string, projeto: Projeto, pedido: string, mensagemDoJean: string | null, lancar: Lancar, opcoes: { comRepositorios?: boolean; /** G30: abre como rodada de teste (o campo `teste` do `pedido.json`). */ teste?: PedidoDeTeste } = {}) {
  const chave = chaveDe(projeto.apelido)
  const arq = (sufixo: string) => join(caminhos(raiz).sessoes, `${chave}${sufixo}`)
  const temporario = `${arq('.pedido.json')}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, abertura(projeto, pedido, mensagemDoJean, opcoes.comRepositorios ? repositoriosDaArquiteta(raiz, projeto.apelido) : [], opcoes.teste), 'utf8')
  renameSync(temporario, arq('.pedido.json'))
  for (const s of ['.interromper', '.jsonl.visto', '.pergunta.json', '.resposta.json', '.recado.json']) rmSync(arq(s), { force: true })
  writeFileSync(arq('.jsonl'), '')
  await lancar(chave, MODELO_ARQUITETA)
}

const rodar = (cmd: string, args: string[]) =>
  new Promise<void>((ok, falha) =>
    execFile(cmd, args, { timeout: 10_000 }, (erro, _saida, stderr) => (erro ? falha(Object.assign(new Error(String(stderr).trim() || erro.message), { code: (erro as NodeJS.ErrnoException).code })) : ok()))
  )

/** O lançamento de verdade, na VPS. */
export function lancarTmux(raiz: string): Lancar {
  return async (chave, modelo, sessao = '') => {
    const script = join(raiz, 'mikoshi-ponte', 'rodar-arquiteta.sh')
    if (!existsSync(script)) throw new Error(`não achei ${script}`)
    // `chave` só tem [A-Za-z0-9._-] e o modelo vem da config: nada a escapar.
    // O id de sessão vem do próprio jsonl (só [A-Za-z0-9-]); confere de novo antes de ir para a linha do tmux.
    const retomar = /^[A-Za-z0-9-]*$/.test(sessao) ? sessao : ''
    const tmux = ['new-session', '-d', '-s', `mikoshi-${chave}`, `${script} ${chave} '${modelo}' '${retomar}'`]
    try {
      await rodar('systemd-run', ['--user', '--scope', '--quiet', '--collect', 'tmux', ...tmux])
    } catch (err) {
      // Sem systemd-run (fora do systemd), o tmux direto ainda funciona.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      await rodar('tmux', tmux)
    }
  }
}

/**
 * Se a última sessão da Arquiteta neste projeto morreu com erro (o processo
 * saiu com código diferente de 0) e nada começou depois. Lê só o fim do
 * `.jsonl`. Foi o que aconteceu no primeiro onboarding de verdade: o login do
 * Claude Code na VPS tinha expirado, a sessão caiu em um segundo, e a tela
 * dizia "entregue" sem mais nada.
 */
export function ultimaFalha(raiz: string, apelido: string): { mensagem: string; em: string | null; login: boolean; tipo?: 'repositorios-invalidos' } | null {
  const arquivo = join(caminhos(raiz).sessoes, `${chaveDe(apelido)}.jsonl`)
  // Projeto com executor: o lançamento pode falhar lá (o pedido vai para `fila/falhas/`) sem que sessão nenhuma tenha escrito no
  // `.jsonl`. Só vale se for mais nova que o `.jsonl` (que a sessão escreve ao subir): falha anterior a uma sessão que subiu depois é passado.
  const remota = falhaDeLancamento(raiz, chaveDe(apelido))
  if (remota) {
    let jsonlEm = 0
    try {
      jsonlEm = statSync(arquivo).mtimeMs
    } catch {
      // sem `.jsonl`: nenhuma sessão subiu depois
    }
    if (Date.parse(remota.em) > jsonlEm) {
      const mensagem = remota.erro.split('\n')[0]!.slice(0, 300)
      return { mensagem, em: remota.em, login: /authenticat|oauth|login|credential/i.test(mensagem) }
    }
  }
  if (!existsSync(arquivo)) return null
  const texto = readFileSync(arquivo, 'utf8')
  // 25/10, sobras: bytes nulos (a queda da VPS deixa o fim do arquivo assim) não são espaço para o `trim()`; a última linha
  // virava `{}` e a falha da sessão deixava de ser vista ("entregue" sem mais nada). Sem os nulos, e pulando o que não é
  // JSON, o último evento de verdade volta a ser o último.
  const linhas = texto.slice(-64 * 1024).split('\n').map((l) => l.replace(/\0/g, '')).filter((l) => l.trim())
  const eventos: { event?: string; code?: number; mensagem?: string; em?: string; tipo?: string }[] = []
  for (const l of linhas) {
    try {
      eventos.push(JSON.parse(l) as { event?: string; code?: number; mensagem?: string; em?: string; tipo?: string })
    } catch {
      // linha cortada ou corrompida: pulada, não vira "último evento"
    }
  }
  const ultimo = eventos.at(-1)
  if (ultimo?.event !== 'processo-fim' || ultimo.code === 0) return null
  const erro = [...eventos].reverse().find((e) => e.event === 'erro')
  // 20/11: a ponte não abre mais a atividade com a lista de repositórios da ficha inválida e diz o motivo e o que corrigir NESTE erro.
  // A mensagem tem uns 300 caracteres só de moldura: cortar em 300 comia justamente o "o que corrigir". Ela vem inteira (e ganha tipo).
  if (erro?.tipo === 'repositorios-invalidos' && typeof erro.mensagem === 'string')
    return { mensagem: erro.mensagem.replace(/\s+/g, ' ').trim().slice(0, 1000), em: erro.em ?? null, login: false, tipo: 'repositorios-invalidos' }
  const bruta = String(erro?.mensagem ?? `a sessão saiu com o código ${ultimo.code}`).split('\n')[0]!
  const mensagem = bruta.replace(/^Error:\s*/, '').replace(/^Claude Code returned an error result:\s*/, '').slice(0, 300)
  return { mensagem, em: erro?.em ?? null, login: /authenticat|oauth|login|credential/i.test(mensagem) }
}
