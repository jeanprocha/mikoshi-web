// O aviso de "este texto repete a sua última resposta" no cartão de ok (SPEC, plano, merge, conclusão).
//
// O caso de 21/10: o Jean colou de novo, no ok do plano, o mesmo texto da resposta anterior, e isso virou uma devolução:
// uma volta inteira da Arquiteta a mais. O cartão não deixa de mandar — o texto pode ser de propósito —, mas pede
// confirmação antes quando o campo é igual (ou quase) à última resposta dada naquela atividade.
//
// Sem dependência de Node nem de DOM: roda na tela e nos testes.

import type { Linha } from './linhas.ts'

/** O texto que o servidor grava quando o Jean aprova sem comentário (servidor/respostas.ts#textoDoGate): não é palavra dele. */
const APROVADO_PELA_TELA = 'Aprovado pela tela.'

/** Abaixo disto o texto é curto demais para a repetição significar algo ("ok", "segue"). */
const MINIMO = 12
/** Quanto das palavras pode mudar para ainda contar como "quase igual". */
const TOLERANCIA = 0.1
/** Poucas palavras mudam muito com uma só troca: o "quase" só vale a partir daqui. */
const MINIMO_DE_PALAVRAS = 5

/** Minúsculas, sem acento, sem pontuação e com os espaços (e quebras de linha) juntos: o que sobra é o conteúdo. */
export function normalizar(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Distância de edição entre duas listas de palavras. */
function distancia(a: string[], b: string[]): number {
  let antes = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const atual = [i]
    for (let j = 1; j <= b.length; j++) atual[j] = Math.min(antes[j]! + 1, atual[j - 1]! + 1, antes[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    antes = atual
  }
  return antes[b.length]!
}

/** `igual`: o mesmo texto (fora espaços, maiúsculas, acento e pontuação). `parecida`: até 10% das palavras diferentes. */
export function repeteAResposta(novo: string, anterior: string | null | undefined): 'igual' | 'parecida' | null {
  if (!anterior) return null
  const a = normalizar(novo)
  const b = normalizar(anterior)
  if (a.length < MINIMO || b.length < MINIMO) return null
  if (a === b) return 'igual'
  const pa = a.split(' ')
  const pb = b.split(' ')
  if (Math.min(pa.length, pb.length) < MINIMO_DE_PALAVRAS) return null
  return distancia(pa, pb) / Math.max(pa.length, pb.length) <= TOLERANCIA ? 'parecida' : null
}

export type RespostaAnterior = { texto: string; em?: string }

/**
 * A última resposta do Jean nesta atividade, do histórico (a uma pergunta ou a um ok). Se ela foi o "Aprovado pela tela."
 * que o servidor põe sozinho, ele não escreveu nada e não há o que repetir.
 */
export function ultimaRespostaDoJean(linhas: readonly Linha[]): RespostaAnterior | null {
  for (let i = linhas.length - 1; i >= 0; i--) {
    const l = linhas[i]!
    if (l.tipo !== 'gate' && l.tipo !== 'resposta') continue
    // O dublê da rodada de teste não é o Jean: o texto dele não é "a sua última resposta" para repetir. O prazo (14/12) também não: foi a Arquiteta
    // seguindo a recomendação, e o texto é o aviso da ponte, não palavra dele.
    if (l.respondidoPor === 'duble' || l.respondidoPor === 'chat' || l.respondidoPor === 'prazo') continue
    const texto = l.texto.trim()
    // A última é que vale: se ela foi só o "Aprovado pela tela.", não há texto dele para repetir (e uma mais velha não é a anterior).
    if (!texto || texto === APROVADO_PELA_TELA) return null
    return { texto, ...(l.em ? { em: l.em } : {}) }
  }
  return null
}
