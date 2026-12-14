import assert from 'node:assert/strict'
import { test } from 'node:test'
import { comandoDeDentroDoDocker, custoDoUso, ehMecanica, emOrdem, linhasDe, medidasDasFases, Normalizador, type EventoCru } from '../compartilhado/linhas.ts'
import { entradasDasLinhas } from '../compartilhado/diario.ts'
import { passosDe, resumoDosPassos } from '../compartilhado/passos.ts'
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

// ───── Rodada 9 da REIN (16/11): rótulos do diário. Os eventos abaixo são cópias reais de `sessao.jsonl` da atividade …-teste-9 (e da …-teste-8) ─────

const REAL_VERIFICACAO_FASE_4: EventoCru = {"em":"2026-11-16T11:17:13.436Z","ator":"techlead","event":"verificacao-da-fase","numero":4,"resultados":[{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Web:/home/jean/projetos/rein/Ctrle7Web -w /home/jean/projetos/rein/Ctrle7Web ctrle7-node24-test:latest npx vue-tsc --noEmit --incremental --tsBuildInfoFile /home/jean/.docker-home-ctrle7/.cache/verificacao/Ctrle7Web/tsbuildinfo","codigo":2,"antes":0,"ms":16525},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Web:/home/jean/projetos/rein/Ctrle7Web -w /home/jean/projetos/rein/Ctrle7Web ctrle7-node24-test:latest npx eslint . --cache --cache-location /home/jean/.docker-home-ctrle7/.cache/verificacao/Ctrle7Web/eslintcache","codigo":0,"antes":0,"ms":12033},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Web:/home/jean/projetos/rein/Ctrle7Web -w /home/jean/projetos/rein/Ctrle7Web ctrle7-node24-test:latest npm run --silent excecoes:contar","codigo":0,"antes":0,"ms":6370},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Web:/home/jean/projetos/rein/Ctrle7Web -w /home/jean/projetos/rein/Ctrle7Web ctrle7-node24-test:latest npm test -- src/composables/os src/componentes/os","codigo":0,"antes":0,"ms":20835,"area":"os"},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Web:/home/jean/projetos/rein/Ctrle7Web -w /home/jean/projetos/rein/Ctrle7Web ctrle7-node24-test:latest npm test -- Cliente useBuscaRemota","codigo":0,"antes":0,"ms":12170,"area":"cliente"},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Web:/home/jean/projetos/rein/Ctrle7Web -w /home/jean/projetos/rein/Ctrle7Web ctrle7-node24-test:latest npm test -- src/api","codigo":0,"antes":0,"ms":4064,"area":"chamadas-da-api"}],"antesReaproveitado":false} as unknown as EventoCru
// 11:28:47Z, fase 3: a área `os` foi cortada aos 120 s (ms 120007). O campo `estourou` AINDA NÃO existe no evento real: a ponte vai passar a mandá-lo
// (mudança em curso no repositório irmão), então a cópia o acrescenta à mão.
const REAL_VERIFICACAO_FASE_3: EventoCru = {"em":"2026-11-16T11:28:47.616Z","ator":"techlead","event":"verificacao-da-fase","numero":3,"resultados":[{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest vendor/bin/pint --test","codigo":0,"antes":0,"ms":34303},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest php artisan test --testsuite=Arquitetura --exclude-group=plantas","codigo":0,"antes":0,"ms":6549},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest php artisan test --filter=Os","codigo":1,"antes":1,"ms":120007,"area":"os","antigos":["OsFiltroPorAtividadeTest"]},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest php artisan test --filter=Cliente","codigo":0,"antes":0,"ms":64743,"area":"cliente"},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest php artisan test --filter=Ctrle","codigo":0,"antes":0,"ms":18668,"area":"ctrle-legado"},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest php artisan test --filter=Projeto","codigo":0,"antes":null,"ms":53595,"area":"projeto"},{"comando":"docker run --rm -u 1000:1000 -e HOME=/home/jean/.docker-home-ctrle7 -v /home/jean/.docker-home-ctrle7:/home/jean/.docker-home-ctrle7 -v /home/jean/projetos/rein/Ctrle7Api:/home/jean/projetos/rein/Ctrle7Api -w /home/jean/projetos/rein/Ctrle7Api ctrle7-php85-test:latest php artisan test --testsuite=Contrato","codigo":0,"antes":0,"ms":8940,"area":"contrato"},{"comando":"ensaio de API no ambiente da atividade","codigo":0,"antes":null,"ms":77365}],"antesReaproveitado":false} as unknown as EventoCru

function textosMecanicos(evento: EventoCru): string[] {
  return linhasDe([evento]).filter((l) => l.tipo === 'mecanica').map((l) => (l.tipo === 'mecanica' ? l.texto : ''))
}

test('16/11 rodada 9: a verificação do projeto mostra o comando de DENTRO do docker, a área na frente e o "(novo)"', () => {
  assert.deepEqual(textosMecanicos(REAL_VERIFICACAO_FASE_4), ['verificação do projeto: vue-tsc 2 (novo) · eslint 0 · excecoes:contar 0 · os 0 · cliente 0 · chamadas-da-api 0'])
})

test('16/11 rodada 9: o comando que estourou o teto diz "não terminou" com os segundos, sem número de código (campo estourou)', () => {
  const real = REAL_VERIFICACAO_FASE_3 as EventoCru & { resultados: Array<Record<string, unknown>> }
  const comEstouro = { ...real, resultados: real.resultados.map((r) => (r.area === 'os' ? { ...r, estourou: true } : r)) } as EventoCru
  assert.deepEqual(textosMecanicos(comEstouro), ['verificação do projeto: pint --test 0 · test --testsuite=Arquitetura 0 · os: não terminou (120 s) · cliente 0 · ctrle-legado 0 · projeto 0 · contrato 0 · ensaio de API no ambiente da at… 0'])
  // Sem o campo (evento de hoje) a linha segue como antes: o vermelho antigo aceito, com o nome.
  assert.match(textosMecanicos(real)[0]!, /os 1 \(antigo: OsFiltroPorAtividadeTest\)/)
})

test('16/11 rodada 9: comandoDeDentroDoDocker acha o comando interno em docker run, exec e compose', () => {
  assert.equal(comandoDeDentroDoDocker('docker run --rm -u 1000:1000 -e HOME=/h -v /a:/a -w /a img:latest npm test -- src/api'), 'npm test -- src/api')
  assert.equal(comandoDeDentroDoDocker('docker exec -it -w /app ctrle7 php artisan test --filter=Cliente'), 'test --filter=Cliente')
  assert.equal(comandoDeDentroDoDocker('docker compose -f docker-compose.yml run --rm -e A=1 api vendor/bin/pint --test'), 'pint --test')
  assert.equal(comandoDeDentroDoDocker('docker compose exec -T api npx eslint . --cache --cache-location /x/y'), 'eslint')
  assert.equal(comandoDeDentroDoDocker('npx tsc --noEmit'), null)
  assert.equal(comandoDeDentroDoDocker('docker run --rm img'), null)
})

// Fase paralela: `executar_fases` ({numeros}) e `paralelo-inicio` abrem 3 e 4; às 11:22:52Z o techlead responde à dúvida da fase 3 por `executar_fase`
// com `resposta_ao_dev`. O que distingue a retomada é o `paralelo-inicio` que veio antes (a fase já tinha rodado); o evento da chamada só traz
// `numero` e `resposta_ao_dev`.
const REAL_PARALELO: EventoCru[] = [{"em":"2026-11-16T11:07:21.485Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_013AK6Kr6JPeCNdpRfXVZeVt","nome":"mcp__arquiteta__executar_fases","input":{"numeros":[3,4]},"modelo":"claude-sonnet-5-5","porque":"Agora decido os testes das fases 3 e 4. Preciso ver a lista de testes da área."},{"em":"2026-11-16T11:07:21.544Z","ator":"techlead","event":"paralelo-inicio","fases":[3,4],"repositorios":["Ctrle7Api","Ctrle7Web"],"base":""},{"em":"2026-11-16T11:22:52.991Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_016cacwfLkV2p7ND7EE1ZGAS","nome":"mcp__arquiteta__executar_fase","input":{"numero":3,"resposta_ao_dev":"Sim, atualize os 6 testes antigos (é consequência dos itens …"},"modelo":"claude-sonnet-5-5","porque":"Agora decido os testes das fases 3 e 4. Preciso ver a lista de testes da área."}] as unknown as EventoCru[]
// Rodada 8 (sequência): fase 5 rodou, o dev parou em dúvida e o techlead respondeu por `executar_fase` com `resposta_ao_dev` (07:54:15Z, resultado, 07:56:46Z).
const REAL_SEQUENCIA: EventoCru[] = [{"em":"2026-11-16T07:54:15.477Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_01C9e9wABq9LmB17bPPHbFRY","nome":"mcp__arquiteta__executar_fase","input":{"numero":5},"modelo":"claude-sonnet-5-5","porque":"Vou decidir o teste da fase 5 (Api, só leitura). Os casos vão para `CadastroDoClientePelaApiV1Test.php`, que já cobre o PUT do cliente."},{"em":"2026-11-16T07:56:35.425Z","ator":"techlead","event":"ferramenta-resultado","toolUseId":"toolu_01C9e9wABq9LmB17bPPHbFRY","nome":"mcp__arquiteta__executar_fase","ok":true,"ms":139948},{"em":"2026-11-16T07:56:46.464Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_01QhFZhjaEvW7tvxrWzjLnAg","nome":"mcp__arquiteta__executar_fase","input":{"numero":5,"resposta_ao_dev":"Decisão: a fase 3 foi dispensada (fechada sem executor), sub…"},"modelo":"claude-sonnet-5-5","porque":"Fases 3 e 4 dispensadas. Agora respondo a dúvida do dev na fase 5: os arquivos dela estão liberados."}] as unknown as EventoCru[]

test('16/11 rodada 9: a retomada da fase paralela depois de uma dúvida é retomada (não "Começou a fase")', () => {
  const ls = linhasDe(REAL_PARALELO.map((x, i) => ({ ...x, seq: i })))
  const inicios = ls.filter((l) => l.tipo === 'fase-inicio')
  assert.deepEqual(inicios.map((l) => l.tipo === 'fase-inicio' && [l.fase, l.tentativa, l.retomada === true]), [[3, 1, false], [4, 1, false], [3, 1, true]])
  const titulos = entradasDasLinhas(ls).map((d) => d.titulo.replace(/:.*/, ''))
  assert.deepEqual(titulos, ['Começaram as fases 3 e 4, em paralelo', 'Dev retomou a fase 3 (resposta do techlead)'])
  // A chamada `executar_fases` recusada (sem o `paralelo-inicio`) não conta como rodada: a primeira `executar_fase` com resposta continua sendo o começo.
  const recusada = linhasDe([REAL_PARALELO[0]!, REAL_PARALELO[2]!].map((x, i) => ({ ...x, seq: i }))).filter((l) => l.tipo === 'fase-inicio')
  assert.ok(recusada[0]?.tipo === 'fase-inicio' && recusada[0].retomada !== true)
})

// 12:01:57Z (real): as fases 5 e 6 começam juntas. Uma fase só, ou três, usam a mesma lista ("3 e 4", "3, 4 e 5").
test('16/11 rodada 9: o paralelo-inicio vira "Começaram as fases N e M, em paralelo" (uma entrada), e com uma fase só, "Começou a fase N"', () => {
  const real = { em: '2026-11-16T12:01:57.595Z', ator: 'techlead', event: 'paralelo-inicio', fases: [5, 6], repositorios: ['Ctrle7Api', 'Ctrle7Web'], base: '' }
  const titulo = (fases: number[]) => entradasDasLinhas(linhasDe([{ ...real, seq: 0, fases } as unknown as EventoCru])).map((d) => [d.nivel, d.papel, d.titulo])
  assert.deepEqual(titulo([5, 6]), [[1, 'executor', 'Começaram as fases 5 e 6, em paralelo']])
  assert.deepEqual(titulo([3, 4, 5]), [[1, 'executor', 'Começaram as fases 3, 4 e 5, em paralelo']])
  assert.deepEqual(titulo([3]), [[1, 'executor', 'Começou a fase 3: Fase 3']])
  // Cada fase do grupo ganha a sua linha de início (os passos abrem por ela) e a tentativa conta: a volta de uma delas é a tentativa 2.
  const ls = linhasDe([{ ...real, seq: 0 }, { ...real, seq: 1, em: '2026-11-16T12:30:00.000Z' }] as unknown as EventoCru[])
  assert.deepEqual(ls.filter((l) => l.tipo === 'fase-inicio').map((l) => l.tipo === 'fase-inicio' && [l.fase, l.tentativa]), [[5, 1], [6, 1], [5, 2], [6, 2]])
})

test('16/11 rodada 8: a retomada em sequência já saía como retomada (o caminho que a fase paralela agora também segue)', () => {
  const ls = linhasDe(REAL_SEQUENCIA.map((x, i) => ({ ...x, seq: i })))
  const titulos = entradasDasLinhas(ls).map((d) => d.titulo)
  assert.deepEqual(titulos.map((t) => t.replace(/:.*/, '')), ['Começou a fase 5', 'Dev retomou a fase 5 (resposta do techlead)'])
})

test('16/11 rodada 9: documentador-sem-codigo vira uma linha do agente de documentação', () => {
  // Sem evento real ainda: o formato é o do código da ponte (`ponte/documentador.mjs`, `registrarSemCodigo`): { event, slug, triagem } com a triagem como texto ("t-1").
  const [l] = linhasDe([ev('documentador-sem-codigo', { slug: 'rein-2026-11-16-observacao-teste-9', triagem: 't-1' })])
  assert.ok(l?.tipo === 'fala' && l.ator === 'documentador' && l.marco === true)
  assert.equal(l.texto, 'O agente de documentação não abriu passada de documentação: a atividade foi encerrada sem código (triagem t-1)')
  const [sem] = linhasDe([ev('documentador-sem-codigo', { slug: 'x', triagem: '' })])
  assert.ok(sem?.tipo === 'fala' && sem.texto === 'O agente de documentação não abriu passada de documentação: a atividade foi encerrada sem código')
})

// ───── Rodada 9, a duração do passo: o `ms` do fase-fim já é o relógio desde o começo da tentativa; somar os fase-fim contava o primeiro trecho duas vezes ─────
// Eventos reais de `sessao.jsonl` (rodada 9: `paralelo-inicio`, `executar_fase` das retomadas e os `fase-fim` do dev das fases 3 a 6; rodada 8: fase 5 em sequência, com 3 dúvidas), sem as saídas longas.
const REAL_DURACAO_R9 = [{"em":"2026-11-16T11:07:21.544Z","ator":"techlead","event":"paralelo-inicio","fases":[3,4],"repositorios":["Ctrle7Api","Ctrle7Web"],"base":""},{"em":"2026-11-16T11:15:53.325Z","ator":"executor","event":"fase-fim","sessionId":"1837d311-dbcc-4dc0-a4df-b944d88d0824","custoUsd":0.14686488000000003,"subtype":"success","fase":4,"ms":304251},{"em":"2026-11-16T11:17:38.584Z","ator":"executor","event":"fase-fim","sessionId":"1837d311-dbcc-4dc0-a4df-b944d88d0824","custoUsd":0.17843513,"subtype":"success","fase":4,"ms":25137},{"em":"2026-11-16T11:22:46.291Z","ator":"executor","event":"fase-fim","sessionId":"1981ef40-b84b-4560-9130-cf663835b0ee","custoUsd":0.72555437,"subtype":"success","fase":3,"ms":669688,"impasse":true,"impasseMotivo":"duvida","impasseMin":11},{"em":"2026-11-16T11:22:52.991Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_016cacwfLkV2p7ND7EE1ZGAS","nome":"mcp__arquiteta__executar_fase","input":{"numero":3,"resposta_ao_dev":"x"}},{"em":"2026-11-16T11:23:39.060Z","ator":"executor","event":"fase-fim","sessionId":"1981ef40-b84b-4560-9130-cf663835b0ee","custoUsd":0.8158841200000002,"subtype":"success","fase":3,"ms":45594},{"em":"2026-11-16T12:01:57.595Z","ator":"techlead","event":"paralelo-inicio","fases":[5,6],"repositorios":["Ctrle7Api","Ctrle7Web"],"base":""},{"em":"2026-11-16T12:04:31.575Z","ator":"executor","event":"fase-fim","sessionId":"880d3a89-66f9-438a-a9ab-4ef86d8efb8f","custoUsd":0.01586715,"subtype":"success","fase":6,"ms":58787,"impasse":true,"impasseMotivo":"duvida","impasseMin":1},{"em":"2026-11-16T12:05:50.735Z","ator":"executor","event":"fase-fim","sessionId":"22727131-7f24-4a6d-acf4-1a80c278937f","custoUsd":0.01577419,"subtype":"success","fase":5,"ms":56414},{"em":"2026-11-16T12:08:29.128Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_01GGARMse5gz29K5Rw2KbYn7","nome":"mcp__arquiteta__executar_fase","input":{"numero":6,"resposta_ao_dev":"x"}},{"em":"2026-11-16T12:09:44.644Z","ator":"executor","event":"fase-fim","sessionId":"880d3a89-66f9-438a-a9ab-4ef86d8efb8f","custoUsd":0.02653026,"subtype":"success","fase":6,"ms":75126}] as unknown as EventoCru[]
const REAL_DURACAO_R8_FASE_5 = [{"em":"2026-11-16T07:54:06.099Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_01YYduPy1LDKpA4to6TJEVJS","nome":"mcp__arquiteta__executar_fase","input":{"numero":5}},{"em":"2026-11-16T07:54:15.477Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_01C9e9wABq9LmB17bPPHbFRY","nome":"mcp__arquiteta__executar_fase","input":{"numero":5}},{"em":"2026-11-16T07:56:35.209Z","ator":"executor","event":"fase-fim","sessionId":"d6c240fe-c0b6-47b2-a4d4-5c51c24001a5","custoUsd":0.022839509999999997,"subtype":"success","fase":5,"ms":62129,"impasse":true,"impasseMotivo":"duvida","impasseMin":1},{"em":"2026-11-16T07:56:46.464Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_01QhFZhjaEvW7tvxrWzjLnAg","nome":"mcp__arquiteta__executar_fase","input":{"numero":5,"resposta_ao_dev":"x"}},{"em":"2026-11-16T07:57:55.923Z","ator":"executor","event":"fase-fim","sessionId":"d6c240fe-c0b6-47b2-a4d4-5c51c24001a5","custoUsd":0.041441549999999994,"subtype":"success","fase":5,"ms":69147,"impasse":true,"impasseMotivo":"duvida","impasseMin":1},{"em":"2026-11-16T07:58:04.830Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_0181a8YYG2JZbTVFbZVoNcKK","nome":"mcp__arquiteta__executar_fase","input":{"numero":5,"resposta_ao_dev":"x"}},{"em":"2026-11-16T07:59:35.991Z","ator":"executor","event":"fase-fim","sessionId":"d6c240fe-c0b6-47b2-a4d4-5c51c24001a5","custoUsd":0.16851590000000002,"subtype":"success","fase":5,"ms":90842,"impasse":true,"impasseMotivo":"duvida","impasseMin":2},{"em":"2026-11-16T07:59:42.636Z","ator":"techlead","event":"ferramenta-inicio","toolUseId":"toolu_01LQ51hdvXoPqy9xRnMJoxfz","nome":"mcp__arquiteta__executar_fase","input":{"numero":5,"resposta_ao_dev":"x"}},{"em":"2026-11-16T08:00:23.021Z","ator":"executor","event":"fase-fim","sessionId":"d6c240fe-c0b6-47b2-a4d4-5c51c24001a5","custoUsd":0.21472440000000004,"subtype":"success","fase":5,"ms":40070},{"em":"2026-11-16T08:05:25.958Z","ator":"executor","event":"fase-fim","sessionId":"d6c240fe-c0b6-47b2-a4d4-5c51c24001a5","custoUsd":0.4155841500000001,"subtype":"success","fase":5,"ms":231316}] as unknown as EventoCru[]

test('16/11 rodada 9: a duração do passo é o relógio do início ao fim da fase, igual em sequência e em paralelo, e o resumo fecha com a soma', () => {
  const ls = linhasDe(REAL_DURACAO_R9.map((x, i) => ({ ...x, seq: i })))
  const passos = passosDe(ls, [], medidasDasFases(ls), null).filter((p) => p.numero !== null)
  const segundos = Object.fromEntries(passos.map((p) => [p.id, Math.round((p.ms ?? 0) / 1000)]))
  // 11:07:21 a 11:23:39 (16m18), 11:07:21 a 11:17:38 (10m17), 12:01:57 a 12:05:50 (3m53), 12:01:57 a 12:09:44 (7m47).
  assert.deepEqual(segundos, { 'fase-3': 978, 'fase-4': 617, 'fase-5': 233, 'fase-6': 467 })
  for (const p of passos) assert.ok(p.ms! <= Date.parse(p.fim!) - Date.parse(p.inicio!), `${p.id} não passa do relógio entre o início e o fim`)
  assert.equal(resumoDosPassos(passos).ms, passos.reduce((s, p) => s + (p.ms ?? 0), 0))
})

test('16/11 rodada 8: a fase em sequência com três dúvidas também conta o relógio (07:54:15 a 08:05:25), não a soma dos trechos', () => {
  const ls = linhasDe(REAL_DURACAO_R8_FASE_5.map((x, i) => ({ ...x, seq: i })))
  const [p] = passosDe(ls, [], medidasDasFases(ls), null).filter((q) => q.numero === 5)
  assert.equal(Math.round(p!.ms! / 1000), 670)
})

test('16/11: a tentativa nova (volta reprovada) soma o relógio dela ao da anterior; a retomada de dúvida não', () => {
  const fim = (seq: number, em: string, ms: number): EventoCru => ({ seq, em, event: 'fase-fim', ator: 'executor', fase: 2, custoUsd: 0, ms } as unknown as EventoCru)
  const ini = (seq: number, em: string, resposta?: string): EventoCru => ({ seq, em, event: 'ferramenta-inicio', ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 2, ...(resposta ? { resposta_ao_dev: resposta } : {}) } } as unknown as EventoCru)
  const ls = linhasDe([ini(0, '2026-11-16T10:00:00.000Z'), fim(1, '2026-11-16T10:05:00.000Z', 1), ini(2, '2026-11-16T10:06:00.000Z', 'segue'), fim(3, '2026-11-16T10:08:00.000Z', 1), ini(4, '2026-11-16T10:20:00.000Z'), fim(5, '2026-11-16T10:21:00.000Z', 1)])
  // Tentativa 1: 10:00 a 10:08 (480 s, com a dúvida no meio); tentativa 2: 10:20 a 10:21 (60 s).
  assert.equal(medidasDasFases(ls)['2']!.ms, 540_000)
})

test('20/11: o erro de repositórios inválidos da ponte entra na linha com a mensagem inteira (o corte de 400 comia o "o que corrigir")', () => {
  const fim = ' Corrija a lista na ficha do projeto (regras dos repositórios) e abra a atividade de novo.'
  const mensagem = `A atividade não abriu: a lista de repositórios da ficha do projeto está inválida (Core: "escrita só em" tem 201 caminhos (o máximo é 200); ${'x'.repeat(300)}).${fim}`
  assert.ok(mensagem.length > 400)
  const [l] = linhasDe([ev('erro', { tipo: 'repositorios-invalidos', mensagem })])
  assert.ok(l?.tipo === 'mecanica' && l.alarme === true && l.texto.endsWith(fim.trim()))
})

// 14/12: o prazo da pergunta. `respondidoPor: 'prazo'` não pode cair em null: a tela diria "o Jean respondeu".
test('respondidoPor "prazo" é reconhecido (e um valor desconhecido segue sendo o Jean)', () => {
  const ls = linhasDe([{ seq: 0, event: 'pergunta', id: 'p1', tipo: 'pergunta', texto: 'Qual?', em: '2026-12-14T10:00:00.000Z' }, { seq: 1, event: 'resposta', id: 'p1', tipo: 'pergunta', texto: 'O prazo de 15 min venceu sem resposta do Jean: a Arquiteta segue a recomendação ("Opção A"). Não é resposta dele.', aprovado: false, respondidoPor: 'prazo', em: '2026-12-14T10:15:00.000Z' }, { seq: 2, event: 'resposta', id: 'p2', tipo: 'pergunta', texto: 'x', respondidoPor: 'outra-coisa', em: '2026-12-14T10:16:00.000Z' }])
  assert.ok(ls[1]?.tipo === 'resposta' && ls[1].respondidoPor === 'prazo')
  assert.ok(ls[2]?.tipo === 'resposta' && ls[2].respondidoPor === null)
})
