// O botão VPN da atividade (31/10, pedido do Jean): ao lado do Banco, com uma bolinha do estado da VPN do projeto — cinza
// desligada, verde ligada, vermelha com problema (a última subida falhou) — e, ao clicar, um seletor que liga e desliga.
// O estado é lido a cada 20 s com a aba visível, depois de cada clique e depois de cada consulta da gaveta Banco (que sobe a
// VPN sozinha). A VPN ligada pela web fica de pé enquanto houver ação (consulta, tráfego no túnel ou o Jean mexendo nesta tela)
// e cai 10 min depois da última; quem decide é o servidor. Aqui só se manda o sinal de "tela em uso" e se mostra o motivo
// quando ela caiu por inatividade (o aviso do navegador vem do push do servidor, o mesmo canal dos outros avisos).
// 13/12: desligar com atividade em curso pede confirmação (o servidor recusa com `atividade-viva` e diz quais); confirmado, a
// Mikoshi não religa sozinha até o Jean ligar de novo aqui ou a atividade acabar.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { EstadoDaVpn } from '../../compartilhado/tipos.ts'
import { EVENTO_VPN, vpnApi } from './dados.ts'

/** No máximo um sinal de "tela em uso" por minuto: o prazo é de 10, não precisa de mais. */
const SINAL_DE_USO_MS = 60_000

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

type Sinal = 'desligada' | 'ligada' | 'erro' | 'mudando'

export function BotaoVpn(p: { apelido: string }) {
  const [estado, setEstado] = useState<EstadoDaVpn | null>(null)
  const [aberto, setAberto] = useState(false)
  const [mudando, setMudando] = useState<'ligar' | 'desligar' | null>(null)
  const [falha, setFalha] = useState<string | null>(null)
  // 13/12: o servidor recusou o desligar porque há atividade em curso nesta VPN; o texto dele vira a pergunta ao Jean.
  const [confirmar, setConfirmar] = useState<string | null>(null)
  const caixa = useRef<HTMLDivElement>(null)
  const ultimoSinal = useRef(0)
  const avisada = useRef<string | null>(null)

  const ler = useCallback(async () => {
    const r = await vpnApi.estado(p.apelido)
    if (r.ok) setEstado(r.estado)
  }, [p.apelido])

  useEffect(() => {
    setEstado(null)
    setFalha(null)
    setConfirmar(null)
    void ler()
    const t = setInterval(() => document.visibilityState === 'visible' && void ler(), 20_000)
    const aoMudar = () => void ler()
    window.addEventListener(EVENTO_VPN, aoMudar)
    return () => {
      clearInterval(t)
      window.removeEventListener(EVENTO_VPN, aoMudar)
    }
  }, [ler])

  // Tela em uso: clique, tecla ou envio de mensagem (que é clique ou Enter) com a aba visível e a VPN ligada pela web. A leitura
  // automática do estado acima NÃO entra aqui: ela roda a cada 20 s e manteria a VPN de pé para sempre.
  const nossa = !!estado?.ligada && !!estado.nossa
  useEffect(() => {
    if (!nossa) return
    const sinal = () => {
      const agora = Date.now()
      if (document.visibilityState !== 'visible' || agora - ultimoSinal.current < SINAL_DE_USO_MS) return
      ultimoSinal.current = agora
      void vpnApi.uso(p.apelido)
    }
    document.addEventListener('pointerdown', sinal, true)
    document.addEventListener('keydown', sinal, true)
    return () => {
      document.removeEventListener('pointerdown', sinal, true)
      document.removeEventListener('keydown', sinal, true)
    }
  }, [nossa, p.apelido])

  // A VPN caiu por inatividade: abre o seletor uma vez com o motivo (quem não estava olhando recebe o push do servidor).
  const caiuEm = estado?.desligadaPorInatividadeEm ?? null
  useEffect(() => {
    if (caiuEm && avisada.current !== caiuEm) {
      avisada.current = caiuEm
      setAberto(true)
    }
  }, [caiuEm])

  // O seletor fecha com Esc ou com um clique fora dele.
  useEffect(() => {
    if (!aberto) return
    const fora = (e: MouseEvent) => caixa.current && !caixa.current.contains(e.target as Node) && setAberto(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAberto(false)
    document.addEventListener('mousedown', fora)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', fora)
      document.removeEventListener('keydown', esc)
    }
  }, [aberto])

  // Projeto sem VPN (ou navegador sem a chave): o botão não aparece.
  if (!estado || estado.tipo === 'nenhuma') return null

  const erro = falha ?? estado.erro
  const sinal: Sinal = mudando ? 'mudando' : erro && !estado.ligada ? 'erro' : estado.ligada ? 'ligada' : 'desligada'
  const rotulo: Record<Sinal, string> = { mudando: mudando === 'ligar' ? 'ligando…' : 'desligando…', erro: 'com problema', ligada: 'ligada', desligada: 'desligada' }

  async function fazer(acao: 'ligar' | 'desligar', mesmoComAtividadeViva = false) {
    if (mudando) return
    setMudando(acao)
    setFalha(null)
    setConfirmar(null)
    const r = acao === 'ligar' ? await vpnApi.ligar(p.apelido) : await vpnApi.desligar(p.apelido, mesmoComAtividadeViva)
    setMudando(null)
    if (r.ok) setEstado(r.estado)
    else if (r.erro === 'atividade-viva') setConfirmar(r.mensagem)
    else {
      setFalha(r.mensagem)
      void ler()
    }
  }

  const info =
    mudando === 'ligar'
      ? 'Subindo a VPN na VPS (pode levar até 1 min)…'
      : mudando === 'desligar'
        ? 'Derrubando a VPN…'
        : estado.ligada && estado.nossa && estado.caiEm
          ? `Ligada pela web. Fica ligada enquanto você usa a tela ou a VPN. Sem nenhum uso, cai às ${hora(estado.caiEm)}.`
          : estado.ligada
            ? estado.ligaNaAbertura
              ? 'Ligada por fora do botão (uma atividade ou um teste). Neste projeto a atividade liga a VPN quando abre e a segura até acabar.'
              : 'Ligada por outro (um agente ou um teste): quem subiu derruba no fim. Desligar aqui derruba para todos.'
            : estado.desligadaAMao
              ? `Desligada à mão${estado.desligadaAMao.quando ? ` às ${hora(estado.desligadaAMao.quando)}` : ''} com atividade em curso: a Mikoshi não a religa sozinha até você ligar aqui ou a atividade acabar.`
              : estado.desligadaPorInatividadeEm
                ? `Desligada às ${hora(estado.desligadaPorInatividadeEm)}: ficou 10 minutos sem uso. Ligue de novo quando precisar.`
                : estado.ligaNaAbertura
                  ? 'Desligada. Neste projeto ela liga sozinha quando uma atividade abre e fica até a atividade acabar.'
                  : 'Desligada. Ligar sobe a VPN na VPS; ela fica ligada enquanto você usa e cai depois de 10 minutos sem uso.'

  return (
    <div className="vpn" ref={caixa}>
      <button className="chamar-pasta chamar-vpn" onClick={() => setAberto((v) => !v)} aria-expanded={aberto} aria-controls="vpn-seletor" title={`VPN ${estado.nome ?? ''}: ${rotulo[sinal]}`}>
        <strong>
          <i className="vpn-bola" data-sinal={sinal} aria-hidden="true" />
          VPN
        </strong>
        <span>{rotulo[sinal]}</span>
      </button>
      {aberto && (
        <div className="vpn-seletor" id="vpn-seletor" role="dialog" aria-label="VPN do projeto">
          <div className="vpn-linha">
            <div>
              <strong>{estado.nome ?? 'VPN'}</strong>
              <small>{estado.tipo === 'openvpn3' ? 'openvpn3 na VPS' : 'snx-rs na VPS'}</small>
            </div>
            <button role="switch" aria-checked={estado.ligada} className="vpn-chave" onClick={() => void fazer(estado.ligada ? 'desligar' : 'ligar')} disabled={!!mudando} aria-label={estado.ligada ? 'Desligar a VPN' : 'Ligar a VPN'}>
              <span />
            </button>
          </div>
          <p className="vpn-info" role="status">
            {info}
          </p>
          {confirmar && !mudando && (
            <div className="vpn-confirmar" role="alertdialog" aria-label="Confirmar desligar a VPN">
              <p className="vpn-erro">{confirmar}</p>
              <button className="vpn-renovar" onClick={() => void fazer('desligar', true)}>
                Desligar assim mesmo
              </button>
              <button className="vpn-renovar" onClick={() => setConfirmar(null)}>
                Manter ligada
              </button>
            </div>
          )}
          {erro && !mudando && (
            <p className="vpn-erro" role="alert">
              {erro}
            </p>
          )}
          {estado.ligada && !mudando && !confirmar && (
            <button className="vpn-renovar" onClick={() => void fazer('ligar')} title="Conta como uso agora: o prazo de 10 minutos recomeça">
              Manter mais 10 min
            </button>
          )}
        </div>
      )}
    </div>
  )
}
