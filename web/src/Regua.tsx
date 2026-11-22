// A Régua (G30): as rodadas de teste de cada referência, lado a lado, nas medidas da régua do doc G29 — o `--contra` do medir
// em tela. A régua mora na VPS (`~/regua/<referencia>/`, fora do repositório): a tela só LÊ o `REGUA.md`, o `medicao.json` e o
// `juiz.json` de cada rodada e abre o `MEDICAO.md` e o `JUIZ.md` num leitor mono.
//
//   /regua                 as referências que já têm rodada
//   /regua/<referencia>    as rodadas dela numa tabela (uma linha por rodada), melhor e pior de cada coluna destacados
//
// Tudo em tom, contorno e inversão (DESIGN.md): o melhor de uma coluna é o selo invertido, o pior é o contornado.

import { type ReactNode, useEffect, useState } from 'react'
import { COLUNAS, destaquesDe } from '../../compartilhado/regua.ts'
import type { MedidasDaRodada, ReguaDaReferencia, ResumoDaRegua, RodadaDaRegua } from '../../compartilhado/teste.ts'
import { lerDocumentoDaRodada, useRegua } from './dados.ts'
import { usd } from './formatos.ts'

const virgula = (n: number, casas = 1) => n.toFixed(casas).replace('.', ',')
const minutos = (ms: number) => `${virgula(ms / 60_000)} min`

/** Quando a rodada mediu: "28 out 14:07". */
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(/\./g, '').replace(',', '') : '—')

/** "arquiteta/plano" → "plano": o momento sem o papel, para caber na célula. O nome inteiro fica no título. */
const momentoCurto = (chave: string) => chave.split('/').at(-1) ?? chave

export function Regua({ referencia, aoReferencia, aoTodas }: { referencia: string | null; aoReferencia: (r: string) => void; aoTodas: () => void }) {
  const { lista, regua, erro } = useRegua(referencia)
  return (
    <main className="trabalho inicio pagina-regua">
      <header className="cab">
        <div className="ficha-grande" data-estado="concluida">
          <div className="ind">
            RGA
            <small>régua</small>
          </div>
          <div>
            <h1>{referencia ?? 'Régua'}</h1>
            <div className="sub">{referencia ? 'rodadas de teste desta referência, lado a lado' : 'as rodadas de teste, por referência'}</div>
          </div>
          <div className="campo">
            <span>{referencia ? 'Rodadas' : 'Referências'}</span>
            <b>{referencia ? (regua ? regua.rodadas.length : '—') : lista ? lista.length : '—'}</b>
          </div>
        </div>
      </header>
      <div className="inicio-corpo">
        {referencia ? <DaReferencia regua={regua} erro={erro} aoTodas={aoTodas} /> : <Lista lista={lista} erro={erro} aoReferencia={aoReferencia} />}
      </div>
    </main>
  )
}

// ------------------------------------------------------------------ a lista de referências

function Lista({ lista, erro, aoReferencia }: { lista: ResumoDaRegua[] | null; erro: string | null; aoReferencia: (r: string) => void }) {
  if (!lista) return <p className="vazio-baia proj-vazio">{erro ? 'Não consegui ler a régua no servidor. Tento de novo em alguns segundos.' : 'Carregando a régua…'}</p>
  if (!lista.length)
    return (
      <p className="vazio-baia proj-vazio">
        Nenhuma rodada de teste ainda. Abra uma em <b>Iniciar uma task</b>, no alternador <b>Rodada de teste</b>; a medição de cada rodada entra aqui sozinha. A régua vive em <code>~/regua</code> na VPS (<code>MIKOSHI_REGUA</code>).
      </p>
    )
  return (
    <section className="grupo-projeto" aria-label="Referências com rodadas">
      <h2 className="grupo-titulo">
        Referências<b>{lista.length}</b>
      </h2>
      <ul className="fichas">
        {lista.map((r) => (
          <li key={r.referencia}>
            <button className="ficha regua-ref" data-estado="concluida" onClick={() => aoReferencia(r.referencia)}>
              <span className="ind" title={`${r.rodadas} ${r.rodadas === 1 ? 'rodada' : 'rodadas'}`}>
                {r.rodadas}
                <small>{r.rodadas === 1 ? 'rodada' : 'rodadas'}</small>
              </span>
              <span className="nome">
                <strong>{r.referencia}</strong>
                <small className="regua-resumo">{resumoDaUltima(r.ultima)}</small>
              </span>
              <span className="num">
                <b>{r.ultima ? `rodada ${r.ultima.n}` : '—'}</b>
                {quando(r.ultima?.em ?? null)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function resumoDaUltima(r: RodadaDaRegua | null): string {
  const m = r?.medidas
  if (!r || !m) return 'sem medição ainda'
  return [m.placar ? `placar ${m.placar.ok} de ${m.placar.total}` : null, m.duracaoSemEsperaMs !== null ? minutos(m.duracaoSemEsperaMs) : null, m.custoUsd !== null ? usd(m.custoUsd) : null].filter(Boolean).join(' · ') || 'sem medidas'
}

// ------------------------------------------------------------------ as rodadas de uma referência

type Aberto = { nome: string; rodada: number | null }

function DaReferencia({ regua, erro, aoTodas }: { regua: ReguaDaReferencia | null; erro: string | null; aoTodas: () => void }) {
  const [escolhida, setEscolhida] = useState<number | null>(null)
  const [aberto, setAberto] = useState<Aberto | null>(null)
  // Outra referência: nada do que estava escolhido ou aberto vale.
  useEffect(() => {
    setEscolhida(null)
    setAberto(null)
  }, [regua?.referencia])

  const voltar = (
    <button className="botao regua-voltar" onClick={aoTodas}>
      ← Todas as referências
    </button>
  )
  if (!regua) return (
    <>
      <div className="acoes">{voltar}</div>
      <p className="vazio-baia proj-vazio">{erro ? 'Não achei a régua desta referência (ou o servidor não respondeu).' : 'Carregando a régua…'}</p>
    </>
  )
  if (!regua.rodadas.length)
    return (
      <>
        <div className="acoes">{voltar}</div>
        <p className="vazio-baia proj-vazio">Esta referência ainda não tem rodada medida.</p>
        {regua.reguaMd && <Leitor titulo="REGUA.md" texto={regua.reguaMd} aoFechar={null} />}
      </>
    )

  const destaques = destaquesDe(regua.rodadas)
  const atual = regua.rodadas.find((r) => r.n === escolhida) ?? regua.rodadas.at(-1)!
  return (
    <>
      <div className="acoes">
        {voltar}
        {regua.reguaMd && (
          <button className="botao" aria-pressed={aberto?.nome === 'REGUA.md'} onClick={() => setAberto(aberto?.nome === 'REGUA.md' ? null : { nome: 'REGUA.md', rodada: null })}>
            REGUA.md
          </button>
        )}
      </div>

      <section className="regua-tabela" aria-label="Rodadas lado a lado">
        <div className="regua-rolagem">
          <table>
            <thead>
              <tr>
                <th scope="col">Rodada</th>
                {COLUNAS.map((c) => (
                  <th key={c.id} scope="col" title={c.direcao === 'menor' ? 'menos é melhor' : c.direcao === 'maior' ? 'mais é melhor' : 'só informa'}>
                    {c.rotulo}
                  </th>
                ))}
                <th scope="col">Abrir</th>
              </tr>
            </thead>
            <tbody>
              {regua.rodadas.map((r) => (
                <tr key={r.n} aria-selected={r.n === atual.n}>
                  <th scope="row">
                    <button className="regua-rodada" aria-pressed={r.n === atual.n} onClick={() => setEscolhida(r.n)} title="Ver o detalhe desta rodada">
                      <b>{r.n}</b>
                      <small>{quando(r.em)}</small>
                    </button>
                  </th>
                  {COLUNAS.map((c) => (
                    <td key={c.id} data-coluna={c.id}>
                      <Celula id={c.id} r={r} melhor={destaques[c.id]!.melhor.has(r.n)} pior={destaques[c.id]!.pior.has(r.n)} />
                    </td>
                  ))}
                  <td className="regua-abrir">
                    {r.documentos.map((d) => (
                      <button key={d} className="botao" aria-pressed={aberto?.nome === d && aberto.rodada === r.n} onClick={() => setAberto(aberto?.nome === d && aberto.rodada === r.n ? null : { nome: d, rodada: r.n })}>
                        {d === 'MEDICAO.md' ? 'medição' : 'juiz'}
                      </button>
                    ))}
                    {!r.documentos.length && <span className="regua-nada">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="regua-legenda">
          <span className="mm melhor">melhor</span> da coluna · <span className="mm pior">pior</span> da coluna · só com duas rodadas medidas e valores diferentes. Fases não se destaca: depende do plano.
        </p>
      </section>

      {aberto && <LeitorDaRodada referencia={regua.referencia} regua={regua} aberto={aberto} aoFechar={() => setAberto(null)} />}

      <Detalhe r={atual} />
    </>
  )
}

/** Uma célula da tabela: o valor da coluna na rodada, com o selo de melhor ou pior. */
function Celula({ id, r, melhor, pior }: { id: string; r: RodadaDaRegua; melhor: boolean; pior: boolean }) {
  const m = r.medidas
  const juiz = r.juiz
  let texto: ReactNode = '—'
  let nota: ReactNode = null
  let titulo: string | undefined
  if (id === 'juiz') texto = juiz?.nota != null ? virgula(juiz.nota) : '—'
  else if (m) {
    switch (id) {
      case 'min':
        texto = m.duracaoSemEsperaMs !== null ? minutos(m.duracaoSemEsperaMs) : '—'
        break
      case 'custo':
        texto = m.custoUsd !== null ? usd(m.custoUsd) : '—'
        break
      case 'conducao':
        texto = m.conducaoPct !== null ? `${virgula(m.conducaoPct)}%` : '—'
        break
      case 'cartoes':
        texto = m.cartoes ?? '—'
        break
      case 'observacoes': {
        texto = m.observacoes ?? '—'
        const momentos = Object.entries(m.observacoesPorMomento).filter(([, n]) => n > 0)
        if (momentos.length) {
          nota = momentos.map(([k, n]) => `${momentoCurto(k)} ${n}`).join(' · ')
          titulo = Object.entries(m.observacoesPorMomento).map(([k, n]) => `${k}: ${n}`).join('\n')
        }
        break
      }
      case 'fases':
        texto = m.fases ?? '—'
        if (m.fasesAcrescentadas) nota = `+${m.fasesAcrescentadas} depois do plano`
        break
      case 'tentativas':
        texto = m.tentativas ?? '—'
        break
      case 'qa':
        texto = m.qaRodadas !== null ? `${m.qaRodadas} ${m.qaRodadas === 1 ? 'rodada' : 'rodadas'}` : '—'
        if (m.qaProvados !== null && m.qaTotal !== null) nota = `${m.qaProvados}/${m.qaTotal} provas`
        break
      case 'reviews':
        texto = m.reviews ?? '—'
        if (m.reviewsParciais) nota = `${m.reviewsParciais} de fase`
        break
      case 'placar':
        texto = m.placar ? `${m.placar.ok} de ${m.placar.total}` : '—'
        if (m.placar && m.placar.total > 0) nota = `${Math.round((m.placar.ok / m.placar.total) * 100)}%`
        break
    }
  }
  return (
    <span className="celula" title={titulo}>
      <span className={`mm${melhor ? ' melhor' : ''}${pior ? ' pior' : ''}`}>
        {texto}
        {(melhor || pior) && <span className="sr"> ({melhor ? 'melhor' : 'pior'} da coluna)</span>}
      </span>
      {nota && <small>{nota}</small>}
    </span>
  )
}

// ------------------------------------------------------------------ o detalhe de uma rodada

function Detalhe({ r }: { r: RodadaDaRegua }) {
  const m: MedidasDaRodada | null = r.medidas
  const falhas = m?.conferencias.filter((c) => !c.ok) ?? []
  const certas = m?.conferencias.filter((c) => c.ok) ?? []
  return (
    <section className="regua-detalhe" aria-label={`Rodada ${r.n}`}>
      <h2 className="grupo-titulo">
        Rodada {r.n}
        <b>{quando(r.em)}</b>
      </h2>
      {!m && <p className="vazio-baia">Esta rodada ainda não tem medição (ou o medicao.json não abriu).</p>}
      {m && (
        <div className="regua-gabarito">
          <h3>
            Gabarito {m.placar ? <b>{m.placar.ok} de {m.placar.total}</b> : <b>sem placar</b>}
          </h3>
          {m.conferencias.length === 0 ? (
            <p className="regua-nada">A medição não trouxe as conferências do gabarito.</p>
          ) : (
            <>
              {falhas.length > 0 ? (
                <ul className="regua-conferencias" aria-label="Conferências que falharam">
                  {falhas.map((c) => (
                    <li key={c.id}>
                      <span className="sel falhou">{c.id}</span>
                      <span>{c.texto}</span>
                      {c.veio && <code>veio: {c.veio}</code>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="regua-nada">Todas as conferências passaram.</p>
              )}
              {certas.length > 0 && (
                <details className="regua-certas">
                  <summary>{certas.length} {certas.length === 1 ? 'conferência passou' : 'conferências passaram'}</summary>
                  <ul className="regua-conferencias">
                    {certas.map((c) => (
                      <li key={c.id}>
                        <span className="sel ok">{c.id}</span>
                        <span>{c.texto}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      )}
      {r.juiz && (
        <div className="regua-juiz">
          <h3>
            Juiz {r.juiz.nota !== null ? <b>{virgula(r.juiz.nota)}</b> : null}
          </h3>
          {Object.keys(r.juiz.agentes).length > 0 && (
            <p className="regua-agentes">
              {Object.entries(r.juiz.agentes).map(([a, n]) => (
                <span key={a}>
                  {a} <b>{n !== null ? virgula(n) : '—'}</b>
                </span>
              ))}
            </p>
          )}
          {r.juiz.naoCumpridos.length > 0 && <p className="regua-nada">Não cumpridos, na leitura do juiz: {r.juiz.naoCumpridos.join(', ')}.</p>}
          {r.juiz.resumo && <p className="regua-resumo-juiz">{r.juiz.resumo}</p>}
        </div>
      )}
      {r.instantaneos.length > 0 && (
        <p className="regua-instantaneos">
          Instantâneos para partir de uma etapa:{' '}
          {r.instantaneos.map((i) => (
            <code key={i}>{i}</code>
          ))}
        </p>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ o leitor mono

/** Abre o `MEDICAO.md`/`JUIZ.md` da rodada pelo servidor, ou o `REGUA.md` que já veio com a régua. */
function LeitorDaRodada({ referencia, regua, aberto, aoFechar }: { referencia: string; regua: ReguaDaReferencia; aberto: Aberto; aoFechar: () => void }) {
  const [doc, setDoc] = useState<{ conteudo: string; cortado: boolean } | null | 'erro'>(null)
  useEffect(() => {
    if (aberto.rodada === null) return
    let vivo = true
    setDoc(null)
    lerDocumentoDaRodada(referencia, aberto.rodada, aberto.nome).then((d) => vivo && setDoc(d ?? 'erro'))
    return () => {
      vivo = false
    }
  }, [referencia, aberto.nome, aberto.rodada])
  if (aberto.rodada === null) return <Leitor titulo="REGUA.md" texto={regua.reguaMd ?? ''} aoFechar={aoFechar} />
  const titulo = `${aberto.nome} · rodada ${aberto.rodada}`
  if (doc === 'erro') return <Leitor titulo={titulo} texto="Não consegui abrir este documento." aoFechar={aoFechar} />
  if (!doc) return <Leitor titulo={titulo} texto="Abrindo…" aoFechar={aoFechar} />
  return <Leitor titulo={titulo} texto={doc.conteudo} cortado={doc.cortado} aoFechar={aoFechar} />
}

function Leitor({ titulo, texto, cortado = false, aoFechar }: { titulo: string; texto: string; cortado?: boolean; aoFechar: (() => void) | null }) {
  return (
    <section className="regua-leitor" aria-label={titulo}>
      <header>
        <h2>{titulo}</h2>
        {aoFechar && (
          <button className="botao" onClick={aoFechar}>
            Fechar
          </button>
        )}
      </header>
      <pre tabIndex={0}>{texto}</pre>
      {cortado && <p className="regua-nada">O documento é maior que o limite da tela e foi cortado.</p>}
    </section>
  )
}
