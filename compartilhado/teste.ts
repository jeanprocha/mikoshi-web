// O modo teste (G30, docs/G30-MODO-TESTE.md no repositório da Mikoshi): uma atividade que roda a referência sem o Jean,
// respondida por um dublê, e que ao fim mede em vez de pedir o merge. Aqui moram só os tipos e as regras que a tela e o
// servidor dividem — as etapas, o selo, a leitura segura do `teste` do atividade.json. Quem grava o `teste` na atividade
// é a plataforma (a ponte); a web grava só o pedido (`teste` dentro do `pedido.json`) e lê o resto.
//
// Sem Node e sem DOM: roda no servidor, no navegador e nos testes.

/** De onde a rodada parte: do início, ou de um instantâneo gravado por uma rodada anterior (só a CLI sabe restaurar). */
export const ETAPAS_DESDE = ['inicio', 'spec-aprovada', 'plano-aprovado', 'execucao-fechada', 'qa-aprovada'] as const
export type EtapaDesde = (typeof ETAPAS_DESDE)[number]

/** Onde a rodada para: o dublê não responde o cartão dessa etapa, e a ponte mede e fecha. */
export const ETAPAS_ATE = ['spec', 'plano', 'execucao', 'qa', 'fechamento', 'merge'] as const
export type EtapaAte = (typeof ETAPAS_ATE)[number]

export const ROTULO_DESDE: Record<EtapaDesde, string> = {
  inicio: 'início',
  'spec-aprovada': 'SPEC aprovada',
  'plano-aprovado': 'plano aprovado',
  'execucao-fechada': 'execução fechada',
  'qa-aprovada': 'QA aprovada'
}
export const ROTULO_ATE: Record<EtapaAte, string> = {
  spec: 'SPEC',
  plano: 'plano',
  execucao: 'execução',
  qa: 'QA',
  fechamento: 'fechamento',
  merge: 'merge (sem fazê-lo)'
}

/** O ritmo do dublê por cartão (decisão do Jean, 28/10): 20 s, para a Frequência mostrar o cartão antes da resposta. */
export const RITMO_PADRAO_MS = 20_000
export const RITMO_MAXIMO_MS = 600_000

/**
 * A etapa mais cedo em que uma rodada que parte de `desde` pode parar: partir da SPEC aprovada e parar na SPEC não
 * faria nada. A tela só oferece as etapas que cabem, e o servidor recusa o resto.
 */
export function ateMinimoDe(desde: EtapaDesde): EtapaAte {
  switch (desde) {
    case 'inicio':
      return 'spec'
    case 'spec-aprovada':
      return 'plano'
    case 'plano-aprovado':
      return 'execucao'
    case 'execucao-fechada':
      return 'qa'
    case 'qa-aprovada':
      return 'fechamento'
  }
}

export const etapasCompativeis = (desde: EtapaDesde, ate: EtapaAte) => ETAPAS_ATE.indexOf(ate) >= ETAPAS_ATE.indexOf(ateMinimoDe(desde))

/**
 * O dublê mora na ponte e só responde os cartões que a PONTE abre. O cartão que o vigia abre ao desistir de relançar uma
 * sessão (id `vigia-<timestamp>`) é da plataforma e fica parado até o Jean responder (avaliação de 15/11, defeito 3).
 */
export const cartaoDoVigia = (perguntaId: string): boolean => perguntaId.startsWith('vigia-')

/** O que a web grava no `pedido.json` (campo `teste`) ao abrir uma atividade como rodada de teste. */
export type PedidoDeTeste = { referencia: string; desde: EtapaDesde; ate: EtapaAte; ritmoDoDubleMs: number }

/**
 * A marca de teste do `atividade.json`, já lida (`testeDe`). `rodada` e `regua` só existem depois que a ponte assume a
 * atividade; `paradoEm` e `semMerge`, quando ela fecha a rodada (`merge: "nao-feito-teste"`).
 */
export type TesteDaAtividade = {
  referencia: string
  rodada: number | null
  desde: EtapaDesde
  ate: EtapaAte
  ritmoDoDubleMs: number | null
  /** A pasta da régua desta rodada (`~/regua/<referencia>/rodada-N`), como a ponte a gravou. */
  regua: string | null
  paradoEm: string | null
  /** A rodada acabou sem merge (`atividade.json.merge === "nao-feito-teste"`): a ficha diz "rodada de teste: sem merge". */
  semMerge: boolean
}

export const REFERENCIA_VALIDA = /^[a-z0-9][a-z0-9._-]{0,79}$/i

const objeto = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/**
 * O `teste` do `atividade.json`. `null` sem referência válida: sem ela não é rodada de teste (ou o arquivo veio torto), e a
 * atividade segue como atividade comum. Etapa fora das listas cai no padrão (início e merge), que é o que a rodada inteira é.
 * `merge`: o campo `merge` do mesmo arquivo — `"nao-feito-teste"` marca a rodada como fechada sem merge.
 */
export function testeDe(cru: unknown, merge?: unknown): TesteDaAtividade | null {
  const t = objeto(cru)
  if (!t) return null
  const referencia = texto(t.referencia)
  if (!REFERENCIA_VALIDA.test(referencia)) return null
  const desde = ETAPAS_DESDE.find((e) => e === t.desde) ?? 'inicio'
  const ate = ETAPAS_ATE.find((e) => e === t.ate) ?? 'merge'
  return {
    referencia,
    rodada: typeof t.rodada === 'number' && Number.isInteger(t.rodada) && t.rodada > 0 ? t.rodada : null,
    desde,
    ate,
    ritmoDoDubleMs: typeof t.ritmoDoDubleMs === 'number' && Number.isFinite(t.ritmoDoDubleMs) && t.ritmoDoDubleMs >= 0 ? t.ritmoDoDubleMs : null,
    regua: texto(t.regua) || null,
    paradoEm: texto(t.paradoEm) || null,
    semMerge: merge === 'nao-feito-teste'
  }
}

/** O selo da ficha, da lista e do cabeçalho: "TESTE · rodada 2 · até merge". */
export const seloDoTeste = (t: Pick<TesteDaAtividade, 'rodada' | 'ate'>) => `TESTE${t.rodada !== null ? ` · rodada ${t.rodada}` : ''} · até ${t.ate}`

/**
 * Valida o `teste` do corpo da abertura (a escolha do Jean na tela). A existência da referência no disco é conferida pelo
 * servidor; aqui só a forma. Etapa que falta cai no padrão; etapa que existe e é inválida, ou que não cabe, é recusa.
 */
export function pedidoDeTesteDe(cru: unknown): { ok: true; teste: PedidoDeTeste } | { ok: false; mensagem: string } {
  const t = objeto(cru)
  if (!t) return { ok: false, mensagem: 'O pedido de teste veio torto.' }
  const referencia = texto(t.referencia)
  if (!REFERENCIA_VALIDA.test(referencia)) return { ok: false, mensagem: 'Escolha a referência da rodada de teste.' }
  const desde = t.desde === undefined ? 'inicio' : ETAPAS_DESDE.find((e) => e === t.desde)
  if (!desde) return { ok: false, mensagem: 'A etapa de partida do teste não existe.' }
  const ate = t.ate === undefined ? 'merge' : ETAPAS_ATE.find((e) => e === t.ate)
  if (!ate) return { ok: false, mensagem: 'A etapa de parada do teste não existe.' }
  if (!etapasCompativeis(desde, ate)) return { ok: false, mensagem: `Partindo de ${ROTULO_DESDE[desde]}, o teste não pode parar antes de ${ROTULO_ATE[ateMinimoDe(desde)]}.` }
  const ritmo = t.ritmoDoDubleMs === undefined ? RITMO_PADRAO_MS : t.ritmoDoDubleMs
  if (typeof ritmo !== 'number' || !Number.isFinite(ritmo) || ritmo < 0 || ritmo > RITMO_MAXIMO_MS) return { ok: false, mensagem: `O ritmo do dublê vai de 0 a ${RITMO_MAXIMO_MS / 1000} segundos.` }
  return { ok: true, teste: { referencia, desde, ate, ritmoDoDubleMs: Math.round(ritmo) } }
}

// ------------------------------------------------------------------ a referência (o que a pasta de referências lista)

/** Uma referência disponível: a pasta `<referencias>/<id>/` com o `pedido.md` e, se houver, o `gabarito.json`. */
export type Referencia = {
  id: string
  /** O texto do `pedido.md`, que a rodada envia como pedido. */
  pedido: string
  /** Quantas conferências o `gabarito.json` tem; `null` sem gabarito (a rodada roda, mas não há placar). */
  conferencias: number | null
}

// ------------------------------------------------------------------ a régua (o que a pasta da régua lista)

/** O que o juiz de trajetória deu a uma rodada (`juiz.json`): a média das notas por agente quando há, senão a das dimensões. */
export type JuizDaRodada = {
  nota: number | null
  /** Nota por agente (po, arquiteta, techlead, qa, fechamento), `null` para o que o juiz rejeitou. */
  agentes: Record<string, number | null>
  naoCumpridos: string[]
  resumo: string
}

export type ConferenciaDoGabarito = { id: string; ok: boolean; veio: string; texto: string }

/** As medidas de uma rodada que a tabela da régua compara, tiradas do `medicao.json` (a saída `--json` do medir). */
export type MedidasDaRodada = {
  duracaoSemEsperaMs: number | null
  custoUsd: number | null
  conducaoPct: number | null
  cartoes: number | null
  observacoes: number | null
  observacoesPorMomento: Record<string, number>
  fases: number | null
  fasesAcrescentadas: number | null
  tentativas: number | null
  qaRodadas: number | null
  qaProvados: number | null
  qaTotal: number | null
  /** Reviews finais; os de fase (parciais) vão à parte, porque são o mecânico e não o fechamento. */
  reviews: number | null
  reviewsParciais: number | null
  placar: { ok: number; total: number } | null
  conferencias: ConferenciaDoGabarito[]
}

export type RodadaDaRegua = {
  n: number
  /** Quando a medição foi gravada (mtime do `medicao.json`); `null` enquanto a rodada ainda não tem o arquivo. */
  em: string | null
  medidas: MedidasDaRodada | null
  juiz: JuizDaRodada | null
  /** Os documentos da rodada que o leitor abre: `MEDICAO.md` e `JUIZ.md`, os que existem. */
  documentos: ('MEDICAO.md' | 'JUIZ.md')[]
  /** Os instantâneos gravados (nomes das pastas em `instantaneos/`), de onde as rodadas de etapa partem. */
  instantaneos: string[]
}

export type ReguaDaReferencia = {
  referencia: string
  /** O `REGUA.md` (a tabela, uma linha por rodada), como a ponte o escreve; `null` sem ele. */
  reguaMd: string | null
  rodadas: RodadaDaRegua[]
}

/** A lista da página Régua: uma linha por referência que já tem rodada. */
export type ResumoDaRegua = { referencia: string; rodadas: number; ultima: RodadaDaRegua | null }
