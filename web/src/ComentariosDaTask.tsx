// 22/11/2026: os comentários da task, com cada rodada de perguntas da PO aberta pergunta por pergunta. Antes a pergunta e a resposta
// eram dois blocos de texto corrido, um depois do outro, e o dono tinha de casar "1." com "1." de cabeça (pedido do Jean: "tratar
// cada pergunta individualmente"). Agora a rodada é uma tabela de três colunas: o número, a pergunta com as opções que a PO deu
// (a escolhida invertida) e a resposta. O comentário comum segue como era, e a ordem continua a do relógio.

import { useMemo } from 'react'
import { comentariosEmRodadas } from '../../compartilhado/comentarios-da-task.ts'
import type { EventoDaTask } from '../../compartilhado/tipos.ts'
import { dataHora, quem } from './Tasks.tsx'

export function ComentariosDaTask(p: { comentarios: EventoDaTask[] }) {
  const itens = useMemo(() => comentariosEmRodadas(p.comentarios), [p.comentarios])
  return (
    <ol className="task-comentarios">
      {itens.map((x, i) =>
        x.tipo === 'comentario' ? (
          <li key={`${x.c.em}-${i}`} className="task-comentario">
            <span className="task-quem">
              {quem(x.c.por)} · {dataHora(x.c.em)}
            </span>
            <p className="task-texto">{x.c.texto}</p>
          </li>
        ) : (
          <li key={`${x.perguntou.em}-${i}`} className="task-rodada" data-respondida={x.respondeu ? '' : undefined}>
            {/* As duas etiquetas ficam sobre as colunas que nomeiam: quem perguntou sobre as perguntas, quem respondeu sobre as respostas. */}
            <div className="task-rodada-cab">
              <span className="task-quem">PO perguntou · {dataHora(x.perguntou.em)}</span>
              <span className="task-quem">{x.respondeu ? `${quem(x.respondeu.por)} respondeu · ${dataHora(x.respondeu.em)}` : 'sem resposta registrada aqui'}</span>
            </div>
            <ol className="task-rodada-perguntas">
              {x.perguntas.map((q) => (
                <li key={q.n}>
                  <span className="task-rodada-n" aria-hidden="true">
                    {q.n}
                  </span>
                  <div className="task-rodada-pergunta">
                    <p>{q.texto}</p>
                    {q.opcoes.length > 0 && (
                      <ul className="task-rodada-opcoes" aria-label="Opções que a PO deu">
                        {q.opcoes.map((o) => (
                          <li key={o} data-escolhida={o === q.resposta ? '' : undefined}>
                            {o}
                            {o === q.recomendacao && <span className="rec">recomendada</span>}
                            {o === q.resposta && <span className="so-leitor"> (escolhida)</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                    {q.opcoes.length === 0 && q.recomendacao && <p className="task-rodada-rec">A PO recomendou: {q.recomendacao}</p>}
                  </div>
                  {x.respondeu && (
                    <div className={`task-rodada-resposta${q.resposta ? '' : ' vazia'}`}>
                      <span className="task-rodada-rotulo">Resposta</span>
                      <p>{q.resposta ?? 'Sem resposta: ficou a cargo da PO.'}</p>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </li>
        )
      )}
    </ol>
  )
}
