// As duas abas fixas de uma workstation (um projeto).
//
// Visão geral: o cabeçalho do projeto e a lista por categoria (Tasks.tsx), com as tasks e as atividades que nenhuma task cita.
// Iniciar uma task (o "+"): o pedido já neste projeto, que vai direto para a PO e a Arquiteta.

import type { Resumo, ResumoProjeto, TaskDaTela, TasksDoProjeto } from '../../compartilhado/tipos.ts'
import type { Lista } from './dados.ts'
import { pede } from './Ficha.tsx'
import { projeto as nomeDoProjeto } from './formatos.ts'
import { AvisoFalha } from './AvisoFalha.tsx'
import { Pedido } from './Pedido.tsx'
import { NovaAtividade } from './NovaAtividade.tsx'
import { AreaDasTasks, type AtividadesPorCategoria } from './Tasks.tsx'
import { EM_EXECUCAO } from '../../compartilhado/tasks.ts'

// 22/11 (pedido do Jean): task, atividade e tarefa são a mesma coisa. A atividade que nenhuma task cita entra na categoria da
// situação dela, ao lado das tasks (antes era um bloco à parte, "Atividades sem task"). G.29: plano, QA, revisão e o merge já dado são
// trabalho andando, como executando e spec (`EM_EXECUCAO`, a mesma lista da Principal); `aguardando-ok` sem pergunta (a Arquiteta
// refazendo o plano) e `recebida` seguem com as registradas, como antes.
function porCategoria(semTask: Resumo[]): AtividadesPorCategoria {
  const viva = (a: Resumo) => a.local === 'atividades'
  return {
    esperam: semTask.filter(pede),
    executando: semTask.filter((a) => viva(a) && !pede(a) && EM_EXECUCAO.includes(a.estado)),
    abertas: [],
    registradas: semTask.filter((a) => viva(a) && !pede(a) && !EM_EXECUCAO.includes(a.estado)),
    concluidas: semTask.filter((a) => a.local === 'backlog')
  }
}

export function Projeto(p: {
  apelido: string
  projetos: ResumoProjeto[] | null
  erroProjetos: string | null
  lista: Lista | null
  agora: number
  aoAbrir: (slug: string) => void
  /** Clicar numa task da lista: a aba da atividade ligada ou a da task (`destinoDaTask`). */
  aoTask: (t: TaskDaTela) => void
  aoTaskPorId: (id: string) => void
  /** As tasks do projeto: o App as lê (a barra de abas também precisa delas) e as entrega por aqui. */
  tasks: { dados: TasksDoProjeto | null; erro: string | null; recarregar: () => void }
  aoNova: () => void
  aoConfig: () => void
  /** As gavetas Terminal e Banco são da mesa toda (App): aqui só os botões que as abrem, os mesmos da tela da atividade. */
  terminalAberto: boolean
  aoAbrirTerminal: () => void
  bancoAberto: boolean
  aoAbrirBanco: () => void
}) {
  const { apelido, lista, agora } = p
  // 21/11: a tela é em volta da task. As tasks vêm do App (a barra de abas usa as mesmas).
  const { dados, erro: erroDasTasks, recarregar } = p.tasks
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

  // As atividades que nenhuma task cita. Sem resposta das tasks (rota fora do ar, ou ainda carregando) todas contam como "sem task":
  // o projeto continua funcionando como sempre.
  const citadas = dados ? new Set(dados.tasks.flatMap((t) => t.atividades)) : new Set<string>()
  const atividades = porCategoria(todas.filter((a) => !citadas.has(a.slug)))

  return (
    <main className="trabalho inicio pagina-projeto">
      <div className="inicio-corpo">
        {/* O cabeçalho (nome, linha da Arquiteta e do Azure, botões e a régua de filtros) mora em Tasks.tsx. A chave leva o projeto:
            filtro, task aberta e formulário recomeçam ao trocar de projeto. Os avisos abaixo continuam exatamente como eram. */}
        <AreaDasTasks
          key={apelido}
          apelido={apelido}
          nome={nomeDoProjeto(apelido)}
          registrado={registrado}
          dados={dados}
          erro={erroDasTasks}
          recarregar={recarregar}
          agora={agora}
          aoTask={p.aoTask}
          aoTaskPorId={p.aoTaskPorId}
          aoAtividade={p.aoAbrir}
          aoNova={p.aoNova}
          aoConfig={p.aoConfig}
          terminalAberto={p.terminalAberto}
          aoAbrirTerminal={p.aoAbrirTerminal}
          bancoAberto={p.bancoAberto}
          aoAbrirBanco={p.aoAbrirBanco}
          semAtividades={lista ? todas.length === 0 : null}
          atividades={atividades}
          avisos={
            <>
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

/** A aba "+": o pedido de uma task que começa agora, já neste projeto. */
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
        <p className="vazio-baia proj-vazio">Quando a Arquiteta registrar a task, a aba dela abre sozinha.</p>
      </div>
    </main>
  )
}
