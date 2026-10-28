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
//   4-6. (G.29, os agentes da atividade) ctrle2 em `qa` com o veredito reprovado e a fase de correção que ele abriu;
//      vps-teste executando com o techlead e uma triagem aberta — e (blocos 1 e 1b) a fase 7 de correção própria do
//      techlead, com padrões e a verificação do projeto com falha nova; rein em `revisao` com a QA aprovada, duas
//      pendências e a documentação d-1 que a Arquiteta fez por `documentar` (fases/doc-1.diff).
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
  // 28/10: o plano.json diz com que modelo a QA prova; Haiku só com o motivo escrito (na rodada 0 da REIN a QA em Haiku errou em série).
  gravarJson(join(destino, 'plano.json'), {
    fases: a.fases.map((f) => ({ numero: f.numero, nome: f.nome })),
    qa: { exigida: true, motivo: 'a renomeação se prova pela linha de comando', modelo: 'claude-haiku-4-5', motivoDoModelo: 'as provas são só saída de comando, sem tela nem API: o Haiku dá conta e custa menos' }
  })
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

// ---------------------------------------------------------------- G.29: as vivas dos agentes
// Três atividades que mostram a divisão em agentes (docs/PLANO-G29.md): uma na QA com o veredito reprovado e a fase
// de correção que ele abriu, uma no techlead com a triagem aberta, uma no fechamento com as pendências. Cada uma é de
// um projeto próprio, porque o JSONL vivo é UM por projeto (arq-<apelido>.jsonl) e as três contam histórias diferentes.
//
// O JSONL de cada uma é o de uma atividade real do backlog, só que (1) com `ator` em cada evento — o que a ponte do
// G.29 passa a gravar — e (2) com os eventos novos (`agente`, `qa-veredito`, `triagem-pedida`, `pendencias-registradas`)
// costurados nos pontos certos. A ponte velha não grava nada disso; aqui é fixture, escrita à mão.

const OPUS = 'claude-opus-5'
const SONNET = 'claude-sonnet-5'
const EM_ZERO = Date.parse('2000-01-01T00:00:00.000Z')
const emDe = (l) => Date.parse(/"em":"([^"]+)"/.exec(l)?.[1] ?? '')

/**
 * Põe `ator` em cada evento do JSONL real, que não o tem. Segue a mesma regra que o normalizador da tela usava para
 * inferir (compartilhado/linhas.ts): ferramenta da Arquiteta é de quem conduz; ferramenta comum é do dev dentro de uma
 * fase e do revisor fora dela; o texto com `tipo` é de quem conduz.
 */
function marcar(ls, condutor) {
  let naFase = false
  let revisando = false
  let ultimo = condutor
  return ls.map((l) => {
    if (!l.trim()) return l
    const e = JSON.parse(l)
    const nome = String(e.nome ?? '')
    let ator = condutor
    switch (e.event) {
      case 'ferramenta-inicio':
        if (nome.startsWith('mcp__arquiteta__')) {
          const curto = nome.slice('mcp__arquiteta__'.length)
          if (curto === 'executar_fase') naFase = true
          if (curto === 'revisar_mudanca') revisando = true
        } else if (['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob'].includes(nome)) ator = e.revisorFundo || revisando || !naFase ? 'revisor' : 'executor'
        ultimo = ator
        break
      case 'ferramenta-fim':
      case 'permissao-decidida':
        ator = ultimo
        break
      case 'texto':
        ator = e.tipo ? condutor : naFase ? 'executor' : 'revisor'
        break
      case 'fase-fim':
        ator = e.revisorFundo ? 'revisor' : 'executor'
        if (!e.revisorFundo) naFase = false
        break
      case 'review-veredito':
        ator = 'revisor'
        revisando = false
        break
      case 'resposta':
        ator = 'jean'
        break
    }
    const { em, event, ...resto } = e
    return JSON.stringify({ em, event, ator, ...resto })
  })
}

/** Eventos escritos à mão: `[evento, ator, campos, folga antes em ms]`. O `em` é relativo; o `encadear` põe cada trecho no lugar. */
function sint(lista) {
  let t = EM_ZERO
  return lista.map(([event, ator, campos = {}, folga = 1500]) => {
    t += folga
    return JSON.stringify({ em: new Date(t).toISOString(), event, ator, ...campos })
  })
}

/** Cola os trechos em ordem de tempo: cada um começa 1,5 s depois do fim do anterior, com as durações internas intactas. */
function encadear(trechos, inicio) {
  const saida = []
  let fim = Date.parse(inicio) - 1500
  for (const t of trechos) {
    const d = deslocar(t, new Date(fim + 1500).toISOString())
    saida.push(...d)
    fim = Math.max(fim, ...d.map(emDe).filter(Number.isFinite))
  }
  return saida
}

/**
 * A passagem da bola: o evento `agente`, a sessão nova do papel e o `atividade` que a ponte emite ao abrir o estado.
 * `perna` (item 22): `momento` da Arquiteta (plano, triagem, fechamento) e `sessao` — como a sessão do papel nasceu
 * (`nova`, `retomada`, ou `fork` da Arquiteta, item 8). `antes` (28/10): eventos `[evento, ator, campos]` que a ponte grava ANTES do
 * `agente` — o `sessao-nova` de uma sessão descartada, que vira o chip "sessão nova (contexto 159 mil > 150 mil)" da perna.
 */
function troca(a, papel, modelo, motivo, estado, perna = {}, antes = []) {
  return sint([
    // 28/10: a ponte grava o `sessao-nova` (sessão descartada) ANTES do `agente` da perna que abre.
    ...antes,
    ['agente', papel, { papel, ...perna, modelo, motivo }],
    ['sessao', papel, { sessionId: `sim-${papel}-${a.apelido}`, modelo }],
    ['atividade', papel, { resumo: { projeto: a.apelido, titulo: a.titulo, estado, slug: a.slug, fases: [], custoTotalUsd: 0 } }]
  ])
}

/** O começo de toda viva do G.29: a Arquiteta no momento do plano, em sessão nova. */
const abertura = (apelido) => sint([['sessao', 'arquiteta', { sessionId: `sim-arquiteta-${apelido}`, modelo: OPUS }, 0], ['agente', 'arquiteta', { papel: 'arquiteta', momento: 'plano', sessao: 'nova', modelo: OPUS, motivo: 'inicio' }]])

/** Um `uso` do modelo (item 22: a Frequência soma o custo da perna por papel). A tabela de preço da ponte não entra: o valor já vem estimado. */
const uso = (ator, modelo, custoEstimadoUsd, folga = 1500) => ['uso', ator, { modelo, entrada: 1800, saida: 420, cacheLeitura: 26000, cacheEscrita: 0, custoEstimadoUsd }, folga]

const FASE_SEM_MEDIDA = ['observacoesNaTentativa', 'sessionId', 'emCursoDesde', 'concluidaEm']

/** Base de uma viva do G.29: copia a atividade do backlog, tira o que é de atividade fechada e carimba o que é do G.29. */
function baseDaViva({ slugOrigem, apelido, slug, titulo, criadaEm, estado, agente, fasesAte }) {
  const origem = join(BACKLOG, slugOrigem)
  const destino = join(ATIVIDADES, slug)
  copiarDocs(origem, destino, ['SPEC.md', 'PLAN.md'])
  const a = lerJson(join(origem, 'atividade.json'))
  a.apelido = apelido
  a.slug = slug
  a.titulo = titulo
  a.estado = estado
  a.agente = agente
  a.criadaEm = criadaEm
  for (const k of ['concluidaEm', 'custoTotalUsd', 'juiz', 'consolidacao', 'totalReviewsFinais', 'primeiroReviewFinalEm', 'nitsGuardados', 'sessaoExecutor']) delete a[k]
  a.pasta = `/home/jean/atividades/${slug}`
  a.fases = a.fases
    .filter((f) => f.numero <= fasesAte)
    .map((f) => {
      const g = { ...f, origem: 'plano' }
      delete g.acrescentadaEm
      return g
    })
  return { a, origem, destino }
}

// ---------------------------------------------------------------- 4. qa: reprovada na rodada 1, em prova de novo
{
  const slugOrigem = 'laboratorio-2026-09-14-renomear-uma-tarefa'
  const slug = 'ctrle2-2026-10-27-renomear-uma-tarefa'
  const { a, origem, destino } = baseDaViva({ slugOrigem, apelido: 'ctrle2', slug, titulo: 'Renomear uma tarefa', criadaEm: '2026-10-27T09:00:00.000Z', estado: 'qa', agente: 'qa', fasesAte: 3 })
  mkdirSync(join(destino, 'fases'), { recursive: true })
  // O backlog desta atividade só guardou os diffs das fases 1 e 2.
  for (const n of [1, 2]) cpSync(join(origem, 'fases', `fase-${n}.diff`), join(destino, 'fases', `fase-${n}.diff`))

  // O plano diz como provar cada fase (comoProvar): a tela mostra no título da fase.
  const COMO = [
    'node testar.mjs sai 0 com os casos de renomear()',
    'tarefa renomear 1 "Pagar o boleto" imprime "renomeada: Pagar o boleto"',
    'o README cita o comando renomear com um exemplo'
  ]
  a.fases.forEach((f, i) => (f.comoProvar = COMO[i]))
  a.fases.push({
    numero: 4,
    nome: 'renomear aceita tarefa concluída',
    instrucao: 'em `src/tarefas.js`, `renomear` não pode recusar tarefa com estado concluida ou cancelada (C2); o estado fica como estava.',
    teste: '`node testar.mjs` sai 0 com o caso novo de renomear numa tarefa concluída.',
    depende: [1],
    estado: 'ok',
    tentativa: 1,
    atende: ['C2'],
    origem: 'qa',
    comoProvar: 'tarefa renomear 2 "Outro nome" numa tarefa concluída imprime "renomeada: Outro nome" e o estado segue concluída',
    modelo: SONNET,
    acrescentadaEm: '2026-10-27T09:07:30.000Z',
    concluidaEm: '09:09'
  })
  a.qa = { exigida: true, motivo: 'C1 a C4 se provam pela linha de comando do preview', rodada: 2 }
  a.custoFasesUsd = 1.08
  a.custoConducaoUsd = 0.52
  gravarJson(join(destino, 'atividade.json'), a)

  const criterios = a.criterios
  gravarJson(join(destino, 'qa.json'), {
    rodada: 1,
    em: '2026-10-27T09:06:40.000Z',
    veredito: 'reprovado',
    criterios: [
      { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1/', como: 'tarefa renomear 1 "Pagar o boleto": saiu 0 e imprimiu "renomeada: Pagar o boleto"; prazo, prioridade e depende ficaram como estavam' },
      { id: 'C2', resultado: 'falhou', prova: 'provas/qa/c2/', oQueVi: 'renomear 2 "Outro nome" numa tarefa concluída saiu 1 com "erro: tarefa concluída não pode ser renomeada"', esperava: 'renomear igual a qualquer tarefa, imprimindo "renomeada: Outro nome" e mantendo o estado concluída', porque: 'a trava de estado do domínio vale também para renomear' },
      { id: 'C3', resultado: 'passou', prova: 'provas/qa/c3/', como: 'renomear 1 "   " saiu 1 com "erro: tarefa precisa de título", e a tarefa seguiu com o título antigo' },
      { id: 'C4', resultado: 'passou', prova: 'provas/qa/c4/', como: 'renomear 99 "x" saiu 1 com "erro: não existe a tarefa 99"' }
    ],
    notas: [{ nivel: 'nit', oQue: 'a mensagem de uso de renomear não aparece em `tarefa ajuda`', onde: 'bin/tarefa.js', prova: 'provas/qa/notas/ajuda.txt' }]
  })
  writeFileSync(
    join(destino, 'QA.md'),
    `# QA · rodada 1: reprovado (3 de ${criterios.length} critérios)\n\n| Critério | Resultado | O que a QA viu |\n|---|---|---|\n| C1 | passou | renomear 1 "Pagar o boleto" imprimiu "renomeada: Pagar o boleto" |\n| C2 | **falhou** | numa tarefa concluída saiu 1 com "erro: tarefa concluída não pode ser renomeada"; a SPEC pede que funcione igual |\n| C3 | passou | título vazio saiu 1 com "erro: tarefa precisa de título" |\n| C4 | passou | tarefa inexistente saiu 1 com "erro: não existe a tarefa 99" |\n\n## Notas fora dos critérios\n\n- nit · a mensagem de uso de renomear não aparece em \`tarefa ajuda\` (bin/tarefa.js)\n\nA fase 4 (correção, origem QA) foi aberta para o C2.\n`,
    'utf8'
  )

  const real = renomearSlug(linhas(join(origem, 'sessao.jsonl')), slugOrigem, slug, 'laboratorio', 'ctrle2')
  const jsonl = encadear(
    [
      abertura('ctrle2'),
      marcar(real.slice(1, 15), 'arquiteta'),
      troca(a, 'techlead', SONNET, 'troca', 'executando', { sessao: 'fork' }),
      marcar(real.slice(15, 152), 'techlead'),
      sint([
        uso('techlead', SONNET, 0.07),
        ['texto', 'techlead', { texto: 'As três fases passaram. Entrego para a QA provar C1 a C4 pela linha de comando do preview.', tipo: 'marco' }],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-a1', nome: 'mcp__arquiteta__entregar_para_qa', input: {} }],
        ['atividade', 'techlead', { resumo: { projeto: 'ctrle2', titulo: a.titulo, estado: 'qa', slug, fases: [], custoTotalUsd: 0 } }],
        ['ferramenta-resultado', 'techlead', { toolUseId: 'sim-a1', nome: 'mcp__arquiteta__entregar_para_qa', ok: true, ms: 41, resumo: 'estado: qa (rodada 1)' }]
      ]),
      troca(a, 'qa', SONNET, 'troca', 'qa', { sessao: 'nova' }),
      sint([
        uso('qa', SONNET, 0.04),
        ['texto', 'qa', { texto: 'Provo na ordem da SPEC, C1 a C4, pelo preview. Não leio o código.', tipo: 'narracao' }],
        ['ferramenta-inicio', 'qa', { toolUseId: 'sim-a2', nome: 'mcp__arquiteta__testar_na_tela', input: { roteiro: 'C1: renomear 1 "Pagar o boleto"; C2: renomear numa concluída; C3: título vazio; C4: tarefa inexistente' } }, 3000],
        ['ferramenta-resultado', 'qa', { toolUseId: 'sim-a2', nome: 'mcp__arquiteta__testar_na_tela', ok: true, ms: 41000, resumo: '4 roteiros rodados; provas em provas/qa/' }, 41000],
        ['texto', 'qa', { texto: '**C2 falhou:** renomear numa tarefa concluída sai 1 com "tarefa concluída não pode ser renomeada". C1, C3 e C4 passaram.', tipo: 'marco' }, 4000],
        ['ferramenta-inicio', 'qa', { toolUseId: 'sim-a3', nome: 'mcp__arquiteta__entregar_veredito_qa', input: { veredito: 'reprovado' } }],
        ['qa-veredito', 'qa', { veredito: 'reprovado', provados: 3, total: 4, rodada: 1 }],
        ['ferramenta-resultado', 'qa', { toolUseId: 'sim-a3', nome: 'mcp__arquiteta__entregar_veredito_qa', ok: true, ms: 63, resumo: 'reprovado: fase 4 de correção aberta (origem qa)' }]
      ]),
      troca(a, 'techlead', SONNET, 'retomada', 'executando', { sessao: 'retomada' }),
      sint([
        uso('techlead', SONNET, 0.05),
        ['texto', 'techlead', { texto: 'A QA reprovou o C2. A correção está dentro da SPEC, então abri a fase 4 sem pedir ok.', tipo: 'marco' }],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-a4', nome: 'mcp__arquiteta__executar_fase', input: { numero: 4 } }, 2000],
        ['ferramenta-inicio', 'executor', { toolUseId: 'sim-a5', nome: 'Edit', input: { file_path: '/home/jean/projetos/laboratorio/src/tarefas.js' }, fase: 4 }, 6000],
        ['ferramenta-inicio', 'executor', { toolUseId: 'sim-a6', nome: 'Bash', input: { command: 'node testar.mjs; echo "EXIT=$?"' }, fase: 4 }, 9000],
        ['ferramenta-fim', 'executor', { toolUseId: 'sim-a6', saida: 'todos os casos passaram\nEXIT=0', erro: false, fase: 4 }, 1500],
        ['texto', 'executor', { texto: '**Fatos:** `renomear` deixou de recusar tarefa concluída ou cancelada; o estado não muda. `node testar.mjs` saiu 0.', fase: 4 }, 3000],
        ['fase-fim', 'executor', { custoUsd: 0.21, resultado: '**Fatos:** `renomear` deixou de recusar tarefa concluída ou cancelada; o estado não muda. `node testar.mjs` saiu 0.' }, 800],
        ['teste-da-fase', 'techlead', { numero: 4, comando: 'node testar.mjs', codigo: 0, ms: 1400 }, 1500],
        ['ferramenta-resultado', 'techlead', { toolUseId: 'sim-a4', nome: 'mcp__arquiteta__executar_fase', ok: true, ms: 24000, resumo: 'fase 4: teste passou' }],
        ['texto', 'techlead', { texto: 'Fase 4 confere com o diff: só `src/tarefas.js` e `testar.mjs`. Entrego para a rodada 2 da QA.', tipo: 'narracao' }, 3000],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-a7', nome: 'mcp__arquiteta__entregar_para_qa', input: {} }, 2000],
        ['atividade', 'techlead', { resumo: { projeto: 'ctrle2', titulo: a.titulo, estado: 'qa', slug, fases: [], custoTotalUsd: 0 } }],
        ['ferramenta-resultado', 'techlead', { toolUseId: 'sim-a7', nome: 'mcp__arquiteta__entregar_para_qa', ok: true, ms: 38, resumo: 'estado: qa (rodada 2)' }]
      ]),
      troca(a, 'qa', SONNET, 'retomada', 'qa', { sessao: 'retomada' }),
      sint([uso('qa', SONNET, 0.02), ['texto', 'qa', { texto: 'Rodada 2: provo de novo o C2, depois confiro que C1, C3 e C4 seguem passando.', tipo: 'narracao' }]])
    ],
    a.criadaEm
  )
  writeFileSync(join(SESSOES, 'arq-ctrle2.jsonl'), jsonl.join('\n') + '\n', 'utf8')
  // Os diffs da fase 4 não existem no backlog: a fase de correção não tem diff para abrir, e tudo bem.
}

// ---------------------------------------------------------------- 5. executando com o techlead e uma triagem aberta
{
  const slugOrigem = 'laboratorio-2026-09-15-etiquetas-nas-tarefas-2'
  const slug = 'vps-teste-2026-10-27-etiquetas-nas-tarefas'
  const { a, origem, destino } = baseDaViva({ slugOrigem, apelido: 'vps-teste', slug, titulo: 'Etiquetas nas tarefas', criadaEm: '2026-10-27T10:00:00.000Z', estado: 'executando', agente: 'techlead', fasesAte: 6 })
  mkdirSync(join(destino, 'fases'), { recursive: true })
  for (const n of [1, 2, 3]) cpSync(join(origem, 'fases', `fase-${n}.diff`), join(destino, 'fases', `fase-${n}.diff`))
  // Fases 1 a 4 prontas; a 5 rodou e espera o julgamento do techlead (a triagem a segura); a 6 pendente.
  a.fases = a.fases.map((f) => {
    if (f.numero <= 4) return f
    const g = { ...f }
    for (const k of FASE_SEM_MEDIDA) delete g[k]
    delete g.evidencia
    g.estado = f.numero === 5 ? 'em-curso' : 'pendente'
    g.tentativa = 1
    if (f.numero === 5) g.emCursoDesde = '10:09'
    if (f.numero !== 5) {
      delete g.modelo
      delete g.modeloMotivo
    }
    return g
  })
  a.fases[4].comoProvar = 'tarefa listar --etiqueta casa mostra só as abertas com #casa e o número real de cada uma'
  // G.29 bloco 1: o plano diz os padrões da fase, e o harness mede a verificação do projeto antes e depois do dev. Na fase 5
  // a verificação passou (o detalhe da Rota mostra o caso sem falha).
  a.fases[4].padroes = ['CLAUDE.md §Comandos: todo comando novo atualiza a linha de uso em bin/tarefa.js', 'como bin/tarefa.js faz com o comando prazo: um caso de CLI em testar.mjs']
  // 28/10 (regra do Jean, rodada 0): o teste da fase é o que o techlead decidiu por decidir_teste, não o filtro largo do plano.
  a.fases[4].testeDecidido = { arquivo: 'testar.mjs', caso: 'listar --etiqueta casa mostra só as abertas com #casa', situacao: 'novo', redundancia: 'nenhum caso de testar.mjs cobre o filtro por etiqueta: o mais próximo (listar --vencidas) não toca etiquetas', comando: 'node testar.mjs', em: '2026-10-27T10:05:40.000Z', tentativa: 1 }
  a.fases[4].verificacao = { nova_falha: false, resumo: '`npm run lint` → 0 (antes 0) · `node testar.mjs` → 0 (antes 0)', novas: [], antigas: [] }
  // G.29 bloco 1b (decisão 8 do Jean): a fase 7 é a correção que o techlead abriu por conta própria (origem techlead) — a linha
  // de uso que a fase 4 esqueceu. O dev rodou, mas o lint passou a falhar: o techlead recusou a tentativa 1 pela falha nova e
  // a fase espera a tentativa 2 (é o caso que a Rota pinta de vermelho).
  a.fases.push({
    numero: 7,
    nome: 'linha de uso do listar com --etiqueta',
    instrucao: 'em bin/tarefa.js, a linha de uso do `listar` cita `--etiqueta <nome>` como o `prazo` faz; só esse arquivo.',
    teste: '`node testar.mjs` sai 0 e `tarefa ajuda` imprime a linha com --etiqueta.',
    depende: [4],
    atende: ['C5'],
    estado: 'pendente',
    tentativa: 1,
    origem: 'techlead',
    acrescentadaEm: '2026-10-27T10:12:00.000Z',
    padroes: ['CLAUDE.md §Comandos: todo comando novo atualiza a linha de uso em bin/tarefa.js'],
    testeDecidido: { arquivo: 'testar.mjs', caso: 'tarefa ajuda imprime a linha de uso do listar com --etiqueta', situacao: 'estendido', redundancia: 'o caso de ajuda existente confere a linha do prazo; este acrescenta a do listar sem repetir a do prazo', comando: 'node testar.mjs', em: '2026-10-27T10:12:40.000Z', tentativa: 1 },
    verificacao: { nova_falha: true, resumo: '`npm run lint` → 1 (antes 0, NOVO) · `node testar.mjs` → 0 (antes 0)', novas: [{ comando: 'npm run lint', codigo: 1 }], antigas: [] },
    modelo: SONNET
  })
  a.correcoesDoTechlead = 1
  a.triagens = 0
  a.custoFasesUsd = 2.14
  a.custoConducaoUsd = 0.61
  delete a.custoAoVivoUsd
  // G30 (modo teste): esta viva é uma rodada de teste da referência das fixtures (fixtures/referencias, fixtures/regua) — a marca
  // que a ponte grava ao assumir o pedido com `teste`: rodada 1, até o merge, o dublê a 20 s por cartão.
  a.teste = { referencia: 'rein-pendencia-na-os', rodada: 1, desde: 'inicio', ate: 'merge', ritmoDoDubleMs: 20000, regua: '~/regua/rein-pendencia-na-os/rodada-1' }
  gravarJson(join(destino, 'atividade.json'), a)

  const motivo =
    'A fase 5 passou no teste, mas `listar --etiqueta` renumera as tarefas depois do filtro: o número que aparece não é o da tarefa. Corrigir exige mudar o formato da saída do `listar`, e a SPEC (C5) não diz nada sobre isso.'
  gravarJson(join(destino, 'triagem.json'), { id: 't-1', em: '2026-10-27T10:10:20.000Z', motivo, fase: 5, bloqueia: true, achados: ['a-3'] })
  writeFileSync(
    join(destino, 'fases', 'achados.jsonl'),
    JSON.stringify({ id: 'a-3', em: '2026-10-27T10:10:10.000Z', origem: 'techlead', fase: 5, nivel: 'bloqueia', oQue: 'listar --etiqueta renumera depois do filtro', onde: 'src/formatar.js:41', destino: null }) + '\n',
    'utf8'
  )

  const real = renomearSlug(linhas(join(origem, 'sessao.jsonl')), slugOrigem, slug, 'laboratorio', 'vps-teste')
  const jsonl = encadear(
    [
      abertura('vps-teste'),
      marcar(real.slice(1, 17), 'arquiteta'),
      // G30 (modo teste): o dublê do Jean responde os cartões, 20 s depois de cada um — uma pergunta com opções (escolhe a
      // recomendada) e o ok do plano (aprova). A `resposta` leva `respondidoPor: "duble"` e o evento `duble` diz o que ele decidiu.
      sint([
        [
          'pergunta',
          'arquiteta',
          {
            id: 'sim-t1',
            tipo: 'pergunta',
            texto: 'A etiqueta pode ter espaço no meio (`#casa nova`)?',
            opcoes: [
              { rotulo: 'Sem espaço', porque: 'Etiqueta é uma palavra só; combina com o `#` na linha.' },
              { rotulo: 'Com espaço', porque: 'Aceita frases, mas o `listar --etiqueta` precisaria de aspas.' }
            ],
            recomendacao: 'Sem espaço'
          },
          500
        ],
        ['resposta', 'jean', { id: 'sim-t1', tipo: 'pergunta', texto: 'Sem espaço', respondidoPor: 'duble' }, 20000],
        ['duble', 'jean', { tipo: 'pergunta', decisao: 'recomendada', texto: 'Sem espaço' }, 50],
        ['pergunta', 'arquiteta', { id: 'sim-t2', tipo: 'gate-plano', texto: 'Plano de 6 fases para as etiquetas, em um repositório. Posso começar?' }, 4000],
        ['resposta', 'jean', { id: 'sim-t2', tipo: 'gate-plano', texto: 'Aprovado (dublê do Jean).', aprovado: true, respondidoPor: 'duble' }, 20000],
        ['duble', 'jean', { tipo: 'gate-plano', decisao: 'aprovado', texto: 'Aprovado (dublê do Jean).' }, 50]
      ]),
      troca(a, 'techlead', SONNET, 'troca', 'executando', { sessao: 'fork' }),
      marcar(real.slice(17, 303), 'techlead'),
      sint([
        uso('techlead', SONNET, 0.11),
        ['texto', 'techlead', { texto: 'A fase 5 passou no teste, mas o dev relatou que `listar --etiqueta` renumera as tarefas depois do filtro. Não consigo corrigir sem mudar o formato da saída, e isso a SPEC não cobre. Registro o achado e peço triagem.', tipo: 'narracao' }],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-b1', nome: 'mcp__arquiteta__registrar_achado', input: { nivel: 'bloqueia', oQue: 'listar --etiqueta renumera depois do filtro', onde: 'src/formatar.js:41', fase: 5 } }, 4000],
        ['ferramenta-resultado', 'techlead', { toolUseId: 'sim-b1', nome: 'mcp__arquiteta__registrar_achado', ok: true, ms: 18, resumo: 'achado a-3 registrado (bloqueia): peça triagem' }],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-b2', nome: 'mcp__arquiteta__pedir_triagem', input: { motivo, fase: 5, bloqueia: true, achados: ['a-3'] } }, 2000],
        ['triagem-pedida', 'techlead', { id: 't-1', motivo, fase: 5, bloqueia: true, achados: ['a-3'] }]
      ]),
      // G.29 bloco 1b: enquanto a Arquiteta decide a triagem, o techlead corrige por conta própria o que é dele (a linha de uso),
      // e o bloco 1 mede a verificação do projeto depois do dev: o lint passou a falhar, e ele recusa a tentativa.
      sint([
        ['texto', 'techlead', { texto: 'Enquanto a Arquiteta decide a triagem, corrijo o que é meu: a fase 4 esqueceu a linha de uso do `listar` com `--etiqueta`, que o CLAUDE.md pede em todo comando. Cabe numa fase de correção própria.', tipo: 'narracao' }, 5000],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-b3', nome: 'mcp__arquiteta__acrescentar_fase', input: { origem: 'techlead', fases: [{ nome: 'linha de uso do listar com --etiqueta' }] } }, 3000],
        ['correcao-do-techlead', 'techlead', { fases: [7], motivo: 'a fase 4 esqueceu a linha de uso do listar com --etiqueta (CLAUDE.md §Comandos)', restantes: 2 }],
        ['ferramenta-resultado', 'techlead', { toolUseId: 'sim-b3', nome: 'mcp__arquiteta__acrescentar_fase', ok: true, ms: 30, resumo: 'fase 7 acrescentada (origem techlead); restam 2 correções próprias' }],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-b8', nome: 'mcp__arquiteta__decidir_teste', input: { numero: 7, arquivo: 'testar.mjs', situacao: 'estendido' } }, 2000],
        ['teste-decidido', 'techlead', { numero: 7, arquivo: 'testar.mjs', caso: 'tarefa ajuda imprime a linha de uso do listar com --etiqueta', situacao: 'estendido', comando: 'node testar.mjs' }],
        ['ferramenta-resultado', 'techlead', { toolUseId: 'sim-b8', nome: 'mcp__arquiteta__decidir_teste', ok: true, ms: 35, resumo: 'teste da fase 7 decidido: testar.mjs (estendido)' }],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-b4', nome: 'mcp__arquiteta__executar_fase', input: { numero: 7 } }, 2000],
        ['ferramenta-inicio', 'executor', { toolUseId: 'sim-b5', nome: 'Edit', input: { file_path: '/home/jean/projetos/laboratorio/bin/tarefa.js' }, fase: 7 }, 7000],
        ['ferramenta-inicio', 'executor', { toolUseId: 'sim-b6', nome: 'Bash', input: { command: 'node testar.mjs; echo "EXIT=$?"' }, fase: 7 }, 6000],
        ['ferramenta-fim', 'executor', { toolUseId: 'sim-b6', saida: 'todos os casos passaram\nEXIT=0', erro: false, fase: 7 }, 1500],
        ['texto', 'executor', { texto: '**Fatos:** a linha de uso do `listar` em `bin/tarefa.js` cita `--etiqueta <nome>`. `node testar.mjs` saiu 0.', fase: 7 }, 3000],
        ['fase-fim', 'executor', { custoUsd: 0.09, resultado: '**Fatos:** a linha de uso do `listar` em `bin/tarefa.js` cita `--etiqueta <nome>`. `node testar.mjs` saiu 0.' }, 800],
        ['teste-da-fase', 'techlead', { numero: 7, comando: 'node testar.mjs', codigo: 0, ms: 1300 }, 1500],
        ['verificacao-da-fase', 'techlead', { numero: 7, resultados: [{ comando: 'npm run lint', codigo: 1, antes: 0 }, { comando: 'node testar.mjs', codigo: 0, antes: 0 }] }, 9000],
        ['ferramenta-resultado', 'techlead', { toolUseId: 'sim-b4', nome: 'mcp__arquiteta__executar_fase', ok: true, ms: 29000, resumo: 'fase 7: teste passou; verificação do projeto: npm run lint → 1 (antes 0, NOVO)' }],
        ['texto', 'techlead', { texto: 'O teste passou, mas o `npm run lint` passava antes da fase e falha agora: é falha nova e não fecho a fase assim. Recuso a tentativa e mando o dev rodar de novo com o lint limpo.', tipo: 'narracao' }, 3000],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-b7', nome: 'mcp__arquiteta__julgar_fase', input: { numero: 7, passou: false, padroes_conferidos: true, motivo: 'lint falha nova (passava antes)' } }, 2000],
        ['ferramenta-resultado', 'techlead', { toolUseId: 'sim-b7', nome: 'mcp__arquiteta__julgar_fase', ok: true, ms: 22, resumo: 'fase 7 recusada na tentativa 1: execute de novo com um complemento na instrução' }]
      ])
    ],
    a.criadaEm
  )
  writeFileSync(join(SESSOES, 'arq-vps-teste.jsonl'), jsonl.join('\n') + '\n', 'utf8')
}

// ---------------------------------------------------------------- 6. revisao: a Arquiteta fecha, com pendências
{
  const slugOrigem = 'laboratorio-2026-09-15-tarefas-vencidas-na-listagem'
  const slug = 'rein-2026-10-27-tarefas-vencidas-na-listagem'
  const { a, origem, destino } = baseDaViva({ slugOrigem, apelido: 'rein', slug, titulo: 'Tarefas vencidas na listagem', criadaEm: '2026-10-27T11:00:00.000Z', estado: 'revisao', agente: 'arquiteta', fasesAte: 6 })
  mkdirSync(join(destino, 'fases'), { recursive: true })
  for (const n of [1, 2, 3]) cpSync(join(origem, 'fases', `fase-${n}.diff`), join(destino, 'fases', `fase-${n}.diff`))
  cpSync(join(origem, 'REVIEW.md'), join(destino, 'REVIEW.md'))
  a.qa = { exigida: true, motivo: 'C1 a C6 se provam pela linha de comando', modelo: SONNET, rodada: 1 }
  gravarJson(join(destino, 'plano.json'), { fases: a.fases.map((f) => ({ numero: f.numero, nome: f.nome })), qa: { exigida: true, motivo: a.qa.motivo, modelo: SONNET } })
  // 28/10 (D1 da rodada 0): o registro que subir_preview grava; a QA entra no preview pelo login "preview", sem usuário nem senha.
  gravarJson(join(destino, 'preview-ativo.json'), { url: 'http://127.0.0.1:47850/preview/rein-2026-10-27-tarefas-vencidas-na-listagem/', entrada: 'http://127.0.0.1:47850/preview/rein-2026-10-27-tarefas-vencidas-na-listagem/#/inicio?demo=1', login: 'preview', subidoEm: '2026-10-27T11:38:00.000Z', repositorio: 'laboratorio' })
  a.triagens = 1
  a.totalReviewsFinais = 1
  // G.29 bloco 1b (decisão 9 do Jean): a documentação é da Arquiteta, por `documentar`, sem fase. A atividade criou um estado
  // novo de tarefa ("vencida"), e isso vira ADR na base de conhecimento; o snapshot do que o subagente mudou fica em fases/doc-1.diff.
  const DOC = { arquivo: 'docs/.IA/decisoes/0004-estado-vencida-na-listagem.md', motivo: 'A atividade criou o estado "vencida" na listagem (um quarto estado de tarefa) e o fechamento não pode dizer "nada a documentar": sem ADR a próxima atividade inventa um quinto estado de outro jeito.' }
  a.documentacoes = [
    {
      id: 'd-1',
      em: '2026-10-27T12:08:30.000Z',
      arquivos: [DOC.arquivo],
      instrucao: `Crie ${DOC.arquivo} no molde das ADRs da pasta: contexto (listar --vencidas), decisão (vencida é derivada de prazo < hoje em src/dominio.js:58, não é estado gravado), consequências (a marca "vencida" na linha e --ordem prazo).`,
      motivo: DOC.motivo,
      base: 'conhecimento',
      resumo: `${DOC.arquivo}: escrita a ADR com contexto, decisão e consequências, conferida em src/dominio.js e src/formatar.js. Nada deixado de fora.`,
      custoUsd: 0.04,
      diff: 'fases/doc-1.diff',
      modelo: SONNET
    }
  ]
  a.custoFasesUsd = 3.1
  a.custoConducaoUsd = 1.12
  gravarJson(join(destino, 'atividade.json'), a)
  writeFileSync(
    join(destino, 'fases', 'doc-1.diff'),
    [
      `diff --git a/${DOC.arquivo} b/${DOC.arquivo}`,
      'new file mode 100644',
      'index 0000000..3f1c2a9',
      '--- /dev/null',
      `+++ b/${DOC.arquivo}`,
      '@@ -0,0 +1,13 @@',
      '+# 0004 — "vencida" é derivada do prazo, não um estado gravado',
      '+',
      '+## Contexto',
      '+',
      '+`listar --vencidas` precisa separar o que passou do prazo. Gravar um quarto estado (`vencida`) ao lado de aberta, concluída e cancelada exigiria uma varredura diária e deixaria o arquivo mentir entre uma varredura e outra.',
      '+',
      '+## Decisão',
      '+',
      '+`vencida(tarefa, hoje)` em `src/dominio.js` é uma função: prazo menor que hoje e tarefa aberta. Nada é gravado; a listagem e `--ordem prazo` leem a função.',
      '+',
      '+## Consequências',
      '+',
      '+A marca "vencida" aparece na linha da listagem (`src/formatar.js`) e muda sozinha com a data. Um filtro novo por data segue o mesmo caminho: função no domínio, nunca estado novo.'
    ].join('\n') + '\n',
    'utf8'
  )

  gravarJson(join(destino, 'qa.json'), {
    rodada: 1,
    em: '2026-10-27T11:52:00.000Z',
    veredito: 'aprovado',
    // Cada critério passou pelo roteiro dele no preview; o texto do critério, encurtado, faz as vezes do "como" que a QA escreveria.
    criterios: a.criterios.map((c) => ({ id: c.id, resultado: 'passou', prova: `provas/qa/${c.id.toLowerCase()}/`, como: `Rodei o roteiro no preview e a saída bateu: ${c.texto.replace(/`/g, '').slice(0, 120)}…` })),
    notas: [{ nivel: 'nit', oQue: 'o aviso "N escondidas" usa singular mesmo com uma só tarefa escondida', onde: 'src/formatar.js', prova: 'provas/qa/notas/escondidas.txt' }]
  })
  writeFileSync(
    join(destino, 'QA.md'),
    `# QA · rodada 1: aprovado (${a.criterios.length} de ${a.criterios.length} critérios)\n\nTodos os critérios da SPEC passaram na prova pela linha de comando do preview. As provas estão em \`provas/qa/\`.\n\n## Notas fora dos critérios\n\n- nit · o aviso "N escondidas" usa singular mesmo com uma só tarefa escondida (src/formatar.js)\n`,
    'utf8'
  )
  gravarJson(join(destino, 'pendencias.json'), {
    pendencias: [
      { id: 'p-1', titulo: 'README: documentar que --vencidas não combina com --todas', motivo: 'O review final achou a afirmação errada no README. Corrigir é documentação, fora do que a SPEC prometeu e sem quebrar nenhum critério; vira atividade própria.', achados: ['a-2'], nivel: 'bloqueia', subAtividade: 'rein-2026-10-27-readme-vencidas-e-todas' },
      { id: 'p-2', titulo: 'Plural do aviso de tarefas escondidas', motivo: 'Dois nits de texto no aviso; nada quebra e a SPEC não fala do plural. Fica anotado para a próxima passagem pelo formatar.js.', achados: ['a-5', 'a-6'], nivel: 'nit', subAtividade: null }
    ]
  })
  // A sub-atividade que a pendência p-1 virou: registrada, na lista do projeto.
  const sub = join(ATIVIDADES, 'rein-2026-10-27-readme-vencidas-e-todas')
  mkdirSync(sub, { recursive: true })
  gravarJson(join(sub, 'atividade.json'), {
    apelido: 'rein',
    slug: 'rein-2026-10-27-readme-vencidas-e-todas',
    titulo: 'README: documentar que --vencidas não combina com --todas',
    objetivo: 'Registrada no fechamento de "Tarefas vencidas na listagem", pendência p-1.',
    estado: 'registrada',
    fases: [],
    criadaEm: '2026-10-27T12:05:00.000Z',
    origem: { slug, titulo: a.titulo },
    custoFasesUsd: 0
  })
  writeFileSync(join(sub, 'SPEC.md'), '# README: documentar que --vencidas não combina com --todas\n\nRegistrada, ainda sem plano.\n', 'utf8')

  const real = renomearSlug(linhas(join(origem, 'sessao.jsonl')), slugOrigem, slug, 'laboratorio', 'rein')
  // O review desta atividade achou um bloqueia no README (na história real virou a fase 7). Aqui o fechamento o decide de outro jeito:
  // é afirmação errada de documentação, não quebra critério da SPEC, e vai para as pendências com os dois nits.
  const review = marcar(real.slice(528, 597), 'arquiteta')
  const jsonl = encadear(
    [
      abertura('rein'),
      sint([uso('arquiteta', OPUS, 0.31, 0)]),
      marcar(real.slice(1, 16), 'arquiteta'),
      troca(a, 'techlead', SONNET, 'troca', 'executando', { sessao: 'fork' }),
      marcar(real.slice(16, 527), 'techlead'),
      sint([
        uso('techlead', SONNET, 0.18),
        ['texto', 'techlead', { texto: 'As seis fases passaram. Entrego para a QA provar C1 a C6.', tipo: 'marco' }],
        ['ferramenta-inicio', 'techlead', { toolUseId: 'sim-c1', nome: 'mcp__arquiteta__entregar_para_qa', input: {} }],
        ['atividade', 'techlead', { resumo: { projeto: 'rein', titulo: a.titulo, estado: 'qa', slug, fases: [], custoTotalUsd: 0 } }],
        ['ferramenta-resultado', 'techlead', { toolUseId: 'sim-c1', nome: 'mcp__arquiteta__entregar_para_qa', ok: true, ms: 40, resumo: 'estado: qa (rodada 1)' }]
      ]),
      troca(a, 'qa', SONNET, 'troca', 'qa', { sessao: 'nova' }),
      sint([
        uso('qa', SONNET, 0.05),
        ['texto', 'qa', { texto: 'Provo C1 a C6 pelo preview, na ordem da SPEC.', tipo: 'narracao' }],
        ['ferramenta-inicio', 'qa', { toolUseId: 'sim-c2', nome: 'mcp__arquiteta__testar_na_tela', input: { roteiro: 'C1 a C6' } }, 3000],
        ['ferramenta-resultado', 'qa', { toolUseId: 'sim-c2', nome: 'mcp__arquiteta__testar_na_tela', ok: true, ms: 52000, resumo: '6 roteiros rodados; todos passaram' }, 52000],
        ['ferramenta-inicio', 'qa', { toolUseId: 'sim-c3', nome: 'mcp__arquiteta__entregar_veredito_qa', input: { veredito: 'aprovado' } }, 2000],
        ['qa-veredito', 'qa', { veredito: 'aprovado', provados: a.criterios.length, total: a.criterios.length, rodada: 1 }],
        ['ferramenta-resultado', 'qa', { toolUseId: 'sim-c3', nome: 'mcp__arquiteta__entregar_veredito_qa', ok: true, ms: 55, resumo: 'aprovado: estado revisao' }]
      ]),
      // Item 8: o fechamento costuma ser a MESMA sessão do plano, retomada. Aqui (28/10) ela passou do teto de contexto, e a ponte abriu
      // uma NOVA (`sessao-nova` antes do `agente`) em vez de retomar — o chip "sessão nova (contexto 159 mil > 150 mil)" da perna.
      troca(a, 'arquiteta', OPUS, 'retomada', 'revisao', { momento: 'fechamento', sessao: 'nova' }, [['sessao-nova', 'arquiteta', { motivo: 'contexto-grande', papel: 'arquiteta', momento: 'fechamento', retomadaDescartada: 'sim-arquiteta-rein', razao: 'tokens', tokens: 159400, teto: 150000 }]]),
      sint([uso('arquiteta', OPUS, 0.22), ['texto', 'arquiteta', { texto: 'A QA aprovou os seis critérios. Faço o review final do diff contra a SPEC.', tipo: 'marco' }]]),
      review,
      sint([
        ['texto', 'arquiteta', { texto: 'O único `bloqueia` do review é de documentação (o README afirma que `--vencidas` combina com `--todas`) e não quebra critério da SPEC; os dois `nit` são de texto. Não abro fase: registro as duas pendências em lote, e a do README vira atividade própria.', tipo: 'marco' }, 4000],
        ['ferramenta-inicio', 'arquiteta', { toolUseId: 'sim-c4', nome: 'mcp__arquiteta__registrar_pendencias', input: { pendencias: [{ titulo: 'README: documentar que --vencidas não combina com --todas', registrar: true }, { titulo: 'Plural do aviso de tarefas escondidas', registrar: false }] } }, 3000],
        ['pendencias-registradas', 'arquiteta', { quantas: 2 }],
        ['ferramenta-resultado', 'arquiteta', { toolUseId: 'sim-c4', nome: 'mcp__arquiteta__registrar_pendencias', ok: true, ms: 120, resumo: '2 pendências gravadas; 1 registrada como atividade' }]
      ]),
      // G.29 item 10: no fechamento a Arquiteta tem teto de 2 observar_projeto; a 3ª a ponte recusa (linha mecânica na Frequência).
      sint([
        ['ferramenta-inicio', 'arquiteta', { toolUseId: 'sim-c5', nome: 'mcp__arquiteta__observar_projeto', input: { objetivo: 'como as ADRs da .IA estão escritas', comandos: ['ls docs/.IA/decisoes'] } }, 4000],
        ['ferramenta-resultado', 'arquiteta', { toolUseId: 'sim-c5', nome: 'mcp__arquiteta__observar_projeto', ok: true, ms: 21000, resumo: '3 ADRs no molde contexto/decisão/consequências' }, 21000],
        ['ferramenta-inicio', 'arquiteta', { toolUseId: 'sim-c6', nome: 'mcp__arquiteta__observar_projeto', input: { objetivo: 'onde vencida() é calculada', comandos: ['grep -n vencida src/dominio.js'] } }, 3000],
        ['ferramenta-resultado', 'arquiteta', { toolUseId: 'sim-c6', nome: 'mcp__arquiteta__observar_projeto', ok: true, ms: 17000, resumo: 'src/dominio.js:58 vencida(tarefa, hoje)' }, 17000],
        ['ferramenta-inicio', 'arquiteta', { toolUseId: 'sim-c7', nome: 'mcp__arquiteta__observar_projeto', input: { objetivo: 'como formatar.js marca a linha', comandos: ['grep -n vencida src/formatar.js'] } }, 3000],
        ['observacao-recusada', 'arquiteta', { papel: 'arquiteta', momento: 'fechamento', n: 3 }, 200],
        ['permissao-decidida', 'arquiteta', { toolName: 'mcp__arquiteta__observar_projeto', acao: 'estacionar', motivo: 'teto de 2 observações por perna (arquiteta/fechamento), chamada 3' }, 50],
        // G.29 bloco 1b (decisão 9): a estrutura nova (o estado "vencida") vira ADR pela própria Arquiteta, por `documentar`, sem fase.
        ['texto', 'arquiteta', { texto: 'A atividade criou o estado "vencida" na listagem e o fechamento não pode dizer "nada a documentar": escrevo a ADR na base de conhecimento por `documentar`, sem fase.', tipo: 'marco' }, 4000],
        ['ferramenta-inicio', 'arquiteta', { toolUseId: 'sim-c8', nome: 'mcp__arquiteta__documentar', input: { arquivos: [DOC.arquivo], base: 'conhecimento', motivo: DOC.motivo } }, 2000],
        ['documentacao-feita', 'arquiteta', { id: 'd-1', arquivos: [DOC.arquivo], mudados: [DOC.arquivo], modelo: SONNET, custoUsd: 0.04, ms: 38000 }, 38000],
        ['ferramenta-resultado', 'arquiteta', { toolUseId: 'sim-c8', nome: 'mcp__arquiteta__documentar', ok: true, ms: 38000, resumo: 'Documentação d-1 feita (base de conhecimento): docs/.IA/decisoes/0004-estado-vencida-na-listagem.md; snapshot em fases/doc-1.diff' }]
      ])
    ],
    a.criadaEm
  )
  writeFileSync(join(SESSOES, 'arq-rein.jsonl'), jsonl.join('\n') + '\n', 'utf8')

  // Item 19: a ponte grava os prompts de cada perna em `prompts/NN-<papel>[-<momento>].md`. Aqui, os dois primeiros, curtos,
  // no molde que a gaveta lê (as seções `## System prompt` e `## Prompt de abertura` recolhíveis).
  mkdirSync(join(destino, 'prompts'), { recursive: true })
  // 28/10: o revisor ganha um prompt por revisão (revisor-N): na gaveta aparece como "Prompt · Revisor 1".
  writeFileSync(
    join(destino, 'prompts', 'revisor-1.md'),
    `# Prompt do revisor 1

Gravado pela ponte ao abrir o review final (modelo ${OPUS}).

## System prompt

Você é o revisor. Lê o diff da atividade contra a SPEC e classifica cada achado: bloqueia, corrige, endurece ou nit. Não edita código.

## Prompt de abertura

Review final de "Tarefas vencidas na listagem". Critérios C1 a C6 na SPEC.md; diff em fases/. Devolva os achados com arquivo e linha.
`,
    'utf8'
  )
  writeFileSync(
    join(destino, 'prompts', '01-po.md'),
    `# Prompt da perna 01 · PO\n\nGravado pela ponte ao abrir a perna (modelo ${OPUS}).\n\n## System prompt\n\nVocê é a PO da Mikoshi. Lê o pedido do Jean e o projeto, escreve a SPEC (objetivo, dentro, fora, critérios com provaPor) e pede o ok dele.\nNão planeja fases, não escreve código. Pergunta só o que trava a SPEC; o que não trava vai junto no cartão do ok.\n\nFerramentas desta perna: estado_da_atividade, observar_projeto (teto 2), escrever_spec, pedir_ok_spec.\n\n## Prompt de abertura\n\nPedido do Jean: "Tarefas vencidas na listagem — quero ver as vencidas e ordenar por prazo."\n\nComece por \`estado_da_atividade\`. Leia o CLAUDE.md e a docs/.IA do projeto antes de escrever.\n`,
    'utf8'
  )
  writeFileSync(
    join(destino, 'prompts', '02-arquiteta-plano.md'),
    `# Prompt da perna 02 · Arquiteta · plano\n\nGravado pela ponte ao abrir a perna (modelo ${OPUS}, sessão nova).\n\n## System prompt\n\nVocê é a Arquiteta, no momento do PLANO. A SPEC está aprovada: divida em fases pequenas e independentes, cada uma com instrução, teste, padrões do projeto e como provar.\nDeclare \`paralelizavel\` quando as fases não dividem arquivo. Peça o ok do plano ao Jean.\n\n## Prompt de abertura\n\nSessão nova. Comece por \`estado_da_atividade\` e leia SPEC.md. Depois \`definir_fases\` e \`pedir_ok_plano\`.\n`,
    'utf8'
  )
}

console.log('fixtures vivas montadas')
