// O bloco Documentação da aba Configuração: a .IA do projeto e a de cada
// repositório (prontas ou faltando), os pedidos esperando o onboarding, e o
// botão de refazer o onboarding.

import { useState } from 'react'
import type { EstadoOnboarding } from '../../compartilhado/tipos.ts'
import { escrever } from './dados.ts'
import { relativo } from './formatos.ts'

export function ConfigOnboarding({ apelido, onb, agora, aoMudar }: { apelido: string; onb: EstadoOnboarding; agora: number; aoMudar: () => void }) {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  async function acao(nome: 'refazer' | 'limpar-fila') {
    setOcupado(true)
    setErro(null)
    setAviso(null)
    const r = await escrever(`/api/projetos/${apelido}/onboarding`, { acao: nome })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    setAviso(nome === 'refazer' ? 'Onboarding entregue à Arquiteta. Ele aparece como uma aba nesta workstation.' : 'Fila limpa.')
    aoMudar()
  }

  if (!onb.aplica)
    return (
      <section className="cfg-bloco" aria-label="Documentação">
        <div className="rotulo">Documentação</div>
        <div className="corpo">
          <p className="cfg-linha">O onboarding automático vale para projeto criado pela tela. Neste, a documentação (.IA) segue como está.</p>
        </div>
      </section>
    )

  const linha = (titulo: string, pasta: string, pronta: boolean, extra?: string) => (
    <li key={pasta} data-estado={pronta ? 'pronto' : 'faltando'}>
      <span className="marca-aba" aria-hidden="true" />
      <span className="cfg-repo-nome">
        <b>{titulo}</b>
        <code>{pasta}</code>
      </span>
      <span className="cfg-repo-estado">
        {extra && <span className="rec">{extra}</span>}
        {pronta ? 'pronta' : 'falta'}
      </span>
    </li>
  )

  return (
    <section className="cfg-bloco" aria-label="Documentação">
      <div className="rotulo">Documentação</div>
      <div className="corpo">
        <p className="cfg-linha">
          {onb.falta ? (
            <>
              <b>Falta documentação.</b> O próximo pedido deste projeto começa pelo onboarding: a Arquiteta lê os repositórios e escreve a .IA, numa atividade própria, com o seu ok do plano. O pedido espera na fila e sobe sozinho depois.
            </>
          ) : (
            <>A .IA do projeto e a de cada repositório estão prontas. A Arquiteta as lê em toda atividade.</>
          )}
        </p>
        <ul className="cfg-repos">
          {linha('O projeto', onb.projeto.pasta, onb.projeto.pronta)}
          {onb.repositorios.map((r) => linha(r.pasta.split(/[\\/]/).pop() ?? r.pasta, r.ia, !!r.somenteLeitura || (r.pronta && r.ambiente), [r.somenteLeitura ? 'só leitura · referência, sem docs/.IA própria' : '', r.pronta && !r.ambiente && !r.somenteLeitura ? 'falta o environment/' : '', r.branchBase ? `base ${r.branchBase}` : '', r.navegador ? `testes de navegador: ${r.navegador.ferramenta}` : ''].filter(Boolean).join(' · ') || undefined))}
        </ul>
        <p className="cfg-nota">A .IA mora em docs/.IA, no padrão da REIN, e é versionada; environment/, state/ e rascunho/ ficam só nesta máquina (.git/info/exclude). Nos repositórios só leitura, ela é toda local.</p>

        {onb.fila.pedidos.length > 0 && (
          <div className="cfg-fila">
            <b>
              {onb.fila.pedidos.length === 1 ? '1 pedido esperando' : `${onb.fila.pedidos.length} pedidos esperando`} o onboarding
              {onb.fila.onboardingEm ? ` (onboarding começou ${relativo(onb.fila.onboardingEm, agora)})` : ''}
            </b>
            <ul>
              {onb.fila.pedidos.map((p, i) => (
                <li key={i}>
                  “{p.resumo}” <small>{relativo(p.em, agora)}</small>
                </li>
              ))}
            </ul>
          </div>
        )}
        {onb.fila.bloqueio && (
          <p className="recusa" role="alert">
            {onb.fila.bloqueio}
          </p>
        )}

        <div className="cfg-linha-form">
          <button className="botao" disabled={ocupado} onClick={() => void acao('refazer')}>
            {ocupado ? 'Entregando…' : onb.falta ? 'Fazer o onboarding agora' : 'Refazer o onboarding'}
          </button>
          {onb.fila.pedidos.length > 0 && (
            <button className="botao" disabled={ocupado} onClick={() => void acao('limpar-fila')}>
              Tirar da fila
            </button>
          )}
        </div>
        {aviso && <p className="cfg-ok">{aviso}</p>}
        {erro && (
          <p className="recusa" role="alert">
            {erro}
          </p>
        )}
      </div>
    </section>
  )
}
