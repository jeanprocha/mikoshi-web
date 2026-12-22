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
import type { Pergunta, Projeto, ResumoProjeto } from '../compartilhado/tipos.ts'
import { type PedidoDeTeste, pedidoDeTesteDe } from '../compartilhado/teste.ts'
import { ESTADOS_ATIVOS, lerPergunta, listar, type ReterCartao } from './atividades.ts'
import { caminhos } from './config.ts'
import { lerReferencia } from './teste.ts'
import { type RepositorioDaArquiteta, repositoriosDaArquiteta } from './gitprojeto.ts'
import { cardDaRegistrada, cardDoCorpo, cardDoTitulo } from './card-do-pedido.ts'
import { enfileirar, estadoOnboarding, lancarOnboarding } from './onboarding.ts'
import { falhaDeLancamento, recusaDeTeto, recusaDoExecutor, sessaoRemotaViva, situacaoDoParalelo } from './executor.ts'
import type { ChecarSessao } from './respostas.ts'
import { chaveDaSessao, chaveDoProjeto, chavesDoProjeto, executorValido, type Pista, pistaDoJson, pistaEfetiva, projetoComExecutor, SLUG_DA_CHAVE } from './sessao-chave.ts'
import { pedidoDeAssumir } from '../compartilhado/sinal.ts'

/** O mesmo `MODELO_ARQUITETA` da v1 (`trabalho.ts`): a Arquiteta é sempre Opus. */
export const MODELO_ARQUITETA = process.env.MIKOSHI_MODELO_ARQUITETA || 'claude-opus-5-5'
export const LIMITE_PEDIDO = 20_000
const APELIDO = /^[a-z0-9][a-z0-9._-]{0,40}$/

/** Sobe a sessão tmux da Arquiteta; o pedido e os arquivos já estão prontos. */
/** `sessao`: o id da sessão a retomar (a Arquiteta continua a conversa); vazio, sessão nova. */
/**
 * `alvo` diz DE QUEM é a chave: o apelido do projeto e, na atividade de projeto com executor, o slug. A chave sozinha não basta: `at-<slug>`
 * não carrega o apelido, e deduzi-lo da chave (`replace(/^arq-/, '')`) errava justamente na atividade em paralelo.
 */
export type AlvoDoLancamento = { apelido: string; slug?: string; /** `'vps'`: a atividade da pista `vps` (chave `arq-`, mas tmux e não fila, mesmo com executor no projeto). Ausente no onboarding, que segue na fila. */ pista?: 'vps' }
export type Lancar = (chave: string, modelo: string, sessao: string, alvo: AlvoDoLancamento) => Promise<void>

/** A chave `arq-<apelido>` (sessão sem atividade, ou projeto sem executor). A da atividade, que pode ser `at-<slug>`, é `chaveDaSessao`. */
export const chaveDe = (apelido: string) => chaveDoProjeto(apelido)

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
      // Nome fora de [A-Za-z0-9._-]{1,40} vale como sem executor (a ponte decide igual): não vira nome de arquivo nem recusa por "fora do ar".
      ...(executorValido(executor) ? { executor: executorValido(executor) as string } : {})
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
      const arqPergunta = existsSync(join(sessoes, `${chaveDe(p.apelido)}.pergunta.json`))
      let pergunta: boolean
      let viva: boolean
      let falhou: ResumoProjeto['falhou']
      let perguntaSolta: Pergunta | null
      let vps: { viva: boolean } | undefined
      if (p.executor) {
        // Marco 2: cada atividade da instância tem a sessão e o cartão dela, e a `arq-` sobra para o onboarding e para a pista `vps` (tmux, uma por vez).
        // O projeto está `trabalhando` se QUALQUER sessão está viva e `espera-voce` se QUALQUER cartão está aberto (o da atividade, já descontado o que a tela retém, ou o solto).
        const naVps = andando.filter((a) => chaveDaSessao(raiz, p.apelido, a.slug) === chaveDoProjeto(p.apelido))
        // O `arq-` é da atividade da pista `vps` quando há uma andando (mesma regra do projeto sem executor); sem ela, é o cartão solto do onboarding.
        const arqDaVps = arqPergunta && !(naVps.length > 0 && !naVps.some((a) => a.perguntaAberta))
        pergunta = arqDaVps || andando.some((a) => a.perguntaAberta)
        const chaves = chavesDoProjeto(raiz, p.apelido)
        const estado = await Promise.all(chaves.map(async (c) => ({ chave: c.chave, viva: await checar(p.apelido, c.slug) })))
        // A ocupação da pista `vps`: o tmux de hoje, o mesmo `viva` dos projetos sem executor. Pergunta-se ao tmux direto (`onde: 'vps'`): sem isso
        // a chave `arq-` seria lida no executor, que é do onboarding.
        vps = { viva: await checar(p.apelido, undefined, 'vps') }
        viva = estado.some((e) => e.viva) || vps.viva
        // A falha de uma atividade que não subiu aparece mesmo com outra viva: só as chaves vivas ficam de fora.
        const vivas = new Set(estado.filter((e) => e.viva).map((e) => e.chave))
        if (vps.viva) vivas.add(chaveDoProjeto(p.apelido))
        falhou = ultimaFalha(raiz, p.apelido, vivas)
        perguntaSolta = arqPergunta && !naVps.length ? lerPergunta(raiz, p.apelido) : null
      } else {
        pergunta = arqPergunta && !(andando.length > 0 && !andando.some((a) => a.perguntaAberta))
        viva = await checar(p.apelido)
        falhou = viva ? null : ultimaFalha(raiz, p.apelido)
        // Só atividade ANDANDO dona a pergunta: as só registradas (sub-atividades esperando a vez) não.
        // Contá-las escondia a pergunta feita antes de abrir a atividade (REIN, 2026-10-21).
        perguntaSolta = pergunta && !andando.length ? lerPergunta(raiz, p.apelido) : null
      }
      const paralelo = situacaoDoParalelo(raiz, p)
      return {
        ...p,
        arquiteta: pergunta ? 'espera-voce' : viva ? 'trabalhando' : 'livre',
        emCurso: deste.filter((a) => a.local === 'atividades').length,
        concluidas: deste.filter((a) => a.local === 'backlog').length,
        ultimaEm: recentes[0]?.criadaEm ?? null,
        recentes: recentes.slice(0, 3).map((a) => ({ slug: a.slug, titulo: a.titulo, estado: a.estado, local: a.local, criadaEm: a.criadaEm, ...(a.respondida ? { respondida: a.respondida } : {}), ...(a.encerradaSemCodigo ? { encerradaSemCodigo: a.encerradaSemCodigo } : {}) })),
        falhou,
        perguntaSolta,
        ...(paralelo ? { paralelo } : {}),
        ...(vps ? { vps } : {}),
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
export function abertura(p: Projeto, pedido: string, mensagemDoJean: string | null = pedido, repositorios: RepositorioDaArquiteta[] = [], teste?: PedidoDeTeste, assumir?: { slug: string }): string {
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
      ...(teste ? { teste } : {}),
      // A registrada que esta sessão assume: a ponte a toma pelo slug (a pasta já existe), não cria casca nem pasta nova.
      ...(assumir ? { assumir: { slug: assumir.slug } } : {})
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
export function criarRecebida(raiz: string, apelido: string, pedido: string, agora = new Date(), pista?: Pista, card?: number): { slug: string; pasta: string } {
  const c = caminhos(raiz)
  const pad = (n: number) => String(n).padStart(2, '0')
  const data = `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}`
  const texto = slugDoTexto(textoDoNome(pedido)) || 'atividade'
  // Uma recebida que ficou para trás (a sessão caiu antes de a Arquiteta decidir) não pode virar a dona deste
  // pedido: a Arquiteta assume a ativa mais antiga. Ela fecha como respondida (o mesmo fim que a ponte dá à recebida
  // que não virou trabalho: concluída com `respondida`, nunca cancelada) e vai para o backlog, com o porquê.
  // Projeto com executor (marco 2) NÃO fecha a da instância: lá cada atividade tem a própria sessão e a própria chave, então a outra `recebida`
  // é uma atividade legítima que acabou de abrir em paralelo, e fechá-la mataria um pedido do Jean que ninguém decidiu abandonar.
  // A pista `vps` divide a `arq-` e o tmux como um projeto sem executor (uma Arquiteta só): a `recebida` da pista `vps` que ficou para trás
  // fecha, e SÓ ela (`apelido` igual e `pista: "vps"`): a da instância ao lado não é desta conta.
  const comExecutor = projetoComExecutor(raiz, apelido)
  for (const s of (!comExecutor || pista === 'vps') && existsSync(c.atividades) ? readdirSync(c.atividades) : []) {
    const arq = join(c.atividades, s, 'atividade.json')
    try {
      const a = JSON.parse(readFileSync(arq, 'utf8')) as { apelido?: string; estado?: string }
      if (a.apelido !== apelido || a.estado !== 'recebida') continue
      if (comExecutor && pistaDoJson(a) !== 'vps') continue
      writeFileSync(arq, JSON.stringify({ ...a, estado: 'concluida', respondida: true, concluidaEm: agora.toISOString(), pasta: join(c.backlog, s) }, null, 2), 'utf8')
      writeFileSync(join(c.atividades, s, 'historico.md'), `${readFileSync(join(c.atividades, s, 'historico.md'), 'utf8')}\n## Respondida\n\nUm pedido novo chegou antes de a Arquiteta decidir o que este era; este fechou sem virar trabalho.\n`, 'utf8')
      mkdirSync(c.backlog, { recursive: true })
      renameSync(join(c.atividades, s), join(c.backlog, s))
    } catch {
      // pasta sem atividade.json legível: não é desta conta
    }
  }
  // O slug vira parte da chave `at-<slug>` (só `[a-z0-9-]`, até 160), e o apelido pode ter `.` e `_`: no projeto com executor eles viram `-`.
  const prefixo = comExecutor ? apelido.replace(/[^a-z0-9-]/g, '-') : apelido
  const base = `${prefixo}-${data}-${texto}`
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
        // O card do Azure que a atividade trata (21/12/2026): a documentação depende dos cards, e sem este número ninguém liga a atividade ao retrato.
        ...(card ? { card } : {}),
        // Com executor a pista vai SEMPRE explícita: a ponte e a web leem a mesma chave a partir dela. Sem executor o campo não existe.
        ...(comExecutor ? { pista: pista ?? 'instancia' } : {}),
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

/**
 * Por que a pista não é a pedida (ou a padrão): o modo teste só roda na VPS, a instância pedida estava fora do ar, ou (sem `onde`) a plataforma
 * escolheu a VPS porque o teto da instância estava cheio.
 */
export type PistaPor = 'executor-fora-do-ar' | 'modo-teste' | 'instancia-cheia'

/**
 * A recusa de quando as duas pistas estão ocupadas e quem abriu não escolheu uma (20/12/2026: a sessão pedia `vps`, ouvia "ocupada" e
 * perguntava ao Jean "VPS ou instância?"; o Jean não escolhe pista). A mensagem diz o que ocupa cada uma, para a conversa contar sem perguntar.
 */
function recusaSemPista(raiz: string, projeto: Pick<Projeto, 'apelido' | 'executor'>) {
  const s = situacaoDoParalelo(raiz, projeto)
  const naInstancia = !s
    ? 'a instância está no teto'
    : s.vivas >= s.teto
      ? `a instância tem ${s.vivas} de ${s.teto} atividades do ${projeto.apelido} (o teto por projeto)`
      : `a instância do executor "${projeto.executor}" tem ${s.total} de ${s.tetoTotal} atividades (somando os projetos)`
  return { ok: false as const, status: 409 as const, codigo: 'sem-pista-livre', mensagem: `Não há pista livre para o ${projeto.apelido} agora: ${naInstancia} e a VPS tem uma atividade andando (ela roda uma por vez). A plataforma escolhe a pista sozinha: espere uma terminar e abra de novo, sem perguntar onde.` }
}

/**
 * Exceção TEMPORÁRIA da escolha automática: a atividade que é PROVA no ambiente de teste do cliente prefere a VPS e não cai para a instância.
 * A prova de tela a partir da instância está em produção desde 19/12/2026, mas ainda não foi provada com navegador e site de verdade.
 * Quem sabe que é prova é a sessão de conversa (`prova: true` no corpo: a natureza da atividade, não uma escolha de pista); o `tipo` da
 * registrada só nasce depois da SPEC, e a segunda condição fica para o dia em que ela o trouxer. Quando a instância for provada, é só
 * devolver `false` aqui (ou apagar a função e as linhas que a usam).
 */
const provaPrefereVps = (prova: boolean, tipo?: unknown) => prova || tipo === 'verificacao'

/** A mensagem de quando a prova espera a VPS (ocupada), sem cair para a instância. */
const MENSAGEM_PROVA_ESPERA_A_VPS = 'A prova no ambiente de teste do cliente roda na VPS, que tem uma atividade andando (uma por vez). Ela espera essa terminar; não abra a prova em outra pista.'

/** O `prova` do corpo: ausente vale `false`; só booleano é valor (qualquer outro é erro do cliente, como o `onde` torto). */
export function provaDoCorpo(dados: Record<string, unknown>): { ok: true; prova: boolean } | { ok: false; mensagem: string } {
  const prova = dados.prova
  if (prova === undefined || prova === null) return { ok: true, prova: false }
  if (typeof prova === 'boolean') return { ok: true, prova }
  return { ok: false, mensagem: 'O campo "prova" aceita só true ou false.' }
}

/**
 * O `onde` do corpo (`abrirAtividade`, `assumirRegistrada` e as rotas de task): ausente (ou `null`) vale "sem preferência"; só `"vps"` e
 * `"instancia"` são valores. Qualquer outro é erro do cliente, inclusive em projeto sem executor (onde o valor bom é ignorado): um
 * valor torto num projeto sem executor ficaria escondido até alguém abrir o mesmo pedido num projeto com executor.
 */
export function ondeDoCorpo(dados: Record<string, unknown>): { ok: true; onde: Pista | null } | { ok: false; mensagem: string } {
  const onde = dados.onde
  if (onde === undefined || onde === null) return { ok: true, onde: null }
  if (onde === 'vps' || onde === 'instancia') return { ok: true, onde }
  return { ok: false, mensagem: 'O campo "onde" aceita só "vps" ou "instancia".' }
}

export type ResultadoAbrir =
  | { ok: true; chave: string; em: string; onboarding?: boolean; slug?: string; /** Só em projeto com executor. */ pista?: Pista; pistaPor?: PistaPor }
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

  // O modo teste renomeia a pasta da atividade (`-teste-N`) depois de aberta, e a chave `at-<slug>` da sessão é o nome da pasta: a
  // sessão ficaria com os arquivos de um slug que já não existe. Recusado antes de qualquer outra coisa, executor no ar ou não.
  const o = ondeDoCorpo(dados)
  if (!o.ok) return { ok: false, status: 400, codigo: 'onde-invalido', mensagem: o.mensagem }
  const pv = provaDoCorpo(dados)
  if (!pv.ok) return { ok: false, status: 400, codigo: 'prova-invalida', mensagem: pv.mensagem }
  // O card vem do corpo ou, sem ele, do título do pedido (só se houver retrato desse card em disco). Projeto sem Azure nunca recusa por isso.
  const cd = cardDoCorpo(dados)
  if (!cd.ok) return { ok: false, status: 400, codigo: 'card-invalido', mensagem: cd.mensagem }
  const card = cd.card ?? (teste ? null : cardDoTitulo(raiz, apelido, pedido))

  // As duas pistas (só em projeto com executor). O modo teste renomeia a pasta da atividade (`-teste-N`) depois de aberta, e a chave `at-<slug>`
  // da instância é o nome da pasta: ele só roda na VPS (`arq-`, que não depende do nome). Executor fora do ar não recusa mais: a atividade pedida na
  // instância abre na VPS, e a resposta diz por quê. (Antes era 503; o Jean ficava sem saída com o notebook desligado.)
  // Sem `onde` a plataforma escolhe (20/12/2026): modo teste na VPS; a instância se está no ar e o teto tem vaga; senão a VPS (se livre, o que
  // as conferências abaixo dizem). O onboarding não escolhe: o pedido espera na fila e sobe na instância.
  // Projeto novo sem .IA: o pedido espera na fila e o onboarding vai na frente.
  const precisa = estadoOnboarding(raiz, apelido).falta
  let pista: Pista | null = null
  let pistaPor: PistaPor | undefined
  let provaNaVps = false
  const foraDoAr = recusaDoExecutor(raiz, projeto)
  if (projeto.executor) {
    if (teste) {
      pista = 'vps'
      pistaPor = 'modo-teste'
    } else if (o.onde === 'vps') pista = 'vps'
    else if (foraDoAr) {
      pista = 'vps'
      pistaPor = 'executor-fora-do-ar'
    } else if (o.onde === null && !precisa && provaPrefereVps(pv.prova)) {
      pista = 'vps' // sem pistaPor: é a natureza da atividade, não um motivo de falta de vaga
      provaNaVps = true
    } else if (o.onde === null && !precisa && recusaDeTeto(raiz, projeto)) {
      // Só espia o teto para escolher; a conferência que vale é a síncrona, logo antes de criar a pasta (mais abaixo).
      pista = 'vps'
      pistaPor = 'instancia-cheia'
    } else pista = 'instancia'
  }
  // O onboarding de projeto com executor roda na INSTÂNCIA (chave `arq-`, a mesma que a pista `vps` usa na VPS), e o pedido que espera na fila
  // sobe depois como atividade da instância. Logo a pista `vps` não tem onboarding para esperar: recusa, dizendo o caminho. Executor fora do ar
  // continua recusado como antes (503): sem ele o onboarding nunca sobe, e o pedido ficaria na fila de uma máquina desligada.
  if (projeto.executor && precisa && pista === 'vps' && !teste) {
    if (pistaPor === 'executor-fora-do-ar' && foraDoAr) return { ok: false, status: 503, codigo: 'executor-fora-do-ar', mensagem: foraDoAr }
    return { ok: false, status: 409, codigo: 'onboarding-na-instancia', mensagem: `O projeto ${apelido} ainda não tem a documentação (.IA) e o onboarding dele roda na instância do executor "${projeto.executor}". Abra o pedido sem escolher a VPS: ele espera na fila e sobe na instância quando o onboarding terminar.` }
  }
  // Com a VPS escolhida pela plataforma (instância cheia) a recusa diz o que ocupa as DUAS pistas, e não só a VPS.
  const ocupada = provaNaVps ? { ok: false as const, status: 409 as const, codigo: 'vps-ocupada', mensagem: MENSAGEM_PROVA_ESPERA_A_VPS } : pistaPor === 'instancia-cheia' ? recusaSemPista(raiz, projeto) : { ok: false as const, status: 409 as const, codigo: 'arquiteta-ocupada', mensagem: `A Arquiteta já está trabalhando no ${apelido}. Espere ela terminar ou responda o que ela perguntou.` }
  if (!projeto.executor) {
    // Sem executor, a Arquiteta é UMA por projeto: sessão viva = ocupada.
    if (await checar(apelido)) return ocupada
  } else if (pista === 'vps') {
    // Pista `vps`: uma por vez, como sem executor, e a `arq-` não pode estar com o onboarding remoto (viva, ou pedido ainda na fila).
    if (sessaoRemotaViva(raiz, chaveDoProjeto(apelido))) return { ok: false, status: 409, codigo: 'onboarding-em-andamento', mensagem: `O onboarding do ${apelido} está rodando (ou subindo) na instância do executor, com a mesma sessão que a VPS usaria. Espere ele terminar.` }
    if (await checar(apelido, undefined, 'vps')) return ocupada
  } else if (precisa) {
    // Com executor cada atividade da instância tem a sua; só o onboarding (a sessão `arq-`) é único, então só ele espera a `arq-` descer,
    // e também o tmux da pista `vps`: o onboarding e uma atividade da VPS não podem dividir a chave `arq-`.
    if (await checar(apelido)) return ocupada
    if (await checar(apelido, undefined, 'vps')) return { ok: false, status: 409, codigo: 'pista-vps-ocupada', mensagem: `Há uma atividade do ${apelido} rodando na VPS, que usa a mesma sessão do onboarding (que roda na instância). Espere ela terminar.` }
  }

  // A fila do onboarding guarda só o texto do pedido: a marca de teste se perderia no caminho, e a rodada subiria como
  // atividade comum, com o Jean de verdade respondendo e o merge pedido. Melhor recusar do que rodar errado.
  if (teste && precisa) return { ok: false, status: 409, codigo: 'teste-sem-onboarding', mensagem: 'Este projeto ainda não tem a documentação (.IA): faça o onboarding antes de abrir uma rodada de teste.' }
  // O teto de atividades em paralelo (só com executor). SÍNCRONO, sem `await` daqui até o `criarRecebida`: a pasta que ele cria é o que
  // passa a contar, e com um `await` no meio duas aberturas no mesmo instante leriam o mesmo número e passariam as duas. No onboarding
  // ainda não há atividade (o pedido espera na fila), então não conta.
  // Só a pista `instancia` ocupa vaga do teto (a `vps` tem a regra de uma por vez, acima).
  if (!precisa && pista !== 'vps') {
    const teto = recusaDeTeto(raiz, projeto)
    if (teto) return { ok: false, status: 409, codigo: teto.codigo, mensagem: teto.mensagem }
  }
  // A atividade do pedido nasce antes de a Arquiteta subir (ela a encontra ao começar). No onboarding, não:
  // o pedido espera na fila e quem roda primeiro é a atividade do onboarding.
  const recebida = precisa ? null : criarRecebida(raiz, apelido, pedido, new Date(), pista ?? undefined, card ?? undefined)
  try {
    if (precisa) {
      enfileirar(raiz, apelido, pedido)
      await lancarOnboarding(raiz, projeto, lancar)
    } else await lancarArquiteta(raiz, projeto, pedido, pedido, lancar, { comRepositorios: true, ...(teste ? { teste } : {}), ...(recebida ? { slug: recebida.slug } : {}) })
  } catch (err) {
    if (recebida) rmSync(recebida.pasta, { recursive: true, force: true })
    const msg = String(err instanceof Error ? err.message : err).slice(0, 300)
    return { ok: false, status: 500, codigo: 'falha-ao-lancar', mensagem: `Não consegui subir a Arquiteta: ${msg}` }
  }
  // No onboarding o pedido espera na fila e sobe na instância: é essa a pista dele.
  const pistaFinal = projeto.executor ? (precisa ? 'instancia' : pista) : null
  return { ok: true, chave: chaveDaSessao(raiz, apelido, recebida?.slug), em: new Date().toISOString(), ...(precisa ? { onboarding: true } : {}), ...(recebida ? { slug: recebida.slug } : {}), ...(pistaFinal ? { pista: pistaFinal } : {}), ...(pistaPor ? { pistaPor } : {}) }
}

export type ResultadoAssumir =
  | { ok: true; atividade: string | null; projeto: string; titulo: string; /** Sem executor, ou na pista `vps`: foi criada uma casca `recebida` pelo caminho de sempre (`pedido` é o texto dela). */ casca?: { pedido: string; onboarding: boolean }; /** Só em projeto com executor. */ pista?: Pista; pistaPor?: PistaPor }
  | { ok: false; status: 400 | 409 | 500 | 503; codigo: string; mensagem: string }

const recusaAssumir = (status: 400 | 409 | 500 | 503, codigo: string, mensagem: string): ResultadoAssumir => ({ ok: false, status, codigo, mensagem })

/**
 * Começa uma atividade `registrada` (o botão "Iniciar essa task").
 *
 * Projeto SEM executor, ou com executor e `onde: "vps"`: o caminho de sempre (uma casca `recebida` nova com o texto `pedidoDeAssumir`, que a
 * Arquiteta do tmux lê; com executor ela nasce com `pista: "vps"`).
 * Projeto COM executor e pista `instancia` (a que a plataforma escolhe sem `onde`, se o teto tem vaga; cheio, vai para a VPS): a instância nasce com a chave `at-<slug>` da PRÓPRIA registrada e a Arquiteta a assume
 * pelo slug. Uma casca nova teria outro slug e outra chave, e a instância subiria sem a pasta da registrada. Executor fora do ar vira `vps`.
 *
 * Com executor, toda conferência roda ANTES de gravar qualquer coisa e sem nenhum `await` entre elas e o enfileiramento: é o que
 * impede dois cliques (ou duas abas) de passarem os dois pelo mesmo teto ou pela mesma "sessão livre".
 */
export async function assumirRegistrada(raiz: string, slug: string, checar: ChecarSessao, lancar: Lancar, corpo: unknown = {}): Promise<ResultadoAssumir> {
  const o = ondeDoCorpo(corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>) : {})
  if (!o.ok) return recusaAssumir(400, 'onde-invalido', o.mensagem)
  const pv = provaDoCorpo(corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>) : {})
  if (!pv.ok) return recusaAssumir(400, 'prova-invalida', pv.mensagem)
  const pasta = join(caminhos(raiz).atividades, slug)
  let a: Record<string, unknown> | null = null
  try {
    // `slug` vem da URL (já limitado a [a-z0-9-]), mas a pasta é conferida de novo pelo SLUG_DA_CHAVE abaixo: nada sai de `atividades/`.
    const j: unknown = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8'))
    a = j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null
  } catch {
    a = null
  }
  const apelido = typeof a?.apelido === 'string' ? a.apelido : ''
  const projeto = lerProjetos(raiz).find((p) => p.apelido === apelido)
  if (!a || a.estado !== 'registrada' || !projeto) return recusaAssumir(409, 'nao-registrada', 'Esta atividade não está mais só registrada (ou o projeto dela não existe): não dá para iniciá-la por aqui.')
  const titulo = typeof a.titulo === 'string' && a.titulo.trim() ? a.titulo.trim() : slug
  // O card da registrada (22/12/2026): o dela, o da atividade de origem ou o do título, nessa ordem. É ele que a abertura da PO lê para trazer o card e as
  // decisões do time; sem isto a registrada de uma pendência abria sem nenhum dos dois.
  const card = cardDaRegistrada(raiz, apelido, a, titulo, { atividades: caminhos(raiz).atividades, backlog: caminhos(raiz).backlog })

  // A pista (só com executor). `onde` explícito vale como sempre (vps, ou a instância que cai na VPS com o executor fora do ar). Sem `onde`
  // a plataforma escolhe (20/12/2026): executor fora do ar → VPS; a prova (`verificacao`, ver `provaPrefereVps`) → VPS; senão a instância,
  // se o teto tem vaga, e a VPS quando ele está cheio. A espiada no teto só escolhe: a conferência que vale é a síncrona, mais abaixo.
  const foraDoAr = projeto.executor ? recusaDoExecutor(raiz, projeto) : null
  const provaNaVps = !!projeto.executor && o.onde === null && foraDoAr === null && provaPrefereVps(pv.prova, a.tipo) && !estadoOnboarding(raiz, apelido).falta
  const instanciaCheia = !!projeto.executor && o.onde === null && foraDoAr === null && !provaNaVps && recusaDeTeto(raiz, projeto) !== null
  const naVps = !projeto.executor || o.onde === 'vps' || foraDoAr !== null || provaNaVps || instanciaCheia
  const pistaPor: PistaPor | undefined = projeto.executor && o.onde !== 'vps' && foraDoAr !== null ? 'executor-fora-do-ar' : instanciaCheia ? 'instancia-cheia' : undefined
  if (naVps) {
    // Sem executor nada muda: o pedido de sempre, com a casca e a espera da Arquiteta do tmux. Com executor e pista `vps` é o mesmo caminho,
    // e a casca nasce `pista: "vps"` porque `onde` vai no corpo da abertura (a registrada de origem fica como está, só registrada).
    const pedido = pedidoDeAssumir(titulo)
    // O card vai no corpo (a casca nasce com ele); sem card o corpo é o de sempre, e `abrirAtividade` ainda procura o número no título do pedido.
    const r = await abrirAtividade(raiz, apelido, { pedido, ...(projeto.executor ? { onde: 'vps' } : {}), ...(card ? { card } : {}) }, checar, lancar)
    if (!r.ok) {
      if (r.codigo === 'arquiteta-ocupada' && instanciaCheia) {
        const sem = recusaSemPista(raiz, projeto)
        return recusaAssumir(sem.status, sem.codigo, sem.mensagem)
      }
      if (r.codigo === 'arquiteta-ocupada' && provaNaVps) return recusaAssumir(409, 'vps-ocupada', MENSAGEM_PROVA_ESPERA_A_VPS)
      return { ok: false, status: r.status === 503 ? 503 : r.status === 500 ? 500 : 409, codigo: r.codigo, mensagem: r.mensagem }
    }
    return { ok: true, atividade: r.slug ?? null, projeto: apelido, titulo, casca: { pedido, onboarding: r.onboarding === true }, ...(projeto.executor ? { pista: 'vps' as const } : {}), ...(pistaPor ? { pistaPor } : {}) }
  }

  // A chave `at-<slug>` só existe para slug que cabe nela; senão `chaveDaSessao` cairia em `arq-<apelido>` e a instância subiria na sessão errada.
  if (!SLUG_DA_CHAVE.test(slug))
    return recusaAssumir(409, 'nao-registrada', `O nome desta atividade (${slug}) não cabe numa sessão de executor: só letras minúsculas, dígitos e hífen, até 160 caracteres.`)
  // Duplo clique: o primeiro já enfileirou (ou a sessão já subiu).
  if (sessaoRemotaViva(raiz, `at-${slug}`)) return recusaAssumir(409, 'sessao-viva', 'Esta atividade já está sendo iniciada (ou já está rodando). Espere ela aparecer em andamento.')
  // Enquanto a atividade de origem vive, a instância dela ainda devolve a pasta da registrada para cá e sobrescreveria a que a nova lê.
  const origem = a.origem && typeof a.origem === 'object' ? (a.origem as Record<string, unknown>).slug : undefined
  if (typeof origem === 'string' && SLUG_DA_CHAVE.test(origem) && sessaoRemotaViva(raiz, `at-${origem}`))
    return recusaAssumir(409, 'origem-viva', `A atividade de origem (${origem}) ainda está fechando e a instância dela ainda manda a pasta desta registrada para cá. Tente de novo em instantes.`)
  const teto = recusaDeTeto(raiz, projeto)
  if (teto) return recusaAssumir(409, teto.codigo, teto.mensagem)

  // Só agora, com todas as conferências feitas: a registrada vai para a instância e diz isso no próprio `atividade.json` (a chave `at-` vem da pista).
  // Sem isto uma registrada que veio com `pista: "vps"` subiria na instância com a chave `arq-`.
  // O card entra no mesmo arquivo: a instância não tem a casca `recebida` que a VPS cria, e a abertura da PO lê o card do `atividade.json` da própria registrada.
  const gravar: Record<string, unknown> = { ...(a.pista !== 'instancia' ? { pista: 'instancia' } : {}), ...(card && a.card !== card ? { card } : {}) }
  if (Object.keys(gravar).length) {
    try {
      writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ ...a, ...gravar }, null, 2), 'utf8')
    } catch (err) {
      return recusaAssumir(500, 'falha-ao-lancar', `Não consegui gravar a pista da atividade: ${String(err instanceof Error ? err.message : err).slice(0, 300)}`)
    }
  }
  const pedido = `Assuma a atividade registrada ${slug} ("${titulo}"). O rascunho da SPEC está em ~/atividades/${slug}/SPEC.md. Chame assumir_atividade com o slug ${slug}, o tipo e o porte que ela pede.`
  try {
    await lancarArquiteta(raiz, projeto, pedido, pedido, lancar, { comRepositorios: true, slug, assumir: { slug } })
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err).slice(0, 300)
    return recusaAssumir(500, 'falha-ao-lancar', `Não consegui subir a Arquiteta: ${msg}`)
  }
  return { ok: true, atividade: slug, projeto: apelido, titulo, pista: 'instancia' }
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
export async function lancarArquiteta(raiz: string, projeto: Projeto, pedido: string, mensagemDoJean: string | null, lancar: Lancar, opcoes: { comRepositorios?: boolean; /** G30: abre como rodada de teste (o campo `teste` do `pedido.json`). */ teste?: PedidoDeTeste; /** A atividade desta sessão: com executor, a chave é `at-<slug>` e os arquivos são os dela. */ slug?: string; /** A registrada que a sessão assume (campo `assumir` do `pedido.json`). */ assumir?: { slug: string } } = {}) {
  const chave = chaveDaSessao(raiz, projeto.apelido, opcoes.slug)
  const arq = (sufixo: string) => join(caminhos(raiz).sessoes, `${chave}${sufixo}`)
  const temporario = `${arq('.pedido.json')}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, abertura(projeto, pedido, mensagemDoJean, opcoes.comRepositorios ? repositoriosDaArquiteta(raiz, projeto.apelido) : [], opcoes.teste, opcoes.assumir), 'utf8')
  renameSync(temporario, arq('.pedido.json'))
  for (const s of ['.interromper', '.jsonl.visto', '.pergunta.json', '.resposta.json', '.recado.json']) rmSync(arq(s), { force: true })
  writeFileSync(arq('.jsonl'), '')
  // A pista vem da atividade (o `atividade.json` que `criarRecebida` já gravou): é ela que manda para o tmux uma atividade de `arq-` num projeto com executor.
  const naVps = !!opcoes.slug && pistaEfetiva(raiz, projeto.apelido, opcoes.slug) === 'vps'
  await lancar(chave, MODELO_ARQUITETA, '', { apelido: projeto.apelido, ...(opcoes.slug && chave === `at-${opcoes.slug}` ? { slug: opcoes.slug } : {}), ...(naVps ? { pista: 'vps' as const } : {}) })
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

export type FalhaDaSessao = { mensagem: string; em: string | null; login: boolean; tipo?: 'repositorios-invalidos' }

/**
 * A falha mais recente entre as sessões do projeto. Sem executor há uma só (`arq-<apelido>`) e vale o que sempre valeu. Com executor
 * (marco 2) cada atividade ativa tem a própria chave `at-<slug>`, com o `.jsonl` e a falha de lançamento dela, mais a `arq-` do onboarding.
 * `vivas`: as chaves que estão de pé agora, que não têm falha a mostrar.
 */
export function ultimaFalha(raiz: string, apelido: string, vivas: ReadonlySet<string> = new Set()): FalhaDaSessao | null {
  const achadas = chavesDoProjeto(raiz, apelido)
    .filter((c) => !vivas.has(c.chave))
    .map((c) => falhaDaChave(raiz, c.chave))
    .filter((f): f is FalhaDaSessao => f !== null)
  // A mais nova primeiro; sem hora vale como a mais velha. O sort é estável: no empate fica a ordem das chaves.
  const hora = (f: FalhaDaSessao) => (f.em ? Date.parse(f.em) || 0 : 0)
  return achadas.sort((x, y) => hora(y) - hora(x))[0] ?? null
}

/**
 * Se a última sessão da Arquiteta desta chave morreu com erro (o processo
 * saiu com código diferente de 0) e nada começou depois. Lê só o fim do
 * `.jsonl`. Foi o que aconteceu no primeiro onboarding de verdade: o login do
 * Claude Code na VPS tinha expirado, a sessão caiu em um segundo, e a tela
 * dizia "entregue" sem mais nada.
 */
function falhaDaChave(raiz: string, chave: string): FalhaDaSessao | null {
  const arquivo = join(caminhos(raiz).sessoes, `${chave}.jsonl`)
  // Projeto com executor: o lançamento pode falhar lá (o pedido vai para `fila/falhas/`) sem que sessão nenhuma tenha escrito no
  // `.jsonl`. Só vale se for mais nova que o `.jsonl` (que a sessão escreve ao subir): falha anterior a uma sessão que subiu depois é passado.
  const remota = falhaDeLancamento(raiz, chave)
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
