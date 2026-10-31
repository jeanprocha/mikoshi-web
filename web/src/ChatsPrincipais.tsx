// As abas do chat principal (31/10): o chat principal da home e do projeto pode ter vários chats, cada um uma sessão do Claude
// Code na VPS. Em cima, as abas (o título é o começo da primeira mensagem; a bolinha amarela diz que aquele chat espera você) e o
// botão de novo chat; embaixo, a Conversa da aba escolhida. A lista mora na VPS (a mesma em qualquer dispositivo); a aba escolhida
// fica lembrada neste navegador. Fechar uma aba para a sessão e a tira da lista, sem apagar nada. O chat da atividade não tem abas.

import { useEffect, useState } from 'react'
import type { ChatPrincipal, ContextoDaConversa } from '../../compartilhado/tipos.ts'
import { Conversa } from './Conversa.tsx'
import { chatsApi, useConversa } from './dados.ts'

const CHAVE_ATIVA = 'mikoshi-web:chat-ativo'
const LISTA_MS = 5000

function lembrada(): string | null {
  try {
    return localStorage.getItem(CHAVE_ATIVA)
  } catch {
    return null
  }
}
function guardar(chave: string) {
  try {
    localStorage.setItem(CHAVE_ATIVA, chave)
  } catch {
    /* sem armazenamento: vale só nesta página */
  }
}

const nomeDoChat = (c: ChatPrincipal) => c.titulo ?? 'Novo chat'

export function ChatsPrincipais(p: { contexto: ContextoDaConversa; agora: number }) {
  const [chats, setChats] = useState<ChatPrincipal[] | null>(null)
  const [escolhida, setEscolhida] = useState<string | null>(lembrada)
  const [erro, setErro] = useState<string | null>(null)
  const [criando, setCriando] = useState(false)
  const [versao, setVersao] = useState(0)

  // A lista: relida de tempos em tempos (o título nasce com a primeira mensagem; o cartão acende a bolinha da aba).
  useEffect(() => {
    let vivo = true
    const ler = () =>
      chatsApi
        .listar()
        .then((l) => vivo && setChats(l))
        .catch(() => undefined)
    void ler()
    const t = setInterval(ler, LISTA_MS)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [versao])

  const ativa = chats ? (chats.some((c) => c.chave === escolhida) ? escolhida : (chats[0]?.chave ?? null)) : null
  const dados = useConversa(ativa)
  const escolher = (chave: string) => {
    setEscolhida(chave)
    guardar(chave)
  }

  async function novo() {
    if (criando) return
    setCriando(true)
    setErro(null)
    const r = await chatsApi.criar()
    setCriando(false)
    if (!r.ok) return setErro(r.mensagem)
    setChats((l) => [...(l ?? []), r.chat])
    escolher(r.chat.chave)
    setVersao((v) => v + 1)
    setTimeout(() => document.querySelector<HTMLTextAreaElement>('.chats .conversa-caixa textarea')?.focus(), 80)
  }

  async function fechar(c: ChatPrincipal) {
    if (!confirm(`Fechar o chat "${nomeDoChat(c)}"? A sessão do Claude Code para; nada é apagado.`)) return
    const r = await chatsApi.fechar(c.chave)
    if (!r.ok) return setErro(r.mensagem)
    setChats((l) => {
      const lista = l ?? []
      const i = lista.findIndex((x) => x.chave === c.chave)
      const resto = lista.filter((x) => x.chave !== c.chave)
      if (ativa === c.chave && resto.length) escolher(resto[Math.min(i, resto.length - 1)]!.chave)
      return resto
    })
    setVersao((v) => v + 1)
  }

  // Sem nenhum chat aberto (todos fechados), um novo nasce sozinho.
  useEffect(() => {
    if (chats && chats.length === 0 && !criando) void novo()
  }, [chats?.length])

  return (
    <section className="chats" aria-label="Chat principal">
      <div className="chats-abas" role="tablist" aria-label="Chats">
        {(chats ?? []).map((c) => (
          <div key={c.chave} className="chat-aba" role="presentation" data-ativa={c.chave === ativa || undefined} data-espera={c.esperaVoce || undefined}>
            <button role="tab" aria-selected={c.chave === ativa} onClick={() => escolher(c.chave)} title={c.esperaVoce ? `${nomeDoChat(c)} · espera você` : nomeDoChat(c)}>
              {c.esperaVoce && <i className="bolinha" aria-hidden="true" />}
              <span>{nomeDoChat(c)}</span>
            </button>
            {(chats?.length ?? 0) > 1 && (
              <button className="chat-aba-fechar" onClick={() => void fechar(c)} aria-label={`Fechar o chat ${nomeDoChat(c)}`} title="Fechar este chat (a sessão para; nada é apagado)">
                ×
              </button>
            )}
          </div>
        ))}
        <button className="chats-novo" onClick={() => void novo()} disabled={criando || chats === null} title="Um chat novo: outra sessão do Claude Code">
          + Novo chat
        </button>
        {erro && (
          <span className="chats-erro" role="alert">
            {erro}
          </span>
        )}
      </div>
      {ativa ? (
        <Conversa key={ativa} chave={ativa} dados={dados} contexto={p.contexto} titulo="Chat principal" descricao="Claude Code na VPS: a mesma sessão na home e em todos os projetos." agora={p.agora} permitirNova={false} vazio={{ titulo: 'Nada neste chat ainda.', texto: 'Escreva embaixo: a primeira mensagem abre uma sessão do Claude Code na VPS. Ela sabe em que tela você está.' }} />
      ) : (
        <div className="vazio">
          <strong>Abrindo os chats…</strong>
        </div>
      )}
    </section>
  )
}
