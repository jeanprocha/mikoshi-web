// A mesa: a ficha grande da atividade aberta, o pedido dela quando espera o
// Jean e, embaixo, a frequência com a rota de fases em lista à direita (a fase
// em curso é a que pulsa ali; a faixa AGORA saiu em 2026-10-20, a pedido do Jean). Clicar numa fase só filtra a
// frequência.
//
// O pedido (ok do plano ou pergunta) mora em Pedido.tsx; os documentos abrem
// na gaveta (Gaveta.tsx), chamada pelo botão ou por "ver diff".

import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Fase } from '../../compartilhado/tipos.ts'
import { type Linha, medidasDasFases } from '../../compartilhado/linhas.ts'
import type { Conexao, DetalheCompleto } from './dados.ts'
import { Frequencia } from './Frequencia.tsx'
import { Pedido } from './Pedido.tsx'
import { ESTADO, projeto, relogio, sigla, usd } from './formatos.ts'

const md = (t: string) => <Markdown remarkPlugins={[remarkGfm]}>{t}</Markdown>

export type Props = {
  detalhe: DetalheCompleto
  linhas: readonly Linha[]
  desdeVivo: number
  conexao: Conexao
  agora: number
  fase: number | null
  aoFiltrar: (fase: number | null) => void
  gavetaAberta: boolean
  aoChamarPasta: (doc?: string) => void
}

/**
 * A ficha da atividade nasce recolhida (só o título, numa linha) e abre por um
 * botão. A escolha é do navegador: aberta numa atividade, aberta nas próximas.
 */
const CHAVE_FICHA = 'mikoshi.ficha-aberta'
function fichaAbertaGuardada(): boolean {
  try {
    return localStorage.getItem(CHAVE_FICHA) === '1'
  } catch {
    return false
  }
}

export function Trabalho(p: Props) {
  const { detalhe, linhas, agora } = p
  const r = detalhe.resumo
  const a = detalhe.atividade
  const pergunta = detalhe.pergunta
  const medidas = medidasDasFases(linhas)
  const inicio = linhas.find((l) => l.em)?.em ?? a.criadaEm
  const fim = a.concluidaEm ? Date.parse(a.concluidaEm) : r.local === 'atividades' && r.estado !== 'registrada' ? agora : null
  const duracao = fim ? fim - Date.parse(inicio) : null
  const espera = pergunta !== null
  const [aberta, setAberta] = useState(fichaAbertaGuardada)
  useEffect(() => {
    try {
      localStorage.setItem(CHAVE_FICHA, aberta ? '1' : '0')
    } catch {
      // sem armazenamento (janela anônima, dados bloqueados): a escolha vale só nesta tela
    }
  }, [aberta])

  return (
    <main className="trabalho">
      <header className="cab">
        <div className={`ficha-grande${espera ? ' espera' : ''}`} data-estado={r.estado} data-aberta={aberta || undefined} style={{ viewTransitionName: `f-${r.slug}` }}>
          <div className="ind">
            {sigla(r.apelido)}
            <small>{projeto(r.apelido)}</small>
          </div>
          <div className="titulo" id="ficha-detalhes">
            <h1 title={aberta ? undefined : r.titulo}>{r.titulo}</h1>
            {aberta && (
              <>
                <div className="sub">
                  {ESTADO[r.estado]} · {r.slug}
                </div>
                <Branches atividade={a} />
              </>
            )}
          </div>
          {aberta && (
            <>
              <div className="campo">
                <span>Tempo</span>
                <b>{relogio(duracao)}</b>
              </div>
              <div className="campo">
                <span>Custo</span>
                <b title={r.custo.aoVivo ? 'Estimativa enquanto a atividade roda; o valor exato entra ao concluir.' : undefined}>{r.custo.aoVivo ? '≈ ' : ''}{usd(r.custo.totalUsd)}</b>
              </div>
              <div className="campo">
                <span>Critérios</span>
                <b>{r.criterios || '—'}</b>
              </div>
            </>
          )}
          <button className="expandir" onClick={() => setAberta((v) => !v)} aria-expanded={aberta} aria-controls="ficha-detalhes" aria-label={aberta ? 'Recolher os detalhes da atividade' : 'Ver os detalhes da atividade'} title={aberta ? 'Recolher os detalhes' : 'Estado, branches, tempo, custo e critérios'}>
            <span>{aberta ? 'Recolher' : 'Detalhes'}</span>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
            </svg>
          </button>
        </div>
        <button className="chamar-pasta" onClick={() => p.aoChamarPasta()} aria-expanded={p.gavetaAberta} aria-controls="gaveta">
          <strong>
            Documentos<kbd>D</kbd>
          </strong>
          <span>{detalhe.documentos.length === 1 ? '1 arquivo' : `${detalhe.documentos.length} arquivos`}</span>
        </button>
      </header>

      {pergunta && <Pedido key={pergunta.id} slug={r.slug} pergunta={pergunta} />}

      <div className={`corpo${a.fases.length > 0 ? ' com-rota' : ''}`}>
        <section className="leitura" aria-label="Frequência">
          <div className="freq-cab">
            <h2>Frequência</h2>
            <span className="filtro">
              {p.fase !== null ? (
                <>
                  só a fase {p.fase}
                  <button onClick={() => p.aoFiltrar(null)}>ver tudo</button>
                </>
              ) : (
                <>{linhas.length} registros</>
              )}
              {p.conexao === 'reconectando' && <span className="sem-conexao"> · sem conexão, tentando de novo</span>}
            </span>
          </div>
          <Frequencia linhas={linhas} fase={p.fase} desdeVivo={p.desdeVivo} perguntaAberta={pergunta?.id ?? null} estado={r.estado} />
        </section>

        {a.fases.length > 0 && <Rota fases={a.fases} medidas={medidas} fase={p.fase} aoFiltrar={p.aoFiltrar} diffs={new Set(detalhe.documentos.filter((d) => d.tipo === 'diff').map((d) => d.caminho))} aoVerDiff={(n) => p.aoChamarPasta(`fases/fase-${n}.diff`)} />}
      </div>
    </main>
  )
}

/** A branch da atividade; com vários repositórios, uma por repositório tocado (`branches` da v1). */
function Branches({ atividade }: { atividade: DetalheCompleto['atividade'] }) {
  const mapa = atividade.branches && typeof atividade.branches === 'object' ? Object.entries(atividade.branches as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string') : []
  if (mapa.length) {
    return (
      <ul className="branches" aria-label="Branches por repositório">
        {mapa.map(([repo, b]) => (
          <li key={repo}>
            <span>{repo}</span>
            <code>{b}</code>
          </li>
        ))}
      </ul>
    )
  }
  if (typeof atividade.branch !== 'string' || !atividade.branch) return null
  return (
    <ul className="branches" aria-label="Branch">
      <li>
        <code>{atividade.branch}</code>
      </li>
    </ul>
  )
}

/**
 * As fases em lista, na coluna à direita da frequência. Clicar numa fase só
 * filtra a frequência. A lista rola sozinha até a fase em curso quando ela muda
 * (uma atividade de documentação chegou a 18 fases), mexendo só na rolagem da
 * própria lista: a página e a frequência ficam onde o Jean deixou.
 */
function Rota(p: { fases: Fase[]; medidas: ReturnType<typeof medidasDasFases>; fase: number | null; aoFiltrar: (f: number | null) => void; diffs: Set<string>; aoVerDiff: (n: number) => void }) {
  const total = p.fases.reduce((s, f) => s + (p.medidas[String(f.numero)]?.ms ?? 0), 0)
  const feitas = p.fases.filter((f) => f.estado === 'ok').length
  const emCurso = p.fases.find((f) => f.estado === 'em-curso')?.numero ?? null
  const lista = useRef<HTMLOListElement>(null)

  useEffect(() => {
    const caixa = lista.current
    const alvo = caixa?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!caixa || !alvo) return
    // A lista é o offsetParent das linhas (position: relative no CSS).
    const topo = alvo.offsetTop
    if (topo < caixa.scrollTop || topo + alvo.offsetHeight > caixa.scrollTop + caixa.clientHeight) {
      caixa.scrollTo({ top: Math.max(0, topo - 12), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  }, [emCurso])

  return (
    <nav className="rota" aria-label="Fases">
      <div className="rota-cab">
        <h2>Fases</h2>
        <span title="Fases concluídas de todas, e o tempo somado delas">
          {feitas}/{p.fases.length} · {relogio(total)}
        </span>
      </div>
      <ol ref={lista}>
        {p.fases.map((f) => {
          const m = p.medidas[String(f.numero)]
          const tentativa = m?.tentativa ?? f.tentativa ?? 1
          const classe = f.estado === 'em-curso' ? 'curso' : f.estado === 'pendente' ? 'pendente' : 'feito'
          const estado = f.estado === 'ok' ? (m?.codigo === 0 ? 'passou' : 'ok') : f.estado === 'em-curso' ? 'em curso' : 'pendente'
          return (
            <li key={f.numero} className={`passo ${classe}${p.fase === f.numero ? ' ativo' : ''}`} aria-current={f.estado === 'em-curso' ? 'step' : undefined}>
              <button className="passo-alvo" aria-pressed={p.fase === f.numero} title={p.fase === f.numero ? 'Voltar a ver todas as fases na frequência' : `Mostrar só a fase ${f.numero} na frequência`} onClick={() => p.aoFiltrar(p.fase === f.numero ? null : f.numero)}>
                <span className="n">{f.numero}</span>
                <span className="t">{f.nome}</span>
                <span className="m">
                  {typeof f.repositorio === 'string' && <span className="r">{f.repositorio}</span>}
                  <span className="e">{estado}</span>
                  {tentativa > 1 && (
                    <span className="tag" title={`Tentativa ${tentativa}: a fase foi refeita`}>
                      T{tentativa}
                    </span>
                  )}
                  {typeof f.acrescentadaEm === 'string' && (
                    <span className="tag" title="Acrescentada depois do plano">
                      +
                    </span>
                  )}
                  <span className="ms">{m?.ms != null ? relogio(m.ms) : '—'}</span>
                </span>
              </button>
              {p.diffs.has(`fases/fase-${f.numero}.diff`) && (
                <button className="ver" onClick={() => p.aoVerDiff(f.numero)}>
                  ver diff
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
