// A atividade no celular, em quatro partes que a casca escolhe pelo endereço: o resumo (onde ela está, com as fases) e a conversa, que
// dividem a mesma tela e se alternam na troca logo abaixo do estado; o pedido (o cartão de hoje, com as opções no pé) e os documentos,
// que são telas próprias. O pedido não está na troca: chega-se a ele pelo "Ver cartão" do chat, onde a recomendação fica por último.
// A tela guarda o detalhe e as linhas uma vez só: trocar de parte não reabre a conexão.
//
// Responder tem cinco segundos para desfazer (o protótipo): o envio fica aqui, na casca, e o `Pedido` só recebe a função que o
// segura (`entregar`). Quem sai da tela com uma resposta pendente a envia na hora: a resposta nunca se perde.

import { type ReactNode, type RefObject, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { medidasDasFases } from '../../../compartilhado/linhas.ts'
import { modeloDaQaDe } from '../../../compartilhado/agentes.ts'
import { quemDoPedido } from '../../../compartilhado/pedido.ts'
import { ultimaRespostaDoJean } from '../../../compartilhado/repeticao.ts'
import { decidirSinal } from '../../../compartilhado/sinal.ts'
import type { Linha } from '../../../compartilhado/linhas.ts'
import { type CorpoResposta, type DetalheCompleto, EVENTO_VPN, responder, useAtividade, vpnApi } from '../dados.ts'
import { AcoesDaRegistrada } from '../AcoesDaRegistrada.tsx'
import { Pedido } from '../Pedido.tsx'
import { aceitaRecado, BotoesDoRecado, type ModoDoRecado, RecadoDaAtividade } from '../RecadoDaAtividade.tsx'
import { dur, ESTADO, usd } from '../formatos.ts'
import { BotaoVpn } from '../BotaoVpn.tsx'
import { ConversaDaAtividade } from './Conversas.tsx'
import { DocumentosDaAtividade } from './Ler.tsx'
import { Barra, corDaLinha, haCurto, Icone, noTrajeto, rotuloCurtoDoPedido, Sigla, useDados } from './pecas.tsx'
import { Elo, ir, type ParteDaAtividade, voltar } from './rota.ts'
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
  } else if (parte === 'docs') {
    corpo = <DocumentosDaAtividade slug={slug} detalhe={detalhe} doc={doc} />
  } else {
    corpo = <TelaDaAtividade slug={slug} parte={parte} detalhe={detalhe} linhas={linhas} aoMudar={aoMudar} entregar={entregar} aoResponder={aoResponder} />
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

// ------------------------------------------------------------------ a cabeça (a mesma na atividade e no pedido)

/** Sigla, título e a frase de estado. O trajeto das seis paradas fica no Início e nas listas: aqui a cabeça é só o que a pessoa precisa para decidir. */
function Cabeca({ detalhe, filhos }: { detalhe: DetalheCompleto; filhos?: ReactNode }) {
  const r = detalhe.resumo
  return (
    <div className="c-miolo c-cabeca">
      <h1 tabIndex={-1}>
        <Sigla apelido={r.apelido} como="link" /> {r.titulo}
      </h1>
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

// ------------------------------------------------------------------ a atividade: fases ou conversa

/** Abaixo desta altura visível (teclado aberto, celular deitado) a conversa fica só com as mensagens e a caixa. O mesmo número da regra `max-height` do CSS. */
const ALTURA_BAIXA = 520

/**
 * A altura que a pessoa enxerga. Com o teclado aberto o Chrome do celular costuma encolher só a janela visível, não a da página, e
 * o teclado cobriria a caixa de envio: aqui a altura visível vira `--vv-alto` (o CSS limita a tela a ela) e diz se a tela ficou
 * baixa. Onde o navegador já encolhe a página, as duas alturas são iguais e a variável sai. Mesma ideia de `useAlturaVisivel`, de Ferramentas.tsx.
 */
function useTelaBaixa(tela: RefObject<HTMLElement | null>, ativo: boolean): boolean {
  const [baixa, setBaixa] = useState(false)
  useEffect(() => {
    const vv = window.visualViewport
    const el = tela.current
    if (!ativo || !vv || !el) {
      setBaixa(false)
      return
    }
    const medir = () => {
      if (Math.abs(vv.height - window.innerHeight) > 80) el.style.setProperty('--vv-alto', `${Math.round(vv.height)}px`)
      else el.style.removeProperty('--vv-alto')
      setBaixa(vv.height <= ALTURA_BAIXA)
    }
    medir()
    vv.addEventListener('resize', medir)
    return () => {
      vv.removeEventListener('resize', medir)
      el.style.removeProperty('--vv-alto')
      setBaixa(false)
    }
  }, [tela, ativo])
  return baixa
}

/**
 * Se a VPN do projeto está ligada, para o ponto do botão de opções. O `BotaoVpn` guarda o estado só dentro dele (e só existe com o
 * painel aberto), então esta leitura é a única com o painel fechado e PAUSA com ele aberto: nunca há dois pedidos ao mesmo tempo.
 * Ao fechar o painel lê de novo, porque ligar ou desligar lá dentro não avisa ninguém.
 */
function useVpnLigada(apelido: string, pausado: boolean): boolean {
  const [ligada, setLigada] = useState(false)
  useEffect(() => {
    if (pausado) return
    let vivo = true
    const ler = async () => {
      const r = await vpnApi.estado(apelido)
      if (vivo && r.ok) setLigada(r.estado.tipo !== 'nenhuma' && r.estado.ligada)
    }
    void ler()
    const t = setInterval(() => document.visibilityState === 'visible' && void ler(), 20_000)
    addEventListener(EVENTO_VPN, ler)
    return () => {
      vivo = false
      clearInterval(t)
      removeEventListener(EVENTO_VPN, ler)
    }
  }, [apelido, pausado])
  return ligada
}

/** Três pontos na vertical: "mais opções". Não está no sprite de `pecas.tsx`, então o traçado mora aqui. */
function IconeOpcoes() {
  return (
    <svg className="c-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 5v.01M12 12v.01M12 19v.01" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  )
}

/**
 * O botão de opções da barra e o painel em tela inteira que ele abre (o mesmo `<dialog>` do seletor de conversa): custo, VPN,
 * as entradas de trabalho (documentos, banco, terminal) e o recado e o cancelamento. Tudo o que a tela guardava embaixo e no
 * corpo. O corpo do painel só existe com ele aberto, então o formulário do recado recomeça limpo a cada abertura.
 */
function OpcoesDaAtividade({ detalhe, aoEntregarRecado }: { detalhe: DetalheCompleto; aoEntregarRecado: (mensagem: string) => void }) {
  const r = detalhe.resumo
  const [aberto, setAberto] = useState(false)
  const [recado, setRecado] = useState<{ modo: ModoDoRecado; abertura: number }>({ modo: 'fechado', abertura: 0 })
  const botao = useRef<HTMLButtonElement>(null)
  const dialogo = useRef<HTMLDialogElement>(null)
  const corpo = useRef<HTMLDivElement>(null)
  const id = useId()
  const vpnLigada = useVpnLigada(r.apelido, aberto)

  useEffect(() => {
    const d = dialogo.current
    if (!d) return
    if (!aberto) {
      if (d.open) d.close()
      return
    }
    if (!d.open) d.showModal()
  }, [aberto])

  // O recado entregue some o formulário e deixa uma frase de aviso (qual caminho a mensagem seguiu) dentro da própria peça, que
  // não avisa ninguém de fora. Quando a frase nasce, ela vai para a tela e o painel fecha: a pessoa não fica olhando o painel.
  useEffect(() => {
    const c = corpo.current
    if (!aberto || !c) return
    const olho = new MutationObserver(() => {
      const aviso = c.querySelector('.recado-aviso')?.textContent?.trim()
      if (!aviso) return
      aoEntregarRecado(aviso)
      setRecado({ modo: 'fechado', abertura: 0 })
      setAberto(false)
    })
    olho.observe(c, { childList: true, subtree: true })
    return () => olho.disconnect()
  }, [aberto, aoEntregarRecado])

  const aoNavegar = () => setAberto(false)
  const entrada = (para: string, texto: string) => (
    <Elo para={para} className="c-seguir" onClick={aoNavegar}>
      {texto}
      <Icone nome="segue" />
    </Elo>
  )

  return (
    <>
      <button ref={botao} type="button" className="c-opcoes-botao" aria-haspopup="dialog" aria-expanded={aberto} aria-label={vpnLigada ? 'Opções da atividade: VPN ligada' : 'Opções da atividade'} onClick={() => setAberto(true)}>
        <IconeOpcoes />
        {vpnLigada && <i className="c-opcoes-ponto" aria-hidden="true" />}
      </button>
      <dialog
        ref={dialogo}
        className="c-painel"
        aria-labelledby={id}
        onClose={() => {
          // Esc, X e navegação chegam aqui: o foco volta ao botão de onde a pessoa saiu (se a tela já trocou, o botão nem existe mais).
          setAberto(false)
          botao.current?.focus()
        }}
      >
        <header className="c-painel__faixa">
          <h2 id={id}>Opções</h2>
          <button type="button" className="c-painel__fecha" aria-label="Fechar" onClick={() => setAberto(false)}>
            <Icone nome="x" />
          </button>
        </header>
        <div className="c-painel__corpo" ref={corpo}>
          {aberto && (
            <div className="c-opcoes">
              <p className="c-opcoes__custo c-miolo">
                <span>Custo</span>
                <span className="c-opcoes__valor">{`${r.custo.aoVivo ? '≈ ' : ''}${usd(r.custo.totalUsd)}`}</span>
              </p>
              <BotaoVpn apelido={r.apelido} />
              <section className="c-bloco c-bloco--links c-miolo">
                {entrada(`/a/${r.slug}#docs`, `Documentos (${detalhe.documentos.length})`)}
                {entrada(`/p/${r.apelido}#banco`, 'Banco do projeto')}
                {entrada('/#terminal', 'Terminal na VPS')}
              </section>
              {aceitaRecado(r.estado, r.local) && (
                <section className="c-bloco c-recado c-miolo">
                  <BotoesDoRecado modo={recado.modo} aoAbrir={(m) => setRecado((x) => ({ modo: m, abertura: x.abertura + 1 }))} />
                  <RecadoDaAtividade key={`${r.slug}-${recado.abertura}`} slug={r.slug} modo={recado.modo} aoMudarModo={(modo) => setRecado((x) => ({ ...x, modo }))} />
                </section>
              )}
            </div>
          )}
        </div>
      </dialog>
    </>
  )
}

/**
 * A tela da atividade: a cabeça, a troca (Fases e Conversa) e a vista escolhida pelo endereço (`#pedido`, nada, `#conversa`). Em
 * `#pedido` a troca não tem opção escolhida: um toque volta a Fases ou à Conversa. Pedido e Conversa ficam MONTADOS depois da primeira abertura e só escondidos fora de vez (como o
 * Terminal na casca): ler a recomendação no chat e voltar ao cartão não perde o que se digitou nele, e vice-versa.
 */
function TelaDaAtividade({ slug, parte, detalhe, linhas, aoMudar, entregar, aoResponder }: { slug: string; parte: 'resumo' | 'conversa' | 'pedido'; detalhe: DetalheCompleto; linhas: readonly Linha[]; aoMudar: () => void; entregar: typeof responder; aoResponder: () => void }) {
  const { projetos, agora } = useDados()
  const r = detalhe.resumo
  const a = detalhe.atividade
  const p = projetos?.find((x) => x.apelido === r.apelido) ?? null
  const no = noTrajeto(r, p)
  const medidas = useMemo(() => medidasDasFases(linhas), [linhas])
  const conversa = parte === 'conversa'
  const noPedido = parte === 'pedido'
  // Fases rola inteira; Pedido e Conversa têm a cabeça curta e a área de baixo rolando por dentro.
  const fixa = parte !== 'resumo'
  // Outra atividade é outra tela (a casca a monta com `key`), e aí tudo desmonta.
  const [conversaAberta, setConversaAberta] = useState(conversa)
  if (conversa && !conversaAberta) setConversaAberta(true)
  const [pedidoAberto, setPedidoAberto] = useState(noPedido)
  if (noPedido && !pedidoAberto) setPedidoAberto(true)
  const tela = useRef<HTMLDivElement>(null)
  const baixa = useTelaBaixa(tela, fixa)
  const [avisoDoRecado, setAvisoDoRecado] = useState<string | null>(null)

  // O mesmo sinal da mesa (compartilhado/sinal.ts). Registrada, concluída e cancelada não carregam o erro da Arquiteta do projeto: não são dela.
  const semSessao = r.estado === 'registrada' || r.estado === 'concluida' || r.estado === 'cancelada'
  const emCurso = a.fases.find((f) => f.estado === 'em-curso') ?? null
  const sinal = decidirSinal({ estado: r.estado, respondida: r.respondida, pergunta: detalhe.pergunta, falhou: semSessao ? null : (p?.falhou ?? null), arquiteta: p?.arquiteta, temFase: emCurso !== null, rotuloDoEstado: ESTADO[r.estado], agente: r.agente })
  const frase = sinal.motivo ? `${sinal.rotulo}. ${comPonto(umaLinha(sinal.motivo))}` : `${sinal.rotulo}.`
  // A fase diz o que ENTREGA (a frase do redator) e onde está no plano, como a mesa escreve.
  const agoraFase = emCurso && sinal.comFase ? `Agora: ${detalhe.resumoDoPlano?.[emCurso.numero] ?? emCurso.nome} (fase ${emCurso.numero} de ${a.fases.length})` : null

  const pergunta = detalhe.pergunta
  const documentos = useMemo(() => new Set(detalhe.documentos.map((d) => d.caminho)), [detalhe.documentos])
  // As mesmas props que a Gaveta passa ao cartão (App.tsx e Gaveta.tsx): o conteúdo e a montagem da resposta são os de hoje.
  const quem = useMemo(() => (pergunta ? quemDoPedido(pergunta, linhas) : undefined), [pergunta, linhas])
  const anterior = useMemo(() => ultimaRespostaDoJean(linhas), [linhas])
  const caminhos = useMemo(() => detalhe.documentos.map((d) => d.caminho), [detalhe.documentos])
  // A vista do cartão existe com o cartão aberto; sem ele, só enquanto a mensagem "nada espera" está à vista (a pessoa acabou de responder).
  const temPedido = pergunta !== null || noPedido
  const registrada = r.estado === 'registrada' && r.local === 'atividades'
  const feitas = a.fases.filter((f) => f.estado === 'ok').length

  return (
    <div className={`c-tela c-atv${fixa ? ' c-atv--fixa' : ''}${noPedido ? ' c-atv--pedido' : ''}${baixa ? ' c-atv--baixa' : ''}`} ref={tela}>
      <header className="c-barra c-barra--opcoes">
        <Elo
          para="/"
          className="c-voltar"
          aria-label="Voltar"
          onClick={(e) => {
            e.preventDefault()
            voltar('/')
          }}
        >
          <Icone nome="volta" />
        </Elo>
        <strong>Atividade</strong>
        <OpcoesDaAtividade detalhe={detalhe} aoEntregarRecado={setAvisoDoRecado} />
      </header>
      {/* A cabeça, a troca e o que vem depois são sempre os mesmos elementos: trocar de vista só muda as classes e o painel de
          baixo, então o foco fica na troca. Em Fases tudo rola junto (a troca gruda no topo); em Pedido e Conversa a cabeça encolhe e só
          a área de baixo rola. */}
      <div className={`c-atv__corpo ${corDaLinha(r.apelido, projetos)}${fixa ? '' : ' c-rolagem'}`}>
        <Cabeca
          detalhe={detalhe}
          filhos={
            <>
              <p className={no.marca === 'erro' ? 'c-erro-frase' : 'c-estado-frase'}>{frase}</p>
              {agoraFase && <p className="c-estado-frase c-estado-frase--fase">{agoraFase}</p>}
              {avisoDoRecado && (
                <p className="c-aviso-recado" role="status">
                  {avisoDoRecado}
                </p>
              )}
            </>
          }
        />
        <div className="c-miolo c-atv__troca">
          <nav className="c-troca" aria-label="O que mostrar">
            {(['resumo', 'conversa'] as const).map((qual) => {
              const escolhida = qual === parte
              const destino = qual === 'conversa' ? `/a/${slug}#conversa` : `/a/${slug}`
              // A Conversa é a marca da vez quando algo espera: é lá que a recomendação fica por último, e dali se decide. Com o disco, e
              // amarela enquanto não é a vista escolhida, para continuar chamando.
              const marcaDaVez = qual === 'conversa' && pergunta !== null
              const classe = escolhida ? 'c-botao c-botao--menor c-botao--cheio' : marcaDaVez ? 'c-botao c-botao--menor c-botao--vez' : 'c-botao c-botao--menor'
              return (
                <Elo
                  key={qual}
                  para={destino}
                  className={classe}
                  aria-current={escolhida ? 'page' : undefined}
                  // Trocar não empilha histórico: o voltar do celular tem de sair da atividade, não ir à outra vista dela.
                  onClick={(e) => {
                    e.preventDefault()
                    ir(destino, true)
                  }}
                >
                  {qual === 'conversa' && (
                    <>
                      {marcaDaVez && <i className="c-vez-ponto" aria-hidden="true" />}
                      Conversa
                      {marcaDaVez && <span className="c-so-leitor"> espera você</span>}
                    </>
                  )}
                  {qual === 'resumo' && (
                    <>
                      Fases
                      {a.fases.length > 0 && <span className="c-troca__n">{`${feitas}/${a.fases.length}`}</span>}
                    </>
                  )}
                </Elo>
              )
            })}
          </nav>
        </div>

        {conversaAberta && (
          <div className="c-atv__conversa" hidden={!conversa} inert={!conversa}>
            <ConversaDaAtividade detalhe={detalhe} linhas={linhas} aoMudar={aoMudar} />
          </div>
        )}
        {pedidoAberto && temPedido && (
          <div className="c-atv__pedido c-rolagem c-pedido-rolagem" hidden={!noPedido} inert={!noPedido}>
            {pergunta ? (
              <>
                {/* O que a barra preta do pedido dizia: o nome do pedido e há quanto tempo espera. */}
                <div className="c-miolo c-pedido-topo">
                  <strong>{rotuloCurtoDoPedido(pergunta)}</strong>
                  {haCurto(pergunta.em, agora) && <span className="c-dado">{haCurto(pergunta.em, agora)}</span>}
                </div>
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
                  documentos={caminhos}
                  aoAbrirDocumento={(c) => ir(`/a/${slug}#doc=${c}`)}
                  entregar={entregar}
                  aoResponder={aoResponder}
                />
              </>
            ) : (
              <div className="c-miolo c-vazio">
                <h2>Nada espera você nesta atividade.</h2>
                <a className="c-botao c-botao--cheio c-botao--larga" href={`/a/${slug}`} onClick={(e) => (e.preventDefault(), ir(`/a/${slug}`, true))}>
                  Ver a atividade
                </a>
              </div>
            )}
          </div>
        )}
        {parte === 'resumo' && (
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
              {/* A troca lá em cima já diz "Fases": o título fica só para a estrutura que o leitor de tela percorre. */}
              <h2 className="c-so-leitor">Fases</h2>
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
          </div>
        )}
      </div>
    </div>
  )
}
