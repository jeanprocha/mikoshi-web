// As abas do chat principal (31/10): o chat principal da home e do projeto pode ter vários chats, cada um uma sessão do Claude
// Code na VPS. Numa linha só: as abas (o título é o dado pelo Jean ou o começo da primeira mensagem; a bolinha amarela diz que
// aquele chat espera você), o "+ Novo chat" e, no fim, o botão da lista de chats — todos, os fechados também —, onde se abre,
// reabre, renomeia ou exclui. A lista mora na VPS (a mesma em qualquer dispositivo); a aba escolhida fica lembrada neste
// navegador. Fechar uma aba para a sessão e a tira das abas; excluir a tira da lista e manda os arquivos para a lixeira da ponte.
// O chat da atividade não tem abas.
//
// No celular (a prop `celular`) a linha das abas não existe: o botão "Chats" mora na barra preta da conversa (um elemento que a
// casca entrega em `lugarDoBotao`) e a lista vira uma tela inteira, onde também ficam o "Novo chat" e o "Fechar" de cada chat aberto.

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChatPrincipal, ContextoDaConversa } from '../../compartilhado/tipos.ts'
import { AbrirAtividadeDoChat } from './BlocoDeTask.tsx'
import { Conversa } from './Conversa.tsx'
import { chatsApi, useConversa } from './dados.ts'
import { haTempo, hora, usd } from './formatos.ts'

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

export function ChatsPrincipais(p: { contexto: ContextoDaConversa; agora: number; celular?: { lugarDoBotao: HTMLElement | null }; /** A mesa dá; o celular não (o cartão do bloco `task` fica só com o texto). */ aoAbrirAtividade?: (slug: string) => void }) {
  const celular = p.celular
  const botaoDoCelular = useRef<HTMLButtonElement>(null)
  const [chats, setChats] = useState<ChatPrincipal[] | null>(null)
  const [escolhida, setEscolhida] = useState<string | null>(lembrada)
  const [erro, setErro] = useState<string | null>(null)
  const [criando, setCriando] = useState(false)
  const [versao, setVersao] = useState(0)
  const [listaAberta, setListaAberta] = useState(false)

  // As abas: relidas de tempos em tempos (o título nasce com a primeira mensagem; o cartão acende a bolinha da aba).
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
  const reler = () => setVersao((v) => v + 1)

  /** Devolve a recusa, se houve: a lista do celular a mostra sem fechar. */
  async function novo(): Promise<string | null> {
    if (criando) return null
    setCriando(true)
    setErro(null)
    const r = await chatsApi.criar()
    setCriando(false)
    if (!r.ok) {
      setErro(r.mensagem)
      return r.mensagem
    }
    setChats((l) => [...(l ?? []), r.chat])
    escolher(r.chat.chave)
    reler()
    setTimeout(() => document.querySelector<HTMLTextAreaElement>('.chats .conversa-caixa textarea')?.focus(), 80)
    return null
  }

  async function fechar(c: ChatPrincipal) {
    // Sem confirmação: fechar não perde nada, o chat fica em "Fechados" na lista e reabre de onde parou.
    const r = await chatsApi.fechar(c.chave)
    if (!r.ok) return setErro(r.mensagem)
    setChats((l) => {
      const lista = l ?? []
      const i = lista.findIndex((x) => x.chave === c.chave)
      const resto = lista.filter((x) => x.chave !== c.chave)
      if (ativa === c.chave && resto.length) escolher(resto[Math.min(i, resto.length - 1)]!.chave)
      return resto
    })
    reler()
  }

  // Sem nenhum chat aberto (todos fechados ou excluídos), um novo nasce sozinho.
  useEffect(() => {
    if (chats && chats.length === 0 && !criando) void novo()
  }, [chats?.length])

  // O resumo da sessão (o que o cabeçalho dizia) vai no título da aba ativa: a linha fica só com as abas.
  const e = dados.estado
  const resumo = e?.sessionId ? [`sessão ${e.sessionId.slice(0, 8)}`, e.criadaEm && `desde ${hora(e.criadaEm, false)}`, e.ultimaMensagemEm && `última ${haTempo(e.ultimaMensagemEm, p.agora)}`, e.custoTotalUsd > 0 && `total ${usd(e.custoTotalUsd)}`].filter(Boolean).join(' · ') : 'Claude Code na VPS: a mesma sessão na home e em todos os projetos.'

  // Sem a linha das abas, o que diz que OUTRO chat espera você é o ponto no botão da barra.
  const outroEspera = (chats ?? []).some((c) => c.chave !== ativa && c.esperaVoce)
  const botaoLista = celular?.lugarDoBotao
    ? createPortal(
        <button ref={botaoDoCelular} type="button" className="c-chats-botao" aria-haspopup="dialog" aria-expanded={listaAberta} aria-label={outroEspera ? 'Chats: outro chat espera você' : 'Chats'} onClick={() => setListaAberta(true)}>
          <svg className="c-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M4 7h16M4 12h16M4 17h10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" />
          </svg>
          {outroEspera && <i className="c-vez-ponto" aria-hidden="true" />}
        </button>,
        celular.lugarDoBotao
      )
    : null

  return (
    <section className="chats" aria-label="Chat principal">
      {botaoLista}
      {celular && (dados.conexao === 'reconectando' || erro) && (
        <div className="c-chats-avisos">
          {dados.conexao === 'reconectando' && <span className="chats-aviso">sem conexão, tentando de novo</span>}
          {erro && (
            <span className="chats-erro" role="alert">
              {erro}
            </span>
          )}
        </div>
      )}
      {celular && listaAberta && (
        <ListaDeChats
          celular
          ativa={ativa}
          agora={p.agora}
          aoFechar={() => {
            setListaAberta(false)
            botaoDoCelular.current?.focus()
          }}
          aoAbrir={(chave) => {
            escolher(chave)
            reler()
          }}
          aoMudar={reler}
          aoNovo={novo}
          aoFecharChat={fechar}
        />
      )}
      {!celular && (
      <div className="chats-abas">
        <div className="chats-trilho" role="group" aria-label="Chats abertos">
          {(chats ?? []).map((c) => (
            <div key={c.chave} className="chat-aba" data-ativa={c.chave === ativa || undefined} data-espera={c.esperaVoce || undefined}>
              <button className="chat-aba-abrir" aria-current={c.chave === ativa ? 'page' : undefined} onClick={() => escolher(c.chave)} title={`${nomeDoChat(c)}${c.esperaVoce ? ' · espera você' : ''}${c.chave === ativa ? `\n${resumo}` : ''}`}>
                {c.esperaVoce && <i className="bolinha" aria-hidden="true" />}
                <span>{nomeDoChat(c)}</span>
              </button>
              {(chats?.length ?? 0) > 1 && (
                <button className="chat-aba-fechar" onClick={() => void fechar(c)} aria-label={`Fechar o chat ${nomeDoChat(c)}`} title="Fechar este chat (fica na lista de chats)">
                  ×
                </button>
              )}
            </div>
          ))}
          <button className="chats-novo" onClick={() => void novo()} disabled={criando || chats === null} title="Um chat novo: outra sessão do Claude Code">
            + Novo chat
          </button>
        </div>
        {dados.conexao === 'reconectando' && <span className="chats-aviso">sem conexão, tentando de novo</span>}
        {erro && (
          <span className="chats-erro" role="alert">
            {erro}
          </span>
        )}
        <button className="chats-lista-botao" aria-expanded={listaAberta} aria-haspopup="dialog" onClick={() => setListaAberta((a) => !a)} title="Todos os chats: abrir, reabrir, renomear, excluir">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M2 4h12M2 8h12M2 12h8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
          </svg>
          <span>Chats</span>
        </button>
        {listaAberta && (
          <ListaDeChats
            ativa={ativa}
            agora={p.agora}
            aoFechar={() => setListaAberta(false)}
            aoAbrir={(chave) => {
              escolher(chave)
              setListaAberta(false)
              reler()
            }}
            aoMudar={reler}
          />
        )}
      </div>
      )}
      {ativa ? (
        <AbrirAtividadeDoChat.Provider value={p.aoAbrirAtividade ?? null}>
          <Conversa key={ativa} chave={ativa} dados={dados} contexto={p.contexto} titulo="Chat principal" descricao="" semCabecalho recolhe={!!celular} agora={p.agora} vazio={{ titulo: 'Nada neste chat ainda.', texto: 'Escreva embaixo: a primeira mensagem abre uma sessão do Claude Code na VPS. Ela sabe em que tela você está.' }} />
        </AbrirAtividadeDoChat.Provider>
      ) : (
        <div className="vazio">
          <strong>Abrindo os chats…</strong>
        </div>
      )}
    </section>
  )
}

/** A lista de todos os chats (os fechados também): abrir ou reabrir, renomear e excluir. Fecha com Esc ou clicando fora. */
function ListaDeChats(p: { ativa: string | null; agora: number; aoFechar: () => void; aoAbrir: (chave: string) => void; aoMudar: () => void; celular?: boolean; aoNovo?: () => Promise<string | null>; aoFecharChat?: (c: ChatPrincipal) => Promise<void> }) {
  const [todos, setTodos] = useState<ChatPrincipal[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [editando, setEditando] = useState<{ chave: string; titulo: string } | null>(null)
  const caixa = useRef<HTMLDivElement>(null)
  const dialogo = useRef<HTMLDialogElement>(null)
  const idTitulo = useId()

  const carregar = () =>
    chatsApi
      .listarTodos()
      .then(setTodos)
      .catch(() => setErro('Não consegui ler a lista de chats.'))
  useEffect(() => {
    void carregar()
  }, [])

  // No celular a lista é um `<dialog>` em tela inteira: o Esc e o foco preso são do navegador, e o foco volta ao botão no `close`.
  useEffect(() => {
    if (p.celular && !dialogo.current?.open) dialogo.current?.showModal()
  }, [])
  const sair = () => dialogo.current?.close()

  // Fecha com Esc e com clique fora (o botão que a abriu também a fecha: ele está fora da caixa e alterna).
  useEffect(() => {
    if (p.celular) return
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && !editando && p.aoFechar()
    const clique = (e: MouseEvent) => {
      const alvo = e.target as Node
      if (caixa.current && !caixa.current.contains(alvo) && !(alvo instanceof Element && alvo.closest('.chats-lista-botao'))) p.aoFechar()
    }
    document.addEventListener('keydown', tecla)
    document.addEventListener('mousedown', clique)
    return () => {
      document.removeEventListener('keydown', tecla)
      document.removeEventListener('mousedown', clique)
    }
  }, [editando])

  async function abrir(c: ChatPrincipal) {
    if (c.fechado) {
      const r = await chatsApi.reabrir(c.chave)
      if (!r.ok) return setErro(r.mensagem)
    }
    p.aoAbrir(c.chave)
    if (p.celular) sair()
  }
  async function novoChat() {
    const recusa = await p.aoNovo?.()
    if (recusa) return setErro(recusa)
    sair()
  }
  async function fecharChat(c: ChatPrincipal) {
    await p.aoFecharChat?.(c)
    await carregar()
  }
  async function salvarNome() {
    if (!editando) return
    const r = await chatsApi.renomear(editando.chave, editando.titulo)
    if (!r.ok) return setErro(r.mensagem)
    setEditando(null)
    await carregar()
    p.aoMudar()
  }
  async function excluir(c: ChatPrincipal) {
    if (!confirm(`Excluir o chat "${nomeDoChat(c)}"? Ele sai da lista de vez (os arquivos vão para a lixeira da ponte na VPS).`)) return
    const r = await chatsApi.excluir(c.chave)
    if (!r.ok) return setErro(r.mensagem)
    await carregar()
    p.aoMudar()
  }

  const abertos = (todos ?? []).filter((c) => !c.fechado)
  const fechados = (todos ?? []).filter((c) => c.fechado).sort((a, b) => Date.parse(b.fechadoEm ?? '') - Date.parse(a.fechadoEm ?? ''))

  const linha = (c: ChatPrincipal) => (
    <li key={c.chave} className="chats-item" data-ativa={c.chave === p.ativa || undefined}>
      {editando?.chave === c.chave ? (
        <form
          className="chats-renomear"
          onSubmit={(e) => {
            e.preventDefault()
            void salvarNome()
          }}
        >
          <input
            autoFocus
            value={editando.titulo}
            maxLength={80}
            placeholder="Vazio volta ao começo da primeira mensagem"
            onChange={(e) => setEditando({ chave: c.chave, titulo: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setEditando(null)
              }
            }}
            aria-label={`Novo nome do chat ${nomeDoChat(c)}`}
          />
          <button type="submit" className="botao principal">
            Salvar
          </button>
          <button type="button" className="botao" onClick={() => setEditando(null)}>
            Cancelar
          </button>
        </form>
      ) : (
        <>
          <button className="chats-item-abrir" onClick={() => void abrir(c)} title={c.fechado ? 'Reabrir este chat' : 'Ir para este chat'}>
            {c.esperaVoce && <i className="bolinha" aria-hidden="true" />}
            <span className="chats-item-nome">{nomeDoChat(c)}</span>
            <small>{c.fechado ? `fechado ${c.fechadoEm ? haTempo(c.fechadoEm, p.agora) : ''}` : c.chave === p.ativa ? 'aberto agora' : `aberto${c.criadoEm ? ` · criado ${haTempo(c.criadoEm, p.agora)}` : ''}`}</small>
          </button>
          <span className="chats-item-acoes">
            <button onClick={() => setEditando({ chave: c.chave, titulo: c.renomeado ? (c.titulo ?? '') : '' })}>Renomear</button>
            {p.celular && !c.fechado && abertos.length > 1 && (
              <button onClick={() => void fecharChat(c)} title="Fecha este chat: ele fica em Fechados e reabre de onde parou">
                Fechar
              </button>
            )}
            <button className="perigo" onClick={() => void excluir(c)}>
              Excluir
            </button>
          </span>
        </>
      )}
    </li>
  )

  const conteudo = (
    <>
      {erro && (
        <p className="chats-erro" role="alert">
          {erro}
        </p>
      )}
      {todos === null ? (
        <p className="chats-lista-vazia">Lendo os chats…</p>
      ) : (
        <>
          <h3>Abertos</h3>
          <ul>{abertos.map(linha)}</ul>
          <h3>Fechados</h3>
          {fechados.length ? <ul>{fechados.map(linha)}</ul> : <p className="chats-lista-vazia">Nenhum chat fechado.</p>}
        </>
      )}
    </>
  )
  if (!p.celular)
    return (
      <div className="chats-lista" ref={caixa} role="dialog" aria-label="Lista de chats">
        {conteudo}
      </div>
    )
  // O "Novo chat" abre a lista: é a ação mais provável de quem toca em "Chats". O `c-botao` é o da casca (casca.css).
  return (
    <dialog ref={dialogo} className="c-painel" aria-labelledby={idTitulo} onClose={p.aoFechar} onCancel={(e) => editando && e.preventDefault()}>
      <header className="c-painel__faixa">
        <h2 id={idTitulo}>Chats</h2>
        <button type="button" className="c-painel__fecha" aria-label="Fechar" onClick={sair}>
          <svg className="c-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square" />
          </svg>
        </button>
      </header>
      <div className="c-painel__corpo c-chats-corpo">
        <button type="button" className="c-botao c-botao--cheio c-botao--larga c-chats-novo" onClick={() => void novoChat()} disabled={todos === null}>
          Novo chat
        </button>
        {conteudo}
      </div>
    </dialog>
  )
}
