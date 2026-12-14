import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acordaOModelo, type EstadoDoAcompanhamento, fatoDaPergunta, fatosDasLinhas, fatosDoDetalhe, JUNTAR_MS, RESUMO_MS, textoDaAnotacao, textoDoAviso, tique } from '../compartilhado/avisos.ts'
import { type EventoCru, type Linha, linhasDe } from '../compartilhado/linhas.ts'

// 02/11: o acompanhamento da conversa da atividade — o que vira fato, o que é urgente e quando o aviso sai.

let seq = 0
const em = (s: number) => new Date(Date.UTC(2026, 10, 2, 10, 0, s)).toISOString()
const ev = (s: number, event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: em(s), ...campos })

const EVENTOS: EventoCru[] = [
  ev(0, 'agente', { papel: 'po', motivo: 'inicio' }),
  ev(1, 'ferramenta-inicio', { ator: 'po', nome: 'Read', input: { file_path: '/x/a.ts' } }),
  ev(2, 'texto', { ator: 'po', tipo: 'narracao', texto: 'Lendo o código.' }),
  ev(10, 'resposta', { id: 'g1', tipo: 'gate-spec', aprovado: false, texto: 'falta o critério da listagem' }),
  ev(20, 'agente', { papel: 'techlead', motivo: 'troca' }),
  ev(21, 'texto', { ator: 'techlead', tipo: 'marco', texto: 'Divido em duas fases.' }),
  ev(22, 'ferramenta-inicio', { ator: 'techlead', nome: 'mcp__arquiteta__executar_fase', input: { numero: 1 } }),
  ev(30, 'fase-fim', { ator: 'dev', custoUsd: 0.3, resultado: 'falhou no teste', ms: 120_000 }),
  ev(31, 'teste-da-fase', { numero: 1, comando: 'node testar.mjs', codigo: 1 }),
  ev(40, 'review-veredito', { tipo: 'final', achados: { bloqueia: 2, corrige: 1, nit: 0 } }),
  ev(50, 'agente', { papel: 'arquiteta', momento: 'triagem', motivo: 'retomada' }),
  // 14/11 (ponto 4): a volta do techlead depois da triagem também é "retomada" na ponte, e é o fluxo normal.
  ev(55, 'agente', { papel: 'techlead', motivo: 'retomada' }),
  ev(60, 'aviso', { tipo: 'concluida', texto: 'Entregue.' })
]
const NOMES = new Map([[1, 'Marcar vencidas']])

test('fatosDasLinhas: só o que importa por cima, com o urgente marcado; o que veio antes de `desde` fica de fora', () => {
  const fatos = fatosDasLinhas(linhasDe(EVENTOS, NOMES), em(5))
  assert.deepEqual(
    fatos.map((f) => [f.tipo, f.urgente]),
    [
      ['decisao', false], // o gate devolvido
      ['andamento', false], // o techlead assumiu
      ['decisao', false], // a fala-marco dele
      // 14/11 (ponto 4): teste falhando e review que bloqueia são o caminho da fase, não "algo deu errado".
      ['andamento', false], // a fase falhou no teste
      ['correcao', false], // o review pediu correção
      ['erro', false], // a Arquiteta relançada (a perna anterior não era a triagem): a sessão tinha parado
      ['andamento', false], // o techlead voltou depois da triagem
      ['conclusao', true]
    ]
  )
  assert.match(fatos[0]!.texto, /o ok da SPEC foi NEGADO .*pelo Jean.*falta o critério/)
  assert.match(fatos[3]!.texto, /Fase 1 \(Marcar vencidas\) terminou com o teste falhando \(código 1, `node testar.mjs`\): volta ao techlead/)
  assert.match(fatos[4]!.texto, /o review final pediu correção: 2 achado/)
  assert.equal(fatos[5]!.texto, 'a sessão da Arquiteta tinha parado e foi relançada (triagem).')
  assert.equal(fatos[6]!.texto, 'o techlead voltou depois da triagem.')
  // O mesmo histórico lido de novo dá as mesmas chaves (é o que impede o aviso repetido).
  assert.deepEqual(fatosDasLinhas(linhasDe(EVENTOS, NOMES), em(5)).map((f) => f.chave), fatos.map((f) => f.chave))
})

test('fatoDaPergunta (C1): o ok pedido, a recomendação e o cartão — id, tipo, natureza, botões exatos e o que o texto faz', () => {
  const g = fatoDaPergunta({ id: 'p9', tipo: 'gate-merge', texto: 'Merge na base.', ator: 'arquiteta', recomendacao: 'Aprovar' })
  assert.equal(g.tipo, 'gate')
  assert.equal(g.chave, 'pergunta:p9')
  assert.equal(
    g.texto,
    'a Arquiteta pede o ok do merge. Texto: "Merge na base." Recomendação de quem perguntou: Aprovar. Cartão aberto: id `p9` · tipo gate-merge · Aprovação · merge na base · botões: "Aprovar" | "Devolver com comentário" · comentário opcional no "Aprovar" (o ok VALE — o merge é feito; o comentário vai à Arquiteta como nota; o merge não espera por ele), obrigatório no "Devolver com comentário" (é o que manda refazer).'
  )
  const cmd = fatoDaPergunta({ id: 'c1', tipo: 'pergunta', texto: 'PLANO DE PUBLICAÇÃO em "homologacao"', ator: 'techlead', opcoes: [{ rotulo: 'Executar o plano' }, { rotulo: 'Não executar' }] })
  assert.equal(cmd.tipo, 'pergunta')
  assert.match(cmd.texto, /Cartão aberto: id `c1` · tipo pergunta · Permissão · plano de publicação · botões: "Executar o plano" \| "Não executar" · texto livre aceito/)
  assert.match(fatoDaPergunta({ id: 'r1', tipo: 'pergunta', texto: 'Rode você.', opcoes: [{ rotulo: 'Rodei' }, { rotulo: 'Ainda não' }] }).texto, /Confirmação · comando seu no servidor · botões: "Rodei" \| "Ainda não"/)
  assert.match(fatoDaPergunta({ id: 'q1', tipo: 'pergunta', texto: 'Qual banco?' }).texto, /botões: nenhum \(só texto livre\) · texto livre: é a resposta/)
})

test('fatosDoDetalhe (C2): a QA por critério, as fases que a QA/o review/a triagem acrescentaram e a triagem, pedido e resposta', () => {
  const fatos = fatosDoDetalhe(
    {
      qa: { rodada: 1, em: em(30), veredito: 'reprovado', provados: 1, total: 2, notas: [], criterios: [{ id: 'C1', resultado: 'passou' }, { id: 'C2', resultado: 'falhou', oQueVi: 'lista vazia', esperava: 'três clientes' }] },
      fases: [
        { numero: 1, nome: 'Rota', estado: 'ok' },
        { numero: 4, nome: 'Corrigir C2', estado: 'pendente', origem: 'qa' },
        { numero: 5, nome: 'Achado do review', estado: 'pendente', origem: 'review' },
        { numero: 6, nome: 'Correção própria', estado: 'pendente', origem: 'techlead' }
      ],
      triagem: { id: 't-1', em: em(40), motivo: 'a SPEC não diz o formato', fase: 3, bloqueia: true, achados: [], resposta: { decisao: 'fase', fases: [7], pendencias: [], texto: 'abro a fase 7' } }
    },
    em(5)
  )
  assert.deepEqual(
    fatos.map((f) => [f.chave, f.tipo, f.urgente]),
    [
      ['qa:1:reprovado:1', 'qa', true],
      ['fase-acrescentada:4', 'correcao', true],
      ['fase-acrescentada:5', 'correcao', true],
      ['triagem:t-1', 'triagem', true],
      ['triagem:t-1:resposta', 'triagem', true]
    ],
    'a correção própria do techlead não entra: ela já é decisão pelo histórico'
  )
  assert.equal(fatos[0]!.texto, 'veredito da QA (rodada 1): REPROVADO — 1 de 2 critérios provados. Por critério: C1 passou; C2 FALHOU (viu: lista vazia; esperava: três clientes).')
  assert.equal(fatos[1]!.texto, 'a QA acrescentou a fase 4: Corrigir C2.')
  assert.match(fatos[3]!.texto, /pediu TRIAGEM à Arquiteta na fase 3 \(bloqueia um critério\): a SPEC não diz o formato/)
  assert.equal(fatos[4]!.texto, 'a Arquiteta respondeu a triagem: fase (fases 7): abro a fase 7')
  assert.deepEqual(fatosDoDetalhe({ qa: { rodada: 1, em: em(1), veredito: 'aprovado', provados: 1, total: 1, notas: [], criterios: [] } }, em(5)), [], 'QA de antes do acompanhamento não é notícia')
  // As frases-marco do veredito e da triagem (o histórico) não repetem o que os arquivos já contam.
  const marcos = fatosDasLinhas(linhasDe([ev(50, 'qa-veredito', { veredito: 'reprovado', provados: 1, total: 2 }), ev(51, 'triagem-pedida', { ator: 'techlead', motivo: 'x' })]), em(5))
  assert.deepEqual(marcos, [])
})

test('04/11: o cartão sai no primeiro tique, com o texto inteiro', () => {
  const texto = `Passo 1: \`mv  a   b\`\n${'x'.repeat(2000)}`
  const fato = fatoDaPergunta({ id: 'c1', tipo: 'pergunta', texto })
  assert.ok(fato.texto.includes(texto), 'o texto vai inteiro e sem mexer nos espaços')
  const r = tique({ desde: em(0), vistos: [], pendentes: [], ultimoEnvio: null }, [fato], 'c1', new Date(em(1)))
  assert.equal(r.enviar?.fatos[0]?.chave, 'pergunta:c1')
  const enorme = fatoDaPergunta({ id: 'c2', tipo: 'pergunta', texto: 'y'.repeat(20_000) })
  assert.match(enorme.texto, /cortado: o cartão inteiro está no/)
  assert.ok(enorme.texto.length < 7_000)
})

test('04/11: publicar sem cartão, reload que falha e documentação que falha acordam o chat; reload que deu certo, não', () => {
  const fala = (texto: string, s: number) => ({ id: `f${s}`, seq: s, em: em(s), tipo: 'fala', ator: 'techlead', fase: null, texto, marco: true }) as Linha
  const fatos = fatosDasLinhas(
    [
      fala('Publicação em homologacao sem novo cartão: o ok do plano já cobria (3 passos).', 10),
      fala('Reload em homologacao falhou e voltou a ser cartão.', 11),
      fala('Documentação de fundo falhou em Ctrle7Api: teto.', 12),
      fala('Reload em homologacao rodou sozinho, antes das conferências.', 13)
    ],
    em(5)
  )
  assert.deepEqual(fatos.map((f) => [f.tipo, f.urgente]), [['publicacao', true], ['erro', true], ['erro', true], ['decisao', false]])
  // 06/11 (S5): o chat é conselheiro — a publicação sem cartão fica anotada e vai junto no próximo cartão.
  assert.equal(acordaOModelo(fatos[0]!), false)
  assert.match(textoDoAviso([fatos[0]!]), /^Aviso do acompanhamento: publicação sem cartão\./)
})

test('04/11: o pedido de renovação da sessão vira linha de sistema, não fala do Jean', () => {
  const [l] = linhasDe([{ seq: 1, em: em(1), event: 'texto', ator: 'jean', origem: 'renovacao-da-sessao', texto: 'Esta sessão passou de 150 mil tokens' } as EventoCru], new Map())
  const fala = l as Extract<Linha, { tipo: 'fala' }>
  assert.ok(fala.tipo === 'fala' && fala.aviso === true && fala.anotado === true)
  assert.match(fala.texto, /sessão renovada/)
  assert.ok(!fala.texto.includes('150 mil'))
})

test('textoDaAnotacao e textoDoAviso com anotados (C3)', () => {
  const andou = { chave: 'a', tipo: 'andamento' as const, texto: 'qa assumiu.', urgente: false }
  assert.equal(textoDaAnotacao([andou]), 'Anotado pelo acompanhamento: andamento.\n\n- **ANDAMENTO** — qa assumiu.')
  assert.equal(textoDoAviso([{ chave: 'b', tipo: 'qa', texto: 'reprovado.', urgente: true }], [andou]), 'Aviso do acompanhamento: qa.\n\n- **QA** — reprovado.\n\nAnotado antes, sem pedir avaliação (já está na conversa):\n- **ANDAMENTO** — qa assumiu.')
  // O evento `anotacao` que o servidor grava no transcrito é fala de aviso ANOTADA (linha de sistema).
  const [l] = linhasDe([{ seq: 0, event: 'anotacao', origem: 'acompanhamento', texto: 'Anotado pelo acompanhamento: andamento.', em: em(3) }])
  assert.ok(l?.tipo === 'fala' && l.aviso === true && l.anotado === true)
})

const inicio = (): EstadoDoAcompanhamento => ({ desde: em(0), vistos: [], pendentes: [], ultimoEnvio: null })
const depois = (ms: number) => new Date(Date.parse(em(0)) + ms)

test('tique: o urgente espera 1 minuto sem novidade e sai junto com o que caiu perto — anotado, sem acordar (06/11)', () => {
  const erro = { chave: 'fase-fim:1', tipo: 'erro' as const, texto: 'falhou', urgente: true }
  const andou = { chave: 'agente:x', tipo: 'andamento' as const, texto: 'qa assumiu', urgente: false }
  let r = tique(inicio(), [erro], null, depois(1_000))
  assert.equal(r.anotar, null)
  r = tique(r.estado, [erro, andou], null, depois(30_000))
  assert.equal(r.anotar, null, 'chegou coisa nova: espera mais um minuto')
  r = tique(r.estado, [erro, andou], null, depois(30_000 + JUNTAR_MS))
  assert.equal(r.enviar, null, '06/11: erro não acorda o chat, o Jean o vê no diário')
  assert.deepEqual(r.anotar?.map((f) => f.chave), ['fase-fim:1', 'agente:x'])
  // Anotado, não volta.
  r = tique(r.estado, [erro, andou], null, depois(30_000 + JUNTAR_MS * 3))
  assert.equal(r.anotar, null)
})

test('tique (C3): o andamento sozinho espera 10 minutos e é só ANOTADO; vai junto no próximo aviso que abre turno', () => {
  const andou = { chave: 'agente:x', tipo: 'andamento' as const, texto: 'qa assumiu', urgente: false }
  const decidiu = { chave: 'marco:y', tipo: 'decisao' as const, texto: 'techlead dividiu em 2', urgente: false }
  let r = tique(inicio(), [andou, decidiu], null, depois(1_000))
  r = tique(r.estado, [andou, decidiu], null, depois(5 * 60_000))
  assert.equal(r.anotar, null)
  r = tique(r.estado, [andou, decidiu], null, depois(RESUMO_MS))
  assert.equal(r.enviar, null, 'decisão e andamento não acordam o modelo')
  assert.deepEqual(r.anotar?.map((f) => f.chave), ['agente:x', 'marco:y'])
  assert.equal(r.estado.anotados?.length, 2)
  // 06/11 (S5): só o cartão acorda o chat; o que foi anotado antes vai junto com ele.
  const cartao = { chave: 'pergunta:p9', tipo: 'gate' as const, texto: 'ok do plano', urgente: true }
  r = tique(r.estado, [andou, decidiu, cartao], 'p9', depois(RESUMO_MS + 1_000))
  assert.deepEqual(r.enviar?.fatos.map((f) => f.chave), ['pergunta:p9'], 'cartão não espera o minuto de juntar')
  assert.deepEqual(r.enviar?.anotados.map((f) => f.chave), ['agente:x', 'marco:y'], 'o anotado vai junto')
  assert.deepEqual(r.estado.anotados, [])
  assert.equal(acordaOModelo({ tipo: 'erro' }), false)
  assert.equal(acordaOModelo({ tipo: 'qa' }), false)
  assert.equal(acordaOModelo({ tipo: 'gate' }), true)
  assert.equal(acordaOModelo({ tipo: 'pergunta' }), true)
  assert.equal(acordaOModelo({ tipo: 'andamento' }), false)
})

test('tique: a pergunta respondida antes do aviso sair cai da fila', () => {
  const p = { chave: 'pergunta:p1', tipo: 'gate' as const, texto: 'ok da SPEC', urgente: true }
  let r = tique(inicio(), [p], 'p1', depois(1_000))
  r = tique(r.estado, [p], null, depois(1_000 + JUNTAR_MS))
  assert.equal(r.enviar, null)
  assert.deepEqual(r.estado.pendentes, [])
})

test('textoDoAviso: cabeçalho com os tipos e um item por fato, o ok pedido primeiro', () => {
  const t = textoDoAviso([
    { chave: 'a', tipo: 'andamento', texto: 'qa assumiu.', urgente: false },
    { chave: 'b', tipo: 'gate', texto: 'a Arquiteta pede o ok do plano.', urgente: true }
  ])
  assert.equal(t, 'Aviso do acompanhamento: pede seu ok, andamento.\n\n- **PEDE SEU OK** — a Arquiteta pede o ok do plano.\n- **ANDAMENTO** — qa assumiu.')
})

test('linhas: o texto da fila com origem acompanhamento é fala marcada como aviso; a do Jean não', () => {
  const ls = linhasDe([
    { seq: 0, event: 'texto', ator: 'jean', origem: 'acompanhamento', texto: 'Aviso do acompanhamento: andamento.\n\n- **ANDAMENTO** — qa assumiu.', em: em(1) },
    { seq: 1, event: 'texto', ator: 'jean', texto: 'oi', em: em(2) }
  ])
  assert.deepEqual(
    ls.map((l) => l.tipo === 'fala' && l.aviso === true),
    [true, false]
  )
})

// 15/11: "review final passou" só com corrige e bloqueia zerados; com corrige > 0 o aviso diz que o review pediu correção.
test('fatosDasLinhas: review final com a corrigir não "passou"', () => {
  const rev = (achados: { bloqueia: number; corrige: number; nit: number }) => [{ tipo: 'review', em: em(5), fase: null, final: true, sintese: false, achados: { ...achados, endurece: null }, ms: null }] as unknown as Parameters<typeof fatosDasLinhas>[0]
  const [corrige] = fatosDasLinhas(rev({ bloqueia: 0, corrige: 2, nit: 1 }), em(0))
  assert.equal(corrige!.texto, 'o review final pediu correção: 2 a corrigir.')
  assert.equal(corrige!.tipo, 'correcao')
  const [limpo] = fatosDasLinhas(rev({ bloqueia: 0, corrige: 0, nit: 3 }), em(0))
  assert.equal(limpo!.texto, 'review final passou (3 detalhes).')
  const [bloqueia] = fatosDasLinhas(rev({ bloqueia: 1, corrige: 2, nit: 0 }), em(0))
  assert.match(bloqueia!.texto, /pediu correção: 1 achado\(s\) que bloqueiam/)
})

test('a resposta por prazo vira aviso URGENTE, dizendo que foi a Arquiteta sem o Jean; a resposta dele segue comum', () => {
  const fatos = fatosDasLinhas(linhasDe([{ seq: 0, event: 'pergunta', id: 'p1', tipo: 'pergunta', texto: 'Qual?', em: '2026-12-14T10:00:00.000Z' }, { seq: 1, event: 'resposta', id: 'p1', tipo: 'pergunta', texto: 'O prazo de 15 min venceu sem resposta do Jean: a Arquiteta segue a recomendação ("Opção A"). Não é resposta dele.', aprovado: false, respondidoPor: 'prazo', em: '2026-12-14T10:15:00.000Z' }, { seq: 2, event: 'pergunta', id: 'p2', tipo: 'pergunta', texto: 'E outra?', em: '2026-12-14T10:20:00.000Z' }, { seq: 3, event: 'resposta', id: 'p2', tipo: 'pergunta', texto: 'Opção B — porque sim', em: '2026-12-14T10:21:00.000Z' }] as EventoCru[]), '2026-12-14T09:00:00.000Z').filter((f) => f.chave.startsWith('resposta:'))
  const prazo = fatos.find((f) => f.chave === 'resposta:p1')!
  assert.equal(prazo.urgente, true)
  assert.equal(prazo.tipo, 'decisao')
  assert.match(prazo.texto, /a Arquiteta seguiu a recomendação sem a sua resposta \(o prazo venceu\): "Opção A"/)
  assert.doesNotMatch(prazo.texto, /respondida pelo Jean/)
  const dele = fatos.find((f) => f.chave === 'resposta:p2')!
  assert.equal(dele.urgente, false)
  assert.match(dele.texto, /pergunta respondida pelo Jean/)
  assert.equal(acordaOModelo(prazo), false, 'avisa e anota; só o cartão aberto acorda o modelo')
})
