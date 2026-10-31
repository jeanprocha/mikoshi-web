// O botão VPN da atividade (31/10, pedido do Jean): ao lado do Banco, com uma bolinha do estado da VPN do projeto — cinza
// desligada, verde ligada, vermelha com problema (a última subida falhou) — e, ao clicar, um seletor que liga e desliga.
// O estado é lido a cada 20 s com a aba visível, depois de cada clique e depois de cada consulta da gaveta Banco (que sobe a
// VPN sozinha). Ligar pela web mantém o desligamento automático do script: a VPN cai 5 min depois do último uso.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { EstadoDaVpn } from '../../compartilhado/tipos.ts'
import { EVENTO_VPN, vpnApi } from './dados.ts'

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

type Sinal = 'desligada' | 'ligada' | 'erro' | 'mudando'

export function BotaoVpn(p: { apelido: string }) {
  const [estado, setEstado] = useState<EstadoDaVpn | null>(null)
  const [aberto, setAberto] = useState(false)
  const [mudando, setMudando] = useState<'ligar' | 'desligar' | null>(null)
  const [falha, setFalha] = useState<string | null>(null)
  const caixa = useRef<HTMLDivElement>(null)

  const ler = useCallback(async () => {
    const r = await vpnApi.estado(p.apelido)
    if (r.ok) setEstado(r.estado)
  }, [p.apelido])

  useEffect(() => {
    setEstado(null)
    setFalha(null)
    void ler()
    const t = setInterval(() => document.visibilityState === 'visible' && void ler(), 20_000)
    const aoMudar = () => void ler()
    window.addEventListener(EVENTO_VPN, aoMudar)
    return () => {
      clearInterval(t)
      window.removeEventListener(EVENTO_VPN, aoMudar)
    }
  }, [ler])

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

  async function fazer(acao: 'ligar' | 'desligar') {
    if (mudando) return
    setMudando(acao)
    setFalha(null)
    const r = await vpnApi[acao](p.apelido)
    setMudando(null)
    if (r.ok) setEstado(r.estado)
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
          ? `Ligada pela web. Cai sozinha às ${hora(estado.caiEm)} se ninguém usar; cada consulta no Banco adia.`
          : estado.ligada
            ? 'Ligada por outro (um agente ou um teste): quem subiu derruba no fim. Desligar aqui derruba para todos.'
            : 'Desligada. Ligar sobe a VPN na VPS; ela cai sozinha 5 min depois do último uso.'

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
          {erro && !mudando && (
            <p className="vpn-erro" role="alert">
              {erro}
            </p>
          )}
          {estado.ligada && !mudando && (
            <button className="vpn-renovar" onClick={() => void fazer('ligar')} title="Rearma o desligamento automático: mais 5 min a partir de agora">
              Manter mais 5 min
            </button>
          )}
        </div>
      )}
    </div>
  )
}
