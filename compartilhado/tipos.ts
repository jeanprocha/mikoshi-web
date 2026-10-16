// Os tipos que o servidor entrega e o front lê. Só tipos, sem código: o
// navegador importa daqui sem puxar nada de Node.

export type EstadoAtividade = 'registrada' | 'spec' | 'aguardando-ok' | 'executando' | 'concluida' | 'cancelada'
export type EstadoFase = 'pendente' | 'em-curso' | 'ok'

export type Fase = {
  numero: number
  nome: string
  instrucao?: string
  teste?: string
  depende?: number[]
  atende?: string[]
  estado: EstadoFase
  tentativa?: number
  modelo?: string
  evidencia?: string
  emCursoDesde?: string
  concluidaEm?: string
  origem?: string
  acrescentadaEm?: string
  [campo: string]: unknown
}

export type Atividade = {
  apelido: string
  slug: string
  titulo: string
  objetivo?: string
  estado: EstadoAtividade
  fases: Fase[]
  criadaEm: string
  concluidaEm?: string
  criterios?: { id: string; texto: string }[]
  custoFasesUsd?: number
  custoConducaoUsd?: number
  custoTotalUsd?: number
  [campo: string]: unknown
}

/** O `.pergunta.json` que a ponte grava (`ponte/ponte-arquiteta.mjs#perguntar`). */
export type Pergunta = {
  id: string
  tipo: 'gate-plano' | 'pergunta' | string
  texto: string
  frase?: string
  /** Na ponte da v1, `{ rotulo, porque }`; texto puro de um bundle antigo também vale. Ler com `opcoesDe`. */
  opcoes?: (string | { rotulo: string; porque?: string })[]
  recomendacao?: string
  fases?: unknown[]
  decisoes?: unknown[]
  em?: string
}

export type Local = 'atividades' | 'backlog'

export type Resumo = {
  slug: string
  apelido: string
  titulo: string
  estado: EstadoAtividade
  local: Local
  criadaEm: string
  concluidaEm: string | null
  fases: { total: number; ok: number; emCurso: number; acrescentadas: number }
  criterios: number
  custo: { fasesUsd: number; conducaoUsd: number; totalUsd: number }
  perguntaAberta: { id: string; tipo: string } | null
}

export type Detalhe = { resumo: Resumo; atividade: Atividade; pergunta: Pergunta | null; modificadoEm: number }

export type TipoDocumento = 'markdown' | 'diff' | 'json' | 'jsonl' | 'texto'

export type Documento = {
  caminho: string
  tipo: TipoDocumento
  bytes: number
  modificadoEm: number
  /** Número da fase quando o arquivo é `fases/fase-N.diff` ou `fases/review-N.md`. */
  fase: number | null
}

export type Conteudo = Documento & { conteudo: string; cortado: boolean }
