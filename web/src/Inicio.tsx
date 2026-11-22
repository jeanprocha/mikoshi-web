// A home (a Principal): as tasks de todos os projetos (o que espera você, o que roda, o que está pronto, o que chegou do Azure),
// o pedido de uma atividade nova (escolhendo o projeto) e um cartão por projeto. O nome do projeto abre a página dele.

import { useMemo, useState } from 'react'
import type { ResumoProjeto, TaskDaTela } from '../../compartilhado/tipos.ts'
import { ROTULO_ENCERRADA } from '../../compartilhado/dispensa.ts'
import { type ItemDaPrincipal, secoesDaPrincipal } from '../../compartilhado/tasks.ts'
import { type Lista, useTasks } from './dados.ts'
import { Ficha, pede } from './Ficha.tsx'
import { ESTADO, projeto, relativo, sigla } from './formatos.ts'
import { ARQUITETA, NovaAtividade } from './NovaAtividade.tsx'
import { BlocoDeTask, type Filtro, REGUA, ReguaDeTasks } from './Tasks.tsx'

/** Quantas "Prontas para entregar" aparecem antes do "Ver as N": a seção é uma lista curta de olhar, não uma parede. */
const PRONTAS_ANTES_DO_VER_MAIS = 4
/** "09:12": a hora em que a task chegou (a seção é de hoje, então a data não precisa). */
function hora(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function Inicio(p: {
  projetos: ResumoProjeto[] | null
  erro: string | null
  lista: Lista | null
  agora: number
  pedirNo: { apelido: string; vez: number } | null
  aoAbrir: (slug: string) => void
  /** Clicar numa task: a aba da atividade ligada ou a da task (`destinoDaTask`), no projeto dela. */
  aoTask: (t: TaskDaTela) => void
  aoProjeto: (apelido: string) => void
  aoNovaNo: (apelido: string) => void
  aoMudar: () => void
}) {
  const { projetos, lista, agora } = p
  const { dados: porProjeto, erro: erroDasTasks } = useTasks()
  const [filtro, setFiltro] = useState<Filtro | null>(null)
  const [verTodasAsProntas, setVerTodasAsProntas] = useState(false)
  const secoes = useMemo(() => secoesDaPrincipal(porProjeto ?? [], lista, agora), [porProjeto, lista, agora])
  const carregada = porProjeto !== null && lista !== null
  // 30/10 (pedido do Jean): quem pede você vem primeiro, depois quem trabalha, depois quem está livre; dentro de cada
  // grupo, o projeto mais recente antes. Antes a lista seguia a ordem do registro.
  const ORDEM: Record<string, number> = { 'espera-voce': 0, trabalhando: 1 }
  const ordenados = [...(projetos ?? [])].sort((a, b) => (ORDEM[a.arquiteta] ?? 2) - (ORDEM[b.arquiteta] ?? 2) || Date.parse(b.ultimaEm ?? '') - Date.parse(a.ultimaEm ?? '') || 0)
  const esperamNo = (apelido: string) => lista?.emCurso.filter((a) => a.apelido === apelido && pede(a)).length ?? 0

  // Cada seção some com zero. Com um filtro da régua ligado, só a seção dele fica (as outras voltam quando ele sai).
  const mostra = (f: Filtro) => filtro === null || filtro === f
  const nProjetos = porProjeto?.length ?? projetos?.length ?? null
  const frase = `O que espera você, o que está rodando e o que está pronto para entregar, ${nProjetos === 1 ? 'no projeto' : nProjetos === null ? 'nos projetos' : `nos ${nProjetos} projetos`}.`
  const vazias = carregada && secoes.esperam.length === 0 && secoes.executando.length === 0 && secoes.prontas.length === 0 && secoes.azureHoje.length === 0
  const prontasVisiveis = verTodasAsProntas || filtro === 'abertas' ? secoes.prontas : secoes.prontas.slice(0, PRONTAS_ANTES_DO_VER_MAIS)
  // A linha da task nova depende da PO do projeto DELA ("na fila da PO", "a PO está escrevendo a SPEC"): sem isso a Principal dizia
  // "sem SPEC" de uma task que a PO já tinha pegado.
  const poDe = (apelido: string) => porProjeto?.find((x) => x.apelido === apelido)?.po
  const task = (t: TaskDaTela, extra: { numero?: string } = {}) => (
    <BlocoDeTask task={t} agora={agora} aoAbrir={p.aoTask} sigla={sigla(t.apelido)} po={poDe(t.apelido)} {...extra} />
  )
  const item = (x: ItemDaPrincipal) => (
    <div key={x.tipo === 'task' ? `t:${x.task.apelido}:${x.task.id}` : `a:${x.atividade.slug}`}>{x.tipo === 'task' ? task(x.task) : <Ficha a={x.atividade} agora={agora} aoAbrir={p.aoAbrir} />}</div>
  )
  const titulo = (rotulo: string, n: number) => (
    <h2 className="task-grupo-titulo">
      {rotulo}
      <b>{n}</b>
    </h2>
  )

  return (
    <main className="trabalho inicio pagina-inicio">
      {/* 21/11: a home é a Principal, em volta da task. O cabeçalho é o do projeto (o mesmo `tasks-cab` e a mesma régua), somando todos os projetos. */}
      <div className="inicio-corpo">
        <header className="tasks-cab">
          <div className="tasks-cab-topo">
            <h1>Todas as tasks</h1>
            <p className="tasks-cab-linha">{frase}</p>
          </div>
          {/* Registradas e concluídas aqui são só número: a Principal não tem lista delas (ficam no projeto), então não viram botão. */}
          <ReguaDeTasks<Filtro>
            itens={REGUA.map((r) => ({ ...r, n: secoes.totais[r.filtro], soNumero: r.filtro === 'pendencias' || r.filtro === 'finalizadas' }))}
            carregada={carregada}
            filtro={filtro}
            aoFiltrar={(f) => setFiltro((x) => (x === f ? null : f))}
          />
        </header>

        {erroDasTasks && porProjeto === null && <p className="task-quieto">Não consegui ler as tasks agora ({erroDasTasks}). As atividades seguem à vista; tento de novo em instantes.</p>}
        {filtro && (
          <p className="task-filtro task-quieto">
            Filtro: {REGUA.find((r) => r.filtro === filtro)?.rotulo.toLowerCase()}.{' '}
            <button type="button" className="task-link" onClick={() => setFiltro(null)}>
              Limpar o filtro
            </button>
          </p>
        )}
        {filtro && carregada && ((filtro === 'esperam' && !secoes.esperam.length) || (filtro === 'executando' && !secoes.executando.length) || (filtro === 'abertas' && !secoes.prontas.length) || (filtro === 'novas' && !secoes.novas.length)) && (
          <p className="vazio-baia proj-vazio">Nenhuma task com esse status.</p>
        )}

        {mostra('esperam') && secoes.esperam.length > 0 && (
          <section aria-label="Esperam você">
            {titulo('Esperam você', secoes.esperam.length)}
            <div className="task-arvore">{secoes.esperam.map(item)}</div>
          </section>
        )}
        {mostra('executando') && secoes.executando.length > 0 && (
          <section aria-label="Executando">
            {titulo('Executando', secoes.executando.length)}
            <div className="task-arvore">{secoes.executando.map(item)}</div>
          </section>
        )}
        {mostra('abertas') && secoes.prontas.length > 0 && (
          <section aria-label="Prontas para entregar">
            {titulo('Prontas para entregar', secoes.prontas.length)}
            <div className="tasks-prontas">
              {prontasVisiveis.map((t) => (
                <button key={`${t.apelido}:${t.id}`} type="button" className="task-pronta" onClick={() => p.aoTask(t)}>
                  <span className="task-pronta-sigla">{sigla(t.apelido)}</span>
                  <span className="task-pronta-id">{t.id}</span>
                  <span className="task-pronta-titulo">{t.titulo}</span>
                  <span className="task-pronta-quando">{t.spec?.em ? `SPEC ${relativo(t.spec.em, agora)}` : 'SPEC pronta'}</span>
                </button>
              ))}
              {filtro !== 'abertas' && secoes.prontas.length > PRONTAS_ANTES_DO_VER_MAIS && (
                <button type="button" className="tasks-ver-mais" aria-expanded={verTodasAsProntas} onClick={() => setVerTodasAsProntas((v) => !v)}>
                  {verTodasAsProntas ? `Mostrar só as ${PRONTAS_ANTES_DO_VER_MAIS} primeiras` : `Ver as ${secoes.prontas.length}`}
                  <svg aria-hidden="true" width="6" height="9" viewBox="0 0 6 9" fill="none" stroke="currentColor" strokeWidth="1.4" style={verTodasAsProntas ? { transform: 'rotate(90deg)' } : undefined}>
                    <path d="M1 1l3.5 3.5L1 8" />
                  </svg>
                </button>
              )}
            </div>
          </section>
        )}
        {filtro === 'novas' && secoes.novas.length > 0 && (
          <section aria-label="Novas">
            {titulo('Novas', secoes.novas.length)}
            <div className="task-arvore">{secoes.novas.map((t) => <div key={`${t.apelido}:${t.id}`}>{task(t)}</div>)}</div>
          </section>
        )}
        {filtro === null && secoes.azureHoje.length > 0 && (
          <section aria-label="Chegaram do Azure hoje">
            {titulo('Chegaram do Azure hoje', secoes.azureHoje.length)}
            <div className="task-arvore">{secoes.azureHoje.map((t) => <div key={`${t.apelido}:${t.id}`}>{task(t, { numero: `chegou ${hora(t.criadaEm)}` })}</div>)}</div>
          </section>
        )}
        {filtro === null && vazias && <p className="vazio-baia proj-vazio">Nada espera você e nada está rodando.</p>}

        <NovaAtividade projetos={projetos} erro={p.erro} lista={lista} pedirNo={p.pedirNo} aoAbrir={p.aoAbrir} aoMudar={p.aoMudar} />

        {projetos && projetos.length > 0 && (
          <section className="projetos" aria-label="Projetos">
            <h2 className="grupo-titulo">
              Projetos<b>{projetos.length}</b>
            </h2>
            <ul>
              {ordenados.map((x) => {
                const pedem = esperamNo(x.apelido)
                return (
                  <li key={x.apelido}>
                    {/* O cartão do projeto (30/10): cabeçalho que abre o projeto, a régua de três números, as notas em duas
                        linhas, as três atividades recentes e uma ação só — "Abrir projeto" era o mesmo clique do nome. */}
                    <article className="projeto" data-arquiteta={x.arquiteta}>
                      <header>
                        <span className="ind">{sigla(x.apelido)}</span>
                        <button className="nome" onClick={() => p.aoProjeto(x.apelido)} title={`Abrir o projeto ${projeto(x.apelido)}`}>
                          <strong>{projeto(x.apelido)}</strong>
                          <code>{x.pasta}</code>
                        </button>
                        <span className="estado-arq">{ARQUITETA[x.arquiteta]}</span>
                      </header>
                      <div className="kpis">
                        <div className="kpi">
                          <span>Em curso</span>
                          <b>{x.emCurso}</b>
                        </div>
                        <div className="kpi" data-pede={pedem > 0}>
                          <span>Esperam você</span>
                          <b>{lista ? pedem : '—'}</b>
                        </div>
                        <div className="kpi">
                          <span>Concluídas</span>
                          <b>{x.concluidas}</b>
                        </div>
                        <div className="kpi ultima">
                          <span>Última há</span>
                          {/* "há 47 dias" cortava em "há 47 di…" na célula: o "há" vai para o rótulo. */}
                          <b>{x.ultimaEm ? relativo(x.ultimaEm, agora).replace(/^há /, '') : '—'}</b>
                        </div>
                      </div>
                      {x.notas && <p className="notas">{x.notas}</p>}
                      {x.recentes.length > 0 && (
                        <ul className="recentes">
                          {x.recentes.map((a) => (
                            <li key={a.slug}>
                              <button onClick={() => p.aoAbrir(a.slug)}>
                                <span>{a.titulo}</span>
                                <small>{a.respondida ? 'Respondida' : a.encerradaSemCodigo ? ROTULO_ENCERRADA : a.local === 'backlog' ? 'Concluída' : ESTADO[a.estado]}</small>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="acoes-projeto">
                        <button className="botao" onClick={() => p.aoNovaNo(x.apelido)}>
                          Iniciar uma task aqui
                        </button>
                        <button className="link abrir-projeto" onClick={() => p.aoProjeto(x.apelido)}>
                          todas as atividades →
                        </button>
                      </div>
                    </article>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </div>
    </main>
  )
}
