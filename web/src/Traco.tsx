// O traço da atividade, dentro da gaveta de documentos: cada ação em ordem —
// quem agiu, por quê, quanto tempo levou, com qual modelo e quanto custou — e,
// em cima, os totais por quem e por modelo (servidor: GET /api/atividades/:slug/traco,
// montado por compartilhado/traco.ts).

import { useEffect, useState } from 'react'
import type { Passo, SomaPorChave, Traco as DadosDoTraco } from '../../compartilhado/traco.ts'

// G.29: o ator do passo é o papel (po, techlead, qa…); "Por quem" é, portanto, a soma por papel. `dev` é o executor.
const ATOR: Record<string, string> = { arquiteta: 'Arquiteta', executor: 'Executor', dev: 'Executor', revisor: 'Revisor', observador: 'Observador', jean: 'Você', po: 'PO', techlead: 'Techlead', qa: 'QA' }

const usd = (v: number | null) => (v === null ? '—' : v < 0.01 && v > 0 ? '< US$ 0,01' : `US$ ${v.toFixed(2).replace('.', ',')}`)
function duracao(ms: number | null): string {
  if (ms === null) return '—'
  if (ms < 1000) return `${ms} ms`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}
const hora = (em: string | null) => (em ? new Date(em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '')
const modeloCurto = (m: string | null) => (m ? m.replace(/^claude-/, '') : '—')

function Somas({ titulo, somas, nome }: { titulo: string; somas: SomaPorChave; nome: (k: string) => string }) {
  const linhas = Object.entries(somas).sort((a, b) => b[1].custoUsd - a[1].custoUsd)
  if (!linhas.length) return null
  return (
    <table className="traco-somas">
      <caption>{titulo}</caption>
      <thead>
        <tr>
          <th scope="col">Quem</th>
          <th scope="col">Passos</th>
          <th scope="col">Tempo</th>
          <th scope="col">Custo estimado</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map(([k, s]) => (
          <tr key={k}>
            <th scope="row">{nome(k)}</th>
            <td>{s.passos}</td>
            <td>{duracao(s.ms)}</td>
            <td>{usd(s.custoUsd)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Linha({ p }: { p: Passo }) {
  return (
    <tr className={`traco-passo tipo-${p.tipo}`}>
      <td className="hora">{hora(p.em)}</td>
      <td className="ator">{ATOR[p.ator] ?? p.ator}</td>
      <td className="acao">
        <strong>{p.acao}</strong>
        {p.fase !== null && <span className="fase">fase {p.fase}</span>}
        {p.porque && <span className="porque">{p.porque}</span>}
      </td>
      <td className="num">{duracao(p.ms)}</td>
      <td className="modelo">{modeloCurto(p.modelo)}</td>
      <td className="num">{usd(p.custoUsd)}</td>
    </tr>
  )
}

export function Traco({ slug }: { slug: string }) {
  const [t, setT] = useState<(DadosDoTraco & { vivo: boolean }) | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    let timer: ReturnType<typeof setTimeout> | null = null
    // Atividade em curso: o traço se atualiza sozinho a cada 30 s, para os alertas acenderem na hora.
    const buscar = () =>
      fetch(`/api/atividades/${slug}/traco`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d) => {
          if (!vivo) return
          setT(d)
          if (d.vivo) timer = setTimeout(buscar, 30_000)
        })
        .catch(() => vivo && setErro('Não consegui montar o traço desta atividade.'))
    buscar()
    return () => {
      vivo = false
      if (timer) clearTimeout(timer)
    }
  }, [slug])

  if (erro) return <p className="vazio-indice">{erro}</p>
  if (!t) return <p className="vazio-indice">Montando o traço…</p>
  const total = t.totais.inicio && t.totais.fim ? Date.parse(t.totais.fim) - Date.parse(t.totais.inicio) : null
  return (
    <div className="traco">
      <div className="traco-resumo">
        <div>
          <span>Custo real</span>
          <strong>{usd(t.totais.custoRealUsd)}</strong>
          <small>o que a API cobrou (turnos e fases)</small>
        </div>
        <div>
          <span>Custo estimado</span>
          <strong>{usd(t.totais.custoEstimadoUsd)}</strong>
          <small>soma das chamadas, pela tabela de preço</small>
        </div>
        <div>
          <span>Duração</span>
          <strong>{duracao(total)}</strong>
          <small>esperando você: {duracao(t.totais.esperaDoJeanMs)}</small>
        </div>
        <div>
          <span>Passos</span>
          <strong>{t.passos.length}</strong>
          <small>{t.vivo ? 'atividade em curso: atualiza a cada 30 s' : 'atividade arquivada'}</small>
        </div>
      </div>
      {t.alertas?.length > 0 && (
        <ul className="traco-alertas" aria-label="Alertas">
          {t.alertas.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
      {t.resumo && (t.resumo.porFase.length > 0 || t.resumo.fasesDoPlano !== null) && (
        <table className="traco-somas">
          <caption>
            Por fase{t.resumo.fasesDoPlano !== null ? ` · plano com ${t.resumo.fasesDoPlano}, ${t.resumo.fasesAcrescentadas} acrescentada(s)` : ''} · reviews: {t.resumo.reviews.final} final, {t.resumo.reviews.fase} de fase
          </caption>
          <thead>
            <tr>
              <th scope="col">Fase</th>
              <th scope="col">Tentativas</th>
              <th scope="col">Tempo de executor</th>
              <th scope="col">Custo real</th>
            </tr>
          </thead>
          <tbody>
            {t.resumo.porFase.map((f) => (
              <tr key={f.fase}>
                <th scope="row">{f.fase}</th>
                <td>{f.tentativas}</td>
                <td>{duracao(f.ms)}</td>
                <td>{usd(f.custoUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="traco-somas-par">
        <Somas titulo="Por quem" somas={t.totais.porAtor} nome={(k) => ATOR[k] ?? k} />
        <Somas titulo="Por modelo" somas={t.totais.porModelo} nome={modeloCurto} />
      </div>
      {t.passos.length === 0 ? (
        <p className="vazio-indice">Ainda não há passos registrados. Atividades anteriores a 22/10 têm só parte dos dados (sem o porquê, o modelo e o custo por passo).</p>
      ) : (
        <table className="traco-passos">
          <thead>
            <tr>
              <th scope="col">Hora</th>
              <th scope="col">Quem</th>
              <th scope="col">O quê e por quê</th>
              <th scope="col">Tempo</th>
              <th scope="col">Modelo</th>
              <th scope="col">Custo</th>
            </tr>
          </thead>
          <tbody>
            {t.passos.map((p) => (
              <Linha key={`${p.seq}-${p.tipo}-${p.acao}`} p={p} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
