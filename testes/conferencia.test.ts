// 14/11 (ponto 3 da avaliação da semana, mudança 1; repositório mikoshi, docs/AVALIACAO-PONTO-3-CARTAO.md): o chat confere o ok antes do
// Jean. O cartão `conferencia: 'pedir'` fica escondido até o chat recomendar; se ele recomenda "Devolver com comentário", o acompanhamento
// grava a devolução pelo chat (`respondidoPor: 'chat'`) e o Jean não vê esse cartão. O de depois (`feita`) vai ao Jean com os pontos.
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { AVISO_DA_CONFERENCIA, fatoDaPergunta } from '../compartilhado/avisos.ts'
import { APROVAR, DEVOLVER } from '../compartilhado/cartao.ts'
import { quemRespondeu } from '../compartilhado/linhas.ts'
import type { Pergunta } from '../compartilhado/tipos.ts'
import { acaoDoChatNoCartao, acompanharAtividades, cartaoRetido, devolucaoDaConferencia, ESPERA_MAXIMA_DO_CARTAO_MS, JANELA_DA_CONFERENCIA_MS, ligarAcompanhamento } from '../servidor/acompanhamento.ts'
import { lerPergunta } from '../servidor/atividades.ts'
import { arquivosDaConversa, type ExecutorSystemd } from '../servidor/conversa.ts'
import { DEMO, raizTemporaria } from './apoio.ts'

const linha = (o: object) => JSON.stringify(o) + '\n'
const aviso = (id: string, em: string) => linha({ em, ator: 'jean', event: 'texto', origem: 'acompanhamento', texto: `Aviso do acompanhamento: pede seu ok.\n\n- ${AVISO_DA_CONFERENCIA} Cartão aberto: id \`${id}\` · tipo gate-plano.` })
// A fala real do chat vem com `ator: 'claude'` (a 2ª atividade de teste de 14/11 mostrou: sem isto a devolução nunca saía).
const fala = (texto: string, em: string, extra: object = {}) => linha({ em, ator: 'claude', event: 'texto', texto, ...extra })
const marcador = (id: string, resposta: string, comentario = '') => `## Ação recomendada\n\n\`\`\`acao\n${JSON.stringify({ cartao: id, resposta, comentario })}\n\`\`\``
const fim = (em: string) => linha({ em, ator: 'claude', event: 'turno-fim', custoUsd: 0.1, interrompido: false, erro: null })

function transcrito(raiz: string) {
  const arq = arquivosDaConversa(raiz, `ca-${DEMO}`).jsonl
  mkdirSync(dirname(arq), { recursive: true })
  return arq
}

const T0 = Date.parse('2026-11-14T12:00:00Z')
const cartao = (extra: Partial<Pergunta> = {}): Pergunta => ({ id: 'c1', tipo: 'gate-plano', texto: 'o plano', em: new Date(T0).toISOString(), conferencia: 'pedir', ...extra })

test('devolucaoDaConferencia: só o ok "pedir", recente, cujo turno terminou recomendando Devolver com texto', () => {
  const raiz = raizTemporaria()
  const arq = transcrito(raiz)
  writeFileSync(arq, aviso('c1', new Date(T0 + 1000).toISOString()))
  appendFileSync(arq, fala(marcador('c1', DEVOLVER, '1. falta o caso do CEP na demonstração (Gateways/Demo/CepDemo.php).'), new Date(T0 + 20_000).toISOString()))
  assert.equal(devolucaoDaConferencia(arq, cartao(), T0 + 25_000), null, 'o turno ainda não terminou')
  appendFileSync(arq, fim(new Date(T0 + 21_000).toISOString()))
  assert.equal(devolucaoDaConferencia(arq, cartao(), T0 + 25_000), '1. falta o caso do CEP na demonstração (Gateways/Demo/CepDemo.php).')
  assert.equal(devolucaoDaConferencia(arq, cartao({ conferencia: 'feita' }), T0 + 25_000), null, 'o cartão de depois vai ao Jean')
  assert.equal(devolucaoDaConferencia(arq, cartao({ conferencia: undefined }), T0 + 25_000), null, 'ponte antiga: sem conferência')
  assert.equal(devolucaoDaConferencia(arq, cartao({ tipo: 'pergunta' }), T0 + 25_000), null, 'pergunta comum não se confere')
  assert.equal(devolucaoDaConferencia(arq, cartao(), T0 + JANELA_DA_CONFERENCIA_MS), null, 'passada a janela o Jean já viu o cartão')
  assert.equal(devolucaoDaConferencia(arq, cartao(), T0 + JANELA_DA_CONFERENCIA_MS - 1), '1. falta o caso do CEP na demonstração (Gateways/Demo/CepDemo.php).', 'um instante antes de aparecer ainda devolve')
  assert.equal(JANELA_DA_CONFERENCIA_MS, ESPERA_MAXIMA_DO_CARTAO_MS, 'devolver sozinho só enquanto o cartão está escondido (E6)')
  assert.equal(devolucaoDaConferencia(arq, cartao({ id: 'c2' }), T0 + 25_000), null, 'o marcador é de outro cartão')
})

test('acaoDoChatNoCartao: vale a fala do chat no turno do aviso (não a do Jean, nem a de subagente); a última ganha', () => {
  const raiz = raizTemporaria()
  const arq = transcrito(raiz)
  writeFileSync(arq, aviso('c1', new Date(T0).toISOString()))
  appendFileSync(arq, fala(marcador('c1', DEVOLVER, 'do subagente'), new Date(T0 + 1000).toISOString(), { subagente: 'x' }))
  appendFileSync(arq, fala(marcador('c1', DEVOLVER, 'primeira'), new Date(T0 + 2000).toISOString()))
  appendFileSync(arq, fala(marcador('c1', APROVAR), new Date(T0 + 3000).toISOString()))
  appendFileSync(arq, fim(new Date(T0 + 4000).toISOString()))
  assert.equal(acaoDoChatNoCartao(arq, 'c1')?.resposta, APROVAR)
  assert.equal(devolucaoDaConferencia(arq, cartao(), T0 + 5000), null, 'a recomendação final foi aprovar: o cartão vai ao Jean')
})

test('acaoDoChatNoCartao: a fala com ator "claude" e a linha antiga sem ator valem; a do Jean não', () => {
  const raiz = raizTemporaria()
  const arq = transcrito(raiz)
  writeFileSync(arq, aviso('c1', new Date(T0).toISOString()))
  appendFileSync(arq, fala(marcador('c1', DEVOLVER, 'do chat'), new Date(T0 + 1000).toISOString()))
  appendFileSync(arq, fala(marcador('c1', APROVAR), new Date(T0 + 2000).toISOString(), { ator: 'jean' }))
  appendFileSync(arq, fim(new Date(T0 + 3000).toISOString()))
  assert.equal(devolucaoDaConferencia(arq, cartao(), T0 + 5000), 'do chat', 'a mensagem do Jean com bloco acao não conta')
  const antiga = transcrito(raizTemporaria())
  writeFileSync(antiga, aviso('c1', new Date(T0).toISOString()))
  appendFileSync(antiga, linha({ em: new Date(T0 + 1000).toISOString(), event: 'texto', texto: marcador('c1', DEVOLVER, 'sem ator') }))
  appendFileSync(antiga, fim(new Date(T0 + 2000).toISOString()))
  assert.equal(devolucaoDaConferencia(antiga, cartao(), T0 + 5000), 'sem ator')
})

test('cartaoRetido: o ok devolvido pelo chat segue escondido mesmo com o turno terminado', () => {
  const raiz = raizTemporaria()
  ligarAcompanhamento(raiz, DEMO)
  const arq = transcrito(raiz)
  writeFileSync(arq, aviso('c1', new Date(T0 + 1000).toISOString()) + fala(marcador('c1', DEVOLVER, '1. ponto'), new Date(T0 + 2000).toISOString()) + fim(new Date(T0 + 3000).toISOString()))
  assert.equal(cartaoRetido(raiz, DEMO, cartao(), T0 + 4000), true)
  assert.equal(cartaoRetido(raiz, DEMO, cartao({ conferencia: 'feita' }), T0 + 4000), false, 'sem conferência: o turno terminou, aparece')
  assert.equal(cartaoRetido(raiz, DEMO, cartao(), T0 + ESPERA_MAXIMA_DO_CARTAO_MS - 1000), true, 'ainda escondido: a devolução do chat ainda vale')
  // 15/11 (E6): aos 3 min o cartão aparece ao Jean e não some mais; a recomendação de devolver vai a ele.
  assert.equal(cartaoRetido(raiz, DEMO, cartao(), T0 + ESPERA_MAXIMA_DO_CARTAO_MS + 1000), false, 'o cartão já foi mostrado: segue na tela')
})

test('acompanharAtividades: grava a devolução do chat no .resposta.json da ponte, uma vez, marcada como do chat', async () => {
  const raiz = raizTemporaria()
  const exec: ExecutorSystemd = async () => true
  ligarAcompanhamento(raiz, DEMO, new Date('2000-01-01T00:00:00Z'))
  const p = lerPergunta(raiz, 'demo')!
  const arquivoDaPergunta = join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.pergunta.json')
  const agora = Date.now()
  writeFileSync(arquivoDaPergunta, JSON.stringify({ ...p, em: new Date(agora - 30_000).toISOString(), conferencia: 'pedir' }))
  const arq = transcrito(raiz)
  writeFileSync(arq, aviso(p.id, new Date(agora - 25_000).toISOString()) + fala(marcador(p.id, DEVOLVER, '1. falta a prova do C3 na QA.'), new Date(agora - 10_000).toISOString()) + fim(new Date(agora - 9000).toISOString()))
  const resposta = join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.resposta.json')
  assert.equal(existsSync(resposta), false)
  await acompanharAtividades(raiz, exec, () => new Date(agora))
  const r = JSON.parse(readFileSync(resposta, 'utf8'))
  assert.deepEqual(r, { id: p.id, texto: '1. falta a prova do C3 na QA.', aprovado: false, respondidoPor: 'chat' })
  // A ponte ainda não leu: não grava por cima.
  writeFileSync(resposta, JSON.stringify({ id: p.id, texto: 'outra', aprovado: false }))
  await acompanharAtividades(raiz, exec, () => new Date(agora + 1000))
  assert.equal(JSON.parse(readFileSync(resposta, 'utf8')).texto, 'outra')
})

test('o aviso ao chat diz que é conferência; o cartão de depois leva os pontos e a resposta', () => {
  assert.ok(fatoDaPergunta(cartao()).texto.startsWith('CONFERÊNCIA — este cartão ainda NÃO foi ao Jean'))
  assert.ok(!fatoDaPergunta(cartao({ conferencia: undefined })).texto.includes('CONFERÊNCIA'))
  const depois = fatoDaPergunta(cartao({ conferencia: 'feita', conferenciaDoChat: { em: new Date(T0).toISOString(), pontos: '1. falta o C3', quem: 'a Arquiteta', resposta: 'corrigido na fase 4' } }))
  assert.ok(!depois.texto.includes('CONFERÊNCIA —'))
  assert.match(depois.texto, /já passou pela sua conferência: você devolveu "1\. falta o C3" e a Arquiteta respondeu "corrigido na fase 4"/)
  assert.equal(quemRespondeu('chat'), 'O chat')
  assert.equal(quemRespondeu(null), 'Você')
})

// 15/11 (avaliação de 14/11, E6): o cartão aparece ao Jean aos 3 min; a devolução automática não o tira depois disso.
test('acompanharAtividades: cartão já mostrado ao Jean (mais de 3 min) não é devolvido sozinho', async () => {
  const raiz = raizTemporaria()
  const exec: ExecutorSystemd = async () => true
  ligarAcompanhamento(raiz, DEMO, new Date('2000-01-01T00:00:00Z'))
  const p = lerPergunta(raiz, 'demo')!
  const agora = Date.now()
  writeFileSync(join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.pergunta.json'), JSON.stringify({ ...p, em: new Date(agora - ESPERA_MAXIMA_DO_CARTAO_MS - 20_000).toISOString(), conferencia: 'pedir' }))
  const arq = transcrito(raiz)
  writeFileSync(arq, aviso(p.id, new Date(agora - 200_000).toISOString()) + fala(marcador(p.id, DEVOLVER, '1. ponto.'), new Date(agora - 190_000).toISOString()) + fim(new Date(agora - 189_000).toISOString()))
  await acompanharAtividades(raiz, exec, () => new Date(agora))
  assert.equal(existsSync(join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.resposta.json')), false)
})
