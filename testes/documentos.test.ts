import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { caminhoValido, LIMITE_BYTES, lerDocumento, listarDocumentos } from '../servidor/documentos.ts'
import { linhasDoGrupo, nomeDoDocumento, secoesDoPrompt } from '../web/src/diff.ts'
import { EM_FECHAMENTO, EM_QA, EM_TRIAGEM, raizTemporaria, VENCIDAS } from './apoio.ts'

const raiz = raizTemporaria()
const pasta = join(raiz, 'backlog', VENCIDAS)

test('lista os documentos do método primeiro e as fases em ordem numérica', () => {
  const docs = listarDocumentos(pasta).map((d) => d.caminho)
  assert.deepEqual(docs.slice(0, 6), ['SPEC.md', 'PLAN.md', 'REVIEW.md', 'historico.md', 'JUIZ.md', 'atividade.json'])
  const fases = docs.filter((d) => d.startsWith('fases/fase-'))
  assert.deepEqual(fases, ['fases/fase-1.diff', 'fases/fase-2.diff', 'fases/fase-3.diff', 'fases/fase-4.diff', 'fases/fase-5.diff', 'fases/fase-6.diff', 'fases/fase-7.diff'])
  assert.ok(!docs.includes('sessao.jsonl'), 'o histórico tem rota própria')
})

test('tipo e número da fase de cada documento', () => {
  const docs = listarDocumentos(pasta)
  assert.equal(docs.find((d) => d.caminho === 'PLAN.md')?.tipo, 'markdown')
  const f3 = docs.find((d) => d.caminho === 'fases/fase-3.diff')
  assert.equal(f3?.tipo, 'diff')
  assert.equal(f3?.fase, 3)
  assert.equal(docs.find((d) => d.caminho === 'fases/review-7.md')?.fase, 7)
})

test('lê um documento', () => {
  const plan = lerDocumento(pasta, 'PLAN.md')!
  assert.match(plan.conteudo, /vencida/)
  assert.equal(plan.cortado, false)
  assert.match(lerDocumento(pasta, 'fases/fase-1.diff')!.conteudo, /^diff --git/m)
})

test('recusa caminho fora da pasta, absoluto, oculto ou de tipo desconhecido', () => {
  for (const c of ['../atividade.json', 'fases/../../x.md', '/etc/passwd', '..', 'fases/sub/x.md', '.env', 'sessao.jsonl', 'binario.exe', 'SPEC.md\0x']) {
    assert.equal(caminhoValido(c), false, c)
    assert.equal(lerDocumento(pasta, c), null, c)
  }
})

test('documento grande é cortado no limite e avisa', () => {
  writeFileSync(join(pasta, 'grande.txt'), 'x'.repeat(LIMITE_BYTES + 10))
  const d = lerDocumento(pasta, 'grande.txt')!
  assert.equal(d.cortado, true)
  assert.equal(d.conteudo.length, LIMITE_BYTES)
})

test('G.29: QA.md, qa.json, pendencias.json e triagem.json vêm depois do REVIEW e antes do histórico', () => {
  const dir = (slug: string) => join(raiz, 'atividades', slug)
  const topo = (slug: string) => listarDocumentos(dir(slug)).map((d) => d.caminho).filter((c) => !c.startsWith('fases/') && !c.startsWith('prompts/'))
  assert.deepEqual(topo(EM_FECHAMENTO), ['SPEC.md', 'PLAN.md', 'plano.json', 'REVIEW.md', 'QA.md', 'qa.json', 'pendencias.json', 'preview-ativo.json', 'atividade.json'])
  assert.deepEqual(topo(EM_QA), ['SPEC.md', 'PLAN.md', 'QA.md', 'qa.json', 'atividade.json'])
  assert.deepEqual(topo(EM_TRIAGEM), ['SPEC.md', 'PLAN.md', 'triagem.json', 'atividade.json'])
  // Com tudo na pasta, a ordem fixa é a do plano.
  for (const n of ['QA.md', 'qa.json', 'pendencias.json', 'triagem.json', 'REVIEW.md', 'historico.md']) writeFileSync(join(dir(EM_QA), n), n.endsWith('.json') ? '{}' : '# x')
  assert.deepEqual(topo(EM_QA), ['SPEC.md', 'PLAN.md', 'REVIEW.md', 'QA.md', 'qa.json', 'pendencias.json', 'triagem.json', 'historico.md', 'atividade.json'])
})

test('G.29 bloco 1b: fases/doc-N.diff (a documentação da Arquiteta, sem fase) entra depois de todas as fases, com o número dela', () => {
  const dir = join(raiz, 'atividades', EM_FECHAMENTO)
  const docs = listarDocumentos(dir)
  const daPasta = docs.filter((d) => d.caminho.startsWith('fases/')).map((d) => d.caminho)
  assert.deepEqual(daPasta, ['fases/fase-1.diff', 'fases/fase-2.diff', 'fases/fase-3.diff', 'fases/doc-1.diff'])
  const doc1 = docs.find((d) => d.caminho === 'fases/doc-1.diff')!
  assert.deepEqual([doc1.tipo, doc1.fase, doc1.documentacao], ['diff', null, 1], 'não é fase: é a documentação 1')
  assert.deepEqual(docs.find((d) => d.caminho === 'fases/fase-2.diff')?.documentacao, null)
  assert.match(lerDocumento(dir, 'fases/doc-1.diff')!.conteudo, /^diff --git a\/docs\/\.IA\/decisoes/m)
  // Duas documentações e a verificação do projeto (G.29 bloco 1): ordem numérica, depois das fases; verificação com a fase dela.
  for (const n of ['doc-2.diff', 'doc-10.diff', 'verificacao-fase-7.antes.json', 'verificacao-fase-7.depois.json']) writeFileSync(join(dir, 'fases', n), n.endsWith('.json') ? '{}' : 'diff --git a/x b/x\n')
  const depois = listarDocumentos(dir)
  assert.deepEqual(
    depois.filter((d) => d.caminho.startsWith('fases/')).map((d) => d.caminho),
    ['fases/fase-1.diff', 'fases/fase-2.diff', 'fases/fase-3.diff', 'fases/verificacao-fase-7.antes.json', 'fases/verificacao-fase-7.depois.json', 'fases/doc-1.diff', 'fases/doc-2.diff', 'fases/doc-10.diff']
  )
  assert.equal(depois.find((d) => d.caminho === 'fases/verificacao-fase-7.depois.json')?.fase, 7)
})

test('G.29: a prova da QA (provas/qa/) fica fora da gaveta: só se abre pelo QA.md', () => {
  for (const c of ['provas/qa/c1/tela.txt', 'provas/qa/c1', 'provas/x.txt']) {
    assert.equal(caminhoValido(c), false, c)
    assert.equal(lerDocumento(join(raiz, 'atividades', EM_QA), c), null, c)
  }
  assert.equal(lerDocumento(join(raiz, 'atividades', EM_QA), 'qa.json')?.tipo, 'json')
})

test('item 19: prompts/*.md entram no fim da lista (um nível só), com nome por perna e as seções recolhíveis', () => {
  const dir = join(raiz, 'atividades', EM_FECHAMENTO)
  const docs = listarDocumentos(dir).map((d) => d.caminho)
  assert.deepEqual(docs.slice(-3), ['prompts/01-po.md', 'prompts/02-arquiteta-plano.md', 'prompts/revisor-1.md'], 'depois de tudo, em ordem')
  assert.ok(docs.indexOf('prompts/01-po.md') > docs.indexOf('fases/doc-1.diff'))
  const p = lerDocumento(dir, 'prompts/02-arquiteta-plano.md')!
  assert.equal(p.tipo, 'markdown')
  assert.match(p.conteudo, /^## System prompt$/m)
  for (const c of ['prompts/sub/x.md', 'prompts/../SPEC.md', 'prompts/x.exe', 'prompts']) {
    assert.equal(caminhoValido(c), false, c)
    assert.equal(lerDocumento(dir, c), null, c)
  }
  // Mais prompts, com os nomes do item 19: ordem numérica e os nomes legíveis da gaveta.
  for (const n of ['dev-fase-3-t1.md', 'revisor-2.md', 'qa.md', '10-techlead.md', '03-arquiteta-triagem.md']) writeFileSync(join(dir, 'prompts', n), '# x\n\n## System prompt\n\na\nb\n\n## Prompt de abertura\n\nc\n')
  const prompts = listarDocumentos(dir).map((d) => d.caminho).filter((c) => c.startsWith('prompts/'))
  assert.deepEqual(prompts, ['prompts/01-po.md', 'prompts/02-arquiteta-plano.md', 'prompts/03-arquiteta-triagem.md', 'prompts/10-techlead.md', 'prompts/dev-fase-3-t1.md', 'prompts/qa.md', 'prompts/revisor-1.md', 'prompts/revisor-2.md'])
  assert.deepEqual(prompts.map(nomeDoDocumento), ['Prompt 01 · PO', 'Prompt 02 · Arquiteta · plano', 'Prompt 03 · Arquiteta · triagem', 'Prompt 10 · Techlead', 'Pacote do dev · fase 3 · t1', 'Prompt · QA', 'Prompt · Revisor 1', 'Prompt · Revisor 2'])
  assert.equal(nomeDoDocumento('prompts/dev-fase-12.md'), 'Pacote do dev · fase 12')
  assert.equal(nomeDoDocumento('SPEC.md'), 'SPEC', 'o resto não muda')
  // 28/10: o revisor tem um prompt por revisão (revisor-N) e os dois arquivos novos de passagem têm nome.
  assert.equal(nomeDoDocumento('prompts/revisor-1.md'), 'Prompt · Revisor 1')
  assert.equal(nomeDoDocumento('plano.json'), 'Plano (dados)')
  assert.equal(nomeDoDocumento('preview-ativo.json'), 'Preview ativo')
  const s = secoesDoPrompt(lerDocumento(dir, 'prompts/qa.md')!.conteudo)
  assert.equal(s.cabeca, '# x')
  assert.deepEqual(s.secoes, [{ titulo: 'System prompt', corpo: 'a\nb', linhas: 2 }, { titulo: 'Prompt de abertura', corpo: 'c', linhas: 1 }])
  assert.deepEqual(secoesDoPrompt('## Só uma\n\nx'), { cabeca: '', secoes: [{ titulo: 'Só uma', corpo: 'x', linhas: 1 }] })
  assert.deepEqual(secoesDoPrompt('sem seção'), { cabeca: 'sem seção', secoes: [] })
})

test('06/11: no topo só SPEC, plano, review, QA e pendências; juízo, achados, triagem, histórico e caderno vão para a pasta da Mikoshi', async () => {
  const { grupoDoDocumento } = await import('../web/src/diff.ts')
  assert.deepEqual(['SPEC.md', 'PLAN.md', 'REVIEW.md', 'QA.md', 'pendencias.json', 'preview-ativo.json'].map(grupoDoDocumento), Array(6).fill('principal'))
  assert.deepEqual(['historico.md', 'JUIZ.md', 'caderno.md', 'triagem.json', 'fases/achados.jsonl', 'QA.rodada-1.md', 'diario.jsonl', 'NOVO.md'].map(grupoDoDocumento), Array(8).fill('mikoshi'))
  assert.deepEqual(['fases/fase-1.diff', 'fases/fase-1.resumo.md', 'fases/review-2.diff', 'fases/doc-1.diff', 'fases/verificacao-fase-1.antes.json'].map(grupoDoDocumento), Array(5).fill('fases'))
  assert.deepEqual(['atividade.json', 'spec.json', 'plano.json', 'qa.json', 'preview.json', 'qa.rodada-1.json'].map(grupoDoDocumento), Array(6).fill('dados'))
  assert.equal(grupoDoDocumento('prompts/02-arquiteta-plano.md'), 'prompts')
  assert.equal(grupoDoDocumento('prompts/dev-fase-3-t1.md'), 'pacotes')
})

test('29/10: o resumo da fase tem nome legível', () => {
  assert.equal(nomeDoDocumento('fases/fase-12.resumo.md'), 'Fase 12 · resumo')
})

test('linhasDoGrupo: o grupo aberto em linhas por fase, em ordem, sem repetir a fase no nome; o que não é de fase numa linha sem rótulo', () => {
  assert.deepEqual(linhasDoGrupo(['prompts/dev-fase-2-t1.md', 'prompts/dev-fase-1-t1.md', 'prompts/dev-fase-1-t2.md', 'prompts/dev-fase-10-t1.md']), [
    { rotulo: 'Fase 1', itens: [{ caminho: 'prompts/dev-fase-1-t1.md', nome: 't1' }, { caminho: 'prompts/dev-fase-1-t2.md', nome: 't2' }] },
    { rotulo: 'Fase 2', itens: [{ caminho: 'prompts/dev-fase-2-t1.md', nome: 't1' }] },
    { rotulo: 'Fase 10', itens: [{ caminho: 'prompts/dev-fase-10-t1.md', nome: 't1' }] }
  ])
  assert.deepEqual(
    linhasDoGrupo(['fases/fase-1.diff', 'fases/fase-1.resumo.md', 'fases/review-1.md']).map((l) => [l.rotulo, l.itens.map((i) => i.nome)]),
    [['Fase 1', ['diff', 'resumo', 'review']]]
  )
  const prompts = linhasDoGrupo(['prompts/01-po.md', 'prompts/02-arquiteta-plano.md'])
  assert.equal(prompts.length, 1)
  assert.equal(prompts[0]!.rotulo, null)
  assert.ok(prompts[0]!.itens.every((i) => !i.nome.startsWith('Prompt')))
})
