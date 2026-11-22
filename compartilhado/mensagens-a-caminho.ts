// 22/11/2026 (o Jean: "ao digitar demora aparecer o texto que enviei"): a mensagem que ele acabou de enviar e que ainda não está no
// transcrito. A web só põe a linha na FILA (`entrada.jsonl`); quem escreve a fala no transcrito é a ponte, quando o Claude a lê, e
// com um turno em curso isso só acontece no fim dele. Nesse meio tempo a caixa esvaziava e nada aparecia. Agora a tela mostra a
// mensagem no fim do chat assim que o servidor a aceita, marcada como a caminho, e a troca pela fala de verdade quando ela chega.
//
// Como se sabe que chegou: o servidor devolve o `em` que gravou na fila, e a ponte grava a fala com esse mesmo `em`. A fila é lida em
// ordem, então uma fala do Jean com `em` igual ou maior diz que a mensagem já passou. O aviso do acompanhamento também sai como fala
// do Jean, mas a hora dele não é a da fila (o anotado nasce de um evento da ponte): não conta.

import type { Linha } from './linhas.ts'

export type MensagemACaminho = {
  /** A hora que o servidor gravou na fila; é a mesma da fala quando ela chega ao transcrito. */
  em: string
  texto: string
  /** Quantos anexos foram junto. */
  anexos: number
}

/** A lista vazia é sempre a mesma: quem recebe a lista compara por identidade para não desenhar de novo. */
export const NADA_A_CAMINHO: readonly MensagemACaminho[] = Object.freeze([])

/** A hora da última mensagem que o Jean escreveu e que já está no transcrito; `null` sem nenhuma. */
function ultimaEscritaPeloJean(linhas: readonly Linha[]): string | null {
  for (let i = linhas.length - 1; i >= 0; i--) {
    const l = linhas[i]!
    if (l.tipo === 'fala' && l.ator === 'jean' && !l.aviso && l.em) return l.em
  }
  return null
}

/**
 * Das enviadas, as que ainda não estão no transcrito. Devolve a MESMA lista quando nada mudou, e `NADA_A_CAMINHO` quando não
 * sobra nenhuma.
 */
export function mensagensACaminho(enviadas: readonly MensagemACaminho[], linhas: readonly Linha[]): readonly MensagemACaminho[] {
  if (enviadas.length === 0) return NADA_A_CAMINHO
  const ultima = ultimaEscritaPeloJean(linhas)
  if (ultima === null) return enviadas
  const faltam = enviadas.filter((e) => e.em > ultima)
  return faltam.length === enviadas.length ? enviadas : faltam.length > 0 ? faltam : NADA_A_CAMINHO
}
