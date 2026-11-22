// 21/11/2026: a tela de UMA task, aberta na própria aba (/p/<apelido>/t/<id>). O dono pediu que toda task desse para abrir "na tela
// de atividade": task e atividade são a mesma coisa para ele. Por isso a moldura é a da atividade (cabeçalho com a ficha grande e as
// portas Terminal, Banco e VPN) e, abaixo, o que a task tem: a linha de passos, as perguntas da PO, o STATUS (com as ações que o
// bloco aberto da lista já oferecia, agora com o efeito de cada uma escrito), o pedido, a SPEC, os comentários, o histórico, o
// retrato do Azure e as atividades ligadas.
//
// Regra de ouro (a mesma da lista): nenhum botão finge uma ação. Só há botão para o que uma rota faz de verdade (responder à PO,
// comentar, mudar o status, entregar à Arquiteta) ou para navegar (abrir a atividade).

import { type ReactNode, useEffect, useId, useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { escolhasIniciais, type EscolhaDaSpec } from '../../compartilhado/spec.ts'
import {
  type AcaoDeStatus,
  acoesDeStatus,
  esperaAPo,
  linhaDoStatus,
  mandaAAtividade,
  passosDaTask,
  respostaDasPerguntasDaPo,
  ROTULO_DO_STATUS,
  rotuloDoIndicador,
  significadoDoStatus,
  temRespostaDaPo
} from '../../compartilhado/tasks.ts'
import type { DetalheDaTask, EventoDaTask, TaskDaTela, TasksDoProjeto } from '../../compartilhado/tipos.ts'
import { BotaoVpn } from './BotaoVpn.tsx'
import { comentarNaTask, detalheDaTask, entregarTask, mudarStatusDaTask, responderAPo, type Lista } from './dados.ts'
import { ESTADO, relativo } from './formatos.ts'
import { PerguntasDaSpec } from './Pedido.tsx'
import { data, dataHora, linhaDaOrigem, quem } from './Tasks.tsx'

/** Os títulos do markdown (SPEC, pedido) descem de nível: a página já tem o seu h1 e os h2 das seções, e um `# Título` da SPEC não pode ser outro h1. */
const TITULOS_DO_MARKDOWN = { h1: 'h3', h2: 'h3', h3: 'h4', h4: 'h5', h5: 'h6' } as const
const Md = ({ children }: { children: string }) => (
  <Markdown remarkPlugins={[remarkGfm]} components={TITULOS_DO_MARKDOWN}>
    {children}
  </Markdown>
)

type Gravacao = Promise<{ ok: true } | { ok: false; mensagem: string }>

/** Uma frase do histórico: o que o evento diz, na voz de quem lê (o tipo cru só aparece quando não há nada melhor). */
function descreverEvento(e: EventoDaTask): string {
  if (e.tipo === 'status' && (e.de || e.para)) return `status: ${e.de ?? '?'} → ${e.para ?? '?'}${e.motivo ? ` (${e.motivo})` : ''}${e.texto ? ` · ${e.texto}` : ''}`
  if (e.tipo === 'criada') return 'task criada'
  const resto = [e.texto, e.motivo, e.slug ? `atividade ${e.slug}` : ''].filter(Boolean).join(' · ')
  return resto ? `${e.tipo}: ${resto}` : e.tipo
}

/** A palavra curta do indicador da ficha: o passo ou o estado ("PO", "VOCÊ", "SPEC"); fechada, o próprio status em caixa alta. */
const palavraCurta = (t: TaskDaTela) => rotuloDoIndicador(t) || ROTULO_DO_STATUS[t.status].toUpperCase()

// ------------------------------------------------------------------ o cartão "A PO pergunta"

/**
 * O cartão branco das perguntas da PO, com a cara do cartão de pedido da atividade. Com perguntas, cada uma tem as opções em rádio
 * (a recomendada já marcada) e o campo "Outra resposta", e a resposta vai montada em texto por `respostaDasPerguntasDaPo`. Com
 * uma proposta de divisão (ou sem pergunta nenhuma) a resposta é texto livre, como já era: a divisão se aceita respondendo "sim".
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
            <PerguntasDaSpec perguntas={perguntas} escolhas={escolhas} aoEscolher={escolher} ocupado={p.ocupado} cabecalho={null} />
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
  const [motivo, setMotivo] = useState('')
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
  const entregar = async () => {
    setOcupado(true)
    setRecusa(null)
    const r = await entregarTask(apelido, id)
    setOcupado(false)
    setEntregando(false)
    if (!r.ok) return setRecusa(r.mensagem)
    aoGravou()
    p.aoAbrirAtividade(r.slug)
  }

  const comentarios = useMemo(() => (d?.eventos ?? []).filter((e) => e.tipo === 'comentario' && e.texto).sort((a, b) => Date.parse(a.em) - Date.parse(b.em)), [d])
  const historico = useMemo(() => (d?.eventos ?? []).filter((e) => e.tipo !== 'comentario').sort((a, b) => Date.parse(b.em) - Date.parse(a.em)), [d])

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

  const daPo = esperaAPo(task)
  const espera = task.status === 'espera-voce'
  const linha = linhaDoStatus(task, (iso) => relativo(iso, agora), data, dados?.po)
  const acoes = acoesDeStatus(task)
  const comAtividade = mandaAAtividade(task)
  // Só a task `aberta` DE VERDADE (gravada e exibida): com atividade viva o exibido é outro e a entrega já aconteceu.
  const podeEntregar = task.gravado === 'aberta' && task.status === 'aberta' && !!d?.specMd?.trim()
  const passos = passosDaTask(task, (iso) => relativo(iso, agora), dados?.po)
  const ultima = task.atividades[task.atividades.length - 1]
  const tituloDe = (slug: string) => [...(p.lista?.emCurso ?? []), ...(p.lista?.backlog ?? [])].find((a) => a.slug === slug)

  return (
    <main className="trabalho inicio pagina-task" data-task={task.id} data-status={task.status}>
      <div className="inicio-corpo">
        <header className="cab">
          {/* A mesma ficha grande da atividade: o indicador é o número da task e a palavra do estado; quando espera o dono, o branco de espera. */}
          <div className={`ficha-grande ficha-task${espera ? ' espera' : ''}`} data-estado={task.status}>
            <div className="ind">
              <span>{task.id}</span>
              <small>{palavraCurta(task)}</small>
            </div>
            <div className="titulo">
              <div className="titulo-linha">
                <h1>{task.titulo}</h1>
              </div>
              <div className="sub">{[linha, d ? linhaDaOrigem(d) : ''].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
          <div className="cab-acoes">
            <button className="chamar-pasta chamar-terminal" onClick={p.aoAbrirTerminal} aria-expanded={p.terminalAberto} aria-controls="terminal-gaveta" title="Um terminal na VPS, na pasta projetos, com várias abas">
              <strong>Terminal</strong>
              <span>na VPS</span>
            </button>
            <button className="chamar-pasta chamar-banco" onClick={p.aoAbrirBanco} aria-expanded={p.bancoAberto} aria-controls="banco-gaveta" title="Consultar o banco do projeto (escrita só em DEV e HML, com prévia)">
              <strong>Banco</strong>
              <span>SQL</span>
            </button>
            <BotaoVpn apelido={apelido} />
          </div>
        </header>

        <nav className="task-passos" aria-label={`Passos da task ${task.id}`}>
          <ol>
            {passos.map((x) => (
              <li key={x.chave} data-passo={x.chave} data-estado={x.estado} aria-current={x.estado === 'atual' ? 'step' : undefined}>
                <span className="task-passo-rotulo">{x.rotulo}</span>
                <span className="task-passo-frase">
                  {x.frase}
                  {x.chave === 'atividade' && ultima && (
                    <>
                      {' · '}
                      <button type="button" className="task-link" onClick={() => p.aoAbrirAtividade(ultima)}>
                        abrir a aba da atividade
                      </button>
                    </>
                  )}
                </span>
                <span className="task-passo-marca">{x.estado === 'atual' ? 'agora' : x.estado === 'feito' ? 'feito' : ''}</span>
              </li>
            ))}
          </ol>
        </nav>

        {daPo && <CartaoDaPo key={`${task.id}:${task.mudouEm}`} task={task} d={d} escrita={escrita} ocupado={ocupado} enviar={responder} />}

        <Secao titulo="Status" id="status">
          <p className="task-status-linha">
            <strong>{ROTULO_DO_STATUS[task.status]}</strong>
            <span>{significadoDoStatus(task)}</span>
          </p>
          {comAtividade && ultima && (
            <div className="task-acao-linha">
              <button type="button" className="task-botao" onClick={() => p.aoAbrirAtividade(ultima)}>
                Abrir a atividade
              </button>
              <span className="task-quieto">quem manda agora é ela: responde o ok e mostra a linha de passos</span>
            </div>
          )}
          {podeEntregar && !entregando && (
            <div className="task-acao-linha">
              <button type="button" className="botao principal" disabled={ocupado || !escrita} onClick={() => (setEntregando(true), setConfirmando(null), setRecusa(null))}>
                Entregar à Arquiteta
              </button>
              <span className="task-quieto">abre uma atividade: ela monta o plano e pede o seu ok</span>
            </div>
          )}
          {!confirmando &&
            acoes.map((a) => (
              <div key={a.rotulo} className="task-acao-linha">
                <button type="button" className="task-botao" disabled={ocupado || !escrita} onClick={() => (a.confirma ? (setConfirmando(a), setEntregando(false), setRecusa(null)) : void mudar(a))}>
                  {a.rotulo}
                </button>
                <span className="task-quieto">{a.efeito}</span>
              </div>
            ))}
          {/* Sem o módulo das tasks na ponte, os botões aparecem desligados: o dono vê ONDE se muda o status e por que não dá agora. */}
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
          {escrita && confirmando && (
            <div className="task-confirma" role="group" aria-label={`Confirmar: ${confirmando.rotulo}`}>
              <p>{confirmando.rotulo === 'Descartar' ? 'Descartar esta pendência?' : 'Cancelar esta task?'} Ela sai da lista de abertas e pode ser reaberta depois.</p>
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
        </Secao>

        {!d && <p className="task-quieto">{erroDoDetalhe ? 'Não consegui ler o detalhe desta task. Tento de novo quando ela mudar.' : 'Carregando o detalhe…'}</p>}

        {d && !daPo && d.perguntas.length > 0 && (
          <Secao titulo="Perguntas em aberto" id="perguntas">
            <ul className="task-perguntas">
              {d.perguntas.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ul>
          </Secao>
        )}

        {d?.pedido && (
          <Secao titulo="Pedido" id="pedido">
            <div className="task-doc doc">
              <Md>{d.pedido}</Md>
            </div>
          </Secao>
        )}

        {d && (
          <Secao titulo="SPEC" id="spec">
            {task.spec ? (
              <p className="task-quieto">
                {[
                  task.spec.tipo ? `tipo ${task.spec.tipo}` : '',
                  task.spec.porte ? `porte ${task.spec.porte}` : '',
                  `${task.spec.criterios} ${task.spec.criterios === 1 ? 'critério' : 'critérios'}`,
                  task.spec.por ? `escrita ${task.spec.por === 'po' ? 'pela PO' : task.spec.por === 'jean' ? 'por você' : `por ${quem(task.spec.por)}`}` : '',
                  task.spec.em ? `${dataHora(task.spec.em)} (${relativo(task.spec.em, agora)})` : ''
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
            {d.specMd ? (
              <div className="task-doc doc">
                <Md>{d.specMd}</Md>
              </div>
            ) : (
              <p className="task-quieto">{task.status === 'nova' ? 'Ainda sem SPEC: a PO a escreve quando pegar a task.' : 'Esta task não tem SPEC.'}</p>
            )}
          </Secao>
        )}

        <Secao titulo="Comentários" id="comentarios">
          {comentarios.length === 0 && <p className="task-quieto">Nenhum comentário ainda.</p>}
          {comentarios.length > 0 && (
            <ol className="task-comentarios">
              {comentarios.map((e, i) => (
                <li key={`${e.em}-${i}`}>
                  <span className="task-quem">
                    {quem(e.por)} · {dataHora(e.em)}
                  </span>
                  <p className="task-texto">{e.texto}</p>
                </li>
              ))}
            </ol>
          )}
          {escrita && (
            <div className="task-comentar">
              <label htmlFor={idComentario}>Comentário</label>
              <textarea id={idComentario} className="task-campo" rows={2} maxLength={2000} value={texto} disabled={ocupado} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva um comentário para registrar nesta task." />
              <div className="task-acoes">
                <button type="button" className="task-botao" disabled={ocupado || !texto.trim()} onClick={() => void comentar()}>
                  Enviar comentário
                </button>
              </div>
            </div>
          )}
        </Secao>

        {d && historico.length > 0 && (
          <Secao titulo="Histórico" id="historico">
            <ol className="task-historico">
              {historico.map((e, i) => (
                <li key={`${e.em}-${i}`}>
                  <span className="task-quem">
                    {dataHora(e.em)} · {quem(e.por)}
                  </span>
                  <span>{descreverEvento(e)}</span>
                </li>
              ))}
            </ol>
          </Secao>
        )}

        {d?.retratoDoAzure && (
          <Secao titulo="Azure" id="azure">
            {task.azure?.estado && <p className="task-quieto">card {task.azure.id} · {task.azure.estado}</p>}
            {/* Texto de terceiros: cru, sem interpretar HTML nem markdown. */}
            <pre className="task-azure">{d.retratoDoAzure}</pre>
          </Secao>
        )}

        <Secao titulo="Atividades ligadas" id="atividades">
          {task.atividades.length === 0 && <p className="task-quieto">Nenhuma atividade ligada. Quando a task for entregue à Arquiteta, a atividade aparece aqui.</p>}
          {task.atividades.length > 0 && (
            <ul className="task-atividades">
              {task.atividades.map((slug) => {
                const a = tituloDe(slug)
                return (
                  <li key={slug}>
                    <button type="button" className="task-botao" onClick={() => p.aoAbrirAtividade(slug)}>
                      {a?.titulo ?? slug}
                    </button>
                    <span className="task-quieto">{a ? (a.local === 'backlog' ? (a.estado === 'concluida' ? 'concluída' : 'cancelada') : ESTADO[a.estado]) : 'fora da lista'} · {slug}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </Secao>
      </div>
    </main>
  )
}
