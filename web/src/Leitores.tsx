// 06/11 (pedido do Jean, S2/S4 de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md, repositório mikoshi): os leitores da gaveta que
// mostram primeiro o curto e deixam o inteiro a um clique — o Diário (os fatos da atividade no jeito dele), o Plano (um quadro
// de uma frase por fase, com o que mudou desde a aprovação) e o documento por seções (SPEC, Review: só as que ele lê).

import { useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { origemDaFase } from '../../compartilhado/agentes.ts'
import type { EntradaDoDiario } from '../../compartilhado/diario.ts'
import { contagemDeFases, detalheDaDispensa, estaDispensada } from '../../compartilhado/dispensa.ts'
import type { Fase } from '../../compartilhado/tipos.ts'
import { hora } from './formatos.ts'

const QUEM: Record<string, string> = { arquiteta: 'Arquiteta', po: 'PO', techlead: 'Techlead', qa: 'QA', executor: 'Dev', revisor: 'Revisor', jean: 'Você', claude: 'Chat', duble: 'Dublê', review: 'Review', triagem: 'Triagem', documentador: 'Documentação' }
export const quemDoDiario = (p: string | null) => (p ? (QUEM[p] ?? p) : 'Mikoshi')

/** O diário da atividade: os fatos de nível 1 (e os de 2, se ele quiser), do mais novo ao mais velho; cada um abre o texto. */
export function Diario({ entradas }: { entradas: readonly EntradaDoDiario[] }) {
  const [comResumo, setComResumo] = useState(true)
  const lista = useMemo(() => [...entradas].filter((e) => comResumo || e.nivel === 1).reverse(), [entradas, comResumo])
  return (
    <div className="diario">
      <div className="diario-cab">
        <p>O que aconteceu nesta atividade, do mais novo ao mais velho. Clique num fato para ver o texto inteiro.</p>
        <label>
          <input type="checkbox" checked={comResumo} onChange={(e) => setComResumo(e.target.checked)} /> mostrar também o resumo do caminho
        </label>
      </div>
      {lista.length === 0 ? (
        <p className="vazio-indice">O diário começa quando a atividade andar.</p>
      ) : (
        <ol className="diario-lista">
          {lista.map((e) => (
            <FatoDoDiario key={e.id} e={e} />
          ))}
        </ol>
      )}
    </div>
  )
}

export function FatoDoDiario({ e, semHora }: { e: EntradaDoDiario; semHora?: boolean }) {
  const [aberto, setAberto] = useState(false)
  const temTexto = !!e.texto && e.texto.trim() !== e.titulo.trim()
  const corpo = (
    <>
      {!semHora && <span className="dh">{hora(e.em)}</span>}
      <span className="dq">{quemDoDiario(e.papel)}</span>
      <span className="dt">{e.titulo}</span>
    </>
  )
  return (
    <li className="fato" data-nivel={e.nivel} data-fonte={e.fonte} data-aberto={aberto || undefined}>
      {temTexto ? (
        <button className="fato-alvo" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>
          {corpo}
        </button>
      ) : (
        <div className="fato-alvo fixo">{corpo}</div>
      )}
      {aberto && temTexto && (
        <div className="fato-texto doc">
          <Markdown remarkPlugins={[remarkGfm]}>{e.texto!}</Markdown>
        </div>
      )}
    </li>
  )
}

const ESTADO_DA_FASE: Record<string, string> = { ok: 'feita', 'em-curso': 'em curso', pendente: 'a fazer' }
const ORIGEM: Record<string, string> = { review: 'do review', qa: 'da QA', triagem: 'da triagem', techlead: 'do techlead' }

/** As seções `## ` de um markdown: o que vem antes da primeira e cada seção com o título. */
export function secoesDoMarkdown(texto: string): { cabeca: string; secoes: { titulo: string; corpo: string }[] } {
  const partes = texto.split(/^(?=##\s)/m)
  const cabeca = partes[0]?.startsWith('## ') ? '' : (partes.shift() ?? '')
  return {
    cabeca,
    secoes: partes.map((p) => {
      const fim = p.indexOf('\n')
      return { titulo: (fim < 0 ? p : p.slice(0, fim)).replace(/^##\s+/, '').trim(), corpo: fim < 0 ? '' : p.slice(fim + 1) }
    })
  }
}

/**
 * O plano: o quadro de agora — uma linha por fase, com a frase do redator (ou o nome), o estado e de onde veio — e, embaixo, o
 * que mudou desde a aprovação. "Ver o plano inteiro" mostra o PLAN.md; "Versões", cada seção dele recolhida.
 */
export function QuadroDoPlano({ fases, resumo, conteudo, topicos = {}, objetivo = null, criterios = [] }: { fases: readonly Fase[]; resumo: Record<number, string>; conteudo: string; /** 06/11 (plano por tópicos). */ topicos?: Record<number, { faz: string; exemplo: string; como: string }>; objetivo?: string | null; criterios?: readonly { id: string; texto: string }[] }) {
  const [modo, setModo] = useState<'quadro' | 'inteiro' | 'versoes'>('quadro')
  const ordenadas = [...fases].sort((a, b) => a.numero - b.numero)
  // 16/11: a dispensada fica `ok` na ponte mas não foi entregue: não conta como feita.
  const { feitas, dispensadas } = contagemDeFases(ordenadas)
  const acrescentadas = ordenadas.filter((f) => origemDaFase(f.origem))
  const porOrigem = acrescentadas.reduce<Record<string, number>>((r, f) => ({ ...r, [String(f.origem)]: (r[String(f.origem)] ?? 0) + 1 }), {})
  const versoes = useMemo(() => secoesDoMarkdown(conteudo).secoes.filter((s) => /^(Plano|Fase|Fases)\b/.test(s.titulo)), [conteudo])
  return (
    <div className="quadro">
      <div className="quadro-cab">
        <strong>
          Plano · {ordenadas.length} {ordenadas.length === 1 ? 'fase' : 'fases'}, {feitas} {feitas === 1 ? 'feita' : 'feitas'}
          {dispensadas > 0 && `, ${dispensadas} ${dispensadas === 1 ? 'dispensada' : 'dispensadas'}`}
        </strong>
        <div className="quadro-modos" role="group" aria-label="Como ver o plano">
          <button aria-pressed={modo === 'quadro'} onClick={() => setModo('quadro')}>
            Resumo
          </button>
          <button aria-pressed={modo === 'versoes'} onClick={() => setModo('versoes')}>
            Versões ({versoes.length})
          </button>
          <button aria-pressed={modo === 'inteiro'} onClick={() => setModo('inteiro')}>
            Plano inteiro
          </button>
        </div>
      </div>
      {modo === 'quadro' && (
        <>
          {/* 06/11 (pedido do Jean, item 7): o plano por tópicos — objetivo, fases (faz, exemplo, como) e critérios de aceite. */}
          {objetivo && (
            <div className="quadro-topico">
              <div className="quem">Objetivo</div>
              <p>{objetivo}</p>
            </div>
          )}
          {ordenadas.length === 0 ? (
            <p className="vazio-indice">A Arquiteta ainda não definiu as fases.</p>
          ) : (
            <ol className="quadro-fases">
              {ordenadas.map((f) => (
                <li key={f.numero} data-estado={estaDispensada(f) ? 'dispensada' : f.estado}>
                  <span className="qn">{f.numero}</span>
                  <span className="qf">
                    {topicos[f.numero]?.faz ?? resumo[f.numero] ?? f.nome}
                    {f.tipo === 'ambiente' && <small> · no servidor</small>}
                    {estaDispensada(f) && <span className="topico">{detalheDaDispensa(f)}</span>}
                    {topicos[f.numero]?.exemplo && (
                      <span className="topico">
                        <b>Exemplo</b> {topicos[f.numero]!.exemplo}
                      </span>
                    )}
                    {topicos[f.numero]?.como && (
                      <span className="topico">
                        <b>Como</b> {topicos[f.numero]!.como}
                      </span>
                    )}
                  </span>
                  <span className="qe">
                    {estaDispensada(f) ? 'dispensada' : (ESTADO_DA_FASE[f.estado] ?? f.estado)}
                    {origemDaFase(f.origem) && <small> · {ORIGEM[String(f.origem)] ?? String(f.origem)}</small>}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {criterios.length > 0 && (
            <div className="quadro-topico">
              <div className="quem">Critérios de aceite</div>
              <ul>
                {criterios.map((c) => (
                  <li key={c.id}>
                    <b>{c.id}</b> {c.texto}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {acrescentadas.length > 0 && (
            <p className="quadro-mudou">
              <b>Mudou desde a aprovação:</b> +{acrescentadas.length} {acrescentadas.length === 1 ? 'fase' : 'fases'} ({Object.entries(porOrigem).map(([o, n]) => `${n} ${ORIGEM[o] ?? o}`).join(', ')}).
            </p>
          )}
        </>
      )}
      {modo === 'versoes' && (
        <div className="prompt">
          {versoes.map((s, i) => (
            <details key={i} className="prompt-secao">
              <summary>{s.titulo}</summary>
              <div className="doc">
                <Markdown remarkPlugins={[remarkGfm]}>{s.corpo}</Markdown>
              </div>
            </details>
          ))}
        </div>
      )}
      {modo === 'inteiro' && (
        <div className="doc">
          <Markdown remarkPlugins={[remarkGfm]}>{conteudo}</Markdown>
        </div>
      )}
    </div>
  )
}

/** As seções que o Jean lê de cada documento; o resto fica no "Ver inteiro". */
export const SECOES_QUE_IMPORTAM: Record<string, RegExp> = {
  'SPEC.md': /^(Objetivo|SPEC — Objetivo|SPEC — Como saber que ficou certo|SPEC aprovada)/,
  'REVIEW.md': /^(Veredito\b(?! do revisor)|Veredito —|O que a Arquiteta decidiu|Conferência da correção)/
}

/** Um documento por seções: o título, as seções que importam e o botão para o inteiro. Sem seção que importe, mostra o inteiro. */
export function DocumentoPorSecoes({ conteudo, filtro }: { conteudo: string; filtro: RegExp }) {
  const [inteiro, setInteiro] = useState(false)
  const { cabeca, secoes } = useMemo(() => secoesDoMarkdown(conteudo), [conteudo])
  const escolhidas = secoes.filter((s) => filtro.test(s.titulo))
  if (inteiro || escolhidas.length === 0)
    return (
      <>
        {escolhidas.length > 0 && (
          <div className="quadro-modos">
            <button onClick={() => setInteiro(false)}>Voltar ao resumo</button>
          </div>
        )}
        <div className="doc">
          <Markdown remarkPlugins={[remarkGfm]}>{conteudo}</Markdown>
        </div>
      </>
    )
  return (
    <div className="quadro">
      <div className="quadro-cab">
        <strong>Resumo · {escolhidas.length} de {secoes.length} seções</strong>
        <div className="quadro-modos">
          <button onClick={() => setInteiro(true)}>Ver inteiro</button>
        </div>
      </div>
      <div className="doc">
        <Markdown remarkPlugins={[remarkGfm]}>{[cabeca.trim(), ...escolhidas.map((s) => `## ${s.titulo}\n${s.corpo}`)].filter(Boolean).join('\n\n')}</Markdown>
      </div>
    </div>
  )
}
