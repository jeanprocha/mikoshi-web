// A atividade que a triagem encerrou sem código (16/11, commit 299f211 da mikoshi): a marca curta (selo) e o detalhe (motivo e evidência).
// Serve à mesa e ao celular. Nem sucesso, nem erro: tinta e contorno do próprio selo, como o selo de teste.

import { type EncerradaSemCodigo, ROTULO_ENCERRADA } from '../../compartilhado/dispensa.ts'

export function SeloEncerrada({ className = '' }: { className?: string }) {
  return (
    <span className={`selo-encerrada ${className}`.trim()} title="A triagem encerrou a atividade: nenhum código foi escrito e não houve merge. Não é uma entrega.">
      {ROTULO_ENCERRADA}
    </span>
  )
}

/** O motivo e a evidência que a triagem gravou, e as fases que ela dispensou. Recolhido: a marca já diz o essencial. */
export function DetalheDaEncerrada({ e }: { e: EncerradaSemCodigo }) {
  return (
    <details className="encerrada-detalhe">
      <summary>Por que foi encerrada</summary>
      {e.motivo && <p>{e.motivo}</p>}
      {e.evidencia && (
        <p>
          <b>Evidência</b> {e.evidencia}
        </p>
      )}
      {e.fases.length > 0 && <p className="encerrada-fases">{`${e.fases.length === 1 ? 'Fase dispensada' : 'Fases dispensadas'}: ${e.fases.join(', ')}.`}</p>}
    </details>
  )
}
