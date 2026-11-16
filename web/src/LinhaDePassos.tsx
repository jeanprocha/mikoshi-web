// A Linha de passos (31/10, §11 R5 de docs/CONVERSA-NA-WEB.md): a coluna direita da tela da atividade, no lugar da
// Frequência e da Rota. Em cima o status da atividade (a bolinha) e o aviso do pedido que espera o Jean; embaixo a lista:
// uma linha por perna (quem conduz) e uma por fase (o dev), com número, nome, quem, estado, a última ação, o tempo e o
// custo. Clicar abre a linha e mostra o que a Frequência mostrava daquele trecho — mais o teste decidido, o diff e a
// verificação da fase. Toda linha nasce fechada (02/11, pedido do Jean): só ele abre; a em curso só ganha a marca e a rolagem.

import { useEffect, useRef, useState } from 'react'
import { origemDaFase, padroesDaFase, testeDecididoDe, verificacaoDaFase } from '../../compartilhado/agentes.ts'
import type { Linha } from '../../compartilhado/linhas.ts'
import type { Passo, Subitem } from '../../compartilhado/passos.ts'
import { agruparSubitens, etapaDoPasso, type GrupoDeSubitens, resumoDosPassos, subitensDoPasso, temDetalhe } from '../../compartilhado/passos.ts'
import { fasesEmCurso } from '../../compartilhado/pernas.ts'
import type { TesteDecidido } from '../../compartilhado/tipos.ts'
import { detalheDaDispensa } from '../../compartilhado/dispensa.ts'
import { type EntradaDoDiario, entradasDoTrecho } from '../../compartilhado/diario.ts'
import type { Conexao } from './dados.ts'
import { FatoDoDiario } from './Leitores.tsx'
import { ATOR, dur, hora, modeloCurto, usd } from './formatos.ts'
import { LinhaDaFrequencia, ReferenciaDoTeste } from './Frequencia.tsx'
import type { Sinal } from './Trabalho.tsx'

export function LinhaDePassos(p: {
  passos: Passo[]
  sinal: Sinal
  agora: number
  conexao: Conexao
  /** O pedido que espera o Jean (o rótulo), que abre a gaveta no cartão. */
  pedido: string | null
  aoAbrirPedido: () => void
  perguntaAberta: string | null
  linhas: readonly Linha[]
  desdeVivo: number
  ativa: boolean
  referenciaDoTeste: string | null
  diffs: Set<string>
  aoVerDiff: (numero: number) => void
  /** 06/11 (S2/S4): o diário (níveis 1 e 2) e a frase de cada fase — o que a linha fechada diz e o que a aberta mostra primeiro. */
  diario: readonly EntradaDoDiario[]
  resumoDoPlano: Record<number, string>
}) {
  // 06/11 (pedido do Jean): a perna que terminou sem nenhum fato para ele ("nada registrado nesta perna") sai da lista — a fase
  // que ela conduziu tem a linha própria. A perna em curso fica sempre.
  // Atividade sem diário (as de antes de 06/11): a lista fica como era.
  const semDiario = p.diario.length === 0
  const passos = semDiario ? p.passos : p.passos.filter((x) => x.numero !== null || x.estado !== 'feito' || entradasDoTrecho(p.diario, { fase: null, inicio: x.inicio, fim: x.fim }).length > 0)
  const resumo = resumoDosPassos(p.passos, p.agora)
  const emCurso = resumo.emCurso?.id ?? null
  // O que o Jean abriu ou fechou com a mão. 02/11: a em curso não abre mais sozinha — a lista inteira nasce recolhida.
  const [abertos, setAbertos] = useState<Record<string, boolean>>({})
  const lista = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const caixa = lista.current
    const alvo = caixa?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!caixa || !alvo) return
    const topo = alvo.offsetTop
    if (topo < caixa.scrollTop || topo + alvo.offsetHeight > caixa.scrollTop + caixa.clientHeight) {
      caixa.scrollTo({ top: Math.max(0, topo - 12), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  }, [emCurso])
  const fasesCorrendo = p.ativa ? fasesEmCurso(p.linhas) : new Set<number>()
  const algumAberto = p.passos.some((x) => abertos[x.id])

  return (
    <nav className="passos" aria-label="Status e linha de passos">
      <section className="estado-atual" data-cor={p.sinal.cor} aria-live="polite" aria-label="Status da atividade">
        <div className="ea-linha">
          <span className="bolinha" aria-hidden="true" />
          <strong>{p.sinal.rotulo}</strong>
          {p.sinal.desde && (
            <span className="ea-tempo" title="Há quanto tempo a fase em curso roda">
              {dur(p.agora - Date.parse(p.sinal.desde))}
            </span>
          )}
        </div>
        {p.sinal.motivo && <p>{p.sinal.motivo}</p>}
        {p.sinal.fase && <p className="ea-fase">{p.sinal.fase}</p>}
        {p.sinal.ultimo && (
          <p className="ea-ultimo" title={p.sinal.ultimo.titulo}>
            <span>Último</span> {p.sinal.ultimo.titulo} <small>há {dur(Math.max(0, p.agora - Date.parse(p.sinal.ultimo.em)))}</small>
          </p>
        )}
        {p.conexao === 'reconectando' && <p className="ea-aviso">Sem conexão com o servidor: o status pode estar velho.</p>}
      </section>
      {/* O pedido mora na gaveta (2026-10-22); aqui, no topo da coluna, fica o aviso que leva até ele (R5). */}
      {p.pedido && (
        <button className="pedido-aviso" onClick={p.aoAbrirPedido}>
          <strong>Esperando você</strong>
          <span>{p.pedido}</span>
          <em>abrir</em>
        </button>
      )}
      <div className="rota-cab">
        <h2>Linha de passos</h2>
        <div className="rota-cab-acoes">
          {/* 08/11 (6.4 da REIN): "10/10 fases · 55 min" eram só os devs; a atividade levou 3h16. Agora: a duração e, ao lado, os devs. */}
          <span title="Fases feitas de todas as do plano · a duração da atividade (do primeiro passo ao último, ou até agora) · o tempo dos devs, somando todas as voltas de cada fase">
            {resumo.fases ? `${resumo.feitas}/${resumo.fases} fases${resumo.dispensadas ? `, ${resumo.dispensadas} ${resumo.dispensadas === 1 ? 'dispensada' : 'dispensadas'}` : ''} · ${resumo.totalMs !== null ? `${dur(resumo.totalMs)} no total · ` : ''}devs ${dur(resumo.ms)}` : `${p.passos.length} ${p.passos.length === 1 ? 'passo' : 'passos'}`}
          </span>
          {/* 01/11: com várias fases abertas a lista fica longa; um clique fecha todas. */}
          <button className="recolher-tudo" disabled={!algumAberto} onClick={() => setAbertos({})} title="Recolher todas as fases abertas">
            recolher
          </button>
        </div>
      </div>
      {passos.length === 0 && <p className="rota-vazia">Os passos aparecem aqui quando a Arquiteta começar; as fases, quando ela definir o plano.</p>}
      <ReferenciaDoTeste.Provider value={p.referenciaDoTeste}>
        <ol ref={lista} className="lista-passos" hidden={passos.length === 0}>
          {passos.map((x) => (
            <PassoDaLinha key={x.id} passo={x} aberto={abertos[x.id] ?? false} aoAlternar={() => setAbertos((a) => ({ ...a, [x.id]: !(a[x.id] ?? false) }))} agora={p.agora} desdeVivo={p.desdeVivo} perguntaAberta={p.perguntaAberta} fasesCorrendo={fasesCorrendo} diff={x.numero !== null && p.diffs.has(`fases/fase-${x.numero}.diff`) ? x.numero : null} aoVerDiff={p.aoVerDiff} fatos={entradasDoTrecho(p.diario, { fase: x.numero, inicio: x.inicio, fim: x.fim })} frase={x.numero !== null ? (p.resumoDoPlano[x.numero] ?? null) : null} semDiario={semDiario} />
          ))}
        </ol>
      </ReferenciaDoTeste.Provider>
    </nav>
  )
}

const ESTADO: Record<Passo['estado'], string> = { feito: 'feito', curso: 'em curso', pendente: 'pendente', dispensada: 'dispensada' }

function PassoDaLinha({ passo: x, aberto, aoAlternar, agora, desdeVivo, perguntaAberta, fasesCorrendo, diff, aoVerDiff, fatos, frase, semDiario }: { passo: Passo; aberto: boolean; aoAlternar: () => void; agora: number; desdeVivo: number; perguntaAberta: string | null; fasesCorrendo: Set<number>; diff: number | null; aoVerDiff: (n: number) => void; /** 06/11: os fatos do diário deste trecho (níveis 1 e 2). */ fatos: readonly EntradaDoDiario[]; /** 06/11: a frase da fase no jeito do Jean (o que ela entrega). */ frase: string | null; /** Atividade sem diário: o técnico vem aberto, como era. */ semDiario: boolean }) {
  const f = x.fase
  const origem = f ? origemDaFase(f.origem) : null
  const padroes = f ? padroesDaFase(f.padroes) : []
  const verificacao = f ? verificacaoDaFase(f.verificacao) : null
  const teste = f ? testeDecididoDe(f.testeDecidido) : null
  // 06/11 (pedido do Jean): fase julgada ok com o teste saindo diferente de 0 (a medição com um vermelho que já existia) não
  // é problema — não pinta de vermelho e diz "feita".
  const julgadaOk = f?.estado === 'ok'
  const estado = x.numero !== null && x.estado === 'feito' ? (x.codigo === 0 ? 'passou' : x.codigo !== null && !julgadaOk ? 'teste falhou' : 'feito') : ESTADO[x.estado]
  const chegou = x.linhas.some((l) => l.seq >= desdeVivo)
  // 06/11: a linha fechada diz, na fase, o que ela entrega (a frase do redator; sem ela, o nome); na perna, o último fato do
  // diário dela (o de nível 1 antes do de 2); sem diário, o que dizia antes.
  const ultimoFato = [...fatos].reverse().find((e) => e.nivel === 1) ?? fatos.at(-1) ?? null
  const descricao = x.estado === 'dispensada' ? `${x.nome} · ${x.ultima}` : x.numero !== null ? (frase ?? x.nome) : (ultimoFato?.titulo ?? x.ultima)
  const alerta = (x.numero !== null && x.codigo !== null && x.codigo !== 0 && !julgadaOk) || !!verificacao?.nova_falha
  return (
    <li className={`passo ${x.estado}${aberto ? ' aberto' : ''}${chegou ? ' chegou' : ''}`} aria-current={x.estado === 'curso' ? 'step' : undefined} data-ator={x.ator} data-alerta={alerta || undefined}>
      {/* 01/11: fechada, a linha é uma só — etapa · agente · descrição · duração; o resto (repositório, modelo, estado, custo,
          tentativa) vai para dentro, ao abrir. A descrição da fase é o nome dela; a da perna, o que ela fez por último. */}
      <button className="passo-alvo" aria-expanded={aberto} onClick={aoAlternar} title={aberto ? 'Recolher este passo' : `Abrir o que aconteceu ${x.numero !== null ? `na fase ${x.numero}` : `com ${ATOR[x.ator]}`}`}>
        <span className="etapa">{etapaDoPasso(x)}</span>
        <span className="agente">{ATOR[x.ator]}</span>
        <span className="t" title={descricao}>
          {descricao}
        </span>
        {/* 03/11 (pedido do Jean): duração com unidade — "00:44" se confundia com a hora dos subitens (17:21:29). */}
        {/* 08/11 (6.4 da REIN): a perna do techlead contém os devs que rodou — os 36 min eram 9 dele e 26 dos devs, que também têm linha própria. */}
        <span className="ms" title={x.msDosDevs && x.ms !== null ? `O techlead: ${dur(Math.max(0, x.ms - x.msDosDevs))}; os devs dentro desta vez: ${dur(x.msDosDevs)} (cada DEV tem a linha dele)${x.custoUsd !== null ? ` · custo ${usd(x.custoUsd)}` : ''}` : x.custoUsd !== null ? `Tempo deste passo (custo ${usd(x.custoUsd)})` : 'Tempo deste passo'}>
          {x.estado === 'dispensada' ? '' : x.ms === null ? '—' : x.msDosDevs ? (
            <>
              {dur(Math.max(0, x.ms - x.msDosDevs))} <small className="ms-devs">+ {dur(x.msDosDevs)} dos devs</small>
            </>
          ) : (
            dur(x.ms)
          )}
        </span>
      </button>
      {aberto && (
        <div className="passo-conteudo">
          <p className="m">
            {f && typeof f.repositorio === 'string' && <span className="r">{f.repositorio}</span>}
            {f?.tipo === 'ambiente' && (
              <span className="r" title="Fase de ambiente: sem executor, a Arquiteta (ou você com ela) faz no servidor">
                ambiente
              </span>
            )}
            {f?.modelo && <span className="r">{modeloCurto(f.modelo)}</span>}
            <span className="e">{estado}</span>
            {x.tentativa > 1 && (
              <span className="tag" title={`Tentativa ${x.tentativa}: a fase foi refeita`}>
                T{x.tentativa}
              </span>
            )}
            {f && typeof f.acrescentadaEm === 'string' && (
              <span className="tag" title="Acrescentada depois do plano">
                +
              </span>
            )}
            {origem && (
              <span className="tag origem" title={ORIGEM[origem].dica}>
                {ORIGEM[origem].rotulo}
              </span>
            )}
            {verificacao?.nova_falha && (
              <span className="tag falha-nova" title={verificacao.resumo}>
                falha nova
              </span>
            )}
            {(x.ms !== null || x.custoUsd !== null) && (
              <span className="medidas">
                {x.ms !== null && (
                  <span>
                    <small>tempo</small> {dur(x.ms)}
                  </span>
                )}
                {x.custoUsd !== null && (
                  <span>
                    <small>custo</small> {usd(x.custoUsd)}
                  </span>
                )}
              </span>
            )}
          </p>
          {/* 06/11 (S2): primeiro o que aconteceu, em linguagem do Jean (o diário); o técnico fica em "ver técnico". */}
          {/* 16/11: a fase dispensada não rodou; o motivo inteiro (e a substituição) vem antes de tudo, não "feita". */}
          {x.estado === 'dispensada' && <p className="u dispensada-motivo">{detalheDaDispensa(f)}</p>}
          {x.numero !== null && frase && frase !== x.nome && <p className="u nome-tecnico">{x.nome}</p>}
          {semDiario ? null : fatos.length > 0 ? (
            <ol className="passo-fatos" aria-label="O que aconteceu">
              {fatos.map((e) => (
                <FatoDoDiario key={e.id} e={e} />
              ))}
            </ol>
          ) : (
            <p className="passo-sem-linhas">{x.estado === 'dispensada' ? 'Não rodou: nada no diário deste trecho.' : x.estado === 'pendente' ? 'Ainda não começou.' : x.estado === 'curso' ? 'Começando.' : 'Sem fatos no diário deste trecho.'}</p>
          )}
          {x.linhas.length > 0 || teste || diff !== null || padroes.length > 0 || verificacao ? (
            <details className="tecnico" open={semDiario || undefined}>
              <summary>ver técnico</summary>
              {x.numero !== null && x.estado !== 'dispensada' && <p className="u">{x.ultima}</p>}
              {x.estado !== 'pendente' && f && typeof f.comoProvar === 'string' && f.comoProvar.trim() && <p className="u">como provar: {f.comoProvar.trim()}</p>}
              {teste && <TesteDaFase teste={teste} />}
              {(padroes.length > 0 || verificacao) && <DetalheDaFase padroes={padroes} verificacao={verificacao} />}
              {diff !== null && (
                <button className="ver" onClick={() => aoVerDiff(diff)}>
                  ver diff
                </button>
              )}
              {x.linhas.length > 0 && (
                <ol className="passo-itens">
                  {agruparSubitens(subitensDoPasso(x.linhas)).map((g) =>
                    g.itens.length > 1 ? (
                      <GrupoDoPasso key={g.id} g={g} nova={g.itens[g.itens.length - 1]!.linha.seq >= desdeVivo} />
                    ) : (
                      <SubitemDoPasso key={g.id} s={g.itens[0]!} nova={g.itens[0]!.linha.seq >= desdeVivo} perguntaAberta={perguntaAberta} emCurso={fasesCorrendo} agora={agora} />
                    )
                  )}
                </ol>
              )}
            </details>
          ) : null}
        </div>
      )}
    </li>
  )
}

/**
 * 01/11: um subitem do passo — agente · o que · hora, recuado sob o passo para ler como item dele. Clicar abre o detalhe:
 * a ferramenta com o resultado, ou a linha inteira como a Frequência a desenhava (a fala completa, o cartão, o review).
 */
const quemDoSub = (q: Subitem['quem']) => (q === 'duble' ? 'Dublê' : ATOR[q])

/** O estado e a duração de uma ferramenta, curtos: "ok · 2 s", "falhou", "rodando". */
function estadoDaFerramenta(i: NonNullable<Subitem['item']>): string | null {
  if (i.ok === undefined && i.ms == null) return null
  return `${i.ok === false ? 'falhou' : i.ok === true ? 'ok' : 'rodando'}${i.ms != null ? ` · ${dur(i.ms)}` : ''}`
}

function SubitemDoPasso({ s, nova, perguntaAberta, emCurso, agora }: { s: Subitem; nova: boolean; perguntaAberta: string | null; emCurso: Set<number>; agora: number }) {
  const [aberto, setAberto] = useState(false)
  const aguarda = s.linha.tipo === 'pergunta' && perguntaAberta === s.linha.perguntaId
  // 03/11: sem nada além do que a linha mostra, ela não abre (abrir repetia o próprio título).
  const abre = temDetalhe(s)
  const estado = s.item ? estadoDaFerramenta(s.item) : null
  const conteudo = (
    <>
      <span className="sub-quem">{quemDoSub(s.quem)}</span>
      <span className="sub-oque" title={s.oque}>
        {s.oque}
        {aguarda && <em> · aberta: responda na gaveta</em>}
      </span>
      <span className="sub-hora">
        {estado && !abre && <small>{estado} · </small>}
        {hora(s.em)}
      </span>
    </>
  )
  return (
    <li className={`subitem${nova ? ' chegou' : ''}${aberto ? ' aberto' : ''}`} data-falha={s.falha || undefined} data-fala={s.fala || undefined}>
      {abre ? (
        <button className="sub-alvo" aria-expanded={aberto} onClick={() => setAberto((a) => !a)}>
          {conteudo}
        </button>
      ) : (
        <div className="sub-alvo sub-fixo">{conteudo}</div>
      )}
      {abre && aberto && (
        <div className="sub-detalhe">
          {s.item ? (
            <p className="sub-ferramenta">
              <b>{s.item.nome}</b> <code>{s.item.alvo}</code>
              {(s.item.ok !== undefined || s.item.ms != null) && (
                <small>
                  {' · '}
                  {s.item.ok === false ? 'falhou' : s.item.ok === true ? 'ok' : 'rodando'}
                  {s.item.ms != null ? ` · ${dur(s.item.ms)}` : ''}
                </small>
              )}
              {s.item.resumo && <code className="ferr-resumo">{s.item.resumo}</code>}
            </p>
          ) : (
            <ol className="passo-linhas">
              <LinhaDaFrequencia l={s.linha} nova={false} perguntaAberta={perguntaAberta} emCurso={emCurso} agora={agora} />
            </ol>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * 03/11 (pedido do Jean): a sequência do mesmo agente numa linha só — "4 passos" e o que cada um fez, em fila —, que abre
 * mostrando os passos na ordem: hora, o que fez, como terminou e, quando há, o começo da saída.
 */
function GrupoDoPasso({ g, nova }: { g: GrupoDeSubitens; nova: boolean }) {
  const [aberto, setAberto] = useState(false)
  const falha = g.itens.some((s) => s.falha)
  const resumo = g.itens.map((s) => s.oque).join(' · ')
  return (
    <li className={`subitem sub-grupo${nova ? ' chegou' : ''}${aberto ? ' aberto' : ''}`} data-falha={falha || undefined}>
      <button className="sub-alvo" aria-expanded={aberto} onClick={() => setAberto((a) => !a)}>
        <span className="sub-quem">{quemDoSub(g.quem)}</span>
        <span className="sub-oque" title={resumo}>
          <b className="sub-conta">{g.itens.length} passos</b> {resumo}
        </span>
        <span className="sub-hora">{hora(g.itens[0]!.em)}</span>
      </button>
      {aberto && (
        <ol className="sub-sequencia">
          {g.itens.map((s) => {
            const estado = s.item ? estadoDaFerramenta(s.item) : null
            return (
              <li key={s.id} data-falha={s.falha || undefined}>
                <span className="sub-hora">{hora(s.em)}</span>
                <div className="sub-passo">
                  <code>{s.oque}</code>
                  {estado && <small> · {estado}</small>}
                  {s.item?.resumo && <code className="ferr-resumo">{s.item.resumo}</code>}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </li>
  )
}

/** As origens de uma fase de correção (G.29 §6 e bloco 1b): a etiqueta e a frase que a explica. */
const ORIGEM = {
  qa: { rotulo: 'QA', dica: 'Fase de correção aberta pela QA: um critério da SPEC não passou na prova' },
  review: { rotulo: 'REVIEW', dica: 'Fase de correção aberta pelo review final' },
  triagem: { rotulo: 'TRIAGEM', dica: 'Fase aberta pela Arquiteta ao decidir uma triagem do techlead' },
  techlead: { rotulo: 'TECHLEAD', dica: 'Fase de correção que o techlead abriu por conta própria: problema pequeno, dentro do que a atividade já tocou, sem triagem' }
} as const

const SITUACAO_DO_TESTE = { novo: 'novo', estendido: 'estendido', 'ja-coberto': 'já coberto' } as const

/** O teste que o techlead decidiu para a fase (28/10): "teste: <arquivo> · <caso> (<situação>)". */
function TesteDaFase({ teste }: { teste: TesteDecidido }) {
  const dica = [teste.redundancia && `Por que não é redundante: ${teste.redundancia}`, teste.comando && `Comando: ${teste.comando}`].filter(Boolean).join('\n')
  return (
    <p className="fase-teste" title={dica || undefined}>
      teste: <code>{teste.arquivo}</code> · {teste.caso}
      {teste.situacao && ` (${SITUACAO_DO_TESTE[teste.situacao]})`}
    </p>
  )
}

/** Os padrões do projeto que a fase segue e a verificação mecânica da última tentativa (G.29 bloco 1), recolhidos numa linha. */
function DetalheDaFase({ padroes, verificacao }: { padroes: string[]; verificacao: ReturnType<typeof verificacaoDaFase> }) {
  const partes = [padroes.length ? `${padroes.length} ${padroes.length === 1 ? 'padrão' : 'padrões'}` : '', verificacao ? 'verificação' : ''].filter(Boolean)
  return (
    <details className="fase-detalhe" data-falha={verificacao?.nova_falha || undefined}>
      <summary>{partes.join(' · ')}</summary>
      {padroes.length > 0 && (
        <ul aria-label="Padrões da fase">
          {padroes.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )}
      {verificacao && (
        <p className="verificacao" aria-label="Verificação do projeto">
          <span className="r">{verificacao.nova_falha ? 'falha nova' : 'verificação'}</span>
          {verificacao.resumo}
        </p>
      )}
    </details>
  )
}
