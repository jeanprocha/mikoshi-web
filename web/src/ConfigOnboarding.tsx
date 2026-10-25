// O bloco Documentação da aba Configuração: a .IA do projeto e a de cada
// repositório (prontas ou faltando), os pedidos esperando o onboarding (cada um
// com o seu botão de tirar da fila, e um para tirar todos) e o botão de refazer
// o onboarding.

import { useState } from 'react'
import type { EstadoOnboarding } from '../../compartilhado/tipos.ts'
import { escrever } from './dados.ts'
import { relativo } from './formatos.ts'

const TODOS = '*'

export function ConfigOnboarding({ apelido, onb, agora, aoMudar }: { apelido: string; onb: EstadoOnboarding; agora: number; aoMudar: () => void }) {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // Tirar da fila pede um segundo clique: `em` é o pedido que espera a confirmação; TODOS, a fila inteira.
  const [confirmando, setConfirmando] = useState<string | null>(null)

  async function acao(nome: 'refazer' | 'limpar-fila' | 'remover-da-fila', em?: string) {
    setOcupado(true)
    setErro(null)
    setAviso(null)
    setConfirmando(null)
    const r = await escrever(`/api/projetos/${apelido}/onboarding`, { acao: nome, ...(em ? { em } : {}) })
    setOcupado(false)
    if (!r.ok) {
      // Já não está na fila (subiu entre a tela abrir e o clique): a recusa explica e a tela se atualiza.
      aoMudar()
      return setErro(r.mensagem)
    }
    setAviso(nome === 'refazer' ? 'Onboarding entregue à Arquiteta. Ele aparece como uma aba nesta workstation.' : nome === 'limpar-fila' ? 'Fila limpa.' : 'Pedido tirado da fila.')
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
        <p className="cfg-nota">A .IA mora em docs/.IA, no padrão das duas bases, e é versionada; environment/, state/ e rascunho/ ficam só nesta máquina (.git/info/exclude). O projeto, acima dos repositórios, fica pronto com o CLAUDE.md na raiz. Repositório só leitura não tem .IA própria.</p>

        {onb.fila.pedidos.length > 0 && (
          <div className="cfg-fila">
            <b>
              {onb.fila.pedidos.length === 1 ? '1 pedido esperando' : `${onb.fila.pedidos.length} pedidos esperando`} o onboarding
              {onb.fila.onboardingEm ? ` (onboarding começou ${relativo(onb.fila.onboardingEm, agora)})` : ''}
            </b>
            <ul>
              {onb.fila.pedidos.map((p, i) => (
                <li key={`${p.em}-${i}`}>
                  “{p.resumo}” <small>{relativo(p.em, agora)}</small>
                  {confirmando === p.em ? (
                    <span className="cfg-fila-conf">
                      Tirar este pedido da fila?
                      <button className="botao" disabled={ocupado} onClick={() => void acao('remover-da-fila', p.em)}>
                        Sim, tirar
                      </button>
                      <button className="botao" disabled={ocupado} onClick={() => setConfirmando(null)}>
                        Voltar
                      </button>
                    </span>
                  ) : (
                    <button className="botao cfg-fila-tirar" disabled={ocupado} onClick={() => setConfirmando(p.em)} title="Tira só este pedido da fila; ele não sobe">
                      Tirar da fila
                    </button>
                  )}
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
          {onb.fila.pedidos.length > 1 &&
            (confirmando === TODOS ? (
              <>
                <button className="botao" disabled={ocupado} onClick={() => void acao('limpar-fila')}>
                  Sim, tirar todos da fila
                </button>
                <button className="botao" disabled={ocupado} onClick={() => setConfirmando(null)}>
                  Voltar
                </button>
              </>
            ) : (
              <button className="botao" disabled={ocupado} onClick={() => setConfirmando(TODOS)}>
                Tirar todos da fila
              </button>
            ))}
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
