import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { apelidoDaChave, arquivosDaConversa, eventosDaConversa, criarChatPrincipal, excluirChatPrincipal, fecharChatPrincipal, renomearChatPrincipal, guardarAnexo, listarChatsPrincipais, MAX_CHATS_PRINCIPAIS, pastaDosAnexos, tipoDoAnexo, chaveExiste, contextoValido, estadoDaConversa, modeloEscolhido, modeloDaUnidadeDaConversa, nascerConversaDaAtividade, type ExecutorSystemd, ResumoDaConversa, systemctlDeVerdade, systemctlPadrao, tipoDaChave, unidadeDaConversa, varrerConversasDeAtividades } from '../servidor/conversa.ts'
import { parsearLinha } from '../servidor/historico.ts'
import { abrirSse, esperar, raizTemporaria } from './apoio.ts'

// A Conversa de projeto na web (E2, docs/CONVERSA-NA-WEB.md §8). O servidor lê o que a ponte `conversa-projeto.mjs` grava
// (`cp-laboratorio.jsonl` da fixture: um turno real — leitura, AskUserQuestion, Write com cartão de permissão) e escreve o que
// ela lê (a fila `entrada.jsonl`, o `.resposta.json`, o `.interromper`, `modelo.json`). O `systemctl --user` é um dublê.

const LAB = 'laboratorio'
const UNIDADE = unidadeDaConversa(LAB)
const SESSAO_DA_FIXTURE = '3f2a9c1e-7b41-4d2e-9a0c-5e8f1b2c3d4e'
/** A soma dos quatro `uso` da fixture pela tabela de preços (Opus: 5/25 por milhão, cache 6,25 e 0,5). */
const CUSTO_DA_FIXTURE = 0.06425 + 0.012725 + 0.014025 + 0.0085

/** O dublê do systemd: lembra as unidades de pé e cada chamada. */
function systemdFalso(ativas: string[] = []) {
  const dePe = new Set(ativas)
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

async function servidor(raiz: string, { autorizar = true, systemd = null as ExecutorSystemd | null } = {}) {
  const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, vivaMs: 150, despachoMs: 0, checarSessao: async () => false, autorizar: () => autorizar, systemd })
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}

const postar = (base: string, apelido: string, acao: string, corpo: unknown = {}) =>
  fetch(`${base}/api/conversas/${apelido}/${acao}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
const erro = async (r: Response) => ({ status: r.status, erro: ((await r.json()) as { erro: string }).erro })
const perto = (a: number, b: number) => Math.abs(a - b) < 1e-9

const CARTAO_DE_PERMISSAO = {
  id: '1761858100000',
  tipo: 'pergunta',
  ator: 'claude',
  natureza: 'permissao',
  rotulo: 'Permitir Bash',
  texto: '**Bash** (escrita: muda arquivos do repositório)\n\n```\nnpm install\n```',
  opcoes: [
    { rotulo: 'Permitir', porque: 'só esta chamada' },
    { rotulo: 'Permitir e lembrar nesta conversa', porque: 'as próximas iguais (Bash:npm install) passam sem cartão' },
    { rotulo: 'Negar', porque: 'o Claude segue sem rodar e diz o que faria' }
  ],
  recomendacao: 'Permitir',
  em: '2026-10-30T21:05:00.000Z'
}
const CARTAO_DE_PERGUNTA = {
  id: '1761858200000',
  tipo: 'pergunta',
  ator: 'claude',
  natureza: 'pergunta',
  rotulo: 'Pergunta',
  texto: 'Onde gravo?',
  opcoes: [{ rotulo: 'Na minha pasta', porque: 'não toca o repositório.' }, { rotulo: 'Em docs/' }],
  em: '2026-10-30T21:06:00.000Z'
}
const abrirCartao = (raiz: string, cartao: object) => writeFileSync(arquivosDaConversa(raiz, LAB).pergunta, JSON.stringify(cartao, null, 2))

// ------------------------------------------------------------------ o estado

test('estado: sessao.json, a vida da unidade, o custo somado dos uso, o cartão aberto e as permissões lembradas', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso([UNIDADE])
  const base = await servidor(raiz, { systemd: sd.exec })
  const e = (await (await fetch(`${base}/api/conversas/${LAB}`)).json()) as any
  assert.equal(e.apelido, LAB)
  assert.equal(e.viva, true)
  assert.equal(e.sessionId, SESSAO_DA_FIXTURE)
  assert.equal(e.modelo, 'opus')
  assert.equal(e.modeloEmUso, 'claude-opus-5')
  assert.equal(e.criadaEm, '2026-10-30T21:00:06.000Z')
  assert.equal(e.turnoEmCurso, false, 'o turno da fixture terminou (turno-fim)')
  assert.ok(perto(e.custoTotalUsd, CUSTO_DA_FIXTURE), `custo ${e.custoTotalUsd}`)
  assert.ok(e.custoHojeUsd <= e.custoTotalUsd)
  assert.equal(e.perguntaAberta, null)
  assert.equal(e.ultimaMensagemEm, '2026-10-30T21:00:05.000Z', 'o texto do Jean que a fila consumiu')
  assert.equal(e.ultimoEventoEm, '2026-10-30T21:01:15.000Z')
  assert.equal(e.lembradas, 0)
  assert.equal(e.eventos, 24)
  assert.deepEqual(sd.chamadas, [['is-active', UNIDADE]])

  // O cartão aberto e as lembradas entram; a unidade caiu.
  abrirCartao(raiz, CARTAO_DE_PERMISSAO)
  writeFileSync(arquivosDaConversa(raiz, LAB).permissoes, JSON.stringify({ lembradas: ['Write:/home/jean/claude/laboratorio', 'Bash:npm test'] }))
  sd.dePe.clear()
  const e2 = (await (await fetch(`${base}/api/conversas/${LAB}`)).json()) as any
  assert.equal(e2.viva, false)
  assert.equal(e2.perguntaAberta?.id, CARTAO_DE_PERMISSAO.id)
  assert.equal(e2.perguntaAberta?.natureza, 'permissao')
  assert.equal(e2.lembradas, 2)

  // Sem executor: `viva` é null (fora da VPS ninguém sabe). Sem projeto: 404.
  const semSystemd = await servidor(raiz)
  assert.equal(((await (await fetch(`${semSystemd}/api/conversas/${LAB}`)).json()) as any).viva, null)
  assert.equal((await fetch(`${semSystemd}/api/conversas/nao-existe`)).status, 404)
})

test('estado puro: o custo de hoje é o do dia local; turno em curso pela fila de eventos; sessao.json ausente', async () => {
  const raiz = raizTemporaria()
  const noDiaDaFixture = Date.parse('2026-10-30T21:30:00.000Z')
  const e = (await estadoDaConversa(raiz, LAB, null, noDiaDaFixture))!
  assert.ok(perto(e.custoHojeUsd, CUSTO_DA_FIXTURE))
  const outroDia = (await estadoDaConversa(raiz, LAB, null, noDiaDaFixture + 3 * 86_400_000))!
  assert.equal(outroDia.custoHojeUsd, 0)
  assert.ok(perto(outroDia.custoTotalUsd, CUSTO_DA_FIXTURE), 'o total é da conversa inteira')

  const arq = arquivosDaConversa(raiz, LAB)
  appendFileSync(arq.jsonl, JSON.stringify({ em: '2026-10-31T09:00:00.000Z', ator: 'jean', event: 'texto', texto: 'e agora?' }) + '\n' + JSON.stringify({ em: '2026-10-31T09:00:00.100Z', ator: 'claude', event: 'turno-inicio' }) + '\n')
  const emCurso = (await estadoDaConversa(raiz, LAB, null))!
  assert.equal(emCurso.turnoEmCurso, true)
  assert.equal(emCurso.ultimaMensagemEm, '2026-10-31T09:00:00.000Z')
  assert.equal(emCurso.eventos, 26)

  rmSync(arq.sessao)
  writeFileSync(arq.modelo, JSON.stringify({ modelo: 'sonnet' }))
  const semSessao = (await estadoDaConversa(raiz, LAB, null))!
  assert.equal(semSessao.sessionId, null)
  assert.equal(semSessao.modelo, 'sonnet', 'o modelo.json vale quando não há sessão')
  assert.equal(semSessao.modeloEmUso, null)

  // O resumo incremental: o pulso diz se o turno está em curso; a queda do processo o encerra.
  const r = new ResumoDaConversa()
  const ev = (o: object, seq: number) => parsearLinha(JSON.stringify(o), seq)!
  r.empurrar(ev({ event: 'turno-inicio', em: '2026-10-30T10:00:00Z' }, 0))
  assert.equal(r.turnoEmCurso, true)
  r.empurrar(ev({ event: 'pulso', turnoEmCurso: false }, 1))
  assert.equal(r.turnoEmCurso, false)
  r.empurrar(ev({ event: 'turno-inicio' }, 2))
  r.empurrar(ev({ event: 'processo-fim', code: 1 }, 3))
  assert.equal(r.turnoEmCurso, false, 'o processo caiu no meio do turno')
  assert.equal(r.eventos, 4)
})

// ------------------------------------------------------------------ o histórico

test('histórico: pagina por seq, sem Segmentador (não há evento atividade), com total e fim', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const p1 = (await (await fetch(`${base}/api/conversas/${LAB}/historico?limite=10`)).json()) as any
  assert.equal(p1.eventos.length, 10)
  assert.equal(p1.eventos[0].event, 'conversa-aberta')
  assert.equal(p1.eventos[0].seq, 0)
  assert.equal(p1.total, 24)
  assert.equal(p1.fim, false)
  assert.equal(p1.proximo, 10)
  const p2 = (await (await fetch(`${base}/api/conversas/${LAB}/historico?desde=${p1.proximo}&limite=10`)).json()) as any
  assert.equal(p2.eventos[0].seq, 10)
  const fim = (await (await fetch(`${base}/api/conversas/${LAB}/historico?desde=20`)).json()) as any
  assert.equal(fim.eventos.length, 4)
  assert.equal(fim.eventos.at(-1).event, 'turno-fim')
  assert.equal(fim.fim, true)
  assert.equal(fim.proximo, null)
  assert.equal((await fetch(`${base}/api/conversas/nao-existe/historico`)).status, 404)
  // Projeto sem jsonl ainda: vazio, não erro.
  const vazio = (await (await fetch(`${base}/api/conversas/sandbox/historico`)).json()) as any
  assert.deepEqual(vazio, { eventos: [], proximo: null, total: 0, fim: true })
})

// ------------------------------------------------------------------ as escritas

test('mensagem: grava a linha na fila e sobe a unidade se ela não está de pé; de pé, só grava', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  const base = await servidor(raiz, { systemd: sd.exec })
  const r = await postar(base, LAB, 'mensagem', { texto: '  Leia o README e me diga o que o projeto faz.  ' })
  assert.equal(r.status, 202)
  const resposta = (await r.json()) as { em: string }
  assert.deepEqual(resposta, { ok: true, entrega: 'gravado', subiu: true, em: resposta.em })
  assert.deepEqual(sd.chamadas, [['is-active', UNIDADE], ['start', UNIDADE]])
  const fila = readFileSync(arquivosDaConversa(raiz, LAB).entrada, 'utf8')
  assert.ok(fila.endsWith('\n'), 'uma linha por mensagem, como a ponte lê (lerEntrada)')
  const linhas = fila.trim().split('\n').map((l) => JSON.parse(l))
  assert.equal(linhas.length, 1)
  assert.deepEqual(Object.keys(linhas[0]), ['em', 'texto'])
  assert.equal(linhas[0].texto, 'Leia o README e me diga o que o projeto faz.')
  assert.ok(Number.isFinite(Date.parse(linhas[0].em)))
  // A resposta leva a hora gravada na fila: a ponte escreve a fala com ela, e a tela troca por ela a mensagem "a caminho" pela de verdade.
  assert.equal(resposta.em, linhas[0].em)

  // A unidade já está de pé (o start do dublê a pôs de pé): só a linha. Com cartão aberto, a mensagem é permitida (vai para a fila e espera).
  abrirCartao(raiz, CARTAO_DE_PERGUNTA)
  const r2 = await postar(base, LAB, 'mensagem', { texto: 'segunda' })
  const segunda = (await r2.json()) as { em: string }
  assert.deepEqual(segunda, { ok: true, entrega: 'gravado', subiu: false, em: segunda.em })
  assert.equal(sd.chamadas.filter(([a]) => a === 'start').length, 1)
  const depois = readFileSync(arquivosDaConversa(raiz, LAB).entrada, 'utf8').trim().split('\n')
  assert.equal(depois.length, 2)
  assert.equal(segunda.em, JSON.parse(depois[1]!).em)

  // Projeto que nunca conversou: a pasta nasce aqui.
  assert.equal((await postar(base, 'sandbox', 'mensagem', { texto: 'oi' })).status, 202)
  assert.ok(existsSync(arquivosDaConversa(raiz, 'sandbox').entrada))
})

test('mensagem: recusas (vazia, grande, projeto, chave) e o 503 sem systemd — nada vai para a fila', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  const base = await servidor(raiz, { systemd: sd.exec })
  assert.deepEqual(await erro(await postar(base, LAB, 'mensagem', { texto: '   ' })), { status: 400, erro: 'mensagem-invalida' })
  assert.deepEqual(await erro(await postar(base, LAB, 'mensagem', {})), { status: 400, erro: 'mensagem-invalida' })
  assert.deepEqual(await erro(await postar(base, LAB, 'mensagem', { texto: 'x'.repeat(20_001) })), { status: 400, erro: 'mensagem-invalida' })
  assert.equal((await postar(base, LAB, 'mensagem', { texto: 'ç'.repeat(20_000) })).status, 202, '20 mil caracteres cabem (o corpo em UTF-8 passa de 16 KB)')
  assert.deepEqual(await erro(await postar(base, 'nao-existe', 'mensagem', { texto: 'oi' })), { status: 404, erro: 'conversa-inexistente' })

  const semChave = await servidor(raiz, { autorizar: false, systemd: sd.exec })
  assert.equal((await postar(semChave, LAB, 'mensagem', { texto: 'oi' })).status, 401, 'escrita sem a chave do navegador')

  const semSystemd = await servidor(raiz)
  const r = await postar(semSystemd, 'sandbox', 'mensagem', { texto: 'oi' })
  assert.equal(r.status, 503)
  const j = (await r.json()) as { erro: string; mensagem: string }
  assert.equal(j.erro, 'sem-systemd')
  assert.match(j.mensagem, /não há systemd/)
  assert.equal(existsSync(arquivosDaConversa(raiz, 'sandbox').entrada), false, 'sem quem suba a unidade, a mensagem não fica órfã na fila')

  // O start que falha: a mensagem fica, e o erro diz.
  const quebrado: ExecutorSystemd = async (acao) => acao !== 'start' && acao !== 'is-active'
  const falha = await servidor(raiz, { systemd: quebrado })
  assert.deepEqual(await erro(await postar(falha, 'sandbox', 'mensagem', { texto: 'oi' })), { status: 503, erro: 'nao-subiu' })
  assert.ok(existsSync(arquivosDaConversa(raiz, 'sandbox').entrada))
})

test('responder: grava {id, texto, aprovado} com o prefixo cp-; permissão vai com o rótulo puro; 409 quando o id não bate ou já há resposta', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const arq = arquivosDaConversa(raiz, LAB)
  assert.deepEqual(await erro(await postar(base, LAB, 'responder', { perguntaId: 'x', opcao: 'Permitir' })), { status: 409, erro: 'sem-pergunta' })

  abrirCartao(raiz, CARTAO_DE_PERMISSAO)
  assert.deepEqual(await erro(await postar(base, LAB, 'responder', { perguntaId: 'outra', opcao: 'Permitir' })), { status: 409, erro: 'pergunta-mudou' })
  assert.deepEqual(await erro(await postar(base, LAB, 'responder', { perguntaId: CARTAO_DE_PERMISSAO.id, opcao: 'Talvez' })), { status: 400, erro: 'resposta-invalida' })
  assert.deepEqual(await erro(await postar(base, LAB, 'responder', { perguntaId: CARTAO_DE_PERMISSAO.id })), { status: 400, erro: 'resposta-invalida' })
  assert.equal(existsSync(arq.resposta), false, 'nada gravado nas recusas')

  const r = await postar(base, LAB, 'responder', { perguntaId: CARTAO_DE_PERMISSAO.id, opcao: 'Permitir e lembrar nesta conversa' })
  assert.equal(r.status, 202)
  const bruto = readFileSync(arq.resposta, 'utf8')
  assert.ok(bruto.endsWith('\n'))
  // O que a ponte lê (`lerRespostaDoCartao`): o texto pelo prefixo, sem o porquê emendado.
  assert.deepEqual(JSON.parse(bruto), { id: CARTAO_DE_PERMISSAO.id, texto: 'Permitir e lembrar nesta conversa', aprovado: true })
  assert.equal(existsSync(join(raiz, 'mikoshi-ponte/sessoes/arq-laboratorio.resposta.json')), false, 'não é o arquivo da Arquiteta')

  assert.deepEqual(await erro(await postar(base, LAB, 'responder', { perguntaId: CARTAO_DE_PERMISSAO.id, opcao: 'Permitir' })), { status: 409, erro: 'resposta-pendente' })
  rmSync(arq.resposta)
  await postar(base, LAB, 'responder', { perguntaId: CARTAO_DE_PERMISSAO.id, opcao: 'Negar' })
  assert.deepEqual(JSON.parse(readFileSync(arq.resposta, 'utf8')), { id: CARTAO_DE_PERMISSAO.id, texto: 'Negar', aprovado: false })
  rmSync(arq.resposta)

  // Pergunta (AskUserQuestion): o rótulo com o porquê, como na Arquiteta; texto livre vale; aprovado só com "Permitir".
  abrirCartao(raiz, CARTAO_DE_PERGUNTA)
  await postar(base, LAB, 'responder', { perguntaId: CARTAO_DE_PERGUNTA.id, opcao: 'Na minha pasta', texto: 'e avise quando gravar' })
  assert.deepEqual(JSON.parse(readFileSync(arq.resposta, 'utf8')), { id: CARTAO_DE_PERGUNTA.id, texto: 'Na minha pasta — não toca o repositório. e avise quando gravar', aprovado: false })
  rmSync(arq.resposta)
  await postar(base, LAB, 'responder', { perguntaId: CARTAO_DE_PERGUNTA.id, texto: 'Em outro lugar: /tmp' })
  assert.equal(JSON.parse(readFileSync(arq.resposta, 'utf8')).texto, 'Em outro lugar: /tmp')

  assert.deepEqual(await erro(await postar(base, 'nao-existe', 'responder', { perguntaId: '1' })), { status: 404, erro: 'conversa-inexistente' })
  const semChave = await servidor(raiz, { autorizar: false })
  assert.equal((await postar(semChave, LAB, 'responder', { perguntaId: CARTAO_DE_PERGUNTA.id, texto: 'x' })).status, 401)
})

test('parar: cria o sentinela .interromper vazio', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz)
  const r = await postar(base, LAB, 'parar')
  assert.equal(r.status, 202)
  const sentinela = arquivosDaConversa(raiz, LAB).interromper
  assert.ok(existsSync(sentinela))
  assert.equal(readFileSync(sentinela, 'utf8'), '')
  assert.equal((await postar(base, LAB, 'parar')).status, 202, 'repetir não faz mal')
  assert.deepEqual(await erro(await postar(base, 'nao-existe', 'parar')), { status: 404, erro: 'conversa-inexistente' })
  assert.equal((await postar(await servidor(raiz, { autorizar: false }), LAB, 'parar')).status, 401)
})

test('nova: para a unidade, move o jsonl para historico/, apaga sessao.json e o cartão, e sobe de novo', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso([UNIDADE])
  const base = await servidor(raiz, { systemd: sd.exec })
  const arq = arquivosDaConversa(raiz, LAB)
  abrirCartao(raiz, CARTAO_DE_PERGUNTA)
  writeFileSync(arq.interromper, '')
  appendFileSync(arq.entrada, JSON.stringify({ em: '2026-10-30T22:00:00.000Z', texto: 'ainda não lida' }) + '\n')
  const antes = readFileSync(arq.jsonl, 'utf8')

  const r = await postar(base, LAB, 'nova')
  assert.equal(r.status, 202)
  const j = (await r.json()) as { sessionIdAnterior: string; arquivado: string; subiu: boolean }
  assert.equal(j.sessionIdAnterior, SESSAO_DA_FIXTURE)
  assert.equal(j.subiu, true)
  assert.deepEqual(sd.chamadas, [['stop', UNIDADE], ['start', UNIDADE]])
  assert.equal(existsSync(arq.jsonl), false)
  assert.equal(existsSync(arq.sessao), false, 'sem sessao.json a ponte não retoma: é a conversa nova')
  assert.equal(existsSync(arq.pergunta), false)
  assert.equal(existsSync(arq.interromper), false)
  const arquivados = readdirSync(arq.historico)
  assert.equal(arquivados.length, 1)
  assert.match(arquivados[0]!, /^\d{4}-\d{2}-\d{2}T[\d-]+Z\.jsonl$/)
  assert.equal(j.arquivado, join(arq.historico, arquivados[0]!))
  assert.equal(readFileSync(j.arquivado, 'utf8'), antes, 'o jsonl inteiro, sem perda')
  assert.ok(existsSync(arq.entrada), 'a fila fica: o que o Jean mandou e ainda não foi lido vai para a conversa nova')

  // Sem jsonl (projeto que nunca conversou): só sobe. Repetir também não falha.
  const r2 = (await (await postar(base, 'sandbox', 'nova')).json()) as { sessionIdAnterior: string | null; arquivado: string | null }
  assert.deepEqual([r2.sessionIdAnterior, r2.arquivado], [null, null])

  const semSystemd = await servidor(raizTemporaria())
  assert.deepEqual(await erro(await postar(semSystemd, LAB, 'nova')), { status: 503, erro: 'sem-systemd' })
  assert.deepEqual(await erro(await postar(base, 'nao-existe', 'nova')), { status: 404, erro: 'conversa-inexistente' })
  assert.equal((await postar(await servidor(raiz, { autorizar: false, systemd: sd.exec }), LAB, 'nova')).status, 401)
})

test('modelo: grava modelo.json e reinicia a unidade se ela está de pé; parada, só grava; sem systemd, só grava', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso([UNIDADE])
  const base = await servidor(raiz, { systemd: sd.exec })
  const arq = arquivosDaConversa(raiz, LAB)
  const r = await postar(base, LAB, 'modelo', { modelo: 'sonnet' })
  assert.equal(r.status, 202)
  assert.deepEqual(await r.json(), { ok: true, modelo: 'sonnet', reiniciada: true })
  assert.deepEqual(JSON.parse(readFileSync(arq.modelo, 'utf8')), { modelo: 'sonnet' })
  assert.deepEqual(sd.chamadas, [['is-active', UNIDADE], ['restart', UNIDADE]])
  const e = (await (await fetch(`${base}/api/conversas/${LAB}`)).json()) as any
  assert.equal(e.modelo, 'sonnet', 'o seletor mostra o escolhido')
  assert.equal(e.modeloEmUso, 'claude-opus-5', 'a sessão de agora ainda é a de antes do restart (a ponte regrava o sessao.json ao subir)')

  sd.dePe.clear()
  sd.chamadas.length = 0
  assert.deepEqual(await (await postar(base, LAB, 'modelo', { modelo: 'opus' })).json(), { ok: true, modelo: 'opus', reiniciada: false })
  assert.deepEqual(sd.chamadas, [['is-active', UNIDADE]], 'parada: nada a reiniciar; vale no próximo início')

  assert.deepEqual(await erro(await postar(base, LAB, 'modelo', { modelo: 'haiku' })), { status: 400, erro: 'modelo-invalido' })
  assert.deepEqual(await erro(await postar(base, LAB, 'modelo', {})), { status: 400, erro: 'modelo-invalido' })
  assert.deepEqual(await erro(await postar(base, 'nao-existe', 'modelo', { modelo: 'opus' })), { status: 404, erro: 'conversa-inexistente' })

  const semSystemd = await servidor(raiz)
  assert.deepEqual(await (await postar(semSystemd, 'sandbox', 'modelo', { modelo: 'sonnet' })).json(), { ok: true, modelo: 'sonnet', reiniciada: false })
  assert.ok(existsSync(arquivosDaConversa(raiz, 'sandbox').modelo))
  assert.equal((await postar(await servidor(raiz, { autorizar: false }), LAB, 'modelo', { modelo: 'opus' })).status, 401)
})

// ------------------------------------------------------------------ o SSE

test('SSE: estado primeiro, depois os eventos com id = seq; evento novo e estado que mudou chegam; reiniciar ao recriar o jsonl', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso([UNIDADE])
  const base = await servidor(raiz, { systemd: sd.exec })
  const arq = arquivosDaConversa(raiz, LAB)
  const sse = await abrirSse(`${base}/api/conversas/${LAB}/eventos`)
  assert.equal(sse.status, 200)
  await sse.esperar((m) => m.evento === 'evento' && m.id === '23')
  assert.equal(sse.mensagens[0]?.evento, 'estado', 'o estado vem antes dos eventos')
  assert.equal(sse.mensagens[0]?.dados.sessionId, SESSAO_DA_FIXTURE)
  assert.equal(sse.mensagens[0]?.dados.viva, true)
  const eventos = sse.mensagens.filter((m) => m.evento === 'evento')
  assert.equal(eventos.length, 24)
  assert.equal(eventos[0]?.id, '0')
  assert.equal(eventos[0]?.dados.event, 'conversa-aberta')
  assert.equal(eventos.at(-1)?.dados.event, 'turno-fim')
  assert.equal(sse.mensagens.filter((m) => m.evento === 'estado').length, 1, 'nada mudou: um estado só')

  // A ponte grava mais um turno: o evento chega e o estado muda (turno em curso, última mensagem).
  appendFileSync(arq.jsonl, JSON.stringify({ em: '2026-10-30T21:10:00.000Z', ator: 'jean', event: 'texto', texto: 'e os testes?' }) + '\n' + JSON.stringify({ em: '2026-10-30T21:10:00.100Z', ator: 'claude', event: 'turno-inicio' }) + '\n')
  await sse.esperar((m) => m.evento === 'evento' && m.id === '25')
  const estado = await sse.esperar((m) => m.evento === 'estado' && m.dados.turnoEmCurso === true)
  assert.equal(estado.dados.ultimaMensagemEm, '2026-10-30T21:10:00.000Z')
  assert.equal(estado.dados.eventos, 26)

  // O cartão abre: o estado diz; a unidade cai: o estado diz (perguntado ao systemd a cada vivaMs).
  abrirCartao(raiz, CARTAO_DE_PERMISSAO)
  await sse.esperar((m) => m.evento === 'estado' && m.dados.perguntaAberta?.id === CARTAO_DE_PERMISSAO.id)
  sd.dePe.clear()
  await sse.esperar((m) => m.evento === 'estado' && m.dados.viva === false)

  // "Nova conversa": o jsonl some e outro nasce do zero: `reiniciar`, e os eventos voltam do seq 0.
  rmSync(arq.jsonl)
  await sse.esperar((m) => m.evento === 'reiniciar' && m.dados.motivo === 'arquivo-recomecou')
  writeFileSync(arq.jsonl, JSON.stringify({ em: '2026-10-30T21:20:00.000Z', ator: 'claude', event: 'conversa-aberta', apelido: LAB, pasta: '/x', modelo: 'claude-sonnet-5', autonomia: 'perguntar', retomada: false, lembradas: 0 }) + '\n')
  const depois = await sse.esperar((m) => m.evento === 'evento' && m.dados.event === 'conversa-aberta' && m.dados.modelo === 'claude-sonnet-5')
  assert.equal(depois.id, '0')
  sse.fechar()
})

test('SSE: ?desde e Last-Event-ID retomam sem repetir; sem chave a leitura passa; projeto desconhecido é 404', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz, { autorizar: false })
  const desde = await abrirSse(`${base}/api/conversas/${LAB}/eventos?desde=22`)
  assert.equal(desde.status, 200, 'leitura sem a chave do navegador')
  await desde.esperar((m) => m.evento === 'evento' && m.id === '23')
  assert.deepEqual(desde.mensagens.filter((m) => m.evento === 'evento').map((m) => m.id), ['22', '23'])
  desde.fechar()
  const retomada = await abrirSse(`${base}/api/conversas/${LAB}/eventos`, { 'last-event-id': '20' })
  await retomada.esperar((m) => m.evento === 'evento' && m.id === '23')
  assert.deepEqual(retomada.mensagens.filter((m) => m.evento === 'evento').map((m) => m.id), ['21', '22', '23'])
  retomada.fechar()
  assert.equal((await fetch(`${base}/api/conversas/nao-existe/eventos`)).status, 404)
  assert.equal((await fetch(`${base}/api/conversas/${LAB}`)).status, 200, 'o estado também lê sem chave')
  assert.equal((await fetch(`${base}/api/conversas/${LAB}/historico`)).status, 200)
  // Um projeto sem jsonl ainda: o estado chega e o fluxo fica esperando o arquivo nascer.
  const vazio = await abrirSse(`${base}/api/conversas/sandbox/eventos`)
  const e = await vazio.esperar((m) => m.evento === 'estado')
  assert.deepEqual([e.dados.sessionId, e.dados.eventos, e.dados.turnoEmCurso], [null, 0, false])
  mkdirSync(join(raiz, 'mikoshi-ponte/sessoes'), { recursive: true })
  writeFileSync(arquivosDaConversa(raiz, 'sandbox').jsonl, JSON.stringify({ em: '2026-10-30T21:00:00.000Z', ator: 'claude', event: 'turno-inicio' }) + '\n')
  await vazio.esperar((m) => m.evento === 'evento' && m.id === '0')
  await vazio.esperar((m) => m.evento === 'estado' && m.dados.turnoEmCurso === true)
  vazio.fechar()
  await esperar(50)
})

// ------------------------------------------------------------------ §11: a principal e a atividade, pela chave

test('§11 chaves: principal sempre existe; ca-<slug> existe se a atividade está em atividades/ ou backlog/; projeto pelo registro; o estado diz tipo, apelido e slug', async () => {
  const raiz = raizTemporaria()
  assert.deepEqual(['principal', 'ca-rein-2026-10-27-tarefas-vencidas-na-listagem', 'ca-laboratorio-2026-09-14-renomear-uma-tarefa', 'ca-nao-existe', LAB, 'nao-existe', 'Maiúscula'].map((c) => chaveExiste(raiz, c)), [true, true, true, false, true, false, false])
  assert.deepEqual(['principal', 'ca-x', LAB].map(tipoDaChave), ['principal', 'atividade', 'projeto'])
  assert.deepEqual([apelidoDaChave(raiz, 'principal'), apelidoDaChave(raiz, 'ca-rein-2026-10-27-tarefas-vencidas-na-listagem'), apelidoDaChave(raiz, LAB)], [null, 'rein', LAB])
  const sd = systemdFalso(['mikoshi-conversa@principal'])
  const base = await servidor(raiz, { systemd: sd.exec })
  const principal = (await (await fetch(`${base}/api/conversas/principal`)).json()) as any
  assert.deepEqual([principal.chave, principal.tipo, principal.apelido, principal.slug, principal.viva, principal.sessionId], ['principal', 'principal', null, null, true, null])
  const atividade = (await (await fetch(`${base}/api/conversas/ca-rein-2026-10-27-tarefas-vencidas-na-listagem`)).json()) as any
  assert.deepEqual([atividade.tipo, atividade.apelido, atividade.slug, atividade.viva], ['atividade', 'rein', 'rein-2026-10-27-tarefas-vencidas-na-listagem', false])
  assert.equal((await fetch(`${base}/api/conversas/ca-nao-existe`)).status, 404)
  const lab = (await (await fetch(`${base}/api/conversas/${LAB}`)).json()) as any
  assert.deepEqual([lab.tipo, lab.apelido, lab.slug], ['projeto', LAB, null])
})

test('§11 mensagem com etiqueta de contexto: vai na linha da fila; torta é 400 e nada entra; a unidade da principal sobe', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  const base = await servidor(raiz, { systemd: sd.exec })
  assert.deepEqual([contextoValido(undefined), contextoValido(null), contextoValido({ tela: 'home' }), contextoValido({ tela: 'projeto', apelido: 'rein' }), contextoValido({ tela: 'atividade', slug: 'a-1' })], [null, null, { tela: 'home' }, { tela: 'projeto', apelido: 'rein' }, { tela: 'atividade', slug: 'a-1' }])
  assert.deepEqual([contextoValido('home'), contextoValido({ tela: 'x' }), contextoValido({ tela: 'projeto' }), contextoValido({ tela: 'projeto', apelido: '../x' }), contextoValido({ tela: 'atividade', slug: 'A' })], [undefined, undefined, undefined, undefined, undefined])
  const r = await postar(base, 'principal', 'mensagem', { texto: 'o que está esperando aqui?', contexto: { tela: 'projeto', apelido: 'rein', sobra: 1 } })
  assert.equal(r.status, 202)
  const resposta = (await r.json()) as { em: string }
  assert.deepEqual(resposta, { ok: true, entrega: 'gravado', subiu: true, em: resposta.em })
  assert.deepEqual(sd.chamadas, [['is-active', 'mikoshi-conversa@principal'], ['start', 'mikoshi-conversa@principal']])
  const linhas = readFileSync(arquivosDaConversa(raiz, 'principal').entrada, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(Object.keys(linhas[0]), ['em', 'texto', 'contexto'])
  assert.deepEqual(linhas[0].contexto, { tela: 'projeto', apelido: 'rein' }, 'só a forma conhecida; a sobra não vai')
  assert.equal((await postar(base, 'principal', 'mensagem', { texto: 'na home', contexto: { tela: 'home' } })).status, 202)
  assert.deepEqual(await erro(await postar(base, 'principal', 'mensagem', { texto: 'x', contexto: { tela: 'projeto' } })), { status: 400, erro: 'contexto-invalido' })
  assert.deepEqual(await erro(await postar(base, 'principal', 'mensagem', { texto: 'x', contexto: 'home' })), { status: 400, erro: 'contexto-invalido' })
  assert.equal(readFileSync(arquivosDaConversa(raiz, 'principal').entrada, 'utf8').trim().split('\n').length, 2, 'as tortas não entraram')
  // Sem contexto, a linha é a de sempre (a conversa de projeto e a da atividade não mandam etiqueta).
  assert.equal((await postar(base, 'ca-rein-2026-10-27-tarefas-vencidas-na-listagem', 'mensagem', { texto: 'como está?' })).status, 202)
  const daAtividade = readFileSync(arquivosDaConversa(raiz, 'ca-rein-2026-10-27-tarefas-vencidas-na-listagem').entrada, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(Object.keys(daAtividade[0]), ['em', 'texto'])
  assert.ok(sd.dePe.has('mikoshi-conversa@ca-rein-2026-10-27-tarefas-vencidas-na-listagem'))
})

test('§11 R4 varredura: para a unidade da conversa de atividade que já está no backlog; a em curso e a sem unidade ficam', async () => {
  const raiz = raizTemporaria()
  const fechada = 'laboratorio-2026-09-14-renomear-uma-tarefa'
  const viva = 'rein-2026-10-27-tarefas-vencidas-na-listagem'
  for (const slug of [fechada, viva, 'some-sem-atividade']) mkdirSync(join(raiz, 'mikoshi-ponte', 'conversas', `ca-${slug}`), { recursive: true })
  mkdirSync(join(raiz, 'mikoshi-ponte', 'conversas', LAB), { recursive: true })
  const sd = systemdFalso([`mikoshi-conversa@ca-${fechada}`, `mikoshi-conversa@ca-${viva}`, `mikoshi-conversa@${LAB}`])
  assert.deepEqual(await varrerConversasDeAtividades(raiz, sd.exec), [`ca-${fechada}`])
  assert.deepEqual([...sd.dePe].sort(), [`mikoshi-conversa@ca-${viva}`, `mikoshi-conversa@${LAB}`])
  assert.ok(!sd.chamadas.some(([, u]) => u.includes('some-sem-atividade')), 'conversa sem atividade em lugar nenhum: não mexe')
  assert.deepEqual(await varrerConversasDeAtividades(raiz, null), [])
})

// ------------------------------------------------------------------ 31/10: anexos da conversa

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const anexar = (base: string, chave: string, nome: string, tipo: string, corpo: Buffer | string) => fetch(`${base}/api/conversas/${chave}/anexos?nome=${encodeURIComponent(nome)}`, { method: 'POST', headers: { 'content-type': tipo }, body: corpo })

test('anexos: o arquivo cru é guardado com nome seguro e a extensão do TIPO; volta pelo GET com o tipo certo; a mensagem leva os ids para a fila', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  const base = await servidor(raiz, { systemd: sd.exec })
  const r = await anexar(base, 'principal', '../../etc/Captura de tela (1).jpg', 'image/png', PNG)
  assert.equal(r.status, 201)
  const a = (await r.json()) as { ok: boolean; id: string; nome: string; tipo: string; tamanho: number }
  assert.deepEqual([a.ok, a.nome, a.tipo, a.tamanho], [true, 'Captura-de-tela-1.png', 'image/png', PNG.length], 'barras e extensão do nome somem; a extensão é a do tipo')
  assert.match(a.id, /^[a-z0-9]{9,14}-Captura-de-tela-1\.png$/)
  assert.equal(tipoDoAnexo(a.id), 'image/png')
  assert.ok(existsSync(join(pastaDosAnexos(raiz, 'principal'), a.id)))

  const volta = await fetch(`${base}/api/conversas/principal/anexos/${a.id}`)
  assert.equal(volta.status, 200)
  assert.equal(volta.headers.get('content-type'), 'image/png')
  assert.equal(volta.headers.get('x-content-type-options'), 'nosniff')
  assert.ok(Buffer.from(await volta.arrayBuffer()).equals(PNG))
  assert.equal((await fetch(`${base}/api/conversas/principal/anexos/k0k0k0k0k0-nao.png`)).status, 404)
  assert.equal((await fetch(`${base}/api/conversas/principal/anexos/..%2f..%2fentrada.jsonl`)).status, 404, 'nada fora da pasta de anexos')
  assert.equal((await fetch(`${base}/api/conversas/nao-existe/anexos/${a.id}`)).status, 404)

  const t = (await (await anexar(base, 'principal', 'texto colado', 'text/plain', 'linha 1\nlinha 2')).json()) as { id: string; tipo: string }
  assert.equal(t.tipo, 'text/plain')
  const textoVolta = await fetch(`${base}/api/conversas/principal/anexos/${t.id}`)
  assert.equal(textoVolta.headers.get('content-type'), 'text/plain; charset=utf-8')
  assert.match(await textoVolta.text(), /linha 2/)

  const m = await postar(base, 'principal', 'mensagem', { texto: 'veja isto', contexto: { tela: 'home' }, anexos: [a.id, t.id] })
  assert.equal(m.status, 202)
  const linha = JSON.parse(readFileSync(arquivosDaConversa(raiz, 'principal').entrada, 'utf8').trim())
  assert.deepEqual(linha.anexos, [
    { nome: 'Captura-de-tela-1.png', tipo: 'image/png', tamanho: PNG.length, arquivo: a.id },
    { nome: 'texto-colado.txt', tipo: 'text/plain', tamanho: 15, arquivo: t.id }
  ])
  // Só o print, sem texto, é uma mensagem.
  const so = await postar(base, 'principal', 'mensagem', { anexos: [a.id] })
  assert.equal(so.status, 202)
  assert.equal(JSON.parse(readFileSync(arquivosDaConversa(raiz, 'principal').entrada, 'utf8').trim().split('\n')[1]!).texto, '')
})

test('anexos: recusas — tipo, conteúdo que não bate, grande demais, sem chave; mensagem com id que não existe, repetido, demais ou sem nada', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  const base = await servidor(raiz, { systemd: sd.exec })
  assert.deepEqual(await erro(await anexar(base, 'principal', 'x.svg', 'image/svg+xml', '<svg onload=alert(1)/>')), { status: 400, erro: 'anexo-tipo-recusado' })
  assert.deepEqual(await erro(await anexar(base, 'principal', 'x.exe', 'application/octet-stream', 'MZ')), { status: 400, erro: 'anexo-tipo-recusado' })
  assert.deepEqual(await erro(await anexar(base, 'principal', 'falso.png', 'image/png', 'não sou um png')), { status: 400, erro: 'anexo-invalido' })
  assert.deepEqual(await erro(await anexar(base, 'principal', 'bin.txt', 'text/plain', Buffer.from([65, 0, 66]))), { status: 400, erro: 'anexo-invalido' }, 'texto com byte nulo')
  assert.deepEqual(await erro(await anexar(base, 'principal', 'vazio.txt', 'text/plain', '')), { status: 400, erro: 'anexo-invalido' })
  assert.equal((await anexar(base, 'principal', 'grande.txt', 'text/plain', Buffer.alloc(10 * 1024 * 1024 + 1, 65))).status, 413)
  assert.deepEqual(await erro(await anexar(base, 'nao-existe', 'a.txt', 'text/plain', 'a')), { status: 404, erro: 'conversa-inexistente' })
  const semChave = await servidor(raiz, { autorizar: false, systemd: sd.exec })
  assert.equal((await anexar(semChave, 'principal', 'a.txt', 'text/plain', 'a')).status, 401)
  assert.equal(guardarAnexo(raiz, 'principal', 'a', 'image/png', PNG, 1_700_000_000_000, () => 'ab12').ok, true)

  const bom = ((await (await anexar(base, 'principal', 'ok.txt', 'text/plain', 'ok')).json()) as { id: string }).id
  const mensagem = (corpo: unknown) => postar(base, 'principal', 'mensagem', corpo)
  assert.deepEqual(await erro(await mensagem({ texto: 'x', anexos: ['k0k0k0k0k0-nao.txt'] })), { status: 400, erro: 'anexo-invalido' }, 'o id não foi enviado antes')
  assert.deepEqual(await erro(await mensagem({ texto: 'x', anexos: ['../../x.txt'] })), { status: 400, erro: 'anexo-invalido' })
  assert.deepEqual(await erro(await mensagem({ texto: 'x', anexos: [bom, bom] })), { status: 400, erro: 'anexo-invalido' }, 'repetido')
  assert.deepEqual(await erro(await mensagem({ texto: 'x', anexos: Array.from({ length: 9 }, (_, i) => `k${i}k0k0k0k0-a.txt`) })), { status: 400, erro: 'anexo-invalido' }, 'mais de oito')
  assert.deepEqual(await erro(await mensagem({ texto: '  ', anexos: [] })), { status: 400, erro: 'mensagem-invalida' })
  assert.deepEqual(await erro(await mensagem({})), { status: 400, erro: 'mensagem-invalida' })
  assert.deepEqual(await erro(await mensagem({ texto: 5 })), { status: 400, erro: 'mensagem-invalida' })
  assert.equal(existsSync(arquivosDaConversa(raiz, 'principal').entrada), false, 'nenhuma recusada entrou na fila')
})

// ------------------------------------------------------------------ 31/10: as abas do chat principal

test('chats principais: a primeira aba sempre existe; o "+" cria principal-<id>; a lista tem título da primeira mensagem e o cartão; fechar para a unidade e tira da lista sem apagar', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  const base = await servidor(raiz, { systemd: sd.exec })
  const lista = async () => (await (await fetch(`${base}/api/chats`)).json()) as { chave: string; titulo: string | null; esperaVoce: boolean }[]
  const inicial = await lista()
  assert.equal(inicial[0]!.chave, 'principal', 'a primeira aba é a principal de sempre')
  const r = await fetch(`${base}/api/chats`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  assert.equal(r.status, 201)
  const { chat } = (await r.json()) as { chat: { chave: string; titulo: null } }
  assert.match(chat.chave, /^principal-[a-z0-9]+$/)
  assert.equal(chat.titulo, null)
  assert.ok(chaveExiste(raiz, chat.chave))
  assert.equal(tipoDaChave(chat.chave), 'principal')
  // A aba nova recebe mensagem e sobe a própria unidade; o título vem da primeira mensagem.
  assert.equal((await postar(base, chat.chave, 'mensagem', { texto: 'Analise o acesso à base de dados pela Mikoshi e quais agentes podem buscar', contexto: { tela: 'home' } })).status, 202)
  assert.ok(sd.dePe.has(`mikoshi-conversa@${chat.chave}`))
  const depois = await lista()
  assert.deepEqual(depois.map((c) => c.chave), [...inicial.map((c) => c.chave), chat.chave], 'em ordem de nascimento')
  assert.equal(depois.at(-1)!.titulo, 'Analise o acesso à base de dados pela Mi…')
  // O cartão aberto aparece na aba.
  writeFileSync(arquivosDaConversa(raiz, chat.chave).pergunta, JSON.stringify(CARTAO_DE_PERMISSAO))
  assert.equal((await lista()).at(-1)!.esperaVoce, true)
  // Fechar: a unidade para, a aba some, os arquivos ficam.
  assert.equal((await postar(base, chat.chave, 'fechar')).status, 200)
  assert.equal(sd.dePe.has(`mikoshi-conversa@${chat.chave}`), false)
  assert.deepEqual((await lista()).map((c) => c.chave), inicial.map((c) => c.chave))
  assert.ok(existsSync(arquivosDaConversa(raiz, chat.chave).entrada), 'fechar não apaga a conversa')
  // Só abas do chat principal fecham; chave que não existe é 404; aba inventada não existe.
  assert.deepEqual(await erro(await postar(base, LAB, 'fechar')), { status: 400, erro: 'nao-e-chat' })
  assert.deepEqual(await erro(await postar(base, 'principal-naoexiste', 'fechar')), { status: 404, erro: 'conversa-inexistente' })
  assert.equal(chaveExiste(raiz, 'principal-naoexiste'), false)
  // Sem a chave do navegador, nem criar nem fechar.
  const semChave = await servidor(raiz, { autorizar: false, systemd: sd.exec })
  assert.equal((await fetch(`${semChave}/api/chats`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401)
  assert.equal((await postar(semChave, 'principal', 'fechar')).status, 401)
})

test('chats principais: o teto de abas; a principal fechada sai da lista', async () => {
  const raiz = raizTemporaria()
  let t = 1_800_000_000_000
  for (let i = 0; i < MAX_CHATS_PRINCIPAIS - 1; i++) assert.equal(criarChatPrincipal(raiz, () => new Date(t++)).ok, true)
  assert.equal(listarChatsPrincipais(raiz).length, MAX_CHATS_PRINCIPAIS)
  const demais = criarChatPrincipal(raiz, () => new Date(t++))
  assert.equal(demais.ok, false)
  assert.equal(!demais.ok && demais.codigo, 'chats-demais')
  assert.equal((await fecharChatPrincipal(raiz, 'principal', null)).ok, true)
  assert.equal(listarChatsPrincipais(raiz).some((c) => c.chave === 'principal'), false)
  assert.equal(criarChatPrincipal(raiz, () => new Date(t++)).ok, true, 'fechar abre lugar')
})

test('lista de chats: com ?todos=1 vêm os fechados; reabrir volta às abas; renomear dá o título (vazio volta ao automático); excluir manda tudo à lixeira e tira da lista', async () => {
  const raiz = raizTemporaria()
  const sd = systemdFalso()
  const base = await servidor(raiz, { systemd: sd.exec })
  const criado = criarChatPrincipal(raiz, () => new Date(1_800_000_000_000))
  assert.ok(criado.ok)
  const chave = criado.ok ? criado.chat.chave : ''
  assert.equal((await postar(base, chave, 'mensagem', { texto: 'primeira mensagem do chat' })).status, 202)
  mkdirSync(join(raiz, 'mikoshi-ponte', 'sessoes'), { recursive: true })
  writeFileSync(arquivosDaConversa(raiz, chave).jsonl, '{"event":"texto"}\n')
  assert.equal((await postar(base, chave, 'fechar')).status, 200)
  const abertos = (await (await fetch(`${base}/api/chats`)).json()) as { chave: string }[]
  const todos = (await (await fetch(`${base}/api/chats?todos=1`)).json()) as { chave: string; fechado: boolean; fechadoEm: string | null; titulo: string | null; renomeado: boolean }[]
  assert.equal(abertos.some((c) => c.chave === chave), false)
  const fechado = todos.find((c) => c.chave === chave)!
  assert.deepEqual([fechado.fechado, typeof fechado.fechadoEm, fechado.titulo, fechado.renomeado], [true, 'string', 'primeira mensagem do chat', false])
  // Reabrir.
  assert.equal((await postar(base, chave, 'reabrir')).status, 200)
  assert.ok(((await (await fetch(`${base}/api/chats`)).json()) as { chave: string }[]).some((c) => c.chave === chave))
  // Renomear e voltar ao automático.
  const r = await postar(base, chave, 'renomear', { titulo: '  Acesso   ao banco  ' })
  assert.deepEqual(await r.json(), { ok: true, titulo: 'Acesso ao banco' })
  const renomeado = ((await (await fetch(`${base}/api/chats?todos=1`)).json()) as { chave: string; titulo: string; renomeado: boolean }[]).find((c) => c.chave === chave)!
  assert.deepEqual([renomeado.titulo, renomeado.renomeado], ['Acesso ao banco', true])
  assert.deepEqual(await (await postar(base, chave, 'renomear', { titulo: '' })).json(), { ok: true, titulo: 'primeira mensagem do chat' })
  assert.deepEqual(await erro(await postar(base, chave, 'renomear', { titulo: 5 })), { status: 400, erro: 'titulo-invalido' })
  // Excluir: a unidade para, a pasta e o transcrito vão à lixeira, some até da lista com fechados.
  const ex = await excluirChatPrincipal(raiz, chave, sd.exec, () => new Date(1_800_000_100_000))
  assert.ok(ex.ok)
  assert.equal(sd.dePe.has(`mikoshi-conversa@${chave}`), false)
  assert.equal(existsSync(arquivosDaConversa(raiz, chave).base), false)
  assert.equal(existsSync(arquivosDaConversa(raiz, chave).jsonl), false)
  const lixeira = ex.ok ? ex.lixeira : ''
  assert.ok(existsSync(join(lixeira, 'conversa', 'entrada.jsonl')) && existsSync(join(lixeira, `cp-${chave}.jsonl`)), 'nada apagado: tudo na lixeira')
  assert.equal(((await (await fetch(`${base}/api/chats?todos=1`)).json()) as { chave: string }[]).some((c) => c.chave === chave), false)
  assert.deepEqual(await erro(await postar(base, chave, 'excluir')), { status: 404, erro: 'conversa-inexistente' })
  assert.deepEqual(await erro(await postar(base, LAB, 'excluir')), { status: 400, erro: 'nao-e-chat' })
  // A principal excluída volta vazia, como chat novo.
  assert.equal((await postar(base, 'principal', 'excluir')).status, 200)
  assert.ok(((await (await fetch(`${base}/api/chats`)).json()) as { chave: string }[]).some((c) => c.chave === 'principal'))
  // Sem a chave do navegador, nada disso.
  const semChave = await servidor(raiz, { autorizar: false, systemd: sd.exec })
  for (const acao of ['reabrir', 'renomear', 'excluir']) assert.equal((await postar(semChave, 'principal', acao, {})).status, 401, acao)
  assert.ok(renomearChatPrincipal)
})

test('a resposta do chat chega inteira (03/11: o pedido de 8 mil caracteres chegava cortado em 4000); saída de ferramenta segue cortada', () => {
  const raiz = raizTemporaria()
  const { jsonl } = arquivosDaConversa(raiz, 'principal')
  mkdirSync(join(jsonl, '..'), { recursive: true })
  const longo = `${'a'.repeat(8000)}FIM`
  writeFileSync(jsonl, `${JSON.stringify({ em: '2026-11-03T03:23:43Z', event: 'texto', texto: longo })}\n${JSON.stringify({ em: '2026-11-03T03:24:00Z', event: 'ferramenta-fim', saida: longo })}\n`)
  const [texto, ferramenta] = eventosDaConversa(raiz, 'principal')
  assert.equal(texto?.texto, longo)
  assert.equal(texto?._cortado, undefined)
  assert.equal((ferramenta?.saida as string).length, 4000)
  assert.deepEqual(ferramenta?._cortado, ['saida'])
  // fora da conversa (histórico da atividade), nada muda: tudo corta em 4000
  assert.equal((parsearLinha(JSON.stringify({ event: 'texto', texto: longo }), 0)?.texto as string).length, 4000)
})

test('o chat da atividade nasce em Opus (11/11; era Sonnet desde 06/11); a escolha que já existe não é trocada', async () => {
  const raiz = raizTemporaria()
  const slug = 'lab-2026-11-06-adiar'
  mkdirSync(join(raiz, 'atividades', slug), { recursive: true })
  writeFileSync(join(raiz, 'atividades', slug, 'atividade.json'), JSON.stringify({ titulo: 'adiar', apelido: 'lab' }))
  const sd = systemdFalso()
  const n = await nascerConversaDaAtividade(raiz, slug, 'pedido', sd.exec)
  assert.ok(n.ok)
  // 11/11 (decisão do Jean): o chat da atividade nasce em Opus 5.5, como o do projeto.
  assert.equal(modeloEscolhido(raiz, `ca-${slug}`), 'opus')
  // O Jean trocou para Sonnet no seletor: um segundo nascimento (não acontece hoje, mas o arquivo é dele) não desfaz.
  writeFileSync(arquivosDaConversa(raiz, `ca-${slug}`).modelo, JSON.stringify({ modelo: 'sonnet' }))
  await nascerConversaDaAtividade(raiz, slug, 'pedido', sd.exec)
  assert.equal(modeloEscolhido(raiz, `ca-${slug}`), 'sonnet')
  // O chat principal segue no padrão (Opus).
  assert.equal(modeloEscolhido(raiz, 'principal-1'), 'opus')
})

test('systemctlPadrao: o systemctl de verdade só onde a unidade da Conversa está instalada, não por ser Linux', () => {
  // 07/11: o dev passou a rodar em Linux sem a unidade; "é Linux" deixou de querer dizer "é a VPS".
  assert.equal(modeloDaUnidadeDaConversa('/home/x', ''), join('/home/x', '.config', 'systemd', 'user', 'mikoshi-conversa@.service'))
  assert.equal(modeloDaUnidadeDaConversa('/home/x', '/cfg'), join('/cfg', 'systemd', 'user', 'mikoshi-conversa@.service'))
  const raiz = raizTemporaria()
  const modelo = modeloDaUnidadeDaConversa(raiz, '')
  assert.equal(systemctlPadrao(modelo), null, 'sem a unidade, nenhum executor')
  mkdirSync(join(raiz, '.config', 'systemd', 'user'), { recursive: true })
  writeFileSync(modelo, '[Unit]\n')
  assert.equal(systemctlPadrao(modelo), process.platform === 'linux' ? systemctlDeVerdade : null, 'com a unidade (no Linux), o de verdade')
})
