// O visor de um anexo (31/10): clicar no anexo — na caixa ou numa mensagem — abre uma janela por cima da tela. A imagem aparece
// inteira, o texto por extenso, e o resto (pdf) oferece abrir numa aba. Esc, o fundo ou o × fecham; o foco volta para onde estava.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tamanhoCurto } from './formatos.ts'

export type AnexoVisivel = { nome: string; tipo: string; tamanho: number; url: string }

/** Quantos caracteres do texto o visor mostra; o resto fica no arquivo (a aba nova abre inteiro). */
const TETO_DO_TEXTO = 200_000

const ehTexto = (tipo: string) => tipo.startsWith('text/') || tipo === 'application/json'

export function VisorDeAnexo({ anexo, aoFechar }: { anexo: AnexoVisivel; aoFechar: () => void }) {
  const fechar = useRef<HTMLButtonElement>(null)
  const [texto, setTexto] = useState<string | null>(null)
  const [falhou, setFalhou] = useState(false)

  useEffect(() => {
    const quemAbriu = document.activeElement
    fechar.current?.focus()
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        aoFechar()
      }
    }
    document.addEventListener('keydown', tecla, true)
    return () => {
      document.removeEventListener('keydown', tecla, true)
      if (quemAbriu instanceof HTMLElement && document.contains(quemAbriu)) quemAbriu.focus()
    }
  }, [])

  useEffect(() => {
    if (!ehTexto(anexo.tipo)) return
    let vivo = true
    setTexto(null)
    setFalhou(false)
    fetch(anexo.url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => vivo && setTexto(t))
      .catch(() => vivo && setFalhou(true))
    return () => {
      vivo = false
    }
  }, [anexo.url, anexo.tipo])

  return createPortal(
    <div className="visor-fundo" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <div className="visor" role="dialog" aria-modal="true" aria-label={`Anexo ${anexo.nome}`}>
        <header className="visor-cab">
          <strong title={anexo.nome}>{anexo.nome}</strong>
          <small>{tamanhoCurto(anexo.tamanho)}</small>
          <a className="botao" href={anexo.url} target="_blank" rel="noreferrer">
            Abrir em nova aba
          </a>
          <button ref={fechar} type="button" className="visor-fechar" onClick={aoFechar} aria-label="Fechar o anexo" title="Fechar (Esc)">
            ×
          </button>
        </header>
        <div className="visor-corpo">
          {anexo.tipo.startsWith('image/') ? (
            <img src={anexo.url} alt={anexo.nome} />
          ) : ehTexto(anexo.tipo) ? (
            falhou ? (
              <p className="visor-aviso">Não consegui ler este anexo.</p>
            ) : texto === null ? (
              <p className="visor-aviso">Abrindo…</p>
            ) : (
              <pre>
                {texto.length > TETO_DO_TEXTO ? texto.slice(0, TETO_DO_TEXTO) : texto}
                {texto.length > TETO_DO_TEXTO && `\n\n… (o resto está no arquivo: “Abrir em nova aba”)`}
              </pre>
            )
          ) : (
            <p className="visor-aviso">Este tipo de arquivo não abre aqui. Use “Abrir em nova aba”.</p>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
