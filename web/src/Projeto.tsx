// As duas abas fixas de uma workstation (um projeto).
//
// Visão geral: a ficha do projeto, as notas e todas as atividades dele
// agrupadas pelo que pedem do Jean; clicar numa atividade abre a aba dela.
// Nova atividade (o "+"): o pedido já neste projeto.

import type { Resumo, ResumoProjeto } from '../../compartilhado/tipos.ts'
import type { Lista } from './dados.ts'
import { Ficha, pede } from './Ficha.tsx'
import { projeto as nomeDoProjeto, sigla } from './formatos.ts'
import { AvisoFalha } from './AvisoFalha.tsx'
import { Pedido } from './Pedido.tsx'
import { ARQUITETA, NovaAtividade } from './NovaAtividade.tsx'

type Grupo = [string, (a: Resumo) => boolean]
// G.29: plano, QA, revisão e o merge já dado são trabalho andando, como executando e spec. `aguardando-ok` sem pergunta
// (a Arquiteta refazendo o plano) e `recebida` seguem em "Registradas", como antes.
const EM_EXECUCAO: readonly string[] = ['executando', 'spec', 'plano', 'qa', 'revisao', 'aguardando-merge']
const GRUPOS: Grupo[] = [
  ['Esperam você', pede],
  ['Em execução', (a) => a.local === 'atividades' && !pede(a) && EM_EXECUCAO.includes(a.estado)],
  ['Registradas', (a) => a.local === 'atividades' && !pede(a) && !EM_EXECUCAO.includes(a.estado)],
  ['Concluídas', (a) => a.local === 'backlog']
]

export function Projeto(p: {
  apelido: string
  projetos: ResumoProjeto[] | null
  erroProjetos: string | null
  lista: Lista | null
  agora: number
  aoAbrir: (slug: string) => void
  aoNova: () => void
  aoConfig: () => void
}) {
  const { apelido, lista, agora } = p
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

  return (
    <main className="trabalho inicio pagina-projeto">
      <header className="cab">
        <div className="ficha-grande" data-estado={registrado?.arquiteta === 'trabalhando' ? 'executando' : 'concluida'} data-arquiteta={registrado?.arquiteta}>
          <div className="ind">
            {sigla(apelido)}
            <small>projeto</small>
          </div>
          <div>
            <h1>{nomeDoProjeto(apelido)}</h1>
            <div className="sub">{registrado?.pasta ?? 'fora do registro de projetos'}</div>
          </div>
          <div className="campo">
            <span>Em curso</span>
            <b>{lista ? emCurso.length : '—'}</b>
          </div>
          <div className="campo">
            <span>Concluídas</span>
            <b>{lista ? concluidas.length : '—'}</b>
          </div>
          <div className="campo">
            <span>Arquiteta</span>
            <b className="arq-estado">{registrado ? ARQUITETA[registrado.arquiteta] : '—'}</b>
          </div>
        </div>
      </header>

      <div className="inicio-corpo">
        {registrado?.notas && <p className="proj-notas">{registrado.notas}</p>}
        <AvisoFalha falhou={registrado?.falhou ?? null} />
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

        {registrado && (
          <div className="proj-acoes">
            <button className="ir-nova" onClick={p.aoNova}>
              <span className="mais" aria-hidden="true">+</span>
              <span>
                <strong>Nova atividade</strong>
                <small>abre uma aba com o pedido para a Arquiteta, já neste projeto</small>
              </span>
            </button>
            <button className="ir-nova ir-config" onClick={p.aoConfig}>
              <span className="mais" aria-hidden="true">
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4">
                  <path d="M3 5h14M3 10h14M3 15h14" />
                  <rect x="11" y="3" width="3" height="4" fill="currentColor" />
                  <rect x="5" y="8" width="3" height="4" fill="currentColor" />
                  <rect x="12" y="13" width="3" height="4" fill="currentColor" />
                </svg>
              </span>
              <span>
                <strong>Configuração</strong>
                <small>{registrado.onboarding.falta ? 'git, integrações, VPN, banco · falta a .IA' : 'git, integrações, VPN, banco e variáveis'}</small>
              </span>
            </button>
          </div>
        )}

        {!lista ? (
          <p className="vazio-baia proj-vazio">Carregando as atividades…</p>
        ) : todas.length === 0 ? (
          <p className="vazio-baia proj-vazio">Nenhuma atividade neste projeto ainda. A primeira começa pelo botão acima.</p>
        ) : (
          GRUPOS.map(([titulo, filtro]) => {
            const itens = todas.filter(filtro)
            if (!itens.length) return null
            return (
              <section className="grupo-projeto" key={titulo} aria-label={titulo}>
                <h2 className="grupo-titulo">
                  {titulo}
                  <b>{itens.length}</b>
                </h2>
                <ul className="fichas">
                  {itens.map((a) => (
                    <li key={a.slug}>
                      <Ficha a={a} agora={agora} aoAbrir={p.aoAbrir} />
                    </li>
                  ))}
                </ul>
              </section>
            )
          })
        )}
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
}) {
  return (
    <main className="trabalho inicio aba-nova">
      <div className="inicio-corpo">
        <NovaAtividade projetos={p.projetos} erro={p.erroProjetos} lista={p.lista} fixo={p.apelido} pedirNo={p.pedirNo} aoAbrir={p.aoAbrir} aoMudar={p.aoMudar} />
        <p className="vazio-baia proj-vazio">Quando a Arquiteta registrar a atividade, a aba dela abre sozinha.</p>
      </div>
    </main>
  )
}
