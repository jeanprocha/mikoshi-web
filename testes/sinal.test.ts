import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decidirSinal, type EntradaDoSinal, pedidoDeAssumir } from '../compartilhado/sinal.ts'

const base: EntradaDoSinal = { estado: 'aguardando-ok', pergunta: null, falhou: null, arquiteta: 'trabalhando', temFase: false, rotuloDoEstado: 'Registrada' }

test('selo: "Esperando você" só com a pergunta aberta', () => {
  const com = decidirSinal({ ...base, pergunta: { tipo: 'gate-plano' } })
  assert.equal(com.rotulo, 'Esperando você')
  assert.equal(com.cor, 'amarelo')
  assert.equal(com.motivo, 'O seu ok no plano')
  // Depois de uma devolução a atividade segue em aguardando-ok e a Arquiteta refaz o plano: nada a responder.
  const sem = decidirSinal(base)
  assert.equal(sem.rotulo, 'Arquiteta trabalhando')
  assert.equal(sem.cor, 'verde')
})

test('selo: aguardando-ok sem pergunta e com a sessão fora do ar é erro, não espera', () => {
  const x = decidirSinal({ ...base, arquiteta: 'livre' })
  assert.equal(x.cor, 'vermelho')
  assert.equal(x.rotulo, 'A Arquiteta parou')
  // Sem os projetos carregados a sessão é desconhecida: não acusa parada.
  assert.equal(decidirSinal({ ...base, arquiteta: undefined }).cor, 'verde')
})

test('selo: a pergunta vence a sessão caída; a falha vence o resto; concluída e cancelada são neutras', () => {
  assert.equal(decidirSinal({ ...base, estado: 'executando', pergunta: { tipo: 'pergunta' }, falhou: { mensagem: 'x' } }).cor, 'amarelo')
  assert.equal(decidirSinal({ ...base, estado: 'executando', falhou: { mensagem: 'login expirado' } }).motivo, 'login expirado')
  assert.equal(decidirSinal({ ...base, estado: 'concluida', respondida: true, pergunta: { tipo: 'gate-plano' } }).rotulo, 'Respondida')
  assert.equal(decidirSinal({ ...base, estado: 'cancelada' }).cor, 'neutro')
})

test('selo: os demais estados mantêm a cor de sempre', () => {
  assert.deepEqual(decidirSinal({ ...base, estado: 'executando', temFase: true }), { cor: 'verde', rotulo: 'Executando', motivo: null, comFase: true })
  assert.equal(decidirSinal({ ...base, estado: 'executando', temFase: false }).motivo, 'Entre uma fase e outra')
  assert.equal(decidirSinal({ ...base, estado: 'spec', arquiteta: 'livre' }).cor, 'vermelho')
  assert.equal(decidirSinal({ ...base, estado: 'recebida', arquiteta: 'livre' }).cor, 'verde')
  assert.deepEqual(decidirSinal({ ...base, estado: 'registrada' }), { cor: 'neutro', rotulo: 'Registrada', motivo: null, comFase: false })
})

test('assumir: o texto do pedido é exatamente o que a Arquiteta entende', () => {
  assert.equal(pedidoDeAssumir('Exemplo registrado sem fases'), 'Assuma a atividade registrada "Exemplo registrado sem fases"')
})
