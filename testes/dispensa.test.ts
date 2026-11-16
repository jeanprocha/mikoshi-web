// A fase dispensada e a atividade encerrada sem código (16/11, commit 299f211 da mikoshi). A ponte grava a dispensada com `estado: 'ok'` de
// propósito; estes testes garantem que nenhuma conta, rótulo ou frase da tela a trate como feita. As atividades de exemplo nascem aqui, numa
// raiz temporária, e não em `fixtures/raiz`: acrescentar atividade lá muda a contagem de várias outras suítes e as referências de tela.

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { entradasDoDetalhe } from '../compartilhado/diario.ts'
import {
  contagemDeFases,
  detalheDaDispensa,
  dispensaDe,
  encerradaSemCodigoDe,
  fraseDasFases,
  fraseDaSubstituicao,
  fraseDoEncerramento,
  fraseDoResumoDeFases,
  resumoDaDispensa,
  rotuloDaDecisao,
  ROTULO_ENCERRADA
} from '../compartilhado/dispensa.ts'
import { linhasDe } from '../compartilhado/linhas.ts'
import { passosDe, resumoDosPassos } from '../compartilhado/passos.ts'
import { decidirSinal } from '../compartilhado/sinal.ts'
import type { Fase } from '../compartilhado/tipos.ts'
import { detalhe, listar } from '../servidor/atividades.ts'

/** Os eventos da ponte precisam do `seq`; aqui ele é a posição. */
const L = (evs: Record<string, unknown>[]) => linhasDe(evs.map((e, i) => ({ seq: i + 1, ...e })) as never)

const DISPENSADA = { motivo: 'A prova mostrou que o plano não se cumpre.', triagem: 't-2', em: '2026-11-16T10:00:00.000Z' }
const fase = (numero: number, extra: Partial<Fase> = {}): Fase => ({ numero, nome: `Fase ${numero}`, estado: 'pendente', ...extra })

const FASES: Fase[] = [
  fase(1, { estado: 'ok', concluidaEm: '09:10', emCursoDesde: '09:00' }),
  fase(2, { estado: 'ok', dispensada: { ...DISPENSADA, motivo: 'Substituída pelas fases 4 e 5 da triagem t-2' }, substituidaPor: [4, 5] }),
  fase(3, { estado: 'ok', dispensada: DISPENSADA }),
  fase(4, { estado: 'pendente' })
]

test('dispensaDe: só vale com a forma da ponte; fase comum e valor torto não são dispensadas', () => {
  assert.equal(dispensaDe(fase(1)), null)
  assert.equal(dispensaDe({ dispensada: 'sim' as never }), null)
  assert.deepEqual(dispensaDe(fase(3, { dispensada: DISPENSADA })), DISPENSADA)
})

test('contagem: a dispensada fica `ok` na ponte mas não conta como feita', () => {
  assert.deepEqual(contagemDeFases(FASES), { total: 4, feitas: 1, dispensadas: 2 })
  assert.equal(fraseDasFases(contagemDeFases(FASES)), '1/4 fases, 2 dispensadas')
  assert.equal(fraseDasFases({ total: 2, feitas: 2, dispensadas: 0 }), '2/2 fases', 'sem dispensada, a frase é a de sempre')
  assert.equal(fraseDasFases({ total: 3, feitas: 2, dispensadas: 1 }), '2/3 fases, 1 dispensada')
  assert.equal(fraseDoResumoDeFases({ total: 2, ok: 0, dispensadas: 2 }), '0/2 fases, 2 dispensadas')
  assert.equal(fraseDoResumoDeFases({ total: 2, ok: 2 }), '2/2 fases', 'resumo de servidor antigo, sem o campo')
})

test('substituição: "pela fase 5", "pelas fases 5 e 6", e nada quando a fase não foi trocada', () => {
  assert.equal(fraseDaSubstituicao(fase(2, { substituidaPor: [5] })), 'Substituída pela fase 5')
  assert.equal(fraseDaSubstituicao(fase(2, { substituidaPor: [5, 6] })), 'Substituída pelas fases 5 e 6')
  assert.equal(fraseDaSubstituicao(fase(2, { substituidaPor: [5, 6, 7] })), 'Substituída pelas fases 5, 6 e 7')
  assert.equal(fraseDaSubstituicao(fase(2, { substituidaPor: [5, 5] })), 'Substituída pela fase 5', 'sem repetir')
  assert.equal(fraseDaSubstituicao(fase(2)), null)
})

test('resumo e detalhe da dispensa: curto onde falta espaço, inteiro no detalhe', () => {
  const longa = fase(3, { dispensada: { ...DISPENSADA, motivo: 'x'.repeat(300) } })
  assert.ok(resumoDaDispensa(longa, 60).length <= 60 && resumoDaDispensa(longa, 60).endsWith('…'))
  assert.equal(detalheDaDispensa(longa), `${'x'.repeat(300)} (triagem t-2)`)
  const trocada = FASES[1]!
  assert.equal(resumoDaDispensa(trocada), 'Substituída pelas fases 4 e 5')
  assert.equal(detalheDaDispensa(trocada), 'Substituída pelas fases 4 e 5 (triagem t-2)', 'o motivo que só repete a substituição não vem duas vezes')
  assert.equal(detalheDaDispensa(fase(2, { dispensada: DISPENSADA, substituidaPor: [5] })), 'Substituída pela fase 5. A prova mostrou que o plano não se cumpre. (triagem t-2)', 'um motivo próprio vem junto')
  assert.equal(resumoDaDispensa(fase(1)), '')
})

test('Linha de passos: a dispensada é um estado à parte, sem tempo nem custo, e não entra nas feitas', () => {
  const passos = passosDe([], FASES, {}, null)
  assert.deepEqual(passos.map((p) => [p.numero, p.estado]), [[1, 'feito'], [2, 'dispensada'], [3, 'dispensada'], [4, 'pendente']])
  const d = passos.find((p) => p.numero === 3)!
  assert.deepEqual([d.ms, d.custoUsd, d.inicio, d.fim], [null, null, null, null])
  assert.equal(d.ultima, DISPENSADA.motivo)
  assert.equal(passos.find((p) => p.numero === 2)!.ultima, 'Substituída pelas fases 4 e 5')
  assert.deepEqual(resumoDosPassos(passos), { fases: 4, feitas: 1, dispensadas: 2, ms: 0, totalMs: null, emCurso: null })
})

test('Linha de passos: a dispensada que já tinha linha do diário também não vira "feito" nem guarda a medida', () => {
  const linhas = L([
    { event: 'fase-inicio', ator: 'executor', fase: 3, nome: 'Fase 3', tentativa: 1, em: '2026-11-16T09:00:00.000Z' },
    { event: 'fase-fim', ator: 'executor', fase: 3, resultado: 'feito', ms: 60000, custoUsd: 1.2, em: '2026-11-16T09:01:00.000Z' }
  ] as never)
  const p = passosDe(linhas, FASES, { '3': { ms: 60000, custoUsd: 1.2, codigo: 0, tentativa: 1, voltas: 1, inicio: '2026-11-16T09:00:00.000Z', fim: '2026-11-16T09:01:00.000Z' } as never }, null).find((x) => x.numero === 3)!
  assert.deepEqual([p.estado, p.ms, p.custoUsd, p.codigo], ['dispensada', null, null, null])
})

test('encerrada sem código: a tela diz isso no lugar de "Concluída"', () => {
  const base = { estado: 'concluida' as const, pergunta: null, falhou: null, temFase: false, rotuloDoEstado: 'Concluída' }
  assert.equal(decidirSinal(base).rotulo, 'Concluída')
  const e = decidirSinal({ ...base, encerradaSemCodigo: true })
  assert.deepEqual([e.rotulo, e.cor], [ROTULO_ENCERRADA, 'neutro'])
  assert.equal(ROTULO_ENCERRADA, 'Encerrada sem código')
  assert.equal(decidirSinal({ ...base, estado: 'cancelada', encerradaSemCodigo: true }).rotulo, 'Cancelada')
})

test('triagem "encerrar": o rótulo e a frase do diário e do evento', () => {
  assert.equal(rotuloDaDecisao('encerrar'), 'Encerrar sem código')
  assert.equal(rotuloDaDecisao('fase'), 'fase', 'as outras decisões seguem como a tela já as dizia')
  assert.equal(fraseDoEncerramento([3, 4]), 'A triagem encerrou a atividade sem código: fases 3 e 4 dispensadas')
  assert.equal(fraseDoEncerramento([3]), 'A triagem encerrou a atividade sem código: fase 3 dispensada')
  assert.equal(fraseDoEncerramento([]), 'A triagem encerrou a atividade sem código.')
  const linhas = L([{ event: 'triagem-respondida', ator: 'arquiteta', id: 't-2', decisao: 'encerrar', fases: [3, 4], em: '2026-11-16T10:00:00.000Z' }] as never)
  assert.equal(linhas.length, 1)
  assert.match(JSON.stringify(linhas[0]), /A triagem encerrou a atividade sem código: fases 3 e 4 dispensadas\./)
  const outra = L([{ event: 'triagem-respondida', ator: 'arquiteta', id: 't-3', decisao: 'fase', fases: [5], em: '2026-11-16T10:00:00.000Z' }] as never)
  assert.match(JSON.stringify(outra[0]), /Respondeu a triagem: fase\./)
})

test('diário: a triagem respondida com "encerrar" ganha a frase do encerramento no título', () => {
  const entradas = entradasDoDetalhe({
    fases: [],
    triagem: { id: 't-2', em: '2026-11-16T09:50:00.000Z', motivo: 'A prova mostrou que o plano não se cumpre.', fase: 3, bloqueia: false, achados: [], resposta: { em: '2026-11-16T10:00:00.000Z', decisao: 'encerrar', fases: [3, 4], pendencias: [], texto: 'Encerrar.' } }
  } as never)
  const resposta = entradas.find((x) => x.id === 'triagem:t-2:resposta')!
  assert.equal(resposta.titulo, 'A triagem encerrou a atividade sem código: fases 3 e 4 dispensadas')
})

// ---- o servidor: o resumo e o detalhe de duas atividades de exemplo

const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-web-dispensa-'))
after(() => rmSync(raiz, { recursive: true, force: true }))

const ENCERRADA = 'lab-2026-11-16-encerrada-sem-codigo'
const SUBSTITUIDA = 'lab-2026-11-16-fase-substituida'

function criar(local: 'atividades' | 'backlog', slug: string, corpo: Record<string, unknown>): void {
  const pasta = join(raiz, local, slug)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ apelido: 'lab', slug, titulo: slug, criadaEm: '2026-11-16T08:00:00.000Z', ...corpo }))
}

criar('backlog', ENCERRADA, {
  estado: 'concluida',
  concluidaEm: '2026-11-16T11:00:00.000Z',
  fases: [fase(1, { estado: 'ok', dispensada: DISPENSADA }), fase(2, { estado: 'ok', dispensada: DISPENSADA })],
  encerradaSemCodigo: { triagem: 't-2', motivo: 'O plano não se cumpre.', evidencia: 'provas/prova.txt mostra a recusa do legado.', fases: [1, 2], em: '2026-11-16T10:00:00.000Z' }
})
criar('atividades', SUBSTITUIDA, {
  estado: 'executando',
  fases: [fase(1, { estado: 'ok' }), fase(2, { estado: 'ok', dispensada: { ...DISPENSADA, motivo: 'Substituída pela fase 3 da triagem t-1' }, substituidaPor: [3] }), fase(3, { estado: 'em-curso', origem: 'triagem', acrescentadaEm: '10:00' })]
})

test('servidor: o resumo não conta a dispensada como pronta e marca a encerrada sem código', () => {
  const { emCurso, backlog } = listar(raiz)
  const enc = backlog.find((a) => a.slug === ENCERRADA)!
  assert.deepEqual(enc.fases, { total: 2, ok: 0, emCurso: 0, acrescentadas: 0, dispensadas: 2 })
  assert.equal(enc.encerradaSemCodigo, true)
  const sub = emCurso.find((a) => a.slug === SUBSTITUIDA)!
  assert.deepEqual(sub.fases, { total: 3, ok: 1, emCurso: 1, acrescentadas: 1, dispensadas: 1 })
  assert.equal(sub.encerradaSemCodigo, undefined, 'só a encerrada leva a marca')
})

test('servidor: atividade antiga, sem os campos novos, segue igual (sem `dispensadas` nem marca)', () => {
  criar('atividades', 'lab-2026-11-16-antiga', { estado: 'executando', fases: [fase(1, { estado: 'ok' }), fase(2, { estado: 'pendente' })] })
  const antiga = listar(raiz).emCurso.find((a) => a.slug === 'lab-2026-11-16-antiga')!
  assert.deepEqual(antiga.fases, { total: 2, ok: 1, emCurso: 0, acrescentadas: 0 })
  assert.ok(!('encerradaSemCodigo' in antiga))
})

test('servidor: o detalhe da encerrada leva o motivo e a evidência para a tela', () => {
  const d = detalhe(raiz, ENCERRADA)!
  const e = encerradaSemCodigoDe(d.atividade)!
  assert.deepEqual([e.triagem, e.fases], ['t-2', [1, 2]])
  assert.match(e.evidencia, /recusa do legado/)
  assert.equal(encerradaSemCodigoDe({ encerradaSemCodigo: undefined }), null)
})
