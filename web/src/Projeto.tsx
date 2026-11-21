// As duas abas fixas de uma workstation (um projeto).
//
// Visão geral: a ficha do projeto, as notas e todas as atividades dele
// agrupadas pelo que pedem do Jean; clicar numa atividade abre a aba dela.
// Nova atividade (o "+"): o pedido já neste projeto.

import { useState } from 'react'
import type { Resumo, ResumoProjeto } from '../../compartilhado/tipos.ts'
import type { Lista } from './dados.ts'
import { Ficha, FichaCompacta, pede } from './Ficha.tsx'
import { projeto as nomeDoProjeto } from './formatos.ts'
import { AvisoFalha } from './AvisoFalha.tsx'
import { BotaoVpn } from './BotaoVpn.tsx'
import { Pedido } from './Pedido.tsx'
import { ARQUITETA, NovaAtividade } from './NovaAtividade.tsx'

// 30/10 (pedido do Jean): "Esperam você" e "Em execução" são cartões; "Registradas" e "Concluídas" são linhas compactas,
// e só as primeiras aparecem — na REIN eram 30 e 89 cartões, e a Visão geral virou uma parede. `compacto` é a linha;
// `mostrar` é quantas saem antes do botão "mostrar as outras N".
type Grupo = { titulo: string; filtro: (a: Resumo) => boolean; compacto?: boolean; mostrar?: number }
export const MOSTRAR_POR_PADRAO = 12
// G.29: plano, QA, revisão e o merge já dado são trabalho andando, como executando e spec. `aguardando-ok` sem pergunta
// (a Arquiteta refazendo o plano) e `recebida` seguem em "Registradas", como antes.
const EM_EXECUCAO: readonly string[] = ['executando', 'spec', 'plano', 'qa', 'revisao', 'aguardando-merge']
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
      <div className="inicio-corpo">
        {/* A ficha do projeto é uma linha só: o nome e a régua de números à direita (em curso, esperam você, concluídas,
            Arquiteta). 02/11 (pedido do Jean): só o nome — sem a sigla e sem a pasta — e DENTRO do corpo, com a mesma largura dos
            botões e das listas embaixo (antes o cabeçalho tinha margem própria e não alinhava). */}
        <header className="cab">
          <div className="ficha-grande ficha-projeto" data-estado={registrado?.arquiteta === 'trabalhando' ? 'executando' : 'concluida'} data-arquiteta={registrado?.arquiteta}>
            <div className="titulo">
              <h1>{nomeDoProjeto(apelido)}</h1>
              {/* 21/11 (pedido do Jean): Terminal, Banco e VPN aqui também, para usar o projeto sem abrir uma atividade. São os
                  mesmos botões da tela da atividade (mesmas classes: o foco volta para eles quando a gaveta fecha). */}
              <div className="cab-acoes proj-acoes">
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
            </div>
            <div className="kpis">
              <div className="campo">
                <span>Em curso</span>
                <b>{lista ? emCurso.length : '—'}</b>
              </div>
              <div className="campo" data-pede={lista ? emCurso.some(pede) : undefined}>
                <span>Esperam você</span>
                <b>{lista ? emCurso.filter(pede).length : '—'}</b>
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
          </div>
        </header>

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
          GRUPOS.map((grupo) => {
            const itens = todas.filter(grupo.filtro)
            if (!itens.length) return null
            // A chave leva o projeto: trocar de projeto recomeça o "mostrar as outras" fechado.
            return <GrupoDeAtividades key={`${apelido}:${grupo.titulo}`} grupo={grupo} itens={itens} agora={agora} aoAbrir={p.aoAbrir} />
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
