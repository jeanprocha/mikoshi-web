// 14/11 (ponto 4 da avaliação da semana; repositório mikoshi, docs/AVALIACAO-PONTO-4-ROTULOS.md): "ALGO DEU ERRADO" só para o que parou de
// verdade e pede o Jean. Na semana de 09/11 o chat marcou 141 itens assim e só 1 era alarme: a volta do techlead depois da triagem, a suíte
// vermelha, a verificação nova, o teste da fase e o review que bloqueia eram o caminho normal; o login expirado, o teto de trocas de perna e
// a publicação não provada nunca viraram aviso.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fatosDasLinhas } from '../compartilhado/avisos.ts'
import { entradasDasLinhas, entradasDoDetalhe } from '../compartilhado/diario.ts'
import { type EventoCru, linhasDe } from '../compartilhado/linhas.ts'

let seq = 0
const em = (s: number) => new Date(Date.UTC(2026, 10, 14, 10, 0, s)).toISOString()
const ev = (s: number, event: string, campos: Record<string, unknown> = {}): EventoCru => ({ seq: seq++, event, em: em(s), ...campos })
const DESDE = em(0)

test('alarme: erro da ponte (com o login dito), teto de trocas de perna e publicação não provada viram "algo deu errado" urgente', () => {
  const linhas = linhasDe([
    ev(1, 'agente', { papel: 'arquiteta', momento: 'revisao', motivo: 'inicio' }),
    ev(2, 'erro', { mensagem: 'Failed to authenticate. API Error: 401 {"type":"error"}' }),
    ev(3, 'aviso', { tipo: 'trocas-de-perna', texto: 'Esta sessão já passou a bola 40 vezes entre os papéis.' }),
    ev(4, 'publicacao-nao-provada', { ator: 'techlead', ambiente: 'homologacao', motivo: 'os passos rodaram, mas a conferência 2 falhou (GET /versao)' })
  ])
  const erros = fatosDasLinhas(linhas, DESDE).filter((f) => f.tipo === 'erro')
  assert.equal(erros.length, 3)
  assert.ok(erros.every((f) => f.urgente))
  assert.match(erros[0]!.texto, /o login do Claude na VPS expirou/)
  assert.match(erros[1]!.texto, /parou de passar a bola/)
  assert.match(erros[2]!.texto, /a publicação em homologacao NÃO está provada: os passos rodaram, mas a conferência 2 falhou/)
  const diario = entradasDasLinhas(linhas).filter((e) => e.id.startsWith('mecanica:'))
  assert.ok(diario.length === 3 && diario.every((e) => e.nivel === 1 && e.titulo.startsWith('Problema:')), JSON.stringify(diario))
})

test('caminho normal: verificação nova e suíte vermelha são andamento (diário nível 2, sem "Problema:"); impasse é triagem', () => {
  const linhas = linhasDe([
    ev(1, 'agente', { papel: 'techlead', motivo: 'inicio' }),
    ev(2, 'verificacao-da-fase', { numero: 1, resultados: [{ comando: 'vendor/bin/pint --test', codigo: 1, antes: 0 }] }),
    ev(3, 'suite-medida', { repositorio: 'Ctrle7Api', comando: 'php artisan test', codigo: 2, ms: 90_000 }),
    ev(4, 'fase-fim', { ator: 'dev', numero: 2, impasse: 'triagem', resultado: 'o teste decidido contradiz a instrução' })
  ])
  const fatos = fatosDasLinhas(linhas, DESDE)
  assert.ok(!fatos.some((f) => f.tipo === 'erro'), JSON.stringify(fatos))
  assert.deepEqual(fatos.filter((f) => f.chave.startsWith('mecanica:')).map((f) => [f.tipo, f.urgente]), [['andamento', false], ['andamento', false]])
  const diario = entradasDasLinhas(linhas).filter((e) => e.id.startsWith('mecanica:'))
  assert.ok(diario.every((e) => e.nivel === 2 && !e.titulo.startsWith('Problema:')), JSON.stringify(diario))
  // A marca vermelha da fase na Linha de passos continua (a `falha` da linha).
  assert.ok(linhas.filter((l) => l.tipo === 'mecanica').every((l) => l.tipo === 'mecanica' && l.falha && !l.alarme))
})

test('retomada: a volta do techlead depois da triagem é andamento (nível 2); o relançamento é a sessão que parou (erro, nível 1)', () => {
  const linhas = linhasDe([
    ev(1, 'agente', { papel: 'arquiteta', momento: 'triagem', motivo: 'troca' }),
    ev(2, 'agente', { papel: 'techlead', motivo: 'retomada' }),
    ev(3, 'agente', { papel: 'techlead', motivo: 'retomada' })
  ])
  const fatos = fatosDasLinhas(linhas, DESDE).filter((f) => f.chave.startsWith('agente:'))
  assert.deepEqual(fatos.map((f) => [f.tipo, f.texto]), [
    ['andamento', 'a Arquiteta assumiu (triagem).'],
    ['andamento', 'o techlead voltou depois da triagem.'],
    ['erro', 'a sessão do techlead tinha parado e foi relançada.']
  ])
  const diario = entradasDasLinhas(linhas).filter((e) => e.id.startsWith('agente:'))
  assert.deepEqual(diario.map((e) => [e.nivel, e.titulo]), [
    [2, 'Arquiteta assumiu (triagem)'],
    [2, 'Techlead voltou depois da triagem'],
    [1, 'Techlead foi retomado: a sessão tinha parado e foi relançada']
  ])
})

test('eventos de 14/11 sem alarme: fim de turno sem cartão, turno sem entrega, pausa da QA e suíte vermelha aceita ficam na Linha de passos', () => {
  const linhas = linhasDe([
    ev(1, 'agente', { papel: 'techlead', motivo: 'inicio' }),
    ev(2, 'fim-de-turno-sem-cartao', { papel: 'techlead', estado: 'qa', texto: 'o Jean não precisa fazer nada' }),
    ev(3, 'turno-sem-entrega', { papel: 'techlead', motivo: 'fases-ok-sem-entrega' }),
    ev(4, 'qa-pausa-de-tela', { ator: 'qa', motivo: '3 provas falharam nesta rodada' }),
    ev(5, 'suite-vermelha-aceita', { repositorio: 'Ctrle7Api', jaConhecidos: true })
  ])
  const mecanicas = linhas.filter((l) => l.tipo === 'mecanica')
  assert.equal(mecanicas.length, 4)
  assert.ok(mecanicas.every((l) => l.tipo === 'mecanica' && !l.falha && !l.alarme))
  assert.match(mecanicas[0]!.tipo === 'mecanica' ? mecanicas[0]!.texto : '', /com a vez de outro papel: sem cartão/)
  assert.equal(fatosDasLinhas(linhas, DESDE).filter((f) => f.chave.startsWith('mecanica:')).length, 0, 'não viram fato do chat')
})

test('diário: "QA reprovou" com nenhum critério falho vira "QA não provou tudo"', () => {
  const [e] = entradasDoDetalhe({ qa: { rodada: 2, em: em(9), veredito: 'reprovado', provados: 3, total: 5, notas: [], criterios: [{ id: 'C1', resultado: 'passou' }] } })
  assert.equal(e!.titulo, 'QA não provou tudo (rodada 2): 3 de 5 provados nesta rodada')
  const [f] = entradasDoDetalhe({ qa: { rodada: 1, em: em(9), veredito: 'reprovado', provados: 0, total: 1, notas: [], criterios: [{ id: 'C1', resultado: 'falhou' }] } })
  assert.equal(f!.titulo, 'QA reprovou (rodada 1): 1 de 1 critério falhou')
})
