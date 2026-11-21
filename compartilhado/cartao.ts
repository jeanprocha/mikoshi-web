// 02/11 (lote do acompanhamento e dos cartões): o cartão aberto da atividade descrito por quem NÃO está na dock — o aviso do
// acompanhamento (que diz à Conversa quais botões existem) e o botão de ação no chat (que responde o cartão pelo mesmo caminho da
// dock). Um lugar só, puro, para os dois dizerem a mesma coisa: os rótulos exatos, o que cada um grava e quando confirmar.
//
// O caso de 02/11 que motivou: a Conversa recomendou "colar no cartão" um texto num cartão que só tinha botões, não sabia que
// "Aprovar" com comentário é um ok, e um "Aprovar" com "Ajuste antes do merge: …" fez o merge de verdade.

import { naturezaDoPedido } from './pedido.ts'
import { LIMITE_RESPOSTA_DA_SPEC, specDe } from './spec.ts'
import { opcoesDe } from './opcoes.ts'
import { rotulosDoGate } from './gate.ts'
import { alvoDoGate, type AlvoDoGate, ehGate, type Pergunta } from './tipos.ts'

/** O corpo que a dock manda a `POST /api/atividades/<slug>/responder` (o mesmo `CorpoResposta` da web). */
export type CorpoDoCartao =
  | { tipo: 'gate'; perguntaId: string; decisao: 'aprovar' | 'reprovar'; comentario: string; respostas?: Record<string, string> }
  | { tipo: 'pergunta'; perguntaId: string; opcao: string; texto: string }

export type BotaoDoCartao = { rotulo: string; /** Devolver sem dizer o que mudar é recusado pelo servidor. */ exigeComentario: boolean }

/** Os rótulos que o marcador e o aviso usam nos oks: os mesmos para SPEC, plano, merge e conclusão. */
export const APROVAR = 'Aprovar'
export const DEVOLVER = 'Devolver com comentário'

const fundidaDe = (p: Pergunta) => alvoDoGate(p.tipo) === 'plano' && !!p.spec

/** Os botões do cartão, com os rótulos exatos: num ok, Aprovar e Devolver com comentário; numa pergunta, as opções dela. */
export function botoesDoCartao(p: Pergunta): BotaoDoCartao[] {
  if (ehGate(p.tipo)) return [{ rotulo: APROVAR, exigeComentario: false }, { rotulo: DEVOLVER, exigeComentario: true }]
  return opcoesDe(p.opcoes).map((o) => ({ rotulo: o.rotulo, exigeComentario: false }))
}

/**
 * O botão pelo rótulo. Nos oks também vale o rótulo que a dock mostra ("Fazer o merge", "Aprovar plano", "Aprovar SPEC e
 * plano"…): a Conversa pode ter lido o cartão na tela. Rótulo que o cartão não tem é `null` (no chat: sem botão).
 */
export function botaoPorRotulo(p: Pergunta, rotulo: string): BotaoDoCartao | null {
  const r = rotulo.trim()
  const botoes = botoesDoCartao(p)
  const exato = botoes.find((b) => b.rotulo === r)
  if (exato) return exato
  if (ehGate(p.tipo) && r === rotulosDoGate({ alvo: alvoDoGate(p.tipo), fundida: fundidaDe(p), comTexto: false }).aprovar) return botoes[0]!
  return null
}

/** O corpo que o clique grava — o mesmo que a dock gravaria com aquele botão e aquele comentário. `null`: rótulo que o cartão não tem. */
export function corpoDoBotao(p: Pergunta, rotulo: string, comentario = '', doMarcador?: Record<string, string>): CorpoDoCartao | null {
  const b = botaoPorRotulo(p, rotulo)
  if (!b) return null
  const texto = comentario.trim()
  if (ehGate(p.tipo)) {
    const respostas = Object.fromEntries(respostasDoBotao(p, doMarcador).map((r) => [r.id, r.resposta]))
    return { tipo: 'gate', perguntaId: p.id, decisao: b.rotulo === APROVAR ? 'aprovar' : 'reprovar', comentario: texto, ...(Object.keys(respostas).length ? { respostas } : {}) }
  }
  return { tipo: 'pergunta', perguntaId: p.id, opcao: b.rotulo, texto }
}

/**
 * 12/11 (pedido do Jean): as perguntas da PO que o botão do chat responde junto, como a dock. A dock abre com a recomendada de cada
 * uma já marcada e manda o que estiver marcado; o botão faz igual — a resposta que o marcador dá (`"respostas": {"<id>": "<opção>"}`)
 * ou, sem ela, a recomendada. Id que o cartão não tem fica de fora; pergunta sem resposta e sem recomendada também (a PO decide).
 * No mesmo dia o chat recomendou "marque 'Só se for de outro ano'" e o botão mandava só o comentário.
 */
export function respostasDoBotao(p: Pergunta, doMarcador: Record<string, string> = {}): { id: string; pergunta: string; resposta: string }[] {
  const perguntas = specDe(p.spec)?.perguntas ?? []
  const saida: { id: string; pergunta: string; resposta: string }[] = []
  for (const q of perguntas) {
    const dada = typeof doMarcador[q.id] === 'string' ? doMarcador[q.id]!.trim().slice(0, LIMITE_RESPOSTA_DA_SPEC) : ''
    const resposta = dada || q.recomendacao || ''
    if (resposta) saida.push({ id: q.id, pergunta: q.texto, resposta })
  }
  return saida
}

/** A mesma régua de `comentarioPedeMudanca` (mikoshi, `src/main/arquiteta.ts`), que recusa o merge do outro lado. */
const COMENTARIO_PEDE_MUDANCA = /\b(?:ajust\w*|corrij\w*|corrig\w*|troqu\w*|refa[cç]\w*|remov\w*|tir[ea]\b|apague|falta\w*|devolv\w*|n[aã]o\s+(?:fa[cç]a|mergei?e|aprove))\b|antes\s+do\s+merge/i

const ATO_DO_APROVAR: Record<AlvoDoGate, string> ={ spec: 'aprova a SPEC', plano: 'segue o plano', merge: 'faz o merge', conclusao: 'conclui a atividade' }

/**
 * Item 1: aprovar um ok com comentário preenchido pede confirmação — o comentário vai só como observação, e quem pede mudança
 * devolve. `null` sem comentário ou fora de um ok.
 */
export function confirmacaoDoAprovar(p: Pergunta, comentario: string): string | null {
  if (!ehGate(p.tipo) || !comentario.trim()) return null
  // 04/11: a trava quase pegou o próprio Jean no merge da atividade do serviço. A tela avisa antes de ele clicar e a Arquiteta voltar sem merge.
  if (p.tipo === 'gate-merge' && COMENTARIO_PEDE_MUDANCA.test(comentario)) {
    return 'Este comentário parece pedir mudança: a Arquiteta não faz o merge com ele, e a atividade volta para ela. Para fazer o merge, tire o pedido do comentário. Para pedir a mudança, use Devolver.'
  }
  const ato = fundidaDe(p) ? 'aprova a SPEC e segue o plano' : ATO_DO_APROVAR[alvoDoGate(p.tipo)]
  return `Você escreveu um comentário. Aprovar ${ato} agora. ${DESTINO_DO_COMENTARIO[fundidaDe(p) ? 'spec' : alvoDoGate(p.tipo)]}`
}

/**
 * 06/11 (atividade teste, item 5): o que acontece DE VERDADE com o comentário do "Aprovar" em cada ok (a ponte: `aprovarSpec`,
 * `aprovarPlano` e o merge). O aviso antigo dizia "vai só como observação", e na ponte o da SPEC ia à Arquiteta para o plano.
 */
export const DESTINO_DO_COMENTARIO: Record<AlvoDoGate, string> = {
  spec: 'O comentário fica escrito na SPEC (seção "Decisões do Jean no ok") e a Arquiteta o cumpre no plano. Se ele muda o que a SPEC pede, use Devolver: a PO reescreve e você vê a SPEC nova.',
  plano: 'O comentário fica escrito no plano (seção "Decisões do Jean no ok") e a Arquiteta o recebe antes da execução. Se ele muda as fases, use Devolver.',
  merge: 'O comentário vai à Arquiteta como nota; o merge não espera por ele. Se ele pede mudança, use Devolver.',
  conclusao: 'O comentário vai à Arquiteta como nota; a conclusão não espera por ele. Se ele pede mudança, use Devolver.'
}

/**
 * Item 6: o que o botão do chat pergunta antes de gravar. Ok com comentário: a confirmação do item 1. Merge e plano sem
 * comentário: a pergunta curta do ato ("Fazer o merge agora?"). O resto vai direto.
 */
export function confirmacaoDoChat(p: Pergunta, rotulo: string, comentario = ''): string | null {
  const b = botaoPorRotulo(p, rotulo)
  if (!b || !ehGate(p.tipo) || b.rotulo !== APROVAR) return null
  const doComentario = confirmacaoDoAprovar(p, comentario)
  if (doComentario) return doComentario
  if (p.tipo === 'gate-merge') return 'Fazer o merge agora?'
  if (p.tipo === 'gate-plano') return fundidaDe(p) ? 'Aprovar a SPEC e seguir o plano agora?' : 'Seguir o plano agora?'
  return null
}

/**
 * Item 2: o cartão aberto como o aviso do acompanhamento o descreve à Conversa — id, tipo, natureza, os botões exatos e o
 * texto livre — para ela recomendar um clique que existe e, se quiser, montar o marcador `acao`.
 */
export function descricaoDoCartao(p: Pergunta): string {
  const { rotulo } = naturezaDoPedido(p)
  const botoes = botoesDoCartao(p)
  const lista = botoes.length ? botoes.map((b) => `"${b.rotulo}"`).join(' | ') : 'nenhum (só texto livre)'
  // 06/11 (item 5): as perguntas da PO têm opções próprias no cartão; a resposta vai nelas, não no comentário.
  const perguntas = perguntasDoCartao(p)
  const daPo = perguntas.length ? ` · o cartão tem ${perguntas.length} ${perguntas.length === 1 ? 'pergunta' : 'perguntas'} com opções próprias (${perguntas.map((q) => `${q.id}: ${q.opcoes.map((o) => `"${o}"`).join(' ou ')}`).join('; ')}) — a resposta do Jean vai NELAS, marcando a opção, não no comentário; no marcador \`acao\`, mande-as em "respostas": {"<id>": "<opção exata>"}, e a que ficar de fora vai com a recomendada dela, como na dock` : ''
  const livre = ehGate(p.tipo)
    ? `comentário opcional no "${APROVAR}" (o ok VALE — ${p.tipo === 'gate-merge' ? 'o merge é feito' : 'a atividade segue'}; ${DESTINO_DO_COMENTARIO[fundidaDe(p) ? 'spec' : alvoDoGate(p.tipo)].split('.')[0]!.replace(/^O comentário/, 'o comentário')}), obrigatório no "${DEVOLVER}" (é o que manda refazer)${daPo}`
    : botoes.length
      ? 'texto livre aceito: complementa a opção escolhida, ou vai sozinho no lugar dela'
      : 'texto livre: é a resposta'
  return `Cartão aberto: id \`${p.id}\` · tipo ${p.tipo} · ${rotulo} · botões: ${lista} · ${livre}.`
}

// ------------------------------------------------------------------ o marcador `acao` e a seção da ação recomendada (chat)

/** Item 6: o que a Conversa pede para virar botão — `{"cartao": id, "resposta": rótulo exato, "comentario"?}` num bloco ```acao. */
export type AcaoDoChat = { cartao: string; resposta: string; comentario: string; /** 12/11: as respostas às perguntas da PO, `{ id: opção }`. */ respostas?: Record<string, string> }

// O JSON vem na linha de baixo da abertura, ou na MESMA linha, depois de um espaço: 07/11 (6.3 da REIN) o chat em Sonnet copiou
// ao pé da letra o exemplo de uma linha da regra dele, ```acao {"cartao":…}```, e o bloco virou um código vazio em vez de botão.
const BLOCO_ACAO = /```acao(?:[^\S\n]+|[^\S\n]*\n)([\s\S]*?)\n?```[^\S\n]*\n?/g

/**
 * Tira os blocos ```acao da fala (a tela não mostra o JSON cru) e devolve os válidos. Bloco que não é o JSON esperado some e não vira
 * botão. 12/11 (pedido do Jean): o comentário que o botão leva fica à vista no lugar do bloco, como bloco de código — o chat pôs a
 * "Mensagem pronta" só dentro do marcador, e a seção aparecia vazia: o Jean não via o que o Aprovar ia mandar. Mas quando o chat
 * já escreveu o mesmo texto fora do marcador, o bloco não se repete — no mesmo dia a "Mensagem pronta" apareceu duas vezes.
 */
export function separarAcoes(texto: string): { texto: string; acoes: AcaoDoChat[] } {
  const acoes: AcaoDoChat[] = []
  const semMarcador = normalizar(texto.replace(BLOCO_ACAO, ''))
  const limpo = texto.replace(BLOCO_ACAO, (_, corpo: string) => {
    try {
      const j = JSON.parse(corpo) as Record<string, unknown>
      if (typeof j.cartao === 'string' && j.cartao.trim() && typeof j.resposta === 'string' && j.resposta.trim()) {
        const comentario = typeof j.comentario === 'string' ? j.comentario.trim() : ''
        const respostas: Record<string, string> = {}
        if (j.respostas && typeof j.respostas === 'object' && !Array.isArray(j.respostas))
          for (const [id, v] of Object.entries(j.respostas as Record<string, unknown>)) if (typeof v === 'string' && v.trim()) respostas[id.trim()] = v.trim()
        acoes.push({ cartao: j.cartao.trim(), resposta: j.resposta.trim(), comentario, ...(Object.keys(respostas).length ? { respostas } : {}) })
        if (comentario && !semMarcador.includes(normalizar(comentario))) {
          const cerca = comentario.includes('```') ? '~~~~' : '```'
          return `\n${cerca}\n${comentario}\n${cerca}\n`
        }
      }
    } catch {
      // JSON torto: sem botão
    }
    return ''
  })
  return { texto: acoes.length || limpo !== texto ? limpo.replace(/\n{3,}/g, '\n\n').trim() : texto, acoes }
}

// ------------------------------------------------------------------ o bloco `task` (chat): entregar uma task à Arquiteta

/** O que o chat pede para virar botão: `{"projeto": apelido, "id": id da task, "acao": "entregar"}` num bloco ```task. */
export type TaskDoChat = { projeto: string; id: string; acao: 'entregar' }

// Mesmo formato do bloco `acao` (JSON na linha de baixo ou na mesma linha da abertura). Exige espaço depois de "task", então
// "```tasks" ou "```taskfoo" não casam.
const BLOCO_TASK = /```task(?:[^\S\n]+|[^\S\n]*\n)([\s\S]*?)\n?```[^\S\n]*\n?/g
// As mesmas regras da rota (servidor): o texto do chat é dado, e daqui ele vira endereço de escrita — só passa o que casa.
const APELIDO_DA_TASK = /^[a-z0-9][a-z0-9-]{0,39}$/
const ID_DA_TASK = /^(?:[TP][1-9]\d{0,4}|[1-9]\d{2,8})(?:\.[1-9]\d{0,2})?$/

/**
 * Tira da fala os blocos ```task VÁLIDOS e os devolve na ordem. Bloco inválido (JSON torto, apelido ou id fora da regra, `acao` que
 * não seja exatamente "entregar") fica no texto como está — a tela o mostra como código, como qualquer bloco desconhecido; campo a
 * mais é tolerado e descartado. Não age: quem entrega é o clique do dono no botão.
 */
export function separarBlocosDeTask(texto: string): { texto: string; tasks: TaskDoChat[] } {
  const tasks: TaskDoChat[] = []
  const limpo = texto.replace(BLOCO_TASK, (inteiro: string, corpo: string) => {
    try {
      const j = JSON.parse(corpo) as Record<string, unknown>
      if (j && typeof j === 'object' && typeof j.projeto === 'string' && APELIDO_DA_TASK.test(j.projeto) && typeof j.id === 'string' && ID_DA_TASK.test(j.id) && j.acao === 'entregar') {
        tasks.push({ projeto: j.projeto, id: j.id, acao: 'entregar' })
        return ''
      }
    } catch {
      // JSON torto: fica como texto
    }
    return inteiro
  })
  return { texto: tasks.length ? limpo.replace(/\n{3,}/g, '\n\n').trim() : texto, tasks }
}

/** Para comparar o comentário com o resto da fala: quebras, espaços repetidos e a crase dos blocos não contam. */
const normalizar = (s: string) => s.replace(/[`~]/g, '').replace(/\s+/g, ' ').trim()

/**
 * 12/11 (pedido do Jean): o "Por quê" da recomendação nasce recolhido, como o "Como conferi". Devolve o texto sem a seção e o corpo
 * dela (vazio quando não há).
 */
export function separarPorQue(texto: string): { principal: string; porque: string } {
  // Sem `\b`: depois do "ê" ele não vale (o "ê" não é letra para a regex).
  const m = /^#{1,3}\s*Por\s+qu[eê](?![\wÀ-ÿ]).*$/im.exec(texto)
  if (!m) return { principal: texto, porque: '' }
  const resto = texto.slice(m.index + m[0].length)
  const fim = /\n#{1,3}\s/.exec(resto)
  const porque = (fim ? resto.slice(0, fim.index) : resto).trim()
  const depois = fim ? resto.slice(fim.index).trim() : ''
  return { principal: `${texto.slice(0, m.index).trim()}${depois ? `\n\n${depois}` : ''}`, porque }
}

/**
 * Item 5: a seção "Ação recomendada" da resposta — o título `## Ação recomendada` (o formato combinado) ou o parágrafo que
 * começa com **Ação recomendada** — até o próximo título `## ` ou o fim. `null` quando a fala não tem a seção.
 */
/**
 * 06/11 (pedido do Jean, S6 de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md): a resposta do chat termina na evidência técnica,
 * `## Como conferi` — a tela a mostra recolhida. Devolve o texto sem ela e a evidência (vazia quando não há a seção).
 */
export function separarComoConferi(texto: string): { principal: string; conferi: string } {
  const m = /^#{1,3}\s*Como conferi\b.*$/im.exec(texto)
  if (!m) return { principal: texto, conferi: '' }
  const resto = texto.slice(m.index + m[0].length)
  const fim = /\n#{1,3}\s/.exec(resto)
  const conferi = (fim ? resto.slice(0, fim.index) : resto).trim()
  const depois = fim ? resto.slice(fim.index).trim() : ''
  return { principal: `${texto.slice(0, m.index).trim()}${depois ? `\n\n${depois}` : ''}`, conferi }
}

export function secaoDaAcao(texto: string): { antes: string; acao: string; depois: string } | null {
  const m = /^(?:#{1,3}\s*Ação recomendada\b.*|\*\*Ação recomendada\b.*)$/im.exec(texto)
  if (!m) return null
  const resto = texto.slice(m.index)
  const fim = /\n#{1,3}\s/.exec(resto.slice(m[0].length))
  const corte = fim ? m[0].length + fim.index : resto.length
  return { antes: texto.slice(0, m.index).trim(), acao: resto.slice(0, corte).trim(), depois: resto.slice(corte).trim() }
}

/** As perguntas da PO que vieram no cartão da SPEC (id e os rótulos das opções), para a Conversa recomendar a opção certa. */
function perguntasDoCartao(p: Pergunta): { id: string; opcoes: string[] }[] {
  const s = specDe(p.spec)
  return (s?.perguntas ?? []).map((q) => ({ id: q.id, opcoes: q.opcoes.map((o) => o.rotulo) }))
}
