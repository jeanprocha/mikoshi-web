import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contagemDePendencias, correcoesDoTechleadDe, documentacoesDe, modeloDaQaDe, numeroDaDocumentacao, origemDaFase, padroesDaFase, papelDe, pendenciasDe, previewAtivoDe, qaDe, testeDecididoDe, triagemDe, verificacaoDaFase, vistaDoAmbiente } from '../compartilhado/agentes.ts'

// O que os arquivos de passagem do G.29 (docs/PLANO-G29.md §3) trazem é escrito por outro programa: a tela os lê com
// cuidado. Estes testes fixam o que cada leitor aceita e o que joga fora.

test('papel com a bola: o que não é um dos quatro é a Arquiteta', () => {
  for (const p of ['po', 'arquiteta', 'techlead', 'qa']) assert.equal(papelDe(p), p)
  for (const p of [undefined, null, '', 'dev', 'executor', 'TECHLEAD', 7, {}]) assert.equal(papelDe(p), 'arquiteta', String(p))
})

test('origem da fase: QA, review, triagem e techlead marcam; a do plano e a desconhecida não', () => {
  assert.equal(origemDaFase('qa'), 'qa')
  assert.equal(origemDaFase('review'), 'review')
  assert.equal(origemDaFase('triagem'), 'triagem')
  // G.29 bloco 1b: a correção que o techlead abre por conta própria.
  assert.equal(origemDaFase('techlead'), 'techlead')
  for (const o of ['plano', 'outra', '', undefined, 3, 'TECHLEAD']) assert.equal(origemDaFase(o), null, String(o))
})

test('G.29 bloco 1b: correções do techlead é um inteiro de 0 para cima; o resto é "sem o campo"', () => {
  assert.equal(correcoesDoTechleadDe(0), 0)
  assert.equal(correcoesDoTechleadDe(2), 2)
  for (const v of [undefined, null, '1', -1, 1.5, {}]) assert.equal(correcoesDoTechleadDe(v), null, String(v))
})

test('G.29 bloco 1: padrões da fase são só os textos; verificação exige o resumo e só pinta com nova_falha true', () => {
  assert.deepEqual(padroesDaFase(['CLAUDE.md §Comandos: linha de uso', '  ', 7, 'como prazo faz']), ['CLAUDE.md §Comandos: linha de uso', 'como prazo faz'])
  for (const v of [undefined, null, 'x', {}]) assert.deepEqual(padroesDaFase(v), [], String(v))
  const v = verificacaoDaFase({ nova_falha: true, resumo: '`npm run lint` → 1 (antes 0, NOVO)', novas: [{ comando: 'npm run lint', codigo: 1 }, { codigo: 2 }, 'x'], antigas: [{ comando: 'tsc' }] })!
  assert.deepEqual(v, { nova_falha: true, resumo: '`npm run lint` → 1 (antes 0, NOVO)', novas: [{ comando: 'npm run lint', codigo: 1 }], antigas: [{ comando: 'tsc', codigo: 1 }] })
  assert.deepEqual(verificacaoDaFase({ nova_falha: 'sim', resumo: 'ok' }), { nova_falha: false, resumo: 'ok', novas: [], antigas: [] }, 'nova_falha torta não pinta de vermelho')
  for (const cru of [undefined, null, {}, { nova_falha: true }, { resumo: '   ' }, []]) assert.equal(verificacaoDaFase(cru), null, JSON.stringify(cru))
})

test('G.29 bloco 1b: documentações do atividade.json — id e arquivo obrigatórios, base fora dos dois vira conhecimento', () => {
  const d = documentacoesDe([
    { id: 'd-1', em: '2026-10-27T12:08:30.000Z', arquivos: ['docs/.IA/decisoes/0004.md', ''], motivo: 'ADR do estado novo', base: 'conhecimento', custoUsd: 0.04, modelo: 'claude-sonnet-5', diff: 'fases/doc-1.diff' },
    { id: 'd-2', arquivos: ['README.md'], base: 'verdade' },
    { id: 'd-3', arquivos: [] },
    { arquivos: ['x.md'] },
    { id: 'd-5', arquivos: ['y.md'], base: 'outra', custoUsd: 'caro' },
    'd-6'
  ])!
  assert.deepEqual(d.map((x) => x.id), ['d-1', 'd-2', 'd-5'])
  assert.deepEqual(d[0], { id: 'd-1', em: '2026-10-27T12:08:30.000Z', arquivos: ['docs/.IA/decisoes/0004.md'], motivo: 'ADR do estado novo', base: 'conhecimento', custoUsd: 0.04, modelo: 'claude-sonnet-5' })
  assert.deepEqual(d[1], { id: 'd-2', arquivos: ['README.md'], motivo: '', base: 'verdade', custoUsd: null })
  assert.deepEqual([d[2]!.base, d[2]!.custoUsd], ['conhecimento', null])
  for (const cru of [undefined, null, [], {}, 'x', [{ id: 'd-1' }]]) assert.equal(documentacoesDe(cru), null, JSON.stringify(cru))
  assert.equal(numeroDaDocumentacao('d-12'), 12)
  for (const id of ['d-', 'doc-1', '1', 'd-1a']) assert.equal(numeroDaDocumentacao(id), null, id)
})

const QA_OK = {
  rodada: 1,
  em: '2026-10-27T09:06:40.000Z',
  veredito: 'reprovado',
  criterios: [
    { id: 'C1', resultado: 'passou', prova: 'provas/qa/c1/', como: 'renomeou' },
    { id: 'C2', resultado: 'falhou', prova: 'provas/qa/c2/', oQueVi: 'saiu 1', esperava: 'saía 0', porque: 'trava de estado' },
    { id: 'C6', resultado: 'nao-testavel-aqui', porque: 'só se prova por código' }
  ],
  notas: [{ nivel: 'nit', oQue: 'mensagem de uso', onde: 'bin/tarefa.js' }]
}

test('qa.json: N de M é contado dos critérios, e cada critério guarda o que a QA viu', () => {
  const q = qaDe(QA_OK)!
  assert.equal(q.veredito, 'reprovado')
  assert.deepEqual([q.provados, q.total, q.rodada], [1, 3, 1])
  assert.deepEqual(q.criterios.map((c) => [c.id, c.resultado]), [['C1', 'passou'], ['C2', 'falhou'], ['C6', 'nao-testavel-aqui']])
  assert.deepEqual(q.criterios[1], { id: 'C2', resultado: 'falhou', prova: 'provas/qa/c2/', oQueVi: 'saiu 1', esperava: 'saía 0', porque: 'trava de estado' })
  assert.deepEqual(q.notas, [{ nivel: 'nit', oQue: 'mensagem de uso', onde: 'bin/tarefa.js' }])
})

test('qa.json: sem veredito válido ou sem critério nenhum não há o que mostrar; critério torto sai em vez de virar "passou"', () => {
  for (const cru of [null, 'x', [], {}, { ...QA_OK, veredito: 'talvez' }, { ...QA_OK, veredito: undefined }, { ...QA_OK, criterios: [] }, { ...QA_OK, criterios: 'C1' }, { ...QA_OK, criterios: [{ id: 'C1', resultado: 'ok' }] }]) assert.equal(qaDe(cru), null, JSON.stringify(cru))
  const q = qaDe({ ...QA_OK, criterios: [{ id: 'C1', resultado: 'passou' }, { resultado: 'passou' }, { id: 'C3', resultado: 'inventado' }, 'C4'], rodada: 'dois', notas: [{ nivel: 'corrige' }, 7] })!
  assert.deepEqual([q.total, q.provados, q.rodada, q.notas.length], [1, 1, 1, 0], 'só o C1 tem a forma; rodada torta vira 1; nota sem texto sai')
})

test('pendencias.json: título obrigatório, id e nível com padrão, subAtividade vazia vira null', () => {
  const p = pendenciasDe({
    pendencias: [
      { id: 'p-1', titulo: 'README', motivo: 'documentação', nivel: 'bloqueia', achados: ['a-2', '', 7], subAtividade: 'rein-2026-10-27-readme' },
      { titulo: 'Plural', subAtividade: '  ' },
      { motivo: 'sem título' },
      'x'
    ]
  })!
  assert.equal(p.length, 2)
  assert.deepEqual(p[0], { id: 'p-1', titulo: 'README', motivo: 'documentação', nivel: 'bloqueia', achados: ['a-2'], subAtividade: 'rein-2026-10-27-readme' })
  assert.deepEqual(p[1], { id: 'p-2', titulo: 'Plural', motivo: '', nivel: 'corrige', achados: [], subAtividade: null })
  for (const cru of [null, [], 'x', {}, { pendencias: [] }, { pendencias: 'a' }]) assert.equal(pendenciasDe(cru), null, JSON.stringify(cru))
})

test('contagem de pendências do aviso: número, lista, ou nada', () => {
  assert.equal(contagemDePendencias(3), 3)
  assert.equal(contagemDePendencias(0), 0)
  assert.equal(contagemDePendencias([{}, {}]), 2)
  for (const v of [undefined, null, '2', -1, 1.5, {}]) assert.equal(contagemDePendencias(v), null, String(v))
})

test('triagem.json: sem resposta está aberta; a resposta guarda a decisão, as fases e as pendências', () => {
  const aberta = triagemDe({ id: 't-1', em: '2026-10-27T10:10:20.000Z', motivo: 'O achado bloqueia o C5.', fase: 5, bloqueia: true, achados: ['a-3'] })!
  assert.deepEqual(aberta, { id: 't-1', em: '2026-10-27T10:10:20.000Z', motivo: 'O achado bloqueia o C5.', fase: 5, bloqueia: true, achados: ['a-3'], resposta: null })
  const respondida = triagemDe({ id: 't-1', motivo: 'm', fase: 4, resposta: { em: '2026-10-27T10:20:00.000Z', decisao: 'fase', fases: [9, '10', 'x'], pendencias: ['p-2'], texto: 'Abri a fase 9.' } })!
  assert.deepEqual(respondida.resposta, { em: '2026-10-27T10:20:00.000Z', decisao: 'fase', fases: [9, 10], pendencias: ['p-2'], texto: 'Abri a fase 9.' })
  assert.equal(respondida.bloqueia, false)
})

test('triagem.json: sem motivo não há pergunta; resposta sem decisão é como não ter (segue aberta)', () => {
  for (const cru of [null, 'x', [], {}, { id: 't-1' }, { motivo: '  ' }]) assert.equal(triagemDe(cru), null, JSON.stringify(cru))
  assert.equal(triagemDe({ motivo: 'm', resposta: {} })!.resposta, null)
  assert.equal(triagemDe({ motivo: 'm', resposta: { texto: 'sem decisão' } })!.resposta, null)
  assert.equal(triagemDe({ motivo: 'm' })!.id, 't-1', 'sem id, o padrão do plano (uma por vez)')
})

// 28/10: o teste que o techlead decidiu, o modelo da QA e o preview de pé — arquivos escritos pela ponte, lidos com cuidado.
test('teste decidido: arquivo e caso são o mínimo; a situação desconhecida não derruba a linha', () => {
  assert.deepEqual(testeDecididoDe({ arquivo: 'testar.mjs', caso: 'renomear em concluída', situacao: 'estendido', redundancia: 'não repete C1', comando: 'node testar.mjs', em: '2026-10-28T10:00:00Z', tentativa: 2 }), {
    arquivo: 'testar.mjs', caso: 'renomear em concluída', situacao: 'estendido', redundancia: 'não repete C1', comando: 'node testar.mjs', em: '2026-10-28T10:00:00Z', tentativa: 2
  })
  assert.equal(testeDecididoDe({ arquivo: 'a.ts', caso: 'x', situacao: 'ja-coberto' })?.situacao, 'ja-coberto')
  assert.equal(testeDecididoDe({ arquivo: 'a.ts', caso: 'x', situacao: 'inventada' })?.situacao, null)
  for (const v of [undefined, null, 'x', [], {}, { arquivo: 'a.ts' }, { caso: 'x' }, { arquivo: ' ', caso: 'x' }]) assert.equal(testeDecididoDe(v), null, JSON.stringify(v))
})

test('ambiente da atividade (15/11): o estado que a plataforma grava chega à tela, e o que não é estado conhecido some', () => {
  const base = { url: 'http://h/preview/x/', entrada: 'http://h/preview/x/entrar?c=1', login: 'preview', subidoEm: '2026-11-15T11:00:00Z' }
  const p = previewAtivoDe({ ...base, estado: 'reiniciando', em: '2026-11-15T11:05:00Z', foto: { Api: 'abc', Web: '', X: 3 }, entrega: { em: '2026-11-15T11:06:00Z', foto: { Api: 'def' } }, motivo: ' ' }, true)
  assert.equal(p?.estado, 'reiniciando')
  assert.equal(p?.em, '2026-11-15T11:05:00Z')
  assert.deepEqual(p?.foto, { Api: 'abc' }, 'só sha em texto')
  assert.deepEqual(p?.entrega, { em: '2026-11-15T11:06:00Z', foto: { Api: 'def' } })
  assert.equal('motivo' in (p ?? {}), false, 'motivo em branco não entra')
  assert.equal(previewAtivoDe({ ...base, estado: 'inventado' })?.estado, undefined)
  assert.equal(previewAtivoDe({ ...base, entrega: { foto: { A: 'x' } } })?.entrega, undefined, 'entrega sem hora não vale')
})

test('vista do ambiente: subindo, de pé, reiniciando, caiu e encerrado; link só de pé; de pé com o processo morto é "caiu"', () => {
  const reg = (estado: string, extra = {}, dePe: boolean | null = null) => previewAtivoDe({ url: 'http://h/preview/x/', entrada: 'http://h/preview/x/entrar', estado, em: '2026-11-15T11:00:00Z', ...extra }, dePe)
  assert.deepEqual(vistaDoAmbiente(reg('subindo')), { estado: 'subindo', rotulo: 'Ambiente subindo', tom: 'amarelo', link: false, motivo: null, em: '2026-11-15T11:00:00Z' })
  const dePeOk = vistaDoAmbiente(reg('de-pe', {}, true))
  assert.equal(dePeOk?.rotulo, 'Ambiente de pé')
  assert.equal(dePeOk?.tom, 'verde')
  assert.equal(dePeOk?.link, true)
  assert.equal(vistaDoAmbiente(reg('de-pe', {}, null))?.link, true, 'sem como conferir o processo, vale o que a plataforma gravou')
  assert.equal(vistaDoAmbiente(reg('reiniciando', {}, false))?.estado, 'reiniciando', 'no reinício o processo antigo morre de propósito')
  assert.equal(vistaDoAmbiente(reg('reiniciando'))?.link, false)
  const caiu = vistaDoAmbiente(reg('caiu', { motivo: 'o comando saiu (código 3)' }))
  assert.equal(caiu?.tom, 'vermelho')
  assert.equal(caiu?.motivo, 'o comando saiu (código 3)')
  const morreu = vistaDoAmbiente(reg('de-pe', {}, false))
  assert.equal(morreu?.estado, 'caiu', 'o arquivo diz de pé, o processo não existe mais (prazo ou queda)')
  assert.equal(morreu?.link, false)
  assert.ok(morreu?.motivo)
  assert.equal(vistaDoAmbiente(reg('encerrado'))?.tom, 'neutro')
  // o registro antigo, de subir_preview, sem estado: vale pelo processo; sem como saber, a tela não afirma nada
  assert.equal(vistaDoAmbiente(reg(undefined as unknown as string, {}, true))?.estado, 'de-pe')
  assert.equal(vistaDoAmbiente(reg(undefined as unknown as string, {}, false))?.estado, 'caiu')
  assert.equal(vistaDoAmbiente(reg(undefined as unknown as string, {}, null)), null)
  assert.equal(vistaDoAmbiente(null), null)
})

test('modelo da QA: só diz o que a Arquiteta decidiu; plano sem o modelo ou QA dispensada não inventa "Sonnet"', () => {
  assert.deepEqual(modeloDaQaDe({ exigida: true, modelo: 'claude-sonnet-5' }), { modelo: 'claude-sonnet-5', motivo: null })
  assert.deepEqual(modeloDaQaDe({ exigida: true, modelo: 'claude-haiku-4-5', motivoDoModelo: ' só saída de comando ' }), { modelo: 'claude-haiku-4-5', motivo: 'só saída de comando' })
  for (const v of [undefined, null, 'x', {}, { exigida: true }, { exigida: true, motivo: 'tela' }, { exigida: false, modelo: 'claude-sonnet-5' }, { modelo: '' }]) assert.equal(modeloDaQaDe(v), null, JSON.stringify(v))
})

test('preview ativo: a entrada é o mínimo; "de pé" é do servidor, não do arquivo', () => {
  const cru = { url: 'http://h/preview/x/', entrada: 'http://h/preview/x/#/inicio', login: 'preview', subidoEm: '2026-10-28T09:00:00Z', repositorio: 'api' }
  assert.deepEqual(previewAtivoDe(cru, true), { ...cru, dePe: true })
  assert.equal(previewAtivoDe(cru)?.dePe, null)
  assert.equal(previewAtivoDe({ entrada: 'http://h/' })?.login, 'preview', 'o login do preview é o padrão')
  for (const v of [undefined, null, 'x', {}, { url: 'http://h/' }]) assert.equal(previewAtivoDe(v), null, JSON.stringify(v))
})
