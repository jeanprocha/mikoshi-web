// A Conversa (30/10 e §11 de docs/CONVERSA-NA-WEB.md): o Claude Code puro rodando na VPS, dentro da web, numa COLUNA — a
// mesma peça serve ao painel da sessão principal (home e projeto, à direita) e à metade esquerda da tela da atividade. Em
// cima, uma faixa curta (título, estado, custo de hoje, modelo, Parar, Nova conversa); no meio o transcrito (as linhas da
// Frequência: o que o Claude disse, o que rodou, o que pediu); o cartão de aprovação ou de pergunta acima da caixa; a caixa
// embaixo com Enviar. Quem é a conversa é a CHAVE (`principal`, `ca-<slug>`, um apelido); o `contexto` é a etiqueta que
// vai com cada mensagem da principal (em que tela o Jean está). O fluxo de atividade não muda: "Nova atividade" continua
// abrindo a Arquiteta.

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { quemDoPedido, rotuloCompletoDoPedido } from '../../compartilhado/pedido.ts'
import { ultimaRespostaDoJean } from '../../compartilhado/repeticao.ts'
import type { ContextoDaConversa } from '../../compartilhado/tipos.ts'
import { conversaApi, type DadosDaConversa, type EstadoDaConversa } from './dados.ts'
import { Frequencia } from './Frequencia.tsx'
import { ATOR, hora, modeloCurto, projeto as nomeDoProjeto, relativo, rotuloDoContexto, usd } from './formatos.ts'
import { Pedido } from './Pedido.tsx'

const LIMITE = 20_000

/** O que a faixa diz do estado da Conversa, em uma palavra, e a cor (a mesma da bolinha do trilho recolhido). */
export function situacao(e: EstadoDaConversa | null): { rotulo: string; cor: 'cinza' | 'verde' | 'amarela' } {
  if (!e) return { rotulo: '—', cor: 'cinza' }
  if (e.perguntaAberta) return { rotulo: 'Espera você', cor: 'amarela' }
  if (e.turnoEmCurso) return { rotulo: 'Trabalhando', cor: 'verde' }
  if (e.viva) return { rotulo: 'De pé', cor: 'verde' }
  if (e.viva === false) return { rotulo: e.sessionId ? 'Parada' : 'Ainda não começou', cor: 'cinza' }
  return { rotulo: e.sessionId ? 'Sessão guardada' : 'Ainda não começou', cor: 'cinza' }
}

export function Conversa(p: {
  chave: string
  /** O `useConversa(chave)` de quem monta a coluna (o painel o mantém vivo mesmo recolhido). */
  dados: DadosDaConversa
  /** A etiqueta que vai com cada mensagem (só a principal manda; `null` nas outras). */
  contexto: ContextoDaConversa | null
  titulo: string
  /** A linha curta debaixo do título, antes de a sessão existir. */
  descricao: string
  agora: number
  aoMudar?: () => void
  /** Botões a mais na faixa (o recolher do painel). */
  acoes?: ReactNode
  /** O que a frequência vazia diz. */
  vazio: { titulo: string; texto: string }
}) {
  const { chave, agora, contexto } = p
  const { estado, linhas, conexao, erro, desdeVivo } = p.dados
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [erroEnvio, setErroEnvio] = useState<string | null>(null)
  const [confirmarNova, setConfirmarNova] = useState(false)
  const campo = useRef<HTMLTextAreaElement>(null)
  const pergunta = estado?.perguntaAberta ?? null
  const sit = situacao(estado)
  const anterior = useMemo(() => ultimaRespostaDoJean(linhas), [linhas])

  // Trocar de conversa limpa a caixa e os avisos.
  useEffect(() => {
    setTexto('')
    setAviso(null)
    setErroEnvio(null)
    setConfirmarNova(false)
  }, [chave])

  useEffect(() => {
    if (estado) p.aoMudar?.()
  }, [pergunta?.id ?? null, estado?.viva ?? null])

  async function enviar() {
    const t = texto.trim()
    if (!t || enviando) return
    setEnviando(true)
    setErroEnvio(null)
    setAviso(null)
    const r = await conversaApi.mensagem(chave, t, contexto)
    setEnviando(false)
    if (!r.ok) return setErroEnvio(r.mensagem)
    setTexto('')
    if (r.subiu) setAviso('A Conversa está subindo na VPS; a primeira resposta leva alguns segundos a mais.')
    setTimeout(() => campo.current?.focus(), 0)
  }
  async function parar() {
    const r = await conversaApi.parar(chave)
    if (!r.ok) setErroEnvio(r.mensagem)
    else setAviso('Pedi para parar o turno; ela termina a ferramenta em curso e para.')
  }
  async function nova() {
    setConfirmarNova(false)
    const r = await conversaApi.nova(chave)
    if (!r.ok) return setErroEnvio(r.mensagem)
    setAviso('Conversa nova: a anterior ficou guardada na VPS; a sessão do Claude Code começa do zero.')
    p.aoMudar?.()
  }
  async function trocarModelo(modelo: 'opus' | 'sonnet') {
    const r = await conversaApi.modelo(chave, modelo)
    if (!r.ok) setErroEnvio(r.mensagem)
    else setAviso(modelo === 'opus' ? 'Opus a partir do próximo turno.' : 'Sonnet a partir do próximo turno: mais rápido e mais barato, pensa menos.')
  }

  // O que a caixa sugere: a etiqueta diz onde o Jean está; a principal fala daquele lugar.
  const onde = contexto ? rotuloDoContexto(contexto) : null
  const placeholder = pergunta
    ? 'Há um cartão esperando você acima. Uma mensagem aqui entra na fila e o Claude a lê depois de você responder o cartão.'
    : estado?.turnoEmCurso
      ? 'O Claude está trabalhando; o que você escrever entra na fila e ele lê no próximo turno.'
      : onde
        ? `Fale com o Claude Code (${onde}): o que avaliar, mudar, implantar, ou uma pergunta. Ctrl+Enter envia.`
        : `Fale com o Claude Code${estado?.apelido ? ` de ${nomeDoProjeto(estado.apelido)}` : ''}: o que avaliar, mudar, implantar, ou uma pergunta. Ctrl+Enter envia.`

  return (
    <section className="conversa" aria-label={p.titulo}>
      <header className="conversa-cab">
        <div className="conversa-titulo">
          <h2>{p.titulo}</h2>
          <div className="sub">
            {estado?.sessionId ? (
              <>
                <code title={estado.sessionId}>sessão {estado.sessionId.slice(0, 8)}</code>
                {estado.criadaEm && <span> · desde {hora(estado.criadaEm, false)}</span>}
                {estado.ultimaMensagemEm && <span> · última {relativo(estado.ultimaMensagemEm, agora)}</span>}
                {estado.custoTotalUsd > 0 && <span> · total {usd(estado.custoTotalUsd)}</span>}
              </>
            ) : (
              <span>{p.descricao}</span>
            )}
            {conexao === 'reconectando' && <span className="sem-conexao"> · sem conexão, tentando de novo</span>}
          </div>
        </div>
        <div className="conversa-kpis">
          <span className="chip estado" data-cor={sit.cor} title={estado?.modeloEmUso ? `Sessão em ${modeloCurto(estado.modeloEmUso)}` : undefined}>
            <i className="bolinha" aria-hidden="true" />
            {sit.rotulo}
          </span>
          <span className="chip" title="Custo estimado de hoje (dia da VPS)">
            {estado ? usd(estado.custoHojeUsd) : '—'} <small>hoje</small>
          </span>
          <select className="modelo-conversa" aria-label="Modelo da Conversa" value={estado?.modelo ?? 'opus'} onChange={(e) => void trocarModelo(e.target.value as 'opus' | 'sonnet')} disabled={!estado}>
            <option value="opus">{modeloCurto('claude-opus-5')}</option>
            <option value="sonnet">{modeloCurto('claude-sonnet-5')}</option>
          </select>
          {estado?.turnoEmCurso && (
            <button className="botao" onClick={() => void parar()} title="Corta o turno em curso: o Claude termina a ferramenta que está rodando e para">
              Parar
            </button>
          )}
          <button className="botao" onClick={() => setConfirmarNova((c) => !c)} disabled={!estado?.sessionId} title="Encerra esta sessão (ela fica guardada na VPS) e começa outra do zero">
            Nova
          </button>
          {p.acoes}
        </div>
        {confirmarNova && (
          <div className="conversa-nova">
            <span>Começar do zero? A conversa atual fica guardada, mas o Claude não a lê mais.</span>
            <button className="botao principal" onClick={() => void nova()}>
              Sim, nova conversa
            </button>
            <button className="botao" onClick={() => setConfirmarNova(false)}>
              Voltar
            </button>
          </div>
        )}
      </header>

      <div className="corpo conversa-corpo">
        <div className="leitura" aria-label="Transcrito">
          {erro ? (
            <div className="vazio">
              <strong>Não consegui ler esta Conversa.</strong>
              {erro}
            </div>
          ) : (
            <Frequencia linhas={linhas} fase={null} desdeVivo={desdeVivo} perguntaAberta={pergunta?.id ?? null} pedido={pergunta ? rotuloCompletoDoPedido(pergunta, quemDoPedido(pergunta, linhas), ATOR) : null} estado="conversa" detalhes={true} agora={agora} ativa={!!estado?.turnoEmCurso} atores={null} vazio={p.vazio} />
          )}
        </div>

        {/* O cartão de permissão ou de pergunta do Claude mora aqui, acima da caixa — não na gaveta, que é da atividade. */}
        {pergunta && (
          <div className="conversa-pedido" aria-label="O Claude pede">
            <Pedido key={pergunta.id} slug={chave} pergunta={pergunta} caminho={`/api/conversas/${chave}/responder`} quem={quemDoPedido(pergunta, linhas)} anterior={anterior} aoResponder={() => p.aoMudar?.()} />
          </div>
        )}

        <div className="conversa-caixa">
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
              placeholder={placeholder}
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
              {!aviso && !erroEnvio && (onde ? <span className="situacao">{texto.trim() ? 'Ctrl+Enter envia · ' : ''}vai com a etiqueta “{onde}”</span> : texto.trim() ? <span className="situacao">Ctrl+Enter envia</span> : null)}
            </span>
            <button className="botao principal" disabled={enviando || !texto.trim()} onClick={() => void enviar()}>
              {enviando ? 'Enviando…' : 'Enviar'}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
