// A frequência: o histórico da atividade, sempre em ordem de hora, com três
// pistas finas marcando quem fala (quadrado cheio, vazado, losango). Rola
// sozinha para o fim quando chega linha nova e o Jean já estava no fim; linha
// que chegou ao vivo ganha um destaque único.
//
// Item 22 (28/10): depois dos agentes a lista plana ficou ilegível. Agora cada
// perna (evento `agente`) é uma seção com cabeçalho fixo ao rolar — papel,
// modelo, hora, duração, custo, como a sessão nasceu —, os marcos ficam à
// vista e o mecânico (ferramentas, verificação, narração do dev) recolhe em
// "N passos mecânicos · ver". 31/10: a barra AGORA, que ficava fora da
// rolagem, saiu; o passo da vez e o relógio dele são a última linha do chat
// enquanto o turno corre (StatusDoTurno).

import { createContext, memo, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { type AcaoDoChat, APROVAR, botaoPorRotulo, confirmacaoDoChat, corpoDoBotao, DEVOLVER, respostasDoBotao, secaoDaAcao, separarAcoes, separarBlocosDeTask, separarComoConferi, separarPorQue, type TaskDoChat } from '../../compartilhado/cartao.ts'
import { BlocoDeTask } from './BlocoDeTask.tsx'
import { type CartaoDaAtividade, cartoesDasFalas, resumoDoAviso } from '../../compartilhado/avisos.ts'
import { CartaoResolvido, rotuloDoCartao, verCartao } from './ResultadoDoCartao.tsx'
import { type Ator, ehMecanica, type Linha } from '../../compartilhado/linhas.ts'
import { type MensagemACaminho, NADA_A_CAMINHO } from '../../compartilhado/mensagens-a-caminho.ts'
import { ehGate, type Pergunta } from '../../compartilhado/tipos.ts'
import { copiarTexto, IconeCopiar } from './copiar.tsx'
import { responder } from './dados.ts'
import { agoraDoChat, type AgoraDoChat, type Bloco, type BlocoDoChat, blocosDe, blocosDoChat, duracaoDaPerna, fasesEmCurso, filtrarPernas, nomeDaPerna, type Perna, pernasDe, rotuloDaSessaoNova, SESSAO_ROTULO } from '../../compartilhado/pernas.ts'
import { recomendacaoDoCartao } from './recomendacao.ts'
import { ATOR, dataExata, dur, haTempo, hora, modeloCurto, plural, relogio, rotuloDoContexto, tamanhoCurto, urlDoAnexo, usd } from './formatos.ts'
import { type AnexoVisivel, VisorDeAnexo } from './VisorDeAnexo.tsx'
import { LinkDaRegua } from './Teste.tsx'

/** G30: a referência da rodada de teste desta atividade, para o aviso do fim da rodada achar a página da Régua quando o campo `regua` do aviso não a diz. */
export const ReferenciaDoTeste = createContext<string | null>(null)

/** 31/10: a Frequência da Conversa lê como chat — a fala do Claude à esquerda, a do Jean à direita, copiar e a hora embaixo. Guarda a chave, para achar os anexos. */
const ModoChat = createContext<{ chave: string } | null>(null)

/** 01/11: cada bloco de código ganha o próprio copiar (o texto do bloco, sem a fala em volta). */
function BlocoDeCodigo({ children }: { children?: ReactNode }) {
  const pre = useRef<HTMLPreElement>(null)
  // 12/11 (pedido do Jean): no chat o bloco quebra a linha (nada de rolar para o lado) e nasce com 3 linhas; o que passa disso
  // abre no "Ver tudo". O CSS do chat corta a altura; aqui só se mede se sobrou texto escondido.
  const [aberto, setAberto] = useState(false)
  const [sobra, setSobra] = useState(false)
  useEffect(() => {
    const el = pre.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const medir = () => setSobra(el.scrollHeight > el.clientHeight + 2)
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div className="bloco-codigo" data-aberto={aberto || undefined} data-sobra={sobra || undefined}>
      <pre ref={pre} tabIndex={0}>{children}</pre>
      <BotaoCopiar texto={() => pre.current?.textContent ?? ''} rotulo="o bloco" />
      {(sobra || aberto) && (
        <button type="button" className="bloco-expandir" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>
          {aberto ? 'Ver menos' : 'Ver tudo'}
        </button>
      )}
    </div>
  )
}

/**
 * Item 6 (02/11): o cartão aberto da atividade, para o botão de ação do chat responder pelo MESMO caminho da dock. Só a tela da
 * atividade o fornece; fora dela (o chat principal) o marcador não vira botão.
 */
export type CartaoNaConversa = {
  slug: string
  pergunta: Pergunta | null
  /** Rodada de teste: o merge não tem aprovar (a dock também não oferece). */
  teste: boolean
  aoResponder?: () => void
  /** 09/11: todos os cartões da atividade com a resposta de cada um, para o aviso já respondido dizer o que foi feito. */
  cartoes?: readonly CartaoDaAtividade[]
  /** O texto do botão que leva ao cartão. Só o celular o preenche ("Ver cartão": lá o cartão é uma vista, não há dock); sem ele, "Ver na dock". */
  rotuloVer?: string
  /**
   * Só o celular preenche (a mesa fica como era): o texto do botão da recomendação presa no fim do chat. Presente, a recomendação vira
   * texto + "Seguir recomendação" e "Ver cartão" lado a lado, e o que é evidência ("Por quê", "Como conferi") sai: a decisão cabe
   * numa tela de 375 px, e quem quer o resto abre o cartão.
   */
  rotuloSeguir?: string
}
export const CartaoDaConversa = createContext<CartaoNaConversa | null>(null)

/**
 * 09/11 (pedido do Jean): o cartão de cada aviso e de cada fala do Claude que veio depois dele. O aviso e a recomendação levam o nome
 * do cartão como título; respondido o cartão, o turno inteiro vira um cartão cinza curto (compartilhado/avisos.ts, cartoesDasFalas).
 */
const CartoesDoChat = createContext<ReadonlyMap<string, CartaoDaAtividade>>(new Map())
const SEM_CARTOES = { porFala: new Map<string, CartaoDaAtividade>(), recolhidas: new Set<string>() }

/**
 * 08/11 (pedido do Jean): na conversa da ATIVIDADE os "Anotado · sem ação" não ficam no histórico — viram uma faixa temporária, no fim
 * do chat, com o que está rolando na fase atual (ou na vez de quem conduz, entre fases). Terminou a fase, a faixa some; começou outra,
 * ela volta com a nova. Os fatos continuam indo ao modelo no próximo aviso (é só a tela que muda).
 * `undefined` (fora da atividade): tudo como era. `null`: nada em curso — os anotados somem e não há faixa.
 */
export type FaixaNaConversa = { desde: string; rotulo: string } | null
export const FaixaDaConversa = createContext<FaixaNaConversa | undefined>(undefined)

// 03/11: os componentes do markdown são FIXOS. Criados a cada render (uma função nova no `pre`), o React os via como outro
// componente e remontava o bloco de código a cada tique do relógio da tela — a rolagem lateral do bloco voltava ao começo
// enquanto o Jean deslizava.
const PLUGINS = [remarkGfm]
const COMPONENTES = { pre: ({ children }: { children?: ReactNode }) => <BlocoDeCodigo>{children}</BlocoDeCodigo> }

const md = (t: string) => (
  <Markdown remarkPlugins={PLUGINS} components={COMPONENTES}>
    {t}
  </Markdown>
)

/**
 * 22/11 (o chat ficou lento para digitar): o relógio das linhas do chat anda de 15 em 15 segundos. A hora de uma mensagem é
 * "há N minutos", e com o tique de um segundo a lista inteira (milhares de elementos, o markdown de cada fala) era desenhada de novo
 * a cada segundo, mesmo sem nada mudar. Só o status do turno, que conta segundos, segue com o relógio fino.
 */
const GRAO_DO_RELOGIO_DO_CHAT = 15_000
const SEM_FASES_EM_CURSO: Set<number> = new Set()

/**
 * As horas (`em`) das mensagens que esta tela já mostrou como "a caminho". Quando a fala de verdade chega, ela entra no lugar da
 * outra sem a animação de chegada: para quem olha, é a mesma mensagem, que só deixou de estar a caminho. O conjunto é sempre o
 * mesmo objeto (quem lê olha na hora de desenhar), então mudar o conteúdo não redesenha nada.
 */
const JaMostradas = createContext<ReadonlySet<string>>(new Set())

/** As duas listas têm as mesmas linhas, na mesma ordem (cada linha é o mesmo objeto enquanto não muda). */
const mesmasLinhas = (a: readonly Linha[], b: readonly Linha[]) => a === b || (a.length === b.length && a.every((l, i) => l === b[i]))

/** Os dois mapas ligam as mesmas falas aos mesmos cartões. */
function mesmoMapa<V>(a: ReadonlyMap<string, V>, b: ReadonlyMap<string, V>): boolean {
  if (a === b) return true
  if (a.size !== b.size) return false
  for (const [k, v] of a) if (b.get(k) !== v) return false
  return true
}

const mesmoConjunto = (a: ReadonlySet<number>, b: ReadonlySet<number>) => a === b || (a.size === b.size && [...a].every((x) => b.has(x)))

/**
 * O valor de antes enquanto o novo é igual a ele. O mapa dos cartões e o conjunto das fases em curso nascem de novo a cada linha
 * que chega, quase sempre com o mesmo conteúdo; como toda linha da lista os recebe e compara por identidade, um objeto novo
 * redesenharia todas.
 */
function useMesmo<T>(valor: T, igual: (a: T, b: T) => boolean): T {
  const anterior = useRef(valor)
  const estavel = igual(anterior.current, valor) ? anterior.current : valor
  useEffect(() => {
    anterior.current = estavel
  }, [estavel])
  return estavel
}

export type PropsFrequencia = {
  linhas: readonly Linha[]
  fase: number | null
  desdeVivo: number
  perguntaAberta: string | null
  /** O nome do pedido aberto ("SPEC para aprovar"), para o status do turno dizer o que espera do Jean. */
  pedido: string | null
  estado: string
  /** "tudo": o mecânico aparece em linha; sem ele, recolhido por corrida em "N passos mecânicos". */
  detalhes: boolean
  alertaDeCadeia?: string
  agora: number
  /** A atividade está viva (sessão conduzindo): os relógios da perna e da fase em curso correm, e o status do turno aparece no fim. */
  ativa: boolean
  /** Os chips do filtro por papel; `null` = todos. */
  atores: ReadonlySet<Ator> | null
  /** G30: a referência, se a atividade é uma rodada de teste. */
  referenciaDoTeste?: string | null
  /** 30/10 (Conversa): o que dizer quando não há linha nenhuma — a frequência vazia da Conversa não fala da Arquiteta. */
  vazio?: { titulo: string; texto: string }
  /** 31/10: as falas viram mensagens de chat; a chave é a da conversa (os anexos moram nela). */
  chat?: { chave: string }
  /** 22/11: as mensagens enviadas que ainda não estão no transcrito; aparecem no fim do chat (compartilhado/mensagens-a-caminho.ts). */
  aCaminho?: readonly MensagemACaminho[]
}

/**
 * 22/11: memorizada. Quem a monta (a Conversa) redesenha a cada tecla da caixa de texto; sem isto, o transcrito inteiro ia junto.
 * Quem passa as propriedades tem de mantê-las estáveis (o objeto `chat`, a lista `aCaminho`).
 */
export const Frequencia = memo(function Frequencia(props: PropsFrequencia) {
  const caixa = useRef<HTMLDivElement>(null)
  const noFim = useRef(true)
  const faixa = useContext(FaixaDaConversa)
  const comFaixa = !!props.chat && faixa !== undefined
  // 14/11 (ponto 4): o anotado com alarme ("algo deu errado") fica no histórico, em vermelho — na faixa "Agora" ele sumia com a fase e o
  // login expirado de 13/11 passou como mais uma linha tracejada. Os outros anotados seguem na faixa.
  const ehAnotado = (l: Linha) => l.tipo === 'fala' && l.anotado === true && !RE_ALARME.test(l.texto.split('\n', 1)[0] ?? '')
  const ctxCartao = useContext(CartaoDaConversa)
  const cartoes = ctxCartao?.cartoes
  const pendente = ctxCartao?.pergunta ?? null
  const celular = ctxCartao?.rotuloSeguir !== undefined
  // Cartão aberto: a recomendação DELE sai do lugar na ordem do tempo e é desenhada por último, depois das anotações e de tudo que
  // chegou depois dela — o que a pessoa tem de decidir fica onde o olho termina. Respondido o cartão, ela volta ao lugar.
  const presaId = useMemo(() => (props.chat && pendente ? recomendacaoDoCartao(props.linhas, pendente) : null), [props.chat, props.linhas, pendente])
  const presa = useMemo(() => (presaId ? (props.linhas.find((l) => l.id === presaId) as Extract<Linha, { tipo: 'fala' }> | undefined) ?? null : null), [props.linhas, presaId])
  // Só no celular: cartão aberto sem recomendação (o chat ainda não avaliou, ou não vai) ganha um bloco que leva ao cartão.
  const semAvaliacao = celular && !!props.chat && !!pendente && !presa
  const doChat = useMemo(() => (props.chat && cartoes ? cartoesDasFalas(props.linhas, cartoes) : SEM_CARTOES), [props.chat, props.linhas, cartoes])
  const cartoesPorFala = useMesmo(doChat.porFala, mesmoMapa)
  const linhas = useMemo(() => props.linhas.filter((l) => !(comFaixa && ehAnotado(l)) && !doChat.recolhidas.has(l.id) && l.id !== presaId), [props.linhas, comFaixa, doChat, presaId])
  const daFaixa = useMemo(() => (comFaixa && faixa ? props.linhas.filter((l): l is Extract<Linha, { tipo: 'fala' }> => ehAnotado(l) && !!l.em && l.em >= faixa.desde) : []), [props.linhas, comFaixa, faixa])
  const todas = useMemo(() => pernasDe(linhas), [linhas])
  const pernas = useMemo(() => filtrarPernas(todas, props.atores, props.fase), [todas, props.atores, props.fase])
  const emCurso = useMesmo(
    useMemo(() => (props.ativa ? fasesEmCurso(props.linhas) : SEM_FASES_EM_CURSO), [props.linhas, props.ativa]),
    mesmoConjunto
  )
  // Olhando uma fase, o mecânico dela interessa (é o trabalho daquela fase): vale "tudo".
  const tudo = props.detalhes || props.fase !== null
  const aCaminho = props.chat ? (props.aCaminho ?? NADA_A_CAMINHO) : NADA_A_CAMINHO
  const total = pernas.reduce((s, p) => s + p.linhas.length, 0) + daFaixa.length + (presa ? 1 : 0) + aCaminho.length
  const status = useMemo(() => (props.ativa ? agoraDoChat(props.linhas) : null), [props.ativa, props.linhas])
  const relogioDasLinhas = props.chat ? Math.floor(props.agora / GRAO_DO_RELOGIO_DO_CHAT) * GRAO_DO_RELOGIO_DO_CHAT : props.agora
  const jaMostradas = useRef(new Set<string>()).current
  for (const m of aCaminho) jaMostradas.add(m.em)

  useEffect(() => {
    const c = caixa.current
    if (!c) return
    const medir = () => (noFim.current = c.scrollHeight - c.scrollTop - c.clientHeight < 80)
    c.addEventListener('scroll', medir, { passive: true })
    return () => c.removeEventListener('scroll', medir)
  }, [])
  // A recomendação que chega (ou o bloco que a antecede) leva a lista ao fim mesmo com a pessoa mais acima: é a decisão dela.
  const ultimaPresa = useRef<string | null>(null)
  const marcaDoFim = `${presaId ?? ''}|${semAvaliacao}`
  const quantasACaminho = useRef(0)
  useLayoutEffect(() => {
    const c = caixa.current
    const mudou = ultimaPresa.current !== marcaDoFim
    ultimaPresa.current = marcaDoFim
    // A mensagem que a pessoa acabou de enviar leva a lista ao fim, esteja a rolagem onde estiver: é o que ela quer ver.
    const enviou = aCaminho.length > quantasACaminho.current
    quantasACaminho.current = aCaminho.length
    if (c && props.fase === null && (noFim.current || enviou || (mudou && (presaId || semAvaliacao)))) c.scrollTop = c.scrollHeight
  }, [total, props.fase, !!status, marcaDoFim, aCaminho.length])
  // A conversa do celular fica montada e escondida (altura 0) enquanto a pessoa vê as fases: ao aparecer, o fim tem de estar à vista,
  // e o layout acima já rodou com a lista sem altura.
  useEffect(() => {
    const c = caixa.current
    if (!c || typeof ResizeObserver === 'undefined') return
    let alto = c.clientHeight
    const ro = new ResizeObserver(() => {
      const agora = c.clientHeight
      if (alto === 0 && agora > 0 && noFim.current && props.fase === null) c.scrollTop = c.scrollHeight
      alto = agora
    })
    ro.observe(c)
    return () => ro.disconnect()
  }, [props.fase])
  useLayoutEffect(() => {
    const c = caixa.current
    if (c && props.fase !== null) c.scrollTop = 0
  }, [props.fase])

  return (
    <ReferenciaDoTeste.Provider value={props.referenciaDoTeste ?? null}>
      <ModoChat.Provider value={props.chat ?? null}>
      <CartoesDoChat.Provider value={cartoesPorFala}>
      <JaMostradas.Provider value={jaMostradas}>
      <div className={`freq${props.chat ? ' chat' : ''}`} ref={caixa}>
        {props.linhas.length === 0 ? (
          <>
            <div className="vazio">
              <strong>{props.vazio ? props.vazio.titulo : props.estado === 'registrada' ? 'Registrada, ainda sem rodar.' : 'Nada nesta frequência ainda.'}</strong>
              {props.vazio ? props.vazio.texto : props.estado === 'registrada' ? 'Ela nasceu de um achado de outra atividade e espera a vez.' : 'Quando a Arquiteta começar, cada passo aparece aqui.'}
            </div>
            {/* O mesmo aviso do Traço, aqui porque é nesta página que o Jean decide se vale assumir a atividade. */}
            {props.estado === 'registrada' && props.alertaDeCadeia && (
              <ul className="traco-alertas alerta-da-mesa" aria-label="Alertas">
                <li>{props.alertaDeCadeia}</li>
              </ul>
            )}
          </>
        ) : pernas.length === 0 ? (
          presa ? null : <div className="vazio">
            <strong>Nada com este filtro.</strong>
            Tire o filtro de papel ou de fase para ver o resto.
          </div>
        ) : (
          pernas.map((p, i) => (
            <Secao key={p.abertura?.id ?? 'legado'} perna={p} primeira={i === 0} emCursoDaPerna={i === pernas.length - 1 && p.fim === null && props.ativa} tudo={tudo} fasesEmCurso={emCurso} agora={relogioDasLinhas} desdeVivo={props.desdeVivo} perguntaAberta={props.perguntaAberta} />
          ))
        )}
        {faixa && daFaixa.length > 0 && <FaixaDaFase rotulo={faixa.rotulo} linhas={daFaixa} agora={relogioDasLinhas} />}
        {status && <StatusDoTurno status={status} relogio={props.agora} pedido={props.pedido} />}
        {/* O que a pessoa enviou e a ponte ainda não escreveu: depois do status do turno (está na fila, atrás do que o Claude faz). */}
        {aCaminho.length > 0 && (
          <section className="perna" aria-label="Mensagens a caminho">
            <ol>
              {aCaminho.map((m) => (
                <MensagemEnviada key={m.em} m={m} naFila={props.ativa || props.perguntaAberta !== null} />
              ))}
            </ol>
          </section>
        )}
        {(presa || semAvaliacao) && props.chat && (
          <section className="perna perna-presa" aria-label="O que espera você">
            <ol>
              {presa ? <MensagemDeChat l={presa} nova={presa.seq >= props.desdeVivo} chave={props.chat.chave} agora={relogioDasLinhas} presa /> : <EsperaDoCartao />}
            </ol>
          </section>
        )}
      </div>
      </JaMostradas.Provider>
      </CartoesDoChat.Provider>
      </ModoChat.Provider>
    </ReferenciaDoTeste.Provider>
  )
})

/**
 * A mensagem enviada que ainda não está no transcrito: o mesmo balão do Jean, mais apagado, com o que falta embaixo ("enviando" ou
 * "na fila"). Some quando a fala de verdade chega, que entra no mesmo lugar.
 */
function MensagemEnviada({ m, naFila }: { m: MensagemACaminho; naFila: boolean }) {
  return (
    <li className="msg-linha do-jean a-caminho">
      <div className="msg">
        {m.texto && <div className="fala">{md(m.texto)}</div>}
        <div className="msg-pe" role="status">
          {m.anexos > 0 && <span>{plural(m.anexos, 'anexo', 'anexos')}</span>}
          <span title={naFila ? 'O Claude lê a mensagem quando terminar o que está fazendo.' : undefined}>{naFila ? 'na fila' : 'enviando…'}</span>
        </div>
      </div>
    </li>
  )
}

/** Os itens de um anotado ("**DECISÃO** — …"), sem o cabeçalho e sem o que só serve ao modelo. */
function itensDoAnotado(l: Extract<Linha, { tipo: 'fala' }>): string[] {
  const corpo = l.texto.split('\n').slice(1).join('\n').trim()
  return resumoDoAviso(corpo)
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
}

/** 08/11: a faixa da fase atual — os anotados desde que ela começou, os mais novos embaixo (até 6). Some com a fase. */
function FaixaDaFase({ rotulo, linhas, agora }: { rotulo: string; linhas: readonly Extract<Linha, { tipo: 'fala' }>[]; agora: number }) {
  const itens = linhas.flatMap(itensDoAnotado).slice(-6)
  const ultima = linhas.at(-1)?.em
  if (!itens.length) return null
  return (
    <div className="faixa-da-fase" role="status" aria-label={`Agora: ${rotulo}`}>
      <div className="faixa-cab">
        <span className="faixa-rotulo">Agora</span>
        <span className="faixa-fase" title={rotulo}>
          {rotulo}
        </span>
        {ultima && <time dateTime={ultima}>{haTempo(ultima, agora)}</time>}
      </div>
      <div className="faixa-itens">{md(itens.join('\n'))}</div>
    </div>
  )
}

/**
 * 31/10: o status do turno, a última linha do chat enquanto o Claude trabalha — o passo da vez (a ferramenta que roda,
 * "pensando", "lendo a sua mensagem") e há quanto tempo, com o relógio andando. Some quando o turno acaba; o que ficou
 * é o bloco "Claude · N passos" de sempre. Só o passo é anunciado (`aria-live`); o relógio, que muda a cada segundo, não.
 */
function StatusDoTurno({ status, relogio: tique, pedido }: { status: AgoraDoChat; relogio: number; pedido: string | null }) {
  const ha = status.desde ? Math.max(0, tique - Date.parse(status.desde)) : null
  return (
    <div className="status-do-turno" aria-label="O Claude está trabalhando">
      <i className="status-ponto" aria-hidden="true" />
      <span className="status-fazendo" aria-live="polite" title={status.fazendo}>
        {pedido ? `espera você · ${pedido}` : status.fazendo}
      </span>
      {ha !== null && <span className="status-ha">há {dur(ha)}</span>}
    </div>
  )
}

/**
 * Uma perna: o cabeçalho fixo ao rolar e as linhas dela, em blocos. A seção não forma caixa (`display: contents` no CSS):
 * os cabeçalhos de todas as pernas colam no topo da rolagem e o seguinte cobre o anterior — sem o empurrão que deixava
 * meia linha à mostra. O respiro entre pernas é o espaçador, não a margem da seção.
 */
const Secao = memo(function Secao({ perna: p, primeira, emCursoDaPerna, tudo, fasesEmCurso, agora, desdeVivo, perguntaAberta }: { perna: Perna; primeira: boolean; emCursoDaPerna: boolean; tudo: boolean; fasesEmCurso: Set<number>; agora: number; desdeVivo: number; perguntaAberta: string | null }) {
  const chegou = p.abertura !== null && p.abertura.seq >= desdeVivo
  // Em curso, o relógio corre até agora; fechada, a duração é fixa (até a próxima perna ou a conclusão).
  const duracao = duracaoDaPerna(p, emCursoDaPerna ? agora : null)
  const motivo = p.abertura?.motivo
  // No chat quem fala é sempre o Claude: o cabeçalho do trecho (papel, hora, duração) não diz nada e sai.
  const chat = useContext(ModoChat)
  const blocos = useMemo<(Bloco | BlocoDoChat)[]>(() => (chat ? blocosDoChat(p.linhas) : tudo ? p.linhas.map((linha) => ({ tipo: 'marco', linha })) : blocosDe(p.linhas)), [chat, tudo, p.linhas])
  return (
    <section className={`perna${chegou ? ' chegou' : ''}${emCursoDaPerna ? ' em-curso' : ''}`} data-papel={p.papel} aria-label={`Perna: ${nomeDaPerna(p)}`}>
      {!chat && <div className={`perna-vao${primeira ? ' primeira' : ''}`} aria-hidden="true" />}
      {!chat && (
      <header className="perna-cab">
        <i className={`forma ${p.papel}`} aria-hidden="true" />
        <strong>{nomeDaPerna(p)}</strong>
        {p.modelo && <span className="pm">{modeloCurto(p.modelo)}</span>}
        {p.inicio && <span className="pm">{hora(p.inicio)}</span>}
        {duracao !== null && (
          <span className={`pm${emCursoDaPerna ? ' vivo' : ''}`} title={emCursoDaPerna ? 'Em curso há' : 'Durou'}>
            {emCursoDaPerna ? relogio(duracao) : dur(duracao)}
          </span>
        )}
        {p.custoUsd !== null && (
          <span className="pm" title="O custo estimado das chamadas deste papel nesta perna">
            {usd(p.custoUsd)}
          </span>
        )}
        {/* Como a sessão nasceu, quando a ponte diz; sem o campo, o motivo da troca já conta a retomada. */}
        {/* Quando a ponte descartou uma sessão e abriu outra (contexto grande, retomada que falhou…), o chip diz por quê e toma o lugar do "sessão nova" simples. */}
        {p.sessaoNova ? (
          <span className="pm sessao-nova" title="A ponte não retomou a sessão anterior deste papel: abriu uma nova">
            {rotuloDaSessaoNova(p.sessaoNova)}
          </span>
        ) : p.sessao ? (
          <span className="pm sessao">{SESSAO_ROTULO[p.sessao]}</span>
        ) : motivo === 'retomada' ? (
          <span className="pm sessao">retomada</span>
        ) : null}
      </header>
      )}
      {p.linhas.length === 0 ? (
        <p className="perna-vazia">{emCursoDaPerna ? 'Acabou de receber a bola.' : 'Nada registrado nesta perna.'}</p>
      ) : (
        <ol>
          {blocos.map((b) =>
            b.tipo === 'marco' ? (
              <LinhaDaFrequencia key={b.linha.id} l={b.linha} nova={b.linha.seq >= desdeVivo} perguntaAberta={perguntaAberta} emCurso={fasesEmCurso} agora={agora} />
            ) : b.tipo === 'conferiu' ? (
              <ClaudeConferiu key={b.linhas[0]!.id} linhas={b.linhas} coisas={b.coisas} nova={b.linhas.at(-1)!.seq >= desdeVivo} />
            ) : (
              <BlocoMecanico key={b.linhas[0]!.id} linhas={b.linhas} passos={b.passos} desdeVivo={desdeVivo} perguntaAberta={perguntaAberta} emCurso={fasesEmCurso} agora={agora} />
            )
          )}
        </ol>
      )}
    </section>
  )
})

/**
 * 06/11 (atividade teste, item 4): o caminho de um turno do Claude num grupo só, recolhido — as ferramentas e as falas de
 * passagem, na ordem. A resposta vem solta logo depois.
 */
const ClaudeConferiu = memo(function ClaudeConferiu({ linhas, coisas, nova }: { linhas: Linha[]; coisas: number; nova: boolean }) {
  const primeira = linhas[0]!
  return (
    <li className={`linha mecanica-linha${nova ? ' chegou' : ''}`}>
      <span className="h">{hora(primeira.em)}</span>
      <Pista ator="claude" />
      <div className="c">
        <details className="ferrs">
          <summary>{coisas ? <>Claude conferiu {plural(coisas, 'coisa', 'coisas')}</> : <>Claude pensou no caminho</>}</summary>
          <ul>
            {linhas.flatMap((l) =>
              l.tipo === 'ferramentas'
                ? l.itens.map((i, k) => (
                    <li key={`${l.id}:${k}`} data-ok={i.ok === undefined ? undefined : i.ok}>
                      <b>{i.nome}</b>
                      <span>{i.alvo}</span>
                      {(i.ok !== undefined || i.ms != null) && (
                        <small className="ferr-fim">
                          {i.ok === false ? 'falhou' : i.ok === true ? 'ok' : ''}
                          {i.ms != null ? ` · ${dur(i.ms)}` : ''}
                        </small>
                      )}
                      {i.resumo && <code className="ferr-resumo">{i.resumo}</code>}
                    </li>
                  ))
                : l.tipo === 'fala'
                  ? [
                      <li key={l.id} className="fala-de-passagem">
                        {md(l.texto)}
                      </li>
                    ]
                  : []
            )}
          </ul>
        </details>
      </div>
    </li>
  )
}, (a, b) => a.coisas === b.coisas && a.nova === b.nova && mesmasLinhas(a.linhas, b.linhas))

/** Uma corrida de linhas mecânicas recolhida: "N passos mecânicos · ver". Abre em linha, com as mesmas linhas de sempre. */
export function BlocoMecanico({ linhas, passos, desdeVivo, perguntaAberta, emCurso, agora }: { linhas: Linha[]; passos: number; desdeVivo: number; perguntaAberta: string | null; emCurso: Set<number>; agora: number }) {
  const primeira = linhas[0]!
  const ultima = linhas.at(-1)!
  const nova = ultima.seq >= desdeVivo
  const quem = [...new Set(linhas.map((l) => ('ator' in l ? ATOR[l.ator] : null)).filter(Boolean))].join(', ')
  return (
    <li className={`mecanicos${nova ? ' chegou' : ''}`}>
      <span className="h">{hora(primeira.em)}</span>
      <span className="pistas" aria-hidden="true" />
      <details className="ferrs">
        <summary>
          {plural(passos, 'passo mecânico', 'passos mecânicos')}
          {quem && <span className="de"> · {quem}</span>} <span className="ver">ver</span>
        </summary>
        <ol>
          {linhas.map((l) => (
            <LinhaDaFrequencia key={l.id} l={l} nova={l.seq >= desdeVivo} perguntaAberta={perguntaAberta} emCurso={emCurso} agora={agora} />
          ))}
        </ol>
      </details>
    </li>
  )
}

/** O botão de copiar uma mensagem (ou um bloco dela): o texto vai para a área de transferência e o botão diz "copiado" por um instante. */
function BotaoCopiar({ texto: deOnde, rotulo = 'a mensagem' }: { texto: string | (() => string); rotulo?: string }) {
  const [copiado, setCopiado] = useState(false)
  async function copiar() {
    await copiarTexto(typeof deOnde === 'function' ? deOnde() : deOnde)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 1600)
  }
  return (
    <button type="button" className="msg-copiar" data-copiado={copiado || undefined} onClick={() => void copiar()} aria-label={copiado ? 'Copiado' : `Copiar ${rotulo}`} title={copiado ? 'Copiado' : `Copiar ${rotulo}`}>
      <IconeCopiar feito={copiado} />
    </button>
  )
}

/**
 * 31/10: uma fala da Conversa como mensagem de chat — a do Claude à esquerda, a do Jean à direita —, com a hora e o botão de
 * copiar logo abaixo. Na conversa principal a fala do Jean diz em que tela ele estava; os anexos (print, texto colado) vêm
 * embaixo do texto, a imagem como miniatura que abre inteira.
 */
type PropsDaMensagem = { l: Extract<Linha, { tipo: 'fala' }>; nova: boolean; chave: string; agora: number; /** É a recomendação do cartão aberto, presa no fim da lista. */ presa?: boolean }

/**
 * 22/11: a mensagem só é desenhada de novo quando ela muda ou quando o "há N minutos" dela passa a dizer outra coisa. O markdown de
 * cada fala é o que mais pesa na lista, e a hora de quase todas fica igual de um tique para o outro. O aviso do acompanhamento
 * mostra também a hora da RESPOSTA do cartão, que não sai da linha: esse acompanha o relógio.
 */
const mesmaMensagem = (a: PropsDaMensagem, b: PropsDaMensagem) =>
  a.l === b.l && a.nova === b.nova && a.chave === b.chave && !!a.presa === !!b.presa && (a.agora === b.agora || (!a.l.aviso && haTempo(a.l.em, a.agora) === haTempo(b.l.em, b.agora)))

const MensagemDeChat = memo(function MensagemDeChat({ l, nova: chegouAgora, chave, agora, presa = false }: PropsDaMensagem) {
  const [visto, setVisto] = useState<AnexoVisivel | null>(null)
  // A fala que já estava na tela como "a caminho" não chega de novo: entra sem a animação.
  const jaEstava = useContext(JaMostradas).has(l.em ?? '')
  const nova = chegouAgora && !jaEstava
  const cartao = useContext(CartoesDoChat).get(l.id) ?? null
  const rotuloVer = useContext(CartaoDaConversa)?.rotuloVer
  if (l.aviso && cartao?.resposta) return <CartaoResolvido c={{ ...cartao, resposta: cartao.resposta }} nova={nova} agora={agora} rotuloVer={rotuloVer} />
  if (l.aviso) return <AvisoDoAcompanhamento l={l} nova={nova} agora={agora} cartao={cartao} />
  const jean = l.ator === 'jean'
  // Itens 5 e 6 (02/11): na fala do Claude o marcador ```acao sai do texto (vira botão) e a ação recomendada ganha a faixa.
  const { texto: semAcoes, acoes } = jean ? { texto: l.texto, acoes: [] } : separarAcoes(l.texto)
  // O bloco ```task (entregar uma task à Arquiteta) só vale na fala do Claude: na do Jean é o texto que ele escreveu.
  const { texto, tasks } = jean ? { texto: semAcoes, tasks: [] as TaskDoChat[] } : separarBlocosDeTask(semAcoes)
  return (
    <li className={`msg-linha ${jean ? 'do-jean' : 'do-claude'}${nova ? ' chegou' : ''}${jaEstava ? ' ja-estava' : ''}`}>
      <div className="msg">
        {(texto || tasks.length > 0) && (
          <div className={`fala${l.marco ? ' marco' : ''}`}>
            {jean ? md(texto) : texto && <FalaComAcao texto={texto} acoes={acoes} titulo={cartao ? rotuloDoCartao(cartao.pergunta) : null} presa={presa} />}
            {tasks.map((t, i) => (
              <BlocoDeTask key={`${t.projeto}-${t.id}-${i}`} task={t} />
            ))}
          </div>
        )}
        {l.anexos && l.anexos.length > 0 && (
          <ul className="msg-anexos" aria-label="Anexos">
            {l.anexos.map((a) => (
              <li key={a.arquivo}>
                <button type="button" className="anexo-abrir" onClick={() => setVisto({ nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, url: urlDoAnexo(chave, a.arquivo) })} title={`Abrir ${a.nome} · ${tamanhoCurto(a.tamanho)}`}>
                  {a.tipo.startsWith('image/') ? <img src={urlDoAnexo(chave, a.arquivo)} alt={a.nome} loading="lazy" /> : <span className="anexo-arquivo">{a.nome}<small>{tamanhoCurto(a.tamanho)}</small></span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {/* O copiar e a hora só aparecem com o mouse por cima da mensagem (ou com o foco nela). */}
        <div className="msg-pe">
          {l.contexto && (
            <span className="etiqueta" title="Onde você estava ao escrever">
              {rotuloDoContexto(l.contexto)}
            </span>
          )}
          {texto && <BotaoCopiar texto={texto} />}
          <time dateTime={l.em} title={dataExata(l.em)}>
            {haTempo(l.em, agora)}
          </time>
        </div>
      </div>
      {visto && <VisorDeAnexo anexo={visto} aoFechar={() => setVisto(null)} />}
    </li>
  )
}, mesmaMensagem)

const AVISO_CURTO = 500

/** O cabeçalho de aviso ou anotado com alarme ("Anotado pelo acompanhamento: algo deu errado, …"). */
const RE_ALARME = /deu errado/i

/**
 * Só no celular: o cartão aberto sem recomendação do chat (ainda não avaliou, ou não vai). É a vez da pessoa e o cartão nunca fica
 * inalcançável: o bloco diz qual é e leva a ele. Quando a recomendação chega, ela toma este lugar.
 */
function EsperaDoCartao() {
  const ctx = useContext(CartaoDaConversa)
  return (
    <li className="msg-linha cartao-espera">
      <div className="espera">
        <span className="cartao-era">{rotuloDoCartao(ctx?.pergunta ?? null)}</span>
        <p>Este pedido espera você.</p>
        <button type="button" className="botao principal" onClick={() => verCartao()}>
          {ctx?.rotuloVer ?? 'Ver cartão'}
        </button>
      </div>
    </li>
  )
}

/** O botão "Ver na dock" do aviso pede à tela da atividade (App) que abra o cartão na gaveta (ResultadoDoCartao.tsx). */
export { EVENTO_VER_CARTAO } from './ResultadoDoCartao.tsx'

/**
 * 02/11: o aviso do acompanhamento (o servidor junta o que aconteceu na atividade e manda à conversa) não é balão do Jean: é uma
 * faixa de largura inteira, com o rótulo do que traz — vermelha quando algo deu errado, amarela quando pede o Jean —, e os itens
 * embaixo. A resposta do Claude (a avaliação e a ação recomendada) vem logo depois, como fala comum.
 */
function AvisoDoAcompanhamento({ l, nova, agora, cartao }: { l: Extract<Linha, { tipo: 'fala' }>; nova: boolean; agora: number; cartao: CartaoDaAtividade | null }) {
  const [cabeca = '', ...resto] = l.texto.split('\n')
  const tipos = cabeca.replace(/^(?:Aviso do|Anotado pelo) acompanhamento:\s*/, '').replace(/\.$/, '')
  // C3: a anotação (decisão e andamento que não acordaram o modelo) é linha de sistema: régua neutra, rótulo "Anotado".
  // 14/11 (ponto 4): o cartão manda na cor do aviso — 22 dos 34 avisos de cartão da semana de 09/11 saíram vermelhos (e sem o "Ver na dock")
  // só porque um "algo deu errado" falso caiu junto. O anotado com alarme é vermelho; os outros anotados, nota.
  const erro = RE_ALARME.test(tipos)
  const pede = /pede seu ok|pergunta|publica[çc][aã]o sem cart|publicou sem cart/.test(tipos)
  const nivel = l.anotado ? (erro ? 'erro' : 'nota') : pede ? 'pede' : erro ? 'erro' : null
  // 04/11: o aviso leva o cartão inteiro para o Claude; na tela ele já está na dock, então a faixa abre curta e o resto fica a um clique.
  // 06/11 (atividade teste, item 2): curta é UMA frase por fato ("A PO pede o ok da SPEC."), e o botão "Ver na dock" abre o cartão.
  const corpo = resto.join('\n').trim()
  const resumo = resumoDoAviso(corpo)
  const longo = resumo !== corpo || corpo.length > AVISO_CURTO
  const [inteiro, setInteiro] = useState(false)
  // 08/11 (6.4 da REIN): "Ver na dock" só existe enquanto o cartão deste aviso ESPERA o Jean — respondido, o clique não fazia nada. O
  // cartão pendente é o da atividade (o mesmo da dock); o aviso dele é o que chegou depois de o cartão nascer.
  const ctxDoCartao = useContext(CartaoDaConversa)
  const pendente = ctxDoCartao?.pergunta ?? null
  const doCartaoPendente = !!pendente && (!pendente.em || !l.em || Date.parse(l.em) >= Date.parse(pendente.em) - 5000)
  const pedeCartao = !l.anotado && nivel === 'pede' && doCartaoPendente
  return (
    <li className={`msg-linha do-aviso${nova ? ' chegou' : ''}`} data-nivel={nivel ?? undefined}>
      <div className="msg-aviso">
        <div className="aviso-cab">
          {/* 09/11 (pedido do Jean): o aviso de um cartão tem por título o que o cartão é ("Arquiteta · Aprovação · plano"). */}
          <span className="aviso-rotulo">{l.anotado ? (erro ? 'Alarme' : 'Anotado · sem ação') : cartao ? rotuloDoCartao(cartao.pergunta) : 'Acompanhamento'}</span>
          <span className="aviso-tipos">{tipos}</span>
          <time dateTime={l.em} title={dataExata(l.em)}>
            {haTempo(l.em, agora)}
          </time>
        </div>
        <div className="fala">{md(inteiro ? corpo : resumo.length > AVISO_CURTO ? `${resumo.slice(0, AVISO_CURTO).trimEnd()}…` : resumo)}</div>
        {(pedeCartao || longo) && (
          <div className="aviso-acoes">
            {pedeCartao && (
              <button type="button" className="link" onClick={() => verCartao()}>
                {ctxDoCartao?.rotuloVer ?? 'Ver na dock'}
              </button>
            )}
            {longo && (
              <button type="button" className="link" onClick={() => setInteiro((v) => !v)}>
                {inteiro ? 'Ver menos' : 'Ver o aviso inteiro'}
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

/**
 * Item 5: a fala do Claude com a seção "Ação recomendada" numa faixa própria; item 6: os botões do marcador ```acao dentro dela
 * (ou no fim, numa faixa só deles, quando a fala não tem a seção).
 */
function FalaComAcao({ texto: inteiro, acoes, titulo, presa = false }: { texto: string; acoes: AcaoDoChat[]; titulo: string | null; presa?: boolean }) {
  // No celular a recomendação presa leva só o que decide (o texto e os botões): o "Por quê" e o "Como conferi" ficam no cartão e na conversa.
  const seguir = useContext(CartaoDaConversa)?.rotuloSeguir
  const enxuta = presa && seguir !== undefined
  // 06/11: a evidência técnica ("Como conferi") fica recolhida no fim; o que o Jean lê primeiro é a ação.
  const { principal: semConferi, conferi } = separarComoConferi(inteiro)
  // 12/11 (pedido do Jean): o "Por quê" também nasce recolhido; à vista ficam a ação e a mensagem pronta.
  const { principal: texto, porque } = separarPorQue(semConferi)
  const motivo = !enxuta && porque && (
    <details className="como-conferi">
      <summary>Por quê</summary>
      {md(porque)}
    </details>
  )
  const evidencia = !enxuta && conferi && (
    <details className="como-conferi">
      <summary>Como conferi</summary>
      {md(conferi)}
    </details>
  )
  return (
    <>
      <FalaComAcaoSemEvidencia texto={texto} acoes={acoes} titulo={titulo} presaNoCelular={enxuta} />
      {motivo}
      {evidencia}
    </>
  )
}

function FalaComAcaoSemEvidencia({ texto, acoes, titulo, presaNoCelular = false }: { texto: string; acoes: AcaoDoChat[]; titulo: string | null; presaNoCelular?: boolean }) {
  const secao = secaoDaAcao(texto)
  const ctx = useContext(CartaoDaConversa)
  const caixa = presaNoCelular ? 'acao-recomendada acao-presa' : 'acao-recomendada'
  // 09/11 (pedido do Jean): a recomendação de um cartão abre com o nome dele — o mesmo título que fica no cartão curto depois.
  const cabeca = titulo && (secao || acoes.length > 0) ? <div className="fala-titulo">{titulo}</div> : null
  // Com um botão só, "Seguir recomendação" diz o que ele faz; com vários não dá para chamar todos assim, e eles mantêm o rótulo real.
  const rotuloNoBotao = presaNoCelular && acoes.length === 1 ? ctx?.rotuloSeguir : undefined
  const botoes = (acoes.length > 0 || presaNoCelular) && (
    <div className="acao-botoes">
      {acoes.map((a, i) => (
        <BotaoDaAcao key={`${a.cartao}-${a.resposta}-${i}`} acao={a} rotuloNoBotao={rotuloNoBotao} />
      ))}
      {presaNoCelular && (
        <button type="button" className="botao acao-ver" onClick={() => verCartao()}>
          {ctx?.rotuloVer ?? 'Ver cartão'}
        </button>
      )}
    </div>
  )
  if (!secao)
    return (
      <>
        {cabeca}
        {md(texto)}
        {botoes && <div className={caixa}>{botoes}</div>}
      </>
    )
  return (
    <>
      {cabeca}
      {secao.antes && md(secao.antes)}
      <div className={caixa}>
        {md(secao.acao)}
        {botoes}
      </div>
      {secao.depois && md(secao.depois)}
    </>
  )
}

type EstadoDoBotao = { fase: 'pronto' } | { fase: 'confirmar'; texto: string } | { fase: 'enviando' } | { fase: 'respondido'; rotulo: string } | { fase: 'erro'; mensagem: string }

/**
 * Item 6: o botão que responde o cartão da dock pelo mesmo caminho dela (`responder`, o mesmo corpo). Só com o cartão daquele id
 * ainda aberto; rótulo que o cartão não tem não vira botão; merge e plano confirmam antes; depois do clique, "Respondido".
 */
function BotaoDaAcao({ acao, rotuloNoBotao }: { acao: AcaoDoChat; /** Só o celular: o que o botão diz no lugar do rótulo do cartão ("Seguir recomendação"). O clique e o "Respondido" seguem com o rótulo real. */ rotuloNoBotao?: string }) {
  const ctx = useContext(CartaoDaConversa)
  const [estado, setEstado] = useState<EstadoDoBotao>({ fase: 'pronto' })
  if (!ctx) return null
  if (estado.fase === 'respondido') return <span className="acao-feita">Respondido: {estado.rotulo}</span>
  const p = ctx.pergunta
  if (!p || p.id !== acao.cartao)
    return (
      <button type="button" className="botao" disabled title="O cartão deste marcador não está mais aberto">
        {acao.resposta} · o cartão já foi respondido
      </button>
    )
  const botao = botaoPorRotulo(p, acao.resposta)
  // Rótulo que o cartão não tem, devolver sem dizer o que mudar ou aprovar o merge numa rodada de teste: sem botão.
  if (!botao || (botao.exigeComentario && !acao.comentario) || (ctx.teste && p.tipo === 'gate-merge' && botao.rotulo === APROVAR)) return null
  const pergunta = p
  const cartao = ctx
  // O botão do chat é o atalho da recomendação do Claude e tem de dizer o que faz: com comentário, o rótulo do cartão sozinho ("Aprovar")
  // esconde que o comentário vai junto. Quem quer outra coisa usa o cartão.
  const leva = ehGate(p.tipo) && !!acao.comentario.trim()
  const comJunto = (rotulo: string) => (leva && !/coment[áa]rio/i.test(rotulo) ? `${rotulo} + comentário` : rotulo)
  async function gravar(rotulo: string) {
    const corpo = corpoDoBotao(pergunta, rotulo, acao.comentario, acao.respostas)
    if (!corpo) return
    setEstado({ fase: 'enviando' })
    const r = await responder(cartao.slug, corpo)
    if (!r.ok) return setEstado({ fase: 'erro', mensagem: r.mensagem })
    setEstado({ fase: 'respondido', rotulo: rotulo === APROVAR ? comJunto(rotulo) : rotulo })
    cartao.aoResponder?.()
  }
  function clicar() {
    const bruto = confirmacaoDoChat(pergunta, acao.resposta, acao.comentario)
    // No chat quem escreveu o comentário foi o Claude, não a pessoa: só o começo do texto muda.
    const texto = bruto?.replace(/^Você escreveu um comentário\./, 'O comentário vai junto.') ?? null
    if (texto) return setEstado({ fase: 'confirmar', texto })
    void gravar(acao.resposta)
  }
  const comComentario = ehGate(p.tipo) && botao.rotulo === APROVAR && !!acao.comentario
  // 12/11: as perguntas da PO vão junto, como na dock — à vista, para o Jean saber o que o clique responde por ele.
  const junto = ehGate(p.tipo) ? respostasDoBotao(p, acao.respostas) : []
  return (
    <span className="acao-item">
      {junto.length > 0 && (
        <span className="acao-junto">
          <b>Vai junto</b>
          {junto.map((r) => (
            <span key={r.id}>
              {r.pergunta} <span aria-hidden="true">→</span> <strong>{r.resposta}</strong>
            </span>
          ))}
        </span>
      )}
      <button type="button" className="botao principal" disabled={estado.fase === 'enviando' || estado.fase === 'confirmar'} onClick={clicar} title={acao.comentario ? `Com o comentário: ${acao.comentario}` : rotuloNoBotao ? comJunto(acao.resposta) : undefined}>
        {rotuloNoBotao ?? comJunto(acao.resposta)}
      </button>
      {estado.fase === 'enviando' && <span className="situacao">Enviando…</span>}
      {estado.fase === 'erro' && (
        <span className="recusa" role="alert">
          {estado.mensagem}
        </span>
      )}
      {estado.fase === 'confirmar' && (
        <span className="acao-confirmar" role="alert">
          <b>{estado.texto}</b>
          <span className="acao-confirmar-botoes">
            {comComentario ? (
              estado.texto.startsWith('Este comentário parece pedir mudança') ? (
                // O aviso do merge: a Arquiteta não faz o merge com este comentário, então a ênfase segue na devolução.
                <>
                  <button type="button" className="botao" onClick={() => void gravar(APROVAR)}>
                    Aprovar mesmo assim
                  </button>
                  <button type="button" className="botao principal" onClick={() => void gravar(DEVOLVER)}>
                    Devolver com este comentário
                  </button>
                  <button type="button" className="botao" onClick={() => setEstado({ fase: 'pronto' })}>
                    Cancelar
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="botao principal" onClick={() => void gravar(APROVAR)}>
                    Aprovar + comentário
                  </button>
                  <button type="button" className="botao" onClick={() => void gravar(DEVOLVER)}>
                    Devolver com este comentário
                  </button>
                  <button type="button" className="botao" onClick={() => setEstado({ fase: 'pronto' })}>
                    Cancelar
                  </button>
                </>
              )
            ) : (
              <>
                <button type="button" className="botao principal" onClick={() => void gravar(acao.resposta)}>
                  Sim
                </button>
                <button type="button" className="botao" onClick={() => setEstado({ fase: 'pronto' })}>
                  Cancelar
                </button>
              </>
            )}
          </span>
        </span>
      )}
    </span>
  )
}

function Pista({ ator }: { ator: string }) {
  return (
    <span className="pistas" aria-hidden="true">
      <i className={ator} />
    </span>
  )
}

type PropsDaLinha = { l: Linha; nova: boolean; perguntaAberta: string | null; emCurso: Set<number>; agora: number }

export function LinhaDaFrequencia(p: PropsDaLinha) {
  const chat = useContext(ModoChat)
  if (chat && p.l.tipo === 'fala') return <MensagemDeChat l={p.l} nova={p.nova} chave={chat.chave} agora={p.agora} />
  return <LinhaComum {...p} />
}

/**
 * 22/11: a linha fora do balão de chat. Só o começo de uma fase em curso mostra relógio; as outras não mudam com o tempo e não
 * são desenhadas de novo a cada tique.
 */
const LinhaComum = memo(function LinhaComum({ l, nova, perguntaAberta, emCurso, agora }: PropsDaLinha) {
  const h = <span className="h">{hora(l.em)}</span>
  const cls = `linha${nova ? ' chegou' : ''}${ehMecanica(l) ? ' mecanica-linha' : ''}`
  switch (l.tipo) {
    case 'fase-inicio': {
      // A fase em curso leva um contador vivo (item 22): é o relógio que o Jean olha enquanto o dev roda.
      const viva = emCurso.has(l.fase) && l.em
      return (
        <li className={`separador${nova ? ' chegou' : ''}${viva ? ' viva' : ''}`}>
          Fase {l.fase} · {l.nome} {l.tentativa > 1 && <small>tentativa {l.tentativa}</small>}
          {viva ? <small className="vivo">em curso · {relogio(agora - Date.parse(l.em!))}</small> : <small>{hora(l.em)}</small>}
        </li>
      )
    }
    case 'fala':
      // 30/10 (Conversa): a fala do Jean lê como chat — à direita, sem pista.
      return (
        <li className={`${cls}${l.ator === 'jean' ? ' do-jean' : ''}`}>
          {h}
          <Pista ator={l.ator} />
          <div className="c">
            <div className="quem">
              {ATOR[l.ator]}
              {/* §11 R2: na conversa principal, a fala do Jean diz em que tela ele estava. */}
              {l.contexto && (
                <span className="etiqueta" title="Onde você estava ao escrever">
                  {rotuloDoContexto(l.contexto)}
                </span>
              )}
            </div>
            <div className={`fala${l.marco ? ' marco' : ''}`}>{md(l.texto)}</div>
          </div>
        </li>
      )
    case 'ferramentas': {
      const ultimo = l.itens.at(-1)
      // 30/10 (Conversa): o resultado de cada ferramenta (`ferramenta-fim`) entra no item — ok, tempo e o começo da saída.
      const falhas = l.itens.filter((i) => i.ok === false).length
      return (
        <li className={cls}>
          {h}
          <Pista ator={l.ator} />
          <div className="c">
            <details className="ferrs">
              <summary>
                {/* 06/11 (pedido do Jean): o chat não mostra o comando no resumo — "Claude conferiu 3 coisas"; o comando fica dentro. */}
                {l.ator === 'claude' ? (
                  <>Claude conferiu {plural(l.itens.length, 'coisa', 'coisas')}</>
                ) : (
                  <>
                    {ATOR[l.ator]} · {plural(l.itens.length, 'passo', 'passos')}: <code className="alvo">{ultimo?.alvo || ultimo?.nome}</code>
                  </>
                )}
                {falhas > 0 && <span className="ferr-falhas"> · {plural(falhas, 'falhou', 'falharam')}</span>}
              </summary>
              <ul>
                {l.itens.map((i, k) => (
                  <li key={k} data-ok={i.ok === undefined ? undefined : i.ok}>
                    <b>{i.nome}</b>
                    <span>{i.alvo}</span>
                    {(i.ok !== undefined || i.ms != null) && (
                      <small className="ferr-fim">
                        {i.ok === false ? 'falhou' : i.ok === true ? 'ok' : ''}
                        {i.ms != null ? ` · ${dur(i.ms)}` : ''}
                      </small>
                    )}
                    {i.resumo && <code className="ferr-resumo">{i.resumo}</code>}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </li>
      )
    }
    case 'permissao':
      // 30/10 (Conversa): o segundo e o terceiro degrau da permissão — o que pediu cartão, o que passou por regra ou lembrança, o que o piso negou.
      return (
        <li className={cls}>
          {h}
          <Pista ator="claude" />
          <div className={`c permissao-linha`} data-estado={l.estado}>
            <div className="quem">
              {l.estado === 'pedida' ? 'Pede permissão' : l.estado === 'negada' ? 'Negado' : 'Permitido'} · <b>{l.toolName}</b>
              <span className="pm">{l.classe}</span>
              {l.por && <span className="pm">{l.por === 'piso' ? 'piso do envelope' : l.por === 'regra' ? 'por regra' : l.por === 'lembrado' ? 'lembrado' : 'pelo cartão'}</span>}
            </div>
            <code className="ferr-resumo">{l.resumo}</code>
            {l.motivo && <div className="permissao-motivo">{l.motivo}</div>}
          </div>
        </li>
      )
    case 'turno-fim':
      return (
        <li className={cls}>
          {h}
          <Pista ator="claude" />
          <div className="c mecanica">
            <div className="quem">Fim do turno</div>
            <code>
              {l.interrompido ? 'interrompido · ' : ''}
              {l.erro ? `erro: ${l.erro} · ` : ''}
              {l.duracaoMs != null ? `${dur(l.duracaoMs)} · ` : ''}
              {l.custoUsd != null ? usd(l.custoUsd) : ''}
            </code>
          </div>
        </li>
      )
    case 'agente':
      // A troca de bola é o cabeçalho da seção (Secao); nunca chega aqui como linha.
      return null
    case 'fase-fim':
      return (
        <li className={cls}>
          {h}
          <Pista ator="executor" />
          <div className="c resultado">
            <span className={`sel ${l.codigo === 0 ? 'ok' : 'falhou'}`}>{l.codigo === 0 ? 'PASSOU' : l.codigo == null ? 'SEM TESTE' : 'FALHOU'}</span>
            <span>
              Teste da fase {l.fase}: <code>{l.comando ?? '—'}</code>
            </span>
            <span className="m">
              {dur(l.ms)} · {usd(l.custoUsd)}
            </span>
          </div>
        </li>
      )
    case 'gate':
      return (
        <li className={cls}>
          {h}
          <Pista ator="arquiteta" />
          <div className="c">
            <div className="quem">{l.respondidoPor === 'duble' ? 'Dublê do Jean' : l.respondidoPor === 'chat' ? 'Chat (conferência)' : l.respondidoPor === 'prazo' ? 'Prazo (sem o Jean)' : 'Jean'}</div>
            <div className="fala marco">
              {l.alvo === 'merge' ? (l.aprovado ? 'Merge autorizado' : 'Merge devolvido') : l.alvo === 'conclusao' ? (l.aprovado ? 'Conclusão autorizada' : 'Conclusão devolvida') : l.alvo === 'spec' ? (l.aprovado ? 'SPEC aprovada' : 'SPEC devolvida') : l.specJunto ? (l.aprovado ? 'SPEC e plano aprovados' : 'SPEC e plano devolvidos') : l.aprovado ? 'Plano aprovado' : 'Plano devolvido'}
              {l.previa ? ' antes de começar (/exec-plan)' : ''}.
            </div>
            {l.respondidoPor === 'duble' && <div className="respondido-duble">respondido pelo dublê</div>}
          </div>
        </li>
      )
    case 'pergunta':
      return (
        <li className={cls}>
          {h}
          <Pista ator={l.ator} />
          <div className="c pergunta-linha">
            <div className="quem">{ATOR[l.ator]} perguntou</div>
            <div className="fala">{md(l.texto)}</div>
            {perguntaAberta === l.perguntaId && <div className="aberta">aberta: responda na gaveta (Documentos)</div>}
            {/* G30: o cartão que o dublê já respondeu diz quando, para não parecer que ficou aberto. */}
            {l.dubleEm && <div className="respondido-duble">respondido pelo dublê às {hora(l.dubleEm, false)}</div>}
          </div>
        </li>
      )
    case 'resposta':
      return (
        <li className={cls}>
          {h}
          <Pista ator="arquiteta" />
          <div className="c">
            <div className="quem">{l.respondidoPor === 'duble' ? 'Dublê do Jean respondeu' : l.respondidoPor === 'chat' ? 'Chat respondeu (conferência)' : l.respondidoPor === 'prazo' ? 'Prazo (sem o Jean): a Arquiteta seguiu a recomendação' : 'Jean respondeu'}</div>
            <div className="fala marco">{l.texto}</div>
            {l.respondidoPor === 'duble' && <div className="respondido-duble">respondido pelo dublê</div>}
            {l.respondidoPor === 'prazo' && <div className="respondido-duble">o prazo venceu sem resposta do Jean; vale a decisão provisória, que vai no cartão do merge</div>}
          </div>
        </li>
      )
    case 'duble':
      // O marco do que o dublê decidiu: "DUBLÊ · gate-plano · aprovado". A resposta em si é a linha de cima.
      return (
        <li className={cls}>
          {h}
          <Pista ator="arquiteta" />
          <div className="c duble-linha">
            <div className="fala marco">
              DUBLÊ · {l.cartao} · {l.decisao}
            </div>
            {l.texto && <div className="duble-texto">{l.texto}</div>}
          </div>
        </li>
      )
    case 'rodada-de-teste':
      return <LinhaDaRodadaDeTeste l={l} cls={cls} h={h} />
    case 'review':
      return (
        <li className={cls}>
          {h}
          <Pista ator="revisor" />
          <div className="c review-linha">
            {/* G.29 item 23: a síntese é o segundo review final sem releitura do diff — só a contagem do que ficou desde o anterior. */}
            <div className="quem">Revisor · {l.final ? (l.sintese ? 'review final · síntese, sem releitura' : 'review final') : 'review da fase'}</div>
            {l.achados && (
              <>
                <b>{l.achados.bloqueia}</b> bloqueia · <b>{l.achados.corrige}</b> corrige
                {l.achados.endurece !== null && (
                  <>
                    {' '}
                    · <b>{l.achados.endurece}</b> endurece
                  </>
                )}{' '}
                · <b>{l.achados.nit}</b> nit{' '}
              </>
            )}
            <span className="m">{dur(l.ms)}</span>
          </div>
        </li>
      )
    case 'mecanica':
      // G.29 bloco 1: o harness ou a ponte agindo (verificação do projeto, observação recusada): fica nos detalhes, em mono,
      // e a falha nova ganha a única marca vermelha da Frequência — é o que impede a fase de fechar.
      return (
        <li className={cls}>
          {h}
          <Pista ator={l.ator} />
          <div className="c mecanica" data-falha={l.falha || undefined}>
            <div className="quem">{ATOR[l.ator]}</div>
            <code>{l.texto}</code>
          </div>
        </li>
      )
    case 'conclusao':
      return (
        <li className={cls}>
          {h}
          <Pista ator="arquiteta" />
          <div className="c">
            <div className="boletim">
              {md(l.texto)}
              {l.custo && (
                <p>
                  <code>
                    fases {usd(l.custo.fases)} · condução {usd(l.custo.conducao)} · total {usd(l.custo.total)}
                  </code>
                </p>
              )}
              {/* G.29: o que o fechamento deixou para depois (o detalhe está na ficha e em Pendências, na gaveta). */}
              {l.pendencias !== null && (
                <p>
                  <code>{l.pendencias === 0 ? 'nenhuma pendência registrada' : plural(l.pendencias, 'pendência registrada', 'pendências registradas')}</code>
                </p>
              )}
            </div>
          </div>
        </li>
      )
  }
}, (a, b) => a.l === b.l && a.nova === b.nova && a.perguntaAberta === b.perguntaAberta && a.emCurso === b.emCurso && (a.agora === b.agora || a.l.tipo !== 'fase-inicio'))

/**
 * O fim da rodada de teste (G30): a ponte mediu, não pediu o merge e guardou a rodada na régua. O marco diz o placar do gabarito
 * ("N de M") e leva à página Régua, onde a rodada está ao lado das outras. A referência vem do campo `regua` do aviso; sem ela,
 * da própria atividade.
 */
function LinhaDaRodadaDeTeste({ l, cls, h }: { l: Extract<Linha, { tipo: 'rodada-de-teste' }>; cls: string; h: ReactNode }) {
  const daAtividade = useContext(ReferenciaDoTeste)
  const referencia = l.referencia ?? daAtividade
  return (
    <li className={cls}>
      {h}
      <Pista ator="arquiteta" />
      <div className="c rodada-de-teste-linha">
        <div className="fala marco">
          RODADA DE TESTE{l.rodada !== null ? ` ${l.rodada}` : ''} · {l.placar ? `placar ${l.placar.ok} de ${l.placar.total}` : 'placar indisponível'}
        </div>
        <div className="duble-texto">
          Medida e guardada, sem merge. <LinkDaRegua referencia={referencia}>ver na Régua</LinkDaRegua>
        </div>
      </div>
    </li>
  )
}
