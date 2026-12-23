// 21/11/2026: a tela do Projeto em volta da task (a casca da mesa). Aqui moram o cabeçalho com a régua de filtros, a ficha de uma
// task, o formulário de registrar e a lista do projeto. Clicar numa ficha NAVEGA (a aba da task ou a da atividade, `destinoDaTask`):
// o detalhe, o status e as ações moram na tela da task (TelaDaTask.tsx). As regras puras estão em `compartilhado/tasks.ts`.
//
// 22/11 (pedido do Jean): task, atividade e tarefa são a mesma coisa para ele. A lista é por CATEGORIA (esperam você, executando,
// novas e abertas, registradas, concluídas), cada uma com o título, os itens e o "mostrar as outras"; a atividade que nenhuma task
// cita entra na categoria da situação dela, com a mesma cara das tasks. Três desenhos, um por situação: a LINHA cheia para o que
// anda ou está na fila de trabalho, a linha TRACEJADA para a registrada e o CARTÃO pequeno, três por fileira, para a concluída.
//
// Regra de ouro desta tela: nenhum botão finge uma ação. Só existe botão para o que uma rota faz de verdade (criar) ou para navegar.

import { type ReactNode, useId, useMemo, useState } from 'react'
import {
  CATEGORIAS_DO_PROJETO,
  type CategoriaDoProjeto,
  codigoDaTask,
  EM_EXECUCAO,
  estaFechada,
  linhaDoAzure,
  linhaDoStatus,
  type NoDaArvore,
  oQuePede,
  passoDaAtividade,
  progressoDoPai,
  ROTULO_DO_STATUS,
  rotuloDoIndicador,
  STATUS_COM_ETIQUETAS,
  tasksDaCategoria
} from '../../compartilhado/tasks.ts'
import { type Resumo, type ResumoProjeto, type TaskDaTela, type TasksDoProjeto } from '../../compartilhado/tipos.ts'
import { BotaoVpn } from './BotaoVpn.tsx'
import { criarTask } from './dados.ts'
import { DICA_DA_ETIQUETA, type EtiquetaDeRepositorio, ROTULO_DA_ETIQUETA } from '../../compartilhado/etiquetas.ts'
import { SeloEncerrada } from './Encerrada.tsx'
import { pede } from './Ficha.tsx'
import { data as dataPorExtenso, projeto as nomeDoProjeto, relativo, usd } from './formatos.ts'
import { SeloTeste } from './Teste.tsx'

/** Quantos itens uma categoria mostra antes do "mostrar as outras": linhas ocupam a largura toda; cartões vão três por fileira. */
const LINHAS_POR_PADRAO = 8
export const CARTOES_POR_PADRAO = 12

// ------------------------------------------------------------------ os filtros da régua de números

/** Os filtros da régua da Principal (seis números, somando os projetos). A do projeto filtra pelas categorias dele. */
export type Filtro = 'esperam' | 'executando' | 'abertas' | 'novas' | 'pendencias' | 'finalizadas'
export const REGUA: { filtro: Filtro; rotulo: string }[] = [
  { filtro: 'esperam', rotulo: 'Esperam você' },
  { filtro: 'executando', rotulo: 'Executando' },
  { filtro: 'abertas', rotulo: 'Abertas' },
  { filtro: 'novas', rotulo: 'Novas' },
  { filtro: 'pendencias', rotulo: 'Registradas' },
  { filtro: 'finalizadas', rotulo: 'Concluídas' }
]

export type ItemDaRegua<F extends string> = { filtro: F; rotulo: string; n: number; /** Só o número, sem virar botão: a régua não promete um filtro que a tela não tem. */ soNumero?: boolean }

/**
 * A régua de números: cada item filtra a lista. É a mesma do projeto e da Principal; quem a usa diz quais itens ela tem (no projeto,
 * "esperam você" e "executando" só existem quando há alguma task assim).
 */
export function ReguaDeTasks<F extends string>(p: { itens: ItemDaRegua<F>[]; carregada: boolean; filtro: F | null; aoFiltrar: (f: F) => void }) {
  return (
    <div className="tasks-regua" role="group" aria-label="Filtrar as tasks por status" data-n={p.itens.length}>
      {p.itens.map((r) => {
        const miolo = (
          <>
            <span>{r.rotulo}</span>
            <b>{p.carregada ? r.n : '—'}</b>
          </>
        )
        if (r.soNumero)
          return (
            <div key={r.filtro} className="tasks-regua-numero">
              {miolo}
            </div>
          )
        return (
          <button key={r.filtro} type="button" aria-pressed={p.filtro === r.filtro} disabled={!p.carregada} data-pede={r.filtro === 'esperam' && r.n > 0 ? true : undefined} onClick={() => p.aoFiltrar(r.filtro)}>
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

/**
 * As etiquetas de repositório (22/11, pedido do Jean): em quais repositórios a task mexe, pelo tipo, cada um com a sua cor. Ficam à
 * direita da linha, no lugar do tempo e do custo, enquanto a task é nova, aberta, registrada ou está em execução. A palavra vai
 * sempre escrita: a cor só ajuda a achar de longe.
 */
function Etiquetas({ de }: { de: EtiquetaDeRepositorio[] }) {
  return (
    <span className="task-etiquetas" aria-label={`Repositórios: ${de.map((e) => ROTULO_DA_ETIQUETA[e]).join(', ')}`}>
      {de.map((e) => (
        <span key={e} className="task-etiqueta" data-tipo={e} title={DICA_DA_ETIQUETA[e]}>
          {ROTULO_DA_ETIQUETA[e]}
        </span>
      ))}
    </span>
  )
}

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
  const codigo = codigoDaTask(t)
  const etiquetas = !p.numero && STATUS_COM_ETIQUETAS.includes(t.status) ? (t.etiquetas ?? []) : []
  return (
    <section className="task-bloco" data-task={t.id} data-status={t.status} data-fechada={fechada || undefined} aria-label={`Task ${codigo}, ${ROTULO_DO_STATUS[t.status]}${p.sigla ? `, ${nomeDoProjeto(t.apelido)}` : ''}`}>
      <button type="button" className="task-ficha" onClick={() => p.aoAbrir(t)}>
        {p.sigla ? (
          <span className="task-ind task-ind-sigla">
            <span className="task-sigla">{p.sigla}</span>
            <small>{codigo}</small>
          </span>
        ) : (
          <span className="task-ind">
            <span className="task-id">{codigo}</span>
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
          ) : etiquetas.length > 0 ? (
            <Etiquetas de={etiquetas} />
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
        <span className="task-id">{codigoDaTask(t)}</span>
        <strong>{t.titulo}</strong>
        {t.azure?.estado && <span className="task-tag">Azure · {t.azure.estado}</span>}
        <span className="task-progresso">
          <span className="task-segmentos" aria-hidden="true">
            {segmentos.map((feito, i) => (
              <i key={i} data-feito={feito || undefined} />
            ))}
          </span>
          {feitas} de {total} concluídas
        </span>
      </button>
    </section>
  )
}

/**
 * A atividade que nenhuma task cita, com a mesma linha de uma task (22/11: para o dono é a mesma coisa). No lugar do número vai o
 * progresso das fases; a que só foi registrada sai tracejada, como a task registrada. O clique abre a aba da atividade.
 */
export function BlocoDeAtividade(p: { a: Resumo; agora: number; aoAbrir: (slug: string) => void }) {
  const { a } = p
  const espera = pede(a)
  const anda = a.local === 'atividades' && EM_EXECUCAO.includes(a.estado)
  const status = espera ? 'espera-voce' : anda ? 'executando' : 'pendencia'
  const passo = passoDaAtividade(a)
  const fases = a.fases.total > 0 ? `${a.fases.ok} de ${a.fases.total} ${a.fases.total === 1 ? 'fase' : 'fases'}` : null
  const linha = espera ? `espera você · ${oQuePede(a.perguntaAberta?.tipo)}` : anda ? ['executando', [passo, fases].filter(Boolean).join(', ')].filter(Boolean).join(' · ') : 'registrada · ainda sem rodar'
  const etiquetas = espera ? [] : (a.etiquetas ?? [])
  return (
    <section className="task-bloco" data-atividade={a.slug} data-status={status} aria-label={`${a.titulo}, ${ROTULO_DO_STATUS[status]}`}>
      <button type="button" className="task-ficha" onClick={() => p.aoAbrir(a.slug)}>
        {/* A atividade que nenhuma task cita não tem código. Enquanto anda, o começo da linha mostra o progresso das fases; a que só foi
            registrada não tem fase nenhuma ("0/0" não dizia nada), e fica só a palavra. */}
        <span className="task-ind" title={anda || espera ? `${a.fases.ok} de ${a.fases.total} fases prontas` : undefined}>
          {(anda || espera) && (
            <span className="task-id">
              {a.fases.ok}/{a.fases.total}
            </span>
          )}
          <small>{espera ? (passo ?? 'VOCÊ') : anda ? (passo ?? 'DEV') : 'REGISTRADA'}</small>
        </span>
        <span className="task-nome">
          <span className="task-titulo">
            <strong>{a.titulo}</strong>
            {a.teste && <SeloTeste teste={a.teste} />}
          </span>
          <span className="task-linha">{linha}</span>
        </span>
        <span className="task-nums">
          {etiquetas.length > 0 ? (
            <Etiquetas de={etiquetas} />
          ) : (
            <>
              <b>{relativo(a.criadaEm, p.agora)}</b>
              {/* A registrada ainda não gastou nada: "US$ 0,00" em cada linha era ruído. */}
              {(anda || espera) && `${a.custo.aoVivo ? '≈ ' : ''}${usd(a.custo.totalUsd)}`}
            </>
          )}
        </span>
      </button>
    </section>
  )
}

/** A task concluída (ou cancelada) no cartão pequeno das concluídas, o mesmo da atividade concluída: o número, o título e a data. */
function CartaoDeTaskFechada(p: { task: TaskDaTela; aoAbrir: (t: TaskDaTela) => void }) {
  const t = p.task
  return (
    <button type="button" className="ficha ficha-linha ficha-de-task" data-estado={t.status === 'cancelada' ? 'cancelada' : 'concluida'} data-task={t.id} onClick={() => p.aoAbrir(t)}>
      <span className="ind">{codigoDaTask(t)}</span>
      <span className="nome">
        <strong>{t.titulo}</strong>
        {t.status === 'cancelada' && <span className="task-tag">cancelada</span>}
      </span>
      <span className="num">
        <b>{dataPorExtenso(t.mudouEm)}</b>
      </span>
    </button>
  )
}

/**
 * A atividade concluída que nenhuma task cita, no mesmo cartão pequeno. 22/11 (pedido do Jean): na lista das concluídas o custo não
 * importa, fica só a data; e o começo do cartão é do código da task, não das fases. Esta atividade não tem task, logo não tem código:
 * o cartão começa pelo título.
 */
function CartaoDeAtividadeFechada(p: { a: Resumo; aoAbrir: (slug: string) => void }) {
  const a = p.a
  return (
    <button type="button" className="ficha ficha-linha ficha-sem-codigo" data-estado={a.estado} data-atividade={a.slug} onClick={() => p.aoAbrir(a.slug)} style={{ viewTransitionName: `f-${a.slug}` }}>
      <span className="nome">
        <strong>{a.titulo}</strong>
        {a.teste && <SeloTeste teste={a.teste} />}
        {a.encerradaSemCodigo && <SeloEncerrada />}
      </span>
      <span className="num">
        <b>{dataPorExtenso(a.concluidaEm)}</b>
      </span>
    </button>
  )
}

// ------------------------------------------------------------------ registrar uma task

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
      aria-label="Registrar uma task"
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

// ------------------------------------------------------------------ uma categoria da lista

/** O título, os itens e o "mostrar as outras": a categoria mostra as primeiras e o botão abre o resto (o estado é dela). */
function Categoria<T>(p: { titulo: string; n: number; itens: T[]; limite: number; cartoes?: boolean; chave: (x: T) => string; renderizar: (x: T) => ReactNode }) {
  const [todas, setTodas] = useState(false)
  const visiveis = todas || p.itens.length <= p.limite ? p.itens : p.itens.slice(0, p.limite)
  const escondidas = p.itens.length - visiveis.length
  return (
    <section className="task-categoria" aria-label={p.titulo}>
      <h2 className="task-grupo-titulo">
        {p.titulo}
        <b>{p.n}</b>
      </h2>
      {p.cartoes ? (
        <ul className="fichas fichas-linhas">
          {visiveis.map((x) => (
            <li key={p.chave(x)}>{p.renderizar(x)}</li>
          ))}
        </ul>
      ) : (
        <div className="task-arvore">
          {visiveis.map((x) => (
            <div key={p.chave(x)}>{p.renderizar(x)}</div>
          ))}
        </div>
      )}
      {escondidas > 0 && (
        <button type="button" className="mostrar-mais" onClick={() => setTodas(true)}>
          mostrar as outras {escondidas}
        </button>
      )}
      {todas && p.itens.length > p.limite && (
        <button type="button" className="mostrar-mais" onClick={() => setTodas(false)}>
          mostrar só as {p.limite} primeiras
        </button>
      )}
    </section>
  )
}

/** Um item da lista: o nó de task (sozinha, ou o pai com as filhas da categoria) ou a atividade que nenhuma task cita. */
type Item = { tipo: 'task'; no: NoDaArvore } | { tipo: 'atividade'; a: Resumo }
const chaveDoItem = (x: Item) => (x.tipo === 'task' ? `t:${x.no.task.id}` : `a:${x.a.slug}`)
const quandoFechou = (x: Item) => Date.parse((x.tipo === 'task' ? x.no.task.mudouEm : (x.a.concluidaEm ?? x.a.criadaEm)) || '') || 0

/** As atividades que nenhuma task cita, já separadas pela categoria da situação delas (quem separa é a tela do projeto). */
export type AtividadesPorCategoria = Record<CategoriaDoProjeto, Resumo[]>
export const SEM_ATIVIDADES: AtividadesPorCategoria = { esperam: [], executando: [], abertas: [], registradas: [], concluidas: [] }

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
  /** Clicar numa atividade que nenhuma task cita: a aba dela. */
  aoAtividade: (slug: string) => void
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
  /** As atividades que nenhuma task cita. Somam no número da categoria e aparecem na lista dela, com a cara das tasks. */
  atividades: AtividadesPorCategoria
}) {
  const { dados } = p
  const [filtro, setFiltro] = useState<CategoriaDoProjeto | null>(null)
  const [formAberto, setFormAberto] = useState(false)

  const tasks = dados?.tasks
  const porCategoria = useMemo(() => Object.fromEntries(CATEGORIAS_DO_PROJETO.map((c) => [c.id, tasksDaCategoria(tasks ?? [], c.id)])) as Record<CategoriaDoProjeto, ReturnType<typeof tasksDaCategoria>>, [tasks])
  const n = (c: CategoriaDoProjeto) => porCategoria[c].n + p.atividades[c].length
  const escrita = dados?.moduloDasTasks === true
  // Sem a resposta das tasks (rota fora do ar) as atividades continuam à vista: o projeto sem tasks funciona como sempre.
  const carregada = !!dados || !!p.erro
  const total = CATEGORIAS_DO_PROJETO.reduce((s, c) => s + porCategoria[c.id].nos.length + p.atividades[c.id].length, 0)

  // "Esperam você" e "Executando" só existem na régua quando há alguma task assim (ou enquanto o filtro delas está ligado).
  const itensDaRegua = CATEGORIAS_DO_PROJETO.filter((c) => (c.id !== 'esperam' && c.id !== 'executando') || n(c.id) > 0 || filtro === c.id).map((c) => ({ filtro: c.id, rotulo: c.titulo, n: n(c.id) }))

  const bloco = (t: TaskDaTela) => <BlocoDeTask task={t} agora={p.agora} aoAbrir={p.aoTask} po={dados?.po} />
  // O progresso do pai conta TODAS as filhas, mesmo as que estão em outra categoria.
  const filhasDe = (id: string) => (tasks ?? []).filter((f) => f.pai === id)
  const linha = (x: Item) =>
    x.tipo === 'atividade' ? (
      <BlocoDeAtividade a={x.a} agora={p.agora} aoAbrir={p.aoAtividade} />
    ) : x.no.filhas.length === 0 ? (
      bloco(x.no.task)
    ) : (
      <div className="task-familia">
        <CabecalhoDoPai task={x.no.task} filhas={filhasDe(x.no.task.id)} agora={p.agora} aoAbrir={p.aoTask} />
        <div className="task-filhas">
          {x.no.filhas.map((f) => (
            <div key={f.id}>{bloco(f)}</div>
          ))}
        </div>
      </div>
    )
  const cartao = (x: Item) => (x.tipo === 'atividade' ? <CartaoDeAtividadeFechada a={x.a} aoAbrir={p.aoAtividade} /> : <CartaoDeTaskFechada task={x.no.task} aoAbrir={p.aoTask} />)

  const itensDa = (c: CategoriaDoProjeto): Item[] => {
    const itens: Item[] = [...porCategoria[c].nos.map((no) => ({ tipo: 'task' as const, no })), ...p.atividades[c].map((a) => ({ tipo: 'atividade' as const, a }))]
    // As concluídas misturam tasks e atividades pela data em que fecharam, a mais recente primeiro.
    return c === 'concluidas' ? itens.sort((x, y) => quandoFechou(y) - quandoFechou(x)) : itens
  }

  const linhaAzure = linhaDoAzure(dados?.azure ?? null, (iso) => relativo(iso, p.agora))
  const categorias = CATEGORIAS_DO_PROJETO.filter((c) => filtro === null || filtro === c.id)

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
              <button type="button" className="task-botao chamar-banco" onClick={p.aoAbrirBanco} aria-expanded={p.bancoAberto} aria-controls="banco-gaveta" title="Consultar o banco do projeto (escrita só nos bancos principais, DEV e HML, com prévia)">
                Banco
              </button>
              <BotaoVpn apelido={p.apelido} />
            </div>
            {/* 22/11 (pedido do Jean): "Nova task" e "Nova atividade" eram a mesma coisa com dois nomes. Agora são os dois jeitos de uma
                task nascer por aqui: REGISTRAR (fica na lista como nova até a PO escrever a SPEC) e INICIAR (o pedido vai direto, agora). */}
            {escrita && (
              <button type="button" className="task-botao" aria-expanded={formAberto} title="Fica na lista como nova até a PO escrever a SPEC; depois é só iniciar" onClick={() => setFormAberto((v) => !v)}>
                <svg aria-hidden="true" width="10" height="10" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.4">
                  <path d="M5.5 1v9M1 5.5h9" />
                </svg>
                Registrar uma task
              </button>
            )}
            {p.registrado && (
              <>
                <button type="button" className="task-botao" title="Você escreve o pedido e ele vai direto para a PO e a Arquiteta, agora" onClick={p.aoNova}>
                  <svg aria-hidden="true" width="10" height="10" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.4">
                    <path d="M5.5 1v9M1 5.5h9" />
                  </svg>
                  Iniciar uma task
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
        <ReguaDeTasks itens={itensDaRegua} carregada={carregada} filtro={filtro} aoFiltrar={(f) => setFiltro((atual) => (atual === f ? null : f))} />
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

      {carregada && (
        <>
          {filtro && (
            <p className="task-filtro task-quieto">
              Filtro: {CATEGORIAS_DO_PROJETO.find((c) => c.id === filtro)?.titulo.toLowerCase()}.{' '}
              <button type="button" className="task-link" onClick={() => setFiltro(null)}>
                Limpar o filtro
              </button>
            </p>
          )}
          {categorias.map((c) => {
            const itens = itensDa(c.id)
            if (itens.length === 0) return filtro ? <p key={c.id} className="vazio-baia proj-vazio">Nenhuma task nesta categoria.</p> : null
            const cartoes = c.id === 'concluidas'
            // A chave leva o projeto e o filtro: trocar de projeto ou de filtro recomeça o "mostrar as outras" fechado.
            return <Categoria key={`${p.apelido}:${c.id}:${filtro ?? ''}`} titulo={c.titulo} n={n(c.id)} itens={itens} limite={cartoes ? CARTOES_POR_PADRAO : LINHAS_POR_PADRAO} cartoes={cartoes} chave={chaveDoItem} renderizar={cartoes ? cartao : linha} />
          })}
          {total === 0 && p.semAtividades === true && !filtro && (
            <p className="vazio-baia proj-vazio">Nenhuma task neste projeto ainda. A primeira nasce por Registrar uma task, por Iniciar uma task, pelo chat ou de um card do Azure.</p>
          )}
          {total === 0 && p.semAtividades === null && <p className="vazio-baia proj-vazio">Carregando as tasks…</p>}
        </>
      )}
    </>
  )
}
