// O pedido da Arquiteta quando ela espera o Jean: o ok da SPEC, do plano ou do
// merge, ou uma pergunta. A resposta vai para o mesmo arquivo que o app da v1
// grava; quando a ponte lê, ela apaga a pergunta e o SSE tira este bloco da
// tela sozinho.
//
// Ok (SPEC, plano, merge): aprovar (comentário opcional) ou devolver
// (comentário obrigatório). Pergunta: cada opção é um botão com o porquê ao
// lado, a recomendada vem cheia, e o campo "outro" responde livre ou completa
// a opção escolhida.

import { type ReactElement, type RefObject, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { confirmacaoDoAprovar } from '../../compartilhado/cartao.ts'
import { rotulosDoGate } from '../../compartilhado/gate.ts'
import { BLOCO_DA_DOCUMENTACAO, type DocumentacaoDoCartao, extrairDocumentacaoDoMerge } from '../../compartilhado/merge.ts'
import { opcoesDe } from '../../compartilhado/opcoes.ts'
import { type Bloco, type Quem, quemDoPedido, type Refino, refinarPedido, rotuloCompletoDoPedido } from '../../compartilhado/pedido.ts'
import { type RespostaAnterior, repeteAResposta } from '../../compartilhado/repeticao.ts'
import { type EscolhaDaSpec, escolhasIniciais, LIMITE_RESPOSTA_DA_SPEC, respostasDaSpec, semSpecJunto, specDe } from '../../compartilhado/spec.ts'
import { alvoDoGate, ehGate, type ContratoDaSpec, type ModeloDaQaNaTela, type Pergunta, type PerguntaDaSpec, type ProvaPor, type Qa, type RepositorioDoMerge, type SpecDoGate } from '../../compartilhado/tipos.ts'
import { cartaoDoVigia, type TesteDaAtividade } from '../../compartilhado/teste.ts'
import { copiarTexto, IconeCopiar, textoVisivel } from './copiar.tsx'
import { type CorpoResposta, derrubarPreview, responder } from './dados.ts'
import { ATOR, hora, modeloCurto, relativo } from './formatos.ts'
import type { RespostaDoCartao } from '../../compartilhado/avisos.ts'
import { ResultadoDoCartao } from './ResultadoDoCartao.tsx'

const md = (t: string) => <Markdown remarkPlugins={[remarkGfm]}>{t}</Markdown>

type Estado = { fase: 'pronto' } | { fase: 'enviando' } | { fase: 'entregue' } | { fase: 'erro'; mensagem: string }

/** `caminho`: para responder fora de uma atividade (a pergunta solta de um projeto). */
/**
 * O nome do pedido na aba da gaveta e no aviso da mesa (docs/INTERACOES.md): o
 * tipo de interação, para o Jean saber o que o espera antes de abrir.
 */
// 30/10 (pedido do Jean): quem pediu e a natureza do pedido, juntos — "Techlead · Permissão · comando no servidor".
export function rotuloDoPedido(p: Pergunta, quem: Quem = 'plataforma'): string {
  return rotuloCompletoDoPedido(p, quem, ATOR)
}

/** O markdown do destaque quando o refino é um texto só (gates, perguntas); senão o texto inteiro. */
const textoDoDestaque = (r: Refino, inteiro: string): string => (r.blocos[0]?.tipo === 'texto' ? r.blocos[0].markdown : inteiro)

/**
 * `aoResponder`: chamado quando a resposta foi ENTREGUE (o servidor aceitou). A gaveta se fecha por ele (2026-10-24):
 * com a resposta dada não há mais nada a ler ali; o cartão seguinte, se vier, abre a gaveta de novo sozinho.
 * `anterior`: a última resposta do Jean nesta atividade (do histórico), para avisar quando ele manda o mesmo texto de novo.
 */
export function Pedido({ slug, pergunta, caminho, aoResponder, anterior, qa, modeloDaQa, documentos, aoAbrirDocumento, teste, quem: quemDito, copiavel = false, plano, respondido = null, entregar }: { /** 14/11 (casca do celular): quem entrega a resposta no lugar de `responder`. A casca segura o envio 5 s para dar chance de desfazer; se devolver `{ ok: false, erro: 'desfeito' }`, o cartão volta a ficar pronto, sem recusa na tela. Sem ele, o envio é imediato, como sempre foi. */ entregar?: typeof responder; /** 09/11: o cartão já foi respondido — reaberto pelo "Ver na dock" do chat, só para ler: sem campo nem botões, com o que o Jean fez no pé. */ respondido?: RespostaDoCartao | null; /** 06/11 (plano por tópicos): objetivo, critérios e tópicos das fases para o ok do plano. */ plano?: PlanoNoCartao | null; slug: string; pergunta: Pergunta; /** 05/11: o botão de copiar do cabeçalho; só na gaveta, onde o cartão tem a largura inteira. */ copiavel?: boolean; /** 30/10: quem pediu, quando a tela já sabe (a linha da Frequência); sem ele, o cartão deduz. */ quem?: Quem; /** G30: a marca de teste da atividade. Numa rodada de teste o dublê responde o cartão, e o do merge não tem o botão de aprovar. */ teste?: TesteDaAtividade | null; caminho?: string; aoResponder?: () => void; anterior?: RespostaAnterior | null; /** G.29: o veredito da QA (`qa.json`), que o ok do merge mostra ao lado do review. */ qa?: Qa | null; /** 28/10: o modelo da QA que o `plano.json` decidiu, que o ok do plano mostra; sem ele (plano antigo), o cartão não diz nada. */ modeloDaQa?: ModeloDaQaNaTela | null; /** Os arquivos da pasta da atividade, para o cartão só oferecer o que existe. */ documentos?: string[]; aoAbrirDocumento?: (caminho: string) => void }) {
  const gate = ehGate(pergunta.tipo)
  // 30/10: o refino do cartão — quem pediu, a natureza, o que o Jean precisa ver e o registro inteiro recolhido.
  const refino = refinarPedido(pergunta)
  const quem = quemDito ?? quemDoPedido(pergunta)
  // O ok do merge na base (docs/PLANO-MERGE-MULTI-REPO.md da v1): a lista do que entra em cada base vem estruturada.
  const merge = pergunta.tipo === 'gate-merge'
  const repos = merge && Array.isArray(pergunta.repositorios) ? pergunta.repositorios : []
  // G30: teste nunca faz merge. A guarda de verdade é da plataforma (ela devolve o cartão mesmo que alguém aprove); aqui a tela
  // só não oferece o botão que não pode funcionar.
  const semMerge = merge && !!teste
  // O ok da SPEC (docs/PLANO-GATE-SPEC.md da v1): a SPEC vem estruturada. No ok do
  // plano, ela vem junto quando é trivial, e aprovar marca as duas.
  const alvo = alvoDoGate(pergunta.tipo)
  const conclusao = alvo === 'conclusao' && gate
  const spec = gate && alvo !== 'merge' && !conclusao ? specDe(pergunta.spec) : null
  const fundida = alvo === 'plano' && spec !== null
  // O ok da SPEC sozinha: o cartão compacto dela tem o próprio "Ver SPEC completa", que leva o registro junto.
  const specNoCartao = alvo === 'spec' && spec !== null
  const [texto, setTexto] = useState('')
  const [estado, setEstado] = useState<Estado>({ fase: 'pronto' })
  // Item 15: as perguntas da PO que vieram junto na SPEC. A recomendada nasce marcada; o campo "outra" vale mais que a opção.
  const perguntasDaSpec = spec?.perguntas ?? []
  const [escolhas, setEscolhas] = useState<Record<string, EscolhaDaSpec>>(() => escolhasIniciais(perguntasDaSpec))
  const escolher = (id: string, e: Partial<EscolhaDaSpec>) => setEscolhas((atual) => ({ ...atual, [id]: { ...(atual[id] ?? { opcao: null, outra: '' }), ...e } }))
  // 21/10: o Jean colou de novo, no ok do plano, o texto da resposta anterior e isso virou uma devolução (uma volta a mais
  // da Arquiteta). Texto igual ou quase igual à última resposta pede confirmação antes de ir.
  const [repete, setRepete] = useState<{ corpo: CorpoResposta; como: 'igual' | 'parecida' } | null>(null)
  // 02/11: a confirmação do "Aprovar" com comentário (compartilhado/cartao.ts); `null` quando não há o que confirmar.
  const [confirmar, setConfirmar] = useState<string | null>(null)
  const ocupado = estado.fase === 'enviando' || estado.fase === 'entregue' || !!respondido
  const conteudo = useRef<HTMLDivElement>(null)
  const comTexto = texto.trim() !== ''
  const rotulos = rotulosDoGate({ alvo, fundida, comTexto })
  const opcoes = opcoesDe(pergunta.opcoes)
  // Na ponte de verdade as decisões vêm como um texto só, e já costumam estar
  // dentro do texto da pergunta; nas fixtures, como lista. Aceita os dois.
  const cruas = pergunta.decisoes
  const decisoes = Array.isArray(cruas) ? cruas.map(String) : []
  const decisoesTexto = typeof cruas === 'string' && cruas.trim() && !pergunta.texto.includes(cruas.trim().slice(0, 80)) ? cruas : null
  // 02/11: a versão compacta do cartão (null quando o cartão já é curto, ou é a SPEC, que tem a própria) e o botão que abre o completo.
  const [completo, setCompleto] = useState(false)
  const resumo =
    alvo === 'spec' && spec
      ? null
      : resumoDoPedido({
          refino,
          texto: pergunta.texto,
          repos,
          qa: qa ?? null,
          slug,
          spec: fundida ? spec : null,
          decisoes: decisoesTexto ? [decisoesTexto] : decisoes,
          temOpcoes: !gate && opcoes.length > 0,
          opcoesComPorque: opcoes.some((o) => !!o.porque),
          plano: plano ?? null
        })
  // 06/11 (pedido do Jean): na gaveta o "Ver completo" sobe para o cabeçalho, ao lado do Copiar, e fica no mesmo lugar em todo
  // cartão, em vez de descer junto com o texto. Fora da gaveta (chat, projeto) continua no fim do texto. A SPEC usa o mesmo
  // estado: "Ver SPEC completa" abre a versão inteira dela.
  const temAlternar = specNoCartao || !!resumo || !!refino.registro
  const quando = pergunta.em ? <span className="pedido-quando">{relativo(pergunta.em, Date.now())}</span> : null
  const alternar = temAlternar && (
    <button type="button" className={copiavel ? 'pedido-alternar' : 'botao spec-alternar'} aria-expanded={completo} onClick={() => setCompleto((c) => !c)}>
      <span>{completo ? 'Ver resumo' : specNoCartao ? 'Ver SPEC completa' : gate && alvo === 'plano' ? 'Ver plano completo' : 'Ver completo'}</span>
    </button>
  )

  /** O ok (aprovar ou devolver): se o texto repete a resposta anterior, mostra o aviso em vez de mandar. */
  function decidir(decisao: 'aprovar' | 'reprovar', confirmado = false) {
    // 02/11: "Aprovar" com "Ajuste antes do merge: …" no campo fez o merge de verdade. Aprovar com comentário pergunta antes.
    const aviso = decisao === 'aprovar' && !confirmado ? confirmacaoDoAprovar(pergunta, texto) : null
    if (aviso) return setConfirmar(aviso)
    setConfirmar(null)
    // As respostas às perguntas da SPEC vão junto, aprovando ou devolvendo: são um clique a menos em série (item 15).
    const respostas = perguntasDaSpec.length ? respostasDaSpec(escolhas) : {}
    const corpo: CorpoResposta = { tipo: 'gate', perguntaId: pergunta.id, decisao, comentario: texto, ...(Object.keys(respostas).length ? { respostas } : {}) }
    const como = repeteAResposta(texto, anterior?.texto)
    if (como) return setRepete({ corpo, como })
    void enviar(corpo)
  }

  async function enviar(corpo: CorpoResposta) {
    setRepete(null)
    setEstado({ fase: 'enviando' })
    const r = await (entregar ?? responder)(slug, corpo, caminho)
    if (!r.ok && r.erro === 'desfeito') return setEstado({ fase: 'pronto' })
    setEstado(r.ok ? { fase: 'entregue' } : { fase: 'erro', mensagem: r.mensagem })
    if (r.ok) aoResponder?.()
  }

  return (
    <section className={`pedido pedido-${pergunta.tipo}${respondido ? ' respondido' : ''}`} aria-live="polite">
      {/* 30/10: o cabeçalho diz QUEM pede e O QUE é (aprovação, permissão, confirmação, pergunta, replanejamento), antes de qualquer texto. */}
      <div className="rotulo pedido-cab">
        <span className="pedido-quem">
          <i className={`forma ${quem}`} aria-hidden="true" />
          <span>{quem === 'plataforma' ? 'Plataforma' : ATOR[quem]}</span>
        </span>
        <span className="pedido-natureza">{semMerge ? 'Cartão do merge · rodada de teste' : refino.rotulo}</span>
        {refino.ambiente && <span className="pedido-ambiente">{refino.ambiente}</span>}
        {/* Na gaveta, a hora e os dois botões andam juntos: quando o cabeçalho quebra (celular), descem como um grupo, à direita. */}
        {copiavel ? (
          <span className="pedido-cab-acoes">
            {quando}
            <CopiarCartao conteudo={conteudo} />
            {alternar}
          </span>
        ) : (
          quando
        )}
      </div>
      <div className="corpo">
        {/* G30: numa rodada de teste o cartão avisa quem vai responder. O do merge diz que não há merge; os outros, quando o dublê responde. */}
        {teste && !respondido && (
          <p className="pedido-teste" role="status">
            {cartaoDoVigia(pergunta.id) ? (
              <>
                <b>Cartão da plataforma:</b> o dublê não responde este — responda você.
              </>
            ) : semMerge ? (
              <>
                <b>Rodada de teste: sem merge.</b> O dublê devolve este cartão e a plataforma mede a rodada. Você pode devolver com um comentário, mas não há como aprovar.
              </>
            ) : (
              <>
                <b>Rodada de teste.</b> O dublê responde este cartão sozinho
                {teste.ritmoDoDubleMs !== null ? `, ${Math.round(teste.ritmoDoDubleMs / 1000)} s depois que ele abre` : ''}.
              </>
            )}
          </p>
        )}
        {/* O texto do cartão numa caixa só: na gaveta é ela que rola, e o pé (campo e botões) fica fixo embaixo, à vista. */}
        {/* O miolo do cartão rola por dentro quando o texto é longo. Para rolar pelo teclado ele precisa receber foco e ter nome
            (axe `scrollable-region-focusable`): com 1 px a mais nas fontes (22/11) o cartão do plano passou a rolar e a regra pegou. */}
        <div className="pedido-conteudo" ref={conteudo} tabIndex={0} role="group" aria-label="Conteúdo do cartão">
        {refino.titulo && <h3 className="pedido-titulo">{refino.titulo}</h3>}
        {/* 14/11 (ponto 3 da avaliação da semana, mudança 1): o chat conferiu este ok antes do Jean e o emissor respondeu. */}
        {pergunta.conferenciaDoChat && (
          <details className="pedido-conferencia" open>
            <summary>Conferido pelo chat antes de chegar a você</summary>
            <div className="texto">
              {/* Os números dos pontos ficam como texto: a resposta do emissor os cita ("1: corrigido"), e a casca do celular tira a numeração das listas. */}
              {md(`**O chat apontou:**\n\n${pergunta.conferenciaDoChat.pontos.replace(/^(\d+)\.\s/gm, '$1\\. ').replace(/\n+/g, '\n\n')}\n\n**O que ${pergunta.conferenciaDoChat.quem} fez:** ${pergunta.conferenciaDoChat.resposta}`)}
            </div>
          </details>
        )}
        {/* 02/11 (pedido do Jean): todo cartão chega compacto — só o que ele lê, decide ou concorda; "Ver completo" mostra o resto.
            A SPEC tem a versão compacta própria (PedidoDeSpec), com o botão dela. */}
        {resumo && !completo ? (
          resumo
        ) : repos.length > 0 ? (
          <PedidoDeMerge slug={slug} texto={pergunta.texto} repos={repos} qa={qa ?? null} documentos={documentos} aoAbrirDocumento={aoAbrirDocumento} />
        ) : specNoCartao && spec ? (
          <PedidoDeSpec spec={spec} escolhas={escolhas} aoEscolher={escolher} ocupado={ocupado} registro={refino.registro} completa={completo} />
        ) : fundida && spec ? (
          <>
            <SpecJunto spec={spec} />
            {refino.blocos[0]?.tipo === 'texto' ? <div className="texto">{md(semSpecJunto(textoDoDestaque(refino, pergunta.texto)))}</div> : <Destaque blocos={refino.blocos} />}
          </>
        ) : (
          <>
            {/* O ok do merge sem a lista de repositórios (ponte antiga) também mostra a QA: o veredito não depende da lista. */}
            {merge && qa && <QaDoMerge qa={qa} documentos={documentos} aoAbrirDocumento={aoAbrirDocumento} />}
            <Destaque blocos={refino.blocos} />
          </>
        )}

        {/* O ok do plano (também o fundido com a SPEC) mostra com que modelo a QA vai provar: é uma decisão da Arquiteta que o Jean confirma ao aprovar. */}
        {alvo === 'plano' && gate && modeloDaQa && <QaDoPlano modelo={modeloDaQa} />}

        {gate && decisoesTexto && (!resumo || completo) && <div className="texto">{md(decisoesTexto)}</div>}
        {gate && decisoes.length > 0 && (!resumo || completo) && (
          <div>
            <div className="quem">Decidiu sem você</div>
            <ul className="decisoes">
              {decisoes.map((d, i) => (
                <li key={i}>{md(d)}</li>
              ))}
            </ul>
          </div>
        )}

        {!gate && opcoes.length > 0 && (
          <div className="opcoes">
            {opcoes.map((o) => {
              const rec = o.rotulo === pergunta.recomendacao
              return (
                <button key={o.rotulo} className={`opcao${rec && !respondido ? ' principal' : ''}${respondido?.rotulo === o.rotulo ? ' escolhida' : ''}`} disabled={ocupado} onClick={() => enviar({ tipo: 'pergunta', perguntaId: pergunta.id, opcao: o.rotulo, texto })}>
                  <strong>
                    {o.rotulo}
                    {rec && <span className="rec">recomendada</span>}
                  </strong>
                  {o.porque && (completo || !resumo) && <span className="porque">{o.porque}</span>}
                </button>
              )
            })}
          </div>
        )}

        {/* 06/11 (atividade teste, item 3): UM botão só. "Ver completo" (no plano, "Ver plano completo") mostra tudo o que a
            Mikoshi gerou, inclusive o registro palavra por palavra; o "Registro completo" à parte confundia. A SPEC tem o dela
            ("Ver SPEC completa", em PedidoDeSpec), que leva o registro junto. */}
        {completo && refino.registro && !specNoCartao && (
          <div className="registro">
            <div className="quem">Tudo o que a Mikoshi gerou</div>
            <div className="texto">{md(refino.registro)}</div>
          </div>
        )}
        {!copiavel && alternar}
        </div>

        {/* O pé (comentário e botões) fica preso embaixo do cartão: com um plano longo, o
            cartão rola por dentro e os botões continuam à vista (no Rein, em 2026-10-18,
            o plano passou da tela e o Aprovar sumiu). */}
        {respondido ? (
          <div className="pedido-pe">
            <ResultadoDoCartao c={{ id: pergunta.id, pergunta, resposta: respondido }} agora={Date.now()} comVer={false} />
          </div>
        ) : (
        <div className="pedido-pe">
        <label className="campo-texto">
          <span>{gate ? 'Comentário' : opcoes.length ? 'Outro, ou um complemento para a opção escolhida' : 'Sua resposta'}</span>
          <textarea
            className="comentario"
            value={texto}
            disabled={ocupado}
            onChange={(e) => (setTexto(e.target.value), setRepete(null), setConfirmar(null))}
            placeholder={
              semMerge
                ? 'Rodada de teste: sem merge. Para devolver, diga o que falta.'
                : merge
                ? 'Opcional para fazer o merge. Para devolver, diga o que falta.'
                : conclusao
                  ? 'Opcional para concluir. Para não concluir agora, diga o que falta.'
                : alvo === 'spec' && gate
                  ? 'Opcional para aprovar. Para devolver, diga o que está errado ou faltando.'
                  : gate
                    ? 'Opcional para aprovar. Para devolver, diga o que mudar.'
                    : 'Escreva aqui.'
            }
            maxLength={4000}
          />
        </label>

        <div className="acoes">
          {gate ? (
            <>
              {/* Com texto no campo, o principal aprova E leva o texto; o outro devolve para refazer (2026-10-24). */}
              {!semMerge && (
                <button className="botao principal" disabled={ocupado || repete !== null || confirmar !== null} title={rotulos.dicaAprovar} onClick={() => decidir('aprovar')}>
                  {rotulos.aprovar}
                </button>
              )}
              <button className="botao" disabled={ocupado || repete !== null || confirmar !== null || !comTexto} onClick={() => decidir('reprovar')} title={rotulos.dicaDevolver}>
                {rotulos.devolver}
              </button>
            </>
          ) : (
            <button className={`botao${opcoes.length ? '' : ' principal'}`} disabled={ocupado || !texto.trim()} onClick={() => enviar({ tipo: 'pergunta', perguntaId: pergunta.id, texto })}>
              Enviar {opcoes.length ? 'só o texto' : 'resposta'}
            </button>
          )}
          {estado.fase === 'enviando' && <span className="situacao">Enviando…</span>}
          {estado.fase === 'entregue' && <span className="situacao">Entregue. Esperando a Arquiteta ler.</span>}
        </div>
        {confirmar && (
          <div className="repeticao" role="alert">
            <p>
              <b>{confirmar}</b>
            </p>
            <div className="acoes">
              <button className="botao" onClick={() => decidir('aprovar', true)}>
                Aprovar mesmo assim
              </button>
              <button className="botao principal" onClick={() => decidir('reprovar')}>
                Devolver com este comentário
              </button>
            </div>
          </div>
        )}
        {repete && anterior && (
          <div className="repeticao" role="alert">
            <p>
              <b>{repete.como === 'igual' ? 'Este texto é igual' : 'Este texto é quase igual'} à sua última resposta nesta atividade{anterior.em ? ` (${relativo(anterior.em, Date.now())})` : ''}.</b> Se a Arquiteta já a recebeu, repeti-la não muda nada
              {repete.corpo.tipo === 'gate' && repete.corpo.decisao === 'reprovar' ? ', e devolver custa uma volta inteira dela' : ''}.
            </p>
            <blockquote>{anterior.texto.length > 220 ? `${anterior.texto.slice(0, 220)}…` : anterior.texto}</blockquote>
            <div className="acoes">
              <button className="botao" onClick={() => void enviar(repete.corpo)}>
                Mandar mesmo assim
              </button>
              <button className="botao principal" onClick={() => setRepete(null)}>
                Voltar e editar
              </button>
            </div>
          </div>
        )}
        {estado.fase === 'erro' && (
          <p className="recusa" role="alert">
            {estado.mensagem}
          </p>
        )}
        </div>
        )}
      </div>
    </section>
  )
}

/**
 * O corpo do ok do merge: o que entra em cada base, repositório a repositório
 * (nome, branch → base, os commits), e depois o resto do texto da ponte — o que
 * fica de fora e o resultado da atividade. A lista em prosa que a ponte também
 * manda no texto (para quem lê por outro canal) não se repete aqui.
 */
// O que a ponte põe depois da lista de repositórios, em blocos que começam assim.
const BLOCOS_DO_MERGE = ['**Fica de fora:**', '**Base da verdade:**', BLOCO_DA_DOCUMENTACAO, '**Preview:**', '**Roteiro para você testar:**']
const LINHA_PREVIEW = /\n*\*\*Preview:\*\* \[[^\]]*\]\(([^)\s]+)\)([^\n]*)/

/** 05/11 (pedido do Jean): copia a versão que está aberta, resumo ou completa, lendo a tela na hora do clique. */
function CopiarCartao({ conteudo }: { conteudo: RefObject<HTMLDivElement | null> }) {
  const [copiado, setCopiado] = useState(false)
  async function copiar() {
    if (!conteudo.current) return
    await copiarTexto(textoVisivel(conteudo.current))
    setCopiado(true)
    setTimeout(() => setCopiado(false), 1600)
  }
  return (
    <button type="button" className="pedido-copiar" data-copiado={copiado || undefined} title="Copia o que está aberto no cartão" onClick={() => void copiar()}>
      <IconeCopiar feito={copiado} />
      <span>{copiado ? 'Copiado' : 'Copiar'}</span>
    </button>
  )
}

function PedidoDeMerge({ slug, texto, repos, qa, documentos, aoAbrirDocumento }: { slug: string; texto: string; repos: RepositorioDoMerge[]; qa: Qa | null; documentos?: string[]; aoAbrirDocumento?: (caminho: string) => void }) {
  const [antes = '', ...depois] = texto.split(/\n\n---\n\n/)
  // Tudo o que vem depois da lista (a ponte manda a lista estruturada à parte).
  // Antes, só aparecia a partir de "Fica de fora" — sem ele, o roteiro sumia.
  const inicios = BLOCOS_DO_MERGE.map((b) => antes.indexOf(b)).filter((i) => i >= 0)
  let apos = inicios.length ? antes.slice(Math.min(...inicios)) : ''
  const preview = LINHA_PREVIEW.exec(apos)
  if (preview) apos = apos.replace(preview[0], '')
  // G.29 bloco 1b: a documentação da Arquiteta sai do markdown e vira o bloco próprio, abaixo da QA.
  const documentacao = extrairDocumentacaoDoMerge(apos)
  apos = documentacao.texto
  const resto = depois.join('\n\n---\n\n')
  return (
    <>
      <div className="texto">
        <p>
          Com o seu ok, a Arquiteta faz o merge (fast-forward) {repos.length === 1 ? 'deste repositório' : `destes ${repos.length} repositórios`}:
        </p>
      </div>
      <ul className="merge-repos">
        {repos.map((r) => (
          <li key={r.nome}>
            <div className="merge-cab">
              <strong>{r.nome}</strong>
              <code>
                {r.branch} → {r.base}
              </code>
              <span>{r.commits.length === 1 ? '1 commit' : `${r.commits.length} commits`}</span>
            </div>
            <ul className="merge-commits">
              {r.commits.map((c) => (
                <li key={c.sha}>
                  <code>{c.sha}</code> {c.assunto}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {/* G.29: a QA vem logo depois do que entra na base e antes do resto — o Jean vê "critérios provados N de M" antes de aprovar. */}
      {qa && <QaDoMerge qa={qa} documentos={documentos} aoAbrirDocumento={aoAbrirDocumento} />}
      {documentacao.itens.length > 0 && <DocumentacaoDoMerge itens={documentacao.itens} documentos={documentos} aoAbrirDocumento={aoAbrirDocumento} />}
      {preview && <PreviewDoMerge slug={slug} url={preview[1]!} nota={preview[2]!.replace(/^\s*—\s*/, '')} />}
      {apos.trim() && <div className="texto">{md(apos.trim())}</div>}
      {resto && <div className="texto">{md(resto)}</div>}
    </>
  )
}

/**
 * O bloco da QA no cartão do plano (28/10): "QA em Sonnet" ou "QA em Haiku — <motivo>". Sonnet é o padrão; Haiku a Arquiteta só
 * escolhe com o motivo escrito (na rodada 0 da REIN a QA em Haiku errou em série), e é o motivo que o Jean lê aqui antes de aprovar.
 */
function QaDoPlano({ modelo }: { modelo: ModeloDaQaNaTela }) {
  return (
    <section className="merge-qa plano-qa" aria-label="Modelo da QA">
      <div className="merge-qa-cab">
        <strong>QA em {modeloCurto(modelo.modelo)}</strong>
        {modelo.motivo && <span>— {modelo.motivo}</span>}
      </div>
    </section>
  )
}

const RESULTADO_QA = { passou: 'PASSOU', falhou: 'FALHOU', 'nao-testavel-aqui': 'NÃO TESTÁVEL AQUI', 'nao-provado': 'SEM PROVA' } as const

/**
 * "QA: N de M critérios provados" (G.29 §6): o veredito da QA por critério, anexado ao ok do merge. A QA não é um gate;
 * este bloco é o que o Jean lê antes de aprovar. A prova mora em `provas/qa/`, que a gaveta não lista (a prova se
 * abre pelo QA.md), então cada critério mostra o caminho da prova e o bloco leva ao QA.md e ao qa.json quando existem.
 * Sem `qa.json` o cartão nem chama este componente.
 */
function QaDoMerge({ qa, documentos, aoAbrirDocumento }: { qa: Qa; documentos?: string[]; aoAbrirDocumento?: (caminho: string) => void }) {
  const naoTestaveis = qa.criterios.filter((c) => c.resultado === 'nao-testavel-aqui').length
  const abrir = (caminho: string, rotulo: string) =>
    aoAbrirDocumento && documentos?.includes(caminho) ? (
      <button className="botao" onClick={() => aoAbrirDocumento(caminho)}>
        {rotulo}
      </button>
    ) : null
  return (
    <section className="merge-qa" data-veredito={qa.veredito} aria-label="Prova da QA">
      <div className="merge-qa-cab">
        <strong>
          QA: {qa.provados} de {qa.total} critérios provados
        </strong>
        <span className="res-qa" data-resultado={qa.veredito === 'aprovado' ? 'passou' : 'falhou'}>
          {qa.veredito === 'aprovado' ? 'APROVADO' : 'REPROVADO'}
        </span>
        <span className="merge-qa-rodada">
          rodada {qa.rodada}
          {qa.em ? ` · ${hora(qa.em, false)}` : ''}
          {naoTestaveis > 0 ? ` · ${naoTestaveis} não testável aqui` : ''}
        </span>
      </div>
      <ul className="merge-qa-criterios">
        {qa.criterios.map((c) => (
          <li key={c.id} data-resultado={c.resultado}>
            <div className="merge-qa-linha">
              <code>{c.id}</code>
              <span className="res-qa" data-resultado={c.resultado}>
                {RESULTADO_QA[c.resultado]}
              </span>
            </div>
            <div className="merge-qa-texto">
              {c.resultado === 'passou' && c.como && <p>{c.como}</p>}
              {c.resultado === 'falhou' && (
                <>
                  {c.oQueVi && <p>Viu: {c.oQueVi}</p>}
                  {c.esperava && <p>Esperava: {c.esperava}</p>}
                  {c.como && <p>{c.como}</p>}
                </>
              )}
              {c.resultado === 'nao-testavel-aqui' && c.porque && <p>{c.porque}</p>}
              {c.prova && <small>prova: {c.prova}</small>}
            </div>
          </li>
        ))}
      </ul>
      {qa.notas.length > 0 && (
        <details className="merge-qa-notas">
          <summary>{qa.notas.length === 1 ? '1 nota fora dos critérios' : `${qa.notas.length} notas fora dos critérios`}</summary>
          <ul>
            {qa.notas.map((n, i) => (
              <li key={i}>
                <span className="tag">{n.nivel}</span> {n.oQue}
                {n.onde && <small> · {n.onde}</small>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="acoes">
        {abrir('QA.md', 'Abrir o QA.md')}
        {abrir('qa.json', 'Ver o qa.json')}
      </div>
    </section>
  )
}

/**
 * "Documentação escrita pela arquiteta" no ok do merge (G.29 bloco 1b): quem escreveu o quê e por quê, sem fase. O diff de
 * cada uma (`fases/doc-N.diff`) abre na gaveta quando existe; a lista do que é da base da verdade segue no bloco da ponte.
 */
function DocumentacaoDoMerge({ itens, documentos, aoAbrirDocumento }: { itens: DocumentacaoDoCartao[]; documentos?: string[]; aoAbrirDocumento?: (caminho: string) => void }) {
  return (
    <section className="merge-docs" aria-label="Documentação escrita pela arquiteta">
      <div className="merge-qa-cab">
        <strong>Documentação escrita pela arquiteta</strong>
        <span className="merge-qa-rodada">sem fase, por documentar</span>
      </div>
      <ul className="merge-docs-itens">
        {itens.map((d) => {
          const n = /^d-(\d+)$/.exec(d.id)?.[1]
          const diff = n ? `fases/doc-${n}.diff` : null
          return (
            <li key={d.id}>
              <div className="merge-qa-linha">
                <code>{d.id}</code>
                <span className="res-qa" data-resultado={d.base === 'base da verdade' ? 'passou' : 'nao-testavel-aqui'}>
                  {d.base.toUpperCase()}
                </span>
                {d.arquivos.map((a) => (
                  <code key={a}>{a}</code>
                ))}
              </div>
              <div className="merge-qa-texto">
                {d.motivo && <p>{d.motivo}</p>}
                {diff && aoAbrirDocumento && documentos?.includes(diff) && (
                  <button className="botao" onClick={() => aoAbrirDocumento(diff)}>
                    Ver o diff
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Caminho relativo: o link vale pela origem que o Jean estiver usando, não pela que a ponte supôs. */
function caminhoDoPreview(url: string): string {
  try {
    const u = new URL(url, window.location.origin)
    return u.pathname.startsWith('/preview/') ? `${u.pathname}${u.search}` : url
  } catch {
    return url
  }
}

function PreviewDoMerge({ slug, url, nota }: { slug: string; url: string; nota: string }) {
  const [estado, setEstado] = useState<'de-pe' | 'derrubando' | 'derrubado' | { erro: string }>('de-pe')
  async function derrubar() {
    setEstado('derrubando')
    const r = await derrubarPreview(slug)
    setEstado(r.ok ? 'derrubado' : { erro: r.mensagem })
  }
  if (estado === 'derrubado') return <p className="merge-preview">Preview derrubado.</p>
  return (
    <div className="merge-preview">
      <a className="botao principal" href={caminhoDoPreview(url)} target="_blank" rel="noopener">
        Abrir o preview
      </a>
      <button className="botao" disabled={estado === 'derrubando'} onClick={derrubar}>
        {estado === 'derrubando' ? 'Derrubando…' : 'Derrubar preview'}
      </button>
      <span>{typeof estado === 'object' ? estado.erro : nota}</span>
    </div>
  )
}

/** Uma lista curta do cartão da SPEC; vazia, diz o `vazio` em vez de sumir (o defeito que a seção conserta é de omissão). */
function ListaDaSpec({ itens, vazio }: { itens: string[]; vazio: string }) {
  if (itens.length === 0) return <p className="spec-vazio">{vazio}</p>
  return (
    <ul className="decisoes">
      {itens.map((d, i) => (
        <li key={i}>{md(d)}</li>
      ))}
    </ul>
  )
}

const ROTULO_DA_PROVA: Record<ProvaPor, string> = { tela: 'tela', api: 'API', codigo: 'código' }
const DICA_DA_PROVA: Record<ProvaPor, string> = {
  tela: 'A QA abre o sistema e confere pela tela',
  api: 'A QA chama a API e confere a resposta',
  codigo: 'Só se prova lendo o código (fica para o review final)'
}

/** O objetivo e os critérios: o que o Jean está aprovando como contrato da atividade. */
function ObjetivoECriterios({ spec }: { spec: SpecDoGate }) {
  return (
    <>
      {spec.objetivo && (
        <div>
          <div className="quem">Objetivo</div>
          <div className="texto">{md(spec.objetivo)}</div>
        </div>
      )}
      <div>
        <div className="quem">Como saber que ficou certo</div>
        <ul className="spec-criterios">
          {spec.criterios.map((c) => (
            <li key={c.id}>
              <code>{c.id}</code>
              <span>{md(c.texto)}</span>
              {/* G.29: por onde o critério se prova. Sem o campo (SPEC sem PO, ponte antiga), sem selo — nada de inventar "código". */}
              {c.provaPor && (
                <span className="prova-por" title={DICA_DA_PROVA[c.provaPor]}>
                  {ROTULO_DA_PROVA[c.provaPor]}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}

/**
 * A declaração de contrato da SPEC (desenvolvimento num projeto com vários repositórios): se a atividade muda algo que outro
 * repositório usa e quem usa. Sempre à vista quando a ponte a manda, também no "não muda": é a omissão que ela conserta.
 */
function ContratoDaSpecNoCartao({ contrato }: { contrato: ContratoDaSpec }) {
  return (
    <div>
      <div className="quem">Contrato e consumidores nos outros repositórios</div>
      {contrato.muda ? (
        <>
          <div className="texto">{md(`Muda: ${contrato.oQue ?? '—'}${contrato.nasceEm ? ` (nasce em ${contrato.nasceEm})` : ''}`)}</div>
          <ul className="decisoes">
            {contrato.consumidores.map((c, i) => (
              <li key={i}>{md(`**${c.repositorio}**: ${c.onde} — como procurou: ${c.comoProcurei}`)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="spec-vazio">Não muda nada que outro repositório use.</p>
      )}
    </div>
  )
}

/** Quanto texto um cartão pode ter para já ser "compacto" (sem versão resumida nem botão). */
const TETO_DO_CARTAO_CURTO = 600

/** O começo de um markdown: o primeiro parágrafo inteiro quando cabe em `teto`; senão a primeira frase dele. */
function comecoDoTexto(markdown: string, teto = 420): string {
  const primeiro = markdown.trim().split(/\n\s*\n/)[0] ?? ''
  return primeiro.length <= teto ? primeiro : primeiraFrase(primeiro, teto)
}

/** As decisões numa lista curta: cada linha (ou item "- ") vira uma frase só; no máximo `max`. */
function decisoesCurtas(decisoes: string[], max = 6): string[] {
  const itens = decisoes
    .flatMap((d) => d.split(/\n+/))
    .map((l) => l.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim())
    .filter((l) => l && !/^nada\.?$/i.test(l))
  return itens.slice(0, max).map((l) => primeiraFrase(l, 200))
}

/**
 * 02/11 (pedido do Jean): a versão compacta de um cartão da dock — só o que ele precisa ler, decidir ou concordar. `null` quando o
 * cartão já é curto (não vale um botão) ou não tem forma conhecida. A completa continua sendo a de sempre, atrás de "Ver completo".
 */
/** O que o cartão do plano mostra além do texto da Arquiteta: o objetivo e os critérios da SPEC, e os tópicos que o redator fez. */
export type PlanoNoCartao = { objetivo?: string | null; criterios?: readonly { id: string; texto: string }[]; topicos?: Record<number, { faz: string; exemplo: string; como: string }> }

/** A descrição breve do plano: o primeiro parágrafo de prosa do texto do cartão (não lista, título nem tabela). */
export function descricaoBreve(texto: string): string {
  const paragrafo = texto
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(#|\d+[.)]\s|[-*]\s|\||>)/.test(p))
  return paragrafo ? primeiraFrase(paragrafo, 300) : ''
}

function resumoDoPedido(a: { refino: Refino; texto: string; repos: RepositorioDoMerge[]; qa: Qa | null; slug: string; spec: SpecDoGate | null; decisoes: string[]; temOpcoes: boolean; opcoesComPorque: boolean; plano?: PlanoNoCartao | null }): ReactElement | null {
  const { refino, texto } = a
  // O merge: o que entra em cada base numa linha, a QA numa linha, quantos documentos da base da verdade, e o preview (é ação).
  if (a.repos.length) {
    const preview = LINHA_PREVIEW.exec(texto)
    const verdade = /\*\*Base da verdade:\*\*[^\n]*\n((?:- [^\n]*\n?)+)/.exec(texto)?.[1]?.split('\n').filter((l) => l.startsWith('- ')).length ?? 0
    const resultado = /\*\*Resultado:\*\*\s*([\s\S]+)$/.exec(texto)?.[1] ?? ''
    return (
      <div className="pedido-resumo">
        {resultado.trim() && (
          <div>
            <div className="quem">O que entrega</div>
            <div className="texto">{md(primeiraFrase(resultado, 320))}</div>
          </div>
        )}
        <ul className="merge-repos compacto">
          {a.repos.map((r) => (
            <li key={r.nome}>
              <div className="merge-cab">
                <strong>{r.nome}</strong>
                <code>
                  {r.branch} → {r.base}
                </code>
                <span>{r.commits.length === 1 ? '1 commit' : `${r.commits.length} commits`}</span>
              </div>
            </li>
          ))}
        </ul>
        <p className="spec-resumo">
          {/* 04/11: o selo é o da última rodada, e a prova feita depois dela não muda o qa.json: com a hora, ele não passa por estado atual. */}
          {a.qa && <span className={a.qa.veredito === 'aprovado' ? undefined : 'atencao'}>{`QA ${a.qa.veredito === 'aprovado' ? 'aprovada' : 'reprovada'}${a.qa.em ? ` às ${hora(a.qa.em, false)}` : ''}: ${a.qa.provados} de ${a.qa.total} provados`}</span>}
          {verdade > 0 && <span className="atencao">{verdade === 1 ? '1 documento da base da verdade' : `${verdade} documentos da base da verdade`}</span>}
        </p>
        {preview && <PreviewDoMerge slug={a.slug} url={preview[1]!} nota={preview[2]!.replace(/^\s*—\s*/, '')} />}
      </div>
    )
  }
  // O plano: as fases pelo nome (o teste de cada uma fica no completo) e o que a Arquiteta decidiu, uma frase por decisão.
  const fases = refino.blocos.find((b): b is Extract<Bloco, { tipo: 'fases' }> => b.tipo === 'fases')
  if (fases) {
    const porque = refino.blocos.find((b): b is Extract<Bloco, { tipo: 'porque' }> => b.tipo === 'porque')
    const decisoes = decisoesCurtas(porque ? [porque.texto] : a.decisoes)
    // 06/11 (pedido do Jean, item 7): o plano por tópicos — descrição breve, objetivo, as fases (o que faz, um exemplo real e
    // como) e os critérios de aceite. Só a apresentação muda: o PLAN.md continua como a Arquiteta escreve.
    // 05/12: no ok único o texto abre com a SPEC em prosa, e a "descrição breve" saía com a frase "A SPEC vai junto com o plano (…)".
    const descricao = descricaoBreve(semSpecJunto(texto))
    const objetivo = a.plano?.objetivo?.trim() || a.spec?.objetivo || ''
    const criterios = a.plano?.criterios ?? []
    const topicos = a.plano?.topicos ?? {}
    return (
      <div className="pedido-resumo plano-topicos">
        {a.spec && (
          <div>
            <div className="quem">A SPEC vai junto</div>
            <div className="texto">{md(primeiraFrase(a.spec.objetivo || '', 280))}</div>
          </div>
        )}
        {/* 05/12: o ok único aprova a SPEC, e o escopo dela não aparecia em lugar nenhum do cartão. Só desenha com algum item: cartão
            de ponte antiga vem com as duas listas vazias, e "Nada fica de fora" ali seria afirmar o que ninguém disse. */}
        {a.spec && (a.spec.dentro.length > 0 || a.spec.fora.length > 0) && <EscopoDaSpec spec={a.spec} />}
        {a.spec && a.spec.decisoes.length > 0 && <DecisoesDaSpecJunto spec={a.spec} />}
        {descricao && (
          <div>
            <div className="quem">Descrição breve</div>
            <div className="texto">{md(descricao)}</div>
          </div>
        )}
        {objetivo && !a.spec && (
          <div>
            <div className="quem">Objetivo</div>
            <div className="texto">{md(primeiraFrase(objetivo, 320))}</div>
          </div>
        )}
        <div>
          <div className="quem">Fases · {fases.itens.length}</div>
          <ol className="passos">
            {fases.itens.map((f) => {
              const t = topicos[f.numero]
              return (
                <li key={f.numero} value={f.numero}>
                  <strong>{t?.faz || f.nome}</strong>
                  {t?.exemplo && (
                    <div className="topico">
                      <b>Exemplo</b> {t.exemplo}
                    </div>
                  )}
                  {t?.como && (
                    <div className="topico">
                      <b>Como</b> {t.como}
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
        {criterios.length > 0 && (
          <div>
            <div className="quem">Critérios de aceite</div>
            <ul className="decisoes">
              {criterios.map((c) => (
                <li key={c.id}>
                  <b>{c.id}</b> {md(primeiraFrase(c.texto, 220))}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="spec-decisoes">
          <div className="quem">Decidiu sem você — confirme ou devolva</div>
          {decisoes.length ? (
            <ul className="decisoes">
              {decisoes.map((d, i) => (
                <li key={i}>{md(d)}</li>
              ))}
            </ul>
          ) : (
            <p className="spec-vazio">Nada: o plano é o que a SPEC pediu.</p>
          )}
        </div>
      </div>
    )
  }
  // Permissão e confirmação: o comando, o envio ou os passos ficam (é o que se aprova); o porquê vira uma frase e as conferências, a conta.
  if (refino.natureza === 'permissao' || refino.natureza === 'confirmacao') {
    const porque = refino.blocos.find((b): b is Extract<Bloco, { tipo: 'porque' }> => b.tipo === 'porque')
    const passos = refino.blocos.find((b): b is Extract<Bloco, { tipo: 'passos' }> => b.tipo === 'passos')
    const grande = (porque?.texto.length ?? 0) > 240 || (passos?.conferencias.length ?? 0) > 0
    if (!grande) return null
    const blocos = refino.blocos.filter((b) => b.tipo !== 'porque').map((b) => (b.tipo === 'passos' ? { ...b, conferencias: [] } : b))
    return (
      <div className="pedido-resumo">
        <Destaque blocos={blocos} />
        {porque && (
          <div className="bloco-porque">
            <div className="quem">Por quê</div>
            <div className="texto">{md(primeiraFrase(porque.texto, 260))}</div>
          </div>
        )}
        {passos && passos.conferencias.length > 0 && <p className="spec-resumo"><span>{passos.conferencias.length === 1 ? '1 conferência depois' : `${passos.conferencias.length} conferências depois`}</span></p>}
      </div>
    )
  }
  // Pergunta, ok sem forma conhecida, conclusão: o começo do texto, quando o texto é longo (ou as opções têm porquê a esconder).
  const markdown = refino.blocos[0]?.tipo === 'texto' ? refino.blocos[0].markdown : texto
  if (markdown.length <= TETO_DO_CARTAO_CURTO && !(a.temOpcoes && a.opcoesComPorque)) return null
  return (
    <div className="pedido-resumo">
      <div className="texto">{md(comecoDoTexto(markdown))}</div>
    </div>
  )
}

/** A primeira frase de um texto (a decisão sem o porquê, o objetivo sem o contexto), até `teto` caracteres. */
export function primeiraFrase(texto: string, teto = 220): string {
  const limpo = texto.replace(/\s+/g, ' ').trim()
  // O rótulo da PO ("D1. ", "C3. ") não é fim de frase: fica na frente e o corte começa depois dele.
  const rotulo = /^[A-Z]{1,2}\d+\.\s+/.exec(limpo)?.[0] ?? ''
  const corpo = limpo.slice(rotulo.length)
  const fim = corpo.search(/[.!?](\s|$)/)
  const frase = rotulo + (fim > 0 ? corpo.slice(0, fim + 1) : corpo)
  return frase.length > teto ? `${frase.slice(0, teto - 1).trimEnd()}…` : frase
}

/**
 * 06/11 (pedido do Jean, segunda atividade teste): a decisão da PO saía cortada no meio ("…") pelo teto da primeira frase. O
 * resumo é a DECISÃO inteira — o texto até o "em vez de" ou o "porque" —, e o resto (a alternativa e o porquê) fica a um
 * clique no próprio item. Sem esses marcadores, a primeira frase inteira.
 */
export function partesDaDecisao(texto: string): { decisao: string; resto: string } {
  const limpo = texto.replace(/\s+/g, ' ').trim()
  const corte = limpo.search(/,?\s+(?:em vez de|ao invés de|porque|pois)\s/i)
  if (corte > 20) return { decisao: `${limpo.slice(0, corte).replace(/[,;:\s]+$/, '')}.`, resto: limpo.slice(corte).replace(/^[,\s]+/, '') }
  const fim = limpo.search(/[.!?](\s|$)/)
  return fim > 0 && fim < limpo.length - 1 ? { decisao: limpo.slice(0, fim + 1), resto: limpo.slice(fim + 1).trim() } : { decisao: limpo, resto: '' }
}

function DecisaoCurta({ texto }: { texto: string }) {
  const [aberta, setAberta] = useState(false)
  const { decisao, resto } = partesDaDecisao(texto)
  return (
    <li>
      {md(aberta ? texto : decisao)}
      {resto && (
        <button type="button" className="link decisao-porque" aria-expanded={aberta} onClick={() => setAberta((a) => !a)}>
          {aberta ? 'menos' : 'por quê'}
        </button>
      )}
    </li>
  )
}

/** "6 critérios: 2 tela · 1 API · 3 código" — a forma do que vai ser provado, sem os textos. */
function contagemDosCriterios(spec: SpecDoGate): string {
  const n = spec.criterios.length
  const por = (p: ProvaPor) => spec.criterios.filter((c) => c.provaPor === p).length
  const partes = (['tela', 'api', 'codigo'] as const).map((p) => [por(p), ROTULO_DA_PROVA[p]] as const).filter(([k]) => k > 0)
  return `${n} ${n === 1 ? 'critério' : 'critérios'}${partes.length ? `: ${partes.map(([k, r]) => `${k} ${r}`).join(' · ')}` : ''}`
}

/**
 * 02/11 (pedido do Jean): a SPEC chega compacta — só o que ele precisa ler, decidir ou concordar: o objetivo numa frase, as
 * perguntas da PO, o que ela decidiu sozinha (a decisão, sem o porquê) e uma linha com a forma do resto. "Ver SPEC completa"
 * abre tudo, como era. As perguntas ficam nas duas versões: a resposta vai no mesmo clique do ok.
 */
function PedidoDeSpec({ registro, completa, ...props }: { spec: SpecDoGate; escolhas: Record<string, EscolhaDaSpec>; aoEscolher: (id: string, e: Partial<EscolhaDaSpec>) => void; ocupado: boolean; /** O texto inteiro que a ponte mandou: vai junto em "Ver SPEC completa". */ registro?: string | null; /** 06/11: o botão que alterna mora no Pedido (na gaveta, no cabeçalho). */ completa: boolean }) {
  const { spec } = props
  const contrato = spec.contrato ? (spec.contrato.muda ? `contrato muda${spec.contrato.oQue ? `: ${primeiraFrase(spec.contrato.oQue, 90)}` : ''}` : 'contrato não muda') : null
  const resumo = [contagemDosCriterios(spec), contrato, spec.fora.length ? `${spec.fora.length} ${spec.fora.length === 1 ? 'item fica' : 'itens ficam'} de fora` : null, spec.naoVerificado.length ? `${spec.naoVerificado.length} sem verificar` : null].filter((x): x is string => !!x)
  return (
    <>
      {completa ? (
        <>
          <PedidoDeSpecCompleto {...props} />
          {registro && (
            <div className="registro">
              <div className="quem">Tudo o que a Mikoshi gerou</div>
              <div className="texto">{md(registro)}</div>
            </div>
          )}
        </>
      ) : (
        <div className="spec-compacta">
          {spec.objetivo && (
            <div>
              <div className="quem">O que vai ser feito</div>
              <div className="texto">{md(primeiraFrase(spec.objetivo, 280))}</div>
            </div>
          )}
          <div className="spec-decisoes">
            <div className="quem">Decidiu sem você — confirme ou devolva</div>
            {spec.decisoes.length ? (
              <ul className="decisoes">
                {spec.decisoes.map((d, i) => (
                  <DecisaoCurta key={i} texto={d} />
                ))}
              </ul>
            ) : (
              <p className="spec-vazio">Nada: a SPEC é o que você pediu.</p>
            )}
          </div>
          {spec.perguntas && spec.perguntas.length > 0 && <PerguntasDaSpec perguntas={spec.perguntas} escolhas={props.escolhas} aoEscolher={props.aoEscolher} ocupado={props.ocupado} compacta />}
          <p className="spec-resumo">
            {resumo.map((r, i) => (
              <span key={i} className={r.endsWith('sem verificar') ? 'atencao' : undefined}>
                {r}
              </span>
            ))}
          </p>
        </div>
      )}
    </>
  )
}

/**
 * O corpo do ok da SPEC, antes do plano: o objetivo, o escopo (dentro e fora),
 * os critérios, o que a Arquiteta decidiu sem perguntar (em destaque: é o que
 * o Jean confirma ou troca), o discovery (o "não verificado" à vista, o que leu
 * recolhido) e, no fim, o pedido dele como escreveu.
 */
function PedidoDeSpecCompleto({ spec, escolhas, aoEscolher, ocupado }: { spec: SpecDoGate; escolhas: Record<string, EscolhaDaSpec>; aoEscolher: (id: string, e: Partial<EscolhaDaSpec>) => void; ocupado: boolean }) {
  // 30/10: o pedido original do Jean saiu daqui — ele o escreveu; fica no "Registro completo" do cartão.
  return (
    <>
      <ObjetivoECriterios spec={spec} />
      <EscopoDaSpec spec={spec} />
      {spec.contrato && <ContratoDaSpecNoCartao contrato={spec.contrato} />}
      <div className="spec-decisoes">
        <div className="quem">Decidiu sem você</div>
        <ListaDaSpec itens={spec.decisoes} vazio="Nada: a SPEC é o que você pediu." />
      </div>
      {spec.perguntas && spec.perguntas.length > 0 && <PerguntasDaSpec perguntas={spec.perguntas} escolhas={escolhas} aoEscolher={aoEscolher} ocupado={ocupado} />}
      {spec.naoVerificado.length > 0 && (
        <div>
          <div className="quem">Não conseguiu verificar</div>
          <ListaDaSpec itens={spec.naoVerificado} vazio="" />
        </div>
      )}
      {spec.lido.length > 0 && (
        <details className="spec-discovery">
          <summary>O que leu ({spec.lido.length === 1 ? '1 item' : `${spec.lido.length} itens`})</summary>
          <ListaDaSpec itens={spec.lido} vazio="" />
        </details>
      )}
    </>
  )
}

/**
 * As perguntas da PO que vieram junto na SPEC (item 15): cada uma com as opções em rádio (a recomendada já marcada) e um
 * campo "outra resposta". A resposta vai no mesmo clique do ok — aprovar ou devolver —, não num cartão a mais depois.
 * Sem marcar nada e sem texto, a pergunta segue sem resposta, e a PO decide sozinha.
 */
export function PerguntasDaSpec({ perguntas, escolhas, aoEscolher, ocupado, compacta = false, cabecalho }: { perguntas: PerguntaDaSpec[]; escolhas: Record<string, EscolhaDaSpec>; aoEscolher: (id: string, e: Partial<EscolhaDaSpec>) => void; ocupado: boolean; compacta?: boolean; /** O texto da etiqueta de cima. Sem ele, o do ok da SPEC ("no mesmo ok"); a tela da task, que não tem ok, passa o dela (ou `null` para não ter etiqueta). */ cabecalho?: string | null }) {
  // 02/11: na SPEC compacta, a pergunta e as opções (a recomendada já marcada); o porquê de cada opção e o campo "outra resposta"
  // só aparecem quando o Jean pede (ou quando já há texto escrito nele).
  const [comDetalhe, setComDetalhe] = useState<Record<string, boolean>>({})
  return (
    <div className="spec-perguntas">
      {cabecalho !== null && <div className="quem">{cabecalho ?? (perguntas.length === 1 ? 'A PO pergunta (responda aqui, no mesmo ok)' : `A PO pergunta (${perguntas.length}; responda aqui, no mesmo ok)`)}</div>}
      <ol>
        {perguntas.map((p) => {
          const e = escolhas[p.id] ?? { opcao: null, outra: '' }
          return (
            <li key={p.id}>
              <div className="texto">{md(p.texto)}</div>
              {p.opcoes.length > 0 && (
                <div className="spec-opcoes" role="radiogroup" aria-label={`Opções: ${p.texto}`}>
                  {p.opcoes.map((o) => (
                    <label key={o.rotulo} className="spec-opcao">
                      <input type="radio" name={`spec-${p.id}`} checked={e.opcao === o.rotulo} disabled={ocupado} onChange={() => aoEscolher(p.id, { opcao: o.rotulo })} />
                      <span>
                        <strong>
                          {o.rotulo}
                          {o.rotulo === p.recomendacao && <span className="rec">recomendada</span>}
                        </strong>
                        {o.porque && (!compacta || comDetalhe[p.id]) && <span className="porque">{o.porque}</span>}
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {compacta && !comDetalhe[p.id] && !e.outra ? (
                <button type="button" className="spec-detalhe" onClick={() => setComDetalhe((d) => ({ ...d, [p.id]: true }))}>
                  ver os porquês ou responder outra coisa
                </button>
              ) : (
              <label className="campo-texto">
                <span>Outra resposta{p.opcoes.length ? ' (vale mais que a opção marcada)' : ''}</span>
                <textarea className="comentario curta" value={e.outra} disabled={ocupado} maxLength={LIMITE_RESPOSTA_DA_SPEC} placeholder="Opcional." onChange={(ev) => aoEscolher(p.id, { outra: ev.target.value })} />
              </label>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** No ok do plano com a SPEC trivial junto: a SPEC em cima, separada do plano por uma régua. */
function SpecJunto({ spec }: { spec: SpecDoGate }) {
  return (
    <div className="spec-junto">
      <div className="texto">
        <p>A SPEC é trivial e vem junto com o plano: aprovar marca as duas; devolver volta para a SPEC.</p>
      </div>
      <ObjetivoECriterios spec={spec} />
      {/* O mesmo escopo do cartão compacto (ver `resumoDoPedido`), aqui no "Ver completo". */}
      {(spec.dentro.length > 0 || spec.fora.length > 0) && <EscopoDaSpec spec={spec} />}
      {spec.decisoes.length > 0 && <DecisoesDaSpecJunto spec={spec} />}
      {spec.contrato && <ContratoDaSpecNoCartao contrato={spec.contrato} />}
    </div>
  )
}

/**
 * O que a Arquiteta decidiu sozinha na SPEC que vai junto com o plano (05/12): só existia no texto corrido que o cartão tira
 * (`semSpecJunto`), então o Jean aprovava a SPEC sem ver essas decisões. O título é outro de propósito: logo abaixo, no mesmo
 * cartão, "Decidiu sem você" traz as decisões do PLANO.
 */
function DecisoesDaSpecJunto({ spec }: { spec: SpecDoGate }) {
  return (
    <div className="spec-decisoes">
      <div className="quem">Decidiu sozinha na SPEC</div>
      <ListaDaSpec itens={spec.decisoes} vazio="" />
    </div>
  )
}

/** O escopo da SPEC em duas colunas, como no ok da SPEC: o que a atividade entrega e o que fica de fora de propósito. */
function EscopoDaSpec({ spec }: { spec: SpecDoGate }) {
  return (
    <div className="spec-escopo">
      <div>
        <div className="quem">Dentro</div>
        <ListaDaSpec itens={spec.dentro} vazio="—" />
      </div>
      <div>
        <div className="quem">Fora</div>
        <ListaDaSpec itens={spec.fora} vazio="Nada fica de fora." />
      </div>
    </div>
  )
}

/**
 * O destaque do cartão (30/10): os blocos que o refino tirou do molde — comando, envio, passos do plano, porquê — ou o texto
 * como veio. É o que o Jean lê para decidir; o resto está no registro.
 */
function Destaque({ blocos }: { blocos: Bloco[] }) {
  if (!blocos.length) return null
  return (
    <div className="pedido-destaque">
      {blocos.map((b, i) => {
        switch (b.tipo) {
          case 'comando':
            return (
              <div key={i} className="bloco-comando">
                <pre>
                  <code>{b.comando}</code>
                </pre>
                {b.pasta && <div className="meta">em {b.pasta}</div>}
              </div>
            )
          case 'envio':
            return (
              <div key={i} className="bloco-envio">
                <div>
                  <span className="meta">de</span> <code>{b.de}</code>
                  {b.tamanho && <span className="meta"> · {b.tamanho}</span>}
                </div>
                <div>
                  <span className="meta">para</span> <code>{b.para}</code>
                </div>
              </div>
            )
          case 'fases':
            return (
              <div key={i} className="bloco-passos bloco-fases">
                <ol className="passos">
                  {b.itens.map((f) => (
                    <li key={f.numero} value={f.numero}>
                      <b>{f.nome}</b>
                      {f.teste && <span className="meta"> — teste: {f.teste}</span>}
                    </li>
                  ))}
                </ol>
              </div>
            )
          case 'passos':
            return (
              <div key={i} className="bloco-passos">
                {b.pasta && <div className="meta">em {b.pasta}</div>}
                <ol className="passos">
                  {b.itens.map((it, k) => (
                    <li key={k}>{md(it)}</li>
                  ))}
                </ol>
                {b.conferencias.length > 0 && (
                  <>
                    <div className="quem">Conferências depois</div>
                    <ol className="passos conferencias">
                      {b.conferencias.map((c, k) => (
                        <li key={k}>{md(c)}</li>
                      ))}
                    </ol>
                  </>
                )}
              </div>
            )
          case 'porque':
            return (
              <div key={i} className="bloco-porque">
                <div className="quem">Por quê</div>
                <div className="texto">{md(b.texto)}</div>
              </div>
            )
          case 'texto':
            return (
              <div key={i} className="texto">
                {md(b.markdown)}
              </div>
            )
        }
      })}
    </div>
  )
}
