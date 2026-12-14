// A Linha de passos (31/10, §11 R5 de docs/CONVERSA-NA-WEB.md): a coluna direita da tela da atividade, no lugar da
// Frequência e da Rota. Uma linha por PERNA (quem conduz: PO, Arquiteta no plano, techlead, QA…) e uma por FASE (o dev
// executando, dentro da perna do techlead), em ordem de hora; as fases do plano que ainda não começaram vêm no fim,
// pendentes. Cada linha diz o número, o nome, quem trabalha, o estado, a última ação, o tempo e o custo; aberta, mostra as
// linhas da Frequência daquele trecho. Sem Node e sem DOM: a tela desenha, os testes conferem.
//
// Como as linhas da Frequência caem nos passos: a linha `fase-inicio` abre (ou reabre, na tentativa seguinte) o passo da
// fase; depois, toda linha que diz a fase (`fase: n`) vai ao passo dela, e o que não diz fase fica com a perna — a fala do
// techlead decidindo o teste, a triagem, a verificação do projeto quando ela não traz o número.

import { alvoLegivel, FRASE_DO_PRAZO, opcaoDoPrazo, type Ator, type ItemDeFerramenta, type Linha, type MedidaFase } from './linhas.ts'
import { descricaoDaLinha, duracaoDaPerna, nomeDaPerna, pernasDe } from './pernas.ts'
import { horaDaPonteParaInstante } from './horaDaPonte.ts'
import { estaDispensada, resumoDaDispensa } from './dispensa.ts'
import type { Fase } from './tipos.ts'

/** `dispensada` (16/11): a triagem dispensou a fase; ela não rodou. A ponte a grava `ok`, então só `fase.dispensada` a distingue de uma feita. */
export type EstadoDoPasso = 'feito' | 'curso' | 'pendente' | 'dispensada'

export type Passo = {
  id: string
  /** O número da fase; `null` numa perna (quem conduz). */
  numero: number | null
  nome: string
  /** Quem trabalha no passo: o condutor da perna, ou o dev (`executor`) numa fase. */
  ator: Ator
  /** O momento da perna da Arquiteta (plano, triagem, revisao, fechamento); `null` nas outras e nas fases. */
  momento: string | null
  tentativa: number
  estado: EstadoDoPasso
  inicio: string | null
  fim: string | null
  /** 08/11: na perna do techlead, o tempo dos devs que rodaram dentro dela (já somado no `ms` da perna). */
  msDosDevs?: number
  /** A duração: a da perna (correndo, se em curso) ou a medida da fase (`fase-fim`). */
  ms: number | null
  custoUsd: number | null
  /** O que aconteceu por último neste passo, numa frase curta; pendente, o que a fase promete. */
  ultima: string
  linhas: Linha[]
  /** A fase do plano (`atividade.json`), quando é uma fase conhecida dele. */
  fase: Fase | null
  /** O código do teste da fase (`0` passou), quando houve. */
  codigo: number | null
}

const temFase = (l: Linha): number | null => ('fase' in l && typeof l.fase === 'number' ? l.fase : null)

/** As linhas da Frequência e as fases do plano viram a lista de passos; `agora` faz correr o relógio do que está em curso. */
export function passosDe(linhas: readonly Linha[], fases: readonly Fase[], medidas: Record<string, MedidaFase>, agora: number | null): Passo[] {
  const passos: Passo[] = []
  const porFase = new Map<number, Passo>()
  const planoDe = (n: number) => fases.find((f) => f.numero === n) ?? null

  const passoDaFase = (n: number, l: Linha): Passo => {
    const existente = porFase.get(n)
    if (existente) return existente
    const plano = planoDe(n)
    const p: Passo = { id: `fase-${n}`, numero: n, nome: l.tipo === 'fase-inicio' ? l.nome : (plano?.nome ?? `Fase ${n}`), ator: 'executor', momento: null, tentativa: l.tipo === 'fase-inicio' ? l.tentativa : (medidas[String(n)]?.tentativa ?? plano?.tentativa ?? 1), estado: 'curso', inicio: l.em ?? null, fim: null, ms: null, custoUsd: null, ultima: '', linhas: [], fase: plano, codigo: null }
    porFase.set(n, p)
    passos.push(p)
    return p
  }

  for (const perna of pernasDe(linhas)) {
    const emCurso = perna.fim === null
    const p: Passo = { id: `perna-${perna.abertura?.seq ?? 'unica'}`, numero: null, nome: nomeDaPerna(perna), ator: perna.papel, momento: perna.momento, tentativa: 1, estado: emCurso ? 'curso' : 'feito', inicio: perna.inicio ?? null, fim: perna.fim, ms: duracaoDaPerna(perna, emCurso ? agora : null), custoUsd: perna.custoUsd, ultima: '', linhas: [], fase: null, codigo: null }
    passos.push(p)
    // 08/11 (6.4 da REIN): a perna do techlead CONTÉM os devs que ela rodou; a tela mostra os dois tempos separados ("9 min + 26 min dos devs").
    const dosDevs = perna.linhas.reduce((s, l) => s + (l.tipo === 'fase-fim' && typeof l.ms === 'number' ? l.ms : 0), 0)
    if (dosDevs > 0) p.msDosDevs = dosDevs
    for (const l of perna.linhas) {
      const n = l.tipo === 'fase-inicio' || l.tipo === 'fase-fim' ? l.fase : temFase(l)
      if (l.tipo === 'fase-inicio') {
        const f = passoDaFase(n!, l)
        // A tentativa seguinte reabre o passo: o nome e a tentativa são os da última.
        f.tentativa = l.tentativa
        f.nome = l.nome
        if (!f.inicio) f.inicio = l.em ?? null
        f.linhas.push(l)
        continue
      }
      if (n !== null && (porFase.has(n) || l.tipo === 'fase-fim')) {
        passoDaFase(n, l).linhas.push(l)
        continue
      }
      p.linhas.push(l)
    }
    // A conclusão da atividade fecha a perna; a perna fechada por outra começa já fechada.
    p.ultima = p.linhas.length ? descricaoDaLinha(p.linhas[p.linhas.length - 1]!) : emCurso ? 'acabou de receber a bola' : 'nada registrado nesta perna'
  }

  for (const f of porFase.values()) {
    const m = medidas[String(f.numero)]
    const plano = f.fase
    const fim = f.linhas.some((l) => l.tipo === 'fase-fim')
    f.estado = estaDispensada(plano) ? 'dispensada' : plano?.estado === 'ok' ? 'feito' : plano?.estado === 'em-curso' ? 'curso' : plano?.estado === 'pendente' ? 'curso' : fim ? 'feito' : 'curso'
    f.fim = m?.fim ?? (fim ? (f.linhas.findLast((l) => l.tipo === 'fase-fim')?.em ?? null) : null)
    f.ms = m?.ms ?? (f.inicio && f.fim ? Date.parse(f.fim) - Date.parse(f.inicio) : f.inicio && f.estado === 'curso' && agora !== null ? agora - Date.parse(f.inicio) : null)
    f.custoUsd = m?.custoUsd ?? null
    f.codigo = m?.codigo ?? null
    // A dispensada não tem tempo nem custo para mostrar: zero seria enganoso, e o que houve antes da dispensa não é "entrega".
    if (f.estado === 'dispensada') {
      f.ms = null
      f.custoUsd = null
      f.codigo = null
      f.ultima = resumoDaDispensa(plano)
      continue
    }
    f.ultima = f.linhas.length ? descricaoDaLinha(f.linhas[f.linhas.length - 1]!) : 'começou'
  }

  // 03/11 (pedido do Jean): atividade sem PO tem um ok só, para SPEC e plano. A perna da SPEC não tem gate próprio e terminava
  // em "observar_projeto", como se a SPEC tivesse passado sem ok: ela passa a dizer que foi (ou vai) no ok do plano.
  const okJunto = linhas.find((l) => l.tipo === 'gate' && l.specJunto)
  const pedidoJunto = linhas.some((l) => l.tipo === 'pergunta' && l.specJunto)
  if (okJunto || pedidoJunto)
    for (const p of passos)
      if (p.ator === 'po' && p.numero === null && p.estado === 'feito' && !p.linhas.some((l) => l.tipo === 'gate'))
        p.ultima = okJunto?.tipo === 'gate' ? (okJunto.aprovado ? 'SPEC aprovada junto com o plano (um ok só)' : 'SPEC devolvida junto com o plano (um ok só)') : 'SPEC vai no ok do plano (um ok só)'

  // 08/11 (6.4 da REIN): a fase de AMBIENTE não tem dev (nem fase-inicio/fase-fim): ela entrava no fim da lista com "—", embora
  // tivesse rodado antes da QA. Com a hora em que começou (ou fechou), ela entra no lugar dela, com a duração quando há as duas.
  for (const f of fases) {
    if (porFase.has(f.numero) || f.tipo !== 'ambiente') continue
    const fim = f.estado === 'ok' ? horaIsoDaFase(f.concluidaEmIso, f.concluidaEm, null) : null
    const inicio = horaIsoDaFase(f.emCursoDesde, f.emCursoDesde, fim ?? (agora !== null ? new Date(agora).toISOString() : null)) ?? fim
    if (!inicio) continue
    const ms = fim ? Date.parse(fim) - Date.parse(inicio) : f.estado === 'em-curso' && agora !== null ? agora - Date.parse(inicio) : null
    const p: Passo = { id: `fase-${f.numero}`, numero: f.numero, nome: f.nome, ator: 'executor', momento: null, tentativa: f.tentativa ?? 1, estado: estaDispensada(f) ? 'dispensada' : f.estado === 'ok' ? 'feito' : 'curso', inicio, fim, ms: estaDispensada(f) ? null : ms !== null && ms >= 0 ? ms : null, custoUsd: null, ultima: estaDispensada(f) ? resumoDaDispensa(f) : f.estado === 'ok' ? 'feita no ambiente' : 'no ambiente', linhas: [], fase: f, codigo: null }
    porFase.set(f.numero, p)
    passos.push(p)
  }

  // Em ordem de hora: cada passo pela sua primeira linha (a perna pela abertura). Empate mantém a ordem em que nasceram.
  const t = (p: Passo) => (p.inicio ? Date.parse(p.inicio) : 0)
  const ordenados = passos.map((p, i) => [p, i] as const).sort((a, b) => t(a[0]) - t(b[0]) || a[1] - b[1]).map((x) => x[0])

  // As fases do plano que ainda não começaram, no fim, na ordem do plano.
  for (const f of [...fases].sort((a, b) => a.numero - b.numero)) {
    if (porFase.has(f.numero)) continue
    const dispensada = estaDispensada(f)
    ordenados.push({ id: `fase-${f.numero}`, numero: f.numero, nome: f.nome, ator: 'executor', momento: null, tentativa: f.tentativa ?? 1, estado: dispensada ? 'dispensada' : f.estado === 'ok' ? 'feito' : f.estado === 'em-curso' ? 'curso' : 'pendente', inicio: dispensada ? null : (f.emCursoDesde ?? null), fim: dispensada ? null : (f.concluidaEm ?? null), ms: null, custoUsd: null, ultima: dispensada ? resumoDaDispensa(f) : f.estado === 'ok' ? 'feita (sem registro na frequência)' : typeof f.comoProvar === 'string' && f.comoProvar.trim() ? `como provar: ${f.comoProvar.trim()}` : 'ainda não começou', linhas: [], fase: f, codigo: null })
  }
  return ordenados
}

/**
 * A hora de uma fase como ISO. O `atividade.json` grava `emCursoDesde`/`concluidaEm` só como "HH:MM" (UTC até 15/11 06:40Z, Brasília depois) e
 * `concluidaEmIso` inteiro: com "HH:MM", a data vem da referência (o fim da fase, ou agora), e passando dela é do dia anterior.
 */
export function horaIsoDaFase(iso: unknown, hhmm: unknown, referencia: string | null): string | null {
  if (typeof iso === 'string' && !Number.isNaN(Date.parse(iso)) && iso.includes('T')) return iso
  if (typeof hhmm !== 'string' || !/^\d{2}:\d{2}$/.test(hhmm) || !referencia) return null
  // 15/11: o fuso do HH:MM depende da data (UTC antes da implantação da ponte, Brasília depois): ver horaDaPonte.ts.
  return new Date(horaDaPonteParaInstante(hhmm.slice(0, 2), hhmm.slice(3, 5), Date.parse(referencia), 60_000)).toISOString()
}

/**
 * O resumo do cabeçalho da coluna: fases feitas de todas as do plano, o tempo dos devs (`ms`: as fases com dev, todas as voltas) e,
 * desde 08/11, a DURAÇÃO da atividade (`totalMs`: do primeiro passo ao último, ou até agora) — na 6.4 o cabeçalho dizia "55 min" e a
 * atividade levou 3h16; os 55 eram só os devs.
 */
export function resumoDosPassos(passos: readonly Passo[], agora: number | null = null): { fases: number; feitas: number; dispensadas: number; ms: number; totalMs: number | null; emCurso: Passo | null } {
  const fases = passos.filter((p) => p.numero !== null)
  const emCurso = [...passos].reverse().find((p) => p.estado === 'curso') ?? null
  const inicios = passos.map((p) => (p.inicio ? Date.parse(p.inicio) : NaN)).filter((x) => !Number.isNaN(x))
  const fins = passos.map((p) => (p.fim ? Date.parse(p.fim) : p.inicio && p.ms !== null ? Date.parse(p.inicio) + p.ms : NaN)).filter((x) => !Number.isNaN(x))
  const comeco = inicios.length ? Math.min(...inicios) : null
  const fim = emCurso && agora !== null ? agora : fins.length ? Math.max(...fins) : null
  const totalMs = comeco !== null && fim !== null && fim >= comeco ? fim - comeco : null
  return { fases: fases.length, feitas: fases.filter((p) => p.estado === 'feito').length, dispensadas: fases.filter((p) => p.estado === 'dispensada').length, ms: fases.filter((p) => p.fase?.tipo !== 'ambiente').reduce((s, p) => s + (p.ms ?? 0), 0), totalMs, emCurso }
}

// 01/11: a linha fechada começa pela etapa, no vocabulário do Jean (SPEC, PLAN, DEV 2, QA) — o ícone e o número sozinhos
// não diziam o que era aquele trecho. A perna do techlead é a etapa DEV que contém as fases.
const ETAPA_DO_PAPEL: Partial<Record<Ator, string>> = { po: 'SPEC', arquiteta: 'ARQUITETA', techlead: 'DEV', qa: 'QA', claude: 'CONVERSA' }
const ETAPA_DA_ARQUITETA: Record<string, string> = { plano: 'PLAN', triagem: 'TRIAGEM', revisao: 'REVIEW', fechamento: 'FECHAMENTO' }

/** "SPEC", "PLAN", "DEV 2", "TRIAGEM", "QA": a etapa do passo, a primeira coisa da linha fechada. */
export function etapaDoPasso(p: Pick<Passo, 'numero' | 'ator' | 'momento'>): string {
  if (p.numero !== null) return `DEV ${p.numero}`
  if (p.ator === 'arquiteta' && p.momento) return ETAPA_DA_ARQUITETA[p.momento] ?? p.momento.toUpperCase()
  return ETAPA_DO_PAPEL[p.ator] ?? p.ator.toUpperCase()
}

/** Um subitem do passo aberto: quem fez, o que fez numa frase e a hora. `item` é a ferramenta, quando o subitem é uma. */
export type Subitem = { id: string; quem: Ator | 'duble'; oque: string; em: string | undefined; linha: Linha; item: ItemDeFerramenta | null; fala: boolean; falha: boolean }

// `prazo` (14/12): quem seguiu a recomendação foi a Arquiteta, não o Jean.
const respondente = (por: string | null): Ator | 'duble' => (por === 'duble' ? 'duble' : por === 'chat' ? 'claude' : por === 'prazo' ? 'arquiteta' : 'jean')

function quemDaLinha(l: Linha): Ator | 'duble' {
  switch (l.tipo) {
    case 'gate':
    case 'resposta':
      return respondente(l.respondidoPor)
    case 'duble':
      return 'duble'
    case 'fase-inicio':
    case 'fase-fim':
      return 'executor'
    case 'review':
      return 'revisor'
    case 'conclusao':
    case 'rodada-de-teste':
      return 'arquiteta'
    default:
      return 'ator' in l ? l.ator : 'arquiteta'
  }
}

/** O que a linha diz, sem repetir quem (que já está na coluna ao lado); a fala vai inteira e a tela corta. */
function oqueDaLinha(l: Linha): string {
  if (l.tipo === 'fala') return l.texto.replace(/[*`_#>]/g, '').replace(/\s+/g, ' ').trim()
  if (l.tipo === 'gate') return `${l.aprovado ? 'aprovou' : 'devolveu'} (${alvoLegivel(l)})`
  // O prazo fechou o cartão: a coluna ao lado diz "Arquiteta", e o texto não pode dizer que alguém "respondeu".
  if (l.tipo === 'resposta' && l.respondidoPor === 'prazo') return `seguiu a recomendação por prazo, sem o Jean${opcaoDoPrazo(l.texto) ? `: ${opcaoDoPrazo(l.texto)}` : ''}`
  if (l.tipo === 'resposta') return `respondeu: ${l.texto.replace(/\s+/g, ' ').trim()}`
  return descricaoDaLinha(l)
}

/**
 * 01/11: o passo aberto é uma lista de subitens — agente · o que · hora —, um por fala, por ferramenta (cada uma do grupo
 * vira o seu) e por marco. A permissão que passou sozinha (regra, lembrança, piso) sai: era meia lista de "PERMITIDO · BASH"
 * repetindo a ferramenta logo abaixo. A que o Jean decidiu, a pedida e a negada ficam.
 */
export function subitensDoPasso(linhas: readonly Linha[]): Subitem[] {
  const out: Subitem[] = []
  for (const l of linhas) {
    if (l.tipo === 'agente') continue
    if (l.tipo === 'permissao' && l.estado === 'liberada' && l.por !== 'cartao') continue
    if (l.tipo === 'ferramentas') {
      l.itens.forEach((i, k) => out.push({ id: `${l.id}-${k}`, quem: l.ator, oque: `${i.nome}${i.alvo ? ` ${i.alvo}` : ''}`, em: i.em ?? l.em, linha: l, item: i, fala: false, falha: i.ok === false }))
      continue
    }
    const falha = (l.tipo === 'fase-fim' && l.codigo !== null && l.codigo !== 0) || (l.tipo === 'mecanica' && l.falha) || (l.tipo === 'permissao' && l.estado === 'negada')
    out.push({ id: l.id, quem: quemDaLinha(l), oque: oqueDaLinha(l), em: l.em, linha: l, item: null, fala: l.tipo === 'fala', falha })
  }
  return out
}

/**
 * 03/11 (pedido do Jean): o subitem só abre quando tem algo além do que a linha já mostra — a saída da ferramenta, o texto que a
 * linha corta, o comentário de um ok. Antes toda linha abria e, numa ferramenta, repetia o próprio título ("Bash sed …" de novo).
 */
export function temDetalhe(s: Subitem): boolean {
  if (s.item) return !!s.item.resumo?.trim()
  const l = s.linha
  switch (l.tipo) {
    // A fala mostra duas linhas; o resto do texto é o que abrir revela.
    case 'fala':
      return l.texto.length > 160 || l.texto.includes('\n')
    case 'mecanica':
    case 'resposta':
      return s.oque.length > 90
    case 'gate':
      return l.texto.trim() !== ''
    case 'fase-fim':
      return l.resumo.trim() !== ''
    case 'pergunta':
    case 'review':
    case 'conclusao':
      return true
    default:
      return false
  }
}

/** Uma linha da lista do passo: um subitem só, ou a sequência do mesmo agente que se abre de uma vez. */
export type GrupoDeSubitens = { id: string; quem: Subitem['quem']; itens: Subitem[] }

/** Fala e pergunta são o que o agente DISSE: ficam numa linha própria, nunca dentro de uma sequência de passos. */
const agrupavel = (s: Subitem) => !s.fala && s.linha.tipo !== 'pergunta'

/**
 * 03/11 (pedido do Jean): passos seguidos do mesmo agente (as ferramentas do revisor lendo um arquivo, uma atrás da outra) viram
 * uma linha só, "4 passos — …", que abre mostrando todos na ordem. Uma fala ou outro agente no meio corta a sequência.
 */
export function agruparSubitens(subs: readonly Subitem[]): GrupoDeSubitens[] {
  const out: GrupoDeSubitens[] = []
  for (const s of subs) {
    const ultimo = out[out.length - 1]
    if (ultimo && ultimo.quem === s.quem && agrupavel(s) && agrupavel(ultimo.itens[ultimo.itens.length - 1]!)) ultimo.itens.push(s)
    else out.push({ id: s.id, quem: s.quem, itens: [s] })
  }
  return out
}
