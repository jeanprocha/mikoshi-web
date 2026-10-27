import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BLOCO_DA_DOCUMENTACAO, extrairDocumentacaoDoMerge } from '../compartilhado/merge.ts'
import { nomeDoDocumento } from '../web/src/diff.ts'

// G.29 bloco 1b: o bloco "Documentação escrita pela arquiteta" do ok do merge, como `blocoDaDocumentacaoNoCartao` da ponte o
// escreve, sai do markdown e vira itens; o resto do texto fica como estava.

const BLOCO = `${BLOCO_DA_DOCUMENTACAO}\n- d-1 (base de conhecimento): \`docs/.IA/decisoes/0004.md\` — A atividade criou um estado novo.\n- d-2 (base da verdade): \`README.md\`, \`docs/PRODUTO.md\` — O review achou a afirmação errada.\n- d-3 (base da verdade): \`CHANGELOG.md\``

test('o bloco da documentação sai do texto do merge e vira itens, cada um com id, base, arquivos e motivo', () => {
  const texto = `**Fica de fora:** nada.\n\n${BLOCO}\n\n**Roteiro para você testar:**\n\n1. rode`
  const r = extrairDocumentacaoDoMerge(texto)
  assert.deepEqual(r.itens, [
    { id: 'd-1', base: 'base de conhecimento', arquivos: ['docs/.IA/decisoes/0004.md'], motivo: 'A atividade criou um estado novo.' },
    { id: 'd-2', base: 'base da verdade', arquivos: ['README.md', 'docs/PRODUTO.md'], motivo: 'O review achou a afirmação errada.' },
    { id: 'd-3', base: 'base da verdade', arquivos: ['CHANGELOG.md'], motivo: '' }
  ])
  assert.equal(r.texto, '**Fica de fora:** nada.\n\n**Roteiro para você testar:**\n\n1. rode')
})

test('sem o bloco (ponte antiga) ou com o bloco vazio, o texto volta intacto e não há itens', () => {
  for (const t of ['**Fica de fora:** nada.', `${BLOCO_DA_DOCUMENTACAO}\n\n**Roteiro:** x`, '']) assert.deepEqual(extrairDocumentacaoDoMerge(t), { texto: t, itens: [] }, JSON.stringify(t))
  // No fim do texto, sem bloco depois: o que vem antes fica.
  assert.deepEqual(extrairDocumentacaoDoMerge(`antes\n\n${BLOCO}`).texto, 'antes')
})

test('o nome na gaveta: Documentação N · diff para fases/doc-N.diff, e a verificação do projeto com a fase', () => {
  assert.equal(nomeDoDocumento('fases/doc-1.diff'), 'Documentação 1 · diff')
  assert.equal(nomeDoDocumento('fases/doc-12.diff'), 'Documentação 12 · diff')
  assert.equal(nomeDoDocumento('fases/fase-3.diff'), 'Fase 3 · diff')
  assert.equal(nomeDoDocumento('fases/verificacao-fase-7.antes.json'), 'Fase 7 · verificação (antes)')
  assert.equal(nomeDoDocumento('fases/verificacao-fase-7.depois.json'), 'Fase 7 · verificação (depois)')
  assert.equal(nomeDoDocumento('fases/doc-1.md'), 'fases/doc-1')
})
