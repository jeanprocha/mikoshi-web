// 03/11 (pedido do Jean): o uso do plano do Claude, como o painel "Limites de uso do plano" do Claude Code — quanto da janela
// semanal já foi e quando ela reinicia. A ponte grava `~/mikoshi-ponte/uso-do-plano.json` (ponte/uso-do-plano.mjs, pelo
// `/usage` estruturado do Agent SDK); aqui o arquivo vira as linhas do cartão. Puro: servidor, tela e testes.

export type Severidade = 'ok' | 'aviso' | 'critico'

/** Uma janela de limite: "Semanal · todos os modelos", 83%, reinicia quarta 10:00. `principal` é a que o anel mostra. */
export type JanelaDoPlano = { rotulo: string; percent: number; severidade: Severidade; reiniciaEm: string | null; principal: boolean }

export type UsoDoPlano = { em: string; plano: string | null; janelas: JanelaDoPlano[] }

const GRUPO: Record<string, string> = { weekly: 'Semanal', session: 'Sessão (5 h)', five_hour: 'Sessão (5 h)' }

const severidadeDe = (s: unknown, percent: number): Severidade =>
  s === 'critical' ? 'critico' : s === 'warning' ? 'aviso' : s === 'normal' || s === 'ok' ? 'ok' : percent >= 90 ? 'critico' : percent >= 75 ? 'aviso' : 'ok'

const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null)
const texto = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/** O arquivo que a ponte grava → as janelas do cartão. `null` sem arquivo, com erro, ou sem nenhuma janela. */
export function usoDoArquivo(cru: unknown): UsoDoPlano | null {
  if (!cru || typeof cru !== 'object') return null
  const a = cru as Record<string, unknown>
  if (typeof a.em !== 'string' || a.erro) return null
  const janelas: JanelaDoPlano[] = []
  if (Array.isArray(a.limites)) {
    // A lista `limits` do servidor da Anthropic já vem por modelo ("Fable"): é a fonte do painel do Claude Code.
    for (const l of a.limites as Record<string, unknown>[]) {
      const percent = numero(l?.percent)
      if (percent === null) continue
      const grupo = typeof l.group === 'string' ? (GRUPO[l.group] ?? l.group) : 'Janela'
      const modelo = (l.scope as { model?: { display_name?: unknown } } | null)?.model?.display_name
      janelas.push({ rotulo: `${grupo} · ${typeof modelo === 'string' && modelo ? modelo : 'todos os modelos'}`, percent, severidade: severidadeDe(l.severity, percent), reiniciaEm: texto(l.resets_at), principal: l.kind === 'weekly_all' })
    }
  } else {
    // Sem a lista (SDK mais antigo): as janelas fixas.
    for (const [chave, rotulo, principal] of [['semanal', 'Semanal · todos os modelos', true], ['cincoHoras', 'Sessão (5 h)', false]] as const) {
      const j = a[chave] as { utilization?: unknown; resets_at?: unknown } | null | undefined
      const percent = numero(j?.utilization)
      if (percent !== null) janelas.push({ rotulo, percent, severidade: severidadeDe(null, percent), reiniciaEm: texto(j?.resets_at), principal })
    }
  }
  if (!janelas.length) return null
  // Sem a janela "todos os modelos", o anel mostra a mais cheia.
  if (!janelas.some((j) => j.principal)) janelas.reduce((m, j) => (j.percent > m.percent ? j : m)).principal = true
  janelas.sort((x, y) => Number(y.principal) - Number(x.principal))
  return { em: a.em, plano: texto(a.plano), janelas }
}

/** "max" → "Max": o nome do plano como a tela escreve. */
export const rotuloDoPlano = (plano: string | null): string | null => (plano ? plano.charAt(0).toUpperCase() + plano.slice(1) : null)

/** "Reinicia qua., 10:00" no fuso dado (o do navegador, na tela). */
export function reinicioCurto(iso: string | null, fuso?: string): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const dia = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: fuso }).format(d)
  const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: fuso }).format(d)
  return `Reinicia ${dia}, ${hora}`
}
