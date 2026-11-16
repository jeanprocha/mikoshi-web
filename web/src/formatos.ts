// Como a tela escreve tempo, dinheiro, estado e quem fala. Tudo em pt-BR.

import type { ContextoDaConversa, EstadoAtividade, Papel } from '../../compartilhado/tipos.ts'
import type { Ator } from '../../compartilhado/linhas.ts'

export const ESTADO: Record<EstadoAtividade, string> = {
  registrada: 'Registrada',
  recebida: 'Lendo o pedido',
  spec: 'Escrevendo a SPEC',
  // G.29: os estados que a divisão em agentes trouxe.
  plano: 'Planejando',
  'aguardando-ok': 'Esperando o seu ok',
  executando: 'Executando',
  qa: 'Em prova',
  revisao: 'Fechando',
  'aguardando-merge': 'Esperando o merge',
  concluida: 'Concluída',
  cancelada: 'Cancelada'
}
// G.29: PO, Techlead e QA são os agentes novos; o dev continua "Executor" na tela (o JSONL novo o chama de `dev`).
// 30/10: `claude` é a Conversa do projeto (docs/CONVERSA-NA-WEB.md) — Claude Code puro, não um papel da Mikoshi.
export const ATOR: Record<Ator, string> = { arquiteta: 'Arquiteta', executor: 'Executor', revisor: 'Revisor', jean: 'Jean', po: 'PO', techlead: 'Techlead', qa: 'QA', claude: 'Claude', documentador: 'Agente de documentação' }
/** O papel com a bola em frase ("a bola passou para o techlead"): com o artigo, que muda por agente. */
export const COM_ARTIGO: Record<Papel, string> = { po: 'a PO', arquiteta: 'a Arquiteta', techlead: 'o techlead', qa: 'a QA' }
/** "claude-sonnet-5" → "Sonnet". Modelo que não é da família conhecida aparece sem o prefixo. */
export function modeloCurto(modelo: string | null | undefined): string {
  if (!modelo) return ''
  const m = /(opus|sonnet|haiku)/i.exec(modelo)
  return m ? m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase() : modelo.replace(/^claude-/, '')
}
export const PROJETO: Record<string, string> = { laboratorio: 'Laboratório', demo: 'Demo', dkt: 'DKT', ctrle2: 'Ctrl-e', 'vps-teste': 'VPS teste' }
export const SIGLA: Record<string, string> = { laboratorio: 'LAB', demo: 'DEM', dkt: 'DKT', ctrle2: 'CTE', 'vps-teste': 'VPS' }
export const sigla = (apelido: string) => SIGLA[apelido] ?? apelido.slice(0, 3).toUpperCase()
/** Os nomes dados na tela (projetos criados pela home), lidos do registro. */
const NOMES = new Map<string, string>()
export function registrarNomes(projetos: { apelido: string; nome?: string }[]) {
  for (const p of projetos) if (p.nome) NOMES.set(p.apelido, p.nome)
}
export const projeto = (apelido: string) => NOMES.get(apelido) ?? PROJETO[apelido] ?? apelido

/** O arquivo de um anexo da conversa (`servidor/conversa.ts`, `GET /api/conversas/<chave>/anexos/<id>`). */
export const urlDoAnexo = (chave: string, arquivo: string) => `/api/conversas/${chave}/anexos/${arquivo}`

/** "12 KB", "1,4 MB": o tamanho de um anexo. */
export function tamanhoCurto(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

/** §11 R2: a etiqueta de contexto da conversa principal em duas palavras ("na home", "em REIN", "na atividade x"). */
export const rotuloDoContexto = (c: ContextoDaConversa): string => (c.tela === 'home' ? 'na home' : c.tela === 'projeto' ? `em ${projeto(c.apelido)}` : `na atividade ${c.slug}`)

const dois = (n: number) => String(n).padStart(2, '0')

export function hora(iso: string | undefined, segundos = true): string {
  if (!iso) return ''
  const d = new Date(iso)
  return `${dois(d.getHours())}:${dois(d.getMinutes())}${segundos ? ':' + dois(d.getSeconds()) : ''}`
}

export function dur(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—'
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min ${dois(s % 60)} s`
  return `${Math.floor(m / 60)} h ${dois(m % 60)} min`
}

/** 07:42, ou 1:07:42 passando de uma hora. */
export function relogio(ms: number | null | undefined): string {
  const s = Math.max(0, Math.floor((ms ?? 0) / 1000))
  const h = Math.floor(s / 3600)
  return `${h ? h + ':' : ''}${dois(Math.floor(s / 60) % 60)}:${dois(s % 60)}`
}

export const usd = (n: number | null | undefined) => (n == null ? '—' : 'US$ ' + n.toFixed(2).replace('.', ','))

export function data(iso: string | null | undefined): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '')
}

/**
 * "há 2 minutos", como o Claude Code escreve a hora de uma mensagem. Depois de um mês, a data. A hora exata vai no tooltip
 * (`dataExata`).
 */
export function haTempo(iso: string | undefined, agora: number): string {
  if (!iso) return ''
  const ms = agora - Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  if (ms < 45_000) return 'agora mesmo'
  const m = Math.max(1, Math.round(ms / 60_000))
  if (m < 60) return `há ${plural(m, 'minuto', 'minutos')}`
  const h = Math.round(m / 60)
  if (h < 24) return `há ${plural(h, 'hora', 'horas')}`
  const d = Math.round(h / 24)
  if (d < 31) return `há ${plural(d, 'dia', 'dias')}`
  return dataExata(iso).slice(0, 10)
}

/** "31/10/2026 às 01:20:09": a data e a hora exatas de uma mensagem. */
export function dataExata(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} às ${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}`
}

export function relativo(iso: string, agora: number): string {
  const ms = agora - Date.parse(iso)
  if (ms < 60_000) return 'agora'
  const m = Math.round(ms / 60_000)
  if (m < 60) return `há ${m} min`
  const h = Math.round(m / 60)
  if (h < 48) return `há ${h} h`
  return `há ${Math.round(h / 24)} dias`
}

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`
