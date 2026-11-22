// 21/11/2026: a tela do Projeto em volta da task (a casca da mesa). A task é a unidade de trabalho visível; a atividade é só o
// que a executa. Aqui moram o cabeçalho com os seis filtros, a árvore (pai, filhas), a ficha, o formulário da Nova task e as listas
// de pendências e finalizadas. Clicar numa ficha NAVEGA (a aba da task ou a da atividade, `destinoDaTask`): o detalhe, o status e as
// ações moram na tela da task (TelaDaTask.tsx). As regras puras (ordem, árvore, contagens, rótulos) estão em `compartilhado/tasks.ts`.
//
// Regra de ouro desta tela: nenhum botão finge uma ação. Só existe botão para o que uma rota faz de verdade (criar) ou para navegar.

import { type ReactNode, useId, useMemo, useState } from 'react'
import {
  agruparPorItemDoAzure,
  arvoreDeTasks,
  contarPorStatus,
  type ContagemDeTasks,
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
import { type ResumoProjeto, type StatusDaTask, type TaskDaTela, type TasksDoProjeto } from '../../compartilhado/tipos.ts'
import { BotaoVpn } from './BotaoVpn.tsx'
import { criarTask } from './dados.ts'
import { projeto as nomeDoProjeto, relativo, usd } from './formatos.ts'

const MOSTRAR_POR_PADRAO = 12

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

export const dois = (n: number) => String(n).padStart(2, '0')
/** "05/11": a data curta de uma task fechada (cabe na linha compacta e não se confunde com a hora). */
export function data(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${dois(d.getDate())}/${dois(d.getMonth() + 1)}`
}
/** "21/11 14:02": a data e a hora curtas de um evento da task. */
export function dataHora(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${dois(d.getHours())}:${dois(d.getMinutes())}`
}
const QUEM: Record<string, string> = { jean: 'Você', po: 'PO', arquiteta: 'Arquiteta', techlead: 'Techlead', qa: 'QA', mikoshi: 'Mikoshi' }
export const quem = (por: string | undefined) => (por ? (QUEM[por] ?? por) : 'Mikoshi')

/** "origem: card 22276 do Azure · nasceu 21/11 14:02 · SPEC da PO 14:06". */
export function linhaDaOrigem(t: TaskDaTela): string {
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
  /** O clique navega: a aba da atividade ligada ou a da task (`destinoDaTask`); quem decide é a tela que monta a ficha. */
  aoAbrir: (t: TaskDaTela) => void
  /** Na Principal: a sigla do projeto vai no indicador e o número da task embaixo. */
  sigla?: string
  /** Na Principal: o que vai na coluna da direita no lugar de "há quanto tempo" e custo (ex.: "chegou 09:12"). */
  numero?: string
  /** A PO das tasks do projeto: a linha da task `nova` diz se ela está na fila, sendo escrita ou sem solução. Sem isto, a frase de sempre. */
  po?: TasksDoProjeto['po']
}

/** A ficha de uma task: indicador (número e rótulo), nome (título e linha de status) e números (tempo e custo). O clique leva à aba dela. */
export function BlocoDeTask(p: PropsDeBloco) {
  const t = p.task
  const fechada = estaFechada(t)
  const custo = t.atividade && !fechada ? `${aoVivo(t)}${usd(t.atividade.custo.totalUsd)}` : null
  const linha = linhaDoStatus(t, (iso) => relativo(iso, p.agora), data, p.po)
  const poEscrevendo = t.status === 'nova' && p.po?.rodando === t.id
  return (
    <section className="task-bloco" data-task={t.id} data-status={t.status} data-fechada={fechada || undefined} aria-label={`Task ${t.id}, ${ROTULO_DO_STATUS[t.status]}${p.sigla ? `, ${nomeDoProjeto(t.apelido)}` : ''}`}>
      <button type="button" className="task-ficha" onClick={() => p.aoAbrir(t)}>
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
    </section>
  )
}

/** A linha de cabeçalho de uma task que tem filhas: número, título, a etiqueta do Azure e os segmentos de progresso. Também leva à aba do pai. */
/** `filhas` são TODAS as filhas, mesmo com um filtro ligado: o progresso do pai não muda porque o Jean filtrou a lista. */
function CabecalhoDoPai(p: PropsDeBloco & { filhas: TaskDaTela[] }) {
  const t = p.task
  const { feitas, total } = progressoDoPai(p.filhas)
  const segmentos = Array.from({ length: total }, (_, i) => i < feitas)
  return (
    <section className="task-pai" data-task={t.id} aria-label={`Task ${t.id}, com ${total} filhas`}>
      <button type="button" className="task-pai-cab" onClick={() => p.aoAbrir(t)}>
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
    </section>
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
  /** Clicar numa task: a aba da atividade ligada ou a da task (`destinoDaTask`). */
  aoTask: (t: TaskDaTela) => void
  /** A task que acabou de ser criada no formulário: ainda nem chegou à lista, então vai pelo id. */
  aoTaskPorId: (id: string) => void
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
  /**
   * As atividades sem task que estão na mesma situação de um número da régua (esperam você, executando, finalizadas = concluídas):
   * quantas são e o grupo já montado. Somam no número e aparecem quando o filtro está ligado. Sem isso "Finalizadas" dizia 0 num
   * projeto com 22 concluídas, e o filtro não as mostrava (22/11, pedido do Jean).
   */
  semTaskPorFiltro?: Partial<Record<Filtro, { n: number; no: ReactNode }>>
}) {
  const { dados } = p
  const [filtro, setFiltro] = useState<Filtro | null>(null)
  const [formAberto, setFormAberto] = useState(false)
  const [pendenciasAbertas, setPendenciasAbertas] = useState(false)
  const [fechadasAbertas, setFechadasAbertas] = useState(false)

  const arvore = useMemo(() => arvoreDeTasks(dados?.tasks ?? []), [dados])
  const dasTasks = useMemo(() => contarPorStatus(dados?.tasks ?? []), [dados])
  const contagem = { ...dasTasks }
  for (const r of REGUA) contagem[r.filtro] += p.semTaskPorFiltro?.[r.filtro]?.n ?? 0
  const semTaskDoFiltro = filtro ? (p.semTaskPorFiltro?.[filtro]?.no ?? null) : null
  const escrita = dados?.moduloDasTasks === true
  const temTasks = (dados?.tasks.length ?? 0) > 0
  const statusFiltrado = filtro ? STATUS_DO_FILTRO[filtro] : undefined

  const bloco = (t: TaskDaTela) => <BlocoDeTask task={t} agora={p.agora} aoAbrir={p.aoTask} po={dados?.po} />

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

  return (
    <>
      <header className="tasks-cab">
        <div className="tasks-cab-topo">
          <h1>{p.nome}</h1>
          {/* 22/11 (pedido do Jean): a descrição do projeto mora aqui, no lugar de "Arquiteta: …" (o status dela virou a bolinha da linha
              das abas). A linha do Azure, quando há, vem logo depois, em letra de máquina. */}
          <div className="tasks-cab-linha">
            {p.registrado?.notas && <p className="tasks-cab-notas">{p.registrado.notas}</p>}
            {linhaAzure && <p className="tasks-cab-azure">{linhaAzure}</p>}
          </div>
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
            p.recarregar()
            p.aoTaskPorId(id)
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

          {mostrarArvore && temTasks && topo.length === 0 && filtro && !semTaskDoFiltro && <p className="vazio-baia proj-vazio">Nenhuma task com esse status.</p>}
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
                        <CabecalhoDoPai task={no.task} filhas={arvore.topo.find((n) => n.task.id === no.task.id)?.filhas ?? no.filhas} agora={p.agora} aoAbrir={p.aoTask} />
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
              {listaDePendencias.length > 0 && filtro !== 'finalizadas' && (
                <>
                  <LinhaDoPe rotulo="Pendências" contagem={listaDePendencias.length} resumo="achados sem decisão; priorizada, a pendência vira task nova" aberta={pendenciasVisiveis} aoAlternar={() => (filtro === 'pendencias' ? setFiltro(null) : setPendenciasAbertas((v) => !v))} tracejada />
                  {pendenciasVisiveis && <ListaDoPe itens={listaDePendencias} renderizar={bloco} rotulo="Pendências" />}
                </>
              )}
              {listaDeFechadas.length > 0 && filtro !== 'pendencias' && (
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
          {/* Sem filtro, todas as atividades sem task, nos grupos de sempre. Com um filtro ligado, só as que estão naquela situação. */}
          {!filtro && p.atividadesSemTask}
          {semTaskDoFiltro}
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
