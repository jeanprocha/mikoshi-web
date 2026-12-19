// Leitura das atividades da Arquiteta direto do disco.
//
// A fonte de verdade é o `atividade.json` de cada pasta (escrito pela v1 em
// `src/main/atividades.ts`). Os tipos aqui são deliberadamente frouxos: a
// plataforma só LÊ, e um campo novo ou ausente no lado da Arquiteta não pode
// derrubar a tela. Tudo que a tela precisa e pode faltar é opcional.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { caminhos } from './config.ts'
import { chaveDaSessao } from './sessao-chave.ts'
import { modeloDaQaDe, papelDe, pendenciasDe, previewAtivoDe, qaDe, triagemDe } from '../compartilhado/agentes.ts'
import { lerPreview, previewEDeInstancia } from './preview.ts'
import { diarioParaATela, resumoDoPlano, topicosDoPlano } from './diarioArquivo.ts'
import { contagemDeFases, encerradaSemCodigoDe } from '../compartilhado/dispensa.ts'
import { testeDe } from '../compartilhado/teste.ts'
import { type EtiquetaDeRepositorio, etiquetasDoTexto, etiquetasDosRepositorios } from '../compartilhado/etiquetas.ts'
import { ESTADOS_ATIVOS, type Atividade, type Detalhe, type Local, type Pergunta, type Resumo } from '../compartilhado/tipos.ts'

export type { Atividade, Detalhe, EstadoAtividade, EstadoFase, Fase, Local, Pergunta, Resumo } from '../compartilhado/tipos.ts'

// A lista dos estados ativos mora em compartilhado/tipos.ts (o front lê a mesma): ver ali o porquê.
export { ESTADOS_ATIVOS }

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,159}$/
const APELIDO_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

export const slugValido = (s: string) => SLUG_RE.test(s)
export const apelidoValido = (s: string) => APELIDO_RE.test(s)

function lerJson<T>(arquivo: string): T | null {
  try {
    return JSON.parse(readFileSync(arquivo, 'utf8')) as T
  } catch {
    return null
  }
}

function pastasEm(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && slugValido(d.name))
    .map((d) => d.name)
}

/** Um `atividade.json` que não tem o mínimo para virar linha na lista é ignorado, não quebra a lista. */
function valida(a: unknown): a is Atividade {
  if (!a || typeof a !== 'object') return false
  const x = a as Record<string, unknown>
  return typeof x.slug === 'string' && typeof x.apelido === 'string' && typeof x.titulo === 'string' && typeof x.estado === 'string' && Array.isArray(x.fases)
}

/**
 * Onde está a pasta da atividade. Procura primeiro em `atividades/` porque a
 * pasta MIGRA para `backlog/` quando ela conclui: um slug que estava vivo há
 * um segundo pode já estar no backlog.
 */
export function localizar(raiz: string, slug: string): { pasta: string; local: Local } | null {
  if (!slugValido(slug)) return null
  const c = caminhos(raiz)
  for (const local of ['atividades', 'backlog'] as const) {
    const pasta = join(c[local], slug)
    if (existsSync(join(pasta, 'atividade.json'))) return { pasta, local }
  }
  return null
}

export function lerAtividade(pasta: string): Atividade | null {
  const a = lerJson<unknown>(join(pasta, 'atividade.json'))
  return valida(a) ? a : null
}

/**
 * A guarda da lista (06/12). Toda aba aberta pede a lista e os projetos a cada 4 s, e cada pedido relia TODOS os `atividade.json`
 * (379 arquivos, 9,8 MB na VPS): ~130 ms com o servidor, que é um processo só, parado. O terminal da web travava junto, com a tecla
 * e a saída esperando a vez. Conferir a data de cada arquivo custa ~4 ms: só é relida a pasta nova ou cujo arquivo mudou.
 *
 * Só se guarda a leitura feita com o arquivo já QUIETO há `FOLGA_DA_GUARDA_MS`: a data do arquivo anda em passos de milissegundos, e
 * duas gravações no mesmo passo com o mesmo tamanho passariam por "não mudou". Quem acabou de ser gravado é relido até assentar (são
 * as poucas atividades andando; o backlog, que é o grosso, não muda).
 */
const FOLGA_DA_GUARDA_MS = 2000
type Guardado = { marca: string; valor: unknown }
const guardaDaLista = new Map<string, Map<string, Guardado>>()

function lerComGuarda<T>(dir: string, ler: (pasta: string) => T | null): T[] {
  const antes = guardaDaLista.get(dir)
  const agora = new Map<string, Guardado>()
  const lidos: T[] = []
  for (const slug of pastasEm(dir)) {
    const pasta = join(dir, slug)
    let marca: string | null = null
    let quieto = false
    try {
      const st = statSync(join(pasta, 'atividade.json'))
      marca = `${st.mtimeMs}:${st.size}:${st.ino}`
      quieto = Date.now() - st.mtimeMs >= FOLGA_DA_GUARDA_MS
    } catch {
      // Sem o arquivo (pasta nascendo, ou de outra coisa): `ler` decide, e nada é guardado.
    }
    const velho = marca ? antes?.get(slug) : undefined
    const valor = velho && velho.marca === marca ? (velho.valor as T | null) : ler(pasta)
    if (marca && quieto) agora.set(slug, { marca, valor })
    if (valor !== null) lidos.push(valor)
  }
  // Pasta que saiu do diretório (a atividade migrou para o backlog, ou foi apagada) sai da guarda junto.
  guardaDaLista.set(dir, agora)
  return lidos
}

/** Quantos elos a cadeia de origens segue no máximo: protege contra ciclo e contra `atividade.json` torto. */
const LIMITE_DA_CADEIA = 20

/**
 * Quantas atividades vieram antes desta, seguindo `origem.slug` (2026-10-24). Atividade nasce de atividade
 * quando o review final acha problema; em 24/10 uma cadeia chegou a 7 numa tarde, e o Traço avisa a partir da 3ª.
 * Procura em `atividades/` e em `backlog/` (`localizar`), porque a de origem quase sempre já migrou.
 * `primeira` é o título do ancestral mais antigo que se conseguiu alcançar: o da pasta, ou o que a filha
 * guardou em `origem.titulo` quando a pasta do ancestral não existe mais.
 */
export function profundidadeDaCadeia(raiz: string, slug: string): { profundidade: number; primeira?: string } {
  const vistos = new Set<string>([slug])
  const aqui = localizar(raiz, slug)
  let atual = aqui ? lerJson<Record<string, unknown>>(join(aqui.pasta, 'atividade.json')) : null
  let profundidade = 0
  let primeira: string | undefined
  while (profundidade < LIMITE_DA_CADEIA) {
    const o = atual?.origem
    if (!o || typeof o !== 'object') break
    const { slug: pai, titulo } = o as { slug?: unknown; titulo?: unknown }
    // Ciclo (A -> B -> A) ou slug que não é slug: para sem contar de novo.
    if (typeof pai !== 'string' || !slugValido(pai) || vistos.has(pai)) break
    vistos.add(pai)
    profundidade++
    const onde = localizar(raiz, pai)
    const doPai = onde ? lerJson<Record<string, unknown>>(join(onde.pasta, 'atividade.json')) : null
    // Título do pai pela pasta dele; se ela sumiu, pelo que a filha guardou.
    primeira = typeof doPai?.titulo === 'string' ? doPai.titulo : typeof titulo === 'string' ? titulo : primeira
    atual = doPai
  }
  return { profundidade, primeira }
}

/**
 * Custo em três números, com a migração que a v1 faz na leitura: atividade
 * gravada antes da rodada 4e (G.25 §11) só tem `custoTotalUsd`, e ali ele
 * significava SÓ as fases.
 */
export function custo(a: Atividade): Resumo['custo'] {
  const conducaoUsd = a.custoConducaoUsd ?? 0
  // Custo ao vivo (ponte de 2026-10-19): enquanto a atividade não fecha, a ponte
  // grava a estimativa do total — fases fechadas, fases em curso e condução. Sem
  // ela, a tela ficava em US$ 0 até a primeira fase terminar.
  const aberta = a.estado !== 'concluida' && a.estado !== 'cancelada' && a.custoTotalUsd === undefined
  if (aberta && typeof a.custoAoVivoUsd === 'number') {
    const fasesUsd = typeof a.custoFasesUsd === 'number' ? a.custoFasesUsd : 0
    if (a.custoAoVivoUsd > fasesUsd + conducaoUsd) return { fasesUsd, conducaoUsd, totalUsd: a.custoAoVivoUsd, aoVivo: true }
  }
  if (typeof a.custoFasesUsd === 'number') {
    const fasesUsd = a.custoFasesUsd
    return { fasesUsd, conducaoUsd, totalUsd: a.custoTotalUsd ?? fasesUsd + conducaoUsd }
  }
  const fasesUsd = a.custoTotalUsd ?? 0
  return { fasesUsd, conducaoUsd, totalUsd: fasesUsd + conducaoUsd }
}

/** O cartão aberto do projeto. `prefixo` (E2): `arq-` é a Arquiteta; `cp-` é a Conversa de projeto (servidor/conversa.ts). */
export function lerPergunta(raiz: string, apelido: string, prefixo: 'arq-' | 'cp-' = 'arq-'): Pergunta | null {
  if (!apelidoValido(apelido)) return null
  return lerPerguntaDaChave(raiz, `${prefixo}${apelido}`)
}

/** O `<chave>.pergunta.json` pela chave inteira (`arq-<apelido>`, `at-<slug>`, `cp-<apelido>`), com a mesma validação do formato. */
function lerPerguntaDaChave(raiz: string, chave: string): Pergunta | null {
  const p = lerJson<Pergunta>(join(caminhos(raiz).sessoes, `${chave}.pergunta.json`))
  if (!p || typeof p.id !== 'string' || typeof p.texto !== 'string') return null
  return p
}

/**
 * 12/11 (pedido do Jean): a tela segura o cartão novo até o chat da atividade responder o aviso dele, para o cartão e a
 * recomendação aparecerem juntos (servidor/acompanhamento.ts, `cartaoRetido`). Só as rotas da tela passam a regra: a resposta,
 * o recado e o próprio acompanhamento leem o cartão como ele está.
 */
export type ReterCartao = (slug: string, p: Pergunta) => boolean

/**
 * O cartão aberto de UMA atividade. Na instância ele é o `at-<slug>.pergunta.json` dela (marco 2: cada atividade tem a sessão e o cartão
 * dela); na VPS (projeto sem executor, ou atividade da pista `vps`), é o `arq-<apelido>.pergunta.json` do projeto, que o `donasDasPerguntas` entrega só à ativa mais recente.
 */
export function lerPerguntaDaAtividade(raiz: string, apelido: string, slug: string): Pergunta | null {
  const chave = chaveDaSessao(raiz, apelido, slug)
  return chave.startsWith('at-') ? lerPerguntaDaChave(raiz, chave) : lerPergunta(raiz, apelido)
}

/**
 * Sem executor a pergunta é por projeto (`arq-<apelido>.pergunta.json`), não por atividade: ela pertence à atividade ATIVA daquele projeto
 * (a Arquiteta é uma só por projeto; se por acaso houver mais de uma, vale a mais recente). Com executor cada atividade ativa lê a SUA.
 */
function donasDasPerguntas(raiz: string, vivas: Atividade[], reter?: ReterCartao): Map<string, Pergunta> {
  const dona = new Map<string, Pergunta>()
  const porApelido = new Map<string, Atividade>()
  for (const a of vivas) {
    if (!ESTADOS_ATIVOS.includes(a.estado)) continue
    // Pela chave da ATIVIDADE, não do projeto: no mesmo projeto com executor a da pista `vps` divide o `arq-` (uma dona por vez), a da instância tem o `at-`.
    if (chaveDaSessao(raiz, a.apelido, a.slug).startsWith('at-')) {
      const p = lerPerguntaDaAtividade(raiz, a.apelido, a.slug)
      if (p && !reter?.(a.slug, p)) dona.set(a.slug, p)
      continue
    }
    const atual = porApelido.get(a.apelido)
    if (!atual || a.criadaEm > atual.criadaEm) porApelido.set(a.apelido, a)
  }
  for (const [apelido, a] of porApelido) {
    const p = lerPergunta(raiz, apelido)
    if (p && !reter?.(a.slug, p)) dona.set(a.slug, p)
  }
  return dona
}

/**
 * Em quais repositórios a atividade mexe, pelo tipo (22/11). Da fonte mais certa para a mais vaga: os repositórios das fases do
 * plano, os do merge e, sem nenhum dos dois (a atividade só registrada, ou ainda na SPEC), o que o título sugere.
 */
export function etiquetasDaAtividade(a: Atividade): EtiquetaDeRepositorio[] {
  const dasFases = etiquetasDosRepositorios(a.fases.map((f) => f.repositorio))
  if (dasFases.length) return dasFases
  const merges = (a as unknown as { merges?: unknown }).merges
  const doMerge = merges && typeof merges === 'object' && !Array.isArray(merges) ? etiquetasDosRepositorios(Object.keys(merges)) : []
  return doMerge.length ? doMerge : etiquetasDoTexto(a.titulo)
}

export function resumir(a: Atividade, local: Local, pergunta: Pergunta | null): Resumo {
  // G30: a marca de teste vai no resumo (e não só no detalhe) porque a baia, a lista do projeto e a ficha a mostram.
  const teste = testeDe(a.teste, a.merge)
  const contagem = contagemDeFases(a.fases)
  return {
    slug: a.slug,
    apelido: a.apelido,
    titulo: a.titulo,
    estado: a.estado,
    local,
    criadaEm: a.criadaEm,
    concluidaEm: typeof a.concluidaEm === 'string' ? a.concluidaEm : null,
    ...(a.respondida === true ? { respondida: true as const } : {}),
    fases: {
      total: a.fases.length,
      // 16/11: a dispensada fica `ok` na ponte mas não foi entregue: não entra em `ok` (a ficha diria "2/2 fases prontas" de uma que nunca rodou).
      ok: contagem.feitas,
      emCurso: a.fases.filter((f) => f.estado === 'em-curso').length,
      acrescentadas: a.fases.filter((f) => typeof f.acrescentadaEm === 'string').length,
      ...(contagem.dispensadas > 0 ? { dispensadas: contagem.dispensadas } : {})
    },
    ...(encerradaSemCodigoDe(a) ? { encerradaSemCodigo: true as const } : {}),
    criterios: Array.isArray(a.criterios) ? a.criterios.length : 0,
    custo: custo(a),
    perguntaAberta: pergunta ? { id: pergunta.id, tipo: pergunta.tipo } : null,
    agente: papelDe(a.agente),
    ...(teste ? { teste } : {}),
    etiquetas: etiquetasDaAtividade(a)
  }
}

/**
 * Ordem da lista em curso: o que espera o Jean (pergunta aberta) primeiro, depois o que está rodando, depois o resto.
 * `aguardando-ok` sem pergunta é a Arquiteta refazendo o plano: conta como rodando. G.29: QA, revisão e o merge já dado
 * também são trabalho andando; `plano` é a mesma fase do `spec` (a Arquiteta escrevendo, ainda sem fase em curso).
 */
function prioridade(r: Resumo): number {
  if (r.perguntaAberta) return 0
  if (r.estado === 'executando' || r.estado === 'aguardando-ok' || r.estado === 'qa' || r.estado === 'revisao' || r.estado === 'aguardando-merge') return 1
  if (r.estado === 'spec' || r.estado === 'plano') return 2
  return 3
}

export function listar(raiz: string, reter?: ReterCartao): { emCurso: Resumo[]; backlog: Resumo[] } {
  const c = caminhos(raiz)
  // Em curso guarda-se a atividade lida: o resumo dela depende da pergunta aberta, que muda sem o `atividade.json` mudar.
  const vivas = lerComGuarda(c.atividades, lerAtividade)
  const perguntas = donasDasPerguntas(raiz, vivas, reter)
  const emCurso = vivas
    .map((a) => resumir(a, 'atividades', perguntas.get(a.slug) ?? null))
    .sort((x, y) => prioridade(x) - prioridade(y) || y.criadaEm.localeCompare(x.criadaEm))
  // No backlog não há pergunta e o `atividade.json` de uma concluída passa de 100 KB: guarda-se já o resumo. A cópia é para quem
  // recebe a lista não mexer, sem querer, no que ficou guardado.
  const backlog = lerComGuarda(c.backlog, (pasta) => {
    const a = lerAtividade(pasta)
    return a ? resumir(a, 'backlog', null) : null
  })
    .map((r) => structuredClone(r))
    .sort((x, y) => (y.concluidaEm ?? y.criadaEm).localeCompare(x.concluidaEm ?? x.criadaEm))
  return { emCurso, backlog }
}


/**
 * Os arquivos de passagem dos agentes (G.29): a prova da QA, as pendências do fechamento e a triagem do techlead. Cada
 * um é lido e validado aqui (compartilhado/agentes.ts), então a tela só recebe o que tem a forma esperada; arquivo
 * ausente ou torto é `null`, e o `null` vai explícito para o SSE apagar o que sumiu.
 */
// 06/11: o diário e o resumo do plano entram na marca — a Linha de passos lê o diário, e a tela precisa da linha nova na hora.
export const ARQUIVOS_DOS_AGENTES = ['qa.json', 'triagem.json', 'pendencias.json', 'plano.json', 'preview-ativo.json', 'diario.jsonl', 'resumo-do-plano.json'] as const

/**
 * Os mtimes dos arquivos dos agentes numa só marca. O tique do SSE compara esta marca: quando a QA grava o veredito ou
 * a Arquiteta responde a triagem, o `atividade.json` pode nem mudar, e a tela ficaria sem saber.
 */
export function marcaDosAgentes(pasta: string): string {
  return ARQUIVOS_DOS_AGENTES.map((n) => statSync(join(pasta, n), { throwIfNoEntry: false })?.mtimeMs ?? 0).join(',')
}

export function detalhe(raiz: string, slug: string, reter?: ReterCartao): Detalhe | null {
  const onde = localizar(raiz, slug)
  if (!onde) return null
  const a = lerAtividade(onde.pasta)
  if (!a) return null
  const pergunta = onde.local === 'atividades' ? (donasDasPerguntas(raiz, [a], reter).get(a.slug) ?? null) : null
  return {
    resumo: resumir(a, onde.local, pergunta),
    atividade: a,
    pergunta,
    modificadoEm: statSync(join(onde.pasta, 'atividade.json')).mtimeMs,
    qa: qaDe(lerJson<unknown>(join(onde.pasta, 'qa.json'))),
    pendencias: pendenciasDe(lerJson<unknown>(join(onde.pasta, 'pendencias.json'))),
    triagem: triagemDe(lerJson<unknown>(join(onde.pasta, 'triagem.json'))),
    // 28/10: o modelo da QA decidido no plano.json (o cartão do plano o mostra antes de a atividade espelhá-lo) e o preview de pé.
    planoQa: modeloDaQaDe(lerJson<{ qa?: unknown }>(join(onde.pasta, 'plano.json'))?.qa),
    preview: previewAtivoDe(lerJson<unknown>(join(onde.pasta, 'preview-ativo.json')), dePeDoPreview(raiz, onde.pasta)),
    diario: diarioParaATela(onde.pasta),
    resumoDoPlano: resumoDoPlano(onde.pasta, a.fases),
    topicosDoPlano: topicosDoPlano(onde.pasta, a.fases)
  }
}

/**
 * O preview registrado no `preview-ativo.json` está de pé? Quem diz é o processo do `preview.json` (o mesmo que serve
 * `/preview/<slug>/`): vivo é `true`, morto é `false`, e sem `preview.json` para conferir é `null` — o registro existe, mas a
 * plataforma não tem como saber, e a tela não afirma nem nega.
 */
function dePeDoPreview(raiz: string, pasta: string): boolean | null {
  if (!existsSync(join(pasta, 'preview.json'))) return null
  // Atividade de instância: o `preview.json` é o espelho de outra máquina, e um pid da VPS não diz nada sobre ele. Nem "de pé" nem
  // "caído": `null`, como sem registro para conferir.
  if (previewEDeInstancia(raiz, pasta)) return null
  return lerPreview(raiz, pasta) !== null
}

/** Perguntas abertas de todos os projetos, cada uma com a atividade dona. */
export function perguntasAbertas(raiz: string, reter?: ReterCartao): { slug: string; titulo: string; apelido: string; pergunta: Pergunta }[] {
  const { emCurso } = listar(raiz, reter)
  const r: { slug: string; titulo: string; apelido: string; pergunta: Pergunta }[] = []
  for (const a of emCurso) {
    if (!a.perguntaAberta) continue
    const p = lerPerguntaDaAtividade(raiz, a.apelido, a.slug)
    if (p) r.push({ slug: a.slug, titulo: a.titulo, apelido: a.apelido, pergunta: p })
  }
  return r
}
