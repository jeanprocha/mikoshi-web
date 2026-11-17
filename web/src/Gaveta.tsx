// A gaveta de documentos: sai da direita sobre a mesa, com um véu atrás,
// só quando chamada (botão Documentos, tecla D ou "ver diff" numa fase).
// Fecha por Esc, pelo botão ou clicando no véu, e devolve o foco para quem a
// abriu. Enquanto aberta, a mesa fica inerte para o teclado e o leitor de tela.

import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { RespostaAnterior } from '../../compartilhado/repeticao.ts'
import type { TesteDaAtividade } from '../../compartilhado/teste.ts'
import type { EntradaDoDiario } from '../../compartilhado/diario.ts'
import type { Conteudo, Documento, Fase, ModeloDaQaNaTela, Pergunta, Qa } from '../../compartilhado/tipos.ts'
import { grupoDoDocumento, lerDiff, linhasDoGrupo, nomeDoDocumento, ORDEM_DO_TOPO, ORDEM_DOS_GRUPOS, resumoDoDiff, ROTULO_DO_GRUPO, secoesDoPrompt } from './diff.ts'
import { Diario, DocumentoPorSecoes, QuadroDoPlano, SECOES_QUE_IMPORTAM } from './Leitores.tsx'
import type { Quem } from '../../compartilhado/pedido.ts'
import { Pedido, rotuloDoPedido } from './Pedido.tsx'
import { Traco } from './Traco.tsx'
import type { CartaoDaAtividade } from '../../compartilhado/avisos.ts'
import { rotuloDoCartao } from './ResultadoDoCartao.tsx'

// Duas abas que não são arquivos (2026-10-22): o pedido que espera o Jean — SPEC, plano, merge, conclusão,
// pergunta, comando no servidor, cada um com o visual dele (docs/INTERACOES.md) — e o traço da atividade.
export const ABA_PEDIDO = '@pedido'
export const ABA_TRACO = '@traco'
/** 06/11: o diário da atividade (S1/S2 de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md). */
export const ABA_DIARIO = '@diario'
/** 09/11: um cartão já respondido, reaberto pelo "Ver na dock" do chat: `@cartao:<id>`. Só leitura. */
export const ABA_CARTAO = '@cartao:'
const ehVirtual = (c: string | null) => c === ABA_PEDIDO || c === ABA_TRACO || c === ABA_DIARIO || !!c?.startsWith(ABA_CARTAO)

export function Gaveta(props: { aberta: boolean; /** 06/11: o diário (níveis 1 e 2), as fases e a frase de cada uma, para o Diário e o quadro do plano. */ diario: readonly EntradaDoDiario[]; fases: readonly Fase[]; resumoDoPlano: Record<number, string>; /** 06/11 (plano por tópicos). */ topicosDoPlano?: Record<number, { faz: string; exemplo: string; como: string }>; objetivo?: string | null; criterios?: readonly { id: string; texto: string }[]; slug: string; titulo: string; doc: string | null; pergunta: Pergunta | null; /** 17/11: o cartão que o CHAT da atividade abriu (a permissão que o Claude Code pede). Vem para a dock, acima do cartão da atividade: enquanto o Jean não o responde, o chat não recomenda nada. */ doChat?: { pergunta: Pergunta; chave: string; quem?: Quem; anterior?: RespostaAnterior | null } | null; /** 30/10: quem pediu (a tela lê da Frequência). */ quem?: Quem; /** A última resposta do Jean na atividade: o cartão avisa se ele a repete. */ anterior?: RespostaAnterior | null; /** G.29: o `qa.json` da atividade, para o cartão do merge mostrar a prova. */ qa?: Qa | null; /** 28/10: o modelo da QA que o plano.json decidiu, para o cartão do plano. */ modeloDaQa?: ModeloDaQaNaTela | null; /** G30: a marca de teste da atividade, que o cartão usa (dublê, merge sem aprovar). */ teste?: TesteDaAtividade | null; /** 09/11: os cartões da atividade com a resposta, para reabrir um já respondido. */ cartoes?: readonly CartaoDaAtividade[]; aoEscolher: (caminho: string) => void; aoFechar: () => void }) {
  const [docs, setDocs] = useState<Documento[] | null>(null)
  const [conteudo, setConteudo] = useState<Conteudo | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const fechar = useRef<HTMLButtonElement>(null)

  // A lista é relida a cada abertura: durante a atividade, SPEC, PLAN e diffs novos aparecem.
  useEffect(() => {
    if (!props.aberta) return
    let vivo = true
    fetch(`/api/atividades/${props.slug}/documentos`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Documento[]) => vivo && setDocs(d))
      .catch(() => vivo && setErro('Não consegui listar os documentos.'))
    requestAnimationFrame(() => fechar.current?.focus())
    return () => {
      vivo = false
    }
  }, [props.aberta, props.slug])

  // Quantos alertas o traço tem (2026-10-23): aparece no botão da aba, para não depender de abrir o traço.
  const [alertas, setAlertas] = useState(0)
  useEffect(() => {
    if (!props.aberta) return
    let vivo = true
    fetch(`/api/atividades/${props.slug}/traco`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { alertas?: string[] } | null) => vivo && setAlertas(d?.alertas?.length ?? 0))
      .catch(() => undefined)
    return () => {
      vivo = false
    }
  }, [props.aberta, props.slug])

  // 06/11: sem pedido aberto, a gaveta abre no Diário (o que aconteceu), não no primeiro arquivo.
  const doChat = props.doChat ?? null
  const atual = props.doc ?? (props.pergunta || doChat ? ABA_PEDIDO : ABA_DIARIO)
  const respondido = atual.startsWith(ABA_CARTAO) ? (props.cartoes?.find((c) => c.id === atual.slice(ABA_CARTAO.length) && c.pergunta && c.resposta) ?? null) : null
  // 06/11 (pedido do Jean): o que é da Mikoshi mora numa pasta só, que abre em seções. Sem escolha dele, a pasta fica aberta
  // quando o documento aberto é dela; abrir um documento do topo a fecha.
  const grupoDoAtual = atual && !ehVirtual(atual) ? grupoDoDocumento(atual) : atual === ABA_TRACO ? 'mikoshi' : null
  const [escolhido, setEscolhido] = useState<boolean | undefined>(undefined)
  const pastaAberta = escolhido ?? (grupoDoAtual !== null && grupoDoAtual !== 'principal')
  useEffect(() => setEscolhido(undefined), [atual])
  const daMikoshi = docs ? docs.filter((d) => grupoDoDocumento(d.caminho) !== 'principal') : []
  const doTopo = docs ? docs.filter((d) => grupoDoDocumento(d.caminho) === 'principal').sort((a, b) => ORDEM_DO_TOPO.indexOf(a.caminho) - ORDEM_DO_TOPO.indexOf(b.caminho)) : []
  useEffect(() => {
    if (!props.aberta || !atual || ehVirtual(atual)) return
    let vivo = true
    setConteudo(null)
    setErro(null)
    fetch(`/api/atividades/${props.slug}/documentos/${atual}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((c: Conteudo) => vivo && setConteudo(c))
      .catch(() => vivo && setErro(`Não consegui abrir ${atual}.`))
    return () => {
      vivo = false
    }
  }, [props.aberta, props.slug, atual])

  return (
    <>
      <div className="veu" aria-hidden="true" onClick={props.aoFechar} />
      <aside className="gaveta" id="gaveta" role="dialog" aria-modal="true" aria-label="Documentos" aria-hidden={!props.aberta}>
        <div className="gaveta-cab">
          <h2>
            Documentos<span className="sub">{props.titulo}</span>
          </h2>
          <button className="fechar" ref={fechar} onClick={props.aoFechar}>
            Fechar<kbd>Esc</kbd>
          </button>
        </div>
        <nav className="indice">
          {(props.pergunta || doChat) && (
            <button className="aba-pedido" aria-pressed={atual === ABA_PEDIDO} onClick={() => props.aoEscolher(ABA_PEDIDO)}>
              {props.pergunta ? rotuloDoPedido(props.pergunta, props.quem) : rotuloDoPedido(doChat!.pergunta, doChat!.quem)}
            </button>
          )}
          {respondido && (
            <button className="aba-pedido aba-respondido" aria-pressed="true">
              Respondido · {rotuloDoCartao(respondido.pergunta)}
            </button>
          )}
          <button className="aba-diario" aria-pressed={atual === ABA_DIARIO} onClick={() => props.aoEscolher(ABA_DIARIO)}>
            Diário
          </button>
          {doTopo.map((d) => (
            <button key={d.caminho} aria-pressed={d.caminho === atual} onClick={() => props.aoEscolher(d.caminho)}>
              {nomeDoDocumento(d.caminho)}
            </button>
          ))}
          {docs && (
            <button className="grupo-indice" aria-expanded={pastaAberta} aria-controls="grupo-painel" aria-current={(grupoDoAtual !== null && grupoDoAtual !== 'principal') || undefined} onClick={() => setEscolhido(!pastaAberta)} title="O que mostra como a Mikoshi trabalhou: juízo, achados, triagem, histórico, fases, prompts e dados">
              Mikoshi
              <span className="n">{daMikoshi.length + 1}</span>
              {alertas > 0 && <span className="alertas-do-traco">{alertas} alerta{alertas === 1 ? '' : 's'}</span>}
            </button>
          )}
          {pastaAberta && (
            <div className="grupo-painel" id="grupo-painel" role="group" aria-label="Documentos da Mikoshi">
              <div className="grupo-painel-cab">
                Mikoshi <span>{daMikoshi.length + 1}</span>
              </div>
              {ORDEM_DOS_GRUPOS.map((g) => {
                const doGrupo = daMikoshi.filter((d) => grupoDoDocumento(d.caminho) === g)
                if (doGrupo.length === 0 && g !== 'mikoshi') return null
                return (
                  <div key={g} className="grupo-secao">
                    <span className="grupo-secao-titulo">{ROTULO_DO_GRUPO[g]}</span>
                    {g === 'mikoshi' && (
                      <div className="grupo-linha sem-rotulo">
                        <div className="itens">
                          <button aria-pressed={atual === ABA_TRACO} onClick={() => props.aoEscolher(ABA_TRACO)}>
                            Traço{alertas > 0 ? ` · ${alertas} alerta${alertas === 1 ? '' : 's'}` : ''}
                          </button>
                        </div>
                      </div>
                    )}
                    {linhasDoGrupo(doGrupo.map((d) => d.caminho)).map((l, i) => (
                      <div key={l.rotulo ?? `soltos-${i}`} className={`grupo-linha${l.rotulo ? '' : ' sem-rotulo'}`}>
                        {l.rotulo && <span className="rotulo">{l.rotulo}</span>}
                        <div className="itens">
                          {l.itens.map((d) => (
                            <button key={d.caminho} aria-pressed={d.caminho === atual} title={nomeDoDocumento(d.caminho)} onClick={() => props.aoEscolher(d.caminho)}>
                              {d.nome}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              })}
            </div>
          )}
        </nav>
        <div className={`leitor${(atual === ABA_PEDIDO && (props.pergunta || doChat)) || respondido ? ' leitor-pedido' : ''}`}>
          {respondido ? (
            <Pedido copiavel respondido={respondido.resposta} plano={{ objetivo: props.objetivo ?? null, criterios: props.criterios ?? [], topicos: props.topicosDoPlano ?? {} }} key={respondido.id} slug={props.slug} pergunta={respondido.pergunta!} qa={props.qa} modeloDaQa={props.modeloDaQa} documentos={docs?.map((d) => d.caminho)} aoAbrirDocumento={props.aoEscolher} />
          ) : atual.startsWith(ABA_CARTAO) ? (
            <p className="vazio-indice">Este cartão não está no histórico da atividade.</p>
          ) : atual === ABA_PEDIDO ? (
            props.pergunta || doChat ? (
              <>
                {doChat && (
                  <section className="pedido-do-chat" aria-label="O chat desta atividade pede">
                    <p className="pedido-do-chat-nota">{props.pergunta ? 'O chat desta atividade parou para pedir isto. Enquanto você não responde, ele não recomenda o cartão abaixo.' : 'O chat desta atividade parou para pedir isto.'}</p>
                    <Pedido key={doChat.pergunta.id} slug={doChat.chave} pergunta={doChat.pergunta} caminho={`/api/conversas/${doChat.chave}/responder`} quem={doChat.quem} anterior={doChat.anterior} />
                  </section>
                )}
                {props.pergunta && (
                  <Pedido copiavel plano={{ objetivo: props.objetivo ?? null, criterios: props.criterios ?? [], topicos: props.topicosDoPlano ?? {} }} key={props.pergunta.id} slug={props.slug} pergunta={props.pergunta} quem={props.quem} anterior={props.anterior} qa={props.qa} modeloDaQa={props.modeloDaQa} teste={props.teste ?? null} documentos={docs?.map((d) => d.caminho)} aoAbrirDocumento={props.aoEscolher} aoResponder={props.aoFechar} />
                )}
              </>
            ) : (
              <p className="vazio-indice">Nada esperando você agora.</p>
            )
          ) : atual === ABA_TRACO ? (
            props.aberta && <Traco slug={props.slug} />
          ) : atual === ABA_DIARIO ? (
            <Diario entradas={props.diario} />
          ) : erro ? (
            <p className="vazio-indice">{erro}</p>
          ) : conteudo ? (
            conteudo.caminho === 'PLAN.md' ? (
              <QuadroDoPlano fases={props.fases} resumo={props.resumoDoPlano} topicos={props.topicosDoPlano ?? {}} objetivo={props.objetivo ?? null} criterios={props.criterios ?? []} conteudo={conteudo.conteudo} />
            ) : SECOES_QUE_IMPORTAM[conteudo.caminho] ? (
              <DocumentoPorSecoes key={conteudo.caminho} conteudo={conteudo.conteudo} filtro={SECOES_QUE_IMPORTAM[conteudo.caminho]!} />
            ) : (
              <Leitor c={conteudo} />
            )
          ) : atual ? (
            <p className="vazio-indice">Abrindo…</p>
          ) : null}
        </div>
      </aside>
    </>
  )
}

export function Leitor({ c }: { c: Conteudo }) {
  const meta = (
    <div className="meta">
      <span>{c.caminho}</span>
      <span>{(c.bytes / 1024).toFixed(1)} KB</span>
      {c.cortado && <span>mostrando os primeiros 2 MB</span>}
    </div>
  )
  if (c.tipo === 'diff') {
    const ls = lerDiff(c.conteudo)
    const r = resumoDoDiff(ls)
    return (
      <>
        {meta}
        <div className="diff">
          <div className="meta">
            <span className="mais">+{r.mais}</span>
            <span className="menos">−{r.menos}</span>
            <span>
              {r.arquivos} {r.arquivos === 1 ? 'arquivo' : 'arquivos'}
            </span>
          </div>
          {ls.map((l, i) =>
            l.t === 'arquivo' ? (
              <div key={i} className="arq">
                {l.s}
              </div>
            ) : l.t === 'trecho' ? (
              <div key={i} className="trecho">
                {l.s || '·'}
              </div>
            ) : (
              <div key={i} className={`l ${l.t}`}>
                <i>{l.t === 'menos' ? l.a : l.b}</i>
                <b>{l.t === 'mais' ? '+' : l.t === 'menos' ? '−' : ''}</b>
                <span>{l.s}</span>
              </div>
            )
          )}
        </div>
      </>
    )
  }
  if (c.tipo === 'json' || c.tipo === 'jsonl') {
    let texto = c.conteudo
    try {
      texto = c.tipo === 'json' ? JSON.stringify(JSON.parse(c.conteudo), null, 2) : c.conteudo.split('\n').filter(Boolean).map((l) => JSON.stringify(JSON.parse(l), null, 2)).join('\n\n')
    } catch {
      // mostra cru se não for JSON válido
    }
    return (
      <>
        {meta}
        <pre className="json">{texto}</pre>
      </>
    )
  }
  // Item 19: um prompt é texto que o modelo leu, não prosa para o Jean: mono, com as seções recolhíveis.
  if (c.caminho.startsWith('prompts/'))
    return (
      <>
        {meta}
        <LeitorDePrompt texto={c.conteudo} />
      </>
    )
  if (c.tipo === 'markdown')
    return (
      <>
        {meta}
        <div className="doc">
          <Markdown remarkPlugins={[remarkGfm]}>{c.conteudo}</Markdown>
        </div>
      </>
    )
  return (
    <>
      {meta}
      <pre className="json">{c.conteudo}</pre>
    </>
  )
}

/**
 * O leitor de um `prompts/*.md` (item 19): o que vem antes do primeiro `## ` fica à vista; cada seção (`## System prompt`,
 * `## Prompt de abertura`…) é um `details` recolhido com o título e o tamanho. Com uma seção só, ela nasce aberta.
 */
function LeitorDePrompt({ texto }: { texto: string }) {
  const { cabeca, secoes } = secoesDoPrompt(texto)
  return (
    <div className="prompt">
      {cabeca && <pre className="json">{cabeca}</pre>}
      {secoes.map((s, i) => (
        <details key={i} className="prompt-secao" open={secoes.length === 1}>
          <summary>
            {s.titulo}
            <span className="pm">{s.linhas === 1 ? '1 linha' : `${s.linhas} linhas`}</span>
          </summary>
          <pre className="json">{s.corpo}</pre>
        </details>
      ))}
    </div>
  )
}
