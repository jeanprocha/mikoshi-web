// Os rótulos dos dois botões do ok (SPEC, plano, merge, conclusão).
//
// O caso de 23-24/10: com texto no campo, o Jean clicava em "Devolver com comentário" achando que era "mandar
// com o comentário" — e cada vez custou um ciclo da Arquiteta refazendo o que ele só queria ressalvar. Com texto,
// o botão principal passa a dizer o que faz de verdade (aprova E leva o texto) e o outro diz que a Arquiteta vai
// refazer. Sem texto, os rótulos de sempre: aprovar é um clique, devolver pede o que mudar.

import type { AlvoDoGate } from './tipos.ts'

export type RotulosDoGate = {
  aprovar: string
  /** Explica o botão ao passar o mouse; vazio quando o rótulo já diz tudo. */
  dicaAprovar?: string
  devolver: string
  dicaDevolver?: string
}

export function rotulosDoGate({ alvo, fundida, comTexto }: { alvo: AlvoDoGate; fundida: boolean; comTexto: boolean }): RotulosDoGate {
  if (comTexto) {
    return {
      // Merge e conclusão não se desfazem: o rótulo continua dizendo o ato, e só ganha o comentário.
      aprovar: alvo === 'merge' ? 'Fazer o merge com este comentário' : alvo === 'conclusao' ? 'Concluir com este comentário' : 'Aprovar com este comentário',
      dicaAprovar: 'Aprova e leva o seu comentário para a Arquiteta',
      devolver: 'Devolver para refazer',
      dicaDevolver: 'Não aprova: a Arquiteta refaz levando o seu comentário em conta'
    }
  }
  return {
    aprovar: alvo === 'merge' ? 'Fazer o merge' : alvo === 'conclusao' ? 'Concluir' : alvo === 'spec' ? 'Aprovar SPEC' : fundida ? 'Aprovar SPEC e plano' : 'Aprovar plano',
    devolver: 'Devolver com comentário',
    dicaDevolver: 'Escreva o que mudar para poder devolver'
  }
}
