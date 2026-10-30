// A gaveta de documentos: sai da direita sobre a mesa, com um véu atrás,
// só quando chamada (botão Documentos, tecla D ou "ver diff" numa fase).
// Fecha por Esc, pelo botão ou clicando no véu, e devolve o foco para quem a
// abriu. Enquanto aberta, a mesa fica inerte para o teclado e o leitor de tela.

import { Fragment, useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { RespostaAnterior } from '../../compartilhado/repeticao.ts'
import type { TesteDaAtividade } from '../../compartilhado/teste.ts'
import type { Conteudo, Documento, ModeloDaQaNaTela, Pergunta, Qa } from '../../compartilhado/tipos.ts'
import { grupoDoDocumento, lerDiff, nomeDoDocumento, ORDEM_DOS_GRUPOS, resumoDoDiff, ROTULO_DO_GRUPO, secoesDoPrompt } from './diff.ts'
import type { Quem } from '../../compartilhado/pedido.ts'
import { Pedido, rotuloDoPedido } from './Pedido.tsx'
import { Traco } from './Traco.tsx'

// Duas abas que não são arquivos (2026-10-22): o pedido que espera o Jean — SPEC, plano, merge, conclusão,
// pergunta, comando no servidor, cada um com o visual dele (docs/INTERACOES.md) — e o traço da atividade.
export const ABA_PEDIDO = '@pedido'
export const ABA_TRACO = '@traco'
const ehVirtual = (c: string | null) => c === ABA_PEDIDO || c === ABA_TRACO

export function Gaveta(props: { aberta: boolean; slug: string; titulo: string; doc: string | null; pergunta: Pergunta | null; /** 30/10: quem pediu (a tela lê da Frequência). */ quem?: Quem; /** A última resposta do Jean na atividade: o cartão avisa se ele a repete. */ anterior?: RespostaAnterior | null; /** G.29: o `qa.json` da atividade, para o cartão do merge mostrar a prova. */ qa?: Qa | null; /** 28/10: o modelo da QA que o plano.json decidiu, para o cartão do plano. */ modeloDaQa?: ModeloDaQaNaTela | null; /** G30: a marca de teste da atividade, que o cartão usa (dublê, merge sem aprovar). */ teste?: TesteDaAtividade | null; aoEscolher: (caminho: string) => void; aoFechar: () => void }) {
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

  const atual = props.doc ?? (props.pergunta ? ABA_PEDIDO : (docs?.[0]?.caminho ?? null))
  // 29/10: os grupos do índice que o Jean abriu nesta gaveta (o grupo do documento aberto nasce aberto, sem precisar disto).
  const [gruposAbertos, setGruposAbertos] = useState<Set<string>>(() => new Set())
  const alternarGrupo = (g: string) =>
    setGruposAbertos((s) => {
      const n = new Set(s)
      if (n.has(g)) n.delete(g)
      else n.add(g)
      return n
    })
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
          {props.pergunta && (
            <button className="aba-pedido" aria-pressed={atual === ABA_PEDIDO} onClick={() => props.aoEscolher(ABA_PEDIDO)}>
              {rotuloDoPedido(props.pergunta, props.quem)}
            </button>
          )}
          {docs
            ?.filter((d) => grupoDoDocumento(d.caminho) === 'principal')
            .map((d) => (
              <button key={d.caminho} aria-pressed={d.caminho === atual} onClick={() => props.aoEscolher(d.caminho)}>
                {nomeDoDocumento(d.caminho)}
              </button>
            ))}
          {docs &&
            ORDEM_DOS_GRUPOS.map((g) => {
              const doGrupo = docs.filter((d) => grupoDoDocumento(d.caminho) === g)
              if (doGrupo.length === 0) return null
              const temOAtual = doGrupo.some((d) => d.caminho === atual)
              const aberto = temOAtual || gruposAbertos.has(g)
              // Botão + estado, e não <details>: com `display: contents` o conteúdo do details não vira item do flex no Chrome
              // (cai na mesma linha do rótulo). As abas do grupo aberto são filhas diretas do índice e tomam a linha inteira.
              return (
                <Fragment key={g}>
                  <button className="grupo-indice" aria-expanded={aberto} aria-current={temOAtual || undefined} onClick={() => alternarGrupo(g)}>
                    {ROTULO_DO_GRUPO[g]}
                    <span className="n">{doGrupo.length}</span>
                  </button>
                  {aberto && (
                    <div className="grupo-abas">
                      {doGrupo.map((d) => (
                        <button key={d.caminho} aria-pressed={d.caminho === atual} onClick={() => props.aoEscolher(d.caminho)}>
                          {nomeDoDocumento(d.caminho)}
                        </button>
                      ))}
                    </div>
                  )}
                </Fragment>
              )
            })}
          {docs && docs.length === 0 && <span className="vazio-indice">Ainda não há documentos nesta atividade.</span>}
          <button className="aba-traco" aria-pressed={atual === ABA_TRACO} onClick={() => props.aoEscolher(ABA_TRACO)}>
            Traço
            {alertas > 0 && <span className="alertas-do-traco">{alertas} alerta{alertas === 1 ? '' : 's'}</span>}
          </button>
        </nav>
        <div className={`leitor${atual === ABA_PEDIDO && props.pergunta ? ' leitor-pedido' : ''}`}>
          {atual === ABA_PEDIDO ? (
            props.pergunta ? (
              <Pedido key={props.pergunta.id} slug={props.slug} pergunta={props.pergunta} quem={props.quem} anterior={props.anterior} qa={props.qa} modeloDaQa={props.modeloDaQa} teste={props.teste ?? null} documentos={docs?.map((d) => d.caminho)} aoAbrirDocumento={props.aoEscolher} aoResponder={props.aoFechar} />
            ) : (
              <p className="vazio-indice">Nada esperando você agora.</p>
            )
          ) : atual === ABA_TRACO ? (
            props.aberta && <Traco slug={props.slug} />
          ) : erro ? (
            <p className="vazio-indice">{erro}</p>
          ) : conteudo ? (
            <Leitor c={conteudo} />
          ) : atual ? (
            <p className="vazio-indice">Abrindo…</p>
          ) : null}
        </div>
      </aside>
    </>
  )
}

function Leitor({ c }: { c: Conteudo }) {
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
            <span>+{r.mais}</span>
            <span>−{r.menos}</span>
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
