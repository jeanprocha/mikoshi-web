import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resumoDoAviso, SEPARADOR_DA_ABERTURA } from '../compartilhado/avisos.ts'
import { confirmacaoDoAprovar } from '../compartilhado/cartao.ts'
import type { Linha } from '../compartilhado/linhas.ts'
import { blocosDoChat } from '../compartilhado/pernas.ts'

// 06/11: achados da atividade teste do Laboratório (docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md, §6 e §7, lotes B e C).

test('resumoDoAviso: uma frase por fato, sem o cartão, o anotado antes nem a abertura', () => {
  const corpo = [
    '- **PEDE SEU OK** — a PO pede o ok da SPEC. Texto: "SPEC enorme…" Cartão aberto: id `1` · botões…',
    '- **ANDAMENTO** — Fase 1 concluída.',
    '',
    'Anotado antes, sem pedir avaliação (já está na conversa):',
    '- **DECISÃO** — velha'
  ].join('\n')
  assert.equal(resumoDoAviso(`${corpo}${SEPARADOR_DA_ABERTURA}A atividade acabou de nascer`), '- **PEDE SEU OK** — a PO pede o ok da SPEC.\n- **ANDAMENTO** — Fase 1 concluída.')
})

test('blocosDoChat: o caminho do turno num grupo só, a resposta solta depois', () => {
  let seq = 0
  const fala = (texto: string, ator = 'claude'): Linha => ({ id: `f${++seq}`, seq, em: null, tipo: 'fala', ator, fase: null, texto, marco: false }) as unknown as Linha
  const ferr = (n: number): Linha => ({ id: `t${++seq}`, seq, em: null, tipo: 'ferramentas', ator: 'claude', fase: null, itens: Array.from({ length: n }, () => ({ nome: 'Read', alvo: 'x' })) }) as unknown as Linha
  const fim: Linha = { id: 'fim', seq: 99, em: null, tipo: 'turno-fim', ator: 'claude', fase: null, custoUsd: null, duracaoMs: null, turnos: null, interrompido: false, erro: null } as unknown as Linha
  const b = blocosDoChat([fala('aviso', 'jean'), ferr(2), fala('Vou ler a SPEC…'), ferr(3), fala('Agora o código…'), ferr(1), fala('## Ação recomendada\nAprovar.'), fim])
  assert.deepEqual(
    b.map((x) => x.tipo),
    ['marco', 'conferiu', 'marco', 'marco']
  )
  const g = b[1]!
  assert.ok(g.tipo === 'conferiu' && g.coisas === 6 && g.linhas.length === 5)
  assert.ok(b[2]!.tipo === 'marco' && b[2]!.linha.tipo === 'fala' && /Ação recomendada/.test(b[2]!.linha.texto))
})

test('confirmacaoDoAprovar: diz o que acontece de verdade com o comentário', () => {
  const spec = confirmacaoDoAprovar({ id: '1', tipo: 'gate-spec', texto: 'x' }, 'use * no fim')!
  assert.match(spec, /fica escrito na SPEC/)
  assert.doesNotMatch(spec, /só como observação/)
  assert.match(confirmacaoDoAprovar({ id: '2', tipo: 'gate-plano', texto: 'x' }, 'linha 24')!, /fica escrito no plano/)
})
