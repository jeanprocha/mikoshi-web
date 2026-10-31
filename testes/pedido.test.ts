import assert from 'node:assert/strict'
import { test } from 'node:test'
import { naturezaDoPedido, quemDoPedido, refinarPedido, rotuloCompletoDoPedido } from '../compartilhado/pedido.ts'
import type { Pergunta } from '../compartilhado/tipos.ts'

// Os cartões REAIS da quinta atividade da REIN (30/10): é o que o Jean leu, e o que o refino tem de resumir sem perder a decisão.
const COMANDO: Pergunta = {
  id: '1',
  tipo: 'pergunta',
  ator: 'techlead',
  texto: 'Posso rodar este comando de ESCRITA em "homologacao" (pasta /var/www/html/ctrle7/api/6.6.0)?\n\n```\nrm -rf database.novo\n```\n\nPor quê: Sobra da publicação anterior (pub29b), uma das 8 pastas que o C9 pede para apagar; preciso do nome livre para enviar a pasta database/ desta atividade.\n\nSó o botão "Executar" roda o comando, uma vez. Qualquer outra resposta não roda nada.',
  frase: 'Tenho um comando de escrita para rodar em homologacao. O comando exato está no cartão.',
  opcoes: [{ rotulo: 'Executar', porque: 'Roda exatamente este comando, uma vez, no servidor.' }, { rotulo: 'Não executar', porque: 'Nada roda; a Arquiteta segue sem este passo ou propõe outro.' }]
}
const ENVIO: Pergunta = {
  id: '2',
  tipo: 'pergunta',
  texto: 'Posso ENVIAR esta pasta para "homologacao"?\n\n- de (esta VPS): `Ctrle7Api/app` — 391 arquivo(s), ~1075 KB\n- para (servidor, pasta nova): `/var/www/html/ctrle7/api/6.6.0/app.novo`\n\nPor quê: Código novo da pasta app/ desta atividade (branch mikoshi/rein-2026-10-29-faca-a-busca-de-peca...), para trocar por renomeação (sufixo .pub30a) sem tocar no git do servidor, como o Jean pediu.\n\nNada no servidor é sobrescrito: se o destino já existir, o envio falha. Só o botão "Executar" envia, uma vez.',
  frase: 'Tenho uma pasta para enviar ao servidor de homologacao. Origem e destino estão no cartão.',
  opcoes: [{ rotulo: 'Executar', porque: 'Envia exatamente esta pasta para este destino, uma vez.' }, { rotulo: 'Não executar', porque: 'Nada é enviado; a Arquiteta segue sem este passo ou propõe outro.' }]
}
const PLANO: Pergunta = {
  id: '3',
  tipo: 'pergunta',
  texto:
    'Posso rodar este PLANO DE PUBLICAÇÃO em "homologacao" (pasta /var/www/html/ctrle7/api/6.6.0)? São 3 passos, na ordem, e um ok só vale para o plano inteiro.\n\n**Passos**\n\n1. `mv /var/www/html/ctrle7/web/6.6.0 /var/www/html/ctrle7/web/6.6.0.pub30a`\n2. `mv /var/www/html/ctrle7/web/6.6.0.novo /var/www/html/ctrle7/web/6.6.0`\n3. `rm -rf /var/www/html/ctrle7/web/6.6.0.pub29b`\n\n**Conferências depois** (só se todos os passos passarem)\n\n1. no servidor (só leitura): `cat /var/www/html/ctrle7/web/6.6.0/COMMIT.txt` — deve sair sem erro\n\nPor quê: Troca a pasta do Web (6.6.0) pela build nova desta atividade, com backup .pub30a, e remove a sobra .pub29b (C9).\n\nSó o botão "Executar o plano" roda, uma vez, exatamente nesta ordem. Se um passo falhar, o plano PARA ali e nada é desfeito sozinho: o que já rodou fica rodado. Qualquer outra resposta não roda nada, e repetir o plano pede um ok novo.',
  frase: 'Tenho um plano de publicação com 3 passos para rodar em homologacao. A lista exata está no cartão.',
  opcoes: [{ rotulo: 'Executar o plano', porque: 'Roda exatamente estes 3 passos, nesta ordem, uma vez, e depois as conferências.' }, { rotulo: 'Não executar', porque: 'Nada roda; a Arquiteta segue sem este plano ou propõe outro.' }]
}
const RODEI: Pergunta = {
  id: '4',
  tipo: 'pergunta',
  texto: 'Este comando em "homologacao" é SEU — a plataforma não roda sudo nem mexe em serviço:\n\n```\nsudo systemctl reload php8.5-fpm\n```\n\nPor quê: opcache.validate_timestamps=0: sem o reload do FPM, o código novo da Api (fases 1-3, publicadas por troca de pastas) não entra em vigor. Pedido único, conforme o plano.\n\nRode você no servidor e clique "Rodei" quando tiver rodado. "Ainda não" devolve a bola sem nada feito; a atividade espera.',
  frase: 'Tenho um comando que só você roda no servidor de homologacao. Está no cartão: me avise quando tiver rodado.',
  opcoes: [{ rotulo: 'Rodei', porque: 'Você rodou exatamente este comando no servidor; a atividade segue e confere o efeito.' }, { rotulo: 'Ainda não', porque: 'Nada mudou; a atividade fica parada neste passo até você rodar.' }]
}
const PERGUNTA: Pergunta = {
  id: '5',
  tipo: 'pergunta',
  texto: 'A fase 15 precisa corrigir `tem_mais` em GET /pecas para que "Ver mais" desapareça na última página. Qual delas você aprova?',
  frase: 'A fase de corrigir "Ver mais" na última página de busca está bloqueada: precisa saber quantos itens cada página traz.',
  opcoes: [{ rotulo: 'Adicionar campo à resposta', porque: 'GET /pecas devolve meta.itensNestaPagina.' }, { rotulo: 'Front envia itens carregados', porque: 'Novo parâmetro no contrato.' }],
  recomendacao: 'Adicionar campo à resposta'
}
const GATE_PLANO: Pergunta = {
  id: '6',
  tipo: 'gate-plano',
  texto: 'Oito fases: três na Api, quatro no Web e uma de ambiente.\n\n**1. Gateway `listarProdutos` (Ctrle7Api).** …\n\n---\n\n**Pedido do Jean (o que ele escreveu):**\n\n> Faça a busca de peça da OS do C7 vir da rota GET /produtos',
  frase: 'A arquiteta do REIN terminou o plano e quer o seu ok: são oito fases.',
  fases: [{ numero: 1, nome: 'Gateway' }]
}
const GATE_SPEC: Pergunta = { id: '7', tipo: 'gate-spec', texto: '**Objetivo:** fazer a busca…', spec: { objetivo: 'x', dentro: [], fora: [], criterios: [], decisoes: [], lido: [], naoVerificado: [] } }
const CHECKPOINT: Pergunta = {
  id: '8',
  tipo: 'pergunta',
  texto: 'O plano aprovado tinha 8 fases e já foram acrescentadas 8 depois do ok. Continuar acrescentando, ou parar aqui?',
  opcoes: [{ rotulo: 'Continuar', porque: 'Sobe o limite.' }, { rotulo: 'Parar', porque: 'O que falta vira pendência.' }]
}

test('natureza: cada molde da plataforma tem o seu rótulo', () => {
  assert.deepEqual(naturezaDoPedido(COMANDO), { natureza: 'permissao', rotulo: 'Permissão · comando no servidor' })
  assert.deepEqual(naturezaDoPedido(ENVIO), { natureza: 'permissao', rotulo: 'Permissão · envio ao servidor' })
  assert.deepEqual(naturezaDoPedido(PLANO), { natureza: 'permissao', rotulo: 'Permissão · plano de publicação' })
  assert.deepEqual(naturezaDoPedido(RODEI), { natureza: 'confirmacao', rotulo: 'Confirmação · comando seu no servidor' })
  assert.deepEqual(naturezaDoPedido(PERGUNTA), { natureza: 'pergunta', rotulo: 'Pergunta · com opções' })
  assert.deepEqual(naturezaDoPedido({ id: 'x', tipo: 'pergunta', texto: 'Como prefere?' }), { natureza: 'pergunta', rotulo: 'Pergunta' })
  assert.deepEqual(naturezaDoPedido(GATE_PLANO), { natureza: 'aprovacao', rotulo: 'Aprovação · plano' })
  assert.deepEqual(naturezaDoPedido({ ...GATE_PLANO, spec: GATE_SPEC.spec }), { natureza: 'aprovacao', rotulo: 'Aprovação · SPEC e plano' })
  assert.deepEqual(naturezaDoPedido(GATE_SPEC), { natureza: 'aprovacao', rotulo: 'Aprovação · SPEC' })
  assert.deepEqual(naturezaDoPedido({ id: 'm', tipo: 'gate-merge', texto: '' }), { natureza: 'aprovacao', rotulo: 'Aprovação · merge na base' })
  assert.deepEqual(naturezaDoPedido(CHECKPOINT), { natureza: 'replanejamento', rotulo: 'Replanejamento · novas fases' })
})

test('quem pediu: o ator do cartão, senão a linha da Frequência, senão o que o tipo implica', () => {
  assert.equal(quemDoPedido(COMANDO), 'techlead')
  assert.equal(quemDoPedido(ENVIO, [{ tipo: 'pergunta', perguntaId: '2', ator: 'techlead' }]), 'techlead')
  assert.equal(quemDoPedido(PERGUNTA, [{ tipo: 'fala', ator: 'qa' }, { tipo: 'pergunta', perguntaId: '5', ator: 'arquiteta' }]), 'arquiteta')
  assert.equal(quemDoPedido(GATE_SPEC), 'po')
  assert.equal(quemDoPedido(GATE_PLANO), 'arquiteta')
  assert.equal(quemDoPedido(PERGUNTA), 'plataforma')
  assert.equal(quemDoPedido({ ...PERGUNTA, ator: 'executor' }), 'plataforma', 'ator que não é papel condutor não vale')
  assert.equal(rotuloCompletoDoPedido(COMANDO, 'techlead', { techlead: 'Techlead' }), 'Techlead · Permissão · comando no servidor')
  assert.equal(rotuloCompletoDoPedido(PERGUNTA, 'plataforma', {}), 'Pergunta · com opções')
})

test('comando no servidor: o comando, a pasta e o porquê; o boilerplate dos botões fica só no registro', () => {
  const r = refinarPedido(COMANDO)
  assert.equal(r.ambiente, 'homologacao')
  assert.equal(r.titulo, COMANDO.frase)
  assert.deepEqual(r.blocos, [
    { tipo: 'comando', comando: 'rm -rf database.novo', pasta: '/var/www/html/ctrle7/api/6.6.0' },
    { tipo: 'porque', texto: 'Sobra da publicação anterior (pub29b), uma das 8 pastas que o C9 pede para apagar; preciso do nome livre para enviar a pasta database/ desta atividade.' }
  ])
  assert.equal(r.registro, COMANDO.texto)
})

test('envio: de, para, tamanho e porquê', () => {
  const r = refinarPedido(ENVIO)
  assert.deepEqual(r.blocos[0], { tipo: 'envio', de: 'Ctrle7Api/app', para: '/var/www/html/ctrle7/api/6.6.0/app.novo', tamanho: '391 arquivo(s), ~1075 KB' })
  assert.equal(r.blocos[1]?.tipo, 'porque')
  assert.equal(r.registro, ENVIO.texto)
})

test('plano de publicação: os passos numerados, as conferências, a pasta e o porquê', () => {
  const r = refinarPedido(PLANO)
  const passos = r.blocos[0]
  assert.ok(passos && passos.tipo === 'passos')
  assert.deepEqual(passos.itens, ['`mv /var/www/html/ctrle7/web/6.6.0 /var/www/html/ctrle7/web/6.6.0.pub30a`', '`mv /var/www/html/ctrle7/web/6.6.0.novo /var/www/html/ctrle7/web/6.6.0`', '`rm -rf /var/www/html/ctrle7/web/6.6.0.pub29b`'])
  assert.deepEqual(passos.conferencias, ['no servidor (só leitura): `cat /var/www/html/ctrle7/web/6.6.0/COMMIT.txt` — deve sair sem erro'])
  assert.equal(passos.pasta, '/var/www/html/ctrle7/api/6.6.0')
  assert.equal(r.blocos[1]?.tipo === 'porque' && r.blocos[1].texto, 'Troca a pasta do Web (6.6.0) pela build nova desta atividade, com backup .pub30a, e remove a sobra .pub29b (C9).')
})

test('faça você (Rodei): o comando e o porquê, sem a frase dos botões', () => {
  const r = refinarPedido(RODEI)
  assert.equal(r.natureza, 'confirmacao')
  assert.deepEqual(r.blocos[0], { tipo: 'comando', comando: 'sudo systemctl reload php8.5-fpm', pasta: null })
  assert.ok(r.blocos[1]?.tipo === 'porque' && r.blocos[1].texto.startsWith('opcache.validate_timestamps=0'))
})

test('pergunta livre: o texto como veio, sem registro (nada ficou de fora)', () => {
  const r = refinarPedido(PERGUNTA)
  assert.deepEqual(r.blocos, [{ tipo: 'texto', markdown: PERGUNTA.texto }])
  assert.equal(r.registro, null)
  assert.equal(r.ambiente, null)
})

test('gate do plano com as fases estruturadas: a lista de fases (nome e teste) e o que a Arquiteta decidiu; a prosa inteira no registro', () => {
  const r = refinarPedido({ ...GATE_PLANO, fases: [{ numero: 1, nome: 'Gateway', teste: 'o teste de feature passa' }, { numero: 2, nome: 'Tela da OS' }], decisoes: 'juntei as camadas da Api numa fase' })
  assert.deepEqual(r.blocos, [
    { tipo: 'fases', itens: [{ numero: 1, nome: 'Gateway', teste: 'o teste de feature passa' }, { numero: 2, nome: 'Tela da OS', teste: null }] },
    { tipo: 'porque', texto: 'juntei as camadas da Api numa fase' }
  ])
  assert.equal(r.registro, GATE_PLANO.texto)
  assert.equal(r.titulo, GATE_PLANO.frase)
  const semDecisao = refinarPedido({ ...GATE_PLANO, decisoes: 'nada' })
  assert.equal(semDecisao.blocos.length, 1)
})

test('gate do plano sem fases estruturadas (ponte antiga): o pedido original do Jean sai do destaque e vai para o registro', () => {
  const r = refinarPedido({ ...GATE_PLANO, fases: undefined })
  assert.deepEqual(r.blocos, [{ tipo: 'texto', markdown: 'Oito fases: três na Api, quatro no Web e uma de ambiente.\n\n**1. Gateway `listarProdutos` (Ctrle7Api).** …' }])
  assert.equal(r.registro, GATE_PLANO.texto)
})

test('natureza declarada pela ponte (30/10) vale sobre a forma do cartão', () => {
  assert.deepEqual(naturezaDoPedido({ ...PERGUNTA, natureza: 'confirmacao', rotulo: 'Confirmação · reload feito' }), { natureza: 'confirmacao', rotulo: 'Confirmação · reload feito' })
  assert.deepEqual(naturezaDoPedido({ ...PERGUNTA, natureza: 'invalida', rotulo: 'x' }), { natureza: 'pergunta', rotulo: 'Pergunta · com opções' })
})

test('cartão de ambiente sem molde conhecido: o texto limpo do boilerplate, registro só se algo saiu', () => {
  const r = refinarPedido({ id: 'd', tipo: 'pergunta', texto: 'Posso criar dados de teste em "teste05"?\n\nphp artisan qa:semear\n\nSó o botão "Executar" roda o comando, uma vez. Qualquer outra resposta não roda nada.', opcoes: [{ rotulo: 'Executar' }, { rotulo: 'Não executar' }] })
  assert.equal(r.rotulo, 'Permissão · dados de teste')
  assert.deepEqual(r.blocos, [{ tipo: 'texto', markdown: 'Posso criar dados de teste em "teste05"?\n\nphp artisan qa:semear' }])
  assert.ok(r.registro)
  const semNada = refinarPedido({ id: 'e', tipo: 'pergunta', texto: 'Posso rodar X em "h"?', opcoes: [{ rotulo: 'Executar' }] })
  assert.equal(semNada.registro, null)
})

test('a frase igual ao texto não vira manchete', () => {
  assert.equal(refinarPedido({ id: 'f', tipo: 'pergunta', texto: 'Qual?', frase: 'Qual?' }).titulo, null)
})

// E2: o cartão da Conversa de projeto (natureza declarada pela ponte `conversa-projeto.mjs`, ator `claude`).
test('E2: quem pediu é o Claude; a permissão declarada vale como está e o refino não quebra com o bloco do comando', () => {
  const permissao: Pergunta = {
    id: '1761858044300',
    tipo: 'pergunta',
    ator: 'claude',
    natureza: 'permissao',
    rotulo: 'Permitir Write',
    texto: '**Write** (escrita: escreve fora do repositório do projeto)\n\n```\nWrite /home/jean/claude/laboratorio/resumo.md\n```',
    opcoes: [{ rotulo: 'Permitir', porque: 'só esta chamada' }, { rotulo: 'Permitir e lembrar nesta conversa', porque: 'as próximas iguais passam sem cartão' }, { rotulo: 'Negar', porque: 'o Claude segue sem rodar' }],
    recomendacao: 'Permitir'
  }
  assert.equal(quemDoPedido(permissao), 'claude')
  assert.equal(quemDoPedido({ ...PERGUNTA, ator: 'claude' }), 'claude')
  assert.equal(quemDoPedido(PERGUNTA, [{ tipo: 'pergunta', perguntaId: '5', ator: 'claude' }]), 'claude', 'pela linha da Frequência também')
  assert.deepEqual(naturezaDoPedido(permissao), { natureza: 'permissao', rotulo: 'Permitir Write' })
  const r = refinarPedido(permissao)
  assert.equal(r.natureza, 'permissao')
  assert.deepEqual(r.blocos, [{ tipo: 'comando', comando: 'Write /home/jean/claude/laboratorio/resumo.md', pasta: null }])
  assert.equal(r.registro, permissao.texto)
  assert.equal(r.ambiente, null)
  assert.equal(rotuloCompletoDoPedido(permissao, 'claude', { claude: 'Claude' }), 'Claude · Permitir Write')
  // A pergunta do AskUserQuestion: natureza declarada `pergunta`, o texto como está.
  const pergunta: Pergunta = { id: '1', tipo: 'pergunta', ator: 'claude', natureza: 'pergunta', rotulo: 'Pergunta', texto: 'Onde gravo o resumo?', opcoes: [{ rotulo: 'Na minha pasta' }, { rotulo: 'Em docs/' }] }
  assert.deepEqual(naturezaDoPedido(pergunta), { natureza: 'pergunta', rotulo: 'Pergunta' })
  assert.deepEqual(refinarPedido(pergunta).blocos, [{ tipo: 'texto', markdown: 'Onde gravo o resumo?' }])
})
