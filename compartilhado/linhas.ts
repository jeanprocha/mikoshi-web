// O histórico cru da Arquiteta (eventos do JSONL) vira linhas de leitura:
// quem falou, em que fase, e os marcos do método. Incremental: o front empurra
// evento a evento, do SSE, e o gerador de dados empurra o arquivo inteiro.
//
// Sem dependência de Node nem de DOM: roda no servidor, no navegador e nos
// testes. A atribuição de ator segue o que a ponte grava:
//   - ferramenta `mcp__arquiteta__*` é da Arquiteta, e `executar_fase` abre a
//     fase para o Executor; `revisar_mudanca` passa a vez ao Revisor;
//   - ferramenta comum (Bash, Read, Edit…) é de quem estiver com a vez; fora
//     de fase e de review final, é do revisor de fundo (parcial da fase
//     anterior), porque a Arquiteta só tem as dela;
//   - texto com `tipo` (narracao, marco, achado) é da Arquiteta (G.29: ou do
//     agente que o evento declara em `ator`: PO, techlead, QA); sem `tipo`, de
//     quem estiver com a vez, pela mesma regra.
//   - G.29: o evento `agente` ({ papel, modelo, motivo }) marca a troca de quem
//     conduz a atividade e vira uma linha de marco na Frequência. Quem conduz
//     (`condutor`) é quem recebe a vez de volta quando o dev ou o revisor termina.

import { type Opcao, opcoesDe } from './opcoes.ts'
import { type AlvoDoGate, alvoDoGate, ehGate, type Papel } from './tipos.ts'
import { contagemDePendencias, TETO_DE_OBSERVACOES_POR_PERNA } from './agentes.ts'

/**
 * Quem fala numa linha. G.29: `po`, `techlead` e `qa` são os agentes novos; `executor` é o dev (o JSONL novo pode
 * dizer `dev`, lido como `executor`).
 */
export type Ator = 'arquiteta' | 'executor' | 'revisor' | 'jean' | 'po' | 'techlead' | 'qa'
/** Os atores que CONDUZEM a atividade (sessões próprias); os outros trabalham para eles. */
export type Condutor = Papel

export type EventoCru = { seq: number; event: string; em?: string; [campo: string]: unknown }

type Base = { id: string; seq: number; em?: string }
export type Linha =
  | (Base & { tipo: 'fala'; ator: Ator; fase: number | null; texto: string; marco: boolean })
  | (Base & { tipo: 'ferramentas'; ator: Ator; fase: number | null; itens: { nome: string; alvo: string }[] })
  | (Base & { tipo: 'fase-inicio'; fase: number; tentativa: number; nome: string })
  | (Base & { tipo: 'fase-fim'; fase: number; codigo: number | null; comando: string | null; ms: number | null; custoUsd: number | null; resumo: string })
  /** `respondidoPor` (G30): `duble` quando quem aprovou foi o dublê do Jean de uma rodada de teste; `null` é o Jean de verdade. */
  | (Base & { tipo: 'gate'; fase: null; aprovado: boolean; texto: string; previa: boolean; /** O ok da SPEC, o do plano ou o do merge na base. */ alvo: AlvoDoGate; perguntaId: string; respondidoPor: RespondidoPor })
  /** `dubleEm` (G30): a hora em que o dublê respondeu este cartão (a cópia do cartão no histórico diz "respondido pelo dublê às hh:mm"); `null` se não foi ele. */
  | (Base & { tipo: 'pergunta'; fase: number | null; ator: Ator; perguntaId: string; texto: string; opcoes: Opcao[]; recomendacao: string | null; gate: boolean; dubleEm: string | null })
  | (Base & { tipo: 'resposta'; fase: number | null; texto: string; perguntaId: string; respondidoPor: RespondidoPor })
  /**
   * G30: o evento `duble` — o que o dublê do Jean decidiu num cartão da rodada de teste (`tipo` do cartão, `decisao`, e o `texto` que
   * foi como resposta). É um marco da Frequência: "DUBLÊ · gate-plano · aprovado".
   */
  | (Base & { tipo: 'duble'; fase: null; cartao: string; decisao: string; texto: string })
  /**
   * G30: o `aviso` `rodada-de-teste` que a ponte grava ao fim da rodada — medida feita, sem merge. `placar` é o do gabarito (N de M),
   * `regua` a pasta da rodada na régua; `referencia` e `rodada` saem dela (a tela leva ao `/regua/<referencia>`).
   */
  | (Base & { tipo: 'rodada-de-teste'; fase: null; placar: { ok: number; total: number } | null; regua: string | null; referencia: string | null; rodada: number | null })
  /** `endurece` (G.29 item 23) é `null` quando o evento não trouxe a chave — JSONL de antes de 24/10 não vira "0 endurece". */
  | (Base & { tipo: 'review'; fase: number | null; final: boolean; sintese: boolean; achados: { bloqueia: number; corrige: number; endurece: number | null; nit: number } | null; ms: number | null })
  /**
   * G.29 bloco 1: uma linha mecânica de um agente que conduz — o harness mediu, a ponte recusou — que fica nos "detalhes" da
   * Frequência, como as ferramentas. `falha`: a verificação do projeto achou falha NOVA (a marca vermelha da linha).
   */
  | (Base & { tipo: 'mecanica'; ator: Ator; fase: number | null; texto: string; falha: boolean })
  | (Base & { tipo: 'conclusao'; fase: null; texto: string; custo: { fases: number; conducao: number; total: number } | null; /** Quantas pendências o fechamento registrou (campo opcional do aviso); `null` quando a ponte não disse. */ pendencias: number | null })
  /**
   * G.29: a bola passou para outro agente. `papel` é quem passa a conduzir; `motivo` é `inicio`, `troca` ou `retomada`.
   * Item 22: a linha abre uma PERNA na Frequência (compartilhado/pernas.ts). `momento` é o da Arquiteta (plano, triagem,
   * fechamento); `sessao` diz como a sessão do papel nasceu (nova, retomada, fork da Arquiteta — item 8), quando a ponte
   * grava; `custoUsd` é a soma dos `uso` DESTE papel desde esta linha até a próxima troca (`null` até o primeiro uso: um
   * JSONL sem `uso` não vira "US$ 0,00").
   */
  | (Base & { tipo: 'agente'; fase: null; papel: Condutor; modelo: string | null; motivo: string; momento: string | null; sessao: SessaoDaPerna | null; /** O `sessao-nova` que a ponte grava ANTES do `agente` quando descartou uma sessão (28/10); `null` sem ele. */ sessaoNova: SessaoNovaDaPerna | null; custoUsd: number | null })

/** Quem respondeu um cartão: o dublê do Jean (rodada de teste) ou, sem a marca, o Jean. */
export type RespondidoPor = 'duble' | null
const respondidoPorDe = (v: unknown): RespondidoPor => (v === 'duble' ? 'duble' : null)

/**
 * O placar do gabarito num evento: `{ ok, total }` (como o medir o imprime), ou o texto "40 de 57" / "40/57". `null` quando não
 * dá para ler — a linha então só não diz o placar, não some.
 */
export function placarDe(v: unknown): { ok: number; total: number } | null {
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null)
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    const ok = n(o.ok)
    const total = n(o.total)
    if (ok !== null && total !== null) return { ok, total }
    return typeof o.texto === 'string' ? placarDe(o.texto) : null
  }
  const m = typeof v === 'string' ? /(\d+)\s*(?:de|\/)\s*(\d+)/.exec(v) : null
  return m ? { ok: Number(m[1]), total: Number(m[2]) } : null
}

/** A referência e a rodada que o campo `regua` do aviso diz: `~/regua/<ref>/rodada-3`, `<ref>/rodada-3` ou só `<ref>`. */
export function reguaDoAviso(v: unknown): { referencia: string | null; rodada: number | null } {
  const t = typeof v === 'string' ? v.trim().replace(/[\\/]+$/, '') : ''
  if (!t) return { referencia: null, rodada: null }
  const rodada = /rodada-(\d+)$/.exec(t)?.[1]
  const partes = t.split(/[\\/]/).filter(Boolean)
  const semRodada = rodada ? partes.slice(0, -1) : partes
  const referencia = semRodada.at(-1) ?? null
  return { referencia: referencia && /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(referencia) && referencia !== 'regua' ? referencia : null, rodada: rodada ? Number(rodada) : null }
}

/** Como a sessão de uma perna nasceu (campo `sessao` do evento `agente`, item 22 das pendências da v2). */
export type SessaoDaPerna = 'nova' | 'retomada' | 'fork'
const sessaoDe = (v: unknown): SessaoDaPerna | null => (v === 'nova' || v === 'retomada' || v === 'fork' ? v : null)

/**
 * Por que a perna abriu sessão NOVA em vez de retomar (evento `sessao-nova`, 28/10): `contexto-grande` (a sessão passou do teto de
 * contexto ou foi compactada: `razao` `tokens` ou `podado`, com `tokens` e `teto`), `retomada-falhou`, `papel-diferente`,
 * `atividade-anterior-fechada`… `motivo` fica texto aberto: a ponte pode ganhar motivos novos sem derrubar a tela.
 */
export type SessaoNovaDaPerna = { motivo: string; razao: string | null; tokens: number | null; teto: number | null }

export type MedidaFase = { inicio?: string; fim?: string; ms: number | null; custoUsd: number | null; codigo: number | null; tentativa: number }

const curta = (s: unknown, n = 140) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

function alvoDe(nome: string, input: Record<string, unknown> | undefined): string {
  if (!input) return ''
  if (nome === 'Bash') return curta(input.command, 90)
  if (nome === 'Read' || nome === 'Edit' || nome === 'Write') return String(input.file_path ?? '').replace(/^\/home\/[^/]+\/projetos\/[^/]+\//, '')
  if (typeof input.numero === 'number') return `fase ${input.numero}`
  return ''
}

const inteiro = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Os eventos novos do G.29 (docs/PLANO-G29.md §3) que a Frequência conta como marcos. Cada um é a fala de quem o
 * produziu, escrita aqui porque o evento só traz os dados (veredito, motivo, quantas), não a frase.
 */
const G29_MARCOS: Record<string, { ator: Condutor; texto: (e: EventoCru) => string; /** A fase a que o marco pertence, quando o evento a diz (o padrão é a fase em curso da leitura). */ fase?: (e: EventoCru) => number | null }> = {
  'qa-veredito': {
    ator: 'qa',
    texto: (e) => {
      const provados = inteiro(e.provados)
      const total = inteiro(e.total)
      const veredito = e.veredito === 'aprovado' ? 'aprovado' : e.veredito === 'reprovado' ? 'reprovado' : ''
      if (!veredito) return ''
      // 30/10 (avaliação dos agentes, B1): a conta é só dos critérios de tela/API; os de código ficam com o review.
      const deCodigo = inteiro(e.deCodigo)
      const conta = provados !== null && total !== null ? ` — ${provados} de ${total} critérios${deCodigo ? ' de tela/API' : ''} provados${deCodigo ? ` (${deCodigo} de código com o review)` : ''}` : ''
      return `Veredito da QA: ${veredito}${conta}.`
    }
  },
  // 30/10 (B3): a QA gravou na ficha do projeto os roteiros de tela que ANDARAM nesta rodada — a próxima QA começa por eles.
  'qa-roteiros': {
    ator: 'qa',
    texto: (e) => {
      const nomes = Array.isArray(e.nomes) ? (e.nomes as unknown[]).filter((n): n is string => typeof n === 'string') : []
      if (!nomes.length) return ''
      const lista = nomes.slice(0, 4).join(', ') + (nomes.length > 4 ? ` e mais ${nomes.length - 4}` : '')
      return e.naFicha === false ? `QA aprendeu ${nomes.length} roteiro(s) de tela (${lista}), mas a ficha do projeto não foi atualizada.` : `QA gravou ${nomes.length} roteiro(s) de tela na ficha do projeto: ${lista}.`
    }
  },
  'triagem-pedida': { ator: 'techlead', texto: (e) => `Pediu triagem à Arquiteta${typeof e.motivo === 'string' && e.motivo.trim() ? `: ${curta(e.motivo, 220)}` : '.'}` },
  'triagem-respondida': { ator: 'arquiteta', texto: (e) => `Respondeu a triagem${typeof e.decisao === 'string' && e.decisao ? `: ${e.decisao}` : ''}.` },
  'pendencias-registradas': {
    ator: 'arquiteta',
    texto: (e) => {
      const n = inteiro(e.quantas)
      return n === null ? 'Registrou as pendências para depois.' : n === 0 ? 'Não ficou pendência para depois.' : `Registrou ${n} ${n === 1 ? 'pendência' : 'pendências'} para depois.`
    }
  },
  // G.29 bloco 1b (decisão 8 do Jean): o techlead abriu uma fase de correção por conta própria, sem triagem.
  'correcao-do-techlead': {
    ator: 'techlead',
    texto: (e) => {
      const fases = (Array.isArray(e.fases) ? e.fases : []).filter((n): n is number => typeof n === 'number')
      if (!fases.length) return ''
      const motivo = typeof e.motivo === 'string' && e.motivo.trim() ? `: ${curta(e.motivo, 220)}` : '.'
      const restantes = inteiro(e.restantes)
      const quantas = fases.length === 1 ? `a fase ${fases[0]}` : `as fases ${fases.join(', ')}`
      return `Abriu ${quantas} de correção por conta própria${motivo}${restantes !== null ? ` (${restantes === 0 ? 'nenhuma correção própria restante: a próxima é triagem' : `restam ${restantes}`})` : ''}`
    }
  },
  // G.29 (28/10, regra do Jean na rodada 0): o teste da fase é o que o techlead decidiu, não o filtro largo do plano.
  // O techlead decide o teste ANTES de executar a fase, quando a fase em curso da leitura ainda é a anterior: a fase vem do evento.
  'teste-decidido': { ator: 'techlead', texto: testeDecididoMarco, fase: (e) => inteiro(e.numero) },
  // FLUXO-V3 F5 (30/10): o documentador de fundo escreveu a .IA de um repositório depois do merge (`ponte/documentador.mjs`).
  documentacao: {
    ator: 'arquiteta',
    texto: (e) => {
      const arquivos = (Array.isArray(e.arquivos) ? e.arquivos : []).filter((a): a is string => typeof a === 'string' && a.trim() !== '')
      const repo = typeof e.repositorio === 'string' && e.repositorio ? ` em ${e.repositorio}` : ''
      const commit = typeof e.commit === 'string' && e.commit ? ` (commit ${e.commit.slice(0, 7)}${e.push === true ? ', publicado' : ''})` : ''
      if (!arquivos.length) return ''
      return `Documentação de fundo${repo}: ${arquivos.length} arquivo${arquivos.length === 1 ? '' : 's'} — ${arquivos.map((a) => `\`${a}\``).join(', ')}${commit}.`
    }
  },
  'documentador-pulou': { ator: 'arquiteta', texto: (e) => `Documentação de fundo pulada${typeof e.repositorio === 'string' && e.repositorio ? ` em ${e.repositorio}` : ''}${typeof e.motivo === 'string' && e.motivo ? `: ${curta(e.motivo, 200)}` : '.'}` },
  'documentador-pendente': { ator: 'arquiteta', texto: (e) => `Documentação de fundo${typeof e.repositorio === 'string' && e.repositorio ? ` em ${e.repositorio}` : ''} ficou pendente (projeto sem commit autônomo): ver observacoes/documentacao-pendente.md.` },
  'documentador-erro': { ator: 'arquiteta', texto: (e) => `Documentação de fundo falhou${typeof e.repositorio === 'string' && e.repositorio ? ` em ${e.repositorio}` : ''}${typeof e.mensagem === 'string' && e.mensagem ? `: ${curta(e.mensagem, 200)}` : '.'}` },
  // G.29 bloco 1b (decisão 9): a Arquiteta documentou por `documentar`, sem fase; o custo entra na frase porque não há fase-fim que o mostre.
  'documentacao-feita': {
    ator: 'arquiteta',
    texto: (e) => {
      const arquivos = (Array.isArray(e.arquivos) ? e.arquivos : []).filter((a): a is string => typeof a === 'string' && a.trim() !== '')
      if (!arquivos.length) return ''
      const id = typeof e.id === 'string' && e.id ? ` ${e.id}` : ''
      const custo = typeof e.custoUsd === 'number' && Number.isFinite(e.custoUsd) ? ` (US$ ${e.custoUsd.toFixed(2).replace('.', ',')})` : ''
      return `Documentou${id}: ${arquivos.map((a) => `\`${a}\``).join(', ')}${custo}.`
    }
  }
}

/**
 * G.29 (28/10): o techlead decidiu o teste de uma fase (`decidir_teste`). O marco diz a fase, o arquivo e o caso; a situação
 * (novo, estendido, já coberto) fica na linha da fase, na Rota. Arquivo e caso em código: nomes de teste têm `_` e `*`, que o
 * markdown da Frequência comeria.
 */
function testeDecididoMarco(e: EventoCru): string {
  const limpo = (v: unknown) => (typeof v === 'string' ? v.replace(/`/g, "'").trim() : '')
  const numero = inteiro(e.numero)
  const arquivo = limpo(e.arquivo)
  const caso = limpo(e.caso)
  if (numero === null || !arquivo || !caso) return ''
  return `TESTE DECIDIDO · fase ${numero} · \`${arquivo}\` · \`${caso}\``
}

/**
 * O nome curto de um comando de verificação na linha da Frequência: "npm run lint" vira "lint", "npx tsc --noEmit" vira
 * "tsc --noEmit". Só tira o lançador; o que identifica o comando fica.
 */
const comandoCurto = (c: string) => curta(c.replace(/^(?:npm run|npx|pnpm|yarn|node)\s+/, ''), 32)

/**
 * G.29 bloco 1: a linha mecânica da verificação do projeto ("verificação do projeto: lint 0 · tsc 1 (novo)"). O que falha
 * agora e passava antes é NOVO (ou sem base: sem prova de que já falhava, é da fase — a mesma regra de `fecharVerificacao`
 * na ponte); o que já falhava antes é dito, mas não é da fase.
 */
function verificacaoDoProjeto(e: EventoCru): { texto: string; falha: boolean } | null {
  const resultados = (Array.isArray(e.resultados) ? e.resultados : [])
    .map((r) => (r && typeof r === 'object' ? (r as Record<string, unknown>) : null))
    .filter((r): r is Record<string, unknown> => r !== null && typeof r.comando === 'string' && typeof r.codigo === 'number')
  if (!resultados.length) return null
  let falha = false
  const partes = resultados.map((r) => {
    const codigo = r.codigo as number
    const antes = inteiro(r.antes)
    const nova = codigo !== 0 && (antes === null || antes === 0)
    if (nova) falha = true
    return `${comandoCurto(r.comando as string)} ${codigo}${nova ? ' (novo)' : codigo !== 0 ? ' (já falhava)' : ''}`
  })
  return { texto: `verificação do projeto: ${partes.join(' · ')}`, falha }
}

export class Normalizador {
  private ls: Linha[] = []
  private fase: number | null = null
  private ator: Ator = 'arquiteta'
  /** Quem conduz a atividade agora: recebe a vez de volta quando o dev ou o revisor termina. Sem evento `agente`, é a Arquiteta, como sempre foi. */
  private condutor: Condutor = 'arquiteta'
  private tentativas = new Map<number, number>()
  private inicioFase: string | undefined
  private grupo = -1
  private ultimoFim = -1
  private ultimaConclusao = -1
  /** A linha `agente` da perna em curso: é nela que o custo dos `uso` do papel se acumula (item 22). */
  private perna = -1
  /** O `sessao-nova` que a ponte grava ANTES do `agente` da perna que abre: espera a linha dela para entrar nela. */
  private sessaoNova: { dado: SessaoNovaDaPerna; papel: Condutor | null; em?: string } | null = null
  /** A ponte grava o custo-final às vezes antes, às vezes depois do aviso de conclusão. */
  private custoPendente: { fases: number; conducao: number; total: number } | null = null
  /** Onde cada cartão aberto está nas linhas (id → índice): a resposta do dublê volta à cópia do cartão para marcá-la. */
  private cartoes = new Map<string, number>()
  private nomes: Map<number, string>

  constructor(nomesDasFases: Map<number, string> = new Map()) {
    this.nomes = nomesDasFases
  }

  /** As linhas até agora. Cada mudança troca o objeto, então comparar por referência basta. */
  get linhas(): readonly Linha[] {
    return this.ls
  }

  /** Atualiza os nomes das fases (o atividade.json pode mudar depois dos eventos). */
  nomesDasFases(nomes: Map<number, string>) {
    this.nomes = nomes
  }

  private push(l: Linha) {
    this.ls = [...this.ls, l]
    return this.ls.length - 1
  }
  private trocar(i: number, l: Linha) {
    const novo = this.ls.slice()
    novo[i] = l
    this.ls = novo
  }

  /**
   * O `sessao-nova` (28/10) entra na perna que ele abre. A ponte o grava ANTES do `agente` dela, então espera aqui; o da
   * `retomada-falhou` vem DEPOIS (a retomada falha com a perna já aberta) e vai direto para a perna em curso.
   */
  private sessaoNovaDoEvento(e: EventoCru) {
    const dado: SessaoNovaDaPerna = {
      motivo: typeof e.motivo === 'string' && e.motivo ? e.motivo : 'sessao-nova',
      razao: typeof e.razao === 'string' && e.razao ? e.razao : null,
      tokens: inteiro(e.tokens),
      teto: inteiro(e.teto)
    }
    const papel = condutorDoEvento({ ...e, ator: e.papel })
    const p = this.perna >= 0 ? this.ls[this.perna] : undefined
    if (dado.motivo === 'retomada-falhou' && p?.tipo === 'agente' && !p.sessaoNova && (!papel || p.papel === papel)) {
      this.trocar(this.perna, { ...p, sessaoNova: dado })
      return
    }
    this.sessaoNova = { dado, papel, em: e.em }
  }

  /** O `sessao-nova` guardado vale para o `agente` de agora se é do mesmo papel e de menos de 30 s antes; senão é de outra perna e cai fora. */
  private tomarSessaoNova(papel: Condutor, em: string | undefined): SessaoNovaDaPerna | null {
    const s = this.sessaoNova
    this.sessaoNova = null
    if (!s || (s.papel && s.papel !== papel)) return null
    const ta = s.em ? Date.parse(s.em) : NaN
    const tb = em ? Date.parse(em) : NaN
    return Number.isFinite(ta) && Number.isFinite(tb) && Math.abs(ta - tb) > 30_000 ? null : s.dado
  }

  empurrar(e: EventoCru): void {
    // Uso de modelo e fim de ferramenta são do traço (compartilhado/traco.ts), não da Frequência — exceto o custo, que a
    // perna soma (item 22): o `uso` do papel que conduz entra na linha `agente` dele. O do dev (`fase`, ator executor) não:
    // ele já aparece no fase-fim, e a perna é o custo de quem decide.
    if (e.event === 'uso') {
      const custo = typeof e.custoEstimadoUsd === 'number' && Number.isFinite(e.custoEstimadoUsd) ? e.custoEstimadoUsd : null
      const p = this.perna >= 0 ? this.ls[this.perna] : undefined
      if (custo === null || !p || p.tipo !== 'agente') return
      const quem = e.ator === undefined ? this.condutor : condutorDoEvento(e)
      if (quem === p.papel) this.trocar(this.perna, { ...p, custoUsd: (p.custoUsd ?? 0) + custo })
      return
    }
    const id = String(e.seq)
    const nome = e.event === 'ferramenta-inicio' ? String(e.nome ?? '') : ''
    const daArquiteta = nome.startsWith('mcp__arquiteta__')
    const curto = nome.replace('mcp__arquiteta__', '')

    if (e.event === 'ferramenta-inicio' && daArquiteta) {
      this.grupo = -1
      const input = (e.input ?? {}) as Record<string, unknown>
      if (curto === 'executar_fase' && typeof input.numero === 'number') {
        const f = input.numero
        this.fase = f
        this.ator = 'executor'
        const t = (this.tentativas.get(f) ?? 0) + 1
        this.tentativas.set(f, t)
        this.inicioFase = e.em
        this.push({ id, seq: e.seq, em: e.em, tipo: 'fase-inicio', fase: f, tentativa: t, nome: this.nomes.get(f) ?? `Fase ${f}` })
      } else if (curto === 'revisar_mudanca') this.ator = 'revisor'
      else {
        // G.29: as ferramentas MCP são de todos os agentes (o servidor MCP é um só); quem chamou vem em `ator`.
        this.condutor = condutorDoEvento(e) ?? this.condutor
        this.ator = this.condutor
      }
      return
    }
    if (e.event === 'ferramenta-inicio') {
      // A ponte diz quem agiu desde 2026-10-22 (`ator`); sem isso, vale a inferência de antes.
      const quem: Ator = atorDoEvento(e) ?? (this.ator === 'arquiteta' ? 'revisor' : this.ator)
      const item = { nome, alvo: alvoDe(nome, e.input as Record<string, unknown>) }
      const g = this.grupo >= 0 ? this.ls[this.grupo] : undefined
      if (g && g.tipo === 'ferramentas' && g.ator === quem && g.fase === this.fase) this.trocar(this.grupo, { ...g, itens: [...g.itens, item] })
      else this.grupo = this.push({ id, seq: e.seq, em: e.em, tipo: 'ferramentas', ator: quem, fase: this.fase, itens: [item] })
      return
    }
    if (e.event === 'texto') {
      this.grupo = -1
      const tipo = e.tipo as string | undefined
      // Texto com `tipo` é de quem conduz: a Arquiteta, a menos que o evento diga que foi a PO, o techlead ou a QA.
      const quem: Ator = tipo ? (condutorDoEvento(e) ?? this.condutor) : (atorDoEvento(e) ?? (this.ator === 'arquiteta' ? 'revisor' : this.ator))
      const texto = String(e.texto ?? '').trim()
      if (texto) this.push({ id, seq: e.seq, em: e.em, tipo: 'fala', ator: quem, fase: this.fase, texto, marco: tipo === 'marco' || tipo === 'achado' })
      return
    }
    if (e.event === 'fase-fim') {
      this.grupo = -1
      // O fim de um review de fundo (de uma fase anterior) não fecha a fase que está rodando agora.
      if (e.revisorFundo === true) return
      if (this.ator !== 'executor' || this.fase === null) return
      const ms = this.inicioFase && e.em ? Date.parse(e.em) - Date.parse(this.inicioFase) : null
      this.ultimoFim = this.push({ id, seq: e.seq, em: e.em, tipo: 'fase-fim', fase: this.fase, codigo: null, comando: null, ms, custoUsd: typeof e.custoUsd === 'number' ? e.custoUsd : null, resumo: curta(e.resultado, 280) })
      this.ator = this.condutor
      return
    }
    if (e.event === 'teste-da-fase') {
      const l = this.ultimoFim >= 0 ? this.ls[this.ultimoFim] : undefined
      if (l && l.tipo === 'fase-fim' && l.fase === e.numero) this.trocar(this.ultimoFim, { ...l, codigo: typeof e.codigo === 'number' ? e.codigo : null, comando: typeof e.comando === 'string' ? e.comando : null })
      return
    }
    if (e.event === 'pergunta') {
      this.grupo = -1
      const perguntaId = String(e.id ?? '')
      const i = this.push({
        id,
        seq: e.seq,
        em: e.em,
        tipo: 'pergunta',
        fase: this.fase,
        ator: condutorDoEvento(e) ?? this.condutor,
        perguntaId,
        texto: String(e.texto ?? ''),
        opcoes: opcoesDe(e.opcoes),
        recomendacao: typeof e.recomendacao === 'string' ? e.recomendacao : null,
        gate: ehGate(e.tipo as string | undefined),
        dubleEm: null
      })
      if (perguntaId) this.cartoes.set(perguntaId, i)
      return
    }
    if (e.event === 'resposta') {
      this.grupo = -1
      const perguntaId = String(e.id ?? '')
      const respondidoPor = respondidoPorDe(e.respondidoPor)
      // G30: o dublê respondeu: a cópia do cartão no histórico passa a dizer "respondido pelo dublê às hh:mm".
      const cartao = respondidoPor === 'duble' && perguntaId ? this.cartoes.get(perguntaId) : undefined
      const copia = cartao !== undefined ? this.ls[cartao] : undefined
      if (copia?.tipo === 'pergunta' && e.em) this.trocar(cartao!, { ...copia, dubleEm: e.em })
      if (ehGate(e.tipo as string | undefined))
        this.push({ id, seq: e.seq, em: e.em, tipo: 'gate', fase: null, aprovado: e.aprovado === true, texto: String(e.texto ?? ''), previa: e.previa === true, alvo: alvoDoGate(e.tipo as string | undefined), perguntaId, respondidoPor })
      else this.push({ id, seq: e.seq, em: e.em, tipo: 'resposta', fase: this.fase, texto: String(e.texto ?? ''), perguntaId, respondidoPor })
      return
    }
    // G30: o que o dublê decidiu. Marco; a resposta em si já entrou como `resposta`/`gate` com `respondidoPor: "duble"`.
    if (e.event === 'duble') {
      this.grupo = -1
      const cartao = typeof e.tipo === 'string' ? e.tipo.trim() : ''
      const decisao = typeof e.decisao === 'string' ? e.decisao.trim() : ''
      if (cartao || decisao) this.push({ id, seq: e.seq, em: e.em, tipo: 'duble', fase: null, cartao: cartao || 'cartão', decisao: decisao || '—', texto: String(e.texto ?? '').trim() })
      return
    }
    if (e.event === 'review-veredito') {
      this.grupo = -1
      const a = e.achados as { bloqueia?: number; corrige?: number; endurece?: number; nit?: number } | undefined
      this.push({
        id,
        seq: e.seq,
        em: e.em,
        tipo: 'review',
        fase: null,
        final: e.tipo === 'final',
        sintese: e.sintese === true,
        achados: a ? { bloqueia: a.bloqueia ?? 0, corrige: a.corrige ?? 0, endurece: inteiro(a.endurece), nit: a.nit ?? 0 } : null,
        ms: typeof e.ms === 'number' ? e.ms : null
      })
      this.ator = this.condutor
      return
    }
    // G.29 bloco 1: o harness rodou os comandos de verificação do projeto depois do dev. Fica na fase que rodou (o evento diz
    // o número) e é de quem conduz — o dev já devolveu a vez, ou está devolvendo.
    if (e.event === 'verificacao-da-fase') {
      const v = verificacaoDoProjeto(e)
      if (!v) return
      this.grupo = -1
      const fase = typeof e.numero === 'number' ? e.numero : this.fase
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: condutorDoEvento(e) ?? this.condutor, fase, texto: v.texto, falha: v.falha })
      return
    }
    // G.29 item 10: a ponte recusou uma `observar_projeto` além do teto da perna (triagem, fechamento). Mecânica: é a régua
    // agindo, não uma decisão de quem conduz.
    if (e.event === 'observacao-recusada') {
      this.grupo = -1
      const n = inteiro(e.n)
      const momento = typeof e.momento === 'string' && e.momento ? ` na ${e.momento === 'fechamento' ? 'perna do fechamento' : e.momento === 'triagem' ? 'perna da triagem' : `perna de ${e.momento}`}` : ' nesta perna'
      const papel = condutorDoEvento({ ...e, ator: e.papel }) ?? condutorDoEvento(e) ?? this.condutor
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: papel, fase: this.fase, texto: `observação recusada: teto de ${TETO_DE_OBSERVACOES_POR_PERNA}${momento}${n !== null ? ` (${n}ª chamada)` : ''}`, falha: false })
      return
    }
    if (e.event === 'aviso' && e.tipo === 'concluida') {
      this.grupo = -1
      this.ultimaConclusao = this.push({ id, seq: e.seq, em: e.em, tipo: 'conclusao', fase: null, texto: String(e.texto ?? ''), custo: this.custoPendente, pendencias: contagemDePendencias(e.pendencias) })
      this.custoPendente = null
      return
    }
    // G30: o fim da rodada de teste — a ponte mediu e fechou sem merge. O placar e a pasta da régua levam à página Régua.
    if (e.event === 'aviso' && e.tipo === 'rodada-de-teste') {
      this.grupo = -1
      const { referencia, rodada } = reguaDoAviso(e.regua)
      this.push({ id, seq: e.seq, em: e.em, tipo: 'rodada-de-teste', fase: null, placar: placarDe(e.placar), regua: typeof e.regua === 'string' && e.regua.trim() ? e.regua.trim() : null, referencia, rodada })
      return
    }
    if (e.event === 'sessao-nova') {
      this.sessaoNovaDoEvento(e)
      return
    }
    if (e.event === 'agente') {
      // G.29: a bola passou. Só os agentes que conduzem (PO, Arquiteta, techlead, QA) têm sessão própria; o resto vem do dev/revisor.
      const papel = condutorDoEvento({ ...e, ator: e.papel })
      if (!papel) return
      this.grupo = -1
      this.condutor = papel
      this.ator = papel
      // Quem recebe a bola não está numa fase: as falas dele não podem cair no filtro da última fase que o techlead rodou.
      this.fase = null
      this.perna = this.push({
        id,
        seq: e.seq,
        em: e.em,
        tipo: 'agente',
        fase: null,
        papel,
        modelo: typeof e.modelo === 'string' && e.modelo ? e.modelo : null,
        motivo: typeof e.motivo === 'string' ? e.motivo : 'troca',
        momento: typeof e.momento === 'string' && e.momento ? e.momento : null,
        sessao: sessaoDe(e.sessao),
        sessaoNova: this.tomarSessaoNova(papel, e.em),
        custoUsd: null
      })
      return
    }
    // G.29 §3: os eventos dos arquivos de passagem viram marcos de quem os produziu (a QA, o techlead, a Arquiteta).
    const marcoDoAgente = G29_MARCOS[e.event]
    if (marcoDoAgente) {
      this.grupo = -1
      const texto = marcoDoAgente.texto(e)
      if (texto) this.push({ id, seq: e.seq, em: e.em, tipo: 'fala', ator: condutorDoEvento(e) ?? marcoDoAgente.ator, fase: marcoDoAgente.fase ? marcoDoAgente.fase(e) : this.fase, texto, marco: true })
      return
    }
    if (e.event === 'custo-final') {
      const custo = { fases: Number(e.fases ?? 0), conducao: Number(e.conducao ?? 0), total: Number(e.total ?? 0) }
      const c = this.ultimaConclusao >= 0 ? this.ls[this.ultimaConclusao] : undefined
      if (c && c.tipo === 'conclusao' && !c.custo) this.trocar(this.ultimaConclusao, { ...c, custo })
      else this.custoPendente = custo
    }
  }
}

/** Atalho: normaliza uma lista inteira de eventos. */
export function linhasDe(eventos: EventoCru[], nomes: Map<number, string> = new Map()): readonly Linha[] {
  const n = new Normalizador(nomes)
  for (const e of eventos) n.empurrar(e)
  return n.linhas
}

/** Duração, custo e resultado do teste por fase (a tentativa mais recente), tirados das linhas. */
export function medidasDasFases(linhas: readonly Linha[]): Record<string, MedidaFase> {
  const m: Record<string, MedidaFase> = {}
  for (const l of linhas) {
    if (l.tipo === 'fase-inicio') m[`${l.fase}`] = { inicio: l.em, ms: null, custoUsd: null, codigo: null, tentativa: l.tentativa }
    if (l.tipo === 'fase-fim' && m[`${l.fase}`]) Object.assign(m[`${l.fase}`]!, { fim: l.em, ms: l.ms, custoUsd: l.custoUsd, codigo: l.codigo })
  }
  return m
}

/** Linhas em ordem de hora; empates mantêm a ordem do arquivo. */
export function emOrdem(linhas: readonly Linha[]): Linha[] {
  const t = (l: Linha) => (l.em ? Date.parse(l.em) : 0)
  return linhas.map((l, i) => [l, i] as const).sort((x, y) => t(x[0]) - t(y[0]) || x[1] - y[1]).map((x) => x[0])
}

/**
 * O ator que a ponte declarou no evento (2026-10-22). O observador age pela Arquiteta, como um ajudante de leitura.
 * G.29: `po`, `techlead` e `qa` entram como são, e `dev` é o `executor` com o nome novo.
 */
function atorDoEvento(e: EventoCru): Ator | null {
  const a = e.ator
  if (a === 'arquiteta' || a === 'executor' || a === 'revisor' || a === 'jean' || a === 'po' || a === 'techlead' || a === 'qa') return a
  if (a === 'dev') return 'executor'
  if (a === 'observador') return 'revisor'
  return null
}

/** O ator do evento quando é um dos que conduzem a atividade; `null` para o dev, o revisor e o Jean. */
function condutorDoEvento(e: EventoCru): Condutor | null {
  const a = atorDoEvento(e)
  return a === 'arquiteta' || a === 'po' || a === 'techlead' || a === 'qa' ? a : null
}

/**
 * Marco ou mecânico (2026-10-22). A Frequência mostra os MARCOS — o que a
 * Arquiteta diz, perguntas e respostas, gates, fases, reviews, a conclusão — e
 * guarda o mecânico em "detalhes": as ferramentas (leituras, comandos) e a
 * narração solta de executor e revisor, que é o trabalho acontecendo, não uma
 * decisão. Classificação fixa, sem modelo no meio: é a parte da tela que
 * precisa ser confiável.
 */
export function ehMecanica(l: Linha): boolean {
  if (l.tipo === 'ferramentas' || l.tipo === 'mecanica') return true
  // G.29: a fala solta de quem conduz (Arquiteta, PO, techlead, QA) é decisão e fica à vista; a do dev e a do revisor é o trabalho acontecendo.
  return l.tipo === 'fala' && (l.ator === 'executor' || l.ator === 'revisor') && !l.marco
}
