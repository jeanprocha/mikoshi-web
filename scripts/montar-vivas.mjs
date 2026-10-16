// Monta as atividades "vivas" das fixtures a partir das atividades reais do
// backlog que vieram da VPS (scripts/trazer-fixtures.sh). Idempotente: apaga
// e recria fixtures/raiz/atividades e fixtures/raiz/mikoshi-ponte/sessoes.
//
// Três situações, as que a tela precisa mostrar além do backlog:
//   1. laboratorio — executando: fases 1-3 ok (a 3 com segunda tentativa),
//      fase 4 em curso, 5 e 6 pendentes; JSONL vivo cortado no meio da fase 4;
//      e uma pergunta aberta com opções e recomendação.
//   2. demo — aguardando-ok: plano pronto, nenhuma fase rodou; pergunta do
//      tipo gate-plano com fases e decisões.
//   3. dkt — registrada: só a pasta e o atividade.json, sem fases.
//
// Uso: node scripts/montar-vivas.mjs

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const RAIZ = 'fixtures/raiz'
const BACKLOG = join(RAIZ, 'backlog')
const ATIVIDADES = join(RAIZ, 'atividades')
const SESSOES = join(RAIZ, 'mikoshi-ponte', 'sessoes')

rmSync(ATIVIDADES, { recursive: true, force: true })
rmSync(SESSOES, { recursive: true, force: true })
mkdirSync(ATIVIDADES, { recursive: true })
mkdirSync(SESSOES, { recursive: true })

const lerJson = (p) => JSON.parse(readFileSync(p, 'utf8'))
const gravarJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n', 'utf8')
const linhas = (p) => readFileSync(p, 'utf8').split('\n').filter((l) => l.trim() !== '')

/** Copia SPEC/PLAN de uma atividade do backlog para uma pasta viva nova. */
function copiarDocs(origem, destino, nomes) {
  mkdirSync(destino, { recursive: true })
  for (const n of nomes) cpSync(join(origem, n), join(destino, n))
}

/**
 * Desloca os carimbos `em` para a atividade viva parecer de hoje: o primeiro
 * evento passa a ser `inicio`, e todos andam o mesmo tanto (durações intactas).
 */
export function deslocar(ls, inicio) {
  const primeiro = ls.map((l) => /"em":"([^"]+)"/.exec(l)?.[1]).find(Boolean)
  if (!primeiro) return ls
  const delta = Date.parse(inicio) - Date.parse(primeiro)
  return ls.map((l) => l.replace(/"em":"([^"]+)"/g, (_, em) => `"em":"${new Date(Date.parse(em) + delta).toISOString()}"`))
}

/** Troca o slug antigo pelo novo em todas as linhas do JSONL. */
function renomearSlug(ls, de, para, apelidoDe, apelidoPara) {
  return ls.map((l) => {
    let s = l.split(de).join(para)
    if (apelidoDe && apelidoPara) s = s.split(`"projeto":"${apelidoDe}"`).join(`"projeto":"${apelidoPara}"`)
    return s
  })
}

// ---------------------------------------------------------------- 1. executando
{
  const slugOrigem = 'laboratorio-2026-09-15-tarefas-vencidas-na-listagem'
  const slug = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
  const origem = join(BACKLOG, slugOrigem)
  const destino = join(ATIVIDADES, slug)
  copiarDocs(origem, destino, ['SPEC.md', 'PLAN.md'])
  mkdirSync(join(destino, 'fases'), { recursive: true })
  for (const n of [1, 2, 3]) cpSync(join(origem, 'fases', `fase-${n}.diff`), join(destino, 'fases', `fase-${n}.diff`))

  const a = lerJson(join(origem, 'atividade.json'))
  a.slug = slug
  a.estado = 'executando'
  a.criadaEm = '2026-10-16T03:45:00.000Z'
  delete a.concluidaEm
  delete a.custoTotalUsd
  delete a.juiz
  a.fases = a.fases
    .filter((f) => f.numero <= 6)
    .map((f) => {
      if (f.numero <= 3) return f
      const g = { ...f, estado: f.numero === 4 ? 'em-curso' : 'pendente', tentativa: 1 }
      delete g.evidencia
      delete g.concluidaEm
      delete g.origem
      if (f.numero !== 4) {
        delete g.emCursoDesde
        delete g.sessionId
      }
      return g
    })
  a.custoFasesUsd = 1.21
  a.custoConducaoUsd = 0.34
  gravarJson(join(destino, 'atividade.json'), a)

  // JSONL vivo: até o meio da fase 4 (a 250ª linha é o início dela), mais a pergunta.
  const pergunta = {
    id: '1792123200000',
    tipo: 'pergunta',
    texto:
      'A fase 4 achou `--vencidas` combinado com `--ordem prazo` no mesmo comando. A SPEC não diz se isso é permitido.\n\nO que faço?',
    frase: 'Pergunta sobre a fase 4: vencidas com ordem por prazo.',
    // Formato real da ponte (perguntar_ao_jean, G.17 §A): { rotulo, porque }, e a recomendação é um rótulo.
    opcoes: [
      { rotulo: 'Permitir a combinação', porque: 'As duas flags são independentes; filtrar e ordenar juntos é o caso útil.' },
      { rotulo: 'Recusar com erro', porque: 'Mantém a regra de um filtro por vez que o --vencidas já segue.' },
      { rotulo: 'Deixar para depois', porque: 'Registra uma atividade nova e esta fase segue sem decidir.' }
    ],
    recomendacao: 'Permitir a combinação',
    em: '2026-10-16T03:52:10.000Z'
  }
  const vivo = deslocar(renomearSlug(linhas(join(origem, 'sessao.jsonl')).slice(0, 300), slugOrigem, slug), a.criadaEm)
  vivo.push(JSON.stringify({ event: 'pergunta', ...pergunta }))
  writeFileSync(join(SESSOES, 'arq-laboratorio.jsonl'), vivo.join('\n') + '\n', 'utf8')
  gravarJson(join(SESSOES, 'arq-laboratorio.pergunta.json'), pergunta)
}

// ---------------------------------------------------------------- 2. aguardando-ok
{
  const slugOrigem = 'laboratorio-2026-09-14-renomear-uma-tarefa'
  const slug = 'demo-2026-10-16-renomear-uma-tarefa'
  const origem = join(BACKLOG, slugOrigem)
  const destino = join(ATIVIDADES, slug)
  copiarDocs(origem, destino, ['SPEC.md', 'PLAN.md'])

  const a = lerJson(join(origem, 'atividade.json'))
  a.apelido = 'demo'
  a.slug = slug
  a.estado = 'aguardando-ok'
  a.criadaEm = '2026-10-16T03:30:00.000Z'
  delete a.concluidaEm
  delete a.custoTotalUsd
  delete a.juiz
  a.fases = a.fases
    .filter((f) => !f.acrescentadaEm)
    .map((f) => {
      const g = { ...f, estado: 'pendente', tentativa: 1 }
      for (const k of ['evidencia', 'concluidaEm', 'origem', 'emCursoDesde', 'sessionId', 'modelo', 'modeloMotivo', 'observacoesNaTentativa'])
        delete g[k]
      return g
    })
  a.custoFasesUsd = 0
  a.custoConducaoUsd = 0.41
  gravarJson(join(destino, 'atividade.json'), a)

  const pergunta = {
    id: '1792124400000',
    tipo: 'gate-plano',
    texto: `Plano de **${a.titulo}** pronto para o seu ok.\n\n${a.fases.length} fases. A SPEC e o PLAN estão na pasta da atividade.`,
    frase: `O plano de ${a.titulo} está esperando o seu ok.`,
    fases: a.fases.map((f) => ({ numero: f.numero, nome: f.nome, depende: f.depende, atende: f.atende ?? [] })),
    decisoes: [
      'Mantive o formato de saída do `listar` sem mudança; a renomeação só aparece na linha da tarefa.',
      'Não acrescentei confirmação interativa: a CLI não tem nenhuma hoje.'
    ],
    em: '2026-10-16T03:34:00.000Z'
  }
  const inicio = linhas(join(origem, 'sessao.jsonl'))
  const corte = inicio.findIndex((l) => l.includes('"event":"resposta"') && l.includes('gate-plano'))
  const vivo = deslocar(renomearSlug(inicio.slice(0, corte === -1 ? 20 : corte), slugOrigem, slug, 'laboratorio', 'demo'), a.criadaEm)
  vivo.push(JSON.stringify({ event: 'pergunta', ...pergunta }))
  writeFileSync(join(SESSOES, 'arq-demo.jsonl'), vivo.join('\n') + '\n', 'utf8')
  gravarJson(join(SESSOES, 'arq-demo.pergunta.json'), pergunta)
}

// ---------------------------------------------------------------- 3. registrada
{
  const slug = 'dkt-2026-10-15-exemplo-registrado-sem-fases'
  const destino = join(ATIVIDADES, slug)
  mkdirSync(destino, { recursive: true })
  gravarJson(join(destino, 'atividade.json'), {
    apelido: 'dkt',
    slug,
    titulo: 'Exemplo registrado sem fases',
    objetivo: 'Atividade registrada a partir de um achado de outra, esperando a vez.',
    estado: 'registrada',
    fases: [],
    criadaEm: '2026-10-15T18:00:00.000Z',
    custoFasesUsd: 0
  })
  writeFileSync(join(destino, 'SPEC.md'), '# Exemplo registrado sem fases\n\nRegistrada, ainda sem plano.\n', 'utf8')
}

console.log('fixtures vivas montadas')
