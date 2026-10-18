// O pedido da Arquiteta quando ela espera o Jean: o ok do plano ou uma
// pergunta. A resposta vai para o mesmo arquivo que o app da v1 grava; quando
// a ponte lê, ela apaga a pergunta e o SSE tira este bloco da tela sozinho.
//
// Ok do plano: aprovar (comentário opcional) ou devolver (comentário
// obrigatório). Pergunta: cada opção é um botão com o porquê ao lado, a
// recomendada vem cheia, e o campo "outro" responde livre ou completa a opção
// escolhida.

import { useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { opcoesDe } from '../../compartilhado/opcoes.ts'
import { ehGate, type Pergunta, type RepositorioDoMerge } from '../../compartilhado/tipos.ts'
import { type CorpoResposta, responder } from './dados.ts'

const md = (t: string) => <Markdown remarkPlugins={[remarkGfm]}>{t}</Markdown>

type Estado = { fase: 'pronto' } | { fase: 'enviando' } | { fase: 'entregue' } | { fase: 'erro'; mensagem: string }

/** `caminho`: para responder fora de uma atividade (a pergunta solta de um projeto). */
export function Pedido({ slug, pergunta, caminho }: { slug: string; pergunta: Pergunta; caminho?: string }) {
  const gate = ehGate(pergunta.tipo)
  // O ok do merge na base (docs/PLANO-MERGE-MULTI-REPO.md da v1): a lista do que entra em cada base vem estruturada.
  const merge = pergunta.tipo === 'gate-merge'
  const repos = merge && Array.isArray(pergunta.repositorios) ? pergunta.repositorios : []
  const [texto, setTexto] = useState('')
  const [estado, setEstado] = useState<Estado>({ fase: 'pronto' })
  const ocupado = estado.fase === 'enviando' || estado.fase === 'entregue'
  const opcoes = opcoesDe(pergunta.opcoes)
  // Na ponte de verdade as decisões vêm como um texto só, e já costumam estar
  // dentro do texto da pergunta; nas fixtures, como lista. Aceita os dois.
  const cruas = pergunta.decisoes
  const decisoes = Array.isArray(cruas) ? cruas.map(String) : []
  const decisoesTexto = typeof cruas === 'string' && cruas.trim() && !pergunta.texto.includes(cruas.trim().slice(0, 80)) ? cruas : null

  async function enviar(corpo: CorpoResposta) {
    setEstado({ fase: 'enviando' })
    const r = await responder(slug, corpo, caminho)
    setEstado(r.ok ? { fase: 'entregue' } : { fase: 'erro', mensagem: r.mensagem })
  }

  return (
    <section className="pedido" aria-live="polite">
      <div className="rotulo">{merge ? 'Pede o seu ok para o merge' : gate ? 'Pede o seu ok' : 'Pergunta'}</div>
      <div className="corpo">
        {repos.length > 0 ? <PedidoDeMerge texto={pergunta.texto} repos={repos} /> : <div className="texto">{md(pergunta.texto)}</div>}

        {gate && decisoesTexto && <div className="texto">{md(decisoesTexto)}</div>}
        {gate && decisoes.length > 0 && (
          <div>
            <div className="quem">Decidiu sem você</div>
            <ul className="decisoes">
              {decisoes.map((d, i) => (
                <li key={i}>{md(d)}</li>
              ))}
            </ul>
          </div>
        )}

        {!gate && opcoes.length > 0 && (
          <div className="opcoes">
            {opcoes.map((o) => {
              const rec = o.rotulo === pergunta.recomendacao
              return (
                <button key={o.rotulo} className={`opcao${rec ? ' principal' : ''}`} disabled={ocupado} onClick={() => enviar({ tipo: 'pergunta', perguntaId: pergunta.id, opcao: o.rotulo, texto })}>
                  <strong>
                    {o.rotulo}
                    {rec && <span className="rec">recomendada</span>}
                  </strong>
                  {o.porque && <span className="porque">{o.porque}</span>}
                </button>
              )
            })}
          </div>
        )}

        {/* O pé (comentário e botões) fica preso embaixo do cartão: com um plano longo, o
            cartão rola por dentro e os botões continuam à vista (no Rein, em 2026-10-18,
            o plano passou da tela e o Aprovar sumiu). */}
        <div className="pedido-pe">
        <label className="campo-texto">
          <span>{gate ? 'Comentário' : opcoes.length ? 'Outro, ou um complemento para a opção escolhida' : 'Sua resposta'}</span>
          <textarea
            className="comentario"
            value={texto}
            disabled={ocupado}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={merge ? 'Opcional para fazer o merge. Para devolver, diga o que falta.' : gate ? 'Opcional para aprovar. Para devolver, diga o que mudar.' : 'Escreva aqui.'}
            maxLength={4000}
          />
        </label>

        <div className="acoes">
          {gate ? (
            <>
              <button className="botao principal" disabled={ocupado} onClick={() => enviar({ tipo: 'gate', perguntaId: pergunta.id, decisao: 'aprovar', comentario: texto })}>
                {merge ? 'Fazer o merge' : 'Aprovar plano'}
              </button>
              <button className="botao" disabled={ocupado || !texto.trim()} onClick={() => enviar({ tipo: 'gate', perguntaId: pergunta.id, decisao: 'reprovar', comentario: texto })} title={texto.trim() ? undefined : 'Escreva o que mudar para poder devolver'}>
                Devolver com comentário
              </button>
            </>
          ) : (
            <button className={`botao${opcoes.length ? '' : ' principal'}`} disabled={ocupado || !texto.trim()} onClick={() => enviar({ tipo: 'pergunta', perguntaId: pergunta.id, texto })}>
              Enviar {opcoes.length ? 'só o texto' : 'resposta'}
            </button>
          )}
          {estado.fase === 'enviando' && <span className="situacao">Enviando…</span>}
          {estado.fase === 'entregue' && <span className="situacao">Entregue. Esperando a Arquiteta ler.</span>}
        </div>
        {estado.fase === 'erro' && (
          <p className="recusa" role="alert">
            {estado.mensagem}
          </p>
        )}
        </div>
      </div>
    </section>
  )
}

/**
 * O corpo do ok do merge: o que entra em cada base, repositório a repositório
 * (nome, branch → base, os commits), e depois o resto do texto da ponte — o que
 * fica de fora e o resultado da atividade. A lista em prosa que a ponte também
 * manda no texto (para quem lê por outro canal) não se repete aqui.
 */
function PedidoDeMerge({ texto, repos }: { texto: string; repos: RepositorioDoMerge[] }) {
  const [antes, ...depois] = texto.split(/\n\n---\n\n/)
  const i = antes?.indexOf('**Fica de fora:**') ?? -1
  const fora = i >= 0 ? antes!.slice(i) : ''
  const resto = depois.join('\n\n---\n\n')
  return (
    <>
      <div className="texto">
        <p>
          Com o seu ok, a Arquiteta faz o merge (fast-forward) {repos.length === 1 ? 'deste repositório' : `destes ${repos.length} repositórios`}:
        </p>
      </div>
      <ul className="merge-repos">
        {repos.map((r) => (
          <li key={r.nome}>
            <div className="merge-cab">
              <strong>{r.nome}</strong>
              <code>
                {r.branch} → {r.base}
              </code>
              <span>{r.commits.length === 1 ? '1 commit' : `${r.commits.length} commits`}</span>
            </div>
            <ul className="merge-commits">
              {r.commits.map((c) => (
                <li key={c.sha}>
                  <code>{c.sha}</code> {c.assunto}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {fora && <div className="texto">{md(fora)}</div>}
      {resto && <div className="texto">{md(resto)}</div>}
    </>
  )
}
