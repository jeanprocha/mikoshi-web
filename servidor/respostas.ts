// Uma das duas escritas da plataforma na VPS (a outra, abrir atividade, mora em
// projetos.ts): a resposta do Jean para a Arquiteta,
// no mesmo arquivo e no mesmo formato que o app da v1 grava
// (`mikoshi/src/main/trabalho.ts#responderArquiteta`):
//
//   ~/mikoshi-ponte/sessoes/<chave>.resposta.json   →   {"id","texto","aprovado"}\n
//
// A `<chave>` é `arq-<apelido>` (projeto sem executor, ou pergunta sem atividade) ou `at-<slug>` (a atividade de um projeto com executor):
// ver `servidor/sessao-chave.ts`.
//
// A ponte (`ponte-arquiteta.mjs#perguntar`) espera esse arquivo com fs.watch,
// confere o `id` contra a pergunta aberta, lê `texto` e `aprovado === true`, e
// apaga a pergunta e a resposta. As regras de texto são as da v1, portadas
// sem mudança: `validarDecisaoDoPlano` e `textoFinalDaRespostaPergunta`.
//
// O que a v1 faz e esta plataforma NÃO faz: relançar a Arquiteta quando a
// sessão que perguntou já morreu. Aqui isso é recusado com uma mensagem, e o
// Jean responde pelo app da Mikoshi, que sabe relançar.

import { execFile } from 'node:child_process'
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { opcoesDe } from '../compartilhado/opcoes.ts'
import { specDe, validarRespostasDaSpec } from '../compartilhado/spec.ts'
import { type AlvoDoGate, alvoDoGate, ehGate, type Pergunta } from '../compartilhado/tipos.ts'
import { detalhe, lerPergunta, listar } from './atividades.ts'
import { caminhos } from './config.ts'
import { type Lancar, MODELO_ARQUITETA } from './projetos.ts'
import { chaveDaSessao, pistaEfetiva } from './sessao-chave.ts'

export const LIMITE_TEXTO = 4000

export type PedidoResposta =
  | { tipo: 'gate'; perguntaId: string; decisao: 'aprovar' | 'reprovar'; comentario?: string }
  | { tipo: 'pergunta'; perguntaId: string; opcao?: string; texto?: string }

export type Recusa = { status: 400 | 404 | 409; codigo: string; mensagem: string }
/** O que vai para o `.resposta.json`. `respostas` (item 15): as respostas às perguntas da SPEC, só quando o Jean respondeu alguma. */
export type Gravado = { id: string; texto: string; aprovado?: boolean; respostas?: Record<string, string>; /** 14/11: a devolução da conferência, que o acompanhamento grava pelo chat (servidor/acompanhamento.ts). */ respondidoPor?: 'chat' }
export type Resultado = { ok: true; arquivo: string; gravado: Gravado; relancada?: boolean } | ({ ok: false } & Recusa)

/**
 * Pergunta se a sessão da Arquiteta está de pé. `slug`: a atividade (só conta em projeto com executor, onde cada uma tem a sua sessão);
 * sem ele, a sessão `arq-` do projeto. O tmux local só tem esta última e ignora o slug.
 * `onde: 'vps'`: pergunta só pelo tmux desta VPS, mesmo em projeto com executor (a pista `vps` e a `arq-` remota do onboarding dividem a chave).
 */
export type ChecarSessao = (apelido: string, slug?: string, onde?: 'vps') => Promise<boolean>

export const checarSessaoTmux: ChecarSessao = (apelido) =>
  new Promise((ok) => {
    const nome = `mikoshi-arq-${apelido.replace(/[^A-Za-z0-9._-]/g, '_')}`
    execFile('tmux', ['has-session', '-t', nome], { timeout: 5000 }, (erro) => ok(!erro))
  })

const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Resultado => ({ ok: false, status, codigo, mensagem })

/** `validarDecisaoDoPlano` da v1. */
const DEVOLVER_SEM_DIZER: Record<AlvoDoGate, string> = {
  spec: 'Para devolver a SPEC, diga o que está errado ou faltando: é o que a Arquiteta usa para voltar ao discovery.',
  plano: 'Para devolver o plano, diga o que mudar: é o que a Arquiteta usa para refazê-lo.',
  merge: 'Para devolver o merge, diga o que falta: é o que a Arquiteta usa para decidir o próximo passo.',
  conclusao: 'Para não concluir agora, diga o que falta conferir ou fazer: é o que a Arquiteta usa para seguir.'
}

export function textoDoGate(decisao: unknown, comentario: unknown, alvo: AlvoDoGate = 'plano'): { ok: true; aprovado: boolean; texto: string } | { ok: false; mensagem: string } {
  if (decisao !== 'aprovar' && decisao !== 'reprovar') return { ok: false, mensagem: 'A decisão precisa ser aprovar ou reprovar.' }
  if (comentario !== undefined && (typeof comentario !== 'string' || comentario.length > LIMITE_TEXTO))
    return { ok: false, mensagem: `O comentário vai até ${LIMITE_TEXTO} caracteres.` }
  const texto = (comentario ?? '').trim()
  if (decisao === 'reprovar' && !texto) return { ok: false, mensagem: DEVOLVER_SEM_DIZER[alvo] }
  return { ok: true, aprovado: decisao === 'aprovar', texto: texto || 'Aprovado pela tela.' }
}

/** O texto livre que começa recusando as opções do cartão ("Nenhuma das três…", "Outro: …"). */
export const RECUSA_AS_OPCOES = /^\s*(nenhum[a]?\s+(das|dos|delas|deles)\b|nenhuma\s+opç|outr[oa]\s*[:—-])/i

/** `textoFinalDaRespostaPergunta` da v1. */
export function textoDaPergunta(opcoesCruas: unknown, opcao: unknown, livre: unknown): { ok: true; texto: string } | { ok: false; mensagem: string } {
  if (livre !== undefined && (typeof livre !== 'string' || livre.length > LIMITE_TEXTO)) return { ok: false, mensagem: `A resposta vai até ${LIMITE_TEXTO} caracteres.` }
  const textoJean = (livre ?? '').trim()
  if (opcao !== undefined && opcao !== null && opcao !== '') {
    if (typeof opcao !== 'string') return { ok: false, mensagem: 'Opção inválida.' }
    const escolhida = opcoesDe(opcoesCruas).find((o) => o.rotulo === opcao)
    if (!escolhida) return { ok: false, mensagem: `"${opcao}" não é uma das opções desta pergunta.` }
    // 11/11 (7.4 da REIN): o Jean clicou "Card mostra o e-mail fiscal" e escreveu "Nenhuma das três. O card continua mostrando o
    // e-mail do cadastro…". A resposta gravada juntou os dois; a Arquiteta seguiu o texto e o Chat do merge, o botão. Texto livre
    // que recusa as opções vale sozinho: o botão não entra no registro.
    if (RECUSA_AS_OPCOES.test(textoJean)) return { ok: true, texto: textoJean }
    const base = escolhida.porque ? `${escolhida.rotulo} — ${escolhida.porque}` : escolhida.rotulo
    // Diferença deliberada da v1: o porquê costuma terminar em ponto, e a v1
    // emendava "segue.. e avise". Tira a pontuação final antes de emendar.
    return { ok: true, texto: textoJean ? `${base.replace(/[.!?…]+$/, '')}. ${textoJean}` : base }
  }
  if (!textoJean) return { ok: false, mensagem: 'Escolha uma das opções ou escreva a resposta.' }
  return { ok: true, texto: textoJean }
}

export async function responder(raiz: string, slug: string, pedido: unknown, checar: ChecarSessao, lancar?: Lancar): Promise<Resultado> {
  if (!pedido || typeof pedido !== 'object') return recusa(400, 'pedido-invalido', 'Pedido inválido.')
  const p = pedido as Record<string, unknown>
  const d = detalhe(raiz, slug)
  if (!d) return recusa(404, 'atividade-inexistente', 'Atividade não encontrada.')
  // O slug vai junto: com executor a resposta é DESTA atividade (`at-<slug>.resposta.json`), nunca a de outra do mesmo projeto.
  return responderPergunta(raiz, d.resumo.apelido, d.pergunta, p, checar, lancar, d.resumo.slug)
}

/**
 * A pergunta de um projeto feita antes de existir atividade (no onboarding, a
 * Arquiteta pergunta antes de conseguir abrir a atividade). Mesmo arquivo e
 * mesmas regras da resposta numa atividade.
 */
export async function responderNoProjeto(raiz: string, apelido: string, pedido: unknown, checar: ChecarSessao, lancar?: Lancar): Promise<Resultado> {
  if (!pedido || typeof pedido !== 'object') return recusa(400, 'pedido-invalido', 'Pedido inválido.')
  return responderPergunta(raiz, apelido, lerPergunta(raiz, apelido), pedido as Record<string, unknown>, checar, lancar)
}

/** O quanto do fim do jsonl da sessão se lê para achar o evento do prazo: o evento é de poucos minutos atrás, e o jsonl chega a dezenas de MB. */
const CAUDA_DO_JSONL = 512 * 1024

/**
 * 14/12: o cartão de uma `perguntar_ao_jean` com recomendação que o PRAZO fechou (a ponte apaga o `.pergunta.json` e emite `resposta` com
 * `respondidoPor: "prazo"`). Lê só a cauda do jsonl da sessão, sem parsear o histórico inteiro; erro de leitura = `false`, e a recusa segue a de sempre.
 */
export function fechadaPorPrazo(raiz: string, apelido: string, perguntaId: string, slug?: string): boolean {
  try {
    const fd = openSync(join(caminhos(raiz).sessoes, `${chaveDaSessao(raiz, apelido, slug)}.jsonl`), 'r')
    try {
      const tamanho = fstatSync(fd).size
      const inicio = Math.max(0, tamanho - CAUDA_DO_JSONL)
      const buf = Buffer.alloc(tamanho - inicio)
      readSync(fd, buf, 0, buf.length, inicio)
      const linhas = buf.toString('utf8').split('\n')
      for (let i = linhas.length - 1; i >= 0; i--) {
        const l = linhas[i]!
        if (!l.includes('"resposta"') || !l.includes(perguntaId)) continue
        try {
          const e = JSON.parse(l.replace(/\0/g, '')) as { event?: unknown; id?: unknown; respondidoPor?: unknown }
          // O ÚLTIMO evento `resposta` daquele id é o que vale.
          if (e.event === 'resposta' && String(e.id) === perguntaId) return e.respondidoPor === 'prazo'
        } catch {
          // linha cortada pela leitura da cauda: segue procurando
        }
      }
    } finally {
      closeSync(fd)
    }
  } catch {
    // sem jsonl legível: a recusa de sempre
  }
  return false
}

const RECUSA_DO_PRAZO = 'O prazo venceu e a Arquiteta seguiu a recomendação, então este cartão já fechou. Para mudar, mande um recado à atividade ou devolva o merge.'

async function responderPergunta(raiz: string, apelido: string, pergunta: Pergunta | null, p: Record<string, unknown>, checar: ChecarSessao, lancar?: Lancar, slug?: string): Promise<Resultado> {
  if (!pergunta && typeof p.perguntaId === 'string' && fechadaPorPrazo(raiz, apelido, p.perguntaId, slug)) return recusa(409, 'fechada-por-prazo', RECUSA_DO_PRAZO)
  if (!pergunta) return recusa(409, 'sem-pergunta', 'A Arquiteta não está esperando resposta nesta atividade. Talvez ela já tenha recebido a resposta por outro caminho.')
  if (typeof p.perguntaId === 'string' && p.perguntaId !== pergunta.id && fechadaPorPrazo(raiz, apelido, p.perguntaId, slug)) return recusa(409, 'fechada-por-prazo', RECUSA_DO_PRAZO)
  if (typeof p.perguntaId !== 'string' || p.perguntaId !== pergunta.id)
    return recusa(409, 'pergunta-mudou', 'Esta pergunta já não é a que está aberta. A tela vai se atualizar com a pergunta atual.')

  // O ok da SPEC, o do plano e o do merge na base respondem igual: aprovar ou devolver.
  const gate = ehGate(pergunta.tipo)
  const alvo = alvoDoGate(pergunta.tipo)
  if ((p.tipo === 'gate') !== gate) return recusa(400, 'tipo-errado', gate ? `Esta pergunta é o ok ${alvo === 'spec' ? 'da SPEC' : `do ${alvo}`}.` : 'Esta pergunta não é um pedido de ok.')

  let gravado: Gravado
  if (gate) {
    const v = textoDoGate(p.decisao, p.comentario, alvo)
    if (!v.ok) return recusa(400, 'resposta-invalida', v.mensagem)
    // Item 15: as perguntas da PO que foram junto na SPEC. Conferidas contra a pergunta aberta, não contra o que a tela diz.
    const r = validarRespostasDaSpec(specDe(pergunta.spec)?.perguntas ?? [], p.respostas)
    if (!r.ok) return recusa(400, 'resposta-invalida', r.mensagem)
    gravado = { id: pergunta.id, texto: v.texto, aprovado: v.aprovado, ...(r.respostas ? { respostas: r.respostas } : {}) }
  } else {
    const v = textoDaPergunta(pergunta.opcoes, p.opcao, p.texto)
    if (!v.ok) return recusa(400, 'resposta-invalida', v.mensagem)
    gravado = { id: pergunta.id, texto: v.texto }
  }

  const sessoes = caminhos(raiz).sessoes
  const arquivo = join(sessoes, `${chaveDaSessao(raiz, apelido, slug)}.resposta.json`)
  if (existsSync(arquivo)) return recusa(409, 'resposta-pendente', 'Já há uma resposta esperando a Arquiteta ler. Espere alguns segundos.')
  if (!(await checar(apelido, slug))) {
    if (!lancar) return recusa(409, 'sessao-parada', 'A sessão da Arquiteta não está de pé, então ninguém leria esta resposta.')
    // O app v1 relançava a sessão com a resposta; a web só recusava, e o Jean (que usa só a web desde 17/10)
    // ficava sem saída — a 1ª atividade de correção da REIN parou assim em 23/10.
    try {
      await relancarComResposta(raiz, apelido, pergunta, gravado, lancar, slug)
    } catch (err) {
      return recusa(409, 'sessao-parada', `A sessão da Arquiteta não está de pé, e não consegui relançá-la com a resposta: ${String((err as Error)?.message ?? err).slice(0, 200)}`)
    }
    return { ok: true, arquivo: '', gravado, relancada: true }
  }

  gravarResposta(arquivo, gravado)
  return { ok: true, arquivo, gravado }
}

/** Escrita atômica do `.resposta.json`: a ponte reage ao arquivo aparecer e não pode ler pela metade. A Conversa (E2) grava igual, com o prefixo `cp-`. */
export function gravarResposta(arquivo: string, gravado: Gravado): void {
  const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, JSON.stringify(gravado) + '\n', 'utf8')
  renameSync(temporario, arquivo)
}

/**
 * A sessão que perguntou caiu: relança a Arquiteta retomando a mesma conversa, com a resposta do Jean no pedido
 * (`respostaPrevia`, que a ponte entrega na primeira pergunta do mesmo tipo) — o mesmo caminho do app v1
 * (`trabalho.ts`) e do vigia da VPS. A pergunta e as sobras da sessão anterior saem, para o vigia não achar que
 * alguém ainda espera o Jean.
 */
export async function relancarComResposta(raiz: string, apelido: string, pergunta: Pergunta, gravado: { texto: string; aprovado?: boolean }, lancar: Lancar, slug?: string): Promise<void> {
  const gate = pergunta.tipo === 'gate-spec' || pergunta.tipo === 'gate-plano' || pergunta.tipo === 'gate-merge' || pergunta.tipo === 'gate-conclusao'
  const texto =
    'O Jean respondeu o que você tinha perguntado — mas a sessão que perguntou não estava mais de pé, então você está sendo relançada com a resposta em mãos.\n\n' +
    `Sua pergunta era:\n\n${pergunta.texto}\n\nA resposta dele:\n\n${gravado.texto}\n\n` +
    (gate
      ? `Isso era um pedido de ok, e ele ${gravado.aprovado ? 'APROVOU' : 'NÃO aprovou'}. Refaça a mesma chamada: a resposta já está carregada e volta na hora, sem perguntar de novo.\n\n`
      : 'Retome de onde parou levando isso em conta.\n\n') +
    'Sua memória é a pasta da atividade: releia o que está lá antes de agir.'
  await relancarComPedido(raiz, apelido, texto, { tipo: pergunta.tipo, texto: gravado.texto, aprovado: gravado.aprovado === true }, lancar, slug)
}

/**
 * A sessão parada e um recado do Jean (item "recado com botão", 2026-10-25): o recado é lido pela ponte no retorno de
 * uma ferramenta, e sem sessão não há retorno de ferramenta nenhum. Relança a Arquiteta com o recado como o pedido,
 * pelo mesmo caminho da resposta — só que sem `respostaPrevia`, porque aqui não há pergunta aberta para responder.
 */
export async function relancarComRecado(raiz: string, apelido: string, recado: string, lancar: Lancar, slug?: string): Promise<void> {
  const texto =
    'O Jean mandou um recado para esta atividade — mas a sessão que a conduzia não estava mais de pé, então você está sendo relançada com o recado em mãos.\n\n' +
    `O recado dele:\n\n${recado}\n\n` +
    'Retome de onde parou levando isso em conta.\n\n' +
    'Sua memória é a pasta da atividade: releia o que está lá antes de agir.'
  await relancarComPedido(raiz, apelido, texto, null, lancar, slug)
}

/** O que as duas relançadas têm em comum: o pedido novo sobre o anterior, a limpeza das sobras e o `lancar`. */
async function relancarComPedido(raiz: string, apelido: string, texto: string, respostaPrevia: { tipo: string; texto: string; aprovado: boolean } | null, lancar: Lancar, slug?: string): Promise<void> {
  const chave = chaveDaSessao(raiz, apelido, slug)
  const arq = (sufixo: string) => join(caminhos(raiz).sessoes, `${chave}${sufixo}`)
  const anterior = JSON.parse(readFileSync(arq('.pedido.json'), 'utf8')) as Record<string, unknown>
  if (!anterior.projeto) throw new Error('o pedido anterior não diz onde o projeto mora')
  // Sem resposta nova, a `respostaPrevia` de uma relançada antiga não pode voltar: a ponte a entregaria na 1ª pergunta.
  const { respostaPrevia: _velha, ...resto } = anterior
  const pedido = {
    ...resto,
    pedidoBase64: Buffer.from(texto, 'utf8').toString('base64'),
    ...(respostaPrevia ? { respostaPrevia } : {})
  }
  const temporario = `${arq('.pedido.json')}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, `${JSON.stringify(pedido)}\n`, 'utf8')
  renameSync(temporario, arq('.pedido.json'))
  for (const s of ['.pergunta.json', '.resposta.json', '.interromper', '.recado.json', '.jsonl.visto']) rmSync(arq(s), { force: true })
  const { sessao, modelo } = ultimaSessao(arq('.jsonl'))
  // Antes do ok do plano a condução é Opus; o modelo pós-gate de uma atividade anterior faria a SPEC desta nascer em
  // Sonnet (aconteceu na relançada do vigia, 23/10). Depois do gate, o modelo em que a sessão estava.
  // Com a atividade em mãos (a chave dela), o estado é o DELA: `find` só pelo apelido pegaria a primeira do projeto, que em paralelo é outra.
  // Sem executor segue como sempre (uma só por projeto).
  const daAtividade = !!slug && chave === `at-${slug}`
  // A pista `vps` de um projeto com executor tem chave `arq-` mas continua sendo UMA atividade entre as da instância (que têm o mesmo apelido):
  // achar o estado só pelo apelido pegaria a de outra pista. Sem executor `pistaEfetiva` é null e segue como sempre.
  const naVps = !!slug && pistaEfetiva(raiz, apelido, slug) === 'vps'
  const estado = listar(raiz).emCurso.find((a) => (daAtividade || naVps ? a.slug === slug : a.apelido === apelido))?.estado
  await lancar(chave, antesDoGate(estado) ? MODELO_ARQUITETA : modelo || MODELO_ARQUITETA, sessao, { apelido, ...(daAtividade ? { slug } : {}), ...(naVps ? { pista: 'vps' as const } : {}) })
}

/**
 * O estado em que a condução ainda é a do Opus: tudo o que vem ANTES do ok do plano. G.29: `plano` (a Arquiteta
 * escrevendo o plano depois da SPEC aprovada) entra aqui; `executando` (techlead, Sonnet), `qa` (Sonnet) e
 * `revisao`/`aguardando-merge` (fechamento, em que o vigia retoma na sessão em que estava) não. Sem atividade
 * ativa no projeto (`undefined`) também é antes: é um pedido novo.
 */
export function antesDoGate(estado: string | undefined): boolean {
  return !estado || ['spec', 'plano', 'aguardando-ok', 'registrada', 'recebida'].includes(estado)
}

/** A última sessão do jsonl (id e modelo), para retomar a conversa — o mesmo critério do vigia da VPS. */
function ultimaSessao(jsonl: string): { sessao: string; modelo: string } {
  let linhas: string[]
  try {
    linhas = readFileSync(jsonl, 'utf8').split('\n')
  } catch {
    return { sessao: '', modelo: '' }
  }
  for (let i = linhas.length - 1; i >= 0; i--) {
    // 25/10, sobras: tira os bytes nulos que a queda da VPS deixa antes do evento (ver `parsearLinha`).
    const linha = (linhas[i] ?? '').replace(/\0/g, '')
    if (!linha.includes('"sessao"')) continue
    try {
      const e = JSON.parse(linha) as { event?: string; sessionId?: unknown; modelo?: unknown }
      if (e.event === 'sessao' && e.sessionId) return { sessao: String(e.sessionId), modelo: String(e.modelo ?? '') }
    } catch {
      // linha cortada: segue procurando
    }
  }
  return { sessao: '', modelo: '' }
}
