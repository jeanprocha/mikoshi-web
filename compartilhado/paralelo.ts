// "Posso abrir mais uma atividade neste projeto?" para a tela. Sem `paralelo` no resumo (projeto sem executor) a Arquiteta é uma só por
// projeto e a resposta é a de sempre: só abre com ela livre. Com `paralelo` (marco 2) a Arquiteta de cada atividade é outra, então estar
// "trabalhando" ou "esperando você" não impede nada: só o teto. O servidor confere de novo e recusa (409); isto só evita o clique perdido.

import type { ResumoProjeto } from './tipos.ts'

export type VagaDoProjeto = {
  /** Não dá para abrir outra agora. */
  ocupada: boolean
  /** Só com `paralelo` e o teto atingido: o que dizer ao Jean (sem o nome do projeto, que a tela põe do jeito dela). */
  teto: { de: 'projeto' | 'executor'; vivas: number; limite: number } | null
}

export function vagaDoProjeto(p: Pick<ResumoProjeto, 'arquiteta' | 'paralelo'> | null | undefined): VagaDoProjeto {
  if (!p) return { ocupada: false, teto: null }
  const par = p.paralelo
  if (!par) return { ocupada: p.arquiteta !== 'livre', teto: null }
  if (par.vivas >= par.teto) return { ocupada: true, teto: { de: 'projeto', vivas: par.vivas, limite: par.teto } }
  if (par.tetoTotal !== null && par.total >= par.tetoTotal) return { ocupada: true, teto: { de: 'executor', vivas: par.total, limite: par.tetoTotal } }
  return { ocupada: false, teto: null }
}

/** A frase do teto atingido, para as duas telas e para o botão da registrada. */
export function frasesDoTeto(t: NonNullable<VagaDoProjeto['teto']>, nomeDoProjeto: string): string {
  const vivas = `${t.vivas} ${t.vivas === 1 ? 'atividade viva' : 'atividades vivas'}`
  return t.de === 'projeto'
    ? `${nomeDoProjeto} já tem ${vivas} e o teto é ${t.limite} por projeto. Espere uma terminar para abrir outra.`
    : `O executor de ${nomeDoProjeto} já tem ${vivas} (somando os projetos dele) e o teto é ${t.limite}. Espere uma terminar para abrir outra.`
}
