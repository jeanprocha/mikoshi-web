// 03/11 (pedido do Jean): o anel do uso semanal do plano, ao lado do modelo no rodapé do chat — e, ao passar o mouse ou clicar,
// o cartão "Limites de uso do plano" igual ao do Claude Code: cada janela com o rótulo, quando reinicia, o percentual e a barra.
// Sem dado (fora da VPS, ou o SDK não respondeu), não aparece nada.

import { useEffect, useRef, useState } from 'react'
import { type JanelaDoPlano, reinicioCurto, rotuloDoPlano, type UsoDoPlano as Uso } from '../../compartilhado/usoDoPlano.ts'
import { haTempo } from './formatos.ts'

const RELER_MS = 60_000

function useUsoDoPlano(): Uso | null {
  const [uso, setUso] = useState<Uso | null>(null)
  useEffect(() => {
    let vivo = true
    const ler = () =>
      fetch('/api/uso-do-plano', { headers: { accept: 'application/json' } })
        .then((r) => (r.ok ? (r.json() as Promise<{ uso: Uso | null }>) : null))
        .then((d) => vivo && d && setUso(d.uso))
        .catch(() => {})
    void ler()
    const t = setInterval(ler, RELER_MS)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [])
  return uso
}

/** O anel: o percentual da janela principal num círculo de 18px, na cor da severidade. */
function Anel({ j }: { j: JanelaDoPlano }) {
  const r = 7
  const volta = 2 * Math.PI * r
  return (
    <svg className="uso-anel" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true" data-severidade={j.severidade}>
      <circle cx="9" cy="9" r={r} className="uso-anel-trilho" />
      <circle cx="9" cy="9" r={r} className="uso-anel-arco" strokeDasharray={`${(j.percent / 100) * volta} ${volta}`} transform="rotate(-90 9 9)" />
    </svg>
  )
}

export function UsoDoPlano({ agora, aoAbrir }: { agora: number; /** Quem precisa saber se o cartão está aberto (a caixa do celular não recolhe com ele aberto). */ aoAbrir?: (aberto: boolean) => void }) {
  const uso = useUsoDoPlano()
  const [aberto, setAberto] = useState(false)
  // Passar o mouse abre; o clique, em vez de fechar o que acabou de abrir, deixa o cartão fixo até o próximo clique.
  const fixo = useRef(false)
  const caixa = useRef<HTMLDivElement>(null)
  // Clique fora fecha o cartão aberto pelo clique (o do mouse por cima fecha sozinho ao sair).
  useEffect(() => {
    if (!aberto) return
    const fora = (e: PointerEvent) => {
      if (caixa.current?.contains(e.target as Node)) return
      fixo.current = false
      setAberto(false)
    }
    document.addEventListener('pointerdown', fora)
    return () => document.removeEventListener('pointerdown', fora)
  }, [aberto])
  useEffect(() => {
    aoAbrir?.(aberto)
  }, [aberto])
  if (!uso) return null
  const principal = uso.janelas[0]!
  const plano = rotuloDoPlano(uso.plano)
  return (
    <div className="uso-plano" ref={caixa} onMouseEnter={() => setAberto(true)} onMouseLeave={() => !fixo.current && setAberto(false)}>
      <button type="button" className="uso-botao" aria-expanded={aberto} aria-label={`Uso do plano: ${principal.rotulo}, ${Math.round(principal.percent)}%`} onClick={() => {
          const abrir = !aberto || !fixo.current
          fixo.current = abrir
          setAberto(abrir)
        }}>
        <Anel j={principal} />
      </button>
      {aberto && (
        <div className="uso-cartao" role="dialog" aria-label="Limites de uso do plano">
          <div className="uso-cab">Limites de uso do plano{plano ? ` · ${plano}` : ''}</div>
          <ul>
            {uso.janelas.map((j) => (
              <li key={j.rotulo} data-severidade={j.severidade}>
                <div className="uso-linha">
                  <span className="uso-rotulo">{j.rotulo}</span>
                  <span className="uso-reinicia">{reinicioCurto(j.reiniciaEm)}</span>
                  <b className="uso-pct">{Math.round(j.percent)}%</b>
                </div>
                <div className="uso-barra" aria-hidden="true">
                  <i style={{ width: `${j.percent}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <div className="uso-pe">atualizado {haTempo(uso.em, agora)}</div>
        </div>
      )}
    </div>
  )
}
