// 15/11 (avaliação de 14/11, E2): o aviso do ok do merge leva "Para conferir", o que a web mede sozinha na pasta da atividade:
// review sem veredito, nota da QA sem destino ou "superada", e "passou" cuja prova tem passo FALHOU no resumo.md.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fatoDaPergunta } from '../compartilhado/avisos.ts'
import { acompanharAtividades, ligarAcompanhamento } from '../servidor/acompanhamento.ts'
import { arquivosDaConversa, type ExecutorSystemd } from '../servidor/conversa.ts'
import { notasDaQaSemDestino, paraConferirDoMerge, passouComProvaQueFalhou, reviewSemVeredito } from '../servidor/para-conferir.ts'
import { DEMO, raizTemporaria } from './apoio.ts'

function pasta(): string {
  const dir = mkdtempSync(join(tmpdir(), 'para-conferir-'))
  after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const grava = (dir: string, arq: string, texto: string) => {
  const alvo = join(dir, arq)
  mkdirSync(join(alvo, '..'), { recursive: true })
  writeFileSync(alvo, texto, 'utf8')
}
const jsonl = (...l: object[]) => l.map((x) => JSON.stringify(x)).join('\n') + '\n'

test('reviewSemVeredito: arquivo ausente, sem a linha Veredito, título vazio e review completo', () => {
  const d = pasta()
  assert.match(reviewSemVeredito(d)!, /não existe/)
  grava(d, 'REVIEW.md', '# Review\n\n## Caminhos\n\n- a.ts\n')
  assert.match(reviewSemVeredito(d)!, /sem a linha "Veredito"/)
  grava(d, 'REVIEW.md', '## Veredito do revisor\n\n## O que a Arquiteta decidiu\n\ntexto\n')
  assert.match(reviewSemVeredito(d)!, /nada escrito depois/, 'o texto da seção seguinte não é veredito')
  grava(d, 'REVIEW.md', '## Veredito do revisor\n\n- [corrige] a.ts:3 — falta o caso X\nSuíte: rodada\n')
  assert.equal(reviewSemVeredito(d), null)
})

test('notasDaQaSemDestino: só nota da QA sem destino ou superada; o resto do arquivo é ignorado', () => {
  const d = pasta()
  grava(
    d,
    'fases/achados.jsonl',
    jsonl(
      { id: 'a-1', origem: 'qa', nivel: 'corrige', oQue: 'o 500 ao salvar', destino: null },
      { id: 'a-2', origem: 'qa', nivel: 'bloqueia', oQue: 'nota antiga', destino: 'superada:rodada-2' },
      { id: 'a-3', origem: 'qa', nivel: 'nit', oQue: 'já resolvida', destino: 'pendencia:p-1' },
      { id: 'a-4', origem: 'dev', nivel: 'nit', oQue: 'do dev', destino: null },
      { fase: 2, arquivo: 'x.ts', linha: 3, texto: 'revisor de fundo', gravidade: 'alta' }
    ) + 'linha cortada {\n'
  )
  const r = notasDaQaSemDestino(d)
  assert.equal(r.length, 2)
  assert.match(r[0]!, /^a-1 \[corrige\] sem destino: o 500/)
  assert.match(r[1]!, /^a-2 \[bloqueia\] superada:rodada-2/)
})

test('passouComProvaQueFalhou: cruza o "passou" do qa.json com o resumo.md da prova (com ou sem prefixo de rodada)', () => {
  const d = pasta()
  grava(d, 'qa.json', JSON.stringify({ rodada: 2, veredito: 'aprovado', notas: [], criterios: [
    { id: 'C1', resultado: 'passou', prova: 'provas/tela-1' },
    { id: 'C2', resultado: 'passou', prova: 'rodada 1: tela-2' },
    { id: 'C3', resultado: 'falhou', prova: 'provas/tela-1' },
    { id: 'C4', resultado: 'passou', prova: 'provas/nao-existe' }
  ] }))
  grava(d, 'provas/tela-1/resumo.md', 'Prova de tela: FALHOU no passo 3 (clicar)\n1 · abrir → ok\n3 · clicar → FALHOU — alvo não achado\n')
  grava(d, 'provas/tela-2/resumo.md', 'Prova de tela: OK — 4 passo(s)\n1 · abrir → ok\n')
  const r = passouComProvaQueFalhou(d)
  assert.equal(r.length, 1)
  assert.match(r[0]!, /^C1 cita tela-1: "Prova de tela: FALHOU no passo 3/)
  assert.match(r[0]!, /\(\+1\)/)
})

test('paraConferirDoMerge: sempre as três medidas; sem pasta, nada', () => {
  assert.equal(paraConferirDoMerge(null), null)
  const d = pasta()
  const limpo = paraConferirDoMerge(d)!
  assert.match(limpo, /^Para conferir \(medido pela web/)
  assert.match(limpo, /Review: REVIEW\.md não existe/)
  assert.match(limpo, /Notas da QA sem destino ou "superada": nenhuma\./)
  assert.match(limpo, /FALHOU" no resumo\.md: nenhum\./)
})

test('fatoDaPergunta: a seção entra no ok do merge e só nele', () => {
  const secao = 'Para conferir (medido pela web): - Review: ok'
  assert.ok(fatoDaPergunta({ id: 'm1', tipo: 'gate-merge', texto: 'Merge.' }, secao).texto.includes(secao))
  assert.ok(!fatoDaPergunta({ id: 'm2', tipo: 'gate-merge', texto: 'Merge.' }).texto.includes('Para conferir'))
})

test('acompanharAtividades: o aviso do ok do merge sai com "Para conferir"; o do plano não', async () => {
  const exec: ExecutorSystemd = async () => true
  for (const tipo of ['gate-merge', 'gate-plano']) {
    const raiz = raizTemporaria()
    ligarAcompanhamento(raiz, DEMO, new Date('2000-01-01T00:00:00Z'))
    const arqPergunta = join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.pergunta.json')
    const p = JSON.parse(readFileSync(arqPergunta, 'utf8'))
    writeFileSync(arqPergunta, JSON.stringify({ ...p, tipo }))
    grava(join(raiz, 'atividades', DEMO), 'REVIEW.md', '# sem veredito\n')
    await acompanharAtividades(raiz, exec, () => new Date('2026-11-15T12:00:00Z'))
    const fila = readFileSync(arquivosDaConversa(raiz, `ca-${DEMO}`).entrada, 'utf8')
    assert.equal(fila.includes('Para conferir'), tipo === 'gate-merge', tipo)
    if (tipo === 'gate-merge') assert.match(fila, /sem a linha \\"Veredito\\"/)
  }
})
