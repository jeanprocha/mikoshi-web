import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { APROVAR, botaoPorRotulo, botoesDoCartao, confirmacaoDoAprovar, confirmacaoDoChat, corpoDoBotao, DEVOLVER, descricaoDoCartao, respostasDoBotao, secaoDaAcao, separarAcoes, separarPorQue } from '../compartilhado/cartao.ts'
import type { Pergunta } from '../compartilhado/tipos.ts'
import { lerPergunta } from '../servidor/atividades.ts'
import { responder } from '../servidor/respostas.ts'
import { DEMO, LAB, raizTemporaria } from './apoio.ts'

// 02/11: o cartão aberto descrito fora da dock — o aviso do acompanhamento (C1), a confirmação do Aprovar com comentário (item 1)
// e o botão de ação do chat (item 6), que responde pelo mesmo caminho da dock.

const merge: Pergunta = { id: 'm1', tipo: 'gate-merge', texto: 'merge' }
const plano: Pergunta = { id: 'p1', tipo: 'gate-plano', texto: 'plano' }
const fundida: Pergunta = { id: 'p2', tipo: 'gate-plano', texto: 'plano', spec: { objetivo: 'x' } as unknown as Pergunta['spec'] }
const spec: Pergunta = { id: 's1', tipo: 'gate-spec', texto: 'spec' }
const comando: Pergunta = { id: 'c1', tipo: 'pergunta', texto: 'Posso rodar?', opcoes: [{ rotulo: 'Executar' }, { rotulo: 'Não executar' }] }

test('botoesDoCartao e botaoPorRotulo: os oks têm Aprovar e Devolver com comentário (o rótulo da dock também vale); a pergunta, as opções', () => {
  assert.deepEqual(botoesDoCartao(merge), [{ rotulo: APROVAR, exigeComentario: false }, { rotulo: DEVOLVER, exigeComentario: true }])
  assert.deepEqual(botoesDoCartao(comando).map((b) => b.rotulo), ['Executar', 'Não executar'])
  assert.equal(botaoPorRotulo(merge, 'Fazer o merge')?.rotulo, APROVAR, 'o rótulo que a dock mostra')
  assert.equal(botaoPorRotulo(fundida, 'Aprovar SPEC e plano')?.rotulo, APROVAR)
  assert.equal(botaoPorRotulo(merge, 'Colar no cartão'), null)
  assert.equal(botaoPorRotulo(comando, 'Executar o plano'), null, 'rótulo de outro cartão')
})

test('corpoDoBotao: o mesmo corpo da dock — ok com decisão e comentário; pergunta com opção e texto', () => {
  assert.deepEqual(corpoDoBotao(merge, 'Aprovar', ' ressalva '), { tipo: 'gate', perguntaId: 'm1', decisao: 'aprovar', comentario: 'ressalva' })
  assert.deepEqual(corpoDoBotao(plano, DEVOLVER, 'troque a fase 2'), { tipo: 'gate', perguntaId: 'p1', decisao: 'reprovar', comentario: 'troque a fase 2' })
  assert.deepEqual(corpoDoBotao(comando, 'Executar'), { tipo: 'pergunta', perguntaId: 'c1', opcao: 'Executar', texto: '' })
  assert.equal(corpoDoBotao(comando, 'Talvez'), null)
})

test('item 1: aprovar um ok com comentário pede confirmação; sem comentário, ou fora de um ok, não', () => {
  assert.match(confirmacaoDoAprovar(merge, 'Ajuste antes do merge: x')!, /parece pedir mudança: a Arquiteta não faz o merge/)
  assert.match(confirmacaoDoAprovar(merge, 'Provado na tela, OS 1021.')!, /Aprovar faz o merge agora/)
  assert.match(confirmacaoDoAprovar(plano, 'obs')!, /Aprovar segue o plano agora/)
  assert.match(confirmacaoDoAprovar(fundida, 'obs')!, /Aprovar aprova a SPEC e segue o plano agora/)
  assert.match(confirmacaoDoAprovar(spec, 'obs')!, /Aprovar aprova a SPEC agora/)
  assert.equal(confirmacaoDoAprovar(merge, '   '), null)
  assert.equal(confirmacaoDoAprovar(comando, 'texto'), null)
})

test('item 6: o botão do chat confirma o merge e o plano (a do item 1 com comentário); o resto vai direto', () => {
  assert.equal(confirmacaoDoChat(merge, 'Aprovar'), 'Fazer o merge agora?')
  assert.equal(confirmacaoDoChat(merge, 'Fazer o merge'), 'Fazer o merge agora?')
  assert.equal(confirmacaoDoChat(plano, 'Aprovar'), 'Seguir o plano agora?')
  assert.equal(confirmacaoDoChat(fundida, 'Aprovar'), 'Aprovar a SPEC e seguir o plano agora?')
  assert.match(confirmacaoDoChat(merge, 'Aprovar', 'ressalva')!, /^Você escreveu um comentário/)
  assert.equal(confirmacaoDoChat(spec, 'Aprovar'), null)
  assert.equal(confirmacaoDoChat(merge, DEVOLVER, 'falta x'), null)
  assert.equal(confirmacaoDoChat(comando, 'Executar'), null)
})

test('descricaoDoCartao: o que o aviso diz do cartão (C1)', () => {
  assert.equal(descricaoDoCartao(comando), 'Cartão aberto: id `c1` · tipo pergunta · Permissão · comando no servidor · botões: "Executar" | "Não executar" · texto livre aceito: complementa a opção escolhida, ou vai sozinho no lugar dela.')
  assert.match(descricaoDoCartao(plano), /o ok VALE — a atividade segue/)
})

test('separarAcoes: o bloco ```acao sai do texto e vira ação; JSON torto ou sem rótulo some sem virar botão', () => {
  const fala = '## Ação recomendada\nLibere o comando.\n\n```acao\n{"cartao":"c1","resposta":"Executar"}\n```\n\n```acao\n{"cartao":"c1"}\n```\n```acao\nnão é json\n```\nFim.'
  const r = separarAcoes(fala)
  assert.deepEqual(r.acoes, [{ cartao: 'c1', resposta: 'Executar', comentario: '' }])
  assert.equal(r.texto, '## Ação recomendada\nLibere o comando.\n\nFim.')
  assert.deepEqual(separarAcoes('```acao\n{"cartao":"m1","resposta":"Aprovar","comentario":" ok "}\n```').acoes, [{ cartao: 'm1', resposta: 'Aprovar', comentario: 'ok' }])
  const comum = 'sem marcador\n\n```js\nx\n```'
  assert.deepEqual(separarAcoes(comum), { texto: comum, acoes: [] })
})

test('separarAcoes: o JSON na mesma linha da abertura também vira botão (a fala real do chat da 6.3, 07/11)', () => {
  const fala = '```acao {"cartao":"1794075436168","resposta":"Aprovar"}\n```\n\nMerge aprovado: a Arquiteta vai fazer o fast-forward.\n\n## Como conferi\n- diff igual ao cartão.'
  const r = separarAcoes(fala)
  assert.deepEqual(r.acoes, [{ cartao: '1794075436168', resposta: 'Aprovar', comentario: '' }])
  assert.equal(r.texto, 'Merge aprovado: a Arquiteta vai fazer o fast-forward.\n\n## Como conferi\n- diff igual ao cartão.')
  assert.deepEqual(separarAcoes('Ok.\n```acao   {"cartao":"c2","resposta":"Devolver com comentário","comentario":"falta o teste"}```').acoes, [{ cartao: 'c2', resposta: 'Devolver com comentário', comentario: 'falta o teste' }])
  // `acao` colado em outra palavra não é o marcador.
  const outro = '```acaox\n{"cartao":"c3","resposta":"Aprovar"}\n```'
  assert.deepEqual(separarAcoes(outro), { texto: outro, acoes: [] })
})

test('separarAcoes (12/11): o comentário do marcador fica à vista no lugar dele, como bloco de código', () => {
  const fala = ['## Ação recomendada', 'Aprove com o comentário.', '', '## Mensagem pronta', '```acao', '{"cartao":"c1","resposta":"Aprovar","comentario":"Fase 1: use align-items: flex-start."}', '```', '', '## Por quê', 'x'].join('\n')
  const r = separarAcoes(fala)
  assert.deepEqual(r.acoes, [{ cartao: 'c1', resposta: 'Aprovar', comentario: 'Fase 1: use align-items: flex-start.' }])
  assert.equal(r.texto, ['## Ação recomendada', 'Aprove com o comentário.', '', '## Mensagem pronta', '', '```', 'Fase 1: use align-items: flex-start.', '```', '', '## Por quê', 'x'].join('\n'))
})

test('separarAcoes (12/11): o chat já escreveu a mensagem fora do marcador — o comentário não se repete', () => {
  const msg = 'C3 e o item Técnico responsável: "OS sem atividades" quer dizer OS de um TIPO sem atividades.'
  const fala = ['## Mensagem pronta', '```', msg, '```', '', '```acao', JSON.stringify({ cartao: 'c1', resposta: 'Devolver com comentário', comentario: msg }), '```', '', '## Por quê', 'x'].join('\n')
  const r = separarAcoes(fala)
  assert.equal(r.acoes[0]!.comentario, msg)
  assert.equal(r.texto.split(msg).length - 1, 1, 'a mensagem aparece uma vez só')
  // Quebras de linha diferentes não enganam a comparação.
  const quebrada = fala.replace(msg, msg.replace(': ', ':\n'))
  assert.equal(separarAcoes(quebrada).texto.includes('```\n' + msg + '\n```'), false)
})

test('separarPorQue (12/11): a seção sai do texto para nascer recolhida; o que vem depois fica', () => {
  const t = '## Ação recomendada\nDevolva.\n\n## Por quê\nA regra é do tipo.\nOutra linha.\n\n## Como conferi\n- y'
  assert.deepEqual(separarPorQue(t), { principal: '## Ação recomendada\nDevolva.\n\n## Como conferi\n- y', porque: 'A regra é do tipo.\nOutra linha.' })
  assert.deepEqual(separarPorQue('## Por que\nfim'), { principal: '', porque: 'fim' })
  assert.deepEqual(separarPorQue('sem seção'), { principal: 'sem seção', porque: '' })
})

test('12/11: o botão do chat responde as perguntas da PO como a dock — a do marcador, senão a recomendada', () => {
  const comPo = {
    id: 's2',
    tipo: 'gate-spec',
    texto: 'spec',
    spec: {
      objetivo: 'x',
      perguntas: [
        { id: 'ano', texto: 'E o ano?', opcoes: [{ rotulo: 'Sempre' }, { rotulo: 'Só se for de outro ano' }], recomendacao: 'Sempre' },
        { id: 'campos', texto: 'Quais campos?', opcoes: [{ rotulo: 'Todos' }, { rotulo: 'Só os obrigatórios' }], recomendacao: 'Todos' },
        { id: 'livre', texto: 'Sem recomendada?', opcoes: [{ rotulo: 'A' }, { rotulo: 'B' }] }
      ]
    }
  } as unknown as Pergunta
  const fala = '```acao\n' + JSON.stringify({ cartao: 's2', resposta: DEVOLVER, comentario: 'C3 ambíguo', respostas: { ano: 'Só se for de outro ano', inventada: 'x' } }) + '\n```'
  const [acao] = separarAcoes(fala).acoes
  assert.deepEqual(acao!.respostas, { ano: 'Só se for de outro ano', inventada: 'x' })
  assert.deepEqual(corpoDoBotao(comPo, acao!.resposta, acao!.comentario, acao!.respostas), {
    tipo: 'gate',
    perguntaId: 's2',
    decisao: 'reprovar',
    comentario: 'C3 ambíguo',
    respostas: { ano: 'Só se for de outro ano', campos: 'Todos' }
  })
  // Sem "respostas" no marcador: o que a dock mandaria sem o Jean tocar nas perguntas — as recomendadas.
  assert.deepEqual((corpoDoBotao(comPo, APROVAR) as { respostas?: object }).respostas, { ano: 'Sempre', campos: 'Todos' })
  assert.deepEqual(respostasDoBotao(comPo, acao!.respostas).map((r) => `${r.pergunta} → ${r.resposta}`), ['E o ano? → Só se for de outro ano', 'Quais campos? → Todos'])
  assert.match(descricaoDoCartao(comPo), /"respostas": \{"<id>": "<opção exata>"\}/)
})

test('secaoDaAcao: do título "## Ação recomendada" (ou do negrito) até o próximo ## ou o fim', () => {
  const t = '## O que aconteceu\nA fase falhou.\n\n## Ação recomendada\nDevolva.\n\n## Mensagem pronta\n```\nx\n```'
  assert.deepEqual(secaoDaAcao(t), { antes: '## O que aconteceu\nA fase falhou.', acao: '## Ação recomendada\nDevolva.', depois: '## Mensagem pronta\n```\nx\n```' })
  assert.deepEqual(secaoDaAcao('**O que aconteceu.** x\n\n**Ação recomendada.** Aprovar no cartão.'), { antes: '**O que aconteceu.** x', acao: '**Ação recomendada.** Aprovar no cartão.', depois: '' })
  assert.equal(secaoDaAcao('nada a recomendar'), null)
})

test('item 6, o mesmo caminho da dock: o corpo do botão é aceito pelo servidor e grava o que a dock gravaria', async () => {
  const raiz = raizTemporaria()
  const sim = async () => true
  // O ok do plano (DEMO): "Aprovar" com comentário vira aprovado com o texto.
  const demo = lerPergunta(raiz, 'demo')!
  const ok = await responder(raiz, DEMO, corpoDoBotao(demo, 'Aprovar', 'só uma ressalva'), sim)
  assert.ok(ok.ok)
  assert.deepEqual(JSON.parse(readFileSync(join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.resposta.json'), 'utf8')), { id: demo.id, texto: 'só uma ressalva', aprovado: true })
  // A pergunta com opções (LAB): o rótulo exato vira a opção, com o porquê, como na dock.
  const lab = lerPergunta(raiz, 'laboratorio')!
  const rotulo = botoesDoCartao(lab)[1]!.rotulo
  const r = await responder(raiz, LAB, corpoDoBotao(lab, rotulo), sim)
  assert.ok(r.ok && r.gravado.texto.startsWith(rotulo))
})
