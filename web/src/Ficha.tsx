// A ficha de uma atividade, no desenho de progresso de voo: fases prontas,
// título, quando e quanto. A que pede o Jean sai da fila (deslocada); a que
// roda fica clara. O nome de View Transition liga a ficha à ficha grande da
// atividade aberta, então abrir uma atividade faz a ficha crescer até o topo.

import type { Resumo } from '../../compartilhado/tipos.ts'
import { SeloEncerrada } from './Encerrada.tsx'
import { data, relativo, usd } from './formatos.ts'
import { SeloTeste } from './Teste.tsx'

// "Pede você" é a pergunta aberta, não o estado: depois de uma devolução a atividade fica em `aguardando-ok`
// enquanto a Arquiteta refaz o plano, e aí não há nada para o Jean responder (2026-10-24).
export const pede = (a: Resumo) => a.local === 'atividades' && a.perguntaAberta !== null

export function Ficha({ a, agora, aoAbrir }: { a: Resumo; agora: number; aoAbrir: (slug: string) => void }) {
  const dispensadas = a.fases.dispensadas ?? 0
  // 16/11: as dispensadas não foram entregues: a conta diz quantas ficaram sem rodar, e o título do indicador também.
  const frase = `${a.fases.ok} de ${a.fases.total} fases prontas${dispensadas ? `, ${dispensadas} ${dispensadas === 1 ? 'dispensada' : 'dispensadas'}` : ''}`
  const fixos = Array.from({ length: a.fases.total }, (_, i) => (i < a.fases.ok ? 'ok' : i < a.fases.ok + a.fases.emCurso ? 'curso' : ''))
  return (
    <button className={`ficha${pede(a) ? ' espera' : ''}`} data-estado={a.estado} onClick={() => aoAbrir(a.slug)} style={{ viewTransitionName: `f-${a.slug}` }}>
      <span className="ind" title={frase}>
        {a.fases.ok}/{a.fases.total}
        <small>{dispensadas ? `${dispensadas} disp.` : 'fases'}</small>
      </span>
      <span className="nome">
        <strong>{a.titulo}</strong>
        {/* G30: a rodada de teste se reconhece na lista sem abrir a atividade. */}
        {a.teste && <SeloTeste teste={a.teste} />}
        {a.encerradaSemCodigo && <SeloEncerrada />}
        <span className="fixos" aria-label={frase}>
          {fixos.map((c, i) => (
            <i key={i} className={c} />
          ))}
        </span>
      </span>
      <span className="num">
        <b>{a.local === 'backlog' ? data(a.concluidaEm) : relativo(a.criadaEm, agora)}</b>
        {a.custo.aoVivo ? '≈ ' : ''}{usd(a.custo.totalUsd)}
      </span>
    </button>
  )
}

/**
 * A mesma atividade numa LINHA (30/10, pedido do Jean): as listas de registradas e concluídas da Visão geral da REIN
 * passaram de 30 e 89 cartões — o cartão é para o que anda ou pede; o que só está na fila ou já fechou cabe numa linha,
 * com as mesmas cores por estado e o mesmo clique.
 */
export function FichaCompacta({ a, agora, aoAbrir }: { a: Resumo; agora: number; aoAbrir: (slug: string) => void }) {
  return (
    <button className="ficha ficha-linha" data-estado={a.estado} onClick={() => aoAbrir(a.slug)} style={{ viewTransitionName: `f-${a.slug}` }}>
      <span className="ind" title={`${a.fases.ok} de ${a.fases.total} fases prontas${a.fases.dispensadas ? `, ${a.fases.dispensadas} dispensadas` : ''}`}>
        {a.fases.ok}/{a.fases.total}
      </span>
      <span className="nome">
        <strong>{a.titulo}</strong>
        {a.teste && <SeloTeste teste={a.teste} />}
        {a.encerradaSemCodigo && <SeloEncerrada />}
      </span>
      <span className="num">
        <b>{a.local === 'backlog' ? data(a.concluidaEm) : relativo(a.criadaEm, agora)}</b>
        <span>{a.custo.aoVivo ? '≈ ' : ''}{usd(a.custo.totalUsd)}</span>
      </span>
    </button>
  )
}
