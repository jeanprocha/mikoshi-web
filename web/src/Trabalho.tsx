// A mesa: a ficha grande da atividade aberta, o pedido dela quando espera o
// Jean e, embaixo, a frequência com a coluna da rota à direita: no topo o
// status da atividade (a bolinha verde, amarela ou vermelha), embaixo as fases
// em lista. A faixa AGORA saiu em 2026-10-20, a pedido do Jean: o status da
// coluna faz o papel dela. Clicar numa fase só filtra a frequência.
//
// O pedido (ok do plano ou pergunta) mora em Pedido.tsx; os documentos abrem
// na gaveta (Gaveta.tsx), chamada pelo botão ou por "ver diff".

import { useEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { correcoesDoTechleadDe, documentacoesDe, modeloDaQaDe, numeroDaDocumentacao, origemDaFase, padroesDaFase, papelDe, TETO_DE_CORRECOES_DO_TECHLEAD, testeDecididoDe, verificacaoDaFase } from '../../compartilhado/agentes.ts'
import { type DocumentacaoFeita, ESTADOS_ATIVOS, type Fase, type ModeloDaQaNaTela, type Pendencia, type PreviewAtivo, type ResumoProjeto, type TesteDecidido, type Triagem } from '../../compartilhado/tipos.ts'
import { type Ator, ehMecanica, type Linha, medidasDasFases } from '../../compartilhado/linhas.ts'
import { ATORES_DO_FILTRO, atorDaLinha, pernasDe } from '../../compartilhado/pernas.ts'
import { decidirSinal } from '../../compartilhado/sinal.ts'
import type { Conexao, DetalheCompleto } from './dados.ts'
import { AcoesDaRegistrada } from './AcoesDaRegistrada.tsx'
import { Frequencia } from './Frequencia.tsx'
import { rotuloDoPedido } from './Pedido.tsx'
import { aceitaRecado, BotoesDoRecado, type ModoDoRecado, RecadoDaAtividade } from './RecadoDaAtividade.tsx'
import { ATOR, ESTADO, modeloCurto, projeto, relogio, sigla, usd } from './formatos.ts'
import { ROTULO_ATE, ROTULO_DESDE, type TesteDaAtividade } from '../../compartilhado/teste.ts'
import { LinkDaRegua, SeloTeste } from './Teste.tsx'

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
  /** Abre a aba de outra atividade (a casca que "Assumir agora" cria). */
  aoAbrirAtividade: (slug: string) => void
  /** Relê a lista e os projetos depois de assumir ou cancelar. */
  aoMudar: () => void
  /** Do resumo do projeto: se a sessão da Arquiteta está de pé, e se a última caiu com erro. */
  arquiteta?: ResumoProjeto['arquiteta']
  falhou?: ResumoProjeto['falhou']
}

/**
 * O status da atividade numa bolinha (pedido do Jean, 2026-10-20):
 * verde, ela está trabalhando e tudo certo; amarelo, parada esperando o Jean;
 * vermelho, erro (a sessão caiu, ou a atividade diz que roda e a sessão não
 * está de pé sem nada perguntado); neutro, acabou ou nem começou.
 */
export type Sinal = {
  cor: 'verde' | 'amarelo' | 'vermelho' | 'neutro'
  rotulo: string
  /** O que se espera do Jean, ou o erro. */
  motivo: string | null
  /** A fase em curso, quando há (em verde, amarelo e vermelho). */
  fase: string | null
  /** Desde quando a fase em curso roda: o relógio do bloco. */
  desde: string | null
}

function sinalDaAtividade(d: DetalheCompleto, medidas: ReturnType<typeof medidasDasFases>, arquiteta: Props['arquiteta'], falhou: Props['falhou']): Sinal {
  const r = d.resumo
  const emCurso = d.atividade.fases.find((f) => f.estado === 'em-curso') ?? null
  // A cor e o texto vêm de compartilhado/sinal.ts, o mesmo que pinta a bolinha da aba.
  const x = decidirSinal({ estado: r.estado, respondida: r.respondida, pergunta: d.pergunta, falhou: falhou ?? null, arquiteta, temFase: emCurso !== null, rotuloDoEstado: ESTADO[r.estado] })
  return {
    cor: x.cor,
    rotulo: x.rotulo,
    motivo: x.motivo,
    fase: x.comFase && emCurso ? `Fase ${emCurso.numero} · ${emCurso.nome}` : null,
    desde: x.comFase && emCurso ? (medidas[String(emCurso.numero)]?.inicio ?? null) : null
  }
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

/** A escolha de ver o mecânico na Frequência fica no navegador, como a ficha aberta. */
const CHAVE_DETALHES = 'mikoshi.freq-detalhes'
function detalhesGuardados(): boolean {
  try {
    return localStorage.getItem(CHAVE_DETALHES) === '1'
  } catch {
    return false
  }
}

export function Trabalho(p: Props) {
  const { detalhe, linhas, agora } = p
  const [detalhes, setDetalhes] = useState(detalhesGuardados)
  const mecanicas = linhas.filter(ehMecanica).length
  // O filtro por papel (item 22; em 28/10 virou uma seleção ao lado de "só marcos"): `null` é todos, senão um papel só.
  // Só os papéis que falam nesta atividade entram — um JSONL antigo não ganha PO/Tech/QA vazios. O Trabalho sobrevive à
  // troca de aba, então o filtro zera por slug.
  const [atores, setAtores] = useState<ReadonlySet<Ator> | null>(null)
  useEffect(() => setAtores(null), [detalhe.resumo.slug])
  const presentes = useMemo(() => {
    const s = new Set<Ator>()
    for (const perna of pernasDe(linhas)) {
      s.add(perna.papel)
      for (const l of perna.linhas) s.add(atorDaLinha(l, perna.papel))
    }
    return ATORES_DO_FILTRO.filter((a) => s.has(a))
  }, [linhas])
  const atorEscolhido = atores !== null && atores.size === 1 ? [...atores][0]! : null
  const escolherAtor = (a: string) => setAtores(a === '' ? null : new Set([a as Ator]))
  // O recado e o cancelamento (28/10): os botões ficam no cabeçalho, ao lado do Documentos, e o formulário abre abaixo
  // dele. `abertura` conta os cliques nos botões: cada um remonta o formulário em branco (é a chave dele).
  const [recado, setRecado] = useState<{ modo: ModoDoRecado; abertura: number }>({ modo: 'fechado', abertura: 0 })
  useEffect(() => setRecado({ modo: 'fechado', abertura: 0 }), [detalhe.resumo.slug])
  const abrirRecado = (m: 'recado' | 'cancelar') => setRecado((x) => ({ modo: m, abertura: x.abertura + 1 }))
  const mudarModoDoRecado = (modo: ModoDoRecado) => setRecado((x) => ({ ...x, modo }))
  const alternarDetalhes = () => {
    const novo = !detalhes
    setDetalhes(novo)
    try {
      localStorage.setItem(CHAVE_DETALHES, novo ? '1' : '0')
    } catch {
      // sem localStorage: vale só nesta visita
    }
  }
  const r = detalhe.resumo
  const a = detalhe.atividade
  const pergunta = detalhe.pergunta
  const medidas = medidasDasFases(linhas)
  const inicio = linhas.find((l) => l.em)?.em ?? a.criadaEm
  const fim = a.concluidaEm ? Date.parse(a.concluidaEm) : r.local === 'atividades' && r.estado !== 'registrada' ? agora : null
  const duracao = fim ? fim - Date.parse(inicio) : null
  const espera = pergunta !== null
  // O campo vem do atividade.json (chega pelo SSE). Ausente, inválido ou atividade que já acabou: sem ninguém com a bola.
  const comQuem = a.agente !== undefined && ESTADOS_ATIVOS.includes(r.estado) ? ATOR[papelDe(a.agente)] : null
  // G.29 bloco 1b: quantas correções o techlead abriu sozinho. Só existe quando a ponte gravou o campo (ele abriu ao menos uma).
  const correcoes = correcoesDoTechleadDe(a.correcoesDoTechlead)
  const noFechamento = r.estado === 'revisao' || r.estado === 'aguardando-merge' || r.estado === 'concluida'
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
            {/* G30: o selo fica ao lado do título, sempre à vista (recolhida ou aberta): rodada de teste não se confunde com trabalho de verdade. */}
            <div className="titulo-linha">
              <h1 title={aberta ? undefined : r.titulo}>{r.titulo}</h1>
              {r.teste && <SeloTeste teste={r.teste} />}
            </div>
            {aberta && (
              <>
                <div className="sub">
                  {ESTADO[r.estado]} · {r.slug}
                </div>
                {r.teste && <FichaDoTeste teste={r.teste} />}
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
              {/* G.29: quem está com a bola. Só atividade andando tem; a ponte antiga não grava o campo, e aí fica o traço. */}
              <div className="campo">
                <span>Com quem</span>
                <b title={comQuem ? 'O agente que conduz a atividade agora' : undefined}>{comQuem ?? '—'}</b>
              </div>
              {/* G.29 bloco 1b: as correções que o techlead abriu por conta própria, contra o teto acima do qual é triagem. */}
              {correcoes !== null && (
                <div className="campo">
                  <span>Correções do techlead</span>
                  <b title={`Fases de correção que o techlead abriu sozinho; acima de ${TETO_DE_CORRECOES_DO_TECHLEAD} é triagem`}>
                    {correcoes} de {TETO_DE_CORRECOES_DO_TECHLEAD}
                  </b>
                </div>
              )}
            </>
          )}
          <button className="expandir" onClick={() => setAberta((v) => !v)} aria-expanded={aberta} aria-controls="ficha-detalhes" aria-label={aberta ? 'Recolher os detalhes da atividade' : 'Ver os detalhes da atividade'} title={aberta ? 'Recolher os detalhes' : 'Estado, branches, tempo, custo e critérios'}>
            <span>{aberta ? 'Recolher' : 'Detalhes'}</span>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
            </svg>
          </button>
        </div>
        <div className="cab-acoes">
          <button className="chamar-pasta" onClick={() => p.aoChamarPasta()} aria-expanded={p.gavetaAberta} aria-controls="gaveta">
            <strong>
              Documentos<kbd>D</kbd>
            </strong>
            <span>{detalhe.documentos.length === 1 ? '1 arquivo' : `${detalhe.documentos.length} arquivos`}</span>
          </button>
          {/* Em andamento: um recado para a Arquiteta, ou o pedido de cancelamento, sem passar por um ok (2026-10-25). */}
          {aceitaRecado(r.estado, r.local) && <BotoesDoRecado modo={recado.modo} aoAbrir={abrirRecado} />}
        </div>
      </header>

      {aceitaRecado(r.estado, r.local) && <RecadoDaAtividade key={`${r.slug}-${recado.abertura}`} slug={r.slug} modo={recado.modo} aoMudarModo={mudarModoDoRecado} />}

      {/* O pedido mora na gaveta (2026-10-22); aqui fica só o aviso que leva até ele. */}
      {pergunta && (
        <button className="pedido-aviso" onClick={() => p.aoChamarPasta('@pedido')}>
          <strong>Esperando você</strong>
          <span>{rotuloDoPedido(pergunta)}</span>
          <em>abrir</em>
        </button>
      )}

      {/* G.29: a triagem aberta (o techlead pediu, a Arquiteta decide) e o que o fechamento deixou para depois. */}
      <TriagemAberta triagem={detalhe.triagem ?? null} />
      {/* 28/10: o modelo que a Arquiteta decidiu para a QA (e, no Haiku, o porquê) e o preview de pé que ela usa. */}
      <QaDaFicha modelo={modeloDaQaDe(a.qa) ?? detalhe.planoQa ?? null} preview={detalhe.preview ?? null} />
      {noFechamento && <Pendencias itens={detalhe.pendencias ?? null} aoAbrir={p.aoAbrirAtividade} />}
      {/* G.29 bloco 1b: o que a Arquiteta documentou por `documentar`, sem fase — sem isto não deixaria rastro na mesa. */}
      {noFechamento && <Documentacoes itens={documentacoesDe(a.documentacoes)} diffs={detalhe.documentos.map((d) => d.caminho)} aoVerDiff={(c) => p.aoChamarPasta(c)} />}

      {/* Registrada: a decisão do Jean é assumir já ou cancelar (a Arquiteta só a assume quando ele manda). */}
      {r.estado === 'registrada' && r.local === 'atividades' && <AcoesDaRegistrada key={r.slug} slug={r.slug} apelido={r.apelido} titulo={r.titulo} arquiteta={p.arquiteta} aoAbrir={p.aoAbrirAtividade} aoMudar={p.aoMudar} />}

      <div className="corpo com-rota">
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
                <>
                  {linhas.length - (detalhes ? 0 : mecanicas)} registros
                  {mecanicas > 0 && (
                    <button onClick={() => alternarDetalhes()} aria-pressed={detalhes} title={detalhes ? 'Recolher o mecânico em "N passos mecânicos"' : `Mostrar os ${mecanicas} passos mecânicos em linha`}>
                      {detalhes ? 'só marcos' : 'tudo'}
                    </button>
                  )}
                </>
              )}
              {/* O filtro por papel (item 22): um papel só, ou todos. Só aparece com mais de um papel na frequência. */}
              {presentes.length > 1 && (
                <select className="papel" aria-label="Filtrar por papel" value={atorEscolhido ?? ''} onChange={(e) => escolherAtor(e.target.value)}>
                  <option value="">todos os papéis</option>
                  {presentes.map((a) => (
                    <option key={a} value={a}>
                      só {ATOR[a]}
                    </option>
                  ))}
                </select>
              )}
              {p.conexao === 'reconectando' && <span className="sem-conexao"> · sem conexão, tentando de novo</span>}
            </span>
          </div>
          <Frequencia
            linhas={linhas}
            fase={p.fase}
            desdeVivo={p.desdeVivo}
            perguntaAberta={pergunta?.id ?? null}
            pedido={pergunta ? rotuloDoPedido(pergunta) : null}
            estado={r.estado}
            detalhes={detalhes}
            alertaDeCadeia={detalhe.alertaDeCadeia}
            agora={agora}
            ativa={r.local === 'atividades' && ESTADOS_ATIVOS.includes(r.estado)}
            atores={atores}
            referenciaDoTeste={r.teste?.referencia ?? null}
          />
        </section>

        <Rota sinal={sinalDaAtividade(detalhe, medidas, p.arquiteta, p.falhou)} agora={agora} conexao={p.conexao} fases={a.fases} medidas={medidas} fase={p.fase} aoFiltrar={p.aoFiltrar} diffs={new Set(detalhe.documentos.filter((d) => d.tipo === 'diff').map((d) => d.caminho))} aoVerDiff={(n) => p.aoChamarPasta(`fases/fase-${n}.diff`)} />
      </div>
    </main>
  )
}

/**
 * O que a ficha aberta diz de uma rodada de teste (G30): que ela não faz merge, de que referência é, de onde parte e onde
 * para, o ritmo do dublê e, fechada, onde parou — com o caminho para a Régua, onde a medição é comparada com as outras.
 */
function FichaDoTeste({ teste }: { teste: TesteDaAtividade }) {
  return (
    <p className="ficha-teste">
      <b>Rodada de teste: sem merge.</b>{' '}
      <span>
        {teste.referencia} · parte de {ROTULO_DESDE[teste.desde]} · para em {ROTULO_ATE[teste.ate]}
        {teste.ritmoDoDubleMs !== null ? ` · dublê ${Math.round(teste.ritmoDoDubleMs / 1000)} s por cartão` : ''}
        {teste.paradoEm ? ` · parou em ${teste.paradoEm}` : ''}
      </span>{' '}
      <LinkDaRegua referencia={teste.referencia}>ver na Régua</LinkDaRegua>
    </p>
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
function Rota(p: { sinal: Sinal; agora: number; conexao: Conexao; fases: Fase[]; medidas: ReturnType<typeof medidasDasFases>; fase: number | null; aoFiltrar: (f: number | null) => void; diffs: Set<string>; aoVerDiff: (n: number) => void }) {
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
    <nav className="rota" aria-label="Status e fases">
      <section className="estado-atual" data-cor={p.sinal.cor} aria-live="polite" aria-label="Status da atividade">
        <div className="ea-linha">
          <span className="bolinha" aria-hidden="true" />
          <strong>{p.sinal.rotulo}</strong>
          {p.sinal.desde && <span className="ea-tempo" title="Há quanto tempo a fase em curso roda">{relogio(p.agora - Date.parse(p.sinal.desde))}</span>}
        </div>
        {p.sinal.motivo && <p>{p.sinal.motivo}</p>}
        {p.sinal.fase && <p className="ea-fase">{p.sinal.fase}</p>}
        {p.conexao === 'reconectando' && <p className="ea-aviso">Sem conexão com o servidor: o status pode estar velho.</p>}
      </section>
      <div className="rota-cab">
        <h2>Fases</h2>
        <span title="Fases concluídas de todas, e o tempo somado delas">{p.fases.length ? `${feitas}/${p.fases.length} · ${relogio(total)}` : '—'}</span>
      </div>
      {p.fases.length === 0 && <p className="rota-vazia">As fases aparecem aqui quando a Arquiteta definir o plano.</p>}
      <ol ref={lista} hidden={p.fases.length === 0}>
        {p.fases.map((f) => {
          const m = p.medidas[String(f.numero)]
          const tentativa = m?.tentativa ?? f.tentativa ?? 1
          const classe = f.estado === 'em-curso' ? 'curso' : f.estado === 'pendente' ? 'pendente' : 'feito'
          const estado = f.estado === 'ok' ? (m?.codigo === 0 ? 'passou' : 'ok') : f.estado === 'em-curso' ? 'em curso' : 'pendente'
          const origem = origemDaFase(f.origem)
          const padroes = padroesDaFase(f.padroes)
          const verificacao = verificacaoDaFase(f.verificacao)
          const teste = testeDecididoDe(f.testeDecidido)
          return (
            <li key={f.numero} className={`passo ${classe}${p.fase === f.numero ? ' ativo' : ''}`} aria-current={f.estado === 'em-curso' ? 'step' : undefined}>
              <button className="passo-alvo" aria-pressed={p.fase === f.numero} title={p.fase === f.numero ? 'Voltar a ver todas as fases na frequência' : `Mostrar só a fase ${f.numero} na frequência`} onClick={() => p.aoFiltrar(p.fase === f.numero ? null : f.numero)}>
                <span className="n">{f.numero}</span>
                <span className="t" title={typeof f.comoProvar === 'string' && f.comoProvar.trim() ? `Como provar: ${f.comoProvar.trim()}` : undefined}>
                  {f.nome}
                </span>
                <span className="m">
                  {typeof f.repositorio === 'string' && <span className="r">{f.repositorio}</span>}
                  {f.tipo === 'ambiente' && (
                    <span className="r" title="Fase de ambiente: sem executor, a Arquiteta (ou você com ela) faz no servidor">
                      ambiente
                    </span>
                  )}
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
                  {/* G.29: a fase de correção diz de onde veio. A do plano é o normal e não ganha etiqueta. */}
                  {origem && (
                    <span className="tag origem" title={ORIGEM[origem].dica}>
                      {ORIGEM[origem].rotulo}
                    </span>
                  )}
                  {/* G.29 bloco 1: a verificação do projeto achou falha nova nesta tentativa — o techlead não fecha a fase assim. */}
                  {verificacao?.nova_falha && (
                    <span className="tag falha-nova" title={verificacao.resumo}>
                      falha nova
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
              {teste && <TesteDaFase teste={teste} />}
              {(padroes.length > 0 || verificacao) && <DetalheDaFase padroes={padroes} verificacao={verificacao} />}
            </li>
          )
        })}
      </ol>
    </nav>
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

/**
 * O teste que o techlead decidiu para a fase (28/10): "teste: <arquivo> · <caso> (<situação>)". É o que o dev escreve e roda — e
 * só isso —, então fica à vista na linha da fase; a justificativa de não ser redundante e o comando vão no título.
 */
function TesteDaFase({ teste }: { teste: TesteDecidido }) {
  const dica = [teste.redundancia && `Por que não é redundante: ${teste.redundancia}`, teste.comando && `Comando: ${teste.comando}`].filter(Boolean).join('\n')
  return (
    <p className="fase-teste" title={dica || undefined}>
      teste: <code>{teste.arquivo}</code> · {teste.caso}
      {teste.situacao && ` (${SITUACAO_DO_TESTE[teste.situacao]})`}
    </p>
  )
}

/**
 * O detalhe de uma fase na Rota (G.29 bloco 1): os padrões do projeto que ela segue (o que o dev lê e o techlead cobra) e a
 * verificação mecânica da última tentativa. Recolhido, numa linha: a Rota é uma lista e não pode crescer por fase.
 */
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

/**
 * As documentações que a Arquiteta escreveu por `documentar` no fechamento (G.29 bloco 1b): sem fase, então sem passo na
 * Rota — este bloco é o rastro delas na mesa, com o diff de cada uma na gaveta. Recolhido como as pendências.
 */
function Documentacoes({ itens, diffs, aoVerDiff }: { itens: DocumentacaoFeita[] | null; diffs: string[]; aoVerDiff: (caminho: string) => void }) {
  if (!itens || itens.length === 0) return null
  return (
    <details className="bloco-agente pendencias documentacoes" aria-label="Documentações da Arquiteta">
      <summary>
        <span className="quem">
          Documentação<b>{itens.length}</b>
        </span>
        <span className="titulos">{itens.map((x) => x.arquivos.join(', ')).join(' · ')}</span>
        <em>detalhes</em>
      </summary>
      <ul>
        {itens.map((x) => {
          const n = numeroDaDocumentacao(x.id)
          const diff = n !== null ? `fases/doc-${n}.diff` : null
          return (
            <li key={x.id}>
              <strong>
                {x.id} · {x.arquivos.map((arq, i) => (
                  <code key={i}>{arq}{i < x.arquivos.length - 1 ? ', ' : ''}</code>
                ))}
              </strong>
              <span className="tag" title={x.base === 'verdade' ? 'Base da verdade (docs/, README): entra com o seu ok no merge' : 'Base de conhecimento (docs/.IA, CLAUDE.md): dos agentes'}>
                {x.base === 'verdade' ? 'base da verdade' : 'base de conhecimento'}
              </span>
              {x.motivo && <p>{x.motivo}</p>}
              <small>
                {usd(x.custoUsd)}
                {diff && diffs.includes(diff) && (
                  <>
                    {' · '}
                    <button className="link" onClick={() => aoVerDiff(diff)}>
                      ver diff
                    </button>
                  </>
                )}
              </small>
            </li>
          )
        })}
      </ul>
    </details>
  )
}

/**
 * A triagem sem resposta: o techlead achou algo que não é dele decidir e a Arquiteta está resolvendo (G.29 §1). Com
 * resposta, nada aqui — a decisão fica na gaveta (Triagem). Contorno tracejado: é espera de um agente, não do Jean.
 */
function TriagemAberta({ triagem }: { triagem: Triagem | null }) {
  if (!triagem || triagem.resposta) return null
  return (
    <section className="bloco-agente triagem" aria-label="Triagem aberta">
      <div className="quem">Triagem aberta</div>
      <p>
        {triagem.motivo}
        {triagem.fase !== null && <small> · fase {triagem.fase}</small>}
      </p>
      <small>{triagem.bloqueia ? 'Bloqueia um critério: o techlead espera a Arquiteta decidir.' : 'A Arquiteta está decidindo o que fazer com isto.'}</small>
    </section>
  )
}

/**
 * A QA da atividade numa linha (28/10): o modelo que a Arquiteta decidiu — Sonnet por padrão; Haiku só com o motivo escrito, porque
 * na rodada 0 da REIN a QA em Haiku errou em série — e o preview de pé em que ela prova. Some sem uma coisa nem outra.
 * `dePe` `false`: o registro existe, mas o processo do preview morreu; a tela diz isso em vez de oferecer o que não abre.
 */
function QaDaFicha({ modelo, preview }: { modelo: ModeloDaQaNaTela | null; preview: PreviewAtivo | null }) {
  if (!modelo && !preview) return null
  return (
    <section className="bloco-agente qa-ficha" aria-label="QA">
      {modelo && (
        <p className="qa-modelo" data-haiku={/haiku/i.test(modelo.modelo) || undefined}>
          <strong>QA em {modeloCurto(modelo.modelo)}</strong>
          {modelo.motivo && <span> — {modelo.motivo}</span>}
        </p>
      )}
      {preview && (
        <p className="qa-preview" data-de-pe={preview.dePe === false ? 'nao' : 'sim'} title={preview.subidoEm ? `Subido em ${preview.subidoEm}` : undefined}>
          {preview.dePe === false ? 'preview caiu (última entrada): ' : 'preview de pé: '}
          <code>{preview.entrada}</code>
        </p>
      )}
    </section>
  )
}

/**
 * O que o fechamento deixou para depois, com o motivo de cada uma e, quando virou atividade registrada, o caminho até ela.
 * Recolhido por padrão, só com os títulos numa linha: a Frequência é o assunto da mesa e este bloco não pode tomar a altura dela.
 */
function Pendencias({ itens, aoAbrir }: { itens: Pendencia[] | null; aoAbrir: (slug: string) => void }) {
  if (!itens || itens.length === 0) return null
  return (
    <details className="bloco-agente pendencias" aria-label="Pendências">
      <summary>
        <span className="quem">
          Pendências<b>{itens.length}</b>
        </span>
        <span className="titulos">{itens.map((x) => x.titulo).join(' · ')}</span>
        <em>motivos</em>
      </summary>
      <ul>
        {itens.map((x) => (
          <li key={x.id}>
            <strong>{x.titulo}</strong>
            <span className="tag" title="O nível do achado que originou a pendência">
              {x.nivel}
            </span>
            {x.motivo && <p>{x.motivo}</p>}
            {x.subAtividade && (
              <small>
                registrada como{' '}
                <button className="link" onClick={() => aoAbrir(x.subAtividade!)}>
                  {x.subAtividade}
                </button>
              </small>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}
