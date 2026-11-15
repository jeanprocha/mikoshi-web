// O ambiente da atividade na tela (desenho "Ambiente por atividade", etapa 1, 15/11): a plataforma sobe e reinicia o sistema da atividade
// sozinha, a cada fase de código ok e na entrega à QA. Aqui o Jean vê o estado (subindo, de pé, reiniciando, caiu) e o link, desde a primeira
// fase. Uma linha só, a mesma na mesa e no celular; sem o registro (ou sem como saber), não aparece.
import { vistaDoAmbiente } from '../../compartilhado/agentes.ts'
import type { PreviewAtivo } from '../../compartilhado/tipos.ts'
import { hora } from './formatos.ts'
import './ambiente.css'

/** Caminho relativo: o link vale pela origem que o Jean estiver usando, não pela que a ponte supôs (o mesmo cuidado do cartão do merge). */
export function caminhoDoAmbiente(url: string): string {
  try {
    const u = new URL(url, window.location.origin)
    return u.pathname.startsWith('/preview/') ? `${u.pathname}${u.search}` : url
  } catch {
    return url
  }
}

export function AmbienteDaAtividade({ preview, className }: { preview: PreviewAtivo | null | undefined; className?: string }) {
  const v = vistaDoAmbiente(preview)
  if (!v || !preview) return null
  const desde = v.em ? hora(v.em, false) : ''
  return (
    <p className={`ambiente ambiente--${v.tom}${className ? ` ${className}` : ''}`} data-estado={v.estado} role="status">
      <i className="ambiente__ponto" aria-hidden="true" />
      <b>{v.rotulo}</b>
      {desde && <span className="ambiente__hora">desde {desde}</span>}
      {v.estado === 'subindo' && <span className="ambiente__nota">a primeira fase de código ok põe o sistema no ar</span>}
      {v.estado === 'reiniciando' && <span className="ambiente__nota">sobre o código de agora</span>}
      {v.motivo && <span className="ambiente__nota">{v.motivo}</span>}
      {v.link && (
        <a className="ambiente__abrir" href={caminhoDoAmbiente(preview.entrada)} target="_blank" rel="noopener">
          Abrir
        </a>
      )}
    </p>
  )
}
