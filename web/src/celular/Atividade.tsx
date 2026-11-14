// A atividade no celular, em quatro partes que a casca escolhe pelo endereço: o resumo (onde ela está e o que fazer), o pedido
// (a tela de decisão, com o cartão de hoje dentro), a conversa e os documentos (estas duas são das telas do agente C).
// A tela guarda o detalhe e as linhas uma vez só: trocar de parte não reabre a conexão.
//
// Responder tem cinco segundos para desfazer (o protótipo): o envio fica aqui, na casca, e o `Pedido` só recebe a função que o
// segura (`entregar`). Quem sai da tela com uma resposta pendente a envia na hora: a resposta nunca se perde.

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { medidasDasFases } from '../../../compartilhado/linhas.ts'
import { modeloDaQaDe } from '../../../compartilhado/agentes.ts'
import { quemDoPedido } from '../../../compartilhado/pedido.ts'
import { ultimaRespostaDoJean } from '../../../compartilhado/repeticao.ts'
import { decidirSinal } from '../../../compartilhado/sinal.ts'
import type { Linha } from '../../../compartilhado/linhas.ts'
import { type CorpoResposta, type DetalheCompleto, responder, useAtividade } from '../dados.ts'
import { AcoesDaRegistrada } from '../AcoesDaRegistrada.tsx'
import { Pedido } from '../Pedido.tsx'
import { aceitaRecado, BotoesDoRecado, type ModoDoRecado, RecadoDaAtividade } from '../RecadoDaAtividade.tsx'
import { dur, ESTADO, usd } from '../formatos.ts'
import { BotaoVpn } from '../BotaoVpn.tsx'
import { ConversaDaAtividade } from './Conversas.tsx'
import { DocumentosDaAtividade } from './Ler.tsx'
import { Barra, corDaLinha, haCurto, Icone, noTrajeto, rotuloCurtoDoPedido, Sigla, Trajeto, useDados } from './pecas.tsx'
import { ir, type ParteDaAtividade, voltar } from './rota.ts'
import './atividade.css'

const ESPERA_S = 5

/** O que a barra de desfazer diz da resposta que está esperando: o que a pessoa escolheu, como no protótipo. */
function rotuloDaResposta(corpo: CorpoResposta): string {
  if (corpo.tipo === 'gate') return corpo.decisao === 'aprovar' ? (corpo.comentario.trim() ? 'Aprovar, com comentário' : 'Aprovar') : 'Devolver'
  if (!corpo.opcao) return 'Texto livre'
  return corpo.texto.trim() ? `${corpo.opcao}, com complemento` : corpo.opcao
}

export function Atividade({ slug, parte, doc }: { slug: string; parte: ParteDaAtividade; doc: string | null }) {
  const { detalhe, linhas, erro } = useAtividade(slug)
  const { reler, relerProjetos } = useDados()
  const [pendente, setPendente] = useState<{ texto: string; resta: number } | null>(null)
  const ativo = useRef<{ enviar: () => void; desfazer: () => void } | null>(null)
  const montada = useRef(true)
  const parteAtual = useRef(parte)
  useEffect(() => {
    parteAtual.current = parte
  }, [parte])
  // A pessoa saiu da atividade com a resposta esperando: envia na hora, senão ela se perderia.
  useEffect(() => {
    montada.current = true
    return () => {
      montada.current = false
      ativo.current?.enviar()
    }
  }, [])

  // Quem usa guarda o celular logo depois de tocar: com a página oculta (tela bloqueada, outro aplicativo) o navegador congela os
  // temporizadores e pode descartar a aba, e os 5 s do Desfazer nunca acabariam. Oculta ou saindo, a resposta pendente sai na hora.
  // `enviar` limpa `ativo` antes de enviar, então os dois eventos juntos (ou o fim do tempo) nunca mandam duas vezes.
  useEffect(() => {
    const aoOcultar = () => {
      if (document.visibilityState === 'hidden') ativo.current?.enviar()
    }
    const aoSair = () => ativo.current?.enviar()
    document.addEventListener('visibilitychange', aoOcultar)
    addEventListener('pagehide', aoSair)
    return () => {
      document.removeEventListener('visibilitychange', aoOcultar)
      removeEventListener('pagehide', aoSair)
    }
  }, [])

  const entregar = useCallback<typeof responder>(
    (slugDoCartao, corpo, caminho) =>
      new Promise((resolve) => {
        ativo.current?.enviar()
        const texto = rotuloDaResposta(corpo)
        let resta = ESPERA_S
        const fechar = () => {
          clearInterval(relogio)
          ativo.current = null
          setPendente(null)
        }
        const enviar = () => {
          fechar()
          resolve(responder(slugDoCartao, corpo, caminho))
        }
        const desfazer = () => {
          fechar()
          resolve({ ok: false, erro: 'desfeito', mensagem: '' })
        }
        const relogio = setInterval(() => {
          resta -= 1
          if (resta <= 0) enviar()
          else setPendente({ texto, resta })
        }, 1000)
        ativo.current = { enviar, desfazer }
        setPendente({ texto, resta })
      }),
    []
  )

  // Entregue de verdade: relê a lista e volta ao Início. Se a pessoa já foi para outra tela (a resposta saiu na hora ao sair),
  // só relê: voltar de novo a tiraria de onde ela está agora.
  const aoResponder = useCallback(() => {
    reler()
    if (montada.current && parteAtual.current === 'pedido') voltar('/')
  }, [reler])

  const aoMudar = useCallback(() => {
    reler()
    relerProjetos()
  }, [reler, relerProjetos])

  // O foco do teclado vai para o "Desfazer" quando a barra aparece (e só então: a referência é estável).
  const focarDesfazer = useCallback((el: HTMLButtonElement | null) => el?.focus({ preventScroll: true }), [])

  let corpo: ReactNode
  if (!detalhe) {
    corpo = erro ? (
      <div className="c-tela">
        <Barra titulo="Atividade" voltarPara="/" />
        <div className="c-rolagem">
          <div className="c-miolo c-vazio">
            <h1 tabIndex={-1}>Não achei esta atividade.</h1>
            <p>Ela pode ter sido apagada, ou o endereço está errado.</p>
            <a className="c-botao c-botao--cheio c-botao--larga" href="/" onClick={(e) => (e.preventDefault(), ir('/'))}>
              Voltar ao Início
            </a>
          </div>
        </div>
      </div>
    ) : (
      <div className="c-tela">
        <Barra titulo="Atividade" voltarPara="/" />
        <p className="c-sem c-miolo" role="status">
          Abrindo a atividade…
        </p>
      </div>
    )
  } else if (parte === 'conversa') {
    corpo = <ConversaDaAtividade detalhe={detalhe} linhas={linhas} aoMudar={aoMudar} />
  } else if (parte === 'docs') {
    corpo = <DocumentosDaAtividade slug={slug} detalhe={detalhe} doc={doc} />
  } else if (parte === 'pedido') {
    corpo = <TelaDoPedido slug={slug} detalhe={detalhe} linhas={linhas} entregar={entregar} aoResponder={aoResponder} />
  } else {
    corpo = <TelaDoResumo slug={slug} detalhe={detalhe} linhas={linhas} aoMudar={aoMudar} />
  }

  return (
    <>
      {corpo}
      {pendente && (
        <div className="c-desfazer c-miolo">
          <p>
            <span>Resposta: {pendente.texto}</span>
            <small aria-hidden="true">sai em {pendente.resta} s</small>
          </p>
          <button className="c-botao" type="button" ref={focarDesfazer} onClick={() => ativo.current?.desfazer()}>
            Desfazer
          </button>
        </div>
      )}
      <p className="c-so-leitor" role="status">
        {pendente ? `Resposta ${pendente.texto} sai em ${ESPERA_S} segundos. Você pode desfazer.` : ''}
      </p>
    </>
  )
}

// ------------------------------------------------------------------ a cabeça (a mesma no resumo e no pedido)

function Cabeca({ detalhe, filhos }: { detalhe: DetalheCompleto; filhos?: ReactNode }) {
  const { projetos } = useDados()
  const r = detalhe.resumo
  const no = noTrajeto(r, projetos?.find((p) => p.apelido === r.apelido))
  return (
    <div className="c-miolo c-cabeca">
      <h1 tabIndex={-1}>
        <Sigla apelido={r.apelido} como="link" /> {r.titulo}
      </h1>
      <Trajeto no={no} />
      {filhos}
    </div>
  )
}

/** Uma linha só para o motivo do erro: a mensagem da sessão que caiu pode vir com várias. */
const umaLinha = (s: string) => {
  const l = s.split('\n')[0]!.trim()
  return l.length > 200 ? `${l.slice(0, 197)}…` : l
}
const comPonto = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`)

// ------------------------------------------------------------------ o resumo

function TelaDoResumo({ slug, detalhe, linhas, aoMudar }: { slug: string; detalhe: DetalheCompleto; linhas: readonly Linha[]; aoMudar: () => void }) {
  const { projetos, agora } = useDados()
  const r = detalhe.resumo
  const a = detalhe.atividade
  const p = projetos?.find((x) => x.apelido === r.apelido) ?? null
  const no = noTrajeto(r, p)
  const medidas = useMemo(() => medidasDasFases(linhas), [linhas])
  const [recado, setRecado] = useState<{ modo: ModoDoRecado; abertura: number }>({ modo: 'fechado', abertura: 0 })

  // O mesmo sinal da mesa (compartilhado/sinal.ts). Registrada, concluída e cancelada não carregam o erro da Arquiteta do projeto: não são dela.
  const semSessao = r.estado === 'registrada' || r.estado === 'concluida' || r.estado === 'cancelada'
  const emCurso = a.fases.find((f) => f.estado === 'em-curso') ?? null
  const sinal = decidirSinal({ estado: r.estado, respondida: r.respondida, pergunta: detalhe.pergunta, falhou: semSessao ? null : (p?.falhou ?? null), arquiteta: p?.arquiteta, temFase: emCurso !== null, rotuloDoEstado: ESTADO[r.estado], agente: r.agente })
  const frase = sinal.motivo ? `${sinal.rotulo}. ${comPonto(umaLinha(sinal.motivo))}` : `${sinal.rotulo}.`
  // A fase diz o que ENTREGA (a frase do redator) e onde está no plano, como a mesa escreve.
  const agoraFase = emCurso && sinal.comFase ? `Agora: ${detalhe.resumoDoPlano?.[emCurso.numero] ?? emCurso.nome} (fase ${emCurso.numero} de ${a.fases.length})` : null

  const pergunta = detalhe.pergunta
  const documentos = useMemo(() => new Set(detalhe.documentos.map((d) => d.caminho)), [detalhe.documentos])
  const registrada = r.estado === 'registrada' && r.local === 'atividades'

  return (
    <div className="c-tela">
      <Barra titulo="Atividade" voltarPara="/" lateralEhDado lateral={`${r.custo.aoVivo ? '≈ ' : ''}${usd(r.custo.totalUsd)}`} />
      <div className={`c-rolagem ${corDaLinha(r.apelido, projetos)}`}>
        <Cabeca
          detalhe={detalhe}
          filhos={
            <>
              <p className={no.marca === 'erro' ? 'c-erro-frase' : 'c-estado-frase'}>{frase}</p>
              <BotaoVpn apelido={r.apelido} />
              {agoraFase && <p className="c-estado-frase c-estado-frase--fase">{agoraFase}</p>}
              {pergunta && (
                <a
                  className="c-chama"
                  href={`/a/${slug}#pedido`}
                  onClick={(e) => {
                    e.preventDefault()
                    ir(`/a/${slug}#pedido`)
                  }}
                >
                  <span>
                    A vez é sua: {rotuloCurtoDoPedido(pergunta)}
                    {pergunta.em && haCurto(pergunta.em, agora) && <small>{haCurto(pergunta.em, agora)}</small>}
                  </span>
                  <Icone nome="segue" />
                </a>
              )}
            </>
          }
        />
        <div className="c-miolo">
          {registrada && (
            <section className="c-bloco c-acoes-reg">
              <AcoesDaRegistrada
                key={r.slug}
                slug={r.slug}
                apelido={r.apelido}
                titulo={r.titulo}
                arquiteta={p?.arquiteta}
                aoAbrir={(novo) => ir(`/a/${novo}`)}
                aoMudar={aoMudar}
              />
            </section>
          )}

          <section className="c-bloco">
            <h2>Fases</h2>
            {a.fases.length === 0 ? (
              <p className="c-sem">Ainda sem plano. As fases aparecem quando você aprovar o plano.</p>
            ) : (
              <ol className="c-fases">
                {a.fases.map((f) => {
                  const m = medidas[String(f.numero)]
                  const feita = f.estado === 'ok'
                  const vai = f.estado === 'em-curso'
                  const tentativa = Math.max(m?.tentativa ?? 0, f.tentativa ?? 0)
                  const info = `${feita ? `passou${m?.ms != null ? ` · ${dur(m.ms)}` : ''}` : vai ? 'em andamento' : 'a fazer'}${tentativa > 1 ? ` · tentativa ${tentativa}` : ''}`
                  const nota = detalhe.resumoDoPlano?.[f.numero]
                  const caminhoDoDiff = `fases/fase-${f.numero}.diff`
                  const temDiff = documentos.has(caminhoDoDiff)
                  const cab = (
                    <>
                      <span className={`c-fases__n${feita ? ' ok' : vai ? ' vai' : ''}`}>{feita ? <Icone nome="ok" /> : f.numero}</span>
                      <span className="c-fases__nome">
                        {f.nome}
                        <small>{info}</small>
                      </span>
                    </>
                  )
                  return (
                    <li key={f.numero}>
                      {nota || temDiff ? (
                        <details>
                          <summary>
                            {cab}
                            <Icone nome="abre" />
                          </summary>
                          <div className="c-fases__corpo">
                            {nota && <p>{nota}</p>}
                            {temDiff && (
                              <a
                                className="c-seguir"
                                href={`/a/${slug}#doc=${caminhoDoDiff}`}
                                onClick={(e) => {
                                  e.preventDefault()
                                  ir(`/a/${slug}#doc=${caminhoDoDiff}`)
                                }}
                              >
                                Ver o diff
                                <Icone nome="segue" />
                              </a>
                            )}
                          </div>
                        </details>
                      ) : (
                        <div className="c-fases__linha">{cab}</div>
                      )}
                    </li>
                  )
                })}
              </ol>
            )}
            {detalhe.qa && (
              <p className="c-nota-curta">
                QA: provou {detalhe.qa.provados} de {detalhe.qa.total} critérios
              </p>
            )}
          </section>

          <section className="c-bloco c-bloco--links">
            <a
              className="c-seguir"
              href={`/a/${slug}#conversa`}
              onClick={(e) => {
                e.preventDefault()
                ir(`/a/${slug}#conversa`)
              }}
            >
              Conversa da atividade
              <Icone nome="segue" />
            </a>
            <a
              className="c-seguir"
              href={`/a/${slug}#docs`}
              onClick={(e) => {
                e.preventDefault()
                ir(`/a/${slug}#docs`)
              }}
            >
              Documentos ({detalhe.documentos.length})
              <Icone nome="segue" />
            </a>
            <a
              className="c-seguir"
              href={`/p/${r.apelido}#banco`}
              onClick={(e) => {
                e.preventDefault()
                ir(`/p/${r.apelido}#banco`)
              }}
            >
              Banco do projeto
              <Icone nome="segue" />
            </a>
            <a
              className="c-seguir"
              href="/#terminal"
              onClick={(e) => {
                e.preventDefault()
                ir('/#terminal')
              }}
            >
              Terminal na VPS
              <Icone nome="segue" />
            </a>
          </section>

          {aceitaRecado(r.estado, r.local) && (
            <section className="c-bloco c-recado">
              <BotoesDoRecado modo={recado.modo} aoAbrir={(m) => setRecado((x) => ({ modo: m, abertura: x.abertura + 1 }))} />
              <RecadoDaAtividade key={`${r.slug}-${recado.abertura}`} slug={r.slug} modo={recado.modo} aoMudarModo={(modo) => setRecado((x) => ({ ...x, modo }))} />
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ o pedido

function TelaDoPedido({ slug, detalhe, linhas, entregar, aoResponder }: { slug: string; detalhe: DetalheCompleto; linhas: readonly Linha[]; entregar: typeof responder; aoResponder: () => void }) {
  const { projetos, agora } = useDados()
  const pergunta = detalhe.pergunta
  const r = detalhe.resumo
  const a = detalhe.atividade
  // As mesmas props que a Gaveta passa ao cartão (App.tsx e Gaveta.tsx): o conteúdo e a montagem da resposta são os de hoje.
  const quem = useMemo(() => (pergunta ? quemDoPedido(pergunta, linhas) : undefined), [pergunta, linhas])
  const anterior = useMemo(() => ultimaRespostaDoJean(linhas), [linhas])
  const documentos = useMemo(() => detalhe.documentos.map((d) => d.caminho), [detalhe.documentos])

  if (!pergunta) {
    return (
      <div className="c-tela">
        <Barra titulo="Pedido" voltarPara={`/a/${slug}`} />
        <div className="c-rolagem">
          <div className="c-miolo c-vazio">
            <h1 tabIndex={-1}>Nada espera você nesta atividade.</h1>
            <a className="c-botao c-botao--cheio c-botao--larga" href={`/a/${slug}`} onClick={(e) => (e.preventDefault(), ir(`/a/${slug}`, true))}>
              Ver a atividade
            </a>
          </div>
        </div>
      </div>
    )
  }

  const ha = haCurto(pergunta.em, agora)
  return (
    <div className="c-tela">
      <Barra titulo={rotuloCurtoDoPedido(pergunta)} voltarPara={`/a/${slug}`} lateral={ha || undefined} lateralEhDado />
      <div className={`c-rolagem c-pedido-rolagem ${corDaLinha(r.apelido, projetos)}`}>
        <Cabeca detalhe={detalhe} />
        <Pedido
          key={pergunta.id}
          copiavel
          slug={slug}
          pergunta={pergunta}
          quem={quem}
          anterior={anterior}
          qa={detalhe.qa ?? null}
          modeloDaQa={detalhe.planoQa ?? modeloDaQaDe(a.qa)}
          teste={r.teste ?? null}
          plano={{ objetivo: typeof a.objetivo === 'string' ? a.objetivo : null, criterios: a.criterios ?? [], topicos: detalhe.topicosDoPlano ?? {} }}
          documentos={documentos}
          aoAbrirDocumento={(c) => ir(`/a/${slug}#doc=${c}`)}
          entregar={entregar}
          aoResponder={aoResponder}
        />
      </div>
    </div>
  )
}
