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
import { type Linha, linhasDe, medidasDasFases } from '../compartilhado/linhas.ts'

const RAIZ = 'fixtures/raiz'
const ATIVIDADES = [
  'laboratorio-2026-10-16-tarefas-vencidas-simulada',
  'demo-2026-10-16-renomear-uma-tarefa',
  'laboratorio-2026-09-15-tarefas-vencidas-na-listagem',
  'laboratorio-2026-09-15-etiquetas-nas-tarefas-2',
  'laboratorio-2026-09-14-renomear-uma-tarefa',
  'dkt-2026-10-15-exemplo-registrado-sem-fases'
]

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
const replay = linhasDe(
  [
    // reabre o contexto da fase 4 para o normalizador saber quem fala
    { seq: 249, event: 'ferramenta-inicio', nome: 'mcp__arquiteta__executar_fase', input: { numero: 4 } } as Evento,
    ...origem
  ],
  new Map(lab.atividade.fases.map((f) => [f.numero, f.nome]))
).filter((l) => l.tipo !== 'fase-inicio')

const dados = { geradoEm: new Date().toISOString(), lista: listar(RAIZ), atividades, replay }
writeFileSync('docs/direcoes/dados.js', `// Gerado por scripts/gerar-dados-direcoes.ts a partir de fixtures/raiz. Não editar à mão.\nwindow.DADOS = ${JSON.stringify(dados)};\n`, 'utf8')
console.log(`dados.js: ${Object.keys(atividades).length} atividades, ${replay.length} linhas de replay, ${(JSON.stringify(dados).length / 1024).toFixed(0)} KB`)
