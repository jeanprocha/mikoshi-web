import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type EventoCru, linhasDe } from '../compartilhado/linhas.ts'
import { agoraDoChat, atorDaLinha, blocosDe, descricaoDaLinha, duracaoDaPerna, fasesEmCurso, filtrarPernas, nomeDaPerna, pernasDe, rotuloDaSessaoNova } from '../compartilhado/pernas.ts'
import { lerHistorico } from '../servidor/historico.ts'
import { EM_FECHAMENTO, raizTemporaria, VENCIDAS } from './apoio.ts'

const raiz = raizTemporaria()
let seq = 0
/** Um evento `s` segundos depois do zero (2026-10-28 10:00:00Z). */
const ev = (s: number, event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: new Date(Date.UTC(2026, 9, 28, 10, 0, s)).toISOString(), ...campos })
const T0 = Date.UTC(2026, 9, 28, 10, 0, 0)

// Uma atividade pequena do G.29: PO → Arquiteta (plano) → techlead (fase 1 com o dev) → QA; a QA ainda está com a bola.
const EVENTOS: EventoCru[] = [
  ev(0, 'agente', { papel: 'po', modelo: 'claude-opus-5', motivo: 'inicio', sessao: 'nova' }),
  ev(1, 'uso', { ator: 'po', modelo: 'claude-opus-5', custoEstimadoUsd: 0.1 }),
  ev(2, 'texto', { ator: 'po', tipo: 'marco', texto: 'SPEC escrita; peço o ok.' }),
  ev(3, 'pergunta', { ator: 'po', id: 'g1', tipo: 'gate-spec', texto: 'SPEC para aprovar' }),
  ev(30, 'resposta', { id: 'g1', tipo: 'gate-spec', aprovado: true, texto: 'ok' }),
  ev(31, 'agente', { papel: 'arquiteta', momento: 'plano', modelo: 'claude-opus-5', motivo: 'troca', sessao: 'nova' }),
  ev(32, 'uso', { modelo: 'claude-opus-5', custoEstimadoUsd: 0.2 }),
  ev(33, 'ferramenta-inicio', { ator: 'arquiteta', nome: 'mcp__arquiteta__observar_projeto', input: {} }),
  ev(34, 'ferramenta-inicio', { ator: 'arquiteta', nome: 'Read', input: { file_path: '/home/jean/projetos/lab/README.md' } }),
  ev(35, 'uso', { ator: 'arquiteta', modelo: 'claude-opus-5', custoEstimadoUsd: 0.05 }),
  ev(36, 'texto', { ator: 'arquiteta', tipo: 'marco', texto: 'Plano com 1 fase.' }),
  ev(60, 'agente', { papel: 'techlead', modelo: 'claude-sonnet-5', motivo: 'troca', sessao: 'fork' }),
  ev(61, 'ferramenta-inicio', { ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } }),
  ev(62, 'ferramenta-inicio', { ator: 'dev', nome: 'Edit', input: { file_path: '/home/jean/projetos/lab/src/a.js' }, fase: 1 }),
  ev(63, 'ferramenta-inicio', { ator: 'dev', nome: 'Bash', input: { command: 'node testar.mjs' }, fase: 1 }),
  ev(64, 'uso', { ator: 'dev', modelo: 'claude-sonnet-5', custoEstimadoUsd: 0.9, fase: 1 }),
  ev(65, 'texto', { ator: 'dev', texto: 'fiz', fase: 1 }),
  ev(70, 'fase-fim', { ator: 'dev', custoUsd: 0.3, resultado: 'ok' }),
  ev(71, 'teste-da-fase', { numero: 1, comando: 'node testar.mjs', codigo: 0 }),
  ev(72, 'uso', { ator: 'techlead', modelo: 'claude-sonnet-5', custoEstimadoUsd: 0.03 }),
  ev(73, 'texto', { ator: 'techlead', tipo: 'marco', texto: 'Fase 1 ok. Entrego para a QA.' }),
  ev(90, 'agente', { papel: 'qa', modelo: 'claude-haiku-4-5', motivo: 'troca' }),
  // As ferramentas MCP de quem conduz (testar_na_tela, observar_projeto) não viram linha (regra do normalizador); a fala, sim.
  ev(91, 'ferramenta-inicio', { ator: 'qa', nome: 'mcp__arquiteta__testar_na_tela', input: {} }),
  ev(92, 'texto', { ator: 'qa', tipo: 'narracao', texto: 'Provo C1 pela tela.' })
]

test('pernasDe: uma seção por evento agente, com papel, momento, modelo, sessão, início e fim', () => {
  const pernas = pernasDe(linhasDe(EVENTOS))
  assert.deepEqual(
    pernas.map((p) => [p.papel, p.momento, p.modelo, p.sessao]),
    [
      ['po', null, 'claude-opus-5', 'nova'],
      ['arquiteta', 'plano', 'claude-opus-5', 'nova'],
      ['techlead', null, 'claude-sonnet-5', 'fork'],
      ['qa', null, 'claude-haiku-4-5', null]
    ]
  )
  // O fim de cada perna é o início da seguinte; a última segue em curso.
  assert.deepEqual(
    pernas.map((p) => [p.inicio, p.fim]),
    [
      [pernas[0]!.inicio, pernas[1]!.inicio],
      [pernas[1]!.inicio, pernas[2]!.inicio],
      [pernas[2]!.inicio, pernas[3]!.inicio],
      [pernas[3]!.inicio, null]
    ]
  )
  assert.deepEqual(pernas.map((p) => nomeDaPerna(p)), ['PO', 'Arquiteta · plano', 'Techlead', 'QA'])
  // A abertura não é linha da seção; o resto é (o observar_projeto da Arquiteta não vira linha: só o Read e a fala).
  assert.deepEqual(pernas.map((p) => p.linhas.length), [3, 2, 5, 1])
  assert.ok(pernas.every((p) => p.linhas.every((l) => l.tipo !== 'agente')))
})

test('duração da perna: fechada é fixa; em curso corre até agora; sem agora, vai até a última linha', () => {
  const pernas = pernasDe(linhasDe(EVENTOS))
  assert.equal(duracaoDaPerna(pernas[0]!, T0 + 999_000), 31_000)
  assert.equal(duracaoDaPerna(pernas[1]!, null), 29_000)
  assert.equal(duracaoDaPerna(pernas[3]!, T0 + 100_000), 10_000, 'em curso: até agora')
  assert.equal(duracaoDaPerna(pernas[3]!, null), 2_000, 'sem agora: até a última linha dela')
  // A conclusão fecha a última perna, mesmo sem perna seguinte.
  const fechada = pernasDe(linhasDe([ev(0, 'agente', { papel: 'arquiteta', momento: 'fechamento', motivo: 'troca' }), ev(5, 'aviso', { tipo: 'concluida', texto: 'Pronto.' })]))
  assert.equal(fechada[0]!.fim, fechada[0]!.linhas[0]!.em)
  assert.equal(duracaoDaPerna(fechada[0]!, T0 + 999_000), 5_000)
})

test('custo da perna: a soma dos uso do papel que conduz naquele trecho; o do dev não entra; sem uso é null', () => {
  const pernas = pernasDe(linhasDe(EVENTOS))
  assert.deepEqual(
    pernas.map((p) => p.custoUsd),
    // PO: 0,10. Arquiteta: o uso sem `ator` é de quem conduz (0,20) + 0,05. Techlead: 0,03 (o 0,90 do dev fica no fase-fim). QA: nenhum.
    [0.1, 0.25, 0.03, null]
  )
})

test('JSONL sem evento agente (a Arquiteta de antes do G.29) cai numa seção única "Arquiteta"', () => {
  const ls = linhasDe(lerHistorico(raiz, VENCIDAS, 0, 100000)!.eventos)
  const pernas = pernasDe(ls)
  assert.equal(pernas.length, 1)
  const p = pernas[0]!
  assert.deepEqual([p.abertura, p.papel, p.momento, p.sessao, p.custoUsd, nomeDaPerna(p)], [null, 'arquiteta', null, null, null, 'Arquiteta'])
  assert.equal(p.inicio, ls.find((l) => l.em)?.em, 'começa na primeira linha com hora')
  assert.equal(p.linhas.length, ls.length)
  assert.ok(p.fim !== null, 'a conclusão fecha a perna única')
  assert.deepEqual(pernasDe([]), [])
})

test('a viva rein (fixture): quatro pernas, com momento, sessão e custo; o fechamento nasceu de sessão nova por contexto grande', () => {
  const pernas = pernasDe(linhasDe(lerHistorico(raiz, EM_FECHAMENTO, 0, 100000)!.eventos))
  assert.deepEqual(
    pernas.map((p) => [nomeDaPerna(p), p.sessao, p.custoUsd]),
    [
      ['Arquiteta · plano', 'nova', 0.31],
      ['Techlead', 'fork', 0.18],
      ['QA', 'nova', 0.05],
      ['Arquiteta · fechamento', 'nova', 0.22]
    ]
  )
  // 28/10: o `sessao-nova` que a ponte grava antes do `agente` vira o chip da perna.
  assert.deepEqual(pernas.map((p) => p.sessaoNova?.motivo ?? null), [null, null, null, 'contexto-grande'])
  assert.equal(rotuloDaSessaoNova(pernas[3]!.sessaoNova!), 'sessão nova (contexto 159 mil > 150 mil)')
  assert.equal(pernas[3]!.fim, null, 'o fechamento está em curso')
})

test('atorDaLinha e o filtro por papel', () => {
  const pernas = pernasDe(linhasDe(EVENTOS))
  const tl = pernas[2]!
  assert.deepEqual(
    tl.linhas.map((l) => atorDaLinha(l, tl.papel)),
    // executar_fase (início de fase) é do techlead; Edit+Bash e a fala são do dev; o fase-fim é do dev; a fala final é do techlead.
    ['techlead', 'executor', 'executor', 'executor', 'techlead']
  )
  assert.deepEqual(
    pernas[0]!.linhas.map((l) => atorDaLinha(l, 'po')),
    ['po', 'po', 'jean']
  )
  // Só o dev: fica a perna do techlead, com as linhas dele; as outras somem (a da QA, em curso, não é do papel escolhido).
  const soDev = filtrarPernas(pernas, new Set(['executor']), null)
  assert.deepEqual(soDev.map((p) => [p.papel, p.linhas.length]), [['techlead', 3]])
  // Só a QA: a perna dela, com a fala.
  const soQa = filtrarPernas(pernas, new Set(['qa']), null)
  assert.deepEqual(soQa.map((p) => [p.papel, p.linhas.length]), [['qa', 1]])
  // Por fase: só as linhas da fase 1, e só as pernas que as têm (a fala do techlead depois do fase-fim ainda é da fase 1: a vez volta a ele dentro dela).
  const fase1 = filtrarPernas(pernas, null, 1)
  assert.deepEqual(fase1.map((p) => [p.papel, p.linhas.length]), [['techlead', 5]])
  // Sem filtro, tudo volta, inclusive uma perna recém-aberta sem linha.
  const comVazia = pernasDe(linhasDe([...EVENTOS, ev(95, 'agente', { papel: 'arquiteta', momento: 'fechamento', motivo: 'troca' })]))
  assert.equal(filtrarPernas(comVazia, null, null).length, 5)
  assert.equal(filtrarPernas(comVazia, new Set(['arquiteta']), null).at(-1)?.linhas.length, 0, 'a última perna fica mesmo vazia quando o papel é o escolhido')
})

test('blocosDe: os marcos soltos e cada corrida de mecânicas num bloco com a contagem de passos', () => {
  const pernas = pernasDe(linhasDe(EVENTOS))
  const blocos = blocosDe(pernas[2]!.linhas)
  assert.deepEqual(
    blocos.map((b) => (b.tipo === 'marco' ? ['marco', b.linha.tipo] : ['mecanicos', b.linhas.length, b.passos])),
    // fase-inicio (marco), [Edit+Bash agrupados = 2 passos, fala solta do dev = 1] = 3 passos, fase-fim (marco), fala do techlead (marco).
    [['marco', 'fase-inicio'], ['mecanicos', 2, 3], ['marco', 'fase-fim'], ['marco', 'fala']]
  )
  assert.deepEqual(blocosDe([]), [])
})

test('fasesEmCurso: começou e não terminou', () => {
  const ls = linhasDe(EVENTOS)
  assert.deepEqual([...fasesEmCurso(ls)], [])
  const aberta = linhasDe(EVENTOS.slice(0, 15))
  assert.deepEqual([...fasesEmCurso(aberta)], [1])
})

test('agoraDoChat e descricaoDaLinha: o passo da vez numa frase e desde quando', () => {
  const t = (s: number) => new Date(T0 + s * 1000).toISOString()
  assert.equal(agoraDoChat([]), null)
  // A ferramenta que roda: o relógio conta do começo dela, não do começo do grupo.
  const rodando = linhasDe([ev(0, 'texto', { ator: 'jean', texto: 'oi' }), ev(2, 'ferramenta-inicio', { ator: 'claude', toolUseId: 'a', nome: 'Read', input: { file_path: 'x.md' } }), ev(5, 'ferramenta-fim', { toolUseId: 'a', ok: true, ms: 1000 }), ev(7, 'ferramenta-inicio', { ator: 'claude', toolUseId: 'b', nome: 'Bash', input: { command: 'cat y.md' } })])
  assert.deepEqual(agoraDoChat(rodando), { fazendo: 'Bash cat y.md', desde: t(7) })
  // A ferramenta já voltou: pensando, desde o fim dela.
  const voltou = linhasDe([ev(2, 'ferramenta-inicio', { ator: 'claude', toolUseId: 'c', nome: 'Read', input: { file_path: 'x.md' } }), ev(5, 'ferramenta-fim', { toolUseId: 'c', ok: true, ms: 3000 })])
  assert.deepEqual(agoraDoChat(voltou), { fazendo: 'pensando', desde: t(5) })
  assert.deepEqual(agoraDoChat(linhasDe([ev(9, 'texto', { ator: 'jean', texto: 'faz isso' })])), { fazendo: 'lendo a sua mensagem', desde: t(9) })
  assert.deepEqual(agoraDoChat(linhasDe([ev(9, 'texto', { ator: 'claude', texto: 'Vou ler.' })])), { fazendo: 'pensando', desde: t(9) })

  const ls = linhasDe(EVENTOS)
  const por = (tipo: string) => ls.find((l) => l.tipo === tipo)!
  assert.equal(descricaoDaLinha(por('fase-inicio')), 'começou a fase 1 · Fase 1')
  assert.equal(descricaoDaLinha(por('fase-fim')), 'fase 1 terminou: teste passou')
  assert.equal(descricaoDaLinha(por('gate')), 'o Jean aprovou (spec)')
  assert.equal(descricaoDaLinha(por('pergunta')), 'perguntou: SPEC para aprovar')
  assert.equal(descricaoDaLinha(por('fala')), 'SPEC escrita; peço o ok.')
  const ferr = ls.find((l) => l.tipo === 'ferramentas' && l.ator === 'executor')!
  assert.equal(descricaoDaLinha(ferr), 'Bash node testar.mjs')
})

test('o chip da sessão nova diz o porquê: contexto com os números, ou o motivo em palavras', () => {
  const s = (motivo: string, extra: object = {}) => rotuloDaSessaoNova({ motivo, razao: null, tokens: null, teto: null, ...extra })
  assert.equal(s('contexto-grande', { razao: 'tokens', tokens: 159400, teto: 150000 }), 'sessão nova (contexto 159 mil > 150 mil)')
  assert.equal(s('contexto-grande', { razao: 'podado' }), 'sessão nova (contexto compactado)')
  assert.equal(s('contexto-grande', { tokens: 171000 }), 'sessão nova (contexto 171 mil)')
  assert.equal(s('retomada-falhou'), 'sessão nova (a retomada falhou)')
  assert.equal(s('papel-diferente'), 'sessão nova (a sessão era de outro papel)')
  assert.equal(s('motivo-que-a-tela-nao-conhece'), 'sessão nova (motivo que a tela nao conhece)', 'motivo novo da ponte não derruba a tela')
})

// E2: a Conversa de projeto não tem evento `agente`: a perna única é do Claude, não da Arquiteta.
test('E2: sem agente, a perna única é de quem conduz — o Claude da Conversa; o filtro e a descrição conhecem permissão e turno-fim', () => {
  const ls = linhasDe([
    ev(200, 'texto', { ator: 'jean', texto: 'oi' }),
    ev(201, 'texto', { ator: 'claude', texto: 'olá' }),
    ev(202, 'ferramenta-inicio', { ator: 'claude', toolUseId: 'a', nome: 'Bash', input: { command: 'ls' } }),
    ev(203, 'permissao-pedida', { ator: 'claude', toolName: 'Write', classe: 'escrita', motivo: 'fora do repo', resumo: 'Write x.md' }),
    ev(204, 'turno-fim', { ator: 'claude', subtype: 'success', custoUsd: 0.43, duracaoMs: 70213, turnos: 4, interrompido: false, erro: null })
  ])
  const pernas = pernasDe(ls)
  assert.equal(pernas.length, 1)
  const p = pernas[0]!
  assert.deepEqual([p.abertura, p.papel, nomeDaPerna(p)], [null, 'claude', 'Claude'], 'o papel é o do primeiro condutor que fala (o Jean não conduz)')
  assert.equal(p.linhas.length, 5)
  assert.deepEqual(p.linhas.map((l) => atorDaLinha(l, p.papel)), ['jean', 'claude', 'claude', 'claude', 'claude'])
  assert.equal(descricaoDaLinha(p.linhas[3]!), 'permissão Write: espera você · Write x.md')
  assert.equal(descricaoDaLinha(p.linhas[4]!), 'turno terminou · US$ 0,43 · 70 s')
  assert.equal(descricaoDaLinha(linhasDe([ev(205, 'turno-fim', { ator: 'claude', interrompido: true })])[0]!), 'turno interrompido')
  assert.equal(descricaoDaLinha(linhasDe([ev(206, 'turno-fim', { ator: 'claude', erro: 'a query caiu' })])[0]!), 'turno terminou com erro: a query caiu')
  // Só o Jean no filtro: a perna do Claude fica (é a em curso) com a linha dele.
  const soJean = filtrarPernas(pernas, new Set(['jean']), null)
  assert.equal(soJean[0]?.linhas.length, 1)
  // Os blocos: a fala à vista, as ferramentas e o turno-fim recolhidos.
  assert.deepEqual(blocosDe(p.linhas).map((b) => b.tipo), ['marco', 'marco', 'mecanicos', 'marco', 'mecanicos'])
})

test('a resposta por prazo é descrita como a Arquiteta seguindo a recomendação, nunca "o Jean respondeu"', () => {
  const ls = linhasDe([{ seq: 0, event: 'pergunta', id: 'p1', tipo: 'pergunta', texto: 'Qual?', em: '2026-12-14T10:00:00.000Z' }, { seq: 1, event: 'resposta', id: 'p1', tipo: 'pergunta', texto: 'O prazo de 15 min venceu sem resposta do Jean: a Arquiteta segue a recomendação ("Opção A"). Não é resposta dele.', aprovado: false, respondidoPor: 'prazo', em: '2026-12-14T10:15:00.000Z' }])
  const d = descricaoDaLinha(ls[1]!)
  assert.match(d, /o prazo venceu e a Arquiteta seguiu a recomendação, sem o Jean: Opção A/)
  assert.doesNotMatch(d, /o Jean respondeu/)
})
