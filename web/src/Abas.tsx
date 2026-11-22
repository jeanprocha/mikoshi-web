// A barra de abas da workstation: Visão geral fixa à esquerda, a Configuração
// logo depois quando aberta (pelo atalho da Visão geral; fecha no ×), uma aba por
// atividade (a bolinha diz o estado, a mesma da página da atividade: amarela e
// pulsando quando espera você, verde e respirando quando a Arquiteta trabalha,
// vermelha no erro, cinza quando acabou ou só registrada) e o "+" no fim, que
// abre a aba de atividade nova. A sigla do projeto, à esquerda, leva à Visão
// geral dele. Como no navegador: × ou o botão do meio fecha a aba.

import { type MouseEvent, useEffect, useRef } from 'react'
import { ROTULO_ENCERRADA } from '../../compartilhado/dispensa.ts'
import { decidirSinal } from '../../compartilhado/sinal.ts'
import { ESTADOS_ATIVOS, type Resumo, type ResumoProjeto } from '../../compartilhado/tipos.ts'
import { sinalDaTask } from '../../compartilhado/tasks.ts'
import { type AbaDeTask, type Ativa, ativaDaTask } from './abas.ts'
import { ARQUITETA } from './NovaAtividade.tsx'
import { COM_ARTIGO, ESTADO, projeto, sigla } from './formatos.ts'

/**
 * A cor da bolinha da aba: a mesma decisão da página da atividade (compartilhado/sinal.ts), lida do resumo da
 * lista. A pergunta aberta do resumo é a mesma que o detalhe entrega; sem ela, "aguardando-ok" não é espera.
 */
function sinalDaAba(a: Resumo, p: Pick<ResumoProjeto, 'arquiteta' | 'falhou'> | null) {
  // O backlog já fechou: o estado do arquivo pode ter ficado em `executando` numa atividade antiga.
  if (a.local === 'backlog') return decidirSinal({ estado: a.estado === 'cancelada' ? 'cancelada' : 'concluida', respondida: a.respondida, encerradaSemCodigo: a.encerradaSemCodigo, pergunta: null, falhou: null, temFase: false, rotuloDoEstado: ESTADO[a.estado] })
  return decidirSinal({ estado: a.estado, respondida: a.respondida, encerradaSemCodigo: a.encerradaSemCodigo, pergunta: a.perguntaAberta, falhou: p?.falhou ?? null, arquiteta: p?.arquiteta, temFase: a.fases.emCurso > 0, rotuloDoEstado: ESTADO[a.estado], agente: a.agente })
}

/**
 * O botão do meio fecha a aba, como no navegador. O que faz funcionar é cancelar o `mousedown`: onde o navegador tem a rolagem
 * automática do botão do meio (Chrome e Edge no Windows, por padrão), o clique sobre a barra entra nesse modo e o `auxclick` nunca
 * chega. Medido em 21/11 no Chromium: sem a rolagem a aba fechava; com ela só chegavam `mousedown` e `mouseup`, e a aba ficava.
 */
const fechaNoMeio = (fechar: () => void) => ({
  onMouseDown: (e: MouseEvent) => {
    if (e.button === 1) e.preventDefault()
  },
  onAuxClick: (e: MouseEvent) => {
    if (e.button !== 1) return
    e.preventDefault()
    fechar()
  }
})

export function Abas(p: {
  apelido: string
  abas: Resumo[]
  ativa: Ativa
  registrado: boolean
  /** O projeto no registro: a sessão da Arquiteta e a falha dela entram na cor da bolinha. */
  projeto: Pick<ResumoProjeto, 'arquiteta' | 'falhou'> | null
  aoGeral: () => void
  config: boolean
  aoConfig: () => void
  aoFecharConfig: () => void
  aoAbrir: (slug: string) => void
  aoFechar: (a: Resumo) => void
  /** 21/11: as abas das tasks abertas, antes das atividades (a task é a unidade de trabalho; a atividade, o que a executa). */
  tasks: AbaDeTask[]
  aoAbrirTask: (id: string) => void
  aoFecharTask: (id: string) => void
  aoNova: () => void
}) {
  const barra = useRef<HTMLDivElement>(null)

  // A aba ativa sempre à vista, mesmo com a barra rolada.
  useEffect(() => {
    barra.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [p.ativa, p.abas.length])

  return (
    <nav className="abas" aria-label={`Abas da workstation ${projeto(p.apelido)}`}>
      {/* 21/11: a página do projeto passou a ser a lista de tasks; a aba fixa leva o nome do que ela mostra. */}
      <button className="ws" onClick={p.aoGeral} title={`Tasks de ${projeto(p.apelido)}`} aria-label={`${sigla(p.apelido)}: tasks de ${projeto(p.apelido)}`}>
        {sigla(p.apelido)}
      </button>
      {/* 04/11 (axe): as abas navegam entre telas, e cada uma tem o × ao lado do botão: é navegação com aria-current, não tablist. */}
      <div className="abas-trilho" ref={barra}>
        <button className="aba geral" aria-current={p.ativa === 'geral' ? 'page' : undefined} onClick={p.aoGeral}>
          <span className="aba-titulo">Tasks</span>
        </button>
        {(p.config || p.ativa === 'config') && (
          <div
            className="aba geral aba-config"
            data-atual={p.ativa === 'config' || undefined}
            {...fechaNoMeio(p.aoFecharConfig)}
          >
            <button className="aba-abrir" aria-current={p.ativa === 'config' ? 'page' : undefined} onClick={p.aoConfig}>
              <span className="aba-titulo">Configuração</span>
            </button>
            <button className="aba-fechar" onClick={p.aoFecharConfig} aria-label="Fechar a aba Configuração" title="Fechar a aba">
              ×
            </button>
          </div>
        )}
        {p.tasks.map(({ id, task }) => {
          const sinal = task ? sinalDaTask(task.status) : { cor: 'neutro' as const, rotulo: 'carregando' }
          const titulo = `${id}${task ? ` · ${task.titulo}` : ''}`
          const atual = p.ativa === ativaDaTask(id)
          return (
            <div key={`task:${id}`} className="aba aba-task" data-tipo="task" data-cor={sinal.cor} data-atual={atual || undefined} {...fechaNoMeio(() => p.aoFecharTask(id))}>
              <button className="aba-abrir" aria-current={atual ? 'page' : undefined} onClick={() => p.aoAbrirTask(id)} title={`Task ${titulo} · ${sinal.rotulo}`}>
                <span className="bolinha" role="img" aria-label={sinal.rotulo} />
                <span className="aba-titulo">{titulo}</span>
              </button>
              <button className="aba-fechar" onClick={() => p.aoFecharTask(id)} aria-label={`Fechar a aba da task ${titulo}`} title="Fechar a aba">
                ×
              </button>
            </div>
          )
        })}
        {p.abas.map((a) => {
          const sinal = sinalDaAba(a, p.projeto)
          return (
            <div
              key={a.slug}
              className="aba"
              data-cor={sinal.cor}
              data-fechada={a.local === 'backlog' || undefined}
              data-atual={p.ativa === a.slug || undefined}
              {...fechaNoMeio(() => p.aoFechar(a))}
            >
              <button className="aba-abrir" aria-current={p.ativa === a.slug ? 'page' : undefined} onClick={() => p.aoAbrir(a.slug)} title={`${a.titulo} · ${a.respondida ? 'Respondida' : a.encerradaSemCodigo ? ROTULO_ENCERRADA : a.local === 'backlog' ? (a.estado === 'cancelada' ? 'Cancelada' : 'Concluída') : ESTADO[a.estado]}${a.local === 'atividades' && ESTADOS_ATIVOS.includes(a.estado) ? ` · com ${COM_ARTIGO[a.agente]}` : ''}`}>
                <span className="bolinha" role="img" aria-label={sinal.rotulo} />
                <span className="aba-titulo">{a.titulo}</span>
              </button>
              <button className="aba-fechar" onClick={() => p.aoFechar(a)} aria-label={`Fechar a aba ${a.titulo}`} title="Fechar a aba">
                ×
              </button>
            </div>
          )
        })}
        {p.registrado && (
          <button className="aba nova-aba" aria-current={p.ativa === 'nova' ? 'page' : undefined} onClick={p.aoNova} aria-label="Iniciar uma task" title="Iniciar uma task neste projeto">
            +
          </button>
        )}
      </div>
      {/* 22/11 (pedido do Jean): o status da Arquiteta saiu do cabeçalho do projeto e virou só uma bolinha no fim da linha das abas, à
          direita; o texto curto aparece ao passar o mouse. A palavra segue no `aria-label`, para quem não vê a cor. */}
      {p.projeto && <BolinhaDaArquiteta projeto={p.projeto} />}
    </nav>
  )
}

/** A cor é a do estado dela: verde trabalhando, amarela esperando você, vermelha quando a sessão parou com erro, neutra livre. */
function BolinhaDaArquiteta({ projeto }: { projeto: Pick<ResumoProjeto, 'arquiteta' | 'falhou'> }) {
  const cor = projeto.falhou ? 'vermelho' : projeto.arquiteta === 'trabalhando' ? 'verde' : projeto.arquiteta === 'espera-voce' ? 'amarelo' : 'neutro'
  const texto = projeto.falhou ? 'Arquiteta: parou com erro (o aviso está na Visão geral do projeto)' : `Arquiteta: ${ARQUITETA[projeto.arquiteta].toLowerCase()}`
  return (
    <span className="abas-arquiteta" data-cor={cor} role="img" aria-label={texto} title={texto}>
      <i className="bolinha" aria-hidden="true" />
    </span>
  )
}
