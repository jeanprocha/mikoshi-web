import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { JUNTAR_MS } from '../compartilhado/avisos.ts'
import { acompanhamentoAberto, acompanharAtividades, ligarAcompanhamento } from '../servidor/acompanhamento.ts'
import { arquivosDaConversa, type ExecutorSystemd } from '../servidor/conversa.ts'
import { DEMO, LAB, raizTemporaria } from './apoio.ts'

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

test('acompanharAtividades: o gate aberto e o histórico saem num aviso só, depois de um minuto calmo; nada repete', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  // Desde muito antes: todo o histórico da fixture conta como novo (na vida real `desde` é o nascimento da atividade).
  ligarAcompanhamento(raiz, DEMO, new Date('2000-01-01T00:00:00Z'))
  // A conversa de antes do acompanhamento (sem acompanhamento.json) fica como estava.
  mkdirSync(arquivosDaConversa(raiz, `ca-${LAB}`).base, { recursive: true })
  const t0 = Date.parse('2026-11-02T12:00:00Z')
  assert.deepEqual(await acompanharAtividades(raiz, sd.exec, () => new Date(t0)), [], 'acabou de ver: espera juntar')
  assert.deepEqual(await acompanharAtividades(raiz, sd.exec, () => new Date(t0 + JUNTAR_MS)), [`ca-${DEMO}`])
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
