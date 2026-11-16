import assert from 'node:assert/strict'
import { test } from 'node:test'
import { custoDoUso, ehMecanica, emOrdem, linhasDe, medidasDasFases, Normalizador, type EventoCru } from '../compartilhado/linhas.ts'
import { eventosDaConversa } from '../servidor/conversa.ts'
import { lerHistorico } from '../servidor/historico.ts'
import { LAB, raizTemporaria, VENCIDAS } from './apoio.ts'

const raiz = raizTemporaria()
let seq = 0
const ev = (event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: new Date(Date.UTC(2026, 9, 16, 4, 0, seq)).toISOString(), ...campos })
const arq = (nome: string, input: object = {}) => ev('ferramenta-inicio', { nome: `mcp__arquiteta__${nome}`, input })

test('atividade real do backlog: fases, testes, review e conclusão', () => {
  const h = lerHistorico(raiz, VENCIDAS, 0, 100000)!
  const ls = linhasDe(h.eventos, new Map([[1, 'vencida() no domínio']]))
  const conta = (t: string) => ls.filter((l) => l.tipo === t).length
  assert.equal(conta('fase-inicio'), 8, 'sete fases, a 3 em duas tentativas')
  assert.equal(conta('fase-fim'), 8)
  assert.equal(conta('review'), 2)
  assert.equal(conta('conclusao'), 1)
  const t3 = ls.filter((l) => l.tipo === 'fase-inicio' && l.fase === 3)
  assert.deepEqual(t3.map((l) => l.tipo === 'fase-inicio' && l.tentativa), [1, 2])
  const c = ls.find((l) => l.tipo === 'conclusao')
  assert.ok(c?.tipo === 'conclusao' && c.custo && c.custo.total > 5, 'custo-final grudado na conclusão')
  assert.equal(ls.find((l) => l.tipo === 'fase-inicio')?.tipo === 'fase-inicio' && ls.find((l) => l.tipo === 'fase-inicio')!.nome, 'vencida() no domínio')
})

test('medidas por fase: a tentativa mais recente vale', () => {
  const ls = linhasDe(lerHistorico(raiz, VENCIDAS, 0, 100000)!.eventos)
  const m = medidasDasFases(ls)
  assert.equal(m['3']?.tentativa, 2)
  assert.equal(m['3']?.codigo, 0)
  assert.ok((m['1']?.ms ?? 0) > 1000)
})

test('quem fala: executor na fase, revisor de fundo fora dela, arquiteta no texto com tipo', () => {
  const n = new Normalizador()
  for (const e of [
    arq('executar_fase', { numero: 1 }),
    ev('ferramenta-inicio', { nome: 'Bash', input: { command: 'node testar.mjs' } }),
    ev('ferramenta-inicio', { nome: 'Read', input: { file_path: '/home/jean/projetos/lab/src/a.js' } }),
    ev('texto', { texto: 'fiz' }),
    ev('fase-fim', { custoUsd: 0.2, resultado: 'ok' }),
    ev('teste-da-fase', { numero: 1, comando: 'node testar.mjs', codigo: 0 }),
    ev('ferramenta-inicio', { nome: 'Bash', input: { command: 'git diff' } }),
    ev('texto', { texto: 'parcial ok' }),
    ev('texto', { texto: 'Fase 1 passou.', tipo: 'narracao' })
  ])
    n.empurrar(e)
  const ls = n.linhas
  const g = ls[1]
  assert.ok(g?.tipo === 'ferramentas' && g.ator === 'executor' && g.itens.length === 2 && g.itens[1]?.alvo === 'src/a.js', 'Bash e Read agrupados, caminho do projeto encurtado')
  assert.ok(ls[2]?.tipo === 'fala' && ls[2].ator === 'executor')
  assert.ok(ls[3]?.tipo === 'fase-fim' && ls[3].codigo === 0 && ls[3].comando === 'node testar.mjs', 'teste-da-fase completa o fim da fase')
  assert.ok(ls[4]?.tipo === 'ferramentas' && ls[4].ator === 'revisor')
  assert.ok(ls[5]?.tipo === 'fala' && ls[5].ator === 'revisor')
  assert.ok(ls[6]?.tipo === 'fala' && ls[6].ator === 'arquiteta')
})

test('mudança troca o objeto da linha (para o React comparar por referência)', () => {
  const n = new Normalizador()
  n.empurrar(arq('executar_fase', { numero: 2 }))
  n.empurrar(ev('ferramenta-inicio', { nome: 'Bash', input: { command: 'ls' } }))
  const antes = n.linhas
  const grupo = antes[1]
  n.empurrar(ev('ferramenta-inicio', { nome: 'Bash', input: { command: 'pwd' } }))
  assert.notEqual(n.linhas, antes)
  assert.notEqual(n.linhas[1], grupo)
  assert.equal(antes[1], grupo, 'o array antigo não muda')
})

test('ok do merge: a pergunta é um gate e a resposta vira a linha do merge', () => {
  const ls = linhasDe([
    ev('pergunta', { id: '5', tipo: 'gate-merge', texto: 'Merge na base' }),
    ev('resposta', { id: '5', tipo: 'gate-merge', texto: 'pode', aprovado: true }),
    ev('resposta', { tipo: 'gate-plano', aprovado: false, texto: 'mude' })
  ])
  assert.ok(ls[0]?.tipo === 'pergunta' && ls[0].gate)
  assert.ok(ls[1]?.tipo === 'gate' && ls[1].alvo === 'merge' && ls[1].aprovado)
  assert.ok(ls[2]?.tipo === 'gate' && ls[2].alvo === 'plano' && !ls[2].aprovado)
})

test('ok da SPEC: a pergunta é um gate e a resposta vira a linha da SPEC', () => {
  const ls = linhasDe([
    ev('pergunta', { id: '6', tipo: 'gate-spec', texto: 'SPEC' }),
    ev('resposta', { id: '6', tipo: 'gate-spec', texto: 'rota pública', aprovado: false }),
    ev('resposta', { id: '7', tipo: 'gate-spec', texto: 'ok', aprovado: true })
  ])
  assert.ok(ls[0]?.tipo === 'pergunta' && ls[0].gate)
  assert.ok(ls[1]?.tipo === 'gate' && ls[1].alvo === 'spec' && !ls[1].aprovado)
  assert.ok(ls[2]?.tipo === 'gate' && ls[2].alvo === 'spec' && ls[2].aprovado)
})

test('pergunta e resposta, gate prévio', () => {
  const ls = linhasDe([
    ev('resposta', { tipo: 'gate-plano', aprovado: true, previa: true, texto: 'ok' }),
    arq('executar_fase', { numero: 4 }),
    ev('pergunta', { id: '99', tipo: 'pergunta', texto: 'E agora?', opcoes: ['A', 'B'], recomendacao: 'A' }),
    ev('resposta', { id: '99', tipo: 'pergunta', texto: 'A', aprovado: false })
  ])
  assert.ok(ls[0]?.tipo === 'gate' && ls[0].previa)
  assert.ok(ls[2]?.tipo === 'pergunta' && ls[2].perguntaId === '99' && ls[2].fase === 4 && ls[2].recomendacao === 'A')
  assert.ok(ls[3]?.tipo === 'resposta' && ls[3].texto === 'A')
})

test('ordem de hora com empate estável', () => {
  const a = linhasDe([ev('texto', { texto: 'b', tipo: 'marco', em: '2026-10-16T04:00:05Z' }), ev('texto', { texto: 'a', tipo: 'marco', em: '2026-10-16T04:00:01Z' }), ev('texto', { texto: 'c', tipo: 'marco', em: '2026-10-16T04:00:05Z' })])
  assert.deepEqual(emOrdem(a).map((l) => l.tipo === 'fala' && l.texto), ['a', 'b', 'c'])
})

test('viva: a pergunta aberta fica na fase em curso', () => {
  const ls = linhasDe(lerHistorico(raiz, LAB, 0, 100000)!.eventos)
  const p = ls.at(-1)
  assert.ok(p?.tipo === 'pergunta' && p.fase === 4)
})

test('G.29: o evento agente vira uma linha de marco, e a bola muda de mãos para o que vem depois', () => {
  const n = new Normalizador()
  for (const e of [
    ev('agente', { ator: 'arquiteta', papel: 'arquiteta', modelo: 'claude-opus-5', motivo: 'inicio' }),
    ev('texto', { texto: 'Plano pronto.', tipo: 'marco', ator: 'arquiteta' }),
    ev('agente', { ator: 'techlead', papel: 'techlead', modelo: 'claude-sonnet-5', motivo: 'troca' }),
    ev('texto', { texto: 'Começo pela fase 1.', tipo: 'narracao', ator: 'techlead' }),
    ev('agente', { papel: 'qa', modelo: 'claude-sonnet-5', motivo: 'troca' }),
    // Sem `ator` no evento: o texto com tipo é de quem conduz, e quem conduz agora é a QA.
    ev('texto', { texto: 'Provo C1.', tipo: 'marco' })
  ])
    n.empurrar(e)
  const ls = n.linhas
  assert.deepEqual(ls.map((l) => l.tipo), ['agente', 'fala', 'agente', 'fala', 'agente', 'fala'])
  const trocas = ls.filter((l) => l.tipo === 'agente').map((l) => l.tipo === 'agente' && [l.papel, l.modelo, l.motivo])
  assert.deepEqual(trocas, [['arquiteta', 'claude-opus-5', 'inicio'], ['techlead', 'claude-sonnet-5', 'troca'], ['qa', 'claude-sonnet-5', 'troca']])
  assert.deepEqual(ls.filter((l) => l.tipo === 'fala').map((l) => l.tipo === 'fala' && l.ator), ['arquiteta', 'techlead', 'qa'])
})

test('item 22: a linha agente traz momento, sessão e o custo dos uso do papel; o uso de outro papel não entra', () => {
  const n = new Normalizador()
  for (const e of [
    ev('uso', { ator: 'arquiteta', custoEstimadoUsd: 9 }), // antes de qualquer perna: não há onde somar
    ev('agente', { papel: 'arquiteta', momento: 'plano', sessao: 'nova', modelo: 'claude-opus-5', motivo: 'inicio' }),
    ev('uso', { ator: 'arquiteta', custoEstimadoUsd: 0.2 }),
    ev('uso', { custoEstimadoUsd: 0.1 }), // sem ator: de quem conduz
    ev('uso', { ator: 'dev', custoEstimadoUsd: 5, fase: 1 }),
    ev('uso', { ator: 'arquiteta', custoEstimadoUsd: 'x' }), // torto: ignorado
    ev('agente', { papel: 'techlead', sessao: 'fork', modelo: 'claude-sonnet-5', motivo: 'troca' }),
    ev('uso', { ator: 'arquiteta', custoEstimadoUsd: 7 }), // de outro papel durante a perna do techlead: não é dele
    ev('agente', { papel: 'qa', sessao: 'torta', momento: '', motivo: 'troca' })
  ])
    n.empurrar(e)
  const pernas = n.linhas.filter((l) => l.tipo === 'agente').map((l) => l.tipo === 'agente' && [l.papel, l.momento, l.sessao, l.custoUsd])
  assert.deepEqual(pernas, [
    ['arquiteta', 'plano', 'nova', 0.30000000000000004],
    ['techlead', null, 'fork', null],
    ['qa', null, null, null]
  ])
  assert.equal(n.linhas.length, 3, 'uso não vira linha')
})

test('G.29: PO, techlead e QA são atores; dev é o executor; o dev devolve a vez a quem conduz', () => {
  const n = new Normalizador()
  for (const e of [
    ev('agente', { papel: 'techlead', modelo: 'claude-sonnet-5', motivo: 'troca' }),
    ev('ferramenta-inicio', { nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 }, ator: 'techlead' }),
    ev('ferramenta-inicio', { nome: 'Bash', input: { command: 'node testar.mjs' }, ator: 'dev' }),
    ev('texto', { texto: 'fiz a fase', ator: 'dev' }),
    ev('fase-fim', { ator: 'dev', custoUsd: 0.1, resultado: 'ok' }),
    // Depois do dev, a vez volta ao techlead, não à Arquiteta.
    ev('texto', { texto: 'Confere com o diff.', tipo: 'narracao' }),
    ev('texto', { texto: 'falei como PO', tipo: 'marco', ator: 'po' }),
    ev('pergunta', { id: 'q1', tipo: 'pergunta', texto: 'Qual dos dois?', ator: 'po' })
  ])
    n.empurrar(e)
  const ls = n.linhas
  const g = ls.find((l) => l.tipo === 'ferramentas')
  assert.ok(g?.tipo === 'ferramentas' && g.ator === 'executor', 'dev lido como executor')
  const falas = ls.filter((l) => l.tipo === 'fala').map((l) => l.tipo === 'fala' && [l.ator, l.texto])
  assert.deepEqual(falas, [['executor', 'fiz a fase'], ['techlead', 'Confere com o diff.'], ['po', 'falei como PO']])
  const p = ls.find((l) => l.tipo === 'pergunta')
  assert.ok(p?.tipo === 'pergunta' && p.ator === 'po')
})

test('G.29: as falas do condutor são marcos; a do dev e a do revisor, mecânicas; JSONL sem ator segue como antes', () => {
  const ls = linhasDe([
    ev('agente', { papel: 'techlead', modelo: 'claude-sonnet-5', motivo: 'troca' }),
    ev('texto', { texto: 'solto do techlead', ator: 'techlead' }),
    ev('texto', { texto: 'solto da QA', ator: 'qa' }),
    ev('texto', { texto: 'solto do dev', ator: 'dev' }),
    ev('texto', { texto: 'solto do observador', ator: 'observador' })
  ])
  const mecanica = ls.filter((l) => l.tipo === 'fala').map((l) => [l.tipo === 'fala' && l.ator, ehMecanica(l)])
  assert.deepEqual(mecanica, [['techlead', false], ['qa', false], ['executor', true], ['revisor', true]])
  // Sem o campo, a regra de antes: fora de fase e sem tipo, quem fala é o revisor de fundo.
  const velho = linhasDe([ev('texto', { texto: 'antigo' }), ev('texto', { texto: 'antigo com tipo', tipo: 'marco' })])
  assert.deepEqual(velho.map((l) => l.tipo === 'fala' && l.ator), ['revisor', 'arquiteta'])
})

test('G.29: veredito da QA, triagem e pendências viram marcos de quem os produziu', () => {
  const ls = linhasDe([
    ev('qa-veredito', { veredito: 'reprovado', provados: 3, total: 4, rodada: 1 }),
    ev('triagem-pedida', { motivo: 'O achado a-3 bloqueia o C5.' }),
    ev('triagem-respondida', { decisao: 'fase' }),
    ev('pendencias-registradas', { quantas: 2 }),
    ev('pendencias-registradas', { quantas: 0 }),
    ev('qa-veredito', { veredito: 'talvez' }),
    // 30/10 (avaliação dos agentes): a conta é só de tela/API quando a SPEC tem critérios de código; e os roteiros aprendidos viram marco.
    ev('qa-veredito', { veredito: 'aprovado', provados: 2, total: 2, deCodigo: 3, rodada: 1 }),
    ev('qa-roteiros', { rodada: 1, nomes: ['Nova OS', 'Editar itens'], naFicha: true, novos: ['Nova OS'], atualizados: ['Editar itens'] }),
    ev('qa-roteiros', { rodada: 1, nomes: ['Abrir OS por id'], naFicha: false }),
    ev('qa-roteiros', { rodada: 1, nomes: [] })
  ])
  const m = ls.map((l) => l.tipo === 'fala' && [l.ator, l.marco, l.texto])
  assert.deepEqual(m, [
    ['qa', true, 'Veredito da QA: reprovado — 3 de 4 critérios provados.'],
    ['techlead', true, 'Pediu triagem à Arquiteta: O achado a-3 bloqueia o C5.'],
    ['arquiteta', true, 'Respondeu a triagem: fase.'],
    ['arquiteta', true, 'Registrou 2 pendências para depois.'],
    ['arquiteta', true, 'Não ficou pendência para depois.'],
    ['qa', true, 'Veredito da QA: aprovado — 2 de 2 critérios de tela/API provados (3 de código com o review).'],
    ['qa', true, 'QA gravou 2 roteiro(s) de tela na ficha do projeto: Nova OS, Editar itens.'],
    ['qa', true, 'QA aprendeu 1 roteiro(s) de tela (Abrir OS por id), mas a ficha do projeto não foi atualizada.']
  ])
})

test('G.29 bloco 1b: a correção do techlead e a documentação da Arquiteta viram marcos; sem fase ou sem arquivo, nada', () => {
  const ls = linhasDe([
    ev('correcao-do-techlead', { ator: 'techlead', fases: [7], motivo: 'a fase 4 esqueceu a linha de uso', restantes: 2 }),
    ev('correcao-do-techlead', { fases: [8, 9], restantes: 0 }),
    ev('correcao-do-techlead', { fases: [] }),
    ev('documentacao-feita', { ator: 'arquiteta', id: 'd-1', arquivos: ['docs/.IA/decisoes/0004.md', 'CLAUDE.md'], custoUsd: 0.04, ms: 38000 }),
    ev('documentacao-feita', { id: 'd-2', arquivos: [] })
  ])
  assert.deepEqual(
    ls.map((l) => l.tipo === 'fala' && [l.ator, l.marco, l.texto]),
    [
      ['techlead', true, 'Abriu a fase 7 de correção por conta própria: a fase 4 esqueceu a linha de uso (restam 2)'],
      ['techlead', true, 'Abriu as fases 8, 9 de correção por conta própria. (nenhuma correção própria restante: a próxima é triagem)'],
      ['arquiteta', true, 'Documentou d-1: `docs/.IA/decisoes/0004.md`, `CLAUDE.md` (US$ 0,04).']
    ]
  )
  assert.ok(ls.every((l) => !ehMecanica(l)), 'os dois são marcos, não detalhe')
})

test('15/11: a documentação de fundo conta as lições para a Mikoshi e o ensaio; o recado ao projeto é uma linha só', () => {
  const texto = (e: EventoCru) => linhasDe([e]).map((l) => l.tipo === 'fala' && l.texto)
  const doc = { arquivos: ['docs/.IA/README.md'], repositorio: 'api', commit: 'abcdef123456', push: true }
  assert.deepEqual(texto(ev('documentacao', doc)), ['O agente de documentação escreveu a base de conhecimento em api: 1 arquivo — `docs/.IA/README.md` (commit abcdef1, publicado).'], 'sem lições, a linha é a de sempre')
  assert.deepEqual(texto(ev('documentacao', { ...doc, licoes: 0 })), ['O agente de documentação escreveu a base de conhecimento em api: 1 arquivo — `docs/.IA/README.md` (commit abcdef1, publicado).'])
  assert.match(String(texto(ev('documentacao', { ...doc, licoes: 1 }))[0]), /publicado\) · 1 lição para a Mikoshi\.$/)
  assert.match(String(texto(ev('documentacao', { ...doc, licoes: 3 }))[0]), /· 3 lições para a Mikoshi\.$/)
  assert.match(String(texto(ev('documentacao', { ...doc, ensaio: true }))[0]), /^O agente de documentação \(ensaio\) escreveu a base de conhecimento em api:/)

  const recado = { slug: 'x', apelido: 'rein', recado: 2, pendencias: 1 }
  assert.deepEqual(texto(ev('recado-ao-projeto', { ...recado, enfileirado: true, subiu: true })), ['O agente de documentação deixou o recado ao chat do projeto: 2 fatos e 1 sobra, entregue'])
  assert.deepEqual(texto(ev('recado-ao-projeto', { ...recado, recado: 1, pendencias: 0, enfileirado: true, subiu: false })), ['O agente de documentação deixou o recado ao chat do projeto: 1 fato, entregue na fila (o chat ainda não subiu)'])
  assert.deepEqual(texto(ev('recado-ao-projeto', { ...recado, pendencias: 3, recado: 0, enfileirado: true, subiu: true, ensaio: true })), ['O agente de documentação deixou o recado ao chat do projeto (ensaio): 3 sobras, entregue'])
  const naoFoi = (motivo?: string, extra: Record<string, unknown> = {}) => texto(ev('recado-ao-projeto', { ...recado, enfileirado: false, ...(motivo ? { motivo } : {}), ...extra }))
  assert.deepEqual(naoFoi('rodada de teste'), ['O agente de documentação não enviou o recado ao chat do projeto: rodada de teste'])
  assert.deepEqual(naoFoi('o projeto rein nunca teve chat (sem conversas/rein): não criei um'), ['O agente de documentação não enviou o recado ao chat do projeto: o projeto ainda não tem chat'])
  assert.deepEqual(naoFoi('já entregue'), ['O agente de documentação não enviou o recado ao chat do projeto: já tinha sido entregue'])
  assert.deepEqual(naoFoi('ensaio'), ['O agente de documentação não enviou o recado ao chat do projeto: ensaio'])
  assert.deepEqual(naoFoi(undefined, { ensaio: true }), ['O agente de documentação não enviou o recado ao chat do projeto (ensaio)'])
  assert.deepEqual(naoFoi('não entreguei o recado: EACCES'), ['O agente de documentação não enviou o recado ao chat do projeto: EACCES'])
  assert.deepEqual(texto(ev('recado-ao-chat', { slug: 'x', repositorio: 'api', itens: ['um fato'] })), [], 'o detalhe por repositório não vira linha')
})

// 16/11 (rodada 8 da REIN): os eventos do agente de documentação do pós-merge saíam como se a Arquiteta os tivesse produzido (o evento traz `ator: 'arquiteta'`).
// Eventos reais da atividade de 16/11 (08:47Z a 08:49Z), só com a prosa de `naoDocumentei` encurtada.
test('16/11: a documentação de fundo pulada e o recado ao projeto são do agente de documentação, não da Arquiteta', () => {
  const slug = 'rein-2026-11-16-observacao-do-cliente-no-lapis-e-no-novo-cliente-teste-8'
  const reais: EventoCru[] = [
    ev('documentador-pulou', { ator: 'arquiteta', slug, repositorio: 'Ctrle7Web', motivo: 'a sessão não mudou nenhum arquivo da base de conhecimento', custoUsd: 0.3094677, naoDocumentei: 'o comportamento da observação do cliente', linhas: {}, nada: true, licoes: 0, recado: 1, ensaio: true }),
    ev('documentador-pulou', { ator: 'arquiteta', slug, repositorio: 'Ctrle7Api', motivo: 'a sessão não mudou nenhum arquivo da base de conhecimento', custoUsd: 0.6010920000000001, naoDocumentei: 'a atividade já tem o contrato completo', linhas: {}, nada: true, licoes: 0, recado: 0, ensaio: true }),
    ev('recado-ao-projeto', { ator: 'arquiteta', slug, apelido: 'rein', recado: 1, pendencias: 2, enfileirado: false, subiu: null, motivo: 'ensaio', ensaio: true })
  ]
  const falas = linhasDe(reais).map((l) => l.tipo === 'fala' && [l.ator, l.texto])
  assert.deepEqual(falas, [
    ['documentador', 'O agente de documentação pulou a documentação de fundo (ensaio) em Ctrle7Web: a sessão não mudou nenhum arquivo da base de conhecimento'],
    ['documentador', 'O agente de documentação pulou a documentação de fundo (ensaio) em Ctrle7Api: a sessão não mudou nenhum arquivo da base de conhecimento'],
    ['documentador', 'O agente de documentação não enviou o recado ao chat do projeto (ensaio)']
  ])
  // Sem `ensaio` no evento, a marca não aparece; os outros eventos do documentador também saem com o ator dele.
  const sem = linhasDe([
    ev('documentador-pulou', { ator: 'arquiteta', repositorio: 'api', motivo: 'nada mudou' }),
    ev('documentador-pendente', { ator: 'arquiteta', repositorio: 'api' }),
    ev('documentador-erro', { ator: 'arquiteta', repositorio: 'api', mensagem: 'EACCES' }),
    ev('documentacao', { ator: 'arquiteta', arquivos: ['docs/.IA/README.md'], repositorio: 'api' })
  ]).map((l) => l.tipo === 'fala' && [l.ator, l.texto])
  assert.deepEqual(sem, [
    ['documentador', 'O agente de documentação pulou a documentação de fundo em api: nada mudou'],
    ['documentador', 'O agente de documentação deixou a documentação de fundo em api pendente (projeto sem commit autônomo): ver observacoes/documentacao-pendente.md.'],
    ['documentador', 'O agente de documentação falhou na documentação de fundo em api: EACCES'],
    ['documentador', 'O agente de documentação escreveu a base de conhecimento em api: 1 arquivo — `docs/.IA/README.md`.']
  ])
})

test('16/11: a verificação do projeto diz o vermelho antigo aceito (com até dois nomes), o novo e o verde', () => {
  const linha = (resultados: object[]) => linhasDe([arq('executar_fase', { numero: 7 }), ev('fase-fim', { custoUsd: 0.1 }), ev('verificacao-da-fase', { ator: 'techlead', numero: 7, resultados })]).filter((l) => l.tipo === 'mecanica').map((l) => l.tipo === 'mecanica' && [l.falha, l.texto])
  assert.deepEqual(linha([{ comando: 'npm run lint', codigo: 0, antes: 0 }, { comando: 'php artisan test', codigo: 1, antes: null, antigos: ['Tests\\Feature\\OsFiltroPorAtividadeTest'] }]), [[false, 'verificação do projeto: lint 0 · php artisan test 1 (antigo: OsFiltroPorAtividadeTest)']])
  assert.deepEqual(linha([{ comando: 'php artisan test', codigo: 2, antes: 1, antigos: ['A', 'Tests/Feature/B', 'C', 'D'] }]), [[false, 'verificação do projeto: php artisan test 2 (antigo: A, B +2)']])
  assert.deepEqual(linha([{ comando: 'npx tsc', codigo: 1, antes: 0, antigos: [] }]), [[true, 'verificação do projeto: tsc 1 (novo)']], 'antigos vazio não é antigo')
  assert.deepEqual(linha([{ comando: 'npx tsc', codigo: 0, antes: 0 }]), [[false, 'verificação do projeto: tsc 0']])
})

test('G.29 bloco 1: a verificação do projeto e a observação recusada são linhas mecânicas; só a falha nova marca', () => {
  const ls = linhasDe([
    arq('executar_fase', { numero: 7 }),
    ev('fase-fim', { custoUsd: 0.1 }),
    ev('verificacao-da-fase', { ator: 'techlead', numero: 7, resultados: [{ comando: 'npm run lint', codigo: 1, antes: 0 }, { comando: 'npx tsc --noEmit', codigo: 0, antes: 0 }] }),
    ev('verificacao-da-fase', { numero: 7, resultados: [{ comando: 'npm run lint', codigo: 1, antes: 1 }, { comando: 'node testar.mjs', codigo: 0, antes: null }] }),
    ev('verificacao-da-fase', { numero: 7, resultados: [{ comando: 'npm run lint', codigo: 2 }] }),
    ev('verificacao-da-fase', { numero: 7, resultados: [] }),
    ev('observacao-recusada', { ator: 'arquiteta', papel: 'arquiteta', momento: 'fechamento', n: 3 }),
    ev('observacao-recusada', { papel: 'arquiteta', momento: 'triagem' })
  ])
  const m = ls.filter((l) => l.tipo === 'mecanica').map((l) => l.tipo === 'mecanica' && [l.ator, l.fase, l.falha, l.texto])
  assert.deepEqual(m, [
    // Com `ator` no evento, a linha é de quem a ponte disse; sem ele, de quem conduz (a Arquiteta, por padrão).
    ['techlead', 7, true, 'verificação do projeto: lint 1 (novo) · tsc --noEmit 0'],
    ['arquiteta', 7, false, 'verificação do projeto: lint 1 (já falhava) · testar.mjs 0'],
    ['arquiteta', 7, true, 'verificação do projeto: lint 2 (novo)'],
    ['arquiteta', 7, false, 'observação recusada: teto de 2 na perna do fechamento (3ª chamada)'],
    ['arquiteta', 7, false, 'observação recusada: teto de 2 na perna da triagem']
  ])
  assert.equal(ls.filter((l) => l.tipo === 'mecanica').length, 5, 'resultados vazios não viram linha')
  assert.ok(ls.filter((l) => l.tipo === 'mecanica').every(ehMecanica), 'ficam nos detalhes, como as ferramentas')
})

test('15/11: o ensaio de API da fase é linha mecânica; só o vermelho marca, e sem ensaio nada aparece', () => {
  const ls = linhasDe([
    arq('executar_fase', { numero: 3 }),
    ev('fase-fim', { custoUsd: 0.1 }),
    ev('ensaio-da-fase', { numero: 3, verde: true, rotas: 4, linha: 'ensaio de API: verde — 4 rotas, nenhuma quebrou' }),
    ev('ensaio-da-fase', { numero: 3, verde: true, rotas: 1, linha: 'ensaio de API: verde — 1 rota, nenhuma quebrou e os status esperados bateram' }),
    ev('ensaio-da-fase', { numero: 3, verde: false, rotas: 3, linha: 'ensaio de API: VERMELHO — GET /clientes: devolveu 500' }),
    ev('ensaio-da-fase', { numero: 3, verde: false, rotas: 2, linha: 'ensaio de API: VERMELHO — POST /clientes: esperava 422, veio 200' }),
    ev('ensaio-da-fase', { numero: 3, verde: false, rotas: 0, linha: 'ensaio de API: VERMELHO — o ambiente não subiu: porta 8000 ocupada' }),
    ev('ensaio-da-fase', { numero: 3, verde: null, rotas: 0, linha: '(ensaio de API: sem ambiente declarado)' })
  ])
  const m = ls.filter((l) => l.tipo === 'mecanica').map((l) => l.tipo === 'mecanica' && [l.fase, l.falha, l.alarme ?? false, l.texto])
  assert.deepEqual(m, [
    [3, false, false, 'ensaio de API: 4 rotas, nenhuma quebrou'],
    [3, false, false, 'ensaio de API: 1 rota, nenhuma quebrou e os status esperados bateram'],
    [3, true, false, 'ensaio de API: GET /clientes: deu 500'],
    [3, true, false, 'ensaio de API: POST /clientes: esperava 422, veio 200'],
    [3, true, false, 'ensaio de API: o ambiente não subiu: porta 8000 ocupada']
  ])
  assert.ok(ls.filter((l) => l.tipo === 'mecanica').every(ehMecanica))
  assert.equal(linhasDe([ev('ensaio-da-fase', { numero: 3 })]).length, 0)
})

test('G.29 item 23: o review traz endurece quando a ponte conta; o JSONL antigo fica sem a chave (null, não 0)', () => {
  const com = linhasDe([ev('review-veredito', { tipo: 'final', sintese: true, achados: { bloqueia: 0, corrige: 1, endurece: 2, nit: 3, nota: 1 }, ms: 10 })])[0]
  const sem = linhasDe([ev('review-veredito', { tipo: 'final', achados: { bloqueia: 1, corrige: 0, nit: 0 } })])[0]
  assert.ok(com?.tipo === 'review' && com.sintese && com.achados?.endurece === 2 && com.achados.corrige === 1)
  assert.ok(sem?.tipo === 'review' && !sem.sintese && sem.achados?.endurece === null)
})

test('G.29: a conclusão traz a contagem de pendências quando o aviso a manda', () => {
  const com = linhasDe([ev('aviso', { tipo: 'concluida', texto: 'Pronto.', pendencias: 2 })])[0]
  const comLista = linhasDe([ev('aviso', { tipo: 'concluida', texto: 'Pronto.', pendencias: [{ titulo: 'a' }, { titulo: 'b' }, { titulo: 'c' }] })])[0]
  const sem = linhasDe([ev('aviso', { tipo: 'concluida', texto: 'Pronto.' })])[0]
  assert.ok(com?.tipo === 'conclusao' && com.pendencias === 2)
  assert.ok(comLista?.tipo === 'conclusao' && comLista.pendencias === 3)
  assert.ok(sem?.tipo === 'conclusao' && sem.pendencias === null)
})

test('G.29: as vivas dos agentes mostram quem conduz em cada trecho', () => {
  const ls = linhasDe(lerHistorico(raiz, 'ctrle2-2026-10-27-renomear-uma-tarefa', 0, 100000)!.eventos, new Map([[4, 'renomear aceita tarefa concluída']]))
  assert.deepEqual(ls.filter((l) => l.tipo === 'agente').map((l) => l.tipo === 'agente' && l.papel), ['arquiteta', 'techlead', 'qa', 'techlead', 'qa'])
  const fase4 = ls.find((l) => l.tipo === 'fase-inicio' && l.fase === 4)
  assert.ok(fase4?.tipo === 'fase-inicio' && fase4.nome === 'renomear aceita tarefa concluída')
  const veredito = ls.find((l) => l.tipo === 'fala' && l.ator === 'qa' && l.texto.startsWith('Veredito'))
  assert.ok(veredito?.tipo === 'fala' && veredito.texto.includes('3 de 4'))

  // G.29 blocos 1 e 1b na viva do techlead: a correção própria (fase 7) e a verificação com falha nova, na fase 7.
  const tri = linhasDe(lerHistorico(raiz, 'vps-teste-2026-10-27-etiquetas-nas-tarefas', 0, 100000)!.eventos)
  const correcao = tri.find((l) => l.tipo === 'fala' && l.ator === 'techlead' && l.texto.startsWith('Abriu a fase 7'))
  assert.ok(correcao?.tipo === 'fala' && correcao.marco && correcao.texto.includes('(restam 2)'))
  const verificacao = tri.find((l) => l.tipo === 'mecanica' && l.texto.startsWith('verificação'))
  assert.ok(verificacao?.tipo === 'mecanica' && verificacao.fase === 7 && verificacao.falha && verificacao.ator === 'techlead')
  // ...e na viva do fechamento: a observação recusada e a documentação da Arquiteta.
  const fecha = linhasDe(lerHistorico(raiz, 'rein-2026-10-27-tarefas-vencidas-na-listagem', 0, 100000)!.eventos)
  assert.ok(fecha.some((l) => l.tipo === 'mecanica' && l.ator === 'arquiteta' && l.texto === 'observação recusada: teto de 2 na perna do fechamento (3ª chamada)'))
  assert.ok(fecha.some((l) => l.tipo === 'fala' && l.ator === 'arquiteta' && l.marco && l.texto.startsWith('Documentou d-1:') && l.texto.endsWith('(US$ 0,04).')))
})

// 28/10: o techlead decide o teste de cada fase (decidir_teste); a Frequência marca o momento.
test('teste-decidido vira o marco "TESTE DECIDIDO · fase N · arquivo · caso" do techlead; sem os dados, não vira nada', () => {
  const [marco] = linhasDe([ev('teste-decidido', { numero: 7, arquivo: 'tests/Feature/OsTest.php', caso: 'test_os_sem_pendencia', situacao: 'novo', comando: 'php artisan test --filter=test_os_sem_pendencia' })])
  assert.ok(marco?.tipo === 'fala' && marco.ator === 'techlead' && marco.marco)
  assert.equal(marco.texto, 'TESTE DECIDIDO · fase 7 · `tests/Feature/OsTest.php` · `test_os_sem_pendencia`', 'em código: o _ do nome não vira itálico')
  assert.equal(ehMecanica(marco), false, 'é marco: fica à vista')
  assert.equal(marco.fase, 7, 'o marco é da fase decidida (o techlead decide antes de executá-la), não da que estava em curso')
  for (const torto of [{ arquivo: 'a.test.ts', caso: 'x' }, { numero: 1, caso: 'x' }, { numero: 1, arquivo: 'a.test.ts' }]) assert.equal(linhasDe([ev('teste-decidido', torto)]).length, 0, JSON.stringify(torto))
})

test('sessao-nova antes do agente entra na perna dele; o de outro papel ou de mais de 30 s antes cai fora', () => {
  const em = (s: number) => new Date(Date.UTC(2026, 9, 28, 10, 0, s)).toISOString()
  const e = (s: number, event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: em(s), ...campos })
  const agentes = (eventos: EventoCru[]) => linhasDe(eventos).filter((l) => l.tipo === 'agente').map((l) => (l.tipo === 'agente' ? l.sessaoNova : null))
  assert.deepEqual(agentes([e(0, 'sessao-nova', { motivo: 'contexto-grande', papel: 'arquiteta', razao: 'tokens', tokens: 159400, teto: 150000 }), e(1, 'agente', { papel: 'arquiteta', motivo: 'retomada' })]), [{ motivo: 'contexto-grande', razao: 'tokens', tokens: 159400, teto: 150000 }])
  assert.deepEqual(agentes([e(0, 'sessao-nova', { motivo: 'contexto-grande', papel: 'qa' }), e(1, 'agente', { papel: 'techlead', motivo: 'troca' })]), [null], 'é da QA, não do techlead')
  assert.deepEqual(agentes([e(0, 'sessao-nova', { motivo: 'contexto-grande', papel: 'arquiteta' }), e(90, 'agente', { papel: 'arquiteta', motivo: 'troca' })]), [null], 'velho demais')
  // Sem papel (atividade-anterior-fechada): vale para a perna que abre logo depois. Só uma perna recebe cada sessao-nova.
  assert.deepEqual(agentes([e(0, 'sessao-nova', { motivo: 'atividade-anterior-fechada' }), e(1, 'agente', { papel: 'po', motivo: 'inicio' }), e(2, 'agente', { papel: 'arquiteta', motivo: 'troca' })]), [{ motivo: 'atividade-anterior-fechada', razao: null, tokens: null, teto: null }, null])
})

test('sessao-nova da retomada que falhou vem DEPOIS do agente e vai para a perna em curso', () => {
  const [a] = linhasDe([ev('agente', { papel: 'techlead', motivo: 'retomada', sessao: 'retomada' }), ev('sessao-nova', { motivo: 'retomada-falhou', papel: 'techlead', retomadaDescartada: 's-1', mensagem: 'x' })])
  assert.ok(a?.tipo === 'agente' && a.sessaoNova?.motivo === 'retomada-falhou' && a.sessao === 'retomada')
})

test('G.29 (28/10): a viva do techlead mostra o teste decidido da fase 7, e a do fechamento a sessão nova por contexto grande', () => {
  const tri = linhasDe(lerHistorico(raiz, 'vps-teste-2026-10-27-etiquetas-nas-tarefas', 0, 100000)!.eventos)
  assert.ok(tri.some((l) => l.tipo === 'fala' && l.ator === 'techlead' && l.texto === 'TESTE DECIDIDO · fase 7 · `testar.mjs` · `tarefa ajuda imprime a linha de uso do listar com --etiqueta`'))
  const fecha = linhasDe(lerHistorico(raiz, 'rein-2026-10-27-tarefas-vencidas-na-listagem', 0, 100000)!.eventos)
  const ultima = fecha.filter((l) => l.tipo === 'agente').at(-1)
  assert.ok(ultima?.tipo === 'agente' && ultima.papel === 'arquiteta' && ultima.sessaoNova?.tokens === 159400)
})

// ------------------------------------------------------------------ E2: a Conversa de projeto (docs/CONVERSA-NA-WEB.md §8)

test('E2: o turno real da fixture cp-laboratorio vira as linhas da Conversa: claude e jean falam, ferramentas fecham, permissão decide, turno-fim conta', () => {
  const ls = linhasDe(eventosDaConversa(raiz, 'laboratorio'))
  assert.deepEqual(
    ls.map((l) => l.tipo),
    ['fala', 'fala', 'fala', 'ferramentas', 'fala', 'ferramentas', 'pergunta', 'resposta', 'ferramentas', 'permissao', 'pergunta', 'resposta', 'fala', 'turno-fim']
  )
  // O marco da abertura, a fala do Jean (não é marco nem mecânica) e as do Claude (nunca mecânicas).
  const [abertura, jean, claude] = ls
  assert.ok(abertura?.tipo === 'fala' && abertura.ator === 'claude' && abertura.marco)
  assert.equal(abertura.texto, 'Conversa aberta em `/home/jean/projetos/laboratorio` · claude-opus-5 · sessão nova')
  assert.ok(jean?.tipo === 'fala' && jean.ator === 'jean' && !jean.marco && !ehMecanica(jean))
  assert.ok(claude?.tipo === 'fala' && claude.ator === 'claude' && !claude.marco && !ehMecanica(claude))
  // O ferramenta-fim fecha o item que o toolUseId abriu: ok, ms e o começo da saída.
  const bash = ls[3]
  assert.ok(bash?.tipo === 'ferramentas' && bash.ator === 'claude')
  assert.deepEqual(bash.itens.map((i) => [i.nome, i.alvo, i.toolUseId, i.ok, i.ms]), [['Bash', 'ls -la && cat README.md', 'toolu_01', true, 412]])
  assert.ok(bash.itens[0]!.resumo!.startsWith('total 48'))
  const ask = ls[5]
  assert.ok(ask?.tipo === 'ferramentas' && ask.itens[0]?.nome === 'AskUserQuestion' && ask.itens[0].alvo === 'AskUserQuestion: Onde gravo o resumo?', 'ferramenta que a tela não conhece: o resumo da ponte é o alvo')
  assert.equal(ask.itens[0]?.ms, 25900)
  const write = ls[8]
  assert.ok(write?.tipo === 'ferramentas' && write.itens[0]?.alvo === '/home/jean/claude/laboratorio/resumo.md' && write.itens[0].ok === true)
  // Antes do fim, o item não tem ok/ms/resumo (a tela mostra "rodando"); o da Arquiteta (sem toolUseId) fica como sempre foi.
  const aberto = linhasDe([ev('ferramenta-inicio', { ator: 'claude', toolUseId: 't9', nome: 'Bash', input: { command: 'sleep 9' } }), ev('ferramenta-inicio', { nome: 'Read', input: { file_path: 'x' } })])
  assert.deepEqual(aberto.map((l) => l.tipo === 'ferramentas' && l.itens.map(({ em: _, ...resto }) => resto)), [[{ nome: 'Bash', alvo: 'sleep 9', toolUseId: 't9' }], [{ nome: 'Read', alvo: 'x' }]])
  // Cada item guarda quando começou (o relógio do status no fim do chat).
  assert.ok(aberto.every((l) => l.tipo === 'ferramentas' && l.itens.every((i) => i.em === l.em)))
  // Os cartões: a pergunta do AskUserQuestion e a permissão do Write, com o ator claude.
  const p1 = ls[6]
  assert.ok(p1?.tipo === 'pergunta' && p1.ator === 'claude' && p1.perguntaId === '1761858014300' && p1.opcoes.length === 3 && !p1.gate)
  assert.ok(ls[7]?.tipo === 'resposta' && ls[7].texto === 'Na minha pasta (~/claude/laboratorio)')
  // A permissão: pedida e depois decidida na MESMA linha (liberada pelo cartão), com o motivo da decisão.
  const perm = ls[9]
  assert.ok(perm?.tipo === 'permissao')
  assert.deepEqual([perm.ator, perm.toolName, perm.classe, perm.estado, perm.acao, perm.por, perm.motivo, perm.guardados], ['claude', 'Write', 'escrita', 'liberada', 'liberar', 'cartao', 'o Jean permitiu', null])
  assert.equal(perm.resumo, 'Write /home/jean/claude/laboratorio/resumo.md')
  assert.equal(ehMecanica(perm), false, 'a permissão fica à vista: foi o Jean quem decidiu')
  assert.ok(ls[10]?.tipo === 'pergunta' && ls[10].perguntaId === '1761858044300')
  assert.ok(ls[11]?.tipo === 'resposta' && ls[11].texto === 'Permitir')
  const fim = ls[13]
  assert.ok(fim?.tipo === 'turno-fim')
  assert.deepEqual([fim.ator, fim.custoUsd, fim.duracaoMs, fim.turnos, fim.interrompido, fim.erro], ['claude', 0.43, 70213, 4, false, null])
  assert.equal(ehMecanica(fim), true, 'o fim do turno é a conta: fica nos detalhes')
})

test('E2: permissão sem pedida nasce decidida; a de regra que libera não vira linha; a pedida só fecha com o mesmo toolName; o fim sem início não entra', () => {
  const n = new Normalizador()
  for (const e of [
    ev('permissao-decidida', { ator: 'claude', toolName: 'Bash', acao: 'estacionar', motivo: 'o piso do envelope nega', por: 'piso', resumo: 'rm -rf /' }),
    ev('permissao-decidida', { ator: 'claude', toolName: 'Read', acao: 'liberar', motivo: 'leitura', por: 'regra', resumo: 'Read x' }),
    ev('permissao-decidida', { ator: 'claude', toolName: 'Write', acao: 'liberar-com-copia', motivo: 'lembrada', por: 'lembrado', resumo: 'Write y', guardados: 2 }),
    ev('permissao-pedida', { ator: 'claude', toolName: 'Edit', classe: 'escrita', motivo: 'muda o repositório', resumo: 'Edit a.ts' }),
    ev('permissao-pedida', { ator: 'claude', toolName: 'Bash', classe: 'comando', motivo: 'roda comando', resumo: 'npm install' }),
    ev('permissao-decidida', { ator: 'claude', toolName: 'Bash', acao: 'estacionar', motivo: 'o Jean negou', por: 'cartao', resumo: 'npm install' }),
    ev('ferramenta-fim', { ator: 'claude', toolUseId: 'desconhecido', nome: 'Bash', ok: false, ms: 1, resumo: 'x' }),
    ev('ferramenta-inicio', { ator: 'claude', toolUseId: 't1', nome: 'Grep', input: { pattern: 'x' }, resumo: 'Grep x' }),
    ev('ferramenta-fim', { ator: 'claude', toolUseId: 't1', nome: 'Grep', ok: false, ms: 9, resumo: 'erro' })
  ])
    n.empurrar(e)
  const perms = n.linhas.filter((l) => l.tipo === 'permissao').map((l) => l.tipo === 'permissao' && [l.toolName, l.estado, l.acao, l.por, l.guardados])
  assert.deepEqual(perms, [
    ['Bash', 'negada', 'estacionar', 'piso', null],
    ['Write', 'liberada', 'liberar-com-copia', 'lembrado', 2],
    ['Edit', 'pedida', null, null, null],
    ['Bash', 'negada', 'estacionar', 'cartao', null]
  ])
  const grep = n.linhas.find((l) => l.tipo === 'ferramentas')
  assert.ok(grep?.tipo === 'ferramentas' && grep.itens[0]?.alvo === 'Grep x' && grep.itens[0].ok === false && grep.itens[0].ms === 9 && grep.itens[0].resumo === 'erro')
  assert.equal(n.linhas.length, 5)
})

test('E2: o erro do processo da Conversa é uma linha mecânica com a marca; 14/11: o da ponte também, como alarme; o uso sem custoEstimadoUsd é estimado pelos tokens', () => {
  const conversa = linhasDe([ev('erro', { ator: 'claude', mensagem: 'o envelope compilado não serve à conversa' }), ev('erro', { ator: 'claude', mensagem: '  ' })])
  assert.deepEqual(conversa.map((l) => l.tipo === 'mecanica' && [l.ator, l.falha, l.texto]), [['claude', true, 'erro: o envelope compilado não serve à conversa']])
  // 14/11 (ponto 4): o erro da ponte vira alarme; o login expirado diz a causa (13/11 ele saiu como "a Arquiteta foi RETOMADA").
  const daPonte = linhasDe([ev('erro', { mensagem: 'não consegui gravar a pergunta' }), ev('erro', { mensagem: 'Failed to authenticate. API Error: 401' })])
  assert.deepEqual(daPonte.map((l) => l.tipo === 'mecanica' && [l.alarme, l.falha]), [[true, true], [true, true]])
  assert.match(daPonte[1]!.tipo === 'mecanica' ? daPonte[1]!.texto : '', /^o login do Claude na VPS expirou/)
  assert.equal(custoDoUso(ev('uso', { modelo: 'claude-opus-5', entrada: 1_000_000, saida: 0, cacheEscrita: 0, cacheLeitura: 0 })), 5)
  assert.equal(custoDoUso(ev('uso', { modelo: 'claude-sonnet-5', entrada: 0, saida: 100_000, cacheEscrita: 1_000_000, cacheLeitura: 2_000_000 })), 1 + 2.5 + 0.4)
  assert.equal(custoDoUso(ev('uso', { modelo: 'claude-opus-5', custoEstimadoUsd: 0.7, entrada: 1_000_000 })), 0.7, 'o que a ponte calculou vale sobre a estimativa')
  assert.equal(custoDoUso(ev('uso', { modelo: 'claude-opus-5' })), null)
  // Na perna de um agente, o uso da Conversa soma como o da Arquiteta.
  const [perna] = linhasDe([ev('agente', { papel: 'arquiteta', motivo: 'inicio' }), ev('uso', { ator: 'arquiteta', modelo: 'claude-opus-5', entrada: 200_000, saida: 0 })])
  assert.ok(perna?.tipo === 'agente' && perna.custoUsd === 1)
})

test('31/10: a fala do Jean leva os anexos válidos; uma mensagem só com o print é uma fala; o Claude não leva anexo', () => {
  const l = linhasDe([
    { seq: 0, event: 'texto', ator: 'jean', em: '2026-10-31T10:00:00.000Z', texto: '', anexos: [{ nome: 'print.png', tipo: 'image/png', tamanho: 12, arquivo: 'k1-print.png' }, { nome: 'sem-arquivo' }, 'torto'] },
    { seq: 1, event: 'texto', ator: 'jean', em: '2026-10-31T10:00:01.000Z', texto: 'veja', contexto: { tela: 'home' }, anexos: [{ arquivo: 'k2-a.txt' }] },
    { seq: 2, event: 'texto', ator: 'claude', em: '2026-10-31T10:00:02.000Z', texto: 'vi', anexos: [{ arquivo: 'k3-b.txt' }] },
    { seq: 3, event: 'texto', ator: 'jean', em: '2026-10-31T10:00:03.000Z', texto: '' }
  ])
  const falas = l.filter((x) => x.tipo === 'fala')
  assert.equal(falas.length, 3, 'a mensagem sem texto e sem anexo não vira fala')
  assert.deepEqual(falas[0]!.tipo === 'fala' && falas[0]!.anexos, [{ nome: 'print.png', tipo: 'image/png', tamanho: 12, arquivo: 'k1-print.png' }])
  assert.deepEqual(falas[1]!.tipo === 'fala' && falas[1]!.anexos, [{ nome: 'k2-a.txt', tipo: 'application/octet-stream', tamanho: 0, arquivo: 'k2-a.txt' }])
  assert.equal(falas[2]!.tipo === 'fala' && falas[2]!.anexos, undefined)
})
