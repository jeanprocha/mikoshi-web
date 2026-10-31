// A barra de abas da workstation: Visão geral fixa à esquerda, a Configuração
// logo depois quando aberta (pelo atalho da Visão geral; fecha no ×), uma aba por
// atividade (a bolinha diz o estado, a mesma da página da atividade: amarela e
// pulsando quando espera você, verde e respirando quando a Arquiteta trabalha,
// vermelha no erro, cinza quando acabou ou só registrada) e o "+" no fim, que
// abre a aba de atividade nova. A sigla do projeto, à esquerda, leva à Visão
// geral dele. Como no navegador: × ou o botão do meio fecha a aba.

import { useEffect, useRef } from 'react'
import { decidirSinal } from '../../compartilhado/sinal.ts'
import { ESTADOS_ATIVOS, type Resumo, type ResumoProjeto } from '../../compartilhado/tipos.ts'
import type { Ativa } from './abas.ts'
import { COM_ARTIGO, ESTADO, projeto, sigla } from './formatos.ts'

/**
 * A cor da bolinha da aba: a mesma decisão da página da atividade (compartilhado/sinal.ts), lida do resumo da
 * lista. A pergunta aberta do resumo é a mesma que o detalhe entrega; sem ela, "aguardando-ok" não é espera.
 */
function sinalDaAba(a: Resumo, p: Pick<ResumoProjeto, 'arquiteta' | 'falhou'> | null) {
  // O backlog já fechou: o estado do arquivo pode ter ficado em `executando` numa atividade antiga.
  if (a.local === 'backlog') return decidirSinal({ estado: a.estado === 'cancelada' ? 'cancelada' : 'concluida', respondida: a.respondida, pergunta: null, falhou: null, temFase: false, rotuloDoEstado: ESTADO[a.estado] })
  return decidirSinal({ estado: a.estado, respondida: a.respondida, pergunta: a.perguntaAberta, falhou: p?.falhou ?? null, arquiteta: p?.arquiteta, temFase: a.fases.emCurso > 0, rotuloDoEstado: ESTADO[a.estado], agente: a.agente })
}

export function Abas(p: {
  apelido: string
  abas: Resumo[]
  ativa: Ativa
  registrado: boolean
  /** O projeto no registro: a sessão da Arquiteta e a falha dela entram na cor da bolinha. */
  projeto: Pick<ResumoProjeto, 'arquiteta' | 'falhou'> | null
  aoGeral: () => void
  /** 30/10: a aba Conversa, fixa ao lado da Visão geral (docs/CONVERSA-NA-WEB.md). `conversaViva`: a bolinha verde quando o processo está de pé; amarela quando espera você. */
  aoConversa: () => void
  conversa?: { viva: boolean | null; esperaVoce: boolean } | null
  config: boolean
  aoConfig: () => void
  aoFecharConfig: () => void
  aoAbrir: (slug: string) => void
  aoFechar: (a: Resumo) => void
  aoNova: () => void
}) {
  const barra = useRef<HTMLDivElement>(null)

  // A aba ativa sempre à vista, mesmo com a barra rolada.
  useEffect(() => {
    barra.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [p.ativa, p.abas.length])

  return (
    <nav className="abas" aria-label={`Abas da workstation ${projeto(p.apelido)}`}>
      <button className="ws" onClick={p.aoGeral} title={`Visão geral de ${projeto(p.apelido)}`} aria-label={`Visão geral de ${projeto(p.apelido)}`}>
        {sigla(p.apelido)}
      </button>
      <div className="abas-trilho" role="tablist" ref={barra}>
        <button role="tab" className="aba geral" aria-selected={p.ativa === 'geral'} onClick={p.aoGeral}>
          <span className="aba-titulo">Visão geral</span>
        </button>
        {p.registrado && (
          <button role="tab" className="aba geral aba-conversa" aria-selected={p.ativa === 'conversa'} onClick={p.aoConversa} data-cor={p.conversa?.esperaVoce ? 'amarela' : p.conversa?.viva ? 'verde' : undefined} title="A Conversa deste projeto: Claude Code na VPS, de qualquer dispositivo">
            {p.conversa && (p.conversa.esperaVoce || p.conversa.viva) && <span className="bolinha" role="img" aria-label={p.conversa.esperaVoce ? 'a Conversa espera você' : 'a Conversa está de pé'} />}
            <span className="aba-titulo">Conversa</span>
          </button>
        )}
        {(p.config || p.ativa === 'config') && (
          <div
            className="aba geral aba-config"
            role="tab"
            aria-selected={p.ativa === 'config'}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault()
                p.aoFecharConfig()
              }
            }}
          >
            <button className="aba-abrir" onClick={p.aoConfig}>
              <span className="aba-titulo">Configuração</span>
            </button>
            <button className="aba-fechar" onClick={p.aoFecharConfig} aria-label="Fechar a aba Configuração" title="Fechar a aba">
              ×
            </button>
          </div>
        )}
        {p.abas.map((a) => {
          const sinal = sinalDaAba(a, p.projeto)
          return (
            <div
              key={a.slug}
              className="aba"
              data-cor={sinal.cor}
              data-fechada={a.local === 'backlog' || undefined}
              role="tab"
              aria-selected={p.ativa === a.slug}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  p.aoFechar(a)
                }
              }}
            >
              <button className="aba-abrir" onClick={() => p.aoAbrir(a.slug)} title={`${a.titulo} · ${a.respondida ? 'Respondida' : a.local === 'backlog' ? (a.estado === 'cancelada' ? 'Cancelada' : 'Concluída') : ESTADO[a.estado]}${a.local === 'atividades' && ESTADOS_ATIVOS.includes(a.estado) ? ` · com ${COM_ARTIGO[a.agente]}` : ''}`}>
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
          <button role="tab" className="aba nova-aba" aria-selected={p.ativa === 'nova'} onClick={p.aoNova} aria-label="Nova atividade" title="Nova atividade neste projeto">
            +
          </button>
        )}
      </div>
    </nav>
  )
}
