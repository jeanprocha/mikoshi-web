// A mesa: a ficha grande da atividade aberta, a faixa AGORA (sempre que ela
// está rodando), o pedido dela quando espera o Jean, a rota de fases e a
// frequência. Clicar numa fase só filtra a frequência.
//
// O pedido aparece inteiro, mas a resposta pela tela chega na fase 5 do
// PLANO-V1; até lá, o Jean responde pelo app da Mikoshi, como hoje. Os
// documentos abrem na gaveta (Gaveta.tsx), chamada pelo botão ou por "ver diff".

import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Fase } from '../../compartilhado/tipos.ts'
import { type Linha, medidasDasFases } from '../../compartilhado/linhas.ts'
import type { Conexao, DetalheCompleto } from './dados.ts'
import { Frequencia } from './Frequencia.tsx'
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
          </div>
          <div className="campo">
            <span>Tempo</span>
            <b>{relogio(duracao)}</b>
          </div>
          <div className="campo">
            <span>Custo</span>
            <b>{usd(r.custo.totalUsd)}</b>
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
      {pergunta && <Pedido texto={pergunta.texto} tipo={pergunta.tipo} opcoes={pergunta.opcoes ?? []} recomendacao={pergunta.recomendacao ?? null} decisoes={pergunta.decisoes ?? []} />}

      {a.fases.length > 0 && <Rota fases={a.fases} medidas={medidas} fase={p.fase} aoFiltrar={p.aoFiltrar} diffs={new Set(detalhe.documentos.filter((d) => d.tipo === 'diff').map((d) => d.caminho))} aoVerDiff={(n) => p.aoChamarPasta(`fases/fase-${n}.diff`)} />}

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
    </main>
  )
}

function Pedido(p: { texto: string; tipo: string; opcoes: string[]; recomendacao: string | null; decisoes: unknown[] }) {
  const gate = p.tipo === 'gate-plano'
  return (
    <section className="pedido" aria-live="polite">
      <div className="rotulo">{gate ? 'Pede o seu ok' : 'Pergunta'}</div>
      <div className="corpo">
        <div className="texto">{md(p.texto)}</div>
        {gate && p.decisoes.length > 0 && (
          <div>
            <div className="quem">Decidiu sem você</div>
            <ul className="decisoes">
              {p.decisoes.map((d, i) => (
                <li key={i}>{md(String(d))}</li>
              ))}
            </ul>
          </div>
        )}
        {!gate && p.opcoes.length > 0 && (
          <ul className="opcoes">
            {p.opcoes.map((o) => (
              <li key={o} className={o === p.recomendacao ? 'recomendada' : ''}>
                {o}
                {o === p.recomendacao && <span className="rec">recomendada</span>}
              </li>
            ))}
          </ul>
        )}
        <p className="ainda-nao">Responder por esta tela chega na próxima etapa. Por enquanto, responda pelo app da Mikoshi.</p>
      </div>
    </section>
  )
}

function Rota(p: { fases: Fase[]; medidas: ReturnType<typeof medidasDasFases>; fase: number | null; aoFiltrar: (f: number | null) => void; diffs: Set<string>; aoVerDiff: (n: number) => void }) {
  const total = p.fases.reduce((s, f) => s + (p.medidas[String(f.numero)]?.ms ?? 0), 0)
  return (
    <nav className="rota" aria-label="Fases">
      {p.fases.map((f) => {
        const m = p.medidas[String(f.numero)]
        const tentativa = m?.tentativa ?? f.tentativa ?? 1
        const classe = f.estado === 'em-curso' ? 'curso' : f.estado === 'pendente' ? 'pendente' : 'feito'
        return (
          <div key={f.numero} className={`fixo ${classe}${p.fase === f.numero ? ' ativo' : ''}`}>
            <button className="fixo-alvo" aria-pressed={p.fase === f.numero} title={`Mostrar só a fase ${f.numero} na frequência`} onClick={() => p.aoFiltrar(p.fase === f.numero ? null : f.numero)}>
              <span className="n">
                {f.numero}
                <span className="tags">
                  {tentativa > 1 && <span className="tag">T{tentativa}</span>}
                  {typeof f.acrescentadaEm === 'string' && <span className="tag">+</span>}
                </span>
              </span>
              <span className="t">{f.nome}</span>
              <span className="d">
                <span>{f.estado === 'ok' ? (m?.codigo === 0 ? 'passou' : 'ok') : f.estado === 'em-curso' ? 'em curso' : 'pendente'}</span>
                <span>{m?.ms != null ? relogio(m.ms) : '—'}</span>
              </span>
            </button>
            {p.diffs.has(`fases/fase-${f.numero}.diff`) && (
              <button className="ver" onClick={() => p.aoVerDiff(f.numero)}>
                ver diff
              </button>
            )}
          </div>
        )
      })}
      <div className="fixo total">
        <span className="n">Total</span>
        <span />
        <span className="d">{relogio(total)}</span>
      </div>
    </nav>
  )
}
