// A mesa: a ficha grande da atividade aberta e, embaixo, a tela dividida ao meio (31/10, §11 R5 de
// docs/CONVERSA-NA-WEB.md): à esquerda a Conversa da atividade — o Claude Code que nasceu com ela, na pasta do projeto —
// e à direita a Linha de passos: o status da atividade (a bolinha verde, amarela ou vermelha), o aviso do pedido que
// espera o Jean e a lista de passos (uma linha por perna e uma por fase), que abre e mostra o que a Frequência mostrava
// daquele trecho. A Frequência inteira e a Rota saíram daqui.
//
// O pedido (ok do plano ou pergunta) mora em Pedido.tsx; os documentos abrem
// na gaveta (Gaveta.tsx), chamada pelo botão ou por "ver diff".

import { useEffect, useMemo, useState } from 'react'
import { documentacoesDe, numeroDaDocumentacao } from '../../compartilhado/agentes.ts'
import { type DocumentacaoFeita, ESTADOS_ATIVOS, type ResumoProjeto } from '../../compartilhado/tipos.ts'
import { type Linha, medidasDasFases } from '../../compartilhado/linhas.ts'
import { passosDe } from '../../compartilhado/passos.ts'
import { decidirSinal } from '../../compartilhado/sinal.ts'
import type { Conexao, DadosDaConversa, DetalheCompleto } from './dados.ts'
import { AcoesDaRegistrada } from './AcoesDaRegistrada.tsx'
import { Conversa } from './Conversa.tsx'
import { LinhaDePassos } from './LinhaDePassos.tsx'
import { quemDoPedido } from '../../compartilhado/pedido.ts'
import { rotuloDoPedido } from './Pedido.tsx'
import { aceitaRecado, BotoesDoRecado, type ModoDoRecado, RecadoDaAtividade } from './RecadoDaAtividade.tsx'
import { ESTADO, projeto, relogio, usd } from './formatos.ts'
import { ROTULO_ATE, ROTULO_DESDE, type TesteDaAtividade } from '../../compartilhado/teste.ts'
import { LinkDaRegua, SeloTeste } from './Teste.tsx'

export type Props = {
  detalhe: DetalheCompleto
  linhas: readonly Linha[]
  desdeVivo: number
  conexao: Conexao
  agora: number
  /** §11 R4: a conversa desta atividade (`ca-<slug>`), que nasceu com ela. */
  conversa: DadosDaConversa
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
  const x = decidirSinal({ estado: r.estado, respondida: r.respondida, pergunta: d.pergunta, falhou: falhou ?? null, arquiteta, temFase: emCurso !== null, rotuloDoEstado: ESTADO[r.estado], agente: r.agente })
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

export function Trabalho(p: Props) {
  const { detalhe, linhas, agora } = p
  // O recado e o cancelamento (28/10): os botões ficam no cabeçalho, ao lado do Documentos, e o formulário abre abaixo
  // dele. `abertura` conta os cliques nos botões: cada um remonta o formulário em branco (é a chave dele).
  const [recado, setRecado] = useState<{ modo: ModoDoRecado; abertura: number }>({ modo: 'fechado', abertura: 0 })
  useEffect(() => setRecado({ modo: 'fechado', abertura: 0 }), [detalhe.resumo.slug])
  const abrirRecado = (m: 'recado' | 'cancelar') => setRecado((x) => ({ modo: m, abertura: x.abertura + 1 }))
  const mudarModoDoRecado = (modo: ModoDoRecado) => setRecado((x) => ({ ...x, modo }))
  const r = detalhe.resumo
  const a = detalhe.atividade
  const pergunta = detalhe.pergunta
  const medidas = medidasDasFases(linhas)
  const inicio = linhas.find((l) => l.em)?.em ?? a.criadaEm
  const fim = a.concluidaEm ? Date.parse(a.concluidaEm) : r.local === 'atividades' && r.estado !== 'registrada' ? agora : null
  const duracao = fim ? fim - Date.parse(inicio) : null
  const espera = pergunta !== null
  const ativa = r.local === 'atividades' && ESTADOS_ATIVOS.includes(r.estado)
  // A Linha de passos: as linhas da Frequência e as fases do plano, em passos (compartilhado/passos.ts).
  const passos = useMemo(() => passosDe(linhas, a.fases, medidas, ativa ? agora : null), [linhas, a.fases, ativa, ativa ? Math.floor(agora / 1000) : 0])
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
          {/* 28/10: só o nome do projeto — a sigla ao lado do nome era redundante (pedido do Jean). */}
          <div className="ind">{projeto(r.apelido)}</div>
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
              {/* 28/10: critérios, "com quem" e correções do techlead saíram da ficha (pedido do Jean): o selo da rota já diz quem
                  está com a bola, e os critérios e as correções vivem na frequência e no plano. */}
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

      {/* 29/10: os cartões "Triagem aberta" e "QA em <modelo>" saíram daqui a pedido do Jean — a triagem em curso já aparece na
          Frequência e na gaveta (Triagem), e o modelo da QA está no cartão do plano, onde ele decide. */}
      {/* G.29 bloco 1b: o que a Arquiteta documentou por `documentar`, sem fase — sem isto não deixaria rastro na mesa. */}
      {noFechamento && <Documentacoes itens={documentacoesDe(a.documentacoes)} diffs={detalhe.documentos.map((d) => d.caminho)} aoVerDiff={(c) => p.aoChamarPasta(c)} />}

      {/* Registrada: a decisão do Jean é assumir já ou cancelar (a Arquiteta só a assume quando ele manda). */}
      {r.estado === 'registrada' && r.local === 'atividades' && <AcoesDaRegistrada key={r.slug} slug={r.slug} apelido={r.apelido} titulo={r.titulo} arquiteta={p.arquiteta} aoAbrir={p.aoAbrirAtividade} aoMudar={p.aoMudar} />}

      {/* §11 R5: meio a meio — a Conversa da atividade à esquerda, a Linha de passos à direita. */}
      <div className="corpo dividido">
        <Conversa chave={`ca-${r.slug}`} dados={p.conversa} contexto={null} titulo="Conversa da atividade" descricao="Claude Code na pasta do projeto, com a pasta desta atividade à vista. Nasceu com ela." agora={agora} aoMudar={p.aoMudar} vazio={{ titulo: 'A conversa desta atividade ainda não começou.', texto: 'Escreva embaixo: a sessão sobe na VPS, na pasta do projeto, lendo a pasta desta atividade. Ela acompanha e explica; quem conduz é a Arquiteta.' }} />
        <LinhaDePassos passos={passos} sinal={sinalDaAtividade(detalhe, medidas, p.arquiteta, p.falhou)} agora={agora} conexao={p.conexao} pedido={pergunta ? rotuloDoPedido(pergunta, quemDoPedido(pergunta, linhas)) : null} aoAbrirPedido={() => p.aoChamarPasta('@pedido')} perguntaAberta={pergunta?.id ?? null} linhas={linhas} desdeVivo={p.desdeVivo} ativa={ativa} referenciaDoTeste={r.teste?.referencia ?? null} diffs={new Set(detalhe.documentos.filter((d) => d.tipo === 'diff').map((d) => d.caminho))} aoVerDiff={(n) => p.aoChamarPasta(`fases/fase-${n}.diff`)} />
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

