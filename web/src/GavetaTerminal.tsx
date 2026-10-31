// A gaveta Terminal (31/10): um terminal de verdade na VPS, na pasta `~/projetos`, que sai da direita como a gaveta de Documentos,
// com várias abas. Cada aba é um shell no servidor (servidor/terminal.ts) e uma tela xterm.js aqui. O shell mora no servidor:
// fechar a gaveta ou recarregar a página não o mata — ao abrir de novo, as abas voltam e o fluxo retoma do último byte. A saída
// vem por um `fetch` em NDJSON e a entrada vai por POST, as duas com a chave do navegador liberado (é acesso ao shell da VPS).

import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import type { ResumoDoTerminal } from '../../compartilhado/tipos.ts'
import { cabecalhosDeEscrita, terminalApi } from './dados.ts'

const TEMA = { background: '#0b0b0b', foreground: '#e8e8e8', cursor: '#e8e8e8', cursorAccent: '#0b0b0b', selectionBackground: '#3a4a66' }
const FONTE = 'ui-monospace, "JetBrains Mono", "Cascadia Mono", Menlo, Consolas, monospace'
/** Quanto de entrada junta numa chamada só: o que o navegador digita enquanto uma chamada voa vai junto na próxima. */
const LOTE = 32 * 1024

const bytesDe = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Linha = { de?: number; dados?: string; perdeu?: boolean; fim?: number | null }

/** Uma aba: a tela xterm ligada a um shell do servidor. Fica montada com a gaveta fechada (o fluxo segue e a tela acompanha). */
function AbaDoTerminal({ id, ativa, aoTerminar, aberta }: { id: string; ativa: boolean; aberta: boolean; aoTerminar: (id: string, codigo: number | null) => void }) {
  const caixa = useRef<HTMLDivElement>(null)
  const termo = useRef<Terminal | null>(null)
  const ajustar = useRef<(() => void) | null>(null)

  useEffect(() => {
    const term = new Terminal({ fontFamily: FONTE, fontSize: 13, cursorBlink: true, scrollback: 5000, theme: TEMA, allowProposedApi: false })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(caixa.current!)
    termo.current = term
    const ac = new AbortController()
    let vivo = true
    let acabou = false
    let offset = 0

    // Copiar: Ctrl+C com texto selecionado copia (sem texto, é o SIGINT de sempre); Ctrl+Shift+C copia sempre.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === 'keydown' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && (e.shiftKey || term.hasSelection())) {
        if (term.hasSelection()) void navigator.clipboard?.writeText(term.getSelection())
        return false
      }
      return true
    })

    // O tamanho: a tela se ajusta à gaveta e o servidor recebe as colunas e linhas novas (o shell redesenha).
    let ultimo = ''
    let adiar: ReturnType<typeof setTimeout> | undefined
    const enviarTamanho = () => {
      const t = `${term.cols}x${term.rows}`
      if (t === ultimo || acabou) return
      ultimo = t
      void terminalApi.tamanho(id, term.cols, term.rows)
    }
    const ajuste = () => {
      if (!caixa.current || caixa.current.offsetWidth < 40 || caixa.current.offsetHeight < 40) return
      try {
        fit.fit()
      } catch {
        return
      }
      clearTimeout(adiar)
      adiar = setTimeout(enviarTamanho, 120)
    }
    ajustar.current = ajuste
    const observador = new ResizeObserver(() => requestAnimationFrame(ajuste))
    observador.observe(caixa.current!)

    // A entrada: o que for digitado enquanto uma chamada voa vai junto na próxima, na ordem.
    let pendente = ''
    let enviando = false
    let avisou = false
    async function enviar() {
      enviando = true
      while (pendente && vivo && !acabou) {
        const lote = pendente.slice(0, LOTE)
        pendente = pendente.slice(lote.length)
        const r = await terminalApi.entrada(id, lote)
        if (!r.ok && !avisou && r.erro !== 'terminal-terminou') {
          avisou = true
          term.write(`\r\n\x1b[31m[não consegui enviar: ${r.mensagem}]\x1b[0m\r\n`)
        }
      }
      enviando = false
    }
    const aoDigitar = term.onData((d) => {
      pendente += d
      if (!enviando) void enviar()
    })

    // A saída: um fluxo NDJSON; cai e volta do último byte até o shell terminar ou a aba fechar.
    async function seguir() {
      while (vivo && !acabou) {
        try {
          const r = await fetch(`/api/terminais/${id}/saida?desde=${offset}`, { headers: cabecalhosDeEscrita(), signal: ac.signal })
          if (r.status === 401) {
            term.write('\r\n\x1b[31m[este navegador não está liberado para o terminal: falta a chave de escrita]\x1b[0m\r\n')
            return
          }
          if (r.status === 404) {
            acabou = true
            term.write('\r\n\x1b[2m[este terminal não existe mais no servidor (a web reiniciou?): feche a aba]\x1b[0m\r\n')
            aoTerminar(id, null)
            return
          }
          if (!r.ok || !r.body) throw new Error(String(r.status))
          const leitor = r.body.getReader()
          const dec = new TextDecoder()
          let resto = ''
          for (;;) {
            const { value, done } = await leitor.read()
            if (done) break
            resto += dec.decode(value, { stream: true })
            const partes = resto.split('\n')
            resto = partes.pop() ?? ''
            for (const p of partes) {
              if (!p.trim()) continue
              const l = JSON.parse(p) as Linha
              if (l.perdeu) {
                term.reset()
                offset = l.de ?? offset
              }
              if (l.dados) {
                const b = bytesDe(l.dados)
                term.write(b)
                offset = (l.de ?? offset) + b.length
              }
              if ('fim' in l) {
                acabou = true
                term.write(`\r\n\x1b[2m[o shell terminou${l.fim === null || l.fim === undefined ? '' : ` com código ${l.fim}`} — feche a aba]\x1b[0m\r\n`)
                aoTerminar(id, l.fim ?? null)
                return
              }
            }
          }
        } catch {
          if (ac.signal.aborted) return
        }
        await dormir(1000)
      }
    }
    void seguir()
    requestAnimationFrame(ajuste)

    return () => {
      vivo = false
      ac.abort()
      clearTimeout(adiar)
      observador.disconnect()
      aoDigitar.dispose()
      term.dispose()
      termo.current = null
      ajustar.current = null
    }
  }, [id])

  // A aba que passa a ser a ativa (ou a gaveta que abre) se ajusta ao espaço e leva o foco.
  useEffect(() => {
    if (!ativa || !aberta) return
    const t = setTimeout(() => {
      ajustar.current?.()
      termo.current?.focus()
    }, 60)
    return () => clearTimeout(t)
  }, [ativa, aberta])

  return <div className="terminal-aba" ref={caixa} hidden={!ativa} role="tabpanel" aria-label="Terminal" />
}

export function GavetaTerminal(p: { aberta: boolean; aoFechar: () => void }) {
  const [abas, setAbas] = useState<ResumoDoTerminal[]>([])
  const [ativa, setAtiva] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregou, setCarregou] = useState(false)
  const [criando, setCriando] = useState(false)
  const carregando = useRef(false)

  async function nova() {
    if (criando) return
    setCriando(true)
    setErro(null)
    const r = await terminalApi.criar(100, 30)
    setCriando(false)
    if (!r.ok) return setErro(r.mensagem)
    setAbas((a) => [...a, r.terminal])
    setAtiva(r.terminal.id)
  }

  // Na primeira abertura (e de novo enquanto a anterior falhou): retoma as abas que o servidor guarda; sem nenhuma, abre uma.
  useEffect(() => {
    if (!p.aberta || carregou || carregando.current) return
    carregando.current = true
    void (async () => {
      const r = await terminalApi.listar()
      carregando.current = false
      if (!r.ok) return setErro(r.mensagem)
      if (!r.disponivel) return setErro('O terminal só existe na VPS: este servidor não tem como abrir um shell.')
      setErro(null)
      setCarregou(true)
      if (r.terminais.length) {
        setAbas(r.terminais)
        setAtiva(r.terminais[0]!.id)
      } else await nova()
    })()
  }, [p.aberta, carregou])

  async function fechar(id: string) {
    await terminalApi.fechar(id)
    setAbas((a) => {
      const i = a.findIndex((x) => x.id === id)
      const resto = a.filter((x) => x.id !== id)
      if (ativa === id) setAtiva(resto[Math.min(i, resto.length - 1)]?.id ?? null)
      return resto
    })
  }
  const terminou = (id: string, codigo: number | null) => setAbas((a) => a.map((x) => (x.id === id ? { ...x, vivo: false, codigo } : x)))

  return (
    <>
      <div className="veu veu-terminal" aria-hidden="true" onClick={p.aoFechar} />
      <aside className="terminal-gaveta" id="terminal-gaveta" role="dialog" aria-modal="true" aria-label="Terminal" aria-hidden={!p.aberta}>
        <div className="gaveta-cab">
          <div>
            <h2>Terminal</h2>
            <span className="sub">na VPS · pasta projetos</span>
          </div>
          <button className="fechar" onClick={p.aoFechar} aria-label="Fechar o terminal" title="Fechar (os terminais continuam abertos no servidor)">
            Fechar
          </button>
        </div>
        <div className="terminal-abas" role="tablist" aria-label="Abas do terminal">
          {abas.map((a) => (
            <div key={a.id} className="terminal-aba-botao" role="presentation" data-ativa={a.id === ativa || undefined} data-vivo={a.vivo || undefined}>
              <button role="tab" aria-selected={a.id === ativa} onClick={() => setAtiva(a.id)} title={a.vivo ? a.titulo : `${a.titulo} (terminou)`}>
                {a.titulo}
              </button>
              <button className="terminal-aba-fechar" onClick={() => void fechar(a.id)} aria-label={`Fechar ${a.titulo}`} title="Fechar esta aba (encerra o shell)">
                ×
              </button>
            </div>
          ))}
          <button className="terminal-nova" onClick={() => void nova()} disabled={criando || !carregou} aria-label="Nova aba de terminal" title="Nova aba de terminal">
            +
          </button>
        </div>
        <div className="terminal-corpo">
          {abas.map((a) => (
            <AbaDoTerminal key={a.id} id={a.id} ativa={a.id === ativa} aberta={p.aberta} aoTerminar={terminou} />
          ))}
          {erro && (
            <div className="terminal-erro" role="alert">
              <strong>Não consegui abrir o terminal.</strong>
              <span>{erro}</span>
            </div>
          )}
          {!erro && carregou && abas.length === 0 && (
            <div className="terminal-vazio">
              <span>Nenhum terminal aberto.</span>
              <button className="botao" onClick={() => void nova()}>
                Novo terminal
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
