// A leitura no celular: a aba Ler (as atividades, uma por grupo, cada uma levando à lista dos documentos dela) e a tela dos
// documentos de UMA atividade (a lista, e o documento aberto). O conteúdo é lido pelos mesmos leitores da gaveta da mesa; o
// que muda aqui é a ordem (resumo primeiro, o resto numa dobra) e o tamanho do texto, em ler.css.

import { useEffect, useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ESTADOS_ATIVOS, type Conteudo, type Documento, type Resumo } from '../../../compartilhado/tipos.ts'
import type { DetalheCompleto } from '../dados.ts'
import { grupoDoDocumento, nomeDoDocumento, ORDEM_DO_TOPO, ORDEM_DOS_GRUPOS, ROTULO_DO_GRUPO } from '../diff.ts'
import { pede } from '../Ficha.tsx'
import { projeto, tamanhoCurto } from '../formatos.ts'
import { ABA_DIARIO, ABA_TRACO, Leitor } from '../Gaveta.tsx'
import { Diario, QuadroDoPlano, secoesDoMarkdown } from '../Leitores.tsx'
import { Traco } from '../Traco.tsx'
import { corDaLinha, Icone, Sigla, useDados, Barra, rotuloCurtoDoPedido } from './pecas.tsx'
import { Elo } from './rota.ts'
import './ler.css'

const SEM_RESUMOS: Resumo[] = []
/** Quantas atividades concluídas a aba Ler lista: o resto fica a um passo, pelo projeto. */
const CONCLUIDAS_NA_LISTA = 8

const dia = (iso: string | null | undefined) => {
  const t = Date.parse(iso ?? '')
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : null
}

// ------------------------------------------------------------------ a aba Ler

/** A aba Ler: as atividades que esperam você, as em curso e as concluídas mais recentes; cada uma leva aos documentos dela. */
export function Ler() {
  const { lista, erro } = useDados()
  const emCurso = lista?.emCurso ?? SEM_RESUMOS
  const backlog = lista?.backlog ?? SEM_RESUMOS

  const esperam = useMemo(() => emCurso.filter(pede), [emCurso])
  const andando = useMemo(() => emCurso.filter((a) => !pede(a) && ESTADOS_ATIVOS.includes(a.estado)), [emCurso])
  const concluidas = useMemo(
    () =>
      backlog
        .filter((a) => a.estado === 'concluida')
        .sort((a, b) => (Date.parse(b.concluidaEm ?? '') || 0) - (Date.parse(a.concluidaEm ?? '') || 0))
        .slice(0, CONCLUIDAS_NA_LISTA),
    [backlog]
  )
  const vazio = lista !== null && esperam.length + andando.length + concluidas.length === 0

  return (
    <div className="c-tela">
      <Barra titulo="Ler" lateral="documentos das atividades" />
      <div className="c-rolagem">
        <div className="c-miolo c-lista-fim">
          <h1 className="c-so-leitor" tabIndex={-1}>
            Ler
          </h1>
          {lista === null && (
            <p className="c-nota" role="status">
              {erro !== null ? `Não consegui falar com a Mikoshi (${erro}). Tento de novo em instantes.` : 'Carregando as atividades…'}
            </p>
          )}
          {vazio && <p className="c-nota">Nenhuma atividade ainda. Os documentos aparecem aqui quando você pedir a primeira.</p>}
          <Secao titulo="Esperam você" itens={esperam} estado={() => 'espera o seu ok'} />
          <Secao titulo="Em curso" itens={andando} estado={() => 'em curso'} />
          <Secao titulo="Concluídas" itens={concluidas} estado={(r) => `${r.respondida ? 'respondida' : r.encerradaSemCodigo ? 'encerrada sem código' : 'concluída'}${dia(r.concluidaEm) ? ` em ${dia(r.concluidaEm)}` : ''}`} />
        </div>
      </div>
    </div>
  )
}

function Secao({ titulo, itens, estado }: { titulo: string; itens: readonly Resumo[]; estado: (r: Resumo) => string }) {
  const { projetos } = useDados()
  if (itens.length === 0) return null
  return (
    <section aria-label={titulo}>
      <h2 className="c-titulo-secao">
        {titulo} <span>{itens.length}</span>
      </h2>
      {itens.map((r) => (
        <article key={r.slug} className={`c-grupo ${corDaLinha(r.apelido, projetos)}`}>
          <div className="c-parada__cab">
            <Sigla apelido={r.apelido} />
            <span>{projeto(r.apelido)}</span>
          </div>
          <h3>{r.titulo}</h3>
          <div className="c-docs">
            <Elo para={`/a/${r.slug}#docs`} className="c-doc">
              <span>
                <b>Documentos</b>
                <small className={r.perguntaAberta ? 'vez' : undefined}>
                  {estado(r)}
                  {r.perguntaAberta ? ` · ${rotuloCurtoDoPedido({ tipo: r.perguntaAberta.tipo }).toLowerCase()}` : ''}
                </small>
              </span>
              <Icone nome="segue" />
            </Elo>
          </div>
        </article>
      ))}
    </section>
  )
}

// ------------------------------------------------------------------ os documentos de uma atividade

const TIPO_DO_ARQUIVO: Record<Documento['tipo'], string> = { markdown: 'texto', diff: 'diff', json: 'dados', jsonl: 'dados', texto: 'texto' }

/** O endereço de um documento: o caminho vai codificado depois do `#` (a casca o decodifica ao ler o endereço). */
const enderecoDoDoc = (slug: string, caminho: string) => `/a/${slug}#doc=${encodeURIComponent(caminho)}`

const nomeNaTela = (caminho: string) => (caminho === ABA_DIARIO ? 'Diário' : caminho === ABA_TRACO ? 'Traço' : nomeDoDocumento(caminho))

/** A linha pequena de um documento: o tipo, o tamanho, a fase; SPEC e PLAN dizem também o que têm dentro. */
function fatosDoDoc(d: Documento, detalhe: DetalheCompleto): string {
  const f: string[] = []
  if (d.caminho === 'SPEC.md' && detalhe.atividade.criterios?.length) f.push(`${detalhe.atividade.criterios.length} critérios`)
  else if (d.caminho === 'PLAN.md' && detalhe.atividade.fases.length) f.push(`${detalhe.atividade.fases.length} fases`)
  else f.push(TIPO_DO_ARQUIVO[d.tipo])
  f.push(tamanhoCurto(d.bytes))
  if (d.fase !== null) f.push(`fase ${d.fase}`)
  return f.join(' · ')
}

/** Os documentos de uma atividade (`#docs` e `#doc=<caminho>`). */
export function DocumentosDaAtividade({ slug, detalhe, doc }: { slug: string; detalhe: DetalheCompleto; doc: string | null }) {
  // A chave refaz o estado (conteúdo, dobras abertas) e volta o texto ao topo a cada documento.
  return doc ? <DocumentoAberto key={doc} slug={slug} detalhe={detalhe} caminho={doc} /> : <ListaDeDocumentos slug={slug} detalhe={detalhe} />
}

function LinhaDoDoc({ slug, caminho, nome, fatos, destaque, dado }: { slug: string; caminho: string; nome: string; fatos: string; destaque?: boolean; dado?: boolean }) {
  return (
    <Elo para={enderecoDoDoc(slug, caminho)} className="c-doc">
      <span>
        <b>{nome}</b>
        <small className={[destaque ? 'vez' : '', dado ? 'c-dado' : ''].filter(Boolean).join(' ') || undefined}>{fatos}</small>
      </span>
      <Icone nome="segue" />
    </Elo>
  )
}

function ListaDeDocumentos({ slug, detalhe }: { slug: string; detalhe: DetalheCompleto }) {
  const { projetos } = useDados()
  const r = detalhe.resumo
  const docs = detalhe.documentos
  const doTopo = docs.filter((d) => grupoDoDocumento(d.caminho) === 'principal').sort((a, b) => ORDEM_DO_TOPO.indexOf(a.caminho) - ORDEM_DO_TOPO.indexOf(b.caminho))
  const entradasDiario = detalhe.diario?.length ?? 0

  return (
    <div className="c-tela">
      <Barra titulo="Documentos" lateral={docs.length === 1 ? '1 arquivo' : `${docs.length} arquivos`} voltarPara={`/a/${slug}`} />
      <div className="c-rolagem">
        <div className={`c-miolo c-lista-fim ${corDaLinha(r.apelido, projetos)}`}>
          <h1 className="c-so-leitor" tabIndex={-1}>
            Documentos de {r.titulo}
          </h1>
          <div className="c-grupo">
            <div className="c-parada__cab">
              <Sigla apelido={r.apelido} />
              <span>{projeto(r.apelido)}</span>
            </div>
            <h2>{r.titulo}</h2>
          </div>

          <div className="c-docs">
            <LinhaDoDoc slug={slug} caminho={ABA_DIARIO} nome="Diário" fatos={entradasDiario > 0 ? `o que aconteceu · ${entradasDiario} fatos` : 'o que aconteceu'} />
            {doTopo.map((d) => (
              <LinhaDoDoc key={d.caminho} slug={slug} caminho={d.caminho} nome={nomeNaTela(d.caminho)} fatos={fatosDoDoc(d, detalhe)} dado />
            ))}
          </div>

          {/* O que mostra como a Mikoshi trabalhou fica recolhido por grupo: uma atividade longa passa de 60 arquivos de fase. */}
          {ORDEM_DOS_GRUPOS.map((g) => {
            const doGrupo = docs.filter((d) => grupoDoDocumento(d.caminho) === g).sort(porFaseENome)
            const comTraco = g === 'mikoshi'
            if (doGrupo.length === 0 && !comTraco) return null
            return (
              <details key={g} className="c-dobra c-dobra--grupo">
                <summary>
                  <span>{ROTULO_DO_GRUPO[g]}</span>
                  <small>{doGrupo.length + (comTraco ? 1 : 0)}</small>
                  <Icone nome="abre" />
                </summary>
                <div className="c-docs c-docs--solto">
                  {comTraco && <LinhaDoDoc slug={slug} caminho={ABA_TRACO} nome="Traço" fatos="alertas e conferências da atividade" />}
                  {doGrupo.map((d) => (
                    <LinhaDoDoc key={d.caminho} slug={slug} caminho={d.caminho} nome={nomeNaTela(d.caminho)} fatos={fatosDoDoc(d, detalhe)} dado />
                  ))}
                </div>
              </details>
            )
          })}
          {docs.length === 0 && <p className="c-nota">Esta atividade ainda não tem arquivos, só o diário.</p>}
        </div>
      </div>
    </div>
  )
}

/** Dentro de um grupo, por número de fase e depois pelo nome: as fases ficam em ordem e cada diff vem junto do review dela. */
function porFaseENome(a: Documento, b: Documento) {
  return (a.fase ?? Infinity) - (b.fase ?? Infinity) || nomeDoDocumento(a.caminho).localeCompare(nomeDoDocumento(b.caminho), 'pt-BR', { numeric: true })
}

function DocumentoAberto({ slug, detalhe, caminho }: { slug: string; detalhe: DetalheCompleto; caminho: string }) {
  const { projetos } = useDados()
  const r = detalhe.resumo
  const virtual = caminho === ABA_DIARIO || caminho === ABA_TRACO
  const [conteudo, setConteudo] = useState<Conteudo | null>(null)
  const [erro, setErro] = useState(false)
  const [tentativa, setTentativa] = useState(0)
  const nome = nomeNaTela(caminho)

  // Como a gaveta: o conteúdo vem do servidor, que corta o arquivo em 2 MB (`cortado`).
  useEffect(() => {
    if (virtual) return
    let vivo = true
    setConteudo(null)
    setErro(false)
    fetch(`/api/atividades/${slug}/documentos/${caminho}`)
      .then((resp) => (resp.ok ? resp.json() : Promise.reject(new Error(String(resp.status)))))
      .then((c: Conteudo) => vivo && setConteudo(c))
      .catch(() => vivo && setErro(true))
    return () => {
      vivo = false
    }
  }, [slug, caminho, virtual, tentativa])

  const lateral = virtual ? undefined : conteudo ? `${TIPO_DO_ARQUIVO[conteudo.tipo]} · ${tamanhoCurto(conteudo.bytes)}` : undefined
  const objetivo = typeof detalhe.atividade.objetivo === 'string' ? detalhe.atividade.objetivo : null

  return (
    <div className="c-tela">
      <Barra titulo={nome} lateral={lateral} lateralEhDado voltarPara={`/a/${slug}#docs`} />
      <div className="c-rolagem">
        <article className={`c-miolo c-leitura c-ler ${corDaLinha(r.apelido, projetos)}`}>
          <h1 tabIndex={-1}>
            <Sigla apelido={r.apelido} como="img" /> {r.titulo}
          </h1>
          {caminho === ABA_DIARIO ? (
            <Diario entradas={detalhe.diario ?? []} />
          ) : caminho === ABA_TRACO ? (
            <Traco slug={slug} />
          ) : erro ? (
            <div className="c-nota" role="alert">
              <p>Não consegui abrir {nome}. Confira a conexão e tente de novo.</p>
              <button type="button" className="c-botao c-botao--menor c-botao--larga" onClick={() => setTentativa((n) => n + 1)}>
                Tentar de novo
              </button>
            </div>
          ) : !conteudo ? (
            <p className="c-nota" role="status">
              Abrindo {nome}…
            </p>
          ) : conteudo.caminho === 'PLAN.md' ? (
            <div className="c-leitor">
              <QuadroDoPlano fases={detalhe.atividade.fases} resumo={detalhe.resumoDoPlano ?? {}} topicos={detalhe.topicosDoPlano ?? {}} objetivo={objetivo} criterios={detalhe.atividade.criterios ?? []} conteudo={conteudo.conteudo} />
            </div>
          ) : conteudo.tipo === 'markdown' && !conteudo.caminho.startsWith('prompts/') ? (
            <MarkdownEmDobras conteudo={conteudo.conteudo} cortado={conteudo.cortado} titulo={r.titulo} />
          ) : (
            // O diff rola de lado (linhas longas, sem quebra): quem rola tem de ser alcançável pelo teclado, e o leitor antigo não
            // põe foco nele. Quem rola é este invólucro, que ganha o foco e um nome.
            <div className="c-leitor" {...(conteudo.tipo === 'diff' ? { tabIndex: 0, role: 'region', 'aria-label': `Diff de ${nome}` } : {})}>
              <Leitor c={conteudo} />
            </div>
          )}
        </article>
      </div>
    </div>
  )
}

/**
 * Um markdown que abre pelo resumo: o que vem antes da primeira seção (`## `) fica à vista; a primeira seção vem aberta (na SPEC é o
 * Objetivo, o que se vem ler) e as outras são dobras fechadas, que
 * abre no lugar. Sem seções, o texto inteiro. O `#` do arquivo vira `##`: a tela já tem o seu `h1`.
 */
function MarkdownEmDobras({ conteudo, cortado, titulo }: { conteudo: string; cortado: boolean; titulo: string }) {
  const { cabeca, secoes } = useMemo(() => {
    const d = secoesDoMarkdown(conteudo)
    // A tela já abre com o título da atividade: o `# título` do documento, quando é o mesmo, não se repete logo abaixo.
    const igual = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()
    const m = /^\s*#[ \t]+(.+?)[ \t]*(?:\r?\n|$)/.exec(d.cabeca)
    return m && igual(m[1]!, titulo) ? { ...d, cabeca: d.cabeca.slice(m[0].length) } : d
  }, [conteudo, titulo])
  const comoH2 = { h1: 'h2' } as const
  return (
    <>
      {cabeca.trim() && (
        <div className="doc c-resumo-doc">
          <Markdown remarkPlugins={[remarkGfm]} components={comoH2}>
            {cabeca.trim()}
          </Markdown>
        </div>
      )}
      {secoes.map((s, i) => {
        const linhas = s.corpo.split('\n').filter((l) => l.trim()).length
        return (
          <details key={i} className="c-dobra" open={i === 0}>
            <summary>
              <span>{s.titulo}</span>
              <small>{linhas === 1 ? '1 linha' : `${linhas} linhas`}</small>
              <Icone nome="abre" />
            </summary>
            <div className="c-dobra__corpo">
              <div className="doc">
                <Markdown remarkPlugins={[remarkGfm]} components={comoH2}>
                  {s.corpo}
                </Markdown>
              </div>
            </div>
          </details>
        )
      })}
      {secoes.length === 0 && !cabeca.trim() && <p className="c-nota">O documento está vazio.</p>}
      {cortado && <p className="c-nota">Mostrando só os primeiros 2 MB do arquivo.</p>}
    </>
  )
}
