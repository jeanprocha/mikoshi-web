// O terminal da web (31/10): shells de verdade na VPS, abertos pela web, na pasta `~/projetos`, com várias abas. A tela é a
// gaveta Terminal (web/src/GavetaTerminal.tsx, xterm.js); este módulo é o lado do servidor.
//
// Por que assim: o servidor da web não tem dependência de execução (a VPS não roda `npm install`), então nada de node-pty nem de
// WebSocket. O shell roda dentro de um PTY aberto por um ajudante em Python (`terminal-pty.py`, só a biblioteca padrão); o
// navegador LÊ por um fluxo NDJSON (`GET …/saida`, com `fetch`, para poder mandar a chave no cabeçalho) e ESCREVE por POST
// (`entrada`, `tamanho`, `fechar`). A sessão mora no servidor: fechar a gaveta ou recarregar a página não a mata, e o navegador
// retoma de onde parou (`?desde=<byte>`) com o que o servidor guardou (256 KB por sessão). Reiniciar a web (um deploy) fecha
// todas — o ajudante vê o stdin fechar e derruba o shell.
//
// É acesso ao shell da VPS como o usuário da plataforma: TODAS as rotas, leitura inclusive, pedem a chave do navegador
// liberado (a mesma das escritas) e a mesma origem. Sem a chave, nada abre e nada sai.

import { type ChildProcess, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ResumoDoTerminal } from '../compartilhado/tipos.ts'

export const MAX_TERMINAIS = 8
/** Quanto de saída cada sessão guarda para quem reconecta. */
export const TETO_DO_BUFFER = 256 * 1024
/** O teto do que o navegador manda numa chamada de entrada (uma colagem grande cabe). */
export const LIMITE_ENTRADA = 64 * 1024

/** O que o servidor precisa de um shell em PTY; o ajudante em Python é a implementação de verdade, o teste passa um falso. */
export type ProcessoPty = {
  escrever: (dados: Buffer) => void
  redimensionar: (colunas: number, linhas: number) => void
  matar: () => void
  aoSaida: (cb: (dados: Buffer) => void) => void
  /** `codigo` é o do shell; `null` quando ele nem abriu. */
  aoFim: (cb: (codigo: number | null) => void) => void
}
export type CriadorDePty = (o: { pasta: string; colunas: number; linhas: number }) => ProcessoPty

const AJUDANTE = fileURLToPath(new URL('./terminal-pty.py', import.meta.url))

/** O criador de verdade: só onde há `python3` com `pty` (Linux, a VPS); fora dela, `null` e o terminal responde 503. */
export function criadorDePtyDeVerdade(): CriadorDePty | null {
  if (process.platform !== 'linux') return null
  const shell = existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh'
  return ({ pasta, colunas, linhas }) => {
    const filho: ChildProcess = spawn('python3', [AJUDANTE, String(colunas), String(linhas), pasta, shell, '-l'], { stdio: ['pipe', 'pipe', 'pipe', 'pipe'] })
    let aoSaida: ((d: Buffer) => void) | null = null
    let aoFim: ((c: number | null) => void) | null = null
    let terminou = false
    const terminar = (codigo: number | null) => {
      if (terminou) return
      terminou = true
      aoFim?.(codigo)
    }
    filho.stdout?.on('data', (d: Buffer) => aoSaida?.(d))
    // O que o ajudante reclama (python sem pty, comando que não abriu) vira texto no próprio terminal.
    filho.stderr?.on('data', (d: Buffer) => aoSaida?.(Buffer.from(`\r\n[terminal] ${d.toString('utf8').trim()}\r\n`)))
    filho.on('error', (e) => {
      aoSaida?.(Buffer.from(`\r\n[terminal] não consegui abrir o shell: ${e.message}\r\n`))
      terminar(null)
    })
    filho.on('close', (codigo) => terminar(codigo))
    // Escrever num pipe que acabou de fechar levanta EPIPE: o terminal já terminou, o erro não é novidade.
    for (const s of [filho.stdin, filho.stdio[3]]) s?.on('error', () => undefined)
    return {
      escrever: (d) => void filho.stdin?.write(d),
      redimensionar: (c, l) => void (filho.stdio[3] as NodeJS.WritableStream | null)?.write(`${c} ${l}\n`),
      matar: () => {
        filho.stdin?.end()
        // O ajudante manda SIGHUP ao grupo e, se o shell resistir, SIGKILL depois de 3 s; este kill é a rede de baixo.
        setTimeout(() => !terminou && filho.kill('SIGKILL'), 6000).unref()
      },
      aoSaida: (cb) => (aoSaida = cb),
      aoFim: (cb) => (aoFim = cb)
    }
  }
}

export type { ResumoDoTerminal }

type Ouvinte = { dados: (de: number, d: Buffer) => void; fim: (codigo: number | null) => void }

class Sessao {
  readonly id = `t${randomBytes(4).toString('hex')}`
  readonly criadoEm = new Date().toISOString()
  vivo = true
  codigo: number | null = null
  /** O que o shell escreveu: os últimos TETO bytes; `inicio` é o deslocamento absoluto do primeiro byte guardado. */
  private pedacos: Buffer[] = []
  private guardado = 0
  inicio = 0
  total = 0
  private ouvintes = new Set<Ouvinte>()

  readonly titulo: string
  colunas: number
  linhas: number
  readonly processo: ProcessoPty
  private teto: number

  constructor(titulo: string, colunas: number, linhas: number, processo: ProcessoPty, teto: number) {
    this.titulo = titulo
    this.colunas = colunas
    this.linhas = linhas
    this.processo = processo
    this.teto = teto
    processo.aoSaida((d) => this.saida(d))
    processo.aoFim((c) => this.terminou(c))
  }

  private saida(d: Buffer) {
    if (d.length === 0) return
    const de = this.total
    this.pedacos.push(d)
    this.guardado += d.length
    this.total += d.length
    while (this.guardado > this.teto && this.pedacos.length > 1) {
      const fora = this.pedacos.shift()!
      this.guardado -= fora.length
      this.inicio += fora.length
    }
    for (const o of this.ouvintes) o.dados(de, d)
  }

  private terminou(codigo: number | null) {
    if (!this.vivo) return
    this.vivo = false
    this.codigo = codigo
    for (const o of this.ouvintes) o.fim(codigo)
  }

  /** O que o servidor tem a partir de `desde`: `perdeu` quando o começo já saiu do buffer (a tela recomeça do que ficou). */
  ler(desde: number): { perdeu: boolean; de: number; dados: Buffer } {
    const todos = Buffer.concat(this.pedacos)
    const de = Math.max(desde, this.inicio)
    return { perdeu: desde < this.inicio, de, dados: todos.subarray(Math.min(todos.length, de - this.inicio)) }
  }

  ouvir(o: Ouvinte): () => void {
    this.ouvintes.add(o)
    return () => this.ouvintes.delete(o)
  }

  resumo(): ResumoDoTerminal {
    return { id: this.id, titulo: this.titulo, criadoEm: this.criadoEm, colunas: this.colunas, linhas: this.linhas, vivo: this.vivo, codigo: this.codigo }
  }
}

/**
 * Um shell de brinquedo, só para a simulação do desenvolvimento (`scripts/simular-ao-vivo.ts`): mostra um prompt, ecoa o que se
 * digita e responde cada linha. Existe para a tela do terminal ser vista no PC, onde não há PTY; na VPS o shell é de verdade.
 */
export function criadorDePtyDeSimulacao(): CriadorDePty {
  const prompt = '\x1b[32mjean@vps\x1b[0m:\x1b[34m~/projetos\x1b[0m$ '
  return ({ colunas, linhas }) => {
    let saida: ((d: Buffer) => void) | null = null
    let fim: ((c: number | null) => void) | null = null
    let linha = ''
    const escreve = (t: string) => saida?.(Buffer.from(t))
    setTimeout(() => escreve(`\x1b[2m(terminal de simulação: não é um shell de verdade; ${colunas}x${linhas})\x1b[0m\r\n${prompt}`), 20)
    return {
      escrever(d) {
        for (const c of d.toString('utf8')) {
          if (c === '\r') {
            escreve('\r\n')
            if (linha.trim() === 'exit') return void fim?.(0)
            if (linha.trim()) escreve(`você digitou: ${linha}\r\n`)
            linha = ''
            escreve(prompt)
          } else if (c === '\x7f') {
            if (linha) {
              linha = linha.slice(0, -1)
              escreve('\b \b')
            }
          } else if (c >= ' ') {
            linha += c
            escreve(c)
          }
        }
      },
      redimensionar: (c, l) => escreve(`\x1b[2m[${c}x${l}]\x1b[0m`),
      matar: () => fim?.(0),
      aoSaida: (cb) => (saida = cb),
      aoFim: (cb) => (fim = cb)
    }
  }
}

export type RecusaDoTerminal = { ok: false; status: 400 | 404 | 409 | 503; codigo: string; mensagem: string }
export const recusaDoTerminal = (status: RecusaDoTerminal['status'], codigo: string, mensagem: string): RecusaDoTerminal => ({ ok: false, status, codigo, mensagem })
const recusa = recusaDoTerminal

const SEM_PTY = 'O terminal só existe na VPS: este servidor não tem como abrir um shell (precisa de Linux com python3).'
export const inteiro = (v: unknown, min: number, max: number, padrao: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : padrao)

export class Terminais {
  private sessoes = new Map<string, Sessao>()
  private contador = 0

  private criador: CriadorDePty | null
  private pasta: string
  private teto: number

  /** `pasta`: onde os shells nascem (`~/projetos`); `teto`: o buffer por sessão (o teste o encolhe). */
  constructor(criador: CriadorDePty | null, pasta: string, teto = TETO_DO_BUFFER) {
    this.criador = criador
    this.pasta = pasta
    this.teto = teto
  }

  disponivel = () => this.criador !== null

  listar(): ResumoDoTerminal[] {
    return [...this.sessoes.values()].map((s) => s.resumo())
  }

  criar(dados: { colunas?: unknown; linhas?: unknown }): { ok: true; terminal: ResumoDoTerminal } | RecusaDoTerminal {
    if (!this.criador) return recusa(503, 'sem-terminal', SEM_PTY)
    if (this.sessoes.size >= MAX_TERMINAIS) return recusa(409, 'terminais-demais', `Já há ${MAX_TERMINAIS} terminais abertos: feche algum.`)
    const colunas = inteiro(dados.colunas, 10, 500, 80)
    const linhas = inteiro(dados.linhas, 3, 200, 24)
    const processo = this.criador({ pasta: this.pasta, colunas, linhas })
    const s = new Sessao(`terminal ${++this.contador}`, colunas, linhas, processo, this.teto)
    this.sessoes.set(s.id, s)
    return { ok: true, terminal: s.resumo() }
  }

  private sessao(id: string): Sessao | null {
    return this.sessoes.get(id) ?? null
  }

  existe = (id: string) => this.sessoes.has(id)

  entrada(id: string, dados: Buffer): { ok: true } | RecusaDoTerminal {
    const s = this.sessao(id)
    if (!s) return recusa(404, 'terminal-inexistente', 'Terminal não encontrado.')
    if (!s.vivo) return recusa(409, 'terminal-terminou', 'Este terminal já terminou. Feche a aba e abra outra.')
    s.processo.escrever(dados)
    return { ok: true }
  }

  tamanho(id: string, dados: { colunas?: unknown; linhas?: unknown }): { ok: true } | RecusaDoTerminal {
    const s = this.sessao(id)
    if (!s) return recusa(404, 'terminal-inexistente', 'Terminal não encontrado.')
    s.colunas = inteiro(dados.colunas, 10, 500, s.colunas)
    s.linhas = inteiro(dados.linhas, 3, 200, s.linhas)
    if (s.vivo) s.processo.redimensionar(s.colunas, s.linhas)
    return { ok: true }
  }

  fechar(id: string): { ok: true } | RecusaDoTerminal {
    const s = this.sessao(id)
    if (!s) return recusa(404, 'terminal-inexistente', 'Terminal não encontrado.')
    if (s.vivo) s.processo.matar()
    this.sessoes.delete(id)
    return { ok: true }
  }

  fecharTodos() {
    for (const id of [...this.sessoes.keys()]) this.fechar(id)
  }

  /**
   * O fluxo de saída de um terminal, como linhas NDJSON: `{perdeu, de}` quando o começo saiu do buffer, `{de, dados}` (base64)
   * com o que há e depois com o que chega, `{fim: codigo}` quando o shell termina. `escrever` devolve `false` quando o cliente foi
   * embora. Devolve a função que desliga o fluxo, ou `null` se o terminal não existe.
   */
  seguir(id: string, desde: number, escrever: (linha: string) => boolean, aoTerminar: () => void): (() => void) | null {
    const s = this.sessao(id)
    if (!s) return null
    const linha = (o: unknown) => escrever(JSON.stringify(o) + '\n')
    const guardado = s.ler(desde)
    if (guardado.perdeu) linha({ perdeu: true, de: guardado.de })
    if (guardado.dados.length) linha({ de: guardado.de, dados: guardado.dados.toString('base64') })
    if (!s.vivo) {
      linha({ fim: s.codigo })
      aoTerminar()
      return () => undefined
    }
    return s.ouvir({
      dados: (de, d) => void linha({ de, dados: d.toString('base64') }),
      fim: (codigo) => {
        linha({ fim: codigo })
        aoTerminar()
      }
    })
  }
}

/** A pasta onde os shells nascem: `<raiz>/projetos`, ou a própria raiz se ela não existe. */
export const pastaDosTerminais = (raiz: string) => (existsSync(join(raiz, 'projetos')) ? join(raiz, 'projetos') : raiz)
