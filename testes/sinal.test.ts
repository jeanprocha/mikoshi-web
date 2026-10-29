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

test('G.29: plano, QA e revisão são trabalho andando, em verde, com o texto de quem tem a bola', () => {
  const plano = decidirSinal({ ...base, estado: 'plano' })
  assert.deepEqual([plano.cor, plano.rotulo, plano.comFase], ['verde', 'Arquiteta planejando', false])
  const qa = decidirSinal({ ...base, estado: 'qa' })
  assert.deepEqual([qa.cor, qa.rotulo], ['verde', 'QA provando'])
  assert.match(qa.motivo ?? '', /QA prova/)
  const revisao = decidirSinal({ ...base, estado: 'revisao' })
  assert.deepEqual([revisao.cor, revisao.rotulo], ['verde', 'Arquiteta fechando'])
})

test('G.29: aguardando-merge com a pergunta aberta é espera do Jean (amarelo); sem ela, a Arquiteta cuida do merge', () => {
  const espera = decidirSinal({ ...base, estado: 'aguardando-merge', pergunta: { tipo: 'gate-merge' } })
  assert.deepEqual([espera.cor, espera.rotulo, espera.motivo], ['amarelo', 'Esperando você', 'O seu ok no merge'])
  const fazendo = decidirSinal({ ...base, estado: 'aguardando-merge' })
  assert.deepEqual([fazendo.cor, fazendo.rotulo], ['verde', 'Arquiteta no merge'])
})

test('G.29: "A Arquiteta parou" vale para os estados novos; a pergunta aberta ainda vence a sessão caída', () => {
  for (const estado of ['plano', 'qa', 'revisao', 'aguardando-merge'] as const) {
    const x = decidirSinal({ ...base, estado, arquiteta: 'livre' })
    assert.deepEqual([x.cor, x.rotulo], ['vermelho', 'A Arquiteta parou'], estado)
    assert.equal(decidirSinal({ ...base, estado, arquiteta: 'livre', pergunta: { tipo: 'pergunta' } }).cor, 'amarelo', estado)
    // Sessão desconhecida (projetos ainda carregando) não acusa parada.
    assert.equal(decidirSinal({ ...base, estado, arquiteta: undefined }).cor, 'verde', estado)
  }
})

test('28/10: o rótulo diz quem está com a bola — a Arquiteta no discovery de uma atividade de um ok só não é "Escrevendo a SPEC"', () => {
  const po = decidirSinal({ ...base, estado: 'spec', agente: 'po' })
  assert.deepEqual([po.cor, po.rotulo, po.motivo], ['verde', 'PO escrevendo a SPEC', null])
  const arq = decidirSinal({ ...base, estado: 'spec', agente: 'arquiteta' })
  assert.deepEqual([arq.cor, arq.rotulo], ['verde', 'Arquiteta no discovery'])
  assert.match(arq.motivo ?? '', /um ok só/)
  assert.equal(decidirSinal({ ...base, estado: 'spec' }).rotulo, 'Escrevendo a SPEC')
  assert.equal(decidirSinal({ ...base, estado: 'executando', temFase: true, agente: 'techlead' }).rotulo, 'Techlead executando')
  const triagem = decidirSinal({ ...base, estado: 'executando', temFase: true, agente: 'arquiteta' })
  assert.deepEqual([triagem.rotulo, triagem.comFase], ['Arquiteta decidindo', true])
  // A pergunta aberta e a sessão caída continuam vencendo o papel.
  assert.equal(decidirSinal({ ...base, estado: 'spec', agente: 'arquiteta', pergunta: { tipo: 'gate-spec' } }).cor, 'amarelo')
  assert.equal(decidirSinal({ ...base, estado: 'spec', agente: 'arquiteta', arquiteta: 'livre' }).cor, 'vermelho')
})
