// A mesa: a ficha grande da atividade aberta, a faixa AGORA (sempre que ela
// está rodando), o pedido dela quando espera o Jean e, embaixo, a frequência
// com a rota de fases em lista à direita. Clicar numa fase só filtra a
// frequência.
//
// O pedido (ok do plano ou pergunta) mora em Pedido.tsx; os documentos abrem
// na gaveta (Gaveta.tsx), chamada pelo botão ou por "ver diff".

import { useEffect, useRef } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Fase } from '../../compartilhado/tipos.ts'
import { type Linha, medidasDasFases } from '../../compartilhado/linhas.ts'
import type { Conexao, DetalheCompleto } from './dados.ts'
import { Frequencia } from './Frequencia.tsx'
import { Pedido } from './Pedido.tsx'
import { ATOR, ESTADO, projeto, relogio, sigla, usd } from './formatos.ts'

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

function passoAtual(linhas: readonly Linha[]): string {
  for (let i = linhas.length - 1; i >= 0; i--) {
    const l = linhas[i]!
    if (l.tipo === 'ferramentas') {
      const u = l.itens.at(-1)
      return `${ATOR[l.ator]}: ${u?.alvo || u?.nome || ''}`
    }
    if (l.tipo === 'fala') return `${ATOR[l.ator]}: ${l.texto.replace(/[#*`>]/g, '').replace(/\s+/g, ' ').slice(0, 160)}`
  }
  return ''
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
  const emCurso = a.fases.find((f) => f.estado === 'em-curso') ?? null
  const inicioFase = emCurso ? (medidas[String(emCurso.numero)]?.inicio ?? null) : null
  const vivo = r.local === 'atividades' && r.estado === 'executando' && emCurso !== null
  const espera = pergunta !== null

  const agoraFaixa = vivo && (
    <section className={`agora${espera ? ' compacta' : ''}`} aria-live="polite">
      <div className="rotulo">
        <span className="ponto" />
        Agora
      </div>
      <div className="oque">
        <strong>
          Fase {emCurso!.numero} · {emCurso!.nome}
        </strong>
        <p>{passoAtual(linhas)}</p>
      </div>
      <div className="tempo">
        <span>{inicioFase ? relogio(agora - Date.parse(inicioFase)) : '—'}</span>
        {!espera && <small>nesta fase</small>}
      </div>
    </section>
  )

  return (
    <main className="trabalho">
      <header className="cab">
        <div className={`ficha-grande${espera ? ' espera' : ''}`} data-estado={r.estado} style={{ viewTransitionName: `f-${r.slug}` }}>
          <div className="ind">
            {sigla(r.apelido)}
            <small>{projeto(r.apelido)}</small>
          </div>
          <div>
            <h1>{r.titulo}</h1>
            <div className="sub">
              {ESTADO[r.estado]} · {r.slug}
            </div>
            <Branches atividade={a} />
          </div>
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
        </div>
        <button className="chamar-pasta" onClick={() => p.aoChamarPasta()} aria-expanded={p.gavetaAberta} aria-controls="gaveta">
          <strong>
            Documentos<kbd>D</kbd>
          </strong>
          <span>{detalhe.documentos.length === 1 ? '1 arquivo' : `${detalhe.documentos.length} arquivos`}</span>
        </button>
      </header>

      {agoraFaixa}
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
