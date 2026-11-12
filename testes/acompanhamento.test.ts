import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { JUNTAR_MS } from '../compartilhado/avisos.ts'
import { acompanhamentoAberto, acompanharAtividades, ligarAcompanhamento } from '../servidor/acompanhamento.ts'
import { arquivosDaConversa, type ExecutorSystemd } from '../servidor/conversa.ts'
import { DEMO, DKT, LAB, raizTemporaria } from './apoio.ts'

// 02/11: o acompanhamento grava o aviso na fila da conversa da atividade e sobe a unidade; só acompanha quem foi ligado.

function systemdFalso() {
  const dePe = new Set<string>()
  const chamadas: [string, string][] = []
  const exec: ExecutorSystemd = async (acao, unidade) => {
    chamadas.push([acao, unidade])
    if (acao === 'is-active') return dePe.has(unidade)
    if (acao === 'stop') return dePe.delete(unidade), true
    dePe.add(unidade)
    return true
  }
  return { exec, chamadas, dePe }
}

const linhasDaFila = (raiz: string, chave: string) =>
  readFileSync(arquivosDaConversa(raiz, chave).entrada, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { em: string; texto: string; origem?: string })

test('acompanharAtividades: o cartão aberto sai no primeiro tique, com o histórico que já havia; nada repete', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  // Desde muito antes: todo o histórico da fixture conta como novo (na vida real `desde` é o nascimento da atividade).
  ligarAcompanhamento(raiz, DEMO, new Date('2000-01-01T00:00:00Z'))
  // A conversa de antes do acompanhamento (sem acompanhamento.json) fica como estava.
  mkdirSync(arquivosDaConversa(raiz, `ca-${LAB}`).base, { recursive: true })
  const t0 = Date.parse('2026-11-02T12:00:00Z')
  assert.deepEqual(await acompanharAtividades(raiz, sd.exec, () => new Date(t0)), [`ca-${DEMO}`], '04/11: cartão não espera o minuto de juntar')
  const fila = linhasDaFila(raiz, `ca-${DEMO}`)
  assert.equal(fila.length, 1)
  assert.equal(fila[0]!.origem, 'acompanhamento')
  assert.match(fila[0]!.texto, /^Aviso do acompanhamento: pede seu ok/)
  assert.match(fila[0]!.texto, /pede o ok do plano/)
  assert.ok(sd.dePe.has(`mikoshi-conversa@ca-${DEMO}`), 'a unidade subiu para ler o aviso')
  assert.ok(!sd.chamadas.some(([, u]) => u.includes(LAB)), 'quem não foi ligado não é acompanhado')
  assert.deepEqual(await acompanharAtividades(raiz, sd.exec, () => new Date(t0 + 5 * JUNTAR_MS)), [])
  assert.equal(linhasDaFila(raiz, `ca-${DEMO}`).length, 1)
  assert.ok(acompanhamentoAberto(raiz, `ca-${DEMO}`), 'a atividade segue viva: o acompanhamento também')
  assert.deepEqual(await acompanharAtividades(raiz, null), [], 'sem systemd ninguém leria o aviso')
})

test('acompanharAtividades (C3): só andamento é ANOTADO no transcrito da conversa — sem fila e sem subir a unidade', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  const chave = `ca-${DKT}`
  ligarAcompanhamento(raiz, DKT)
  // Um andamento já visto há tempo, e nada novo do histórico (desde no futuro): é hora de mandar, e nada pede avaliação.
  const estado = arquivosDaConversa(raiz, chave).base + '/acompanhamento.json'
  writeFileSync(estado, JSON.stringify({ desde: '2099-01-01T00:00:00Z', vistos: ['agente:x'], pendentes: [{ chave: 'agente:x', tipo: 'andamento', texto: 'a QA assumiu.', urgente: false, visto: '2026-11-02T10:00:00Z' }], ultimoEnvio: null }))
  assert.deepEqual(await acompanharAtividades(raiz, sd.exec, () => new Date('2099-01-02T00:00:00Z')), [chave])
  const transcrito = readFileSync(arquivosDaConversa(raiz, chave).jsonl, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { event: string; texto: string })
  assert.deepEqual(transcrito.map((e) => e.event), ['anotacao'])
  assert.equal(transcrito[0]!.texto, 'Anotado pelo acompanhamento: andamento.\n\n- **ANDAMENTO** — a QA assumiu.')
  assert.ok(!existsSync(arquivosDaConversa(raiz, chave).entrada), 'a fila não recebe nada: o modelo não acorda')
  assert.equal(sd.chamadas.length, 0)
  assert.equal((JSON.parse(readFileSync(estado, 'utf8')) as { anotados: unknown[] }).anotados.length, 1, 'fica guardado para ir junto no próximo aviso')
})

// 12/11 (7.7a da REIN): o turno do chat sobre um cartão é cortado quando o Jean responde — mas não se o Jean escreveu depois do aviso.
test('jeanEscreveuDepois: só mensagem do Jean depois do aviso conta; aviso do acompanhamento não', async () => {
  const { jeanEscreveuDepois } = await import('../servidor/acompanhamento.ts')
  const raiz = raizTemporaria()
  const entrada = `${raiz}/entrada.jsonl`
  writeFileSync(entrada, `${JSON.stringify({ em: '2026-11-12T03:13:26.000Z', texto: 'aviso', origem: 'acompanhamento' })}\n`, 'utf8')
  assert.equal(jeanEscreveuDepois(entrada, '2026-11-12T03:13:26.000Z'), false)
  writeFileSync(entrada, `${JSON.stringify({ em: '2026-11-12T03:13:40.000Z', texto: 'e o preview?' })}\n`, { flag: 'a' })
  assert.equal(jeanEscreveuDepois(entrada, '2026-11-12T03:13:26.000Z'), true)
  assert.equal(jeanEscreveuDepois(`${raiz}/nao-existe.jsonl`, '2026-11-12T03:13:26.000Z'), false)
})
