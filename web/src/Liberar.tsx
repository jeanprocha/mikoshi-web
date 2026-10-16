// Enquanto este navegador não pode escrever, um aviso no canto: "só leitura".
// Abre um diálogo com o comando que o Jean roda no terminal dele para liberar
// (servidor/chave.ts). O comando leva só o hash da chave; a chave fica aqui.
// A tela confere sozinha e fecha quando a liberação chega.

import { useEffect, useRef, useState } from 'react'
import { hashDaChave, useChave } from './dados.ts'

function nomeProvavel(): string {
  const ua = navigator.userAgent
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Celular' : 'Tablet'
  if (/iPad|Tablet/i.test(ua)) return 'Tablet'
  if (/iPhone/i.test(ua)) return 'Celular'
  return 'PC'
}

export function Liberar() {
  const { estado } = useChave()
  const [hash, setHash] = useState<string | null>(null)
  const [nome, setNome] = useState(nomeProvavel)
  const [copiado, setCopiado] = useState(false)
  const dialogo = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    void hashDaChave().then(setHash)
  }, [])

  // Liberado com o diálogo aberto: mostra o "liberado" por um instante e fecha.
  useEffect(() => {
    if (!estado?.liberado || !dialogo.current?.open) return
    const t = setTimeout(() => dialogo.current?.close(), 2500)
    return () => clearTimeout(t)
  }, [estado?.liberado])

  if (!estado) return null
  const limpo = nome.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40).trim() || 'navegador'
  const comando = hash ? `ssh -t mikoshi node --no-warnings mikoshi-web/servidor/chave.ts autorizar ${hash} "${limpo}"` : ''

  async function copiar() {
    try {
      await navigator.clipboard.writeText(comando)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      /* sem área de transferência: o comando está selecionável na tela */
    }
  }

  return (
    <>
      {!estado.liberado && (
        <button className="so-leitura" onClick={() => dialogo.current?.showModal()}>
          <span className="cadeado" aria-hidden="true" />
          Só leitura
          <b>Liberar escrita</b>
        </button>
      )}
      <dialog ref={dialogo} className="liberar" aria-labelledby="liberar-titulo">
        <h2 id="liberar-titulo">Liberar a escrita neste navegador</h2>
        {estado.liberado ? (
          <p className="liberado" role="status">
            Liberado{estado.nome ? ` como ${estado.nome}` : ''}. Já dá para responder à Arquiteta e abrir atividades por aqui.
          </p>
        ) : (
          <>
            <p>
              Para responder à Arquiteta e abrir atividades, este navegador precisa ser liberado por você. É o que impede um agente rodando na VPS de aprovar o próprio plano. A chave fica só neste navegador; o comando leva o hash dela.
            </p>
            <label className="campo-texto">
              <span>Nome deste navegador</span>
              <input className="campo-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={40} />
            </label>
            {hash ? (
              <>
                <div className="campo-texto">
                  <span>Rode no seu terminal</span>
                  <pre className="comando">{comando}</pre>
                </div>
                <p className="dica">
                  Ele pede para digitar <b>sim</b>. Depois disso esta tela percebe sozinha, em poucos segundos.
                </p>
              </>
            ) : (
              <p className="recusa">Este navegador não calcula o hash (a página precisa estar em 127.0.0.1 ou localhost, pelo túnel).</p>
            )}
          </>
        )}
        <div className="acoes">
          {!estado.liberado && hash && (
            <button className="botao principal" onClick={() => void copiar()}>
              {copiado ? 'Copiado' : 'Copiar o comando'}
            </button>
          )}
          <button className="botao" onClick={() => dialogo.current?.close()}>
            Fechar
          </button>
          {!estado.liberado && <span className="situacao">Esperando a liberação…</span>}
        </div>
      </dialog>
    </>
  )
}
