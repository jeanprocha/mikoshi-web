// A aba Conversa de um projeto (30/10, docs/CONVERSA-NA-WEB.md): o Claude Code puro rodando na VPS, dentro da web. A mesma
// tela da atividade: a ficha em cima (projeto, sessão, custo, estado), o transcrito no meio (as linhas da Frequência: o que o
// Claude disse, o que rodou, o que pediu), o cartão de aprovação ou de pergunta no lugar dos pedidos, e a caixa embaixo com
// Enviar e Parar. O fluxo de atividade não muda: "Nova atividade" continua abrindo a Arquiteta.

import { useEffect, useMemo, useRef, useState } from 'react'
import { quemDoPedido, rotuloCompletoDoPedido } from '../../compartilhado/pedido.ts'
import { ultimaRespostaDoJean } from '../../compartilhado/repeticao.ts'
import { conversaApi, type EstadoDaConversa, useConversa } from './dados.ts'
import { Frequencia } from './Frequencia.tsx'
import { ATOR, hora, modeloCurto, projeto as nomeDoProjeto, relativo, sigla, usd } from './formatos.ts'
import { Pedido } from './Pedido.tsx'

const LIMITE = 20_000

/** O que a ficha diz do estado da Conversa, em uma palavra. */
function situacao(e: EstadoDaConversa | null): { rotulo: string; cor: 'cinza' | 'verde' | 'amarela' } {
  if (!e) return { rotulo: '—', cor: 'cinza' }
  if (e.perguntaAberta) return { rotulo: 'Espera você', cor: 'amarela' }
  if (e.turnoEmCurso) return { rotulo: 'Trabalhando', cor: 'verde' }
  if (e.viva) return { rotulo: 'De pé', cor: 'verde' }
  if (e.viva === false) return { rotulo: e.sessionId ? 'Parada' : 'Ainda não começou', cor: 'cinza' }
  return { rotulo: e.sessionId ? 'Sessão guardada' : 'Ainda não começou', cor: 'cinza' }
}

export function Conversa(p: { apelido: string; agora: number; aoMudar: () => void }) {
  const { apelido, agora } = p
  const { estado, linhas, conexao, erro, desdeVivo } = useConversa(apelido)
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [erroEnvio, setErroEnvio] = useState<string | null>(null)
  const [confirmarNova, setConfirmarNova] = useState(false)
  const campo = useRef<HTMLTextAreaElement>(null)
  const pergunta = estado?.perguntaAberta ?? null
  const sit = situacao(estado)
  const anterior = useMemo(() => ultimaRespostaDoJean(linhas), [linhas])

  // Trocar de projeto limpa a caixa e os avisos.
  useEffect(() => {
    setTexto('')
    setAviso(null)
    setErroEnvio(null)
    setConfirmarNova(false)
  }, [apelido])

  // O cartão aberto ou respondido muda a bolinha da aba: a lista de projetos relê.
  useEffect(() => {
    if (estado) p.aoMudar()
  }, [pergunta?.id ?? null, estado?.viva ?? null])

  async function enviar() {
    const t = texto.trim()
    if (!t || enviando) return
    setEnviando(true)
    setErroEnvio(null)
    setAviso(null)
    const r = await conversaApi.mensagem(apelido, t)
    setEnviando(false)
    if (!r.ok) return setErroEnvio(r.mensagem)
    setTexto('')
    if (r.subiu) setAviso('A Conversa está subindo na VPS; a primeira resposta leva alguns segundos a mais.')
    setTimeout(() => campo.current?.focus(), 0)
  }
  async function parar() {
    const r = await conversaApi.parar(apelido)
    if (!r.ok) setErroEnvio(r.mensagem)
    else setAviso('Pedi para parar o turno; ela termina a ferramenta em curso e para.')
  }
  async function nova() {
    setConfirmarNova(false)
    const r = await conversaApi.nova(apelido)
    if (!r.ok) return setErroEnvio(r.mensagem)
    setAviso('Conversa nova: a anterior ficou guardada na VPS; a sessão do Claude Code começa do zero.')
    p.aoMudar()
  }
  async function trocarModelo(modelo: 'opus' | 'sonnet') {
    const r = await conversaApi.modelo(apelido, modelo)
    if (!r.ok) setErroEnvio(r.mensagem)
    else setAviso(modelo === 'opus' ? 'Opus a partir do próximo turno.' : 'Sonnet a partir do próximo turno: mais rápido e mais barato, pensa menos.')
  }

  return (
    <main className="trabalho conversa">
      <header className="cab">
        <div className="ficha-grande ficha-projeto ficha-conversa" data-estado={sit.cor === 'verde' ? 'executando' : 'concluida'} data-cor={sit.cor}>
          <div className="ind">
            {sigla(apelido)}
            <small>conversa</small>
          </div>
          <div className="titulo">
            <h1>Conversa · {nomeDoProjeto(apelido)}</h1>
            <div className="sub">
              {estado?.sessionId ? (
                <>
                  <code title={estado.sessionId}>sessão {estado.sessionId.slice(0, 8)}</code>
                  {estado.criadaEm && <span> · desde {hora(estado.criadaEm)}</span>}
                  {estado.ultimaMensagemEm && <span> · última mensagem {relativo(estado.ultimaMensagemEm, agora)}</span>}
                </>
              ) : (
                <span>Claude Code puro, na VPS, na pasta deste projeto. A primeira mensagem abre a sessão.</span>
              )}
              {conexao === 'reconectando' && <span className="sem-conexao"> · sem conexão, tentando de novo</span>}
            </div>
          </div>
          <div className="kpis">
            <div className="campo">
              <span>Hoje</span>
              <b>{estado ? usd(estado.custoHojeUsd) : '—'}</b>
            </div>
            <div className="campo">
              <span>Total</span>
              <b>{estado ? usd(estado.custoTotalUsd) : '—'}</b>
            </div>
            <div className="campo">
              <span>Modelo</span>
              <b>
                <select className="modelo-conversa" aria-label="Modelo da Conversa" value={estado?.modelo ?? 'opus'} onChange={(e) => void trocarModelo(e.target.value as 'opus' | 'sonnet')} disabled={!estado}>
                  <option value="opus">{modeloCurto('claude-opus-5')}</option>
                  <option value="sonnet">{modeloCurto('claude-sonnet-5')}</option>
                </select>
              </b>
            </div>
            <div className="campo" data-pede={sit.cor === 'amarela' || undefined}>
              <span>Estado</span>
              <b className="arq-estado">{sit.rotulo}</b>
            </div>
          </div>
        </div>
        <div className="cab-acoes conversa-acoes">
          {estado?.turnoEmCurso && (
            <button className="botao" onClick={() => void parar()} title="Corta o turno em curso: o Claude termina a ferramenta que está rodando e para">
              Parar
            </button>
          )}
          {!confirmarNova ? (
            <button className="botao" onClick={() => setConfirmarNova(true)} disabled={!estado?.sessionId} title="Encerra esta sessão (ela fica guardada na VPS) e começa outra do zero">
              Nova conversa
            </button>
          ) : (
            <span className="confirmar-nova">
              <span className="nota">Começar do zero? A conversa atual fica guardada, mas o Claude não a lê mais.</span>
              <button className="botao principal" onClick={() => void nova()}>
                Sim, nova conversa
              </button>
              <button className="botao" onClick={() => setConfirmarNova(false)}>
                Voltar
              </button>
            </span>
          )}
        </div>
      </header>

      <div className="corpo conversa-corpo">
        <section className="leitura" aria-label="Conversa">
          {erro ? (
            <div className="vazio">
              <strong>Não consegui ler a Conversa deste projeto.</strong>
              {erro}
            </div>
          ) : (
            <Frequencia
              linhas={linhas}
              fase={null}
              desdeVivo={desdeVivo}
              perguntaAberta={pergunta?.id ?? null}
              pedido={pergunta ? rotuloCompletoDoPedido(pergunta, quemDoPedido(pergunta, linhas), ATOR) : null}
              estado="conversa"
              detalhes={true}
              agora={agora}
              ativa={!!estado?.turnoEmCurso}
              atores={null}
              vazio={{ titulo: 'Nada nesta conversa ainda.', texto: 'Escreva embaixo: a primeira mensagem abre a sessão do Claude Code na VPS, na pasta deste projeto.' }}
            />
          )}
        </section>

        {/* O cartão de permissão ou de pergunta do Claude mora aqui, acima da caixa — não na gaveta, que é da atividade. */}
        {pergunta && (
          <section className="conversa-pedido" aria-label="O Claude pede">
            <Pedido key={pergunta.id} slug={apelido} pergunta={pergunta} caminho={`/api/projetos/${apelido}/conversa/responder`} quem={quemDoPedido(pergunta, linhas)} anterior={anterior} aoResponder={() => p.aoMudar()} />
          </section>
        )}

        <section className="conversa-caixa" aria-label="Escrever para o Claude">
          <label className="campo-texto">
            <span className="so-leitor">Mensagem para o Claude</span>
            <textarea
              ref={campo}
              className="comentario pedido-novo"
              rows={3}
              value={texto}
              disabled={enviando}
              maxLength={LIMITE}
              onChange={(e) => {
                setTexto(e.target.value)
                if (erroEnvio) setErroEnvio(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  void enviar()
                }
              }}
              placeholder={pergunta ? 'Há um cartão esperando você acima. Uma mensagem aqui entra na fila e o Claude a lê depois de você responder o cartão.' : estado?.turnoEmCurso ? 'O Claude está trabalhando; o que você escrever entra na fila e ele lê no próximo turno.' : `Fale com o Claude Code de ${nomeDoProjeto(apelido)}: o que avaliar, mudar, implantar, ou uma pergunta. Ctrl+Enter envia.`}
            />
          </label>
          <div className="conversa-pe">
            <span className="nova-pe-texto">
              {aviso && (
                <span className="situacao" role="status">
                  {aviso}
                </span>
              )}
              {erroEnvio && (
                <span className="recusa" role="alert">
                  {erroEnvio}
                </span>
              )}
              {!aviso && !erroEnvio && texto.trim() && <span className="situacao">Ctrl+Enter envia</span>}
            </span>
            <button className="botao principal" disabled={enviando || !texto.trim()} onClick={() => void enviar()}>
              {enviando ? 'Enviando…' : 'Enviar'}
            </button>
          </div>
        </section>
      </div>
    </main>
  )
}
