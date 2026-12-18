// O recado do Jean para uma atividade em andamento, e o pedido de cancelamento, pela tela (2026-10-25).
//
// Até aqui o recado só existia como arquivo na VPS (`sessoes/arq-<apelido>.recado.json`, que o app da v1 gravava por
// ssh), e cancelar uma atividade em andamento exigia devolver um gate com o texto certo. Aqui a web grava o mesmo
// arquivo, no mesmo formato que a ponte lê:
//
//   ~/mikoshi-ponte/sessoes/<chave>.recado.json   →   {"texto","em"}\n
//
// A `<chave>` é a da sessão que lê: `at-<slug>` para a atividade de um projeto com executor, `arq-<apelido>` nos demais
// (`servidor/sessao-chave.ts`). Com executor, o recado de uma atividade nunca vai para a sessão de outra do mesmo projeto.
//
// A ponte (`ponte-arquiteta.mjs#recadoPendente`) o lê a cada retorno de ferramenta, usa `texto` e apaga o arquivo; a
// Arquiteta vê o texto anexado ao resultado da ferramenta ("Recado do Jean, chegado agora"). Não interrompe nada.
//
// Cancelar não tem caminho próprio: só a Arquiteta cancela (a plataforma não tem a sessão, e a atividade em andamento
// tem fase, branch e preview para fechar). O pedido vai como recado, com a frase que a manda chamar `cancelar_atividade`.
//
// Sem sessão de pé ninguém leria o arquivo: aí a Arquiteta é relançada com o recado como pedido, o mesmo mecanismo da
// resposta com a sessão parada (respostas.ts#relancarComRecado).

import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ESTADOS_ATIVOS, detalhe, lerPerguntaDaAtividade } from './atividades.ts'
import { caminhos } from './config.ts'
import { recusaDoExecutor } from './executor.ts'
import { type Lancar, lerProjetos } from './projetos.ts'
import { type ChecarSessao, LIMITE_TEXTO, relancarComRecado } from './respostas.ts'
import { chaveDaSessao, executorEfetivo } from './sessao-chave.ts'

export type ResultadoRecado =
  | { ok: true; entrega: 'gravado' | 'relancada'; /** A Arquiteta está esperando uma resposta do Jean: ela só lê o recado depois dela. */ esperaResposta: boolean; mensagem: string }
  | { ok: false; status: 400 | 404 | 409; codigo: string; mensagem: string }

const recusa = (status: 400 | 404 | 409, codigo: string, mensagem: string): ResultadoRecado => ({ ok: false, status, codigo, mensagem })

/** A frase do pedido de cancelamento: a que o Jean pediu em 25/10 para a Arquiteta chamar a ferramenta, e só ela. */
export const fraseDoCancelamento = (motivo: string) => `O Jean pediu para cancelar esta atividade: ${motivo}. Chame cancelar_atividade.`

/** O texto do campo: texto, sem passar do limite e sem ficar vazio. */
function textoValido(cru: unknown, oQue: string): { ok: true; texto: string } | { ok: false; mensagem: string } {
  if (typeof cru !== 'string') return { ok: false, mensagem: `Escreva ${oQue}.` }
  const texto = cru.trim()
  if (!texto) return { ok: false, mensagem: `Escreva ${oQue}.` }
  if (texto.length > LIMITE_TEXTO) return { ok: false, mensagem: `Vai até ${LIMITE_TEXTO} caracteres.` }
  return { ok: true, texto }
}

/** Recado livre: `{ texto }`. */
export function mandarRecado(raiz: string, slug: string, corpo: unknown, checar: ChecarSessao, lancar?: Lancar): Promise<ResultadoRecado> {
  const t = textoValido(corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).texto : undefined, 'o recado')
  if (!t.ok) return Promise.resolve(recusa(400, 'recado-invalido', t.mensagem))
  return entregar(raiz, slug, t.texto, 'recado', checar, lancar)
}

/** Pedido de cancelamento: `{ motivo }` obrigatório; vai pelo caminho do recado com a frase fixa. */
export function pedirCancelamento(raiz: string, slug: string, corpo: unknown, checar: ChecarSessao, lancar?: Lancar): Promise<ResultadoRecado> {
  const t = textoValido(corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).motivo : undefined, 'o motivo do cancelamento')
  if (!t.ok) return Promise.resolve(recusa(400, 'motivo-invalido', t.mensagem))
  // O motivo termina em ponto, ou não: a frase já fecha a sua própria.
  return entregar(raiz, slug, fraseDoCancelamento(t.texto.replace(/[.!?…]+$/, '')), 'pedido de cancelamento', checar, lancar)
}

/** `o_que`: como a tela chama o que foi mandado ("recado" ou "pedido de cancelamento"), para as mensagens. */
async function entregar(raiz: string, slug: string, texto: string, oQue: 'recado' | 'pedido de cancelamento', checar: ChecarSessao, lancar?: Lancar): Promise<ResultadoRecado> {
  const Recado = oQue === 'recado' ? 'Recado' : 'Pedido de cancelamento'
  const d = detalhe(raiz, slug)
  if (!d) return recusa(404, 'atividade-inexistente', 'Atividade não encontrada.')
  // Só atividade com sessão: a registrada não tem Arquiteta lendo, e a do backlog já acabou.
  if (d.resumo.local !== 'atividades' || !ESTADOS_ATIVOS.includes(d.resumo.estado))
    return recusa(409, 'atividade-parada', 'Só dá para mandar recado a uma atividade em andamento.')
  const apelido = d.resumo.apelido
  const sessoes = caminhos(raiz).sessoes
  const arquivo = join(sessoes, `${chaveDaSessao(raiz, apelido, slug)}.recado.json`)
  // Pergunta aberta = a Arquiteta parou esperando o Jean. Viva, ela lê o recado ao receber a resposta.
  const esperaResposta = lerPerguntaDaAtividade(raiz, apelido, slug) !== null

  if (await checar(apelido, slug)) {
    // A ponte guarda um recado só por vez (o arquivo é um): gravar por cima perderia o que ela ainda não leu.
    if (existsSync(arquivo)) return recusa(409, 'recado-pendente', 'Já há um recado esperando a Arquiteta ler. Espere ela ler o anterior (na próxima volta) para mandar outro.')
    // Escrita atômica, como a resposta: a ponte lê o arquivo inteiro ou nada (JSON pela metade ela deixa para a próxima).
    const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
    writeFileSync(temporario, JSON.stringify({ texto, em: new Date().toISOString() }) + '\n', 'utf8')
    renameSync(temporario, arquivo)
    return {
      ok: true,
      entrega: 'gravado',
      esperaResposta,
      mensagem: esperaResposta ? `${Recado} entregue. A Arquiteta está esperando uma resposta sua; ela o lê depois que você responder.` : `${Recado} entregue; ela lê na próxima volta (quando chamar a próxima ferramenta).`
    }
  }

  if (!lancar) return recusa(409, 'sessao-parada', `A sessão da Arquiteta não está de pé, então ninguém leria este ${oQue}.`)
  // Sessão parada com pergunta aberta: o caminho certo é a resposta, que já relança levando o texto dele. Relançar aqui
  // apagaria a pergunta sem o Jean tê-la respondido.
  if (esperaResposta) return recusa(409, 'sessao-parada-com-pergunta', 'A sessão da Arquiteta está parada e ela deixou uma pergunta aberta. Responda a pergunta (isso a relança, levando a sua resposta) e mande o ' + oQue + ' depois.')
  try {
    await relancarComRecado(raiz, apelido, texto, lancar, slug)
  } catch (err) {
    return recusa(409, 'sessao-parada', `A sessão da Arquiteta não está de pé, e não consegui relançá-la com o ${oQue}: ${String((err as Error)?.message ?? err).slice(0, 200)}`)
  }
  // Com o executor fora do ar o pedido de relançamento só ficou na fila: dizer "relancei" seria falso. Atividade da pista `vps` não passa
  // pelo executor (o tmux a subiu na hora), então o executor parado não diz nada sobre ela.
  const projeto = lerProjetos(raiz).find((p) => p.apelido === apelido)
  const executorParado = projeto && executorEfetivo(raiz, apelido, slug) !== null && recusaDoExecutor(raiz, projeto) !== null
  return {
    ok: true,
    entrega: 'relancada',
    esperaResposta: false,
    mensagem: executorParado ? `O executor "${projeto.executor}" está fora do ar: o ${oQue} ficou gravado e o relançamento na fila; a Arquiteta sobe quando ele voltar.` : `A sessão estava parada: relancei a Arquiteta com o ${oQue}.`
  }
}
