// A frequência: o histórico da atividade, sempre em ordem de hora, com três
// pistas finas marcando quem fala (quadrado cheio, vazado, losango). Rola
// sozinha para o fim quando chega linha nova e o Jean já estava no fim; linha
// que chegou ao vivo ganha um destaque único.

import { useEffect, useLayoutEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ehMecanica, emOrdem, type Linha } from '../../compartilhado/linhas.ts'
import { ATOR, COM_ARTIGO, dur, hora, modeloCurto, plural, usd } from './formatos.ts'

const md = (t: string) => <Markdown remarkPlugins={[remarkGfm]}>{t}</Markdown>

export function Frequencia(props: { linhas: readonly Linha[]; fase: number | null; desdeVivo: number; perguntaAberta: string | null; estado: string; detalhes: boolean; alertaDeCadeia?: string }) {
  const caixa = useRef<HTMLDivElement>(null)
  const noFim = useRef(true)
  // Os marcos sempre; o mecânico (ferramentas, narração do executor) só com "detalhes" ou olhando uma fase.
  const ls = emOrdem(props.linhas).filter((l) => (props.fase === null || l.fase === props.fase) && (props.detalhes || props.fase !== null || !ehMecanica(l)))

  useEffect(() => {
    const c = caixa.current
    if (!c) return
    const medir = () => (noFim.current = c.scrollHeight - c.scrollTop - c.clientHeight < 80)
    c.addEventListener('scroll', medir, { passive: true })
    return () => c.removeEventListener('scroll', medir)
  }, [])
  useLayoutEffect(() => {
    const c = caixa.current
    if (c && props.fase === null && noFim.current) c.scrollTop = c.scrollHeight
  }, [ls.length, props.fase])
  useLayoutEffect(() => {
    const c = caixa.current
    if (c && props.fase !== null) c.scrollTop = 0
  }, [props.fase])

  return (
    <div className="freq" ref={caixa}>
      {ls.length === 0 ? (
        <>
          <div className="vazio">
            <strong>{props.estado === 'registrada' ? 'Registrada, ainda sem rodar.' : 'Nada nesta frequência ainda.'}</strong>
            {props.estado === 'registrada'
              ? 'Ela nasceu de um achado de outra atividade e espera a vez.'
              : 'Quando a Arquiteta começar, cada passo aparece aqui.'}
          </div>
          {/* O mesmo aviso do Traço, aqui porque é nesta página que o Jean decide se vale assumir a atividade. */}
          {props.estado === 'registrada' && props.alertaDeCadeia && (
            <ul className="traco-alertas alerta-da-mesa" aria-label="Alertas">
              <li>{props.alertaDeCadeia}</li>
            </ul>
          )}
        </>
      ) : (
        <ol>
          {ls.map((l) => (
            <LinhaDaFrequencia key={l.id} l={l} nova={l.seq >= props.desdeVivo} perguntaAberta={props.perguntaAberta} />
          ))}
        </ol>
      )}
    </div>
  )
}

function Pista({ ator }: { ator: string }) {
  return (
    <span className="pistas" aria-hidden="true">
      <i className={ator} />
    </span>
  )
}

function LinhaDaFrequencia({ l, nova, perguntaAberta }: { l: Linha; nova: boolean; perguntaAberta: string | null }) {
  const h = <span className="h">{hora(l.em)}</span>
  const cls = `linha${nova ? ' chegou' : ''}`
  switch (l.tipo) {
    case 'fase-inicio':
      return (
        <li className={`separador${nova ? ' chegou' : ''}`}>
          Fase {l.fase} · {l.nome} {l.tentativa > 1 && <small>tentativa {l.tentativa}</small>}
          <small>{hora(l.em)}</small>
        </li>
      )
    case 'fala':
      return (
        <li className={cls}>
          {h}
          <Pista ator={l.ator} />
          <div className="c">
            <div className="quem">{ATOR[l.ator]}</div>
            <div className={`fala${l.marco ? ' marco' : ''}`}>{md(l.texto)}</div>
          </div>
        </li>
      )
    case 'ferramentas': {
      const ultimo = l.itens.at(-1)
      return (
        <li className={cls}>
          {h}
          <Pista ator={l.ator} />
          <div className="c">
            <details className="ferrs">
              <summary>
                {ATOR[l.ator]} · {plural(l.itens.length, 'passo', 'passos')}: <code className="alvo">{ultimo?.alvo || ultimo?.nome}</code>
              </summary>
              <ul>
                {l.itens.map((i, k) => (
                  <li key={k}>
                    <b>{i.nome}</b>
                    <span>{i.alvo}</span>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </li>
      )
    }
    case 'agente': {
      // G.29: a passagem de bola é marco, como o separador de fase: uma régua com a frase e a hora.
      const quem = COM_ARTIGO[l.papel]
      const Quem = quem.charAt(0).toUpperCase() + quem.slice(1)
      const frase = l.motivo === 'inicio' ? `${Quem} começou` : l.motivo === 'retomada' ? `${Quem} retomou a sessão` : `A bola passou para ${quem}`
      return (
        <li className={`separador agente${nova ? ' chegou' : ''}`}>
          <i className={`forma ${l.papel}`} aria-hidden="true" />
          {frase}
          {l.modelo && <small>({modeloCurto(l.modelo)})</small>}
          <small>{hora(l.em)}</small>
        </li>
      )
    }
    case 'fase-fim':
      return (
        <li className={cls}>
          {h}
          <Pista ator="executor" />
          <div className="c resultado">
            <span className={`sel ${l.codigo === 0 ? 'ok' : 'falhou'}`}>{l.codigo === 0 ? 'PASSOU' : l.codigo == null ? 'SEM TESTE' : 'FALHOU'}</span>
            <span>
              Teste da fase {l.fase}: <code>{l.comando ?? '—'}</code>
            </span>
            <span className="m">
              {dur(l.ms)} · {usd(l.custoUsd)}
            </span>
          </div>
        </li>
      )
    case 'gate':
      return (
        <li className={cls}>
          {h}
          <Pista ator="arquiteta" />
          <div className="c">
            <div className="quem">Jean</div>
            <div className="fala marco">
              {l.alvo === 'merge' ? (l.aprovado ? 'Merge autorizado' : 'Merge devolvido') : l.alvo === 'conclusao' ? (l.aprovado ? 'Conclusão autorizada' : 'Conclusão devolvida') : l.alvo === 'spec' ? (l.aprovado ? 'SPEC aprovada' : 'SPEC devolvida') : l.aprovado ? 'Plano aprovado' : 'Plano devolvido'}
              {l.previa ? ' antes de começar (/exec-plan)' : ''}.
            </div>
          </div>
        </li>
      )
    case 'pergunta':
      return (
        <li className={cls}>
          {h}
          <Pista ator={l.ator} />
          <div className="c pergunta-linha">
            <div className="quem">{ATOR[l.ator]} perguntou</div>
            <div className="fala">{md(l.texto)}</div>
            {perguntaAberta === l.perguntaId && <div className="aberta">aberta: responda na gaveta (Documentos)</div>}
          </div>
        </li>
      )
    case 'resposta':
      return (
        <li className={cls}>
          {h}
          <Pista ator="arquiteta" />
          <div className="c">
            <div className="quem">Jean respondeu</div>
            <div className="fala marco">{l.texto}</div>
          </div>
        </li>
      )
    case 'review':
      return (
        <li className={cls}>
          {h}
          <Pista ator="revisor" />
          <div className="c review-linha">
            {/* G.29 item 23: a síntese é o segundo review final sem releitura do diff — só a contagem do que ficou desde o anterior. */}
            <div className="quem">Revisor · {l.final ? (l.sintese ? 'review final · síntese, sem releitura' : 'review final') : 'review da fase'}</div>
            {l.achados && (
              <>
                <b>{l.achados.bloqueia}</b> bloqueia · <b>{l.achados.corrige}</b> corrige
                {l.achados.endurece !== null && (
                  <>
                    {' '}
                    · <b>{l.achados.endurece}</b> endurece
                  </>
                )}{' '}
                · <b>{l.achados.nit}</b> nit{' '}
              </>
            )}
            <span className="m">{dur(l.ms)}</span>
          </div>
        </li>
      )
    case 'mecanica':
      // G.29 bloco 1: o harness ou a ponte agindo (verificação do projeto, observação recusada): fica nos detalhes, em mono,
      // e a falha nova ganha a única marca vermelha da Frequência — é o que impede a fase de fechar.
      return (
        <li className={cls}>
          {h}
          <Pista ator={l.ator} />
          <div className="c mecanica" data-falha={l.falha || undefined}>
            <div className="quem">{ATOR[l.ator]}</div>
            <code>{l.texto}</code>
          </div>
        </li>
      )
    case 'conclusao':
      return (
        <li className={cls}>
          {h}
          <Pista ator="arquiteta" />
          <div className="c">
            <div className="boletim">
              {md(l.texto)}
              {l.custo && (
                <p>
                  <code>
                    fases {usd(l.custo.fases)} · condução {usd(l.custo.conducao)} · total {usd(l.custo.total)}
                  </code>
                </p>
              )}
              {/* G.29: o que o fechamento deixou para depois (o detalhe está na ficha e em Pendências, na gaveta). */}
              {l.pendencias !== null && (
                <p>
                  <code>{l.pendencias === 0 ? 'nenhuma pendência registrada' : plural(l.pendencias, 'pendência registrada', 'pendências registradas')}</code>
                </p>
              )}
            </div>
          </div>
        </li>
      )
  }
}
