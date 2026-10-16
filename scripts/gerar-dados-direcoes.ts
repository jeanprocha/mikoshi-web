// Gera docs/direcoes/dados.js: o retrato das fixtures que as três direções
// visuais da fase 2 usam. Passa pelos MESMOS módulos do servidor (lista,
// detalhe, documentos, histórico), então o que as direções mostram é o que a
// API vai entregar, e acrescenta a normalização do histórico em "linhas" de
// leitura humana (quem falou, qual fase, que marco), que o front React vai
// herdar depois.
//
// Uso: node scripts/gerar-dados-direcoes.ts

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { detalhe, listar, localizar } from '../servidor/atividades.ts'
import { lerDocumento, listarDocumentos } from '../servidor/documentos.ts'
import { type Evento, lerHistorico } from '../servidor/historico.ts'

const RAIZ = 'fixtures/raiz'
const ATIVIDADES = [
  'laboratorio-2026-10-16-tarefas-vencidas-simulada',
  'demo-2026-10-16-renomear-uma-tarefa',
  'laboratorio-2026-09-15-tarefas-vencidas-na-listagem',
  'laboratorio-2026-09-15-etiquetas-nas-tarefas-2',
  'laboratorio-2026-09-14-renomear-uma-tarefa',
  'dkt-2026-10-15-exemplo-registrado-sem-fases'
]

type Ator = 'arquiteta' | 'executor' | 'revisor' | 'jean' | 'sistema'
type Linha =
  | { tipo: 'fala'; seq: number; em?: string; ator: Ator; fase: number | null; texto: string; marco?: boolean }
  | { tipo: 'ferramentas'; seq: number; em?: string; ator: Ator; fase: number | null; itens: { nome: string; alvo: string }[] }
  | { tipo: 'fase-inicio'; seq: number; em?: string; fase: number; tentativa: number; nome: string }
  | { tipo: 'fase-fim'; seq: number; em?: string; fase: number; codigo: number | null; comando: string | null; ms: number | null; custoUsd: number | null; resumo: string }
  | { tipo: 'gate'; seq: number; em?: string; aprovado: boolean | null; texto: string; previa: boolean }
  | { tipo: 'pergunta'; seq: number; em?: string; id: string; texto: string; opcoes: string[]; recomendacao: string | null; gate: boolean }
  | { tipo: 'resposta'; seq: number; em?: string; texto: string; aprovado: boolean }
  | { tipo: 'review'; seq: number; em?: string; fase: number | null; final: boolean; sintese: boolean; achados: { bloqueia: number; corrige: number; nit: number } | null; ms: number | null }
  | { tipo: 'conclusao'; seq: number; em?: string; texto: string; custo: { fases: number; conducao: number; total: number } | null }

const curta = (s: unknown, n = 140) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

function alvoDe(nome: string, input: Record<string, unknown> | undefined): string {
  if (!input) return ''
  if (nome === 'Bash') return curta(input.command, 90)
  if (nome === 'Read' || nome === 'Edit' || nome === 'Write') return String(input.file_path ?? '').replace(/^\/home\/jean\/projetos\/[^/]+\//, '')
  if (typeof input.numero === 'number') return `fase ${input.numero}`
  return ''
}

/** O histórico cru vira linhas: quem falou, em que fase, e os marcos do método. */
function linhasDe(eventos: Evento[], nomesFase: Map<number, string>): Linha[] {
  const r: Linha[] = []
  let fase: number | null = null
  let ator: Ator = 'arquiteta'
  const tentativas = new Map<number, number>()
  let inicioFase: string | undefined
  let grupo: Extract<Linha, { tipo: 'ferramentas' }> | null = null
  let ultimoFim: Extract<Linha, { tipo: 'fase-fim' }> | null = null

  const fecharGrupo = () => (grupo = null)
  for (const e of eventos) {
    const nomeFerr = e.event === 'ferramenta-inicio' ? String(e.nome ?? '') : ''
    const daArquiteta = nomeFerr.startsWith('mcp__arquiteta__')
    const curto = nomeFerr.replace('mcp__arquiteta__', '')

    if (e.event === 'ferramenta-inicio' && daArquiteta) {
      fecharGrupo()
      const input = (e.input ?? {}) as Record<string, unknown>
      if (curto === 'executar_fase' && typeof input.numero === 'number') {
        fase = input.numero
        ator = 'executor'
        const t = (tentativas.get(fase) ?? 0) + 1
        tentativas.set(fase, t)
        inicioFase = e.em
        r.push({ tipo: 'fase-inicio', seq: e.seq, em: e.em, fase, tentativa: t, nome: nomesFase.get(fase) ?? `Fase ${fase}` })
      } else if (curto === 'revisar_mudanca') {
        ator = 'revisor'
      } else {
        ator = 'arquiteta'
      }
      continue
    }
    if (e.event === 'ferramenta-inicio') {
      // Fora de uma fase e de um review final, quem usa ferramenta de verdade é o
      // revisor de fundo (parcial da fase anterior): a Arquiteta só tem as dela.
      const quem: Ator = ator === "arquiteta" ? "revisor" : ator
      const item = { nome: nomeFerr, alvo: alvoDe(nomeFerr, e.input as Record<string, unknown>) }
      if (grupo && grupo.ator === quem && grupo.fase === fase) grupo.itens.push(item)
      else {
        grupo = { tipo: 'ferramentas', seq: e.seq, em: e.em, ator: quem, fase, itens: [item] }
        r.push(grupo)
      }
      continue
    }
    if (e.event === 'texto') {
      fecharGrupo()
      const tipo = e.tipo as string | undefined
      const quem: Ator = tipo ? 'arquiteta' : ator === 'arquiteta' ? 'revisor' : ator
      const texto = String(e.texto ?? '').trim()
      if (texto) r.push({ tipo: 'fala', seq: e.seq, em: e.em, ator: quem, fase, texto, marco: tipo === 'marco' || tipo === 'achado' })
      continue
    }
    if (e.event === 'fase-fim') {
      fecharGrupo()
      if (ator !== 'executor' || fase === null) continue
      const ms = inicioFase && e.em ? Date.parse(e.em) - Date.parse(inicioFase) : null
      ultimoFim = { tipo: 'fase-fim', seq: e.seq, em: e.em, fase, codigo: null, comando: null, ms, custoUsd: typeof e.custoUsd === 'number' ? e.custoUsd : null, resumo: curta(e.resultado, 280) }
      r.push(ultimoFim)
      ator = 'arquiteta'
      continue
    }
    if (e.event === 'teste-da-fase') {
      if (ultimoFim && ultimoFim.fase === e.numero) {
        ultimoFim.codigo = typeof e.codigo === 'number' ? e.codigo : null
        ultimoFim.comando = typeof e.comando === 'string' ? e.comando : null
      }
      continue
    }
    if (e.event === 'pergunta') {
      fecharGrupo()
      r.push({
        tipo: 'pergunta',
        seq: e.seq,
        em: e.em,
        id: String(e.id),
        texto: String(e.texto ?? ''),
        opcoes: Array.isArray(e.opcoes) ? (e.opcoes as string[]) : [],
        recomendacao: typeof e.recomendacao === 'string' ? e.recomendacao : null,
        gate: e.tipo === 'gate-plano'
      })
      continue
    }
    if (e.event === 'resposta') {
      fecharGrupo()
      if (e.tipo === 'gate-plano') r.push({ tipo: 'gate', seq: e.seq, em: e.em, aprovado: e.aprovado === true, texto: String(e.texto ?? ''), previa: e.previa === true })
      else r.push({ tipo: 'resposta', seq: e.seq, em: e.em, texto: String(e.texto ?? ''), aprovado: e.aprovado === true })
      continue
    }
    if (e.event === 'review-veredito') {
      fecharGrupo()
      const a = e.achados as { bloqueia?: number; corrige?: number; nit?: number } | undefined
      r.push({
        tipo: 'review',
        seq: e.seq,
        em: e.em,
        fase: null,
        final: e.tipo === 'final',
        sintese: e.sintese === true,
        achados: a ? { bloqueia: a.bloqueia ?? 0, corrige: a.corrige ?? 0, nit: a.nit ?? 0 } : null,
        ms: typeof e.ms === 'number' ? e.ms : null
      })
      ator = 'arquiteta'
      continue
    }
    if (e.event === 'aviso' && e.tipo === 'concluida') {
      fecharGrupo()
      r.push({ tipo: 'conclusao', seq: e.seq, em: e.em, texto: String(e.texto ?? ''), custo: null })
      continue
    }
    if (e.event === 'custo-final') {
      const c = [...r].reverse().find((l) => l.tipo === 'conclusao') as Extract<Linha, { tipo: 'conclusao' }> | undefined
      const custo = { fases: Number(e.fases ?? 0), conducao: Number(e.conducao ?? 0), total: Number(e.total ?? 0) }
      if (c) c.custo = custo
      continue
    }
  }
  return r
}

/** Duração, custo e resultado do teste por fase e tentativa, tirados das linhas. */
function medidasDasFases(linhas: Linha[]) {
  const m: Record<string, { inicio?: string; fim?: string; ms: number | null; custoUsd: number | null; codigo: number | null; tentativa: number }> = {}
  let tentativaAtual = new Map<number, number>()
  for (const l of linhas) {
    if (l.tipo === 'fase-inicio') {
      tentativaAtual.set(l.fase, l.tentativa)
      m[`${l.fase}`] = { inicio: l.em, ms: null, custoUsd: null, codigo: null, tentativa: l.tentativa }
    }
    if (l.tipo === 'fase-fim' && m[`${l.fase}`]) Object.assign(m[`${l.fase}`]!, { fim: l.em, ms: l.ms, custoUsd: l.custoUsd, codigo: l.codigo })
  }
  return m
}

const LIDOS = ['SPEC.md', 'PLAN.md', 'REVIEW.md', 'historico.md', 'JUIZ.md']

const atividades: Record<string, unknown> = {}
for (const slug of ATIVIDADES) {
  const d = detalhe(RAIZ, slug)
  const onde = localizar(RAIZ, slug)
  if (!d || !onde) throw new Error(`fixture faltando: ${slug}`)
  const docs = listarDocumentos(onde.pasta)
  const conteudos: Record<string, string> = {}
  for (const doc of docs) {
    if (LIDOS.includes(doc.caminho) || doc.tipo === 'diff' || doc.caminho.startsWith('fases/review-')) {
      const c = lerDocumento(onde.pasta, doc.caminho)
      if (c) conteudos[doc.caminho] = c.conteudo
    }
  }
  const h = lerHistorico(RAIZ, slug, 0, 100000)!
  const nomes = new Map(d.atividade.fases.map((f) => [f.numero, f.nome]))
  const linhas = linhasDe(h.eventos, nomes)
  atividades[slug] = { ...d, documentos: docs, conteudos, linhas, medidas: medidasDasFases(linhas), totalEventos: h.total }
}

// "Ao vivo" para os protótipos: o resto da fase 4 da atividade real, que a
// viva simulada cortou na linha 300. Tocado em sequência pelas direções.
const brutas = readFileSync(join(RAIZ, 'backlog', 'laboratorio-2026-09-15-tarefas-vencidas-na-listagem', 'sessao.jsonl'), 'utf8').split('\n')
// Mesmo deslocamento de horário que scripts/montar-vivas.mjs aplicou na viva.
const delta = Date.parse('2026-10-16T03:45:00.000Z') - Date.parse(JSON.parse(brutas[0]!).em)
const origem = brutas
  .slice(300, 378)
  .map((l) => l.replace(/"em":"([^"]+)"/g, (_, em: string) => `"em":"${new Date(Date.parse(em) + delta).toISOString()}"`))
  .map((l, i) => {
    try {
      return { ...JSON.parse(l), seq: 300 + i }
    } catch {
      return null
    }
  })
  .filter(Boolean) as Evento[]
const lab = atividades['laboratorio-2026-10-16-tarefas-vencidas-simulada'] as { atividade: { fases: { numero: number; nome: string }[] }; linhas: Linha[] }
const contexto = lab.linhas.filter((l) => l.tipo !== 'pergunta')
const replay = linhasDe(
  [
    // reabre o contexto da fase 4 para o normalizador saber quem fala
    { seq: 249, event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 4 } } as Evento,
    ...origem
  ],
  new Map(lab.atividade.fases.map((f) => [f.numero, f.nome]))
).filter((l) => l.tipo !== 'fase-inicio')
void contexto

const dados = { geradoEm: new Date().toISOString(), lista: listar(RAIZ), atividades, replay }
writeFileSync('docs/direcoes/dados.js', `// Gerado por scripts/gerar-dados-direcoes.ts a partir de fixtures/raiz. Não editar à mão.\nwindow.DADOS = ${JSON.stringify(dados)};\n`, 'utf8')
console.log(`dados.js: ${Object.keys(atividades).length} atividades, ${replay.length} linhas de replay, ${(JSON.stringify(dados).length / 1024).toFixed(0)} KB`)
