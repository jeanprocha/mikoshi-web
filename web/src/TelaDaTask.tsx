// 21/11/2026: a tela de UMA task, aberta na própria aba (/p/<apelido>/t/<id>). O dono pediu que toda task desse para abrir "na tela
// de atividade": task e atividade são a mesma coisa para ele. Por isso a moldura é a da atividade (a ficha grande e as portas
// Terminal, Banco e VPN).
//
// 22/11 (segunda rodada, depois de o dono ver no ar): UM cabeçalho fixo no topo da coluna, que não rola com a página e leva tudo o que
// diz "em que pé está a task e o que faço com ela": a ficha, o STATUS com os botões de ação (o status mora só ali) e o CAMINHO, uma trilha
// horizontal de cinco passos com nomes que se explicam. O corpo rola por baixo: o cartão "A PO pergunta" (opções marcáveis no formato do
// cartão da dock, recomendada já marcada), o pedido, a SPEC, os comentários, o histórico, o retrato do Azure e as atividades ligadas.
//
// Regra de ouro (a mesma da lista): nenhum botão finge uma ação. Só há botão para o que uma rota faz de verdade (responder à PO,
// comentar, mudar o status, entregar à Arquiteta) ou para navegar (abrir a atividade).

import { type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { escolhasIniciais, type EscolhaDaSpec, LIMITE_RESPOSTA_DA_SPEC } from '../../compartilhado/spec.ts'
import {
  type AcaoDeStatus,
  acoesDeStatus,
  codigoDaTask,
  esperaAPo,
  estadoDaCitacao,
  fraseDasCitacoes,
  mandaAAtividade,
  respostaDasPerguntasDaPo,
  ROTULO_DO_STATUS,
  semAsPerguntasAbertas,
  significadoDoStatus,
  temRespostaDaPo
} from '../../compartilhado/tasks.ts'
import type { CitacaoDeAtividade, DetalheDaTask, PerguntaDaSpec, TaskDaTela, TasksDoProjeto } from '../../compartilhado/tipos.ts'
import { BotaoVpn } from './BotaoVpn.tsx'
import { ComentariosDaTask } from './ComentariosDaTask.tsx'
import { comentarNaTask, detalheDaTask, entregarTask, iniciarTask, mudarStatusDaTask, responderAPo, type Lista } from './dados.ts'
import { ESTADO, relativo } from './formatos.ts'
import { SpecDaTask } from './SpecDaTask.tsx'
import { data, dataHora, linhaDaOrigem, quem } from './Tasks.tsx'

/** Os títulos do markdown (SPEC, pedido) descem de nível: a página já tem o seu h1 e os h2 das seções, e um `# Título` da SPEC não pode ser outro h1. */
const TITULOS_DO_MARKDOWN = { h1: 'h3', h2: 'h3', h3: 'h4', h4: 'h5', h5: 'h6' } as const
const Md = ({ children }: { children: string }) => (
  <Markdown remarkPlugins={[remarkGfm]} components={TITULOS_DO_MARKDOWN}>
    {children}
  </Markdown>
)

type Gravacao = Promise<{ ok: true } | { ok: false; mensagem: string }>

const CHAVE_FICHA_DA_TASK = 'mikoshi.ficha-da-task-aberta'

// ------------------------------------------------------------------ o cartão "A PO pergunta"

/** As opções que a pergunta mostra: as dela, ou, sem opções mas com recomendação, a recomendação como UMA opção (o dono a aceita deixando marcada). */
const opcoesDaPergunta = (q: PerguntaDaSpec) => (q.opcoes.length > 0 ? q.opcoes : q.recomendacao ? [{ rotulo: q.recomendacao, porque: undefined }] : [])

/**
 * Uma pergunta no formato do cartão da dock: "Pergunta N de M", o texto em destaque, as opções (`button.opcao`, a recomendada já
 * marcada e com o selo) e o campo "Outra resposta". Diferente da dock, aqui há várias perguntas num envio só: clicar numa opção
 * MARCA, não envia. O texto livre vale mais que a opção: com texto escrito a opção marcada aparece esmaecida (e `aria-checked`
 * falso), para o dono ver o que vai valer.
 */
function PerguntaDaPo(p: { q: PerguntaDaSpec; n: number; total: number; e: EscolhaDaSpec; ocupado: boolean; aoEscolher: (e: Partial<EscolhaDaSpec>) => void }) {
  const idTexto = useId()
  const opcoes = opcoesDaPergunta(p.q)
  const vale = p.e.outra.trim() === ''
  return (
    <li className="po-pergunta">
      <span className="po-pergunta-n" id={`${idTexto}-n`}>
        Pergunta {p.n} de {p.total}
      </span>
      <p className="po-pergunta-texto" id={`${idTexto}-t`}>
        {p.q.texto}
      </p>
      {opcoes.length > 0 && (
        <div className="opcoes" role="radiogroup" aria-labelledby={`${idTexto}-n ${idTexto}-t`}>
          {opcoes.map((o) => {
            const marcada = vale && p.e.opcao === o.rotulo
            return (
              <button
                key={o.rotulo}
                type="button"
                role="radio"
                aria-checked={marcada}
                className={`opcao${marcada ? ' escolhida' : ''}${!vale && p.e.opcao === o.rotulo ? ' esmaecida' : ''}`}
                disabled={p.ocupado}
                // Escolher uma opção é escolher por ela: o texto livre, se havia, sai (senão ele continuaria valendo mais).
                onClick={() => p.aoEscolher({ opcao: o.rotulo, outra: '' })}
              >
                <strong>
                  {o.rotulo}
                  {o.rotulo === p.q.recomendacao && <span className="rec">recomendada</span>}
                  {marcada && <span className="marca">marcada</span>}
                </strong>
                {o.porque && <span className="porque">{o.porque}</span>}
              </button>
            )
          })}
        </div>
      )}
      <label className="campo-texto">
        <span>Outra resposta{opcoes.length > 0 ? ' (vale mais que a opção marcada)' : ''}</span>
        <textarea className="comentario curta" value={p.e.outra} disabled={p.ocupado} maxLength={LIMITE_RESPOSTA_DA_SPEC} placeholder="Opcional." onChange={(ev) => p.aoEscolher({ outra: ev.target.value })} />
      </label>
    </li>
  )
}

/**
 * O cartão branco das perguntas da PO, com a cara do cartão de pedido da atividade. Com perguntas, cada uma tem as opções para marcar
 * (a recomendada já vem marcada) e o campo "Outra resposta"; a resposta vai montada em texto por `respostaDasPerguntasDaPo`. Com uma
 * proposta de divisão (ou sem pergunta nenhuma) a resposta é texto livre, como já era: a divisão se aceita respondendo "sim".
 * Fica em componente próprio com `key` da task e da última mudança dela: se a PO perguntar de novo, as escolhas recomeçam.
 */
function CartaoDaPo(p: { task: TaskDaTela; d: DetalheDaTask | null; escrita: boolean; ocupado: boolean; enviar: (texto: string) => Promise<boolean> }) {
  const { task: t } = p
  const proposta = p.d?.po?.proposta ?? t.po?.proposta ?? []
  const perguntas = t.perguntasDaPo
  const [escolhas, setEscolhas] = useState<Record<string, EscolhaDaSpec>>(() => escolhasIniciais(perguntas))
  const [livre, setLivre] = useState('')
  const idLivre = useId()
  const escolher = (id: string, e: Partial<EscolhaDaSpec>) => setEscolhas((atual) => ({ ...atual, [id]: { ...(atual[id] ?? { opcao: null, outra: '' }), ...e } }))
  const porOpcoes = perguntas.length > 0 && proposta.length === 0
  const bloqueado = p.ocupado || !p.escrita

  return (
    <section className="pedido pedido-po" aria-label="A PO pergunta" aria-live="polite">
      <div className="rotulo pedido-cab">
        <span className="pedido-quem">
          <i className="forma po" aria-hidden="true" />
          <span>PO</span>
        </span>
        <span className="pedido-natureza">{proposta.length > 0 ? 'Proposta de divisão' : 'Pergunta'}</span>
      </div>
      <div className="corpo">
        <div className="pedido-conteudo">
          <h2 className="pedido-titulo">A PO pergunta</h2>
          {porOpcoes ? (
            <ol className="po-perguntas">
              {perguntas.map((q, i) => (
                <PerguntaDaPo key={q.id} q={q} n={i + 1} total={perguntas.length} e={escolhas[q.id] ?? { opcao: null, outra: '' }} ocupado={p.ocupado} aoEscolher={(e) => escolher(q.id, e)} />
              ))}
            </ol>
          ) : (
            <>
              {perguntas.length > 0 && (
                <ol className="task-perguntas pedido-lista">
                  {perguntas.map((q) => (
                    <li key={q.id}>{q.texto}</li>
                  ))}
                </ol>
              )}
              {proposta.length > 0 && (
                <>
                  <p className="pedido-nota">A PO propõe dividir esta task em {proposta.length === 1 ? 'uma task' : `${proposta.length} tasks`}:</p>
                  <ol className="task-perguntas pedido-lista">
                    {proposta.map((x, i) => (
                      <li key={i}>{x.titulo}</li>
                    ))}
                  </ol>
                </>
              )}
            </>
          )}
        </div>
        <div className="pedido-pe">
          {/* Sem o módulo das tasks na ponte (as fixtures, uma máquina atrasada) o cartão aparece inteiro, mas o botão fica desligado e o motivo escrito. */}
          {porOpcoes ? (
            <div className="acoes">
              <button type="button" className="botao principal" disabled={bloqueado || !temRespostaDaPo(perguntas, escolhas)} onClick={() => void p.enviar(respostaDasPerguntasDaPo(perguntas, escolhas))}>
                {p.ocupado ? 'Enviando…' : 'Responder à PO'}
              </button>
              <span className="pedido-nota">A PO lê as respostas e tenta de novo. Pergunta sem resposta fica a cargo dela.</span>
            </div>
          ) : (
            <>
              <label className="campo-texto" htmlFor={idLivre}>
                <span>{proposta.length > 0 ? 'Outra resposta (no lugar de aceitar a divisão)' : 'Sua resposta'}</span>
                <textarea id={idLivre} className="comentario" rows={3} maxLength={2000} value={livre} disabled={bloqueado} onChange={(e) => setLivre(e.target.value)} placeholder="Responda à PO." />
              </label>
              <div className="acoes">
                {proposta.length > 0 && (
                  <button type="button" className="botao principal" disabled={bloqueado} onClick={() => void p.enviar('sim')}>
                    Aceitar a divisão
                  </button>
                )}
                <button type="button" className={`botao${proposta.length > 0 ? '' : ' principal'}`} disabled={bloqueado || !livre.trim()} onClick={() => void p.enviar(livre.trim())}>
                  {p.ocupado ? 'Enviando…' : 'Responder à PO'}
                </button>
                <span className="pedido-nota">{proposta.length > 0 ? 'Aceitar responde "sim" à PO. A PO lê a resposta e tenta de novo.' : 'A PO lê a sua resposta e tenta de novo.'}</span>
              </div>
            </>
          )}
          {!p.escrita && <p className="pedido-nota">Só leitura: a ponte desta máquina ainda não tem o módulo das tasks, então não dá para responder por aqui.</p>}
        </div>
      </div>
    </section>
  )
}

// ------------------------------------------------------------------ a tela

function Secao(p: { titulo: string; children: ReactNode; id?: string }) {
  const id = useId()
  return (
    <section className="task-pagina-secao" aria-labelledby={id} data-secao={p.id}>
      <h2 id={id}>{p.titulo}</h2>
      {p.children}
    </section>
  )
}

/**
 * 28/11/2026: as atividades que citam a task no texto, ligadas ou não a ela. Uma atividade abre sem se ligar à task do Azure que
 * implementa; sem esta seção a task seguia "espera você" com oito atividades já mergeadas e nada na tela dizia isso. A data é a do
 * fechamento, ou a da criação quando a atividade não fechou.
 */
function CitadaPor(p: { itens: CitacaoDeAtividade[]; total: number; concluidas: number; aoAbrir: (slug: string) => void }) {
  return (
    <Secao titulo="Atividades que citam esta task" id="citadas">
      <p className="task-quieto">
        {fraseDasCitacoes(p.total, p.concluidas)}
        {p.total > p.itens.length ? ` Aqui, as ${p.itens.length} mais novas.` : ''}
      </p>
      <div className="ficha-task-ligadas">
        <ul>
          {p.itens.map((c) => {
            const dia = data(c.fechadaEm ?? c.criadaEm ?? '')
            return (
              <li key={c.slug} data-estado={c.estado}>
                <button type="button" className="link-da-ficha" onClick={() => p.aoAbrir(c.slug)} title={`Abrir a aba da atividade ${c.slug}`}>
                  {c.titulo}
                </button>
                <span className="ficha-task-nota">
                  {estadoDaCitacao(c.estado)}
                  {dia ? ` · ${dia}` : ''}
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </Secao>
  )
}

export function TelaDaTask(p: {
  apelido: string
  id: string
  tasks: { dados: TasksDoProjeto | null; erro: string | null; recarregar: () => void }
  lista: Lista | null
  agora: number
  aoAbrirAtividade: (slug: string) => void
  /** As portas do projeto (Terminal, Banco), as mesmas da tela da atividade; as gavetas são da mesa toda (App). */
  terminalAberto: boolean
  aoAbrirTerminal: () => void
  bancoAberto: boolean
  aoAbrirBanco: () => void
}) {
  const { apelido, id, agora } = p
  const { dados, erro: erroDasTasks, recarregar } = p.tasks
  const task = dados?.tasks.find((x) => x.id === id) ?? null
  const escrita = dados?.moduloDasTasks === true

  const [d, setD] = useState<DetalheDaTask | null>(null)
  const [erroDoDetalhe, setErroDoDetalhe] = useState(false)
  const [versao, setVersao] = useState(0)
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [recusa, setRecusa] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState<AcaoDeStatus | null>(null)
  const [entregando, setEntregando] = useState(false)
  const [iniciando, setIniciando] = useState(false)
  const [motivo, setMotivo] = useState('')
  // "Detalhes" da ficha, como na tela da atividade: a escolha é do navegador (aberta numa task, aberta nas próximas).
  const [aberta, setAberta] = useState(() => {
    try {
      return localStorage.getItem(CHAVE_FICHA_DA_TASK) === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(CHAVE_FICHA_DA_TASK, aberta ? '1' : '0')
    } catch {
      // sem armazenamento (janela anônima, dados bloqueados): a escolha vale só nesta tela
    }
  }, [aberta])
  const idComentario = useId()
  const idMotivo = useId()

  // Relê quando a task muda no disco (`mudouEm` e o status vêm da lista, que já se atualiza sozinha) e depois de cada gravação.
  const mudouEm = task?.mudouEm
  const status = task?.status
  const existe = task !== null
  useEffect(() => {
    if (!existe) return
    let vivo = true
    detalheDaTask(apelido, id)
      .then((x) => vivo && (setD(x), setErroDoDetalhe(false)))
      .catch(() => vivo && setErroDoDetalhe(true))
    return () => {
      vivo = false
    }
  }, [apelido, id, existe, mudouEm, status, versao])

  // O cabeçalho é fixo e cobre o topo da coluna: o foco de teclado (Tab até um campo, âncora) não pode ficar por baixo dele. A altura dele
  // vira `scroll-padding-top` da coluna, que o navegador respeita ao rolar até o foco.
  const cab = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = cab.current
    const coluna = el?.closest<HTMLElement>('main')
    if (!el || !coluna) return
    const medir = () => coluna.style.setProperty('--cab-alto', `${el.offsetHeight}px`)
    medir()
    const o = new ResizeObserver(medir)
    o.observe(el)
    return () => o.disconnect()
  }, [existe])

  const aoGravou = () => {
    setVersao((n) => n + 1)
    recarregar()
  }
  async function gravar(fazer: () => Gravacao) {
    setOcupado(true)
    setRecusa(null)
    const r = await fazer()
    setOcupado(false)
    if (!r.ok) {
      setRecusa(r.mensagem)
      return false
    }
    aoGravou()
    return true
  }
  const comentar = async () => {
    if (await gravar(() => comentarNaTask(apelido, id, texto.trim()))) setTexto('')
  }
  const mudar = async (a: AcaoDeStatus) => {
    if (await gravar(() => mudarStatusDaTask(apelido, id, a.para, a.confirma ? motivo.trim() || undefined : undefined))) {
      setConfirmando(null)
      setMotivo('')
    }
  }
  const responder = (resposta: string) => gravar(() => responderAPo(apelido, id, resposta))
  // Entregar abre uma atividade e começa a gastar: por isso a confirmação aqui mesmo, e o envio não repete enquanto espera.
  // Iniciar (a task registrada, sem SPEC) segue o mesmo caminho: o texto da task vai como pedido, pelo fluxo de sempre.
  const abrirPelaTask = async (como: 'entregar' | 'iniciar') => {
    setOcupado(true)
    setRecusa(null)
    const r = await (como === 'entregar' ? entregarTask : iniciarTask)(apelido, id)
    setOcupado(false)
    setEntregando(false)
    setIniciando(false)
    if (!r.ok) return setRecusa(r.mensagem)
    aoGravou()
    p.aoAbrirAtividade(r.slug)
  }
  const entregar = () => abrirPelaTask('entregar')
  const iniciar = () => abrirPelaTask('iniciar')

  const daPo = task ? esperaAPo(task) : false
  // As perguntas abertas já estão no cartão "A PO pergunta": o comentário que as repete não aparece de novo em Comentários.
  const comentarios = useMemo(() => semAsPerguntasAbertas((d?.eventos ?? []).filter((e) => e.tipo === 'comentario' && e.texto).sort((a, b) => Date.parse(a.em) - Date.parse(b.em)), daPo), [d, daPo])

  if (!task)
    return (
      <main className="trabalho inicio pagina-task">
        <div className="inicio-corpo">
          {!dados && !erroDasTasks && <p className="vazio-baia proj-vazio">Carregando a task…</p>}
          {!dados && erroDasTasks && <p className="vazio-baia proj-vazio">Não consegui ler as tasks agora ({erroDasTasks}). Tento de novo em instantes.</p>}
          {dados && (
            <p className="vazio-baia proj-vazio">
              <strong>Não achei a task {id}.</strong> Ela pode ter acabado de nascer (a lista relê em instantes) ou não existir neste projeto.
            </p>
          )}
        </div>
      </main>
    )

  const espera = task.status === 'espera-voce'
  const acoes = acoesDeStatus(task)
  const comAtividade = mandaAAtividade(task)
  // Só a task `aberta` DE VERDADE (gravada e exibida): com atividade viva o exibido é outro e a entrega já aconteceu.
  const podeEntregar = task.gravado === 'aberta' && task.status === 'aberta' && !!d?.specMd?.trim()
  // 22/11 (pedido do Jean): dentro da task REGISTRADA há duas saídas, registrar como task (a PO escreve a SPEC) e iniciar agora.
  const podeIniciar = task.gravado === 'pendencia' && task.status === 'pendencia'
  const ultima = task.atividades[task.atividades.length - 1]
  const tituloDe = (slug: string) => [...(p.lista?.emCurso ?? []), ...(p.lista?.backlog ?? [])].find((a) => a.slug === slug)

  return (
    <main className="trabalho inicio pagina-task" data-task={task.id} data-status={task.status}>
      <div className="inicio-corpo">
        {/* Um cabeçalho só, fixo no topo da coluna: a ficha (número, status por extenso e nome) e, ao lado, as portas e as ações da task.
            22/11 (pedido do Jean): as faixas "Status" e "Caminho" saíram, porque o status já está sob o número, e as ações vieram para a
            fileira dos botões, com a cara de Terminal e Banco; a que tira a task da lista vai com o texto em vermelho. Fundo opaco. */}
        <header className="cab cab-task" ref={cab}>
          <div className="cab-task-ficha">
            <div className={`ficha-grande ficha-task${espera ? ' espera' : ''}`} data-estado={task.status} data-aberta={aberta || undefined}>
              <div className="ind">
                <span>{codigoDaTask(task)}</span>
                {/* O que o status quer dizer vai no `title`: a frase saiu da tela junto com a faixa "Status". */}
                <small title={significadoDoStatus(task)}>{ROTULO_DO_STATUS[task.status]}</small>
              </div>
              <div className="titulo" id="ficha-da-task-detalhes">
                <div className="titulo-linha">
                  <h1 title={aberta ? undefined : task.titulo}>{task.titulo}</h1>
                </div>
                {/* "Detalhes", como na ficha da atividade (22/11, pedido do Jean): recolhida, só o nome; aberta, de onde a task veio e as
                    atividades ligadas a ela, que deixaram de ser uma seção no fim da página. */}
                {aberta && (
                  <>
                    <div className="sub">{linhaDaOrigem(task)}</div>
                    <div className="ficha-task-ligadas">
                      <span className="ficha-task-rotulo">Atividades ligadas</span>
                      {task.atividades.length === 0 ? (
                        <span className="ficha-task-nota">nenhuma ainda; aparece aqui quando a task for entregue à Arquiteta</span>
                      ) : (
                        <ul>
                          {task.atividades.map((slug) => {
                            const a = tituloDe(slug)
                            return (
                              <li key={slug}>
                                <button type="button" className="link-da-ficha" onClick={() => p.aoAbrirAtividade(slug)} title={`Abrir a aba da atividade ${slug}`}>
                                  {a?.titulo ?? slug}
                                </button>
                                <span className="ficha-task-nota">{a ? (a.local === 'backlog' ? (a.estado === 'concluida' ? 'concluída' : 'cancelada') : ESTADO[a.estado]) : 'fora da lista'}</span>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>
              <button className="expandir" onClick={() => setAberta((v) => !v)} aria-expanded={aberta} aria-controls="ficha-da-task-detalhes" aria-label={aberta ? 'Recolher os detalhes da task' : 'Ver os detalhes da task'} title={aberta ? 'Recolher os detalhes' : 'Origem e atividades ligadas'}>
                <span>{aberta ? 'Recolher' : 'Detalhes'}</span>
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
                </svg>
              </button>
            </div>
            <div className="cab-acoes">
              <button className="chamar-pasta chamar-terminal" onClick={p.aoAbrirTerminal} aria-expanded={p.terminalAberto} aria-controls="terminal-gaveta" title="Um terminal na VPS, na pasta projetos, com várias abas">
                <strong>Terminal</strong>
                <span>na VPS</span>
              </button>
              <button className="chamar-pasta chamar-banco" onClick={p.aoAbrirBanco} aria-expanded={p.bancoAberto} aria-controls="banco-gaveta" title="Consultar o banco do projeto (escrita só nos bancos principais, DEV e HML, com prévia)">
                <strong>Banco</strong>
                <span>SQL</span>
              </button>
              <BotaoVpn apelido={apelido} />
              {comAtividade && ultima && (
                <button type="button" className="chamar-pasta chamar-acao" onClick={() => p.aoAbrirAtividade(ultima)} title="Quem manda agora é a atividade: os oks se respondem na tela dela">
                  <strong>Abrir a atividade</strong>
                  <span>quem manda agora</span>
                </button>
              )}
              {podeEntregar && (
                <button
                  type="button"
                  className="chamar-pasta chamar-acao principal"
                  disabled={ocupado || !escrita}
                  aria-expanded={entregando}
                  title="Abre uma atividade: a Arquiteta lê a SPEC, monta o plano e pede o seu ok"
                  onClick={() => (setEntregando((v) => !v), setConfirmando(null), setRecusa(null))}
                >
                  <strong>Entregar à Arquiteta</strong>
                  <span>abre a atividade</span>
                </button>
              )}
              {podeIniciar && (
                <button
                  type="button"
                  className="chamar-pasta chamar-acao principal"
                  disabled={ocupado || !escrita}
                  aria-expanded={iniciando}
                  title="Começa agora: o texto desta task vai como pedido para a PO e a Arquiteta, e uma atividade abre"
                  onClick={() => (setIniciando((v) => !v), setConfirmando(null), setRecusa(null))}
                >
                  <strong>Iniciar essa task</strong>
                  <span>abre a atividade</span>
                </button>
              )}
              {/* As ações de status de sempre (`acoesDeStatus`), uma por botão; o efeito de cada uma fica no `title`. A que tira a task da
                  lista (cancelar, descartar) é a única em vermelho, e ainda pede confirmação logo abaixo. */}
              {acoes.map((a) => (
                <button
                  key={a.rotulo}
                  type="button"
                  className={`chamar-pasta chamar-acao${a.para === 'cancelada' ? ' perigo' : ''}`}
                  disabled={ocupado || !escrita}
                  aria-expanded={a.confirma ? confirmando?.rotulo === a.rotulo : undefined}
                  title={`${a.rotulo}: ${a.efeito}`}
                  onClick={() => (a.confirma ? (setConfirmando((c) => (c?.rotulo === a.rotulo ? null : a)), setEntregando(false), setIniciando(false), setRecusa(null)) : void mudar(a))}
                >
                  <strong>{a.rotulo}</strong>
                  <span>{a.para === 'cancelada' ? 'sai da lista' : 'vira task nova'}</span>
                </button>
              ))}
            </div>
          </div>

          {/* O que as ações abrem (a confirmação), o que deu errado e o aviso de só leitura: só ocupam lugar quando há o que dizer. */}
          {((!escrita && dados) || (escrita && podeEntregar && entregando) || (escrita && podeIniciar && iniciando) || (escrita && confirmando) || recusa) && (
            <div className="cab-task-aviso">
              {/* Sem o módulo das tasks na ponte, os botões aparecem desligados: o dono vê ONDE se age e por que não dá agora. */}
              {!escrita && dados && <p className="task-quieto">Só leitura: a ponte desta máquina ainda não tem o módulo das tasks.</p>}
              {escrita && podeEntregar && entregando && (
                <div className="task-confirma" role="group" aria-label="Confirmar a entrega à Arquiteta">
                  <p>Entregar a {task.id} à Arquiteta? Ela lê a SPEC, monta o plano e pede o seu ok. Isto abre uma atividade e começa a gastar.</p>
                  <div className="task-acoes">
                    <button type="button" className="botao principal" disabled={ocupado} onClick={() => void entregar()}>
                      {ocupado ? 'Entregando…' : 'Entregar agora'}
                    </button>
                    <button type="button" className="task-botao" disabled={ocupado} onClick={() => setEntregando(false)}>
                      Voltar
                    </button>
                  </div>
                </div>
              )}
              {escrita && podeIniciar && iniciando && (
                <div className="task-confirma" role="group" aria-label="Confirmar o início da task">
                  <p>Iniciar a {task.id} agora? O texto dela vai como pedido: a PO escreve a SPEC e pede o seu ok, e a Arquiteta monta o plano. Isto abre uma atividade e começa a gastar.</p>
                  <div className="task-acoes">
                    <button type="button" className="botao principal" disabled={ocupado} onClick={() => void iniciar()}>
                      {ocupado ? 'Iniciando…' : 'Iniciar agora'}
                    </button>
                    <button type="button" className="task-botao" disabled={ocupado} onClick={() => setIniciando(false)}>
                      Voltar
                    </button>
                  </div>
                </div>
              )}
              {escrita && confirmando && (
                <div className="task-confirma" role="group" aria-label={`Confirmar: ${confirmando.rotulo}`}>
                  <p>{confirmando.rotulo === 'Descartar' ? 'Descartar esta task registrada?' : 'Cancelar esta task?'} Ela sai da lista de abertas e pode ser reaberta depois.</p>
                  <label htmlFor={idMotivo}>Motivo (opcional)</label>
                  <input id={idMotivo} className="task-campo" maxLength={300} value={motivo} disabled={ocupado} onChange={(e) => setMotivo(e.target.value)} />
                  <div className="task-acoes">
                    <button type="button" className="task-botao cheio" disabled={ocupado} onClick={() => void mudar(confirmando)}>
                      {confirmando.rotulo === 'Descartar' ? 'Confirmar o descarte' : 'Confirmar o cancelamento'}
                    </button>
                    <button type="button" className="task-botao" disabled={ocupado} onClick={() => setConfirmando(null)}>
                      Voltar
                    </button>
                  </div>
                </div>
              )}
              {recusa && (
                <p className="task-recusa" role="alert">
                  <span className="task-ponto" aria-hidden="true" />
                  <strong>Não gravou.</strong> {recusa}
                </p>
              )}
            </div>
          )}
        </header>

        {daPo && <CartaoDaPo key={`${task.id}:${task.mudouEm}`} task={task} d={d} escrita={escrita} ocupado={ocupado} enviar={responder} />}

        {!d && <p className="task-quieto task-carregando">{erroDoDetalhe ? 'Não consegui ler o detalhe desta task. Tento de novo quando ela mudar.' : 'Carregando o detalhe…'}</p>}

        {d && !daPo && d.perguntas.length > 0 && (
          <Secao titulo="Perguntas em aberto" id="perguntas">
            <ul className="task-perguntas">
              {d.perguntas.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ul>
          </Secao>
        )}

        {d?.citadaPor && d.citadaPor.length > 0 && (
          <CitadaPor itens={d.citadaPor} total={Math.max(d.citacoes?.total ?? 0, d.citadaPor.length)} concluidas={d.citacoes?.concluidas ?? d.citadaPor.filter((c) => c.estado === 'concluida').length} aoAbrir={p.aoAbrirAtividade} />
        )}

        {d?.pedido && (
          <Secao titulo="Pedido" id="pedido">
            <div className="task-doc doc">
              <Md>{d.pedido}</Md>
            </div>
          </Secao>
        )}

        {/* Sem SPEC (a task ainda espera a PO) a seção nem aparece: "Esta task não tem SPEC" só ocuparia espaço. */}
        {d?.specMd && (
          <Secao titulo="SPEC" id="spec">
            {/* A folha da SPEC: o título, a linha do registro (tipo, porte, quem escreveu e quando) e cada parte do molde no seu lugar. */}
            <SpecDaTask
              md={d.specMd}
              meta={
                task.spec
                  ? [
                      task.spec.tipo ? `tipo ${task.spec.tipo}` : '',
                      task.spec.porte ? `porte ${task.spec.porte}` : '',
                      `${task.spec.criterios} ${task.spec.criterios === 1 ? 'critério' : 'critérios'}`,
                      task.spec.por ? `escrita ${task.spec.por === 'po' ? 'pela PO' : task.spec.por === 'jean' ? 'por você' : `por ${quem(task.spec.por)}`}` : '',
                      task.spec.em ? `${dataHora(task.spec.em)} (${relativo(task.spec.em, agora)})` : ''
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : ''
              }
            />
          </Secao>
        )}

        <Secao titulo="Comentários" id="comentarios">
          {comentarios.length === 0 && <p className="task-quieto">Nenhum comentário ainda.</p>}
          {comentarios.length > 0 && <ComentariosDaTask comentarios={comentarios} />}
        </Secao>

        {d?.retratoDoAzure && (
          <Secao titulo="Azure" id="azure">
            {task.azure?.estado && <p className="task-quieto">card {task.azure.id} · {task.azure.estado}</p>}
            {/* Texto de terceiros: cru, sem interpretar HTML nem markdown. */}
            <pre className="task-azure">{d.retratoDoAzure}</pre>
          </Secao>
        )}

        {/* O campo de comentário fica preso no pé da coluna, como o campo de texto dos chats (22/11, pedido do Jean): comentar não pede
            rolar até o fim da página. Ctrl+Enter envia, como lá. */}
        {escrita && (
          <div className="task-comentar-fixo">
            <div className="caixa-bloco">
              <label className="campo-texto">
                <span className="so-leitor">Comentário nesta task</span>
                <textarea
                  id={idComentario}
                  className="comentario"
                  rows={2}
                  maxLength={2000}
                  value={texto}
                  disabled={ocupado}
                  onChange={(e) => setTexto(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && texto.trim() && !ocupado) {
                      e.preventDefault()
                      void comentar()
                    }
                  }}
                  placeholder="Escreva um comentário para registrar nesta task. Ctrl+Enter envia."
                />
              </label>
              <div className="caixa-linha">
                <span className="nova-pe-texto">
                  <span className="situacao">{texto.trim() ? 'Ctrl+Enter envia' : 'fica registrado na task'}</span>
                </span>
                <button type="button" className="botao" disabled={ocupado || !texto.trim()} onClick={() => void comentar()}>
                  Enviar comentário
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
