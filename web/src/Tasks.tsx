// 21/11/2026: a tela do Projeto em volta da task (a casca da mesa). A task é a unidade de trabalho visível; a atividade é só o
// que a executa. Aqui moram o cabeçalho com os seis filtros, a árvore (pai, filhas), a ficha que abre o detalhe no lugar, o
// formulário da Nova task e as listas de pendências e finalizadas. As regras puras (ordem, árvore, contagens, rótulos) estão em
// `compartilhado/tasks.ts`, com teste.
//
// Regra de ouro desta tela: nenhum botão finge uma ação. Só existe botão para o que uma rota faz de verdade (criar, comentar,
// mudar o status, entregar a task aberta à Arquiteta) ou para navegar ("Abrir a atividade").

import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  agruparPorItemDoAzure,
  arvoreDeTasks,
  contarPorStatus,
  type ContagemDeTasks,
  esperaAPo,
  estaFechada,
  linhaDoAzure,
  linhaDoStatus,
  maisRecente,
  ordemNatural,
  type NoDaArvore,
  progressoDoPai,
  ROTULO_DO_STATUS,
  rotuloDoIndicador
} from '../../compartilhado/tasks.ts'
import { ESTADOS_ATIVOS, type DetalheDaTask, type ResumoProjeto, type StatusDaTask, type TaskDaTela, type TasksDoProjeto } from '../../compartilhado/tipos.ts'
import { BotaoVpn } from './BotaoVpn.tsx'
import { comentarNaTask, criarTask, detalheDaTask, entregarTask, mudarStatusDaTask, responderAPo } from './dados.ts'
import { projeto as nomeDoProjeto, relativo, usd } from './formatos.ts'
import { ARQUITETA } from './NovaAtividade.tsx'

const MOSTRAR_POR_PADRAO = 12
/** O corte da SPEC: acima disto ela fica atrás de "Ver a SPEC", para o detalhe não virar uma parede. */
const LINHAS_DA_SPEC = 30

// ------------------------------------------------------------------ os filtros da régua de números

export type Filtro = 'esperam' | 'executando' | 'abertas' | 'novas' | 'pendencias' | 'finalizadas'
const STATUS_DO_FILTRO: Partial<Record<Filtro, StatusDaTask>> = { esperam: 'espera-voce', executando: 'executando', abertas: 'aberta', novas: 'nova' }
export const REGUA: { filtro: Filtro; rotulo: string }[] = [
  { filtro: 'esperam', rotulo: 'Esperam você' },
  { filtro: 'executando', rotulo: 'Executando' },
  { filtro: 'abertas', rotulo: 'Abertas' },
  { filtro: 'novas', rotulo: 'Novas' },
  { filtro: 'pendencias', rotulo: 'Pendências' },
  { filtro: 'finalizadas', rotulo: 'Finalizadas' }
]

/**
 * A régua de seis números. É a mesma do projeto e da Principal. `soNumero` lista os filtros que NÃO viram botão (na Principal,
 * pendências e finalizadas só mostram o total): são `<div>` com o mesmo desenho, para a régua não prometer um filtro que a tela não tem.
 */
export function ReguaDeTasks(p: { contagem: ContagemDeTasks; carregada: boolean; filtro: Filtro | null; aoFiltrar: (f: Filtro) => void; soNumero?: readonly Filtro[] }) {
  return (
    <div className="tasks-regua" role="group" aria-label="Filtrar as tasks por status">
      {REGUA.map((r) => {
        const n = p.contagem[r.filtro]
        const miolo = (
          <>
            <span>{r.rotulo}</span>
            <b>{p.carregada ? n : '—'}</b>
          </>
        )
        if (p.soNumero?.includes(r.filtro))
          return (
            <div key={r.filtro} className="tasks-regua-numero">
              {miolo}
            </div>
          )
        return (
          <button key={r.filtro} type="button" aria-pressed={p.filtro === r.filtro} disabled={!p.carregada} data-pede={r.filtro === 'esperam' && n > 0 ? true : undefined} onClick={() => p.aoFiltrar(r.filtro)}>
            {miolo}
          </button>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------------ pequenos formatos

const dois = (n: number) => String(n).padStart(2, '0')
/** "05/11": a data curta de uma task fechada (cabe na linha compacta e não se confunde com a hora). */
function data(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${dois(d.getDate())}/${dois(d.getMonth() + 1)}`
}
/** "21/11 14:02": a data e a hora curtas de um evento da task. */
function dataHora(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${dois(d.getHours())}:${dois(d.getMinutes())}`
}
const QUEM: Record<string, string> = { jean: 'Você', po: 'PO', arquiteta: 'Arquiteta', techlead: 'Techlead', qa: 'QA', mikoshi: 'Mikoshi' }
const quem = (por: string | undefined) => (por ? (QUEM[por] ?? por) : 'Mikoshi')

/** "origem: card 22276 do Azure · nasceu 21/11 14:02 · SPEC da PO 14:06". */
function linhaDaOrigem(t: DetalheDaTask): string {
  const o = t.origem
  const de =
    o.tipo === 'azure'
      ? `card ${o.ref ?? t.azure?.id ?? ''} do Azure`
      : o.tipo === 'jean'
        ? 'criada por você'
        : o.tipo === 'chat'
          ? 'o chat'
          : o.tipo === 'pendencia'
            ? 'uma pendência de atividade'
            : o.ref
              ? `${o.tipo} ${o.ref}`
              : o.tipo
  const partes = [`origem: ${de.trim()}`, t.criadaEm ? `nasceu ${dataHora(t.criadaEm)}` : '']
  if (t.spec?.em) partes.push(`SPEC ${t.spec.por === 'po' ? 'da PO' : t.spec.por === 'jean' ? 'sua' : t.spec.por ? `de ${quem(t.spec.por)}` : ''} ${dataHora(t.spec.em)}`.replace(/\s+/g, ' '))
  return partes.filter(Boolean).join(' · ')
}

const aoVivo = (t: TaskDaTela) => (t.atividade?.custo.aoVivo ? '≈ ' : '')

// ------------------------------------------------------------------ a ficha

type PropsDeBloco = {
  task: TaskDaTela
  agora: number
  aberta: boolean
  aoAlternar: (id: string) => void
  /** O que abre embaixo da ficha, dentro do mesmo bloco. */
  detalhe: ReactNode
  /** Na Principal: a sigla do projeto vai no indicador e o número da task embaixo; o clique leva ao projeto (não expande, então sem `aria-expanded`). */
  sigla?: string
  /** Na Principal: o que vai na coluna da direita no lugar de "há quanto tempo" e custo (ex.: "chegou 09:12"). */
  numero?: string
  /** A PO das tasks do projeto: a linha da task `nova` diz se ela está na fila, sendo escrita ou sem solução. Sem isto, a frase de sempre. */
  po?: TasksDoProjeto['po']
}

/** A ficha de uma task: indicador (número e rótulo), nome (título e linha de status) e números (tempo e custo). O clique abre o detalhe no lugar. */
export function BlocoDeTask(p: PropsDeBloco) {
  const t = p.task
  const fechada = estaFechada(t)
  const custo = t.atividade && !fechada ? `${aoVivo(t)}${usd(t.atividade.custo.totalUsd)}` : null
  const linha = linhaDoStatus(t, (iso) => relativo(iso, p.agora), data, p.po)
  const poEscrevendo = t.status === 'nova' && p.po?.rodando === t.id
  return (
    <section className="task-bloco" data-task={t.id} data-status={t.status} data-fechada={fechada || undefined} data-aberta={p.aberta || undefined} aria-label={`Task ${t.id}, ${ROTULO_DO_STATUS[t.status]}${p.sigla ? `, ${nomeDoProjeto(t.apelido)}` : ''}`}>
      <button type="button" className="task-ficha" aria-expanded={p.sigla ? undefined : p.aberta} onClick={() => p.aoAlternar(t.id)}>
        {p.sigla ? (
          <span className="task-ind task-ind-sigla">
            <span className="task-sigla">{p.sigla}</span>
            <small>{t.id}</small>
          </span>
        ) : (
          <span className="task-ind">
            <span className="task-id">{t.id}</span>
            {!fechada && <small>{rotuloDoIndicador(t)}</small>}
          </span>
        )}
        <span className="task-nome">
          <span className="task-titulo">
            <strong>{t.titulo}</strong>
            {t.azure?.estado && <span className="task-tag">Azure · {t.azure.estado}</span>}
          </span>
          {!fechada && (
            <span className="task-linha">
              {t.status === 'erro' && <span className="task-ponto" aria-hidden="true" />}
              {/* O ponto verde de "trabalhando" vem junto da palavra ("a PO está escrevendo"): a cor sozinha não diz nada. */}
              {poEscrevendo && <span className="task-ponto task-ponto-vivo" aria-hidden="true" />}
              {linha}
            </span>
          )}
        </span>
        <span className="task-nums">
          {p.numero ? (
            <span>{p.numero}</span>
          ) : fechada ? (
            <span>{linha}</span>
          ) : (
            <>
              <b>{relativo(t.mudouEm || t.criadaEm, p.agora)}</b>
              {custo}
            </>
          )}
        </span>
      </button>
      {p.aberta && p.detalhe}
    </section>
  )
}

/** A linha de cabeçalho de uma task que tem filhas: número, título, a etiqueta do Azure e os segmentos de progresso. Também abre o detalhe do pai. */
/** `filhas` são TODAS as filhas, mesmo com um filtro ligado: o progresso do pai não muda porque o Jean filtrou a lista. */
function CabecalhoDoPai(p: PropsDeBloco & { filhas: TaskDaTela[] }) {
  const t = p.task
  const { feitas, total } = progressoDoPai(p.filhas)
  const segmentos = Array.from({ length: total }, (_, i) => i < feitas)
  return (
    <section className="task-pai" data-task={t.id} data-aberta={p.aberta || undefined} aria-label={`Task ${t.id}, com ${total} filhas`}>
      <button type="button" className="task-pai-cab" aria-expanded={p.aberta} onClick={() => p.aoAlternar(t.id)}>
        <span className="task-id">{t.id}</span>
        <strong>{t.titulo}</strong>
        {t.azure?.estado && <span className="task-tag">Azure · {t.azure.estado}</span>}
        <span className="task-progresso">
          <span className="task-segmentos" aria-hidden="true">
            {segmentos.map((feito, i) => (
              <i key={i} data-feito={feito || undefined} />
            ))}
          </span>
          {feitas} de {total} finalizadas
        </span>
      </button>
      {p.aberta && p.detalhe}
    </section>
  )
}

// ------------------------------------------------------------------ o detalhe

type PropsDoDetalhe = {
  apelido: string
  task: TaskDaTela
  escrita: boolean
  versao: number
  aoAbrirAtividade: (slug: string) => void
  /** Depois de uma gravação que deu certo: recarrega a lista e o detalhe. */
  aoGravou: () => void
}

/** A atividade ligada corre: quem manda na task é ela, então a task não oferece mudar o status. */
const mandaAAtividade = (t: TaskDaTela) =>
  (t.status === 'executando' || t.status === 'espera-voce') && !!t.atividade && t.atividade.local === 'atividades' && ESTADOS_ATIVOS.includes(t.atividade.estado)

type AcaoDeStatus = { rotulo: string; para: 'nova' | 'cancelada'; confirma: boolean }
/** As ações de status que valem para o status GRAVADO (o que a ponte confere); a ponte recusa o resto com a mensagem dela. */
function acoesDeStatus(t: TaskDaTela): AcaoDeStatus[] {
  if (mandaAAtividade(t)) return []
  switch (t.gravado) {
    case 'pendencia':
      return [
        { rotulo: 'Priorizar', para: 'nova', confirma: false },
        { rotulo: 'Descartar', para: 'cancelada', confirma: true }
      ]
    // A task em erro (a PO desistiu depois de duas tentativas, por exemplo) volta a `nova` por decisão do dono: a ponte zera as tentativas
    // nessa volta e a PO a pega de novo. Sem esta ação a task em erro só tinha como sair cancelada.
    case 'erro':
      return [
        { rotulo: 'Tentar de novo', para: 'nova', confirma: false },
        { rotulo: 'Cancelar task', para: 'cancelada', confirma: true }
      ]
    case 'nova':
    case 'aberta':
    case 'espera-voce':
    // Bloqueada só cancela: voltar "para o status de antes" não é possível pela rota.
    case 'bloqueada':
      return [{ rotulo: 'Cancelar task', para: 'cancelada', confirma: true }]
    case 'finalizada':
    case 'cancelada':
      return [{ rotulo: 'Reabrir', para: 'nova', confirma: false }]
  }
}

function DetalheDaTaskTela(p: PropsDoDetalhe) {
  const { apelido, task } = p
  const [d, setD] = useState<DetalheDaTask | null>(null)
  const [erro, setErro] = useState(false)
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [recusa, setRecusa] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState<AcaoDeStatus | null>(null)
  const [entregando, setEntregando] = useState(false)
  const [resposta, setResposta] = useState('')
  const [respondendo, setRespondendo] = useState(false)
  const [motivo, setMotivo] = useState('')
  const idComentario = useId()
  const idResposta = useId()
  const idMotivo = useId()

  // Relê quando a task muda no disco (`mudouEm`/status vêm da lista, que já se atualiza sozinha) e depois de cada gravação (`versao`).
  useEffect(() => {
    let vivo = true
    detalheDaTask(apelido, task.id)
      .then((x) => vivo && (setD(x), setErro(false)))
      .catch(() => vivo && setErro(true))
    return () => {
      vivo = false
    }
  }, [apelido, task.id, task.mudouEm, task.status, p.versao])

  async function gravar(fazer: () => Promise<{ ok: true } | { ok: false; mensagem: string }>) {
    setOcupado(true)
    setRecusa(null)
    const r = await fazer()
    setOcupado(false)
    if (!r.ok) {
      setRecusa(r.mensagem)
      return false
    }
    p.aoGravou()
    return true
  }

  const comentar = async () => {
    if (await gravar(() => comentarNaTask(apelido, task.id, texto.trim()))) setTexto('')
  }
  const mudar = async (a: AcaoDeStatus) => {
    const feito = await gravar(() => mudarStatusDaTask(apelido, task.id, a.para, a.confirma ? motivo.trim() || undefined : undefined))
    if (feito) {
      setConfirmando(null)
      setMotivo('')
    }
  }

  // A resposta à PO: grava o comentário e devolve a task a `nova`; a lista recarrega e a ficha já aparece como "na fila da PO".
  const responder = async () => {
    setRespondendo(true)
    const feito = await gravar(() => responderAPo(apelido, task.id, resposta.trim()))
    setRespondendo(false)
    if (feito) setResposta('')
  }

  // Entregar abre uma atividade e começa a gastar: por isso a confirmação no próprio bloco, e o envio não repete enquanto espera.
  const entregar = async () => {
    setOcupado(true)
    setRecusa(null)
    const r = await entregarTask(apelido, task.id)
    setOcupado(false)
    setEntregando(false)
    if (!r.ok) return setRecusa(r.mensagem)
    p.aoGravou()
    p.aoAbrirAtividade(r.slug)
  }

  const comentarios = useMemo(() => (d?.eventos ?? []).filter((e) => e.tipo === 'comentario' && e.texto).sort((a, b) => Date.parse(a.em) - Date.parse(b.em)), [d])
  const acoes = acoesDeStatus(task)
  const daPo = esperaAPo(task)
  // Só a task `aberta` DE VERDADE (gravada e exibida): com atividade viva o exibido é outro e a entrega já aconteceu.
  const podeEntregar = p.escrita && task.gravado === 'aberta' && task.status === 'aberta' && !!d?.specMd?.trim()
  const ultima = task.atividade ? task.atividades[task.atividades.length - 1] : undefined
  const linhasDaSpec = d?.specMd ? d.specMd.split('\n').length : 0
  const spec = d?.specMd ? (
    <div className="task-doc doc">
      <Markdown remarkPlugins={[remarkGfm]}>{d.specMd}</Markdown>
    </div>
  ) : null

  return (
    <div className="task-detalhe">
      {!d && <p className="task-quieto">{erro ? 'Não consegui ler o detalhe desta task. Tento de novo quando ela mudar.' : 'Carregando o detalhe…'}</p>}
      {d && (
        <>
          {(d.perguntas.length > 0 || (daPo && (d.po?.proposta.length ?? 0) > 0)) && (
            <div className="task-secao">
              <h3>{daPo ? 'A PO pergunta' : 'Perguntas em aberto'}</h3>
              {d.perguntas.length > 0 && (
                <ul className="task-perguntas">
                  {d.perguntas.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              )}
              {daPo && d.po && d.po.proposta.length > 0 && (
                <>
                  <p className="task-quieto">A PO propõe dividir esta task em {d.po.proposta.length === 1 ? 'uma task' : `${d.po.proposta.length} tasks`}:</p>
                  <ol className="task-perguntas">
                    {d.po.proposta.map((x, i) => (
                      <li key={i}>{x.titulo}</li>
                    ))}
                  </ol>
                </>
              )}
            </div>
          )}
          {daPo && p.escrita && (
            <div className="task-secao">
              <label htmlFor={idResposta}>Sua resposta</label>
              <textarea id={idResposta} className="task-campo" rows={3} maxLength={2000} value={resposta} disabled={ocupado} onChange={(e) => setResposta(e.target.value)} placeholder="Responda às perguntas da PO." />
              <p className="task-quieto">A PO lê a sua resposta e tenta de novo. Para aceitar a divisão, responda sim.</p>
              <div className="task-acoes">
                <button type="button" className="botao principal" disabled={ocupado || !resposta.trim()} onClick={() => void responder()}>
                  {respondendo ? 'Enviando…' : 'Responder à PO'}
                </button>
              </div>
            </div>
          )}
          {d.pedido && (
            <div className="task-secao">
              <h3>Pedido</h3>
              <p className="task-texto">{d.pedido}</p>
            </div>
          )}
          {spec &&
            (linhasDaSpec > LINHAS_DA_SPEC ? (
              <details className="task-recolhido">
                <summary>Ver a SPEC</summary>
                {spec}
              </details>
            ) : (
              <div className="task-secao">
                <h3>SPEC</h3>
                {spec}
              </div>
            ))}
          <p className="task-origem">{linhaDaOrigem(d)}</p>
          {d.retratoDoAzure && (
            <details className="task-recolhido">
              <summary>Ver o card no Azure (descrição e comentários)</summary>
              {/* Texto de terceiros: cru, sem interpretar HTML nem markdown. */}
              <pre className="task-azure">{d.retratoDoAzure}</pre>
            </details>
          )}
          {comentarios.length > 0 && (
            <div className="task-secao">
              <h3>Comentários</h3>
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
            </div>
          )}
        </>
      )}

      {ultima && (
        <div className="task-acoes">
          <button type="button" className="task-botao" onClick={() => p.aoAbrirAtividade(ultima)}>
            Abrir a atividade
          </button>
        </div>
      )}

      {p.escrita && (
        <>
          <div className="task-secao">
            <label htmlFor={idComentario}>Comentário</label>
            <textarea id={idComentario} className="task-campo" rows={2} maxLength={2000} value={texto} disabled={ocupado} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva um comentário para registrar nesta task." />
          </div>
          <div className="task-acoes">
            {podeEntregar && !entregando && (
              <button type="button" className="botao principal" disabled={ocupado} onClick={() => (setEntregando(true), setConfirmando(null), setRecusa(null))}>
                Entregar à Arquiteta
              </button>
            )}
            <button type="button" className="task-botao" disabled={ocupado || !texto.trim()} onClick={comentar}>
              Enviar comentário
            </button>
            {!confirmando &&
              acoes.map((a) => (
                <button
                  key={a.rotulo}
                  type="button"
                  className="task-botao"
                  disabled={ocupado}
                  onClick={() => (a.confirma ? (setConfirmando(a), setRecusa(null)) : mudar(a))}
                >
                  {a.rotulo}
                </button>
              ))}
          </div>
          {podeEntregar && entregando && (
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
          {confirmando && (
            <div className="task-confirma" role="group" aria-label={`Confirmar: ${confirmando.rotulo}`}>
              <p>{confirmando.rotulo === 'Descartar' ? 'Descartar esta pendência?' : 'Cancelar esta task?'} Ela sai da lista de abertas e pode ser reaberta depois.</p>
              <label htmlFor={idMotivo}>Motivo (opcional)</label>
              <input id={idMotivo} className="task-campo" maxLength={300} value={motivo} disabled={ocupado} onChange={(e) => setMotivo(e.target.value)} />
              <div className="task-acoes">
                <button type="button" className="task-botao cheio" disabled={ocupado} onClick={() => mudar(confirmando)}>
                  {confirmando.rotulo === 'Descartar' ? 'Confirmar o descarte' : 'Confirmar o cancelamento'}
                </button>
                <button type="button" className="task-botao" disabled={ocupado} onClick={() => setConfirmando(null)}>
                  Voltar
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {recusa && (
        <p className="task-recusa" role="alert">
          <span className="task-ponto" aria-hidden="true" />
          <strong>Não gravou.</strong> {recusa}
        </p>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ a Nova task

function NovaTask(p: {
  apelido: string
  /** A PO em segundo plano está ligada nesta máquina: muda o que acontece com a task depois de nascer. */
  poLigada: boolean
  /** O motivo, quando a fila da PO parou sozinha: a task entra na fila, mas a SPEC não vem agora. */
  poParada?: string
  aoCriou: (id: string) => void
  aoCancelar: () => void
}) {
  const [titulo, setTitulo] = useState('')
  const [pedido, setPedido] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [recusa, setRecusa] = useState<string | null>(null)
  const idT = useId()
  const idP = useId()
  async function registrar() {
    setOcupado(true)
    setRecusa(null)
    const r = await criarTask(p.apelido, { titulo: titulo.trim(), ...(pedido.trim() ? { pedido } : {}) })
    setOcupado(false)
    if (!r.ok) return setRecusa(r.mensagem)
    p.aoCriou(r.task.id)
  }
  return (
    <form
      className="task-nova"
      aria-label="Nova task"
      onSubmit={(e) => {
        e.preventDefault()
        if (titulo.trim() && !ocupado) void registrar()
      }}
    >
      <div className="task-secao">
        <label htmlFor={idT}>Título</label>
        <input id={idT} className="task-campo" maxLength={160} value={titulo} disabled={ocupado} onChange={(e) => setTitulo(e.target.value)} autoFocus />
      </div>
      <div className="task-secao">
        <label htmlFor={idP}>Pedido (opcional)</label>
        <textarea id={idP} className="task-campo" rows={4} maxLength={6000} value={pedido} disabled={ocupado} onChange={(e) => setPedido(e.target.value)} />
      </div>
      <p className="task-quieto">
        {p.poLigada && p.poParada
          ? `A task nasce nova e entra na fila da PO, mas a fila está parada agora: ${p.poParada}. Ela volta a tentar sozinha.`
          : p.poLigada
            ? 'A task nasce nova e entra na fila da PO, que escreve a SPEC sozinha. Se ela tiver dúvida, a task aparece em "espera você" com as perguntas.'
            : 'A task nasce nova e fica assim até alguém escrever a SPEC: a PO em segundo plano está desligada nesta máquina.'}
      </p>
      {recusa && (
        <p className="task-recusa" role="alert">
          <span className="task-ponto" aria-hidden="true" />
          <strong>Não gravou.</strong> {recusa}
        </p>
      )}
      <div className="task-acoes">
        <button type="submit" className="task-botao cheio" disabled={ocupado || !titulo.trim()}>
          Registrar task
        </button>
        <button type="button" className="task-botao" disabled={ocupado} onClick={p.aoCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  )
}

// ------------------------------------------------------------------ a lista de pé (pendências, finalizadas)

function ListaDoPe(p: { itens: TaskDaTela[]; renderizar: (t: TaskDaTela) => ReactNode; rotulo: string }) {
  const [todas, setTodas] = useState(false)
  const visiveis = todas || p.itens.length <= MOSTRAR_POR_PADRAO ? p.itens : p.itens.slice(0, MOSTRAR_POR_PADRAO)
  const escondidas = p.itens.length - visiveis.length
  return (
    <div className="task-pe-lista">
      <ul className="task-lista" aria-label={p.rotulo}>
        {visiveis.map((t) => (
          <li key={t.id}>{p.renderizar(t)}</li>
        ))}
      </ul>
      {escondidas > 0 && (
        <button type="button" className="mostrar-mais" onClick={() => setTodas(true)}>
          mostrar as outras {escondidas}
        </button>
      )}
      {todas && p.itens.length > MOSTRAR_POR_PADRAO && (
        <button type="button" className="mostrar-mais" onClick={() => setTodas(false)}>
          mostrar só as {MOSTRAR_POR_PADRAO} primeiras
        </button>
      )}
    </div>
  )
}

function LinhaDoPe(p: { rotulo: string; contagem: number; resumo: string; aberta: boolean; aoAlternar: () => void; tracejada?: boolean }) {
  return (
    <button type="button" className="task-pe" data-tracejada={p.tracejada || undefined} aria-expanded={p.aberta} onClick={p.aoAlternar}>
      <span className="task-pe-rotulo">{p.rotulo}</span>
      <span className="task-pe-n">{p.contagem}</span>
      <span className="task-pe-resumo">{p.resumo}</span>
      <span className="task-pe-ver">
        {p.aberta ? 'Esconder' : 'Ver'}
        <svg aria-hidden="true" width="6" height="9" viewBox="0 0 6 9" fill="none" stroke="currentColor" strokeWidth="1.4" style={p.aberta ? { transform: 'rotate(90deg)' } : undefined}>
          <path d="M1 1l3.5 3.5L1 8" />
        </svg>
      </span>
    </button>
  )
}

// ------------------------------------------------------------------ a área inteira

export function AreaDasTasks(p: {
  apelido: string
  nome: string
  registrado: ResumoProjeto | null
  dados: TasksDoProjeto | null
  erro: string | null
  recarregar: () => void
  agora: number
  aoAbrir: (slug: string) => void
  aoNova: () => void
  aoConfig: () => void
  /** As gavetas Terminal e Banco são da mesa toda (App): aqui só os botões que as abrem. */
  terminalAberto: boolean
  aoAbrirTerminal: () => void
  bancoAberto: boolean
  aoAbrirBanco: () => void
  /** `true` quando o projeto não tem atividade nenhuma (a lista já carregou); `null` enquanto carrega. */
  semAtividades: boolean | null
  /** Avisos que moram sob o cabeçalho (notas, falha, pergunta solta, onboarding): continuam como eram. */
  avisos: ReactNode
  /** As atividades que nenhuma task cita, com os mesmos grupos de sempre; `null` quando não há nenhuma. */
  atividadesSemTask: ReactNode
  /** A task a deixar aberta e à vista quando a lista chegar (vinda da Principal). Lida uma vez; sem ela a tela se comporta como sempre. */
  abrirTask?: string | null
}) {
  const { dados } = p
  const [filtro, setFiltro] = useState<Filtro | null>(null)
  const [aberta, setAberta] = useState<string | null>(null)
  // A task pedida pode chegar antes da lista (a rota das tasks ainda carrega): guarda-se o pedido e se cumpre uma vez, quando `dados` chega.
  const pedida = useRef(p.abrirTask ?? null)
  const rolarAte = useRef<string | null>(null)
  const [formAberto, setFormAberto] = useState(false)
  const [versao, setVersao] = useState(0)
  const [pendenciasAbertas, setPendenciasAbertas] = useState(false)
  const [fechadasAbertas, setFechadasAbertas] = useState(false)

  // Cumpre o pedido da Principal: abre a task e, se ela mora numa lista recolhida (pendência, finalizada), abre a lista também.
  useEffect(() => {
    if (!pedida.current || !dados) return
    const t = dados.tasks.find((x) => x.id === pedida.current)
    pedida.current = null
    if (!t) return
    if (t.status === 'pendencia') setPendenciasAbertas(true)
    if (estaFechada(t)) setFechadasAbertas(true)
    setAberta(t.id)
    rolarAte.current = t.id
  }, [dados])
  // Depois que o detalhe entrou no DOM, rola até a task (o detalhe empurra a ficha, então não dá para rolar antes).
  useEffect(() => {
    const id = rolarAte.current
    if (!id || aberta !== id) return
    rolarAte.current = null
    const alvo = [...document.querySelectorAll<HTMLElement>('[data-task]')].find((e) => e.dataset.task === id)
    alvo?.scrollIntoView({ block: 'start' })
  }, [aberta, dados])

  const arvore = useMemo(() => arvoreDeTasks(dados?.tasks ?? []), [dados])
  const contagem = useMemo(() => contarPorStatus(dados?.tasks ?? []), [dados])
  const escrita = dados?.moduloDasTasks === true
  const temTasks = (dados?.tasks.length ?? 0) > 0
  const statusFiltrado = filtro ? STATUS_DO_FILTRO[filtro] : undefined

  const alternar = (id: string) => setAberta((x) => (x === id ? null : id))
  const aoGravou = () => {
    setVersao((n) => n + 1)
    p.recarregar()
  }
  const detalheDe = (t: TaskDaTela) => <DetalheDaTaskTela key={t.id} apelido={p.apelido} task={t} escrita={escrita} versao={versao} aoAbrirAtividade={p.aoAbrir} aoGravou={aoGravou} />
  const bloco = (t: TaskDaTela) => <BlocoDeTask task={t} agora={p.agora} aberta={aberta === t.id} aoAlternar={alternar} detalhe={detalheDe(t)} po={dados?.po} />

  // O filtro de status recorta a árvore: a task que bate, e o pai de quem bate (só o cabeçalho, para não perder o contexto).
  const nosVisiveis = (no: NoDaArvore): NoDaArvore | null => {
    if (!statusFiltrado) return no
    const filhas = no.filhas.filter((f) => f.status === statusFiltrado)
    return no.task.status === statusFiltrado || filhas.length ? { task: no.task, filhas } : null
  }
  const topo = arvore.topo.flatMap((n) => nosVisiveis(n) ?? [])
  const grupos = agruparPorItemDoAzure(topo)
  // Título de grupo só quando há card do Azure: com um grupo só e sem Azure, um título "Sem card" seria ruído.
  const comTitulos = grupos.some((g) => g.item !== null)

  const filtrarPor = (f: Filtro) => {
    setFiltro((atual) => (atual === f ? null : f))
    setAberta(null)
  }
  const filtroDoPe = filtro === 'pendencias' || filtro === 'finalizadas'
  const mostrarArvore = !filtroDoPe
  const mostrarPe = !statusFiltrado
  const pendenciasVisiveis = filtro === 'pendencias' || pendenciasAbertas
  const fechadasVisiveis = filtro === 'finalizadas' || fechadasAbertas
  // Sem filtro, as listas do pé são as do topo (as filhas fechadas já aparecem sob o pai). Com o filtro ligado, o número do botão é
  // o de TODAS as tasks daquele status, então a lista também é: senão o botão diria 2 e a lista mostraria nada.
  const todasAsTasks = dados?.tasks ?? []
  const listaDePendencias = filtro === 'pendencias' ? todasAsTasks.filter((t) => t.status === 'pendencia').sort(ordemNatural) : arvore.pendencias
  const listaDeFechadas = filtro === 'finalizadas' ? todasAsTasks.filter((t) => t.status === 'finalizada').sort(maisRecente) : arvore.fechadas
  const finalizadasDaLista = listaDeFechadas.filter((t) => t.status === 'finalizada')
  const ultimaFinalizada = finalizadasDaLista[0]
  const canceladas = listaDeFechadas.length - finalizadasDaLista.length

  const linhaAzure = linhaDoAzure(dados?.azure ?? null, (iso) => relativo(iso, p.agora))
  const arq = p.registrado ? ARQUITETA[p.registrado.arquiteta] : null

  return (
    <>
      <header className="tasks-cab">
        <div className="tasks-cab-topo">
          <h1>{p.nome}</h1>
          <p className="tasks-cab-linha">{[arq ? `Arquiteta: ${arq}` : '', linhaAzure].filter(Boolean).join(' · ')}</p>
          <div className="tasks-cab-acoes">
            {/* 21/11 (pedido do Jean): Terminal, Banco e VPN também aqui, para usar o projeto sem abrir uma atividade. As classes
                `chamar-*` são as da tela da atividade: é por elas que o foco volta ao botão quando a gaveta fecha (App.tsx). */}
            <div className="tasks-cab-portas">
              <button type="button" className="task-botao chamar-terminal" onClick={p.aoAbrirTerminal} aria-expanded={p.terminalAberto} aria-controls="terminal-gaveta" title="Um terminal na VPS, na pasta projetos, com várias abas">
                Terminal
              </button>
              <button type="button" className="task-botao chamar-banco" onClick={p.aoAbrirBanco} aria-expanded={p.bancoAberto} aria-controls="banco-gaveta" title="Consultar o banco do projeto (escrita só em DEV e HML, com prévia)">
                Banco
              </button>
              <BotaoVpn apelido={p.apelido} />
            </div>
            {escrita && (
              <button type="button" className="task-botao" aria-expanded={formAberto} onClick={() => setFormAberto((v) => !v)}>
                <svg aria-hidden="true" width="10" height="10" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.4">
                  <path d="M5.5 1v9M1 5.5h9" />
                </svg>
                Nova task
              </button>
            )}
            {p.registrado && (
              <>
                <button type="button" className="task-botao" onClick={p.aoNova}>
                  <svg aria-hidden="true" width="10" height="10" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.4">
                    <path d="M5.5 1v9M1 5.5h9" />
                  </svg>
                  Nova atividade
                </button>
                <button type="button" className="task-icone" aria-label="Configuração do projeto" title="Configuração do projeto" onClick={p.aoConfig}>
                  <svg aria-hidden="true" width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" strokeWidth="1.4">
                    <path d="M0 2.5h14M0 9.5h14" />
                    <circle cx="4.5" cy="2.5" r="1.8" fill="var(--superficie)" />
                    <circle cx="9.5" cy="9.5" r="1.8" fill="var(--superficie)" />
                  </svg>
                </button>
              </>
            )}
          </div>
        </div>
        <ReguaDeTasks contagem={contagem} carregada={!!dados} filtro={filtro} aoFiltrar={filtrarPor} />
      </header>

      {dados && !escrita && <p className="task-quieto tasks-leitura">Só leitura: a ponte desta máquina ainda não tem o módulo das tasks.</p>}
      {formAberto && escrita && (
        <NovaTask
          apelido={p.apelido}
          poLigada={dados?.po?.ligada === true}
          poParada={dados?.po?.pausa?.motivo}
          aoCancelar={() => setFormAberto(false)}
          aoCriou={(id) => {
            setFormAberto(false)
            setFiltro(null)
            setAberta(id)
            aoGravou()
          }}
        />
      )}

      {p.avisos}

      {!dados && p.erro && (
        <div className="task-erro" role="alert">
          <p>
            <strong>Não consegui ler as tasks.</strong> {p.erro}
          </p>
          <button type="button" className="task-botao" onClick={p.recarregar}>
            Tentar de novo
          </button>
        </div>
      )}
      {!dados && !p.erro && <p className="vazio-baia proj-vazio">Carregando as tasks…</p>}

      {dados && (
        <>
          {filtro && (
            <p className="task-filtro task-quieto">
              Filtro: {REGUA.find((r) => r.filtro === filtro)?.rotulo.toLowerCase()}.{' '}
              <button type="button" className="task-link" onClick={() => setFiltro(null)}>
                Limpar o filtro
              </button>
            </p>
          )}

          {mostrarArvore && temTasks && topo.length === 0 && filtro && <p className="vazio-baia proj-vazio">Nenhuma task com esse status.</p>}
          {mostrarArvore &&
            grupos.map((g) => (
              <section key={g.item ?? 'sem-card'} className="task-grupo" aria-label={g.item !== null ? `Item ${g.item} do Azure` : 'Sem card do Azure'}>
                {comTitulos && (
                  <h2 className="task-grupo-titulo">
                    {g.item !== null ? (
                      <>
                        <span>{g.item}</span> · item do Azure<b>{g.nos.length === 1 ? '1 card' : `${g.nos.length} cards`}</b>
                      </>
                    ) : (
                      <>
                        Sem card do Azure<b>{g.nos.length === 1 ? '1 task' : `${g.nos.length} tasks`}</b>
                      </>
                    )}
                  </h2>
                )}
                <div className="task-arvore">
                  {g.nos.map((no) =>
                    no.filhas.length === 0 ? (
                      <div key={no.task.id}>{bloco(no.task)}</div>
                    ) : (
                      <div key={no.task.id} className="task-familia">
                        <CabecalhoDoPai task={no.task} filhas={arvore.topo.find((n) => n.task.id === no.task.id)?.filhas ?? no.filhas} agora={p.agora} aberta={aberta === no.task.id} aoAlternar={alternar} detalhe={detalheDe(no.task)} />
                        <div className="task-filhas">
                          {no.filhas.map((f) => (
                            <div key={f.id}>{bloco(f)}</div>
                          ))}
                        </div>
                      </div>
                    )
                  )}
                </div>
              </section>
            ))}

          {mostrarPe && (listaDePendencias.length > 0 || listaDeFechadas.length > 0) && (
            <div className="task-pe-grupo">
              {listaDePendencias.length > 0 && (
                <>
                  <LinhaDoPe rotulo="Pendências" contagem={listaDePendencias.length} resumo="achados sem decisão; priorizada, a pendência vira task nova" aberta={pendenciasVisiveis} aoAlternar={() => (filtro === 'pendencias' ? setFiltro(null) : setPendenciasAbertas((v) => !v))} tracejada />
                  {pendenciasVisiveis && <ListaDoPe itens={listaDePendencias} renderizar={bloco} rotulo="Pendências" />}
                </>
              )}
              {listaDeFechadas.length > 0 && (
                <>
                  <LinhaDoPe
                    rotulo="Finalizadas"
                    contagem={finalizadasDaLista.length}
                    resumo={`${ultimaFinalizada ? `a última: ${ultimaFinalizada.titulo}, ${data(ultimaFinalizada.mudouEm)}` : 'nenhuma finalizada ainda'}${canceladas ? ` · mais ${canceladas} ${canceladas === 1 ? 'cancelada' : 'canceladas'} na lista` : ''}`}
                    aberta={fechadasVisiveis}
                    aoAlternar={() => (filtro === 'finalizadas' ? setFiltro(null) : setFechadasAbertas((v) => !v))}
                  />
                  {fechadasVisiveis && <ListaDoPe itens={listaDeFechadas} renderizar={bloco} rotulo="Finalizadas" />}
                </>
              )}
            </div>
          )}
          {/* Com o filtro dos números ligado, a lista é só das tasks: as atividades sem task voltam quando ele sai. */}
          {mostrarPe && p.atividadesSemTask}
          {!temTasks && p.semAtividades === true && !p.atividadesSemTask && (
            <p className="vazio-baia proj-vazio">Nenhuma task neste projeto ainda. A primeira nasce pelo botão Nova task, pelo chat ou de um card do Azure.</p>
          )}
          {!temTasks && p.semAtividades === null && <p className="vazio-baia proj-vazio">Carregando as atividades…</p>}
        </>
      )}
      {/* Se a rota das tasks falhou, as atividades continuam à vista (o projeto sem tasks funciona como sempre). */}
      {!dados && p.erro && p.atividadesSemTask}
    </>
  )
}
