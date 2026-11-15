// A hora "HH:MM" que a ponte da Mikoshi escreve nos documentos (cabeçalho "Plano (HH:MM)" do PLAN.md, "_HH:MM —" do
// historico.md, emCursoDesde/concluidaEm do atividade.json) vira instante aqui, num lugar só.

/**
 * 15/11 (regressão do commit 264fb5c da ponte): até a implantação, `horaAgora()` escrevia no fuso do processo, UTC na VPS;
 * dali em diante escreve em Brasília. Documento (ou hora) anterior a este instante é lido como UTC, para o histórico antigo
 * não deslocar 3 h. Implantação de 15/11, 06:40 UTC.
 */
export const IMPLANTACAO_HORA_BRASILIA = Date.parse('2026-11-15T06:40:00Z')

const FUSO = 'America/Sao_Paulo'
const FORMATO = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })

function partes(ms: number): { dia: string; deslocamentoMs: number } {
  const p: Record<string, string> = {}
  for (const x of FORMATO.formatToParts(new Date(ms))) p[x.type] = x.value
  const hora = p.hour === '24' ? '00' : p.hour!
  const comoUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +hora, +p.minute!, +p.second!)
  return { dia: `${p.year}-${p.month}-${p.day}`, deslocamentoMs: comoUtc - Math.floor(ms / 1000) * 1000 }
}

/** O dia (AAAA-MM-DD) de um instante, em Brasília. */
export function diaEmBrasilia(ms: number): string {
  return partes(ms).dia
}

/** O instante em que o relógio de Brasília marcou `hh:mm` no `dia`. O deslocamento vem do `Intl`, não fixo. */
export function brasiliaParaInstante(dia: string, hh: string, mm: string): number {
  const [a, m, d] = dia.split('-').map(Number)
  const comoUtc = Date.UTC(a!, m! - 1, d!, +hh, +mm)
  let r = comoUtc - partes(comoUtc).deslocamentoMs
  r = comoUtc - partes(r).deslocamentoMs // segunda passada: o deslocamento é o do instante final
  return r
}

const DIA = 86_400_000

/**
 * O instante de um "HH:MM" que a ponte escreveu num documento modificado (ou numa referência) em `referenciaMs`. A hora é do dia
 * da referência; a que passaria dela é do dia anterior (a atividade virou a meia-noite). `folgaMs` deixa passar um pouco da
 * referência (relógios de arquivos diferentes).
 *
 * Fuso: referência antes da implantação → UTC. Depois → Brasília, MAS uma hora que, lida como Brasília, cai antes da implantação
 * foi escrita antes dela (documento misto, cabeçalho velho num PLAN.md que ganhou versão nova): é UTC.
 */
export function horaDaPonteParaInstante(hh: string, mm: string, referenciaMs: number, folgaMs = 0): number {
  const comoUtc = () => {
    let t = Date.parse(`${new Date(referenciaMs).toISOString().slice(0, 10)}T${hh}:${mm}:00Z`)
    if (t > referenciaMs + folgaMs) t -= DIA
    return t
  }
  if (referenciaMs < IMPLANTACAO_HORA_BRASILIA) return comoUtc()
  let b = brasiliaParaInstante(diaEmBrasilia(referenciaMs), hh, mm)
  if (b > referenciaMs + folgaMs) b = brasiliaParaInstante(diaEmBrasilia(referenciaMs - DIA), hh, mm)
  return b <= IMPLANTACAO_HORA_BRASILIA ? comoUtc() : b
}
