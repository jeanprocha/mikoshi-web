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
//   - E2 (a Conversa de projeto, docs/CONVERSA-NA-WEB.md §8): o jsonl `cp-<apelido>` tem
//     `ator: 'claude'` (o Claude Code puro) e `ator: 'jean'` (a mensagem dele, quando a
//     fila a consome). O `claude` conduz: as falas dele ficam à vista, nunca mecânicas;
//     `ferramenta-fim` fecha o item da ferramenta, `permissao-pedida`/`decidida` viram
//     a linha `permissao`, `turno-fim` a linha curta do custo do turno.

import { type Opcao, opcoesDe } from './opcoes.ts'
import { type AlvoDoGate, alvoDoGate, type ContextoDaConversa, ehGate, type Papel, type Pergunta } from './tipos.ts'
import { contagemDePendencias, TETO_DE_OBSERVACOES_POR_PERNA } from './agentes.ts'
import { estimarCustoUsd } from './custo.ts'
import { fraseDoEncerramento } from './dispensa.ts'

/**
 * Quem fala numa linha. G.29: `po`, `techlead` e `qa` são os agentes novos; `executor` é o dev (o JSONL novo pode
 * dizer `dev`, lido como `executor`). E2: `claude` é o Claude Code da Conversa de projeto.
 */
/** 16/11 (rodada 8 da REIN): `documentador` é o agente de documentação do pós-merge; não conduz sessão (não é Condutor), só assina as linhas dele. */
export type Ator = 'arquiteta' | 'executor' | 'revisor' | 'jean' | 'po' | 'techlead' | 'qa' | 'claude' | 'documentador'
/** Os atores que CONDUZEM (sessões próprias); os outros trabalham para eles. E2: o `claude` conduz a Conversa. */
export type Condutor = Papel | 'claude'
export const ehCondutor = (a: unknown): a is Condutor => a === 'arquiteta' || a === 'po' || a === 'techlead' || a === 'qa' || a === 'claude'

export type EventoCru = { seq: number; event: string; em?: string; [campo: string]: unknown }

/**
 * Um item do agrupamento `ferramentas`. E2: `toolUseId` liga o `ferramenta-fim` ao início, e o fim preenche `ok` (deu certo),
 * `ms` (quanto demorou) e `resumo` (o começo da saída). Ausentes enquanto a ferramenta roda, ou quando a ponte não os grava.
 */
export type ItemDeFerramenta = { nome: string; alvo: string; toolUseId?: string; ok?: boolean; ms?: number | null; resumo?: string; /** 31/10: quando a ferramenta começou — o relógio do status no fim do chat conta deste passo, não do começo do grupo. */ em?: string }

/** A linha `permissao` (E2, §5 do desenho): pedida (cartão aberto), liberada ou negada. */
export type EstadoDaPermissao = 'pedida' | 'liberada' | 'negada'
export type AcaoDaPermissao = 'liberar' | 'liberar-com-copia' | 'estacionar'
/** Quem decidiu: o piso do envelope, a regra de leitura, o "lembrar nesta conversa" ou o cartão do Jean. */
export type PorDaPermissao = 'piso' | 'regra' | 'lembrado' | 'cartao'

/** Um anexo de uma mensagem do Jean: o `arquivo` é o id guardado (`GET /api/conversas/<chave>/anexos/<arquivo>`). */
export type AnexoDaFala = { nome: string; tipo: string; tamanho: number; arquivo: string }

type Base = { id: string; seq: number; em?: string }
export type Linha =
  | (Base & { tipo: 'fala'; ator: Ator; fase: number | null; texto: string; marco: boolean; /** §11: a etiqueta de contexto da mensagem do Jean na conversa principal (em que tela ele estava). */ contexto?: ContextoDaConversa; /** 31/10: o que o Jean anexou à mensagem (print, texto colado, arquivo). */ anexos?: AnexoDaFala[]; /** 02/11: a fala não é do Jean: é o aviso do acompanhamento da atividade (servidor/acompanhamento.ts) que a fila entregou. */ aviso?: true; /** C3 (02/11): o aviso só ANOTADO — decisão e andamento que não acordaram o modelo; não abriu turno. */ anotado?: true; /** 15/11 (rodada 4 da REIN): a fala é um `documentacao-feita`; `doAgente` quando o agente de documentação da base da verdade foi quem escreveu (veio um `documentacao-da-verdade` dos mesmos arquivos). */ documentacao?: { id: string | null; arquivos: string[]; doAgente?: true } })
  | (Base & { tipo: 'ferramentas'; ator: Ator; fase: number | null; itens: ItemDeFerramenta[] })
  /**
   * E2: uma permissão da Conversa. Nasce `pedida` no `permissao-pedida` (o cartão está aberto) e vira `liberada`/`negada` no
   * `permissao-decidida` do mesmo `toolName`; sem pedida antes (piso, regra, lembrado) já nasce decidida. `motivo` é o da
   * decisão quando ela chegou; `guardados` é quantas cópias o `liberar-com-copia` guardou.
   */
  | (Base & { tipo: 'permissao'; ator: Ator; fase: number | null; toolName: string; classe: string | null; motivo: string; resumo: string; estado: EstadoDaPermissao; acao: AcaoDaPermissao | null; por: PorDaPermissao | null; guardados: number | null })
  /** E2: o fim de um turno da Conversa: o custo que o SDK contou, a duração, se foi interrompido e o erro, se houve. */
  | (Base & { tipo: 'turno-fim'; ator: Ator; fase: null; custoUsd: number | null; duracaoMs: number | null; turnos: number | null; interrompido: boolean; erro: string | null })
  | (Base & { tipo: 'fase-inicio'; fase: number; tentativa: number; nome: string; /** Tentativa 2 em diante: por que a anterior foi reprovada (o veredito de quem julgou). */ motivo?: string; /** 15/11: o dev voltou à MESMA tentativa, com a resposta do techlead a uma dúvida (não é tentativa nova). */ retomada?: true; /** 16/11: as fases que começaram juntas (`paralelo-inicio`), em ordem; o diário diz uma frase só, na linha da primeira. */ paralelo?: number[] })
  /** `impasse` (08/11): a volta do dev NÃO concluiu a fase — `duvida`/`vermelho` voltam ao techlead; os outros vão à triagem. */
  | (Base & { tipo: 'fase-fim'; fase: number; codigo: number | null; comando: string | null; ms: number | null; custoUsd: number | null; resumo: string; impasse?: string })
  /** `respondidoPor` (G30): `duble` quando quem aprovou foi o dublê do Jean de uma rodada de teste; `null` é o Jean de verdade. */
  | (Base & { tipo: 'gate'; fase: null; aprovado: boolean; texto: string; previa: boolean; /** O ok da SPEC, o do plano ou o do merge na base. */ alvo: AlvoDoGate; perguntaId: string; respondidoPor: RespondidoPor; /** 03/11: o ok do plano levou a SPEC junto (atividade sem PO, um ok só): a pergunta trazia `spec`. */ specJunto?: true })
  /** `dubleEm` (G30): a hora em que o dublê respondeu este cartão (a cópia do cartão no histórico diz "respondido pelo dublê às hh:mm"); `null` se não foi ele. */
  | (Base & { tipo: 'pergunta'; fase: number | null; ator: Ator; perguntaId: string; texto: string; opcoes: Opcao[]; recomendacao: string | null; gate: boolean; dubleEm: string | null; /** 03/11: o ok do plano com a SPEC junto (`gate-plano` com `spec` no evento) — o "Aprovação · SPEC e plano" do cartão. */ specJunto?: true; /** 09/11: o cartão como foi mostrado (o evento traz os mesmos campos do `.pergunta.json`), para a dock reabri-lo depois de respondido. */ cartao?: Pergunta })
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
  /**
   * `alarme` (14/11, ponto 4 da avaliação da semana; repositório mikoshi, docs/AVALIACAO-PONTO-4-ROTULOS.md): o que parou de verdade e pede o
   * Jean — erro de processo (o login expirado), o teto de trocas de perna, a publicação não provada. Só ele vira "ALGO DEU ERRADO";
   * `falha` (verificação nova, suíte vermelha) é andamento com a marca vermelha da fase.
   */
  | (Base & { tipo: 'mecanica'; ator: Ator; fase: number | null; texto: string; falha: boolean; alarme?: true; /** 15/11: o texto já é a frase final; o redator não reescreve (o veredito que faltou não pode virar "aprovou"). */ semRedator?: true })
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
/** 09/11: o cartão que o evento `pergunta` registrou, sem o que é só do log (`event`, `seq`). */
function cartaoDoEvento(e: EventoCru, id: string): Pergunta {
  const { event: _evento, seq: _seq, ...resto } = e as Record<string, unknown>
  return { ...resto, id, tipo: typeof e.tipo === 'string' ? e.tipo : 'pergunta', texto: String(e.texto ?? '') } as Pergunta
}

/**
 * `chat` (14/11, ponto 3 da avaliação da semana): o chat da atividade devolveu o ok na conferência, antes de o Jean ver o cartão.
 * `prazo` (14/12): o cartão de `perguntar_ao_jean` com recomendação venceu sem resposta e a Arquiteta seguiu a recomendação. NÃO é resposta do Jean:
 * sem isto o valor desconhecido caía em `null` e a tela dizia "o Jean respondeu".
 */
export type RespondidoPor = 'duble' | 'chat' | 'prazo' | null
const respondidoPorDe = (v: unknown): RespondidoPor => (v === 'duble' ? 'duble' : v === 'chat' ? 'chat' : v === 'prazo' ? 'prazo' : null)

/**
 * 14/11 (ponto 4): a "retomada" que é a volta normal do techlead depois da triagem — a mesma regra da ponte (`ponte-arquiteta.mjs`, a troca
 * de perna com a Arquiteta em triagem antes): a linha `agente` anterior é a Arquiteta na triagem. O aviso do chat (avisos.ts) e o diário (diario.ts) usam a mesma.
 */
export function voltaDepoisDaTriagem(l: Extract<Linha, { tipo: 'agente' }>, anterior: Extract<Linha, { tipo: 'agente' }> | null): boolean {
  return l.papel === 'techlead' && anterior?.papel === 'arquiteta' && anterior.momento === 'triagem'
}

/** 14/11 (ponto 4): o erro do login do Claude na VPS ("Failed to authenticate…"), o mesmo que `servidor/projetos.ts` reconhece. */
export const RE_LOGIN_EXPIRADO = /authenticat|oauth|credential|not logged in/i
/** Quem respondeu, em palavras ("Você" é o Jean). */
export const quemRespondeu = (por: RespondidoPor, voce = 'Você'): string => (por === 'duble' ? 'O dublê' : por === 'chat' ? 'O chat' : por === 'prazo' ? 'O prazo (sem o Jean)' : voce)

/** A frase de quando o prazo fechou o cartão, para as telas e o diário: nunca "o Jean respondeu". */
export const FRASE_DO_PRAZO = 'o prazo venceu e a Arquiteta seguiu a recomendação, sem o Jean'

/** A opção que a ponte cita no texto da resposta por prazo (`a Arquiteta segue a recomendação ("<opção>")`), ou `null` se o texto veio de outra forma. */
export const opcaoDoPrazo = (texto: string): string | null => /recomendação \("(.+?)"\)/.exec(texto)?.[1] ?? null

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

export type MedidaFase = { inicio?: string; fim?: string; ms: number | null; custoUsd: number | null; codigo: number | null; tentativa: number; /** Quantas voltas do dev somam no `ms` (08/11). */ voltas?: number }

const curta = (s: unknown, n = 140) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

function alvoDe(nome: string, input: Record<string, unknown> | undefined, resumo?: unknown): string {
  if (!input) return typeof resumo === 'string' ? curta(resumo, 90) : ''
  if (nome === 'Bash') return curta(input.command, 90)
  if (nome === 'Read' || nome === 'Edit' || nome === 'Write') return String(input.file_path ?? '').replace(/^\/home\/[^/]+\/projetos\/[^/]+\//, '')
  if (typeof input.numero === 'number') return `fase ${input.numero}`
  // E2: a ponte da Conversa resume cada chamada (`resumoDaChamada`); vale para as ferramentas que a tela não conhece (Grep, Agent…).
  return typeof resumo === 'string' ? curta(resumo, 90) : ''
}

const str = (v: unknown, padrao = ''): string => (typeof v === 'string' ? v : padrao)

const inteiro = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Os eventos novos do G.29 (docs/PLANO-G29.md §3) que a Frequência conta como marcos. Cada um é a fala de quem o
 * produziu, escrita aqui porque o evento só traz os dados (veredito, motivo, quantas), não a frase.
 */
const G29_MARCOS: Record<string, { ator: Condutor | 'documentador'; texto: (e: EventoCru) => string; /** A fase a que o marco pertence, quando o evento a diz (o padrão é a fase em curso da leitura). */ fase?: (e: EventoCru) => number | null }> = {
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
  // 16/11 (299f211 da mikoshi): a decisão "encerrar" traz as fases dispensadas e vira a frase do encerramento, não o valor cru.
  'triagem-respondida': {
    ator: 'arquiteta',
    texto: (e) => {
      if (e.decisao === 'encerrar') return `${fraseDoEncerramento(Array.isArray(e.fases) ? (e.fases as unknown[]).filter((n): n is number => typeof n === 'number') : [])}.`
      return `Respondeu a triagem${typeof e.decisao === 'string' && e.decisao ? `: ${e.decisao}` : ''}.`
    }
  },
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
    ator: 'documentador',
    texto: (e) => {
      const arquivos = (Array.isArray(e.arquivos) ? e.arquivos : []).filter((a): a is string => typeof a === 'string' && a.trim() !== '')
      const repo = typeof e.repositorio === 'string' && e.repositorio ? ` em ${e.repositorio}` : ''
      const commit = typeof e.commit === 'string' && e.commit ? ` (commit ${e.commit.slice(0, 7)}${e.push === true ? ', publicado' : ''})` : ''
      if (!arquivos.length) return ''
      // 15/11: o agente de documentação também devolve lições para a Mikoshi (vão para a régua, não para o repositório); a linha só conta quantas.
      const licoes = inteiro(e.licoes)
      const paraAMikoshi = licoes !== null && licoes > 0 ? ` · ${licoes} ${licoes === 1 ? 'lição' : 'lições'} para a Mikoshi` : ''
      return `O agente de documentação${e.ensaio === true ? ' (ensaio)' : ''} escreveu a base de conhecimento${repo}: ${arquivos.length} arquivo${arquivos.length === 1 ? '' : 's'} — ${arquivos.map((a) => `\`${a}\``).join(', ')}${commit}${paraAMikoshi}.`
    }
  },
  // 15/11: depois de todos os repositórios, o recado e as sobras da atividade vão à fila do chat do PROJETO (`ponte/documentador.mjs`).
  // Uma linha só: o `recado-ao-chat` de cada repositório é detalhe e não vira linha. O `motivo` da ponte é texto livre: traduz o que se conhece.
  'recado-ao-projeto': {
    ator: 'documentador',
    texto: (e) => {
      const fatos = inteiro(e.recado) ?? 0
      const sobras = inteiro(e.pendencias) ?? 0
      const partes = [fatos > 0 ? `${fatos} ${fatos === 1 ? 'fato' : 'fatos'}` : '', sobras > 0 ? `${sobras} ${sobras === 1 ? 'sobra' : 'sobras'}` : ''].filter(Boolean)
      const contagem = partes.length ? `${partes.join(' e ')}` : 'sem itens'
      const ensaio = e.ensaio === true ? ' (ensaio)' : ''
      if (e.enfileirado === true) return `O agente de documentação deixou o recado ao chat do projeto${ensaio}: ${contagem}, entregue${e.subiu === false ? ' na fila (o chat ainda não subiu)' : ''}`
      const bruto = typeof e.motivo === 'string' ? e.motivo.trim() : ''
      let motivo = ''
      if (/rodada de teste/i.test(bruto)) motivo = 'rodada de teste'
      else if (/nunca teve chat/i.test(bruto)) motivo = 'o projeto ainda não tem chat'
      else if (/já entregue/i.test(bruto)) motivo = 'já tinha sido entregue'
      else if (/ensaio/i.test(bruto) || (!bruto && e.ensaio === true)) motivo = e.ensaio === true ? '' : 'ensaio'
      else if (bruto) motivo = curta(bruto.replace(/^não entreguei o recado:\s*/i, ''), 200)
      return `O agente de documentação não enviou o recado ao chat do projeto${ensaio}${motivo ? `: ${motivo}` : ''}`
    }
  },
  // 04/11: o plano de publicação que o ok do plano já cobriu: sem cartão, esta linha é o que o Jean vê.
  'publicacao-aprovada-no-plano': { ator: 'techlead', texto: (e) => `Publicação em ${typeof e.ambiente === 'string' ? e.ambiente : 'ambiente de teste'} sem novo cartão: o ok do plano já cobria${typeof e.passos === 'number' ? ` (${e.passos} passos)` : ''}.${typeof e.porque === 'string' && e.porque ? ` Por quê: ${curta(e.porque, 300)}` : ''}` },
  'reload-automatico': { ator: 'techlead', texto: (e) => `Reload em ${typeof e.ambiente === 'string' ? e.ambiente : 'ambiente de teste'} ${e.ok === false ? 'falhou e voltou a ser cartão' : 'rodou sozinho, antes das conferências'}.` },
  'documentador-pulou': { ator: 'documentador', texto: (e) => `O agente de documentação pulou a documentação de fundo${e.ensaio === true ? ' (ensaio)' : ''}${typeof e.repositorio === 'string' && e.repositorio ? ` em ${e.repositorio}` : ''}${typeof e.motivo === 'string' && e.motivo ? `: ${curta(e.motivo, 200)}` : '.'}` },
  'documentador-pendente': { ator: 'documentador', texto: (e) => `O agente de documentação deixou a documentação de fundo${e.ensaio === true ? ' (ensaio)' : ''}${typeof e.repositorio === 'string' && e.repositorio ? ` em ${e.repositorio}` : ''} pendente (projeto sem commit autônomo): ver observacoes/documentacao-pendente.md.` },
  'documentador-erro': { ator: 'documentador', texto: (e) => `O agente de documentação falhou na documentação de fundo${e.ensaio === true ? ' (ensaio)' : ''}${typeof e.repositorio === 'string' && e.repositorio ? ` em ${e.repositorio}` : ''}${typeof e.mensagem === 'string' && e.mensagem ? `: ${curta(e.mensagem, 200)}` : '.'}` },
  // 16/11 (rodada 9): atividade encerrada sem código — o agente de documentação não abre passada por repositório (`ponte/documentador.mjs`, evento `{ slug, triagem }`).
  'documentador-sem-codigo': { ator: 'documentador', texto: (e) => `O agente de documentação não abriu passada de documentação: a atividade foi encerrada sem código${typeof e.triagem === 'string' && e.triagem.trim() ? ` (triagem ${e.triagem.trim()})` : typeof e.triagem === 'number' ? ` (triagem t-${e.triagem})` : ''}` },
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
const comandoCurto = (c: string) => {
  const dentro = comandoDeDentroDoDocker(c)
  return dentro !== null ? curta(dentro, 40) : curta(c.replace(/^(?:npm run|npx|pnpm|yarn|node)\s+/, ''), 32)
}

/** Separa por espaço respeitando aspas simples e duplas (o comando da ponte vem de um `join`, as aspas só protegem espaços). */
function palavrasDoComando(c: string): string[] {
  const r: string[] = []
  for (const m of c.matchAll(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)) r.push(m[0].replace(/^(["'])(.*)\1$/, '$2'))
  return r
}
/** As opções do `docker run|exec` que levam valor no argumento seguinte; as outras (`--rm`, `-i`, `-t`, `-it`…) não levam. */
const DOCKER_COM_VALOR = new Set(['-e', '--env', '-v', '--volume', '-u', '--user', '-w', '--workdir', '--name', '--network', '--net', '--entrypoint', '-p', '--publish', '--mount', '--env-file', '-l', '--label', '--platform', '-m', '--memory', '--cpus', '--add-host', '--hostname', '--pull', '--tmpfs', '--cap-add', '--cap-drop', '--group-add', '--shm-size', '--gpus', '--ulimit', '-f', '--file', '--project-name', '--profile', '--project-directory', '--index', '--ipc', '--pid', '--restart', '--log-driver', '--device', '--dns', '--link', '--volumes-from', '--stop-signal', '--health-cmd'])

/**
 * 16/11 (rodada 9 da REIN, item 1): todo comando de verificação da REIN vem embrulhado em `docker run … <imagem> <comando>` (ou
 * `docker exec … <contêiner> …`, `docker compose run|exec … <serviço> …`) e o corte do texto só mostrava o embrulho. Devolve o nome curto do comando
 * de DENTRO ("vue-tsc", "eslint", "excecoes:contar", "pint --test", "test --filter=Cliente", "npm test -- src/api"), ou `null` quando o comando não é
 * docker ou não dá para achar o interno (aí vale o corte de sempre).
 */
export function comandoDeDentroDoDocker(c: string): string | null {
  const p = palavrasDoComando(c.trim())
  if (p[0] !== 'docker') return null
  let i = 1
  if (p[i] === 'compose') {
    i++
    while (i < p.length && p[i] !== 'run' && p[i] !== 'exec') i += DOCKER_COM_VALOR.has(p[i]!) ? 2 : 1
  }
  if (p[i] !== 'run' && p[i] !== 'exec') return null
  i++
  // As opções vão até o primeiro argumento que não é opção (nem valor de opção): é a imagem, o contêiner ou o serviço; o resto é o comando.
  while (i < p.length && p[i]!.startsWith('-')) i += p[i]!.includes('=') || !DOCKER_COM_VALOR.has(p[i]!) ? 1 : 2
  const interno = p.slice(i + 1)
  if (i >= p.length || !interno.length) return null
  let t = interno.join(' ')
  // Só o que identifica o comando fica: tira o lançador e os argumentos de cache/ruído que são iguais em todas as linhas.
  t = t
    .replace(/^npx\s+/, '')
    .replace(/^npm run(?:\s+--silent)?\s+/, '')
    .replace(/^php artisan\s+/, '')
    .replace(/^(?:\.\/)?vendor\/bin\//, '')
    .replace(/\s--(?:tsBuildInfoFile|cache-location|exclude-group)(?:=|\s+)\S+/g, '')
    .replace(/\s--(?:incremental|noEmit|cache|silent)(?=\s|$)/g, '')
    .replace(/\s+\.(?=\s|$)/g, '')
    .trim()
  return t || null
}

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
    // 16/11 (rodada 8 da REIN): o vermelho que a ponte reconhece como aceito/antigo traz os nomes (`antigos`) e não é da fase, mesmo sem linha de base;
    // sem o campo (evento antigo), a linha é a de sempre.
    const antigos = Array.isArray(r.antigos) ? r.antigos.filter((n): n is string => typeof n === 'string' && n.trim() !== '').map((n) => (n.split(/[\\/]/).pop() ?? n).trim()) : []
    const ehAntigo = codigo !== 0 && antigos.length > 0
    const nova = codigo !== 0 && !ehAntigo && (antes === null || antes === 0)
    if (nova) falha = true
    const marca = nova ? ' (novo)' : ehAntigo ? ` (antigo: ${antigos.slice(0, 2).join(', ')}${antigos.length > 2 ? ` +${antigos.length - 2}` : ''})` : codigo !== 0 ? ' (já falhava)' : ''
    // 16/11 (rodada 9, item 1): com `area`, a área é o nome da linha ("os 0", "cliente 0"); o comando interno só aparece sem área.
    // `estourou` é o campo novo da ponte (comando passou do teto de tempo): não há código que mereça número, diz-se o tempo.
    const area = typeof r.area === 'string' && r.area.trim() ? r.area.trim() : ''
    const nome = area || comandoCurto(r.comando as string)
    if (r.estourou === true) return `${nome}: não terminou (${Math.round((inteiro(r.ms) ?? 0) / 1000)} s)`
    return `${nome} ${codigo}${marca}`
  })
  return { texto: `verificação do projeto: ${partes.join(' · ')}`, falha }
}

/**
 * 15/11: a linha do ensaio de API a partir do evento `ensaio-da-fase` ({verde, rotas, linha}). A `linha` da ponte já é a frase
 * pronta ("ensaio de API: VERMELHO — GET /x: devolveu 500"); aqui só se tira o rótulo e se diz "deu 500" como o Jean fala.
 */
function ensaioDaFase(e: EventoCru, verde: boolean): string {
  const linha = str(e.linha)
  if (verde) {
    const n = inteiro(e.rotas) ?? 0
    const status = /status esperados bateram/.test(linha) ? ' e os status esperados bateram' : ''
    return `ensaio de API: ${n} ${n === 1 ? 'rota' : 'rotas'}, nenhuma quebrou${status}`
  }
  const problema = linha.replace(/^\(?ensaio de API:\s*/i, '').replace(/^VERMELHO\s*[—-]\s*/i, '').replace(/devolveu (\d{3})/, 'deu $1').trim()
  return `ensaio de API: ${curta(problema || 'falhou', 200)}`
}

/** O texto do review sem veredito (a mesma frase na Linha de passos e no traço). */
export const TEXTO_SEM_VEREDITO = (final: boolean): string => `Review ${final ? 'final ' : 'da fase '}sem veredito: não valeu, a Arquiteta precisa pedir de novo`

export class Normalizador {
  private ls: Linha[] = []
  private fase: number | null = null
  private ator: Ator = 'arquiteta'
  /** Quem conduz a atividade agora: recebe a vez de volta quando o dev ou o revisor termina. Sem evento `agente`, é a Arquiteta, como sempre foi. */
  private condutor: Condutor = 'arquiteta'
  private tentativas = new Map<number, number>()
  /** 15/11 (avaliação de 14/11, item G-web): o `executar_fase` em curso, para a recusa desfazer a linha e a contagem. */
  private execucoes = new Map<string, { linha: number; fase: number; tentativas: number | undefined; faseAntes: number | null; atorAntes: Ator; inicioAntes: string | undefined; inicioDaFase: string | undefined; rodou: boolean }>()
  /** O veredito da última reprovação de cada fase (`julgar_fase`/`marcar_fase` com falha): vai na tentativa seguinte. */
  private motivos = new Map<number, string>()
  /** Onde cada fase começou e onde está o fim dela: com duas fases ao mesmo tempo, a "fase corrente" não basta. */
  private iniciosDasFases = new Map<number, string>()
  /** A fase da última triagem pedida, até a resposta da Arquiteta. */
  private faseDaTriagem: number | null = null
  private finsDasFases = new Map<number, number>()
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
  /** E2: onde cada ferramenta em curso está (toolUseId → linha e item), para o `ferramenta-fim` fechar o item certo. */
  private ferramentas = new Map<string, { linha: number; item: number }>()
  /** E2: a linha `permissao` ainda pedida de cada toolName, para o `permissao-decidida` decidi-la. */
  private permissoesPedidas = new Map<string, number>()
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

  /** Os `documentacao-da-verdade` já vistos: o `documentacao-feita` do mesmo trabalho pode vir antes ou depois. */
  private verdades: { arquivos: string[]; em: string | undefined }[] = []

  private push(l: Linha) {
    this.ls = [...this.ls, l]
    return this.ls.length - 1
  }
  /** Tira a linha de uma execução recusada e devolve a contagem ao que era; os índices guardados depois dela descem um. */
  private desfazerExecucao(x: { linha: number; fase: number; tentativas: number | undefined; faseAntes: number | null; atorAntes: Ator; inicioAntes: string | undefined; inicioDaFase: string | undefined }) {
    const l = this.ls[x.linha]
    if (!l || l.tipo !== 'fase-inicio' || l.fase !== x.fase) return
    this.ls = this.ls.filter((_, i) => i !== x.linha)
    const desce = (i: number) => (i > x.linha ? i - 1 : i)
    this.grupo = desce(this.grupo)
    this.ultimoFim = desce(this.ultimoFim)
    this.ultimaConclusao = desce(this.ultimaConclusao)
    this.perna = desce(this.perna)
    for (const m of [this.cartoes, this.permissoesPedidas, this.finsDasFases] as Array<Map<string | number, number>>) for (const [k, v] of m) m.set(k, desce(v))
    for (const [k, v] of this.ferramentas) this.ferramentas.set(k, { ...v, linha: desce(v.linha) })
    for (const v of this.execucoes.values()) v.linha = desce(v.linha)
    if (x.tentativas === undefined) this.tentativas.delete(x.fase)
    else this.tentativas.set(x.fase, x.tentativas)
    if (x.inicioDaFase === undefined) this.iniciosDasFases.delete(x.fase)
    else this.iniciosDasFases.set(x.fase, x.inicioDaFase)
    this.fase = x.faseAntes
    this.ator = x.atorAntes
    this.inicioFase = x.inicioAntes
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
      const custo = custoDoUso(e)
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
      // 06/11 (item 11 da atividade teste): "de novo (tentativa 2)" saía sem o porquê. O porquê é o veredito da reprovação.
      if ((curto === 'julgar_fase' && input.passou === false) || (curto === 'marcar_fase' && input.resultado === 'falhou')) {
        const porque = typeof input.veredito === 'string' ? input.veredito : typeof input.evidencia === 'string' ? input.evidencia : ''
        if (typeof input.numero === 'number' && porque.trim()) this.motivos.set(input.numero, porque.trim())
      }
      // 06/11 (segunda atividade teste): a fase que volta DEPOIS de uma triagem volta pela decisão dela, não pelo veredito
      // velho ("a fase 3 travou…" saiu no diário quando ela já ia rodar para fechar).
      if (curto === 'pedir_triagem' && typeof input.fase === 'number') this.faseDaTriagem = input.fase
      if (curto === 'responder_triagem' && this.faseDaTriagem !== null && typeof input.texto === 'string' && input.texto.trim()) {
        this.motivos.set(this.faseDaTriagem, `Decisão da triagem: ${input.texto.trim()}`)
        this.faseDaTriagem = null
      }
      if (curto === 'executar_fase' && typeof input.numero === 'number') {
        const f = input.numero
        // 15/11 (avaliação de 14/11, item G-web): "tentativa" é só o dev que rodou de novo. A volta com `resposta_ao_dev` é a
        // mesma tentativa retomada depois de uma dúvida (na atividade 3 saiu "tentativa 3" com uma real). E a chamada recusada
        // (ex.: sem `decidir_teste`) é desfeita quando o resultado chega com ok:false e o dev não rodou (ver `desfazerExecucao`).
        const retomada = typeof input.resposta_ao_dev === 'string' && input.resposta_ao_dev.trim() !== '' && (this.tentativas.get(f) ?? 0) > 0
        const toolUseId = typeof e.toolUseId === 'string' ? e.toolUseId : ''
        if (toolUseId) this.execucoes.set(toolUseId, { linha: this.ls.length, fase: f, tentativas: this.tentativas.get(f), faseAntes: this.fase, atorAntes: this.ator, inicioAntes: this.inicioFase, inicioDaFase: this.iniciosDasFases.get(f), rodou: false })
        this.fase = f
        this.ator = 'executor'
        const t = retomada ? this.tentativas.get(f)! : (this.tentativas.get(f) ?? 0) + 1
        this.tentativas.set(f, t)
        this.inicioFase = e.em
        // A retomada continua a contar o tempo da fase desde o início dela: só a primeira volta de cada tentativa marca a hora.
        if (e.em && !(retomada && this.iniciosDasFases.has(f))) this.iniciosDasFases.set(f, e.em)
        const motivo = t > 1 && !retomada ? this.motivos.get(f) : undefined
        this.push({ id, seq: e.seq, em: e.em, tipo: 'fase-inicio', fase: f, tentativa: t, nome: this.nomes.get(f) ?? `Fase ${f}`, ...(motivo ? { motivo } : {}), ...(retomada ? { retomada: true as const } : {}) })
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
      const toolUseId = typeof e.toolUseId === 'string' && e.toolUseId ? e.toolUseId : null
      const item: ItemDeFerramenta = { nome, alvo: alvoDe(nome, e.input as Record<string, unknown>, e.resumo), ...(toolUseId ? { toolUseId } : {}), ...(e.em ? { em: e.em } : {}) }
      const g = this.grupo >= 0 ? this.ls[this.grupo] : undefined
      if (g && g.tipo === 'ferramentas' && g.ator === quem && g.fase === this.fase) {
        this.trocar(this.grupo, { ...g, itens: [...g.itens, item] })
        if (toolUseId) this.ferramentas.set(toolUseId, { linha: this.grupo, item: g.itens.length })
      } else {
        this.grupo = this.push({ id, seq: e.seq, em: e.em, tipo: 'ferramentas', ator: quem, fase: this.fase, itens: [item] })
        if (toolUseId) this.ferramentas.set(toolUseId, { linha: this.grupo, item: 0 })
      }
      return
    }
    // 15/11 (item G-web): o `executar_fase` recusado (ok:false sem o dev ter rodado, ex.: falta o `decidir_teste`) não começou fase
    // nenhuma: a linha e a tentativa dele saem. O dev que rodou e falhou deixou um `fase-fim`, e esse fica.
    if (e.event === 'ferramenta-resultado' && typeof e.toolUseId === 'string' && this.execucoes.has(e.toolUseId)) {
      const x = this.execucoes.get(e.toolUseId)!
      this.execucoes.delete(e.toolUseId)
      if (e.ok === false && !x.rodou) this.desfazerExecucao(x)
      return
    }
    // E2: o fim da ferramenta fecha o item que a abriu (mesmo `toolUseId`); sem o início conhecido, não há onde pôr.
    if (e.event === 'ferramenta-fim') {
      const onde = typeof e.toolUseId === 'string' ? this.ferramentas.get(e.toolUseId) : undefined
      if (!onde) return
      this.ferramentas.delete(e.toolUseId as string)
      const g = this.ls[onde.linha]
      if (!g || g.tipo !== 'ferramentas' || !g.itens[onde.item]) return
      const resumo = curta(e.resumo, 600)
      const fim: Partial<ItemDeFerramenta> = { ok: e.ok !== false, ms: inteiro(e.ms), ...(resumo ? { resumo } : {}) }
      const itens = g.itens.map((it, i) => (i === onde.item ? { ...it, ...fim } : it))
      this.trocar(onde.linha, { ...g, itens })
      return
    }
    // E2: a permissão da Conversa (§5): pedida abre a linha; decidida a fecha, ou nasce já decidida (piso, regra, lembrado).
    if (e.event === 'permissao-pedida') {
      this.grupo = -1
      const toolName = str(e.toolName, '?')
      const i = this.push({ id, seq: e.seq, em: e.em, tipo: 'permissao', ator: atorDoEvento(e) ?? 'claude', fase: this.fase, toolName, classe: typeof e.classe === 'string' && e.classe ? e.classe : null, motivo: str(e.motivo), resumo: str(e.resumo), estado: 'pedida', acao: null, por: null, guardados: null })
      this.permissoesPedidas.set(toolName, i)
      return
    }
    if (e.event === 'permissao-decidida') {
      const acao = acaoDaPermissao(e.acao)
      const por = porDaPermissao(e.por)
      // A liberação por regra de leitura não é decisão de ninguém: a ponte nem a emite; se emitir, não vira linha.
      if (por === 'regra' && acao === 'liberar') return
      this.grupo = -1
      const toolName = str(e.toolName, '?')
      const estado: EstadoDaPermissao = acao === 'estacionar' ? 'negada' : 'liberada'
      const guardados = inteiro(e.guardados)
      const i = this.permissoesPedidas.get(toolName)
      const pedida = i !== undefined ? this.ls[i] : undefined
      if (i !== undefined && pedida?.tipo === 'permissao' && pedida.estado === 'pedida') {
        this.permissoesPedidas.delete(toolName)
        this.trocar(i, { ...pedida, estado, acao, por, motivo: str(e.motivo) || pedida.motivo, guardados })
        return
      }
      this.push({ id, seq: e.seq, em: e.em, tipo: 'permissao', ator: atorDoEvento(e) ?? 'claude', fase: this.fase, toolName, classe: null, motivo: str(e.motivo), resumo: str(e.resumo), estado, acao, por, guardados })
      return
    }
    // E2: o turno da Conversa terminou: a linha curta do custo e da duração (mecânica: fica nos detalhes).
    if (e.event === 'turno-fim' && atorDoEvento(e) === 'claude') {
      this.grupo = -1
      const custo = typeof e.custoUsd === 'number' && Number.isFinite(e.custoUsd) ? e.custoUsd : null
      this.push({ id, seq: e.seq, em: e.em, tipo: 'turno-fim', ator: 'claude', fase: null, custoUsd: custo, duracaoMs: inteiro(e.duracaoMs), turnos: inteiro(e.turnos), interrompido: e.interrompido === true, erro: typeof e.erro === 'string' && e.erro ? e.erro : null })
      return
    }
    // E2: a Conversa abriu (processo novo): o marco diz a pasta, o modelo e se retomou a sessão.
    if (e.event === 'conversa-aberta') {
      this.grupo = -1
      const lembradas = inteiro(e.lembradas)
      const partes = [`Conversa aberta em \`${str(e.pasta, '?')}\``, str(e.modelo, '?'), e.retomada === true ? 'sessão retomada' : 'sessão nova']
      if (lembradas) partes.push(`${lembradas} ${lembradas === 1 ? 'permissão lembrada' : 'permissões lembradas'}`)
      this.push({ id, seq: e.seq, em: e.em, tipo: 'fala', ator: 'claude', fase: null, texto: partes.join(' · '), marco: true })
      return
    }
    // E2: o erro do processo da Conversa (o envelope que não carregou, a query que caiu): uma linha mecânica com a marca.
    // 14/11 (ponto 4): também o da ponte (a Arquiteta e os papéis). Antes só o do chat virava linha, e o login expirado de 13/11 apareceu
    // como "a Arquiteta foi RETOMADA", igual às 53 voltas normais da semana: a causa ficou escondida no diário.
    if (e.event === 'erro') {
      this.grupo = -1
      const mensagem = str(e.mensagem).trim()
      if (!mensagem) return
      const ator = atorDoEvento(e) === 'claude' ? 'claude' : (condutorDoEvento(e) ?? this.condutor)
      const login = RE_LOGIN_EXPIRADO.test(mensagem)
      const texto = login ? `o login do Claude na VPS expirou: a sessão parou até você renovar o login (${curta(mensagem, 200)})` : e.tipo === 'repositorios-invalidos' ? `erro: ${curta(mensagem, 1000)}` : `erro: ${curta(mensagem, 400)}`
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator, fase: null, texto, falha: true, alarme: true })
      return
    }
    // 14/11 (ponto 4): a ponte parou de passar a bola (teto de trocas de perna por processo). Na 7.5 (13/11) foram 72 min até a QA
    // começar, e a web não lia o aviso.
    if (e.event === 'aviso' && e.tipo === 'trocas-de-perna') {
      this.grupo = -1
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: this.condutor, fase: null, texto: `a plataforma parou de passar a bola entre os papéis: ${curta(str(e.texto), 300)}`, falha: true, alarme: true })
      return
    }
    // 14/11 (ponto 4): o plano de publicação rodou e a conferência (ou um passo) falhou — a publicação NÃO está provada. Na semana de 09/11
    // foram 12 de 67, e nenhuma virou aviso; em 4 a bola foi direto para a QA.
    if (e.event === 'publicacao-nao-provada') {
      this.grupo = -1
      const amb = str(e.ambiente).trim() || 'o ambiente'
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: condutorDoEvento(e) ?? this.condutor, fase: this.fase, texto: `a publicação em ${amb} NÃO está provada: ${curta(str(e.motivo), 300)}`, falha: true, alarme: true })
      return
    }
    // 14/11 (ponto 4): a pausa do teto de falhas de tela da QA (ponte, `qa-pausa-de-tela`) — Linha de passos, para contar.
    if (e.event === 'qa-pausa-de-tela') {
      this.grupo = -1
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: condutorDoEvento(e) ?? this.condutor, fase: this.fase, texto: `a QA parou de tentar na tela: ${curta(str(e.motivo), 240)}`, falha: false })
      return
    }
    // 14/11 (ponto 4): o que a ponte decidiu no fim do turno, sem cartão — fica na Linha de passos (não é fato do chat).
    if (e.event === 'fim-de-turno-sem-cartao' || e.event === 'turno-sem-entrega') {
      this.grupo = -1
      const papel = condutorDoEvento({ ...e, ator: e.papel }) ?? this.condutor
      const texto =
        e.event === 'fim-de-turno-sem-cartao'
          ? `${str(e.papel) || 'o papel'} terminou o turno com texto em "${str(e.estado)}", com a vez de outro papel: sem cartão, o vigia retoma a perna certa`
          : `${str(e.papel) || 'o papel'} terminou o turno sem a entrega (${str(e.motivo)}): a ponte devolveu a mesma sessão`
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: papel, fase: this.fase, texto, falha: false })
      return
    }
    // C3 (02/11): o acompanhamento anotou direto no transcrito (sem passar pela fila): uma linha de sistema, sem turno.
    if (e.event === 'anotacao') {
      this.grupo = -1
      const texto = String(e.texto ?? '').trim()
      if (texto) this.push({ id, seq: e.seq, em: e.em, tipo: 'fala', ator: 'jean', fase: this.fase, texto, marco: false, aviso: true, anotado: true })
      return
    }
    if (e.event === 'texto') {
      this.grupo = -1
      const tipo = e.tipo as string | undefined
      // Texto com `tipo` é de quem conduz: a Arquiteta, a menos que o evento diga que foi a PO, o techlead ou a QA.
      const quem: Ator = tipo ? (condutorDoEvento(e) ?? this.condutor) : (atorDoEvento(e) ?? (this.ator === 'arquiteta' ? 'revisor' : this.ator))
      const texto = String(e.texto ?? '').trim()
      const contexto = quem === 'jean' ? contextoDe(e.contexto) : null
      const anexos = quem === 'jean' ? anexosDe(e.anexos) : []
      const aviso = quem === 'jean' && e.origem === 'acompanhamento'
      // 04/11: o pedido de renovação da sessão é da plataforma: na tela vira linha de sistema, não balão do Jean.
      if (quem === 'jean' && e.origem === 'renovacao-da-sessao') {
        this.push({ id, seq: e.seq, em: e.em, tipo: 'fala', ator: quem, fase: this.fase, texto: 'Anotado pelo acompanhamento: sessão renovada.\n\nA conversa passou do tamanho e continua numa sessão nova, com um resumo do que está em andamento.', marco: false, aviso: true, anotado: true })
        return
      }
      // Uma mensagem só com o print não tem texto, mas é uma fala.
      if (texto || anexos.length) this.push({ id, seq: e.seq, em: e.em, tipo: 'fala', ator: quem, fase: this.fase, texto, marco: tipo === 'marco' || tipo === 'achado', ...(contexto ? { contexto } : {}), ...(anexos.length ? { anexos } : {}), ...(aviso ? { aviso: true as const } : {}) })
      return
    }
    if (e.event === 'fase-fim') {
      this.grupo = -1
      // O fim de um review de fundo (de uma fase anterior) não fecha a fase que está rodando agora.
      if (e.revisorFundo === true) return
      // 06/11 (segunda atividade teste): duas fases rodaram ao mesmo tempo, e o fim da 3 saiu como "fase 4" (a última que
      // começou) e sem o teste; o fim da 4 nem entrou, porque a vez já tinha voltado ao techlead. O número é o que o evento
      // traz, e o evento do dev (`ator: executor`) vale mesmo com a vez em outro papel.
      const doEvento = Number(e.fase)
      const fase = Number.isInteger(doEvento) && doEvento > 0 ? doEvento : this.fase
      if ((this.ator !== 'executor' && e.ator !== 'executor') || fase === null) return
      const inicio = this.iniciosDasFases.get(fase) ?? this.inicioFase
      const ms = inicio && e.em ? Date.parse(e.em) - Date.parse(inicio) : null
      for (const x of this.execucoes.values()) if (x.fase === fase) x.rodou = true
      this.ultimoFim = this.push({ id, seq: e.seq, em: e.em, tipo: 'fase-fim', fase, codigo: null, comando: null, ms, custoUsd: typeof e.custoUsd === 'number' ? e.custoUsd : null, resumo: curta(e.resultado, 280), ...(typeof e.impasseMotivo === 'string' ? { impasse: e.impasseMotivo } : {}) })
      this.finsDasFases.set(fase, this.ultimoFim)
      this.ator = this.condutor
      return
    }
    if (e.event === 'teste-da-fase') {
      const numero = Number(e.numero)
      const i = this.finsDasFases.get(numero) ?? this.ultimoFim
      const l = i >= 0 ? this.ls[i] : undefined
      if (l && l.tipo === 'fase-fim' && l.fase === numero) this.trocar(i, { ...l, codigo: typeof e.codigo === 'number' ? e.codigo : null, comando: typeof e.comando === 'string' ? e.comando : null })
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
        dubleEm: null,
        ...(e.tipo === 'gate-plano' && e.spec && typeof e.spec === 'object' ? { specJunto: true as const } : {}),
        ...(perguntaId ? { cartao: cartaoDoEvento(e, perguntaId) } : {})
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
      // 03/11: a resposta não repete o `spec`; quem diz que a SPEC foi junto é a pergunta que ela responde.
      const pergunta = perguntaId ? this.cartoes.get(perguntaId) : undefined
      const daPergunta = pergunta !== undefined ? this.ls[pergunta] : undefined
      const specJunto = daPergunta?.tipo === 'pergunta' && daPergunta.specJunto === true
      if (ehGate(e.tipo as string | undefined))
        this.push({ id, seq: e.seq, em: e.em, tipo: 'gate', fase: null, aprovado: e.aprovado === true, texto: String(e.texto ?? ''), previa: e.previa === true, alvo: alvoDoGate(e.tipo as string | undefined), perguntaId, respondidoPor, ...(specJunto ? { specJunto: true as const } : {}) })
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
      // 15/11 (avaliação de 14/11, item A): o revisor não entregou o veredito. A ponte diz `semVeredito`; o review não vale e a Arquiteta
      // pede de novo. Nunca vira a linha `review` (que a web lê como "passou"): é o alarme, como a publicação não provada.
      if (e.semVeredito === true) {
        this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: 'revisor', fase: null, texto: TEXTO_SEM_VEREDITO(e.tipo === 'final'), falha: true, alarme: true, semRedator: true })
        this.ator = this.condutor
        return
      }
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
    // 16/11 (rodada 9 da REIN): a fase que roda em PARALELO nasce por `executar_fases` ({numeros}), que não é `executar_fase`; sem registrar a
    // tentativa aqui, a volta dela com `resposta_ao_dev` (depois de uma dúvida) parecia a primeira e saía "Começou a fase 3". Só marca a tentativa:
    // a linha de início continua sem aparecer, como sempre foi no paralelo. O `paralelo-inicio` vale mais que a chamada, que pode ser recusada.
    if (e.event === 'paralelo-inicio') {
      const fases = (Array.isArray(e.fases) ? e.fases : []).filter((f): f is number => typeof f === 'number')
      // Uma linha de início por fase (os passos e as pernas abrem por ela), com o grupo marcado; o diário junta numa frase. Não muda fase, ator nem hora corrente: são várias ao mesmo tempo.
      for (const f of fases) {
        const t = (this.tentativas.get(f) ?? 0) + 1
        this.tentativas.set(f, t)
        if (e.em) this.iniciosDasFases.set(f, e.em)
        this.push({ id: `${id}:${f}`, seq: e.seq, em: e.em, tipo: 'fase-inicio', fase: f, tentativa: t, nome: this.nomes.get(f) ?? `Fase ${f}`, ...(fases.length > 1 ? { paralelo: fases } : {}) })
      }
      this.grupo = -1
      return
    }
    // 16/11 (rodada 9 da REIN): a fase que roda em PARALELO nasce por `executar_fases` ({numeros}), não por `executar_fase`; sem registrar a
    // tentativa aqui, a volta dela com `resposta_ao_dev` (depois de uma dúvida) parecia a primeira e saía "Começou a fase 3". Só marca a
    // tentativa: a linha de início continua sem aparecer no paralelo, como sempre foi. Vale o `paralelo-inicio`, não a chamada, que pode ser recusada.
    if (e.event === 'paralelo-inicio') {
      for (const f of Array.isArray(e.fases) ? e.fases : []) if (typeof f === 'number') this.tentativas.set(f, (this.tentativas.get(f) ?? 0) + 1)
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
    // 15/11 (ambiente por atividade, etapa 2): o ensaio de API que a plataforma roda depois de cada fase de código. Linha de andamento
    // da fase, no molde da verificação do projeto. Vermelho é falha da fase (nível 2 no diário), nunca alarme do Jean. `verde: null`
    // (ou sem o evento) = não houve ensaio: nada aparece.
    if (e.event === 'ensaio-da-fase') {
      if (typeof e.verde !== 'boolean') return
      const texto = ensaioDaFase(e, e.verde)
      this.grupo = -1
      const fase = typeof e.numero === 'number' ? e.numero : this.fase
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: condutorDoEvento(e) ?? this.condutor, fase, texto, falha: !e.verde })
      return
    }
    // 14/11 (ponto 4): a suíte vermelha que passou — pelos vermelhos que o Jean já tinha aceitado, ou pela resposta dele. A web ignorava.
    if (e.event === 'suite-vermelha-aceita') {
      this.grupo = -1
      const repo = typeof e.repositorio === 'string' && e.repositorio ? e.repositorio : 'o projeto'
      const como = e.jaConhecidos === true ? 'os vermelhos são os que você já tinha aceitado, em arquivos que a atividade não tocou' : `aceita pela sua resposta: "${curta(str(e.resposta), 160)}"`
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: condutorDoEvento(e) ?? this.condutor, fase: null, texto: `a suíte de ${repo} saiu vermelha e seguiu: ${como}`, falha: false })
      return
    }
    // 08/11: a suíte inteira que a PLATAFORMA roda no fechamento (sem fase), quando fases de código vieram depois do review.
    if (e.event === 'suite-medida-inicio' || e.event === 'suite-medida') {
      this.grupo = -1
      const repo = typeof e.repositorio === 'string' && e.repositorio ? e.repositorio : 'o projeto'
      const texto =
        e.event === 'suite-medida-inicio'
          ? `a plataforma está rodando a suíte inteira de ${repo} (a do review é anterior às últimas fases de código)`
          : `a plataforma rodou a suíte inteira de ${repo}: ${e.codigo === 0 ? 'passou' : `saiu ${String(e.codigo)}`}${typeof e.ms === 'number' ? ` em ${Math.round(e.ms / 1000)} s` : ''}`
      this.push({ id, seq: e.seq, em: e.em, tipo: 'mecanica', ator: condutorDoEvento(e) ?? this.condutor, fase: null, texto, falha: e.event === 'suite-medida' && e.codigo !== 0 })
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
    if (e.event === 'documentacao-da-verdade') {
      // 15/11: só marca a fala `documentacao-feita` que ele cobre (a que veio antes); a fala própria dele a plataforma não mostra.
      const v = { arquivos: [...textosDe(e.itens), ...textosDe(e.escritos)], em: e.em }
      this.verdades.push(v)
      this.ls.forEach((l, i) => {
        if (l.tipo === 'fala' && l.documentacao && !l.documentacao.doAgente && mesmosArquivosOuPerto(l.documentacao.arquivos, l.em, v)) this.trocar(i, { ...l, documentacao: { ...l.documentacao, doAgente: true } })
      })
      return
    }
    // G.29 §3: os eventos dos arquivos de passagem viram marcos de quem os produziu (a QA, o techlead, a Arquiteta).
    const marcoDoAgente = G29_MARCOS[e.event]
    if (marcoDoAgente) {
      this.grupo = -1
      const texto = marcoDoAgente.texto(e)
      if (texto) {
        // 15/11 (rodada 4 da REIN): o agente de documentação reaproveita o caminho do `documentar`, e por isso sai um `documentacao-feita` "da Arquiteta".
        // Quem escreveu só se sabe pelo `documentacao-da-verdade` (que vem DEPOIS, ou antes) ou pela `origem` do atividade.json: a fala guarda os arquivos.
        const arquivos = e.event === 'documentacao-feita' ? textosDe(e.arquivos) : []
        const doAgente = arquivos.length > 0 && this.verdades.some((v) => mesmosArquivosOuPerto(arquivos, e.em, v))
        this.push({ id, seq: e.seq, em: e.em, tipo: 'fala', ator: marcoDoAgente.ator === 'documentador' ? 'documentador' : (condutorDoEvento(e) ?? marcoDoAgente.ator), fase: marcoDoAgente.fase ? marcoDoAgente.fase(e) : this.fase, texto, marco: true, ...(arquivos.length ? { documentacao: { id: typeof e.id === 'string' && e.id ? e.id : null, arquivos, ...(doAgente ? { doAgente: true as const } : {}) } } : {}) })
      }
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

const textosDe = (v: unknown): string[] => (Array.isArray(v) ? v : []).filter((a): a is string => typeof a === 'string' && a.trim() !== '')
/** A janela entre o `documentacao-feita` e o `documentacao-da-verdade` do mesmo trabalho (na rodada 4: 9 s). */
const JANELA_DA_VERDADE_MS = 120_000
/** Os arquivos batem, ou um evento vem logo ao lado do outro (os dois são da mesma atividade: o histórico já vem separado por slug). */
function mesmosArquivosOuPerto(arquivos: readonly string[], em: string | undefined, v: { arquivos: readonly string[]; em: string | undefined }): boolean {
  if (arquivos.some((a) => v.arquivos.includes(a))) return true
  const a = em ? Date.parse(em) : NaN
  const b = v.em ? Date.parse(v.em) : NaN
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= JANELA_DA_VERDADE_MS
}

/** Atalho: normaliza uma lista inteira de eventos. */
export function linhasDe(eventos: EventoCru[], nomes: Map<number, string> = new Map()): readonly Linha[] {
  const n = new Normalizador(nomes)
  for (const e of eventos) n.empurrar(e)
  return n.linhas
}

/**
 * Duração, custo e resultado do teste por fase, tirados das linhas. 08/11 (6.4 da REIN): o tempo e o custo SOMAM todas as voltas do dev
 * (tentativas e a continuação depois de uma dúvida) — a DEV 3 mostrava 3 min, a última tentativa, e levou 19. O teste é o da última.
 * 16/11 (rodada 9 da REIN): o `ms` da linha `fase-fim` já é o relógio desde o INÍCIO DA TENTATIVA (a retomada depois de uma dúvida não reinicia a
 * conta, ver `iniciosDasFases`), então somá-lo de novo contava o primeiro trecho duas vezes (fase em sequência e paralela: 1719 s para 670 s na fase 5
 * da rodada 8). A regra é UMA: o tempo da fase é o relógio do início ao fim de cada tentativa, somadas as tentativas; dentro da tentativa vale o último `fase-fim`.
 */
export function medidasDasFases(linhas: readonly Linha[]): Record<string, MedidaFase> {
  const m: Record<string, MedidaFase> = {}
  /** O relógio das tentativas já fechadas, por fase; a tentativa em curso entra pelo último `fase-fim` dela. */
  const fechadas = new Map<string, number>()
  const soma = (a: number | null, b: number | null): number | null => (a === null && b === null ? null : (a ?? 0) + (b ?? 0))
  for (const l of linhas) {
    const k = `${l.fase}`
    if (l.tipo === 'fase-inicio') {
      const antes = m[k]
      // Tentativa nova (não a retomada de uma dúvida): o que a anterior marcou fica como base; a retomada segue na mesma conta.
      if (antes && l.retomada !== true) fechadas.set(k, antes.ms ?? 0)
      m[k] = { inicio: antes?.inicio ?? l.em, ms: antes?.ms ?? null, custoUsd: antes?.custoUsd ?? null, codigo: null, tentativa: l.tentativa, voltas: antes?.voltas ?? 0, ...(antes?.fim ? { fim: antes.fim } : {}) }
    }
    if (l.tipo === 'fase-fim' && m[k]) {
      const x = m[k]!
      Object.assign(x, { fim: l.em, ms: l.ms === null ? x.ms : (fechadas.get(k) ?? 0) + l.ms, custoUsd: soma(x.custoUsd, l.custoUsd), codigo: l.codigo, voltas: (x.voltas ?? 0) + 1 })
    }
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
/** Os anexos do evento `texto` do Jean, só os de forma conhecida. */
export function anexosDe(a: unknown): AnexoDaFala[] {
  if (!Array.isArray(a)) return []
  return a.flatMap((x): AnexoDaFala[] => {
    if (!x || typeof x !== 'object') return []
    const o = x as Record<string, unknown>
    if (typeof o.arquivo !== 'string' || !o.arquivo) return []
    return [{ nome: typeof o.nome === 'string' && o.nome ? o.nome : o.arquivo, tipo: typeof o.tipo === 'string' ? o.tipo : 'application/octet-stream', tamanho: typeof o.tamanho === 'number' ? o.tamanho : 0, arquivo: o.arquivo }]
  })
}

/** A etiqueta de contexto do evento `texto` do Jean (§11 R2), só nas formas que a web conhece; `null` sem ela ou torta. */
export function contextoDe(c: unknown): ContextoDaConversa | null {
  if (!c || typeof c !== 'object') return null
  const o = c as Record<string, unknown>
  if (o.tela === 'home') return { tela: 'home' }
  if (o.tela === 'projeto' && typeof o.apelido === 'string' && o.apelido) return { tela: 'projeto', apelido: o.apelido }
  if (o.tela === 'atividade' && typeof o.slug === 'string' && o.slug) return { tela: 'atividade', slug: o.slug }
  return null
}

function atorDoEvento(e: EventoCru): Ator | null {
  const a = e.ator
  if (a === 'arquiteta' || a === 'executor' || a === 'revisor' || a === 'jean' || a === 'po' || a === 'techlead' || a === 'qa' || a === 'claude') return a
  if (a === 'dev') return 'executor'
  if (a === 'observador') return 'revisor'
  return null
}

/** O ator do evento quando é um dos que conduzem (E2: o `claude` da Conversa também); `null` para o dev, o revisor e o Jean. */
function condutorDoEvento(e: EventoCru): Condutor | null {
  const a = atorDoEvento(e)
  return ehCondutor(a) ? a : null
}

/**
 * O custo de um `uso`: o que a ponte da Arquiteta já calculou (`custoEstimadoUsd`) ou, na Conversa (E2), a estimativa pelos
 * tokens e pelo modelo do evento. `null` sem nenhum dos dois.
 */
export function custoDoUso(e: EventoCru): number | null {
  if (typeof e.custoEstimadoUsd === 'number' && Number.isFinite(e.custoEstimadoUsd)) return e.custoEstimadoUsd
  if (typeof e.entrada !== 'number' && typeof e.saida !== 'number') return null
  return estimarCustoUsd(typeof e.modelo === 'string' ? e.modelo : null, { entrada: inteiro(e.entrada), saida: inteiro(e.saida), cacheEscrita: inteiro(e.cacheEscrita), cacheLeitura: inteiro(e.cacheLeitura) })
}

const acaoDaPermissao = (v: unknown): AcaoDaPermissao | null => (v === 'liberar' || v === 'liberar-com-copia' || v === 'estacionar' ? v : null)
const porDaPermissao = (v: unknown): PorDaPermissao | null => (v === 'piso' || v === 'regra' || v === 'lembrado' || v === 'cartao' ? v : null)

/**
 * Marco ou mecânico (2026-10-22). A Frequência mostra os MARCOS — o que a
 * Arquiteta diz, perguntas e respostas, gates, fases, reviews, a conclusão — e
 * guarda o mecânico em "detalhes": as ferramentas (leituras, comandos) e a
 * narração solta de executor e revisor, que é o trabalho acontecendo, não uma
 * decisão. Classificação fixa, sem modelo no meio: é a parte da tela que
 * precisa ser confiável.
 */
/** O alvo do ok como a tela o escreve: "SPEC e plano" quando foi um ok só para os dois (atividade sem PO); senão o alvo. */
export const alvoLegivel = (l: { alvo: AlvoDoGate; specJunto?: true }): string => (l.specJunto ? 'SPEC e plano' : l.alvo)

export function ehMecanica(l: Linha): boolean {
  // E2: o fim do turno é a conta (custo, duração), não uma decisão: fica nos detalhes. A permissão fica à vista: foi o Jean quem decidiu.
  if (l.tipo === 'ferramentas' || l.tipo === 'mecanica' || l.tipo === 'turno-fim') return true
  // G.29: a fala solta de quem conduz (Arquiteta, PO, techlead, QA) é decisão e fica à vista; a do dev e a do revisor é o trabalho acontecendo.
  return l.tipo === 'fala' && (l.ator === 'executor' || l.ator === 'revisor') && !l.marco
}
