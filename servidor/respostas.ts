// Uma das duas escritas da plataforma na VPS (a outra, abrir atividade, mora em
// projetos.ts): a resposta do Jean para a Arquiteta,
// no mesmo arquivo e no mesmo formato que o app da v1 grava
// (`mikoshi/src/main/trabalho.ts#responderArquiteta`):
//
//   ~/mikoshi-ponte/sessoes/arq-<apelido>.resposta.json   →   {"id","texto","aprovado"}\n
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
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { opcoesDe } from '../compartilhado/opcoes.ts'
import { type AlvoDoGate, alvoDoGate, ehGate, type Pergunta } from '../compartilhado/tipos.ts'
import { detalhe, lerPergunta } from './atividades.ts'
import { caminhos } from './config.ts'

export const LIMITE_TEXTO = 4000

export type PedidoResposta =
  | { tipo: 'gate'; perguntaId: string; decisao: 'aprovar' | 'reprovar'; comentario?: string }
  | { tipo: 'pergunta'; perguntaId: string; opcao?: string; texto?: string }

export type Recusa = { status: 400 | 404 | 409; codigo: string; mensagem: string }
export type Resultado = { ok: true; arquivo: string; gravado: { id: string; texto: string; aprovado?: boolean } } | ({ ok: false } & Recusa)

/** Pergunta se a sessão tmux da Arquiteta daquele projeto está de pé. */
export type ChecarSessao = (apelido: string) => Promise<boolean>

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

/** `textoFinalDaRespostaPergunta` da v1. */
export function textoDaPergunta(opcoesCruas: unknown, opcao: unknown, livre: unknown): { ok: true; texto: string } | { ok: false; mensagem: string } {
  if (livre !== undefined && (typeof livre !== 'string' || livre.length > LIMITE_TEXTO)) return { ok: false, mensagem: `A resposta vai até ${LIMITE_TEXTO} caracteres.` }
  const textoJean = (livre ?? '').trim()
  if (opcao !== undefined && opcao !== null && opcao !== '') {
    if (typeof opcao !== 'string') return { ok: false, mensagem: 'Opção inválida.' }
    const escolhida = opcoesDe(opcoesCruas).find((o) => o.rotulo === opcao)
    if (!escolhida) return { ok: false, mensagem: `"${opcao}" não é uma das opções desta pergunta.` }
    const base = escolhida.porque ? `${escolhida.rotulo} — ${escolhida.porque}` : escolhida.rotulo
    // Diferença deliberada da v1: o porquê costuma terminar em ponto, e a v1
    // emendava "segue.. e avise". Tira a pontuação final antes de emendar.
    return { ok: true, texto: textoJean ? `${base.replace(/[.!?…]+$/, '')}. ${textoJean}` : base }
  }
  if (!textoJean) return { ok: false, mensagem: 'Escolha uma das opções ou escreva a resposta.' }
  return { ok: true, texto: textoJean }
}

export async function responder(raiz: string, slug: string, pedido: unknown, checar: ChecarSessao): Promise<Resultado> {
  if (!pedido || typeof pedido !== 'object') return recusa(400, 'pedido-invalido', 'Pedido inválido.')
  const p = pedido as Record<string, unknown>
  const d = detalhe(raiz, slug)
  if (!d) return recusa(404, 'atividade-inexistente', 'Atividade não encontrada.')
  return responderPergunta(raiz, d.resumo.apelido, d.pergunta, p, checar)
}

/**
 * A pergunta de um projeto feita antes de existir atividade (no onboarding, a
 * Arquiteta pergunta antes de conseguir abrir a atividade). Mesmo arquivo e
 * mesmas regras da resposta numa atividade.
 */
export async function responderNoProjeto(raiz: string, apelido: string, pedido: unknown, checar: ChecarSessao): Promise<Resultado> {
  if (!pedido || typeof pedido !== 'object') return recusa(400, 'pedido-invalido', 'Pedido inválido.')
  return responderPergunta(raiz, apelido, lerPergunta(raiz, apelido), pedido as Record<string, unknown>, checar)
}

async function responderPergunta(raiz: string, apelido: string, pergunta: Pergunta | null, p: Record<string, unknown>, checar: ChecarSessao): Promise<Resultado> {
  if (!pergunta) return recusa(409, 'sem-pergunta', 'A Arquiteta não está esperando resposta nesta atividade. Talvez ela já tenha recebido a resposta por outro caminho.')
  if (typeof p.perguntaId !== 'string' || p.perguntaId !== pergunta.id)
    return recusa(409, 'pergunta-mudou', 'Esta pergunta já não é a que está aberta. A tela vai se atualizar com a pergunta atual.')

  // O ok da SPEC, o do plano e o do merge na base respondem igual: aprovar ou devolver.
  const gate = ehGate(pergunta.tipo)
  const alvo = alvoDoGate(pergunta.tipo)
  if ((p.tipo === 'gate') !== gate) return recusa(400, 'tipo-errado', gate ? `Esta pergunta é o ok ${alvo === 'spec' ? 'da SPEC' : `do ${alvo}`}.` : 'Esta pergunta não é um pedido de ok.')

  let gravado: { id: string; texto: string; aprovado?: boolean }
  if (gate) {
    const v = textoDoGate(p.decisao, p.comentario, alvo)
    if (!v.ok) return recusa(400, 'resposta-invalida', v.mensagem)
    gravado = { id: pergunta.id, texto: v.texto, aprovado: v.aprovado }
  } else {
    const v = textoDaPergunta(pergunta.opcoes, p.opcao, p.texto)
    if (!v.ok) return recusa(400, 'resposta-invalida', v.mensagem)
    gravado = { id: pergunta.id, texto: v.texto }
  }

  const sessoes = caminhos(raiz).sessoes
  const arquivo = join(sessoes, `arq-${apelido}.resposta.json`)
  if (existsSync(arquivo)) return recusa(409, 'resposta-pendente', 'Já há uma resposta esperando a Arquiteta ler. Espere alguns segundos.')
  if (!(await checar(apelido)))
    return recusa(409, 'sessao-parada', 'A sessão da Arquiteta não está de pé, então ninguém leria esta resposta. Responda pelo app da Mikoshi, que relança a sessão com a resposta.')

  // Escrita atômica: a ponte reage ao arquivo aparecer e não pode ler pela metade.
  const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
  writeFileSync(temporario, JSON.stringify(gravado) + '\n', 'utf8')
  renameSync(temporario, arquivo)
  return { ok: true, arquivo, gravado }
}
