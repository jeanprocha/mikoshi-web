// As duas abas fixas de uma workstation (um projeto).
//
// Visão geral: o cabeçalho do projeto, as tasks (a unidade de trabalho visível) e, embaixo, as atividades que nenhuma task cita,
// agrupadas pelo que pedem do Jean; clicar numa atividade abre a aba dela.
// Nova atividade (o "+"): o pedido já neste projeto.

import { useEffect, useState } from 'react'
import type { Resumo, ResumoProjeto } from '../../compartilhado/tipos.ts'
import { type Lista, useTasksDoProjeto } from './dados.ts'
import { Ficha, FichaCompacta, pede } from './Ficha.tsx'
import { projeto as nomeDoProjeto } from './formatos.ts'
import { AvisoFalha } from './AvisoFalha.tsx'
import { Pedido } from './Pedido.tsx'
import { NovaAtividade } from './NovaAtividade.tsx'
import { AreaDasTasks } from './Tasks.tsx'
import { limparTaskPedida, taskPedida } from './navegacao.ts'
import { EM_EXECUCAO } from '../../compartilhado/tasks.ts'

// 30/10 (pedido do Jean): "Esperam você" e "Em execução" são cartões; "Registradas" e "Concluídas" são linhas compactas,
// e só as primeiras aparecem — na REIN eram 30 e 89 cartões, e a Visão geral virou uma parede. `compacto` é a linha;
// `mostrar` é quantas saem antes do botão "mostrar as outras N".
type Grupo = { titulo: string; filtro: (a: Resumo) => boolean; compacto?: boolean; mostrar?: number }
export const MOSTRAR_POR_PADRAO = 12
// G.29: plano, QA, revisão e o merge já dado são trabalho andando, como executando e spec. `aguardando-ok` sem pergunta
// (a Arquiteta refazendo o plano) e `recebida` seguem em "Registradas", como antes. A lista (`EM_EXECUCAO`) agora é de
// `compartilhado/tasks.ts`: a Principal usa a mesma, e as duas telas não podem discordar do que é "em execução".
const GRUPOS: Grupo[] = [
  { titulo: 'Esperam você', filtro: pede },
  { titulo: 'Em execução', filtro: (a) => a.local === 'atividades' && !pede(a) && EM_EXECUCAO.includes(a.estado) },
  { titulo: 'Registradas', filtro: (a) => a.local === 'atividades' && !pede(a) && !EM_EXECUCAO.includes(a.estado), compacto: true, mostrar: MOSTRAR_POR_PADRAO },
  { titulo: 'Concluídas', filtro: (a) => a.local === 'backlog', compacto: true, mostrar: MOSTRAR_POR_PADRAO }
]

/** Um grupo da Visão geral: cartões ou linhas, com o corte e o botão que abre o resto (o estado é por grupo e por projeto). */
function GrupoDeAtividades(p: { grupo: Grupo; itens: Resumo[]; agora: number; aoAbrir: (slug: string) => void }) {
  const { grupo, itens } = p
  const [todas, setTodas] = useState(false)
  const limite = grupo.mostrar ?? Infinity
  const visiveis = todas || itens.length <= limite ? itens : itens.slice(0, limite)
  const escondidas = itens.length - visiveis.length
  return (
    <section className={`grupo-projeto${grupo.compacto ? ' grupo-compacto' : ''}`} aria-label={grupo.titulo}>
      <h2 className="grupo-titulo">
        {grupo.titulo}
        <b>{itens.length}</b>
      </h2>
      <ul className={grupo.compacto ? 'fichas fichas-linhas' : 'fichas'}>
        {visiveis.map((a) => (
          <li key={a.slug}>{grupo.compacto ? <FichaCompacta a={a} agora={p.agora} aoAbrir={p.aoAbrir} /> : <Ficha a={a} agora={p.agora} aoAbrir={p.aoAbrir} />}</li>
        ))}
      </ul>
      {escondidas > 0 && (
        <button className="mostrar-mais" onClick={() => setTodas(true)}>
          mostrar as outras {escondidas}
        </button>
      )}
      {todas && itens.length > limite && (
        <button className="mostrar-mais" onClick={() => setTodas(false)}>
          mostrar só as {limite} primeiras
        </button>
      )}
    </section>
  )
}

export function Projeto(p: {
  apelido: string
  projetos: ResumoProjeto[] | null
  erroProjetos: string | null
  lista: Lista | null
  agora: number
  aoAbrir: (slug: string) => void
  aoNova: () => void
  aoConfig: () => void
  /** As gavetas Terminal e Banco são da mesa toda (App): aqui só os botões que as abrem, os mesmos da tela da atividade. */
  terminalAberto: boolean
  aoAbrirTerminal: () => void
  bancoAberto: boolean
  aoAbrirBanco: () => void
}) {
  const { apelido, lista, agora } = p
  // 21/11: a tela é em volta da task. Os hooks vêm antes de qualquer retorno antecipado.
  const { dados, erro: erroDasTasks, recarregar } = useTasksDoProjeto(apelido)
  // Vindo da Principal, a task a abrir. O estado inicial lê sem apagar; o efeito apaga, para o recado valer uma vez só.
  // O apelido vai junto: a tela do projeto fica montada ao trocar de projeto pela baia, e a task de A não pode abrir em B.
  const [pedido] = useState(() => ({ apelido, id: taskPedida(apelido) }))
  const abrirTask = pedido.apelido === apelido ? pedido.id : null
  useEffect(() => limparTaskPedida(), [])
  const registrado = p.projetos?.find((x) => x.apelido === apelido) ?? null
  const emCurso = (lista?.emCurso ?? []).filter((a) => a.apelido === apelido).sort((x, y) => Date.parse(y.criadaEm) - Date.parse(x.criadaEm))
  const concluidas = (lista?.backlog ?? []).filter((a) => a.apelido === apelido)
  const todas = [...emCurso, ...concluidas]
  const desconhecido = lista !== null && p.projetos !== null && !registrado && todas.length === 0

  if (desconhecido)
    return (
      <main className="trabalho">
        <div className="vazio">
          <strong>Não achei este projeto.</strong>Ele não está no registro de projetos e não tem atividade na VPS. Escolha outro na baia.
        </div>
      </main>
    )

  // As atividades que nenhuma task cita seguem aparecendo, com os mesmos quatro grupos e os mesmos componentes de antes. Sem
  // resposta das tasks (rota fora do ar, ou ainda carregando) todas contam como "sem task": o projeto continua funcionando como sempre.
  const citadas = dados ? new Set(dados.tasks.flatMap((t) => t.atividades)) : new Set<string>()
  const semTask = todas.filter((a) => !citadas.has(a.slug))
  const comTasks = (dados?.tasks.length ?? 0) > 0
  const grupos = semTask.length
    ? GRUPOS.map((grupo) => {
        const itens = semTask.filter(grupo.filtro)
        if (!itens.length) return null
        // A chave leva o projeto: trocar de projeto recomeça o "mostrar as outras" fechado.
        return <GrupoDeAtividades key={`${apelido}:${grupo.titulo}`} grupo={grupo} itens={itens} agora={agora} aoAbrir={p.aoAbrir} />
      })
    : null
  const atividadesSemTask = grupos ? (
    <section className="tasks-sem-task" aria-label={comTasks ? 'Atividades sem task' : undefined}>
      {comTasks && <h2 className="task-grupo-titulo">Atividades sem task<b>{semTask.length}</b></h2>}
      {grupos}
    </section>
  ) : null

  return (
    <main className="trabalho inicio pagina-projeto">
      <div className="inicio-corpo">
        {/* O cabeçalho (nome, linha da Arquiteta e do Azure, botões e a régua de filtros) mora em Tasks.tsx. A chave leva o projeto:
            filtro, task aberta e formulário recomeçam ao trocar de projeto. Os avisos abaixo continuam exatamente como eram. */}
        <AreaDasTasks
          key={apelido}
          abrirTask={abrirTask}
          apelido={apelido}
          nome={nomeDoProjeto(apelido)}
          registrado={registrado}
          dados={dados}
          erro={erroDasTasks}
          recarregar={recarregar}
          agora={agora}
          aoAbrir={p.aoAbrir}
          aoNova={p.aoNova}
          aoConfig={p.aoConfig}
          terminalAberto={p.terminalAberto}
          aoAbrirTerminal={p.aoAbrirTerminal}
          bancoAberto={p.bancoAberto}
          aoAbrirBanco={p.aoAbrirBanco}
          semAtividades={lista ? todas.length === 0 : null}
          atividadesSemTask={atividadesSemTask}
          avisos={
            <>
              {registrado?.notas && <p className="proj-notas">{registrado.notas}</p>}
              <AvisoFalha falhou={registrado?.falhou ?? null} apelido={apelido} />
              {registrado?.perguntaSolta && (
                <div className="pergunta-solta">
                  <p className="cfg-nota">A Arquiteta perguntou antes de abrir a atividade:</p>
                  <Pedido key={registrado.perguntaSolta.id} slug={apelido} pergunta={registrado.perguntaSolta} caminho={`/api/projetos/${apelido}/responder`} />
                </div>
              )}

              {registrado && (registrado.onboarding.falta || registrado.onboarding.naFila > 0) && (
                <p className={`aviso-onboarding${registrado.onboarding.bloqueio ? ' parado' : ''}`} role="status">
                  {registrado.onboarding.bloqueio
                    ? registrado.onboarding.bloqueio
                    : registrado.onboarding.naFila > 0
                      ? `${registrado.onboarding.naFila === 1 ? '1 pedido espera' : `${registrado.onboarding.naFila} pedidos esperam`} o onboarding terminar; ele sobe sozinho depois.`
                      : 'Este projeto ainda não tem a documentação (.IA). O primeiro pedido começa pelo onboarding, numa aba própria.'}
                </p>
              )}
            </>
          }
        />
      </div>
    </main>
  )
}

/** A aba "+": o pedido de uma atividade nova, já neste projeto. */
export function AbaNova(p: {
  apelido: string
  projetos: ResumoProjeto[] | null
  erroProjetos: string | null
  lista: Lista | null
  pedirNo: { apelido: string; vez: number } | null
  aoAbrir: (slug: string) => void
  aoMudar: () => void
  aoCancelar: () => void
}) {
  // 02/11 (pedido do Jean): a aba usa o espaço todo — a caixa do pedido cresce até o pé da tela — e tem Cancelar.
  return (
    <main className="trabalho inicio aba-nova">
      <div className="inicio-corpo">
        <NovaAtividade projetos={p.projetos} erro={p.erroProjetos} lista={p.lista} fixo={p.apelido} pedirNo={p.pedirNo} aoAbrir={p.aoAbrir} aoMudar={p.aoMudar} aoCancelar={p.aoCancelar} />
        <p className="vazio-baia proj-vazio">Quando a Arquiteta registrar a atividade, a aba dela abre sozinha.</p>
      </div>
    </main>
  )
}
