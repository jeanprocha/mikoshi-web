// O que a tela lê do servidor da fase 1: a lista (consultada de tempos em
// tempos), e cada atividade por SSE (estado, histórico desde o começo e tudo o
// que chegar depois). Os tipos são os do próprio servidor, só como tipo.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AmbienteDoConsole, ChatPrincipal, ConfigDeTasksDoAzure, DetalheDaTask, EstadoDeTasksDoAzure, TaskDaTela, TasksDoProjeto, ContextoDaConversa, Detalhe, EstadoDaVpn, ResultadoDoConsole, TabelaDoEsquema, EstadoDaConversa, Resumo, ResumoDoTerminal, ResumoProjeto } from '../../compartilhado/tipos.ts'
import type { Documento } from '../../compartilhado/tipos.ts'
import { type EventoCru, type Linha, Normalizador } from '../../compartilhado/linhas.ts'
import { registrarNomes } from './formatos.ts'
import type { PedidoDeTeste, Referencia, ReguaDaReferencia, ResumoDaRegua } from '../../compartilhado/teste.ts'
import { semServidor } from './login.ts'

export type Lista = { emCurso: Resumo[]; backlog: Resumo[] }
/** `alertaDeCadeia`: o servidor só o manda para atividade registrada de uma cadeia longa de achados de review. */
export type DetalheCompleto = Detalhe & { documentos: Documento[]; alertaDeCadeia?: string }

async function json<T>(caminho: string): Promise<T> {
  const r = await fetch(caminho, { headers: { accept: 'application/json' } })
  if (!r.ok) throw new Error(`${r.status} em ${caminho}`)
  return (await r.json()) as T
}

const LISTA_MS = 4000

/** A lista inteira, relida a cada poucos segundos; na VPS isso custa ~16 ms. */
export function useLista() {
  const [lista, setLista] = useState<Lista | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pedido, setPedido] = useState(0)
  useEffect(() => {
    let vivo = true
    const ler = () =>
      json<Lista>('/api/atividades')
        .then((l) => vivo && (setLista(l), setErro(null)))
        .catch((e: unknown) => vivo && setErro(String(e)))
    ler()
    const t = setInterval(ler, LISTA_MS)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [pedido])
  /** Relê agora (por exemplo, quando uma pergunta fecha e a ficha muda de grupo). */
  const reler = () => setPedido((n) => n + 1)
  return { lista, erro, reler }
}

export type Conexao = 'conectando' | 'ao-vivo' | 'reconectando'

/**
 * Uma atividade: o detalhe (com os documentos) e as linhas do histórico, já
 * normalizadas. O SSE manda o histórico inteiro a partir do zero e depois cada
 * evento novo; as atualizações são juntadas a cada 50 ms para a tela não
 * redesenhar uma vez por evento quando o histórico chega em rajada.
 */
export function useAtividade(slug: string | null) {
  const [detalhe, setDetalhe] = useState<DetalheCompleto | null>(null)
  const [linhas, setLinhas] = useState<readonly Linha[]>([])
  const [conexao, setConexao] = useState<Conexao>('conectando')
  const [erro, setErro] = useState<string | null>(null)
  /** seq a partir do qual as linhas chegaram ao vivo, depois da carga inicial. */
  const [desdeVivo, setDesdeVivo] = useState<number>(Infinity)
  const norm = useRef(new Normalizador())

  useEffect(() => {
    if (!slug) {
      // Na home não há atividade aberta: nada do que estava aberto continua na tela.
      setDetalhe(null)
      setLinhas([])
      setErro(null)
      return
    }
    let vivo = true
    norm.current = new Normalizador()
    setDetalhe(null)
    setLinhas([])
    setErro(null)
    setConexao('conectando')
    setDesdeVivo(Infinity)

    json<DetalheCompleto>(`/api/atividades/${slug}`)
      .then((d) => {
        if (!vivo) return
        setDetalhe(d)
        norm.current.nomesDasFases(new Map(d.atividade.fases.map((f) => [f.numero, f.nome])))
      })
      .catch((e: unknown) => vivo && setErro(String(e)))

    // Juntar por um temporizador curto, não por requestAnimationFrame: o quadro
    // de animação para numa aba em segundo plano, e as linhas ficavam represadas.
    let quadro: ReturnType<typeof setTimeout> | 0 = 0
    let ultimoSeq = -1
    const publicar = () => {
      quadro = 0
      if (vivo) setLinhas(norm.current.linhas)
    }
    const es = new EventSource(`/api/atividades/${slug}/eventos`)
    // A carga inicial termina quando o SSE fica um instante sem mandar nada:
    // o que chegar depois disso é "ao vivo" e ganha o destaque de chegada.
    let calma: ReturnType<typeof setTimeout> | undefined
    const marcarCarga = () => {
      clearTimeout(calma)
      calma = setTimeout(() => vivo && setDesdeVivo((d) => (d === Infinity ? ultimoSeq + 1 : d)), 400)
    }
    es.addEventListener('open', () => vivo && setConexao('ao-vivo'))
    es.addEventListener('error', () => vivo && setConexao('reconectando'))
    es.addEventListener('atividade', (m) => {
      if (!vivo) return
      const d = JSON.parse((m as MessageEvent).data) as Detalhe
      norm.current.nomesDasFases(new Map(d.atividade.fases.map((f) => [f.numero, f.nome])))
      setDetalhe((antes) => (antes ? { ...antes, ...d } : null))
      setConexao('ao-vivo')
    })
    es.addEventListener('evento', (m) => {
      if (!vivo) return
      const ev = JSON.parse((m as MessageEvent).data) as EventoCru
      ultimoSeq = Math.max(ultimoSeq, ev.seq)
      norm.current.empurrar(ev)
      marcarCarga()
      if (!quadro) quadro = setTimeout(publicar, 50)
    })
    es.addEventListener('reiniciar', () => {
      if (!vivo) return
      norm.current = new Normalizador()
      setLinhas([])
      setDesdeVivo(Infinity)
      json<DetalheCompleto>(`/api/atividades/${slug}`).then((d) => vivo && setDetalhe(d)).catch(() => {})
    })
    return () => {
      vivo = false
      clearTimeout(calma)
      if (quadro) clearTimeout(quadro)
      es.close()
    }
  }, [slug])

  return { detalhe, linhas, conexao, erro, desdeVivo }
}

// ------------------------------------------------------------------ a Conversa (30/10 e §11, docs/CONVERSA-NA-WEB.md)
/** O estado de uma Conversa (`GET /api/conversas/<chave>`), o mesmo que o SSE manda como `estado` — o tipo é do servidor (compartilhado/tipos.ts). */
export type { ContextoDaConversa, EstadoDaConversa } from '../../compartilhado/tipos.ts'

/** O que `useConversa` devolve: a coluna da Conversa recebe isto de quem a monta. */
export type DadosDaConversa = { estado: EstadoDaConversa | null; linhas: readonly Linha[]; conexao: Conexao; erro: string | null; desdeVivo: number }

/**
 * Uma Conversa pela CHAVE (`principal`, `ca-<slug>` ou um apelido): o estado e as linhas do jsonl `cp-<chave>`, pelo mesmo SSE
 * da atividade (`estado` em vez de `atividade`). Mesmo molde de `useAtividade`: junta as linhas a cada 50 ms e marca "ao vivo"
 * depois de 400 ms de calma.
 */
export function useConversa(apelido: string | null): DadosDaConversa {
  const [estado, setEstado] = useState<EstadoDaConversa | null>(null)
  const [linhas, setLinhas] = useState<readonly Linha[]>([])
  const [conexao, setConexao] = useState<Conexao>('conectando')
  const [erro, setErro] = useState<string | null>(null)
  const [desdeVivo, setDesdeVivo] = useState<number>(Infinity)
  const norm = useRef(new Normalizador())

  useEffect(() => {
    if (!apelido) {
      setEstado(null)
      setLinhas([])
      setErro(null)
      return
    }
    let vivo = true
    norm.current = new Normalizador()
    setEstado(null)
    setLinhas([])
    setErro(null)
    setConexao('conectando')
    setDesdeVivo(Infinity)
    json<EstadoDaConversa>(`/api/conversas/${apelido}`)
      .then((e) => vivo && setEstado(e))
      .catch((e: unknown) => vivo && setErro(String(e)))
    let quadro: ReturnType<typeof setTimeout> | 0 = 0
    let ultimoSeq = -1
    const publicar = () => {
      quadro = 0
      if (vivo) setLinhas(norm.current.linhas)
    }
    const es = new EventSource(`/api/conversas/${apelido}/eventos`)
    let calma: ReturnType<typeof setTimeout> | undefined
    const marcarCarga = () => {
      clearTimeout(calma)
      calma = setTimeout(() => vivo && setDesdeVivo((d) => (d === Infinity ? ultimoSeq + 1 : d)), 400)
    }
    es.addEventListener('open', () => vivo && setConexao('ao-vivo'))
    es.addEventListener('error', () => vivo && setConexao('reconectando'))
    es.addEventListener('estado', (m) => {
      if (!vivo) return
      setEstado(JSON.parse((m as MessageEvent).data) as EstadoDaConversa)
      setConexao('ao-vivo')
    })
    es.addEventListener('evento', (m) => {
      if (!vivo) return
      const ev = JSON.parse((m as MessageEvent).data) as EventoCru
      ultimoSeq = Math.max(ultimoSeq, ev.seq)
      norm.current.empurrar(ev)
      marcarCarga()
      if (!quadro) quadro = setTimeout(publicar, 50)
    })
    es.addEventListener('reiniciar', () => {
      if (!vivo) return
      norm.current = new Normalizador()
      setLinhas([])
      setDesdeVivo(Infinity)
    })
    return () => {
      vivo = false
      clearTimeout(calma)
      if (quadro) clearTimeout(quadro)
      es.close()
    }
  }, [apelido])

  return { estado, linhas, conexao, erro, desdeVivo }
}

/** As escritas da Conversa, pela chave: mensagem (com a etiqueta de contexto, §11 R2), parar, nova e modelo (a resposta ao cartão vai por `responder` com o `caminho` da conversa). */
export const conversaApi = {
  mensagem: (chave: string, texto: string, contexto: ContextoDaConversa | null = null, anexos: string[] = []) => escrever<{ entrega: string; subiu: boolean; /** A hora gravada na fila (compartilhado/mensagens-a-caminho.ts). */ em?: string }>(`/api/conversas/${chave}/mensagem`, { texto, ...(contexto ? { contexto } : {}), ...(anexos.length ? { anexos } : {}) }),
  /** Entrega um arquivo à VPS (corpo cru, o tipo no content-type) e devolve o id que a mensagem leva. */
  anexar: async (chave: string, arquivo: Blob, nome: string, tipo: string): Promise<Escrita<{ id: string; nome: string; tipo: string; tamanho: number }>> => {
    try {
      const r = await fetch(`/api/conversas/${chave}/anexos?nome=${encodeURIComponent(nome)}`, { method: 'POST', headers: { ...cabecalhosDeEscrita(), 'content-type': tipo }, body: arquivo })
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
      if (r.ok) return { ok: true, ...(j as { id: string; nome: string; tipo: string; tamanho: number }) }
      return { ok: false, erro: String(j.erro ?? r.status), mensagem: String(j.mensagem ?? 'O servidor recusou o anexo.') }
    } catch {
      return { ok: false, erro: 'rede', mensagem: semServidor() }
    }
  },
  parar: (chave: string) => escrever(`/api/conversas/${chave}/parar`, {}),
  nova: (chave: string) => escrever<{ sessionIdAnterior: string | null }>(`/api/conversas/${chave}/nova`, {}),
  modelo: (chave: string, modelo: 'opus' | 'sonnet') => escrever(`/api/conversas/${chave}/modelo`, { modelo })
}

// ------------------------------------------------------------------ as abas do chat principal (31/10)
/** A lista dos chats principais (lida sem chave, como as outras leituras), o "+" e o fechar (com a chave). */
export const chatsApi = {
  listar: async (): Promise<ChatPrincipal[]> => json<ChatPrincipal[]>('/api/chats'),
  /** A lista de chats: os abertos e os fechados (que reabrem). */
  listarTodos: async (): Promise<ChatPrincipal[]> => json<ChatPrincipal[]>('/api/chats?todos=1'),
  criar: () => escrever<{ chat: ChatPrincipal }>('/api/chats', {}),
  fechar: (chave: string) => escrever(`/api/conversas/${chave}/fechar`, {}),
  reabrir: (chave: string) => escrever(`/api/conversas/${chave}/reabrir`, {}),
  renomear: (chave: string, titulo: string) => escrever<{ titulo: string | null }>(`/api/conversas/${chave}/renomear`, { titulo }),
  excluir: (chave: string) => escrever(`/api/conversas/${chave}/excluir`, {})
}

// ------------------------------------------------------------------ a gaveta Banco (31/10)
/** O console SQL de leitura (servidor/console-banco.ts): tudo com a chave do navegador, inclusive a lista dos ambientes. */
/** Avisa o botão VPN que vale reler o estado (a gaveta Banco pode ter subido a VPN). */
export const EVENTO_VPN = 'mikoshi:vpn-mudou'

/** O botão VPN da atividade: o estado da VPN do projeto, ligar e desligar (tudo com a chave). */
export const vpnApi = {
  estado: async (apelido: string): Promise<{ ok: true; estado: EstadoDaVpn } | { ok: false; mensagem: string }> => {
    const r = await lerComChave<EstadoDaVpn>(`/api/projetos/${apelido}/vpn`)
    return r.ok ? { ok: true, estado: r.dados } : r
  },
  ligar: async (apelido: string) => comEstado(await escrever<EstadoDaVpn>(`/api/projetos/${apelido}/vpn/ligar`, {})),
  /** 13/12: com atividade em curso, o servidor recusa (`erro: 'atividade-viva'`) até a tela mandar a confirmação do Jean. */
  desligar: async (apelido: string, mesmoComAtividadeViva = false) =>
    comEstado(await escrever<EstadoDaVpn>(`/api/projetos/${apelido}/vpn/desligar`, mesmoComAtividadeViva ? { mesmoComAtividadeViva: true } : {})),
  /** O sinal de que o Jean está mexendo na tela: adia o prazo ocioso. Silencioso: falhar não vira erro na tela. */
  uso: (apelido: string) => escrever(`/api/projetos/${apelido}/vpn/uso`, {})
}
function comEstado(r: Escrita<EstadoDaVpn>): { ok: true; estado: EstadoDaVpn } | { ok: false; mensagem: string; erro: string } {
  if (!r.ok) return { ok: false, mensagem: r.mensagem, erro: r.erro }
  const { ok: _ok, ...estado } = r
  return { ok: true, estado }
}

export const bancoApi = {
  ambientes: async (apelido: string): Promise<{ ok: true; ambientes: AmbienteDoConsole[]; vpn: string } | { ok: false; erro: string; mensagem: string }> => {
    try {
      const r = await fetch(`/api/projetos/${apelido}/console-banco`, { headers: cabecalhosDeEscrita() })
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
      if (r.ok) return { ok: true, ambientes: (j.ambientes as AmbienteDoConsole[]) ?? [], vpn: String(j.vpn ?? 'nenhuma') }
      return { ok: false, erro: String(j.erro ?? r.status), mensagem: String(j.mensagem ?? 'O servidor recusou.') }
    } catch {
      return { ok: false, erro: 'rede', mensagem: semServidor() }
    }
  },
  esquema: (apelido: string, prefixo: string) => escrever<{ tabelas: TabelaDoEsquema[]; rede: string[] }>(`/api/projetos/${apelido}/console-banco/esquema`, { prefixo }),
  /** Leitura, ou a prévia de uma escrita; `gravar` grava a escrita que já teve prévia. */
  consulta: (apelido: string, prefixo: string, sql: string, gravar = false) => escrever<{ resultado: ResultadoDoConsole }>(`/api/projetos/${apelido}/console-banco/consulta`, gravar ? { prefixo, sql, gravar: true } : { prefixo, sql })
}

// ------------------------------------------------------------------ o terminal (31/10)
/**
 * O terminal da web (servidor/terminal.ts): shells na VPS. É acesso ao shell, então até a lista e a saída pedem a chave do
 * navegador liberado (o fluxo da saída é um `fetch` com o cabeçalho, em `GavetaTerminal.tsx`).
 */
export const terminalApi = {
  listar: async (): Promise<{ ok: true; disponivel: boolean; terminais: ResumoDoTerminal[] } | { ok: false; erro: string; mensagem: string }> => {
    try {
      const r = await fetch('/api/terminais', { headers: cabecalhosDeEscrita() })
      const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
      if (r.ok) return { ok: true, disponivel: j.disponivel === true, terminais: Array.isArray(j.terminais) ? (j.terminais as ResumoDoTerminal[]) : [] }
      return { ok: false, erro: String(j.erro ?? r.status), mensagem: String(j.mensagem ?? 'O servidor recusou.') }
    } catch {
      return { ok: false, erro: 'rede', mensagem: semServidor() }
    }
  },
  criar: (colunas: number, linhas: number) => escrever<{ terminal: ResumoDoTerminal }>('/api/terminais', { colunas, linhas }),
  entrada: (id: string, dados: string) => escrever(`/api/terminais/${id}/entrada`, { dados }),
  tamanho: (id: string, colunas: number, linhas: number) => escrever(`/api/terminais/${id}/tamanho`, { colunas, linhas }),
  fechar: (id: string) => escrever(`/api/terminais/${id}/fechar`, {})
}

// ------------------------------------------------------------------ relógio
// Um relógio só para a tela inteira, com um tique por segundo, compartilhado
// por todo componente que mostra tempo decorrido.
let agoraAtual = Date.now()
const ouvintes = new Set<() => void>()
setInterval(() => {
  agoraAtual = Date.now()
  for (const o of ouvintes) o()
}, 1000)
const assinar = (o: () => void) => (ouvintes.add(o), () => ouvintes.delete(o))
export const useAgora = () => useSyncExternalStore(assinar, () => agoraAtual)

// ------------------------------------------------------------------ resposta
export type CorpoResposta =
  /** `respostas` (item 15): as respostas às perguntas da SPEC que foram no cartão do ok, `{ [id]: texto }`; só com perguntas. */
  | { tipo: 'gate'; perguntaId: string; decisao: 'aprovar' | 'reprovar'; comentario: string; respostas?: Record<string, string> }
  | { tipo: 'pergunta'; perguntaId: string; opcao?: string; texto: string }

/** Entrega a resposta do Jean (fase 5). A recusa vem com a mensagem do servidor, pronta para mostrar. */
export async function responder(slug: string, corpo: CorpoResposta, caminho = `/api/atividades/${slug}/responder`): Promise<{ ok: true } | { ok: false; erro: string; mensagem: string }> {
  try {
    const r = await fetch(caminho, { method: 'POST', headers: cabecalhosDeEscrita(), body: JSON.stringify(corpo) })
    if (r.ok) return { ok: true }
    const j = (await r.json().catch(() => ({}))) as { erro?: string; mensagem?: string }
    return { ok: false, erro: j.erro ?? String(r.status), mensagem: j.mensagem ?? 'O servidor recusou a resposta.' }
  } catch {
    return { ok: false, erro: 'rede', mensagem: semServidor('A resposta não foi entregue.') }
  }
}

/** O "Derrubar preview" do cartão do merge: o sistema da branch cai antes da resposta. */
export async function derrubarPreview(slug: string): Promise<{ ok: true } | { ok: false; mensagem: string }> {
  try {
    const r = await fetch(`/api/atividades/${slug}/preview/derrubar`, { method: 'POST', headers: cabecalhosDeEscrita(), body: '{}' })
    if (r.ok) return { ok: true }
    const j = (await r.json().catch(() => ({}))) as { mensagem?: string }
    return { ok: false, mensagem: j.mensagem ?? 'O servidor recusou.' }
  } catch {
    return { ok: false, mensagem: semServidor() }
  }
}

// ------------------------------------------------------------------ projetos (home)
const PROJETOS_MS = 4000

/** Os projetos com o estado da Arquiteta em cada um, relidos como a lista. */
export function useProjetos() {
  const [projetos, setProjetos] = useState<ResumoProjeto[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pedido, setPedido] = useState(0)
  useEffect(() => {
    let vivo = true
    const ler = () =>
      json<ResumoProjeto[]>('/api/projetos')
        .then((p) => {
          if (!vivo) return
          registrarNomes(p)
          setProjetos(p)
          setErro(null)
        })
        .catch((e: unknown) => vivo && setErro(String(e)))
    ler()
    const t = setInterval(ler, PROJETOS_MS)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [pedido])
  return { projetos, erro, reler: () => setPedido((n) => n + 1) }
}

/** Entrega um pedido novo à Arquiteta do projeto. A recusa vem com a mensagem do servidor. */
export async function abrirAtividade(apelido: string, pedido: string, teste?: PedidoDeTeste): Promise<{ ok: true; em: string; onboarding: boolean; slug: string | null } | { ok: false; erro: string; mensagem: string }> {
  try {
    // G30: com `teste` o servidor usa o pedido.md da referência (o `pedido` daqui é só o que a tela mostrou).
    const r = await fetch(`/api/projetos/${apelido}/atividades`, { method: 'POST', headers: cabecalhosDeEscrita(), body: JSON.stringify({ pedido, ...(teste ? { teste } : {}) }) })
    const j = (await r.json().catch(() => ({}))) as { em?: string; erro?: string; mensagem?: string; onboarding?: boolean; slug?: string }
    if (r.ok) return { ok: true, em: j.em ?? new Date().toISOString(), onboarding: j.onboarding === true, slug: typeof j.slug === 'string' ? j.slug : null }
    return { ok: false, erro: j.erro ?? String(r.status), mensagem: j.mensagem ?? 'O servidor recusou o pedido.' }
  } catch {
    return { ok: false, erro: 'rede', mensagem: semServidor('O pedido não foi entregue.') }
  }
}

// ------------------------------------------------------------------ chave de escrita
// A chave deste navegador (servidor/chaves.ts). Gerada aqui, guardada só aqui;
// a VPS guarda o hash, posto lá pelo Jean com o comando que a tela mostra.
const CHAVE = 'mikoshi-web:chave'
let chaveEmMemoria: string | null = null

export function chaveDoNavegador(): string {
  try {
    const salva = localStorage.getItem(CHAVE)
    if (salva && /^[0-9a-f]{64}$/.test(salva)) return salva
  } catch {
    /* sem armazenamento: a chave vale só enquanto a página estiver aberta */
  }
  if (!chaveEmMemoria) {
    const b = new Uint8Array(32)
    crypto.getRandomValues(b)
    chaveEmMemoria = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  }
  try {
    localStorage.setItem(CHAVE, chaveEmMemoria)
  } catch {
    /* idem */
  }
  return chaveEmMemoria
}

/** O sha256 da chave, que é o que vai no comando de liberar. `null` sem contexto seguro. */
export async function hashDaChave(): Promise<string | null> {
  if (!crypto.subtle) return null
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chaveDoNavegador()))
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

export function cabecalhosDeEscrita(): Record<string, string> {
  return { 'content-type': 'application/json', 'x-mikoshi-chave': chaveDoNavegador() }
}

/** Se este navegador pode escrever. Relê a cada `intervaloMs` enquanto não pode. */
export function useChave(intervaloMs = 4000) {
  const [estado, setEstado] = useState<{ liberado: boolean; nome: string | null } | null>(null)
  const [pedido, setPedido] = useState(0)
  useEffect(() => {
    let vivo = true
    let t: ReturnType<typeof setTimeout> | undefined
    const ler = () =>
      fetch('/api/chave', { headers: { 'x-mikoshi-chave': chaveDoNavegador() } })
        .then((r) => r.json() as Promise<{ liberado: boolean; nome: string | null }>)
        .then((e) => {
          if (!vivo) return
          setEstado(e)
          if (!e.liberado) t = setTimeout(ler, intervaloMs)
        })
        .catch(() => vivo && (t = setTimeout(ler, intervaloMs)))
    ler()
    return () => {
      vivo = false
      clearTimeout(t)
    }
  }, [pedido])
  return { estado, reler: () => setPedido((n) => n + 1) }
}

// ------------------------------------------------------------------ escritas da configuração
export type Escrita<T = Record<string, unknown>> = ({ ok: true } & T) | { ok: false; erro: string; mensagem: string }

/** Uma escrita com a chave do navegador. A recusa vem com a mensagem do servidor. */
export async function escrever<T = Record<string, unknown>>(caminho: string, corpo: unknown): Promise<Escrita<T>> {
  try {
    const r = await fetch(caminho, { method: 'POST', headers: cabecalhosDeEscrita(), body: JSON.stringify(corpo) })
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (r.ok) return { ok: true, ...(j as T) }
    return { ok: false, erro: String(j.erro ?? r.status), mensagem: String(j.mensagem ?? 'O servidor recusou.') }
  } catch {
    return { ok: false, erro: 'rede', mensagem: semServidor() }
  }
}

/** Uma leitura que precisa da chave (a lista de repositórios usa o token do projeto). */
export async function lerComChave<T>(caminho: string): Promise<{ ok: true; dados: T } | { ok: false; mensagem: string }> {
  try {
    const r = await fetch(caminho, { headers: { 'x-mikoshi-chave': chaveDoNavegador(), accept: 'application/json' } })
    const j = await r.json().catch(() => ({}))
    return r.ok ? { ok: true, dados: j as T } : { ok: false, mensagem: String((j as { mensagem?: string }).mensagem ?? r.status) }
  } catch {
    return { ok: false, mensagem: semServidor() }
  }
}

// ------------------------------------------------------------------ modo teste (G30)

/**
 * As referências que a tela oferece em "Rodada de teste". Lidas só quando o modo é ligado (`ligado`): quem nunca usa o
 * modo teste não paga a leitura da pasta. `erro` quando o servidor não respondeu; lista vazia quando a pasta não tem nenhuma.
 */
export function useReferencias(ligado: boolean) {
  const [referencias, setReferencias] = useState<Referencia[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => {
    if (!ligado || referencias) return
    let vivo = true
    json<Referencia[]>('/api/referencias')
      .then((r) => vivo && (setReferencias(r), setErro(null)))
      .catch((e: unknown) => vivo && setErro(String(e)))
    return () => {
      vivo = false
    }
  }, [ligado, referencias])
  return { referencias, erro }
}

/** A página Régua: as referências com rodada (`referencia` ausente) ou a régua de uma delas. Relida a cada 10 s: uma rodada pode estar medindo. */
export function useRegua(referencia: string | null) {
  const [lista, setLista] = useState<ResumoDaRegua[] | null>(null)
  const [regua, setRegua] = useState<ReguaDaReferencia | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    setErro(null)
    const ler = () =>
      referencia
        ? json<ReguaDaReferencia>(`/api/regua/${encodeURIComponent(referencia)}`)
            .then((r) => vivo && (setRegua(r), setErro(null)))
            .catch((e: unknown) => vivo && (setRegua(null), setErro(String(e))))
        : json<ResumoDaRegua[]>('/api/regua')
            .then((l) => vivo && (setLista(l), setErro(null)))
            .catch((e: unknown) => vivo && setErro(String(e)))
    if (referencia) setRegua(null)
    ler()
    const t = setInterval(ler, 10_000)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [referencia])
  return { lista, regua, erro }
}

/** O `MEDICAO.md` ou o `JUIZ.md` de uma rodada, para o leitor mono da página Régua. */
export async function lerDocumentoDaRodada(referencia: string, rodada: number, nome: string): Promise<{ nome: string; conteudo: string; cortado: boolean } | null> {
  try {
    return await json<{ nome: string; conteudo: string; cortado: boolean }>(`/api/regua/${encodeURIComponent(referencia)}/rodada-${rodada}/${nome}`)
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ as tasks do projeto (21/11/2026)
// A leitura não pede chave (como `/api/atividades`); as escritas passam por `escrever` (levam a chave do navegador) e o servidor as
// entrega ao comando da ponte, que é quem recusa uma transição inválida.

/** As tasks de um projeto, relidas na mesma cadência da lista. */
/** `null` quando não há projeto na tela (a home, a Régua): não lê nada. */
export function useTasksDoProjeto(apelido: string | null) {
  // O apelido vai junto do dado: `recarregar` refaz o efeito e não pode apagar a lista (a tela piscaria "Carregando"), mas a troca de projeto sim.
  const [lido, setLido] = useState<{ apelido: string; dados: TasksDoProjeto } | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pedido, setPedido] = useState(0)
  useEffect(() => {
    if (apelido === null) return
    let vivo = true
    setErro(null)
    const ler = () =>
      json<TasksDoProjeto>(`/api/projetos/${apelido}/tasks`)
        .then((d) => vivo && (setLido({ apelido, dados: d }), setErro(null)))
        .catch((e: unknown) => vivo && setErro(String(e)))
    ler()
    const t = setInterval(ler, LISTA_MS)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [apelido, pedido])
  return { dados: lido?.apelido === apelido ? lido.dados : null, erro, recarregar: () => setPedido((n) => n + 1) }
}

/** O detalhe de uma task (pedido, SPEC, retrato do Azure, eventos). */
export const detalheDaTask = (apelido: string, id: string) => json<DetalheDaTask>(`/api/projetos/${apelido}/tasks/${encodeURIComponent(id)}`)

type TaskGravada = { task: TaskDaTela }
export const criarTask = (apelido: string, corpo: { titulo: string; pedido?: string; pai?: string }) => escrever<TaskGravada>(`/api/projetos/${apelido}/tasks`, corpo)
export const comentarNaTask = (apelido: string, id: string, texto: string) => escrever<TaskGravada>(`/api/projetos/${apelido}/tasks/${encodeURIComponent(id)}/comentar`, { texto })
export const mudarStatusDaTask = (apelido: string, id: string, para: 'nova' | 'pendencia' | 'bloqueada' | 'cancelada' | 'finalizada', motivo?: string) =>
  escrever<TaskGravada>(`/api/projetos/${apelido}/tasks/${encodeURIComponent(id)}/status`, { para, ...(motivo ? { motivo } : {}) })
/** 21/11: a resposta do dono às perguntas da PO: grava o comentário e devolve a task a `nova` (a PO lê a resposta na próxima rodada). */
export const responderAPo = (apelido: string, id: string, texto: string) => escrever<TaskGravada>(`/api/projetos/${apelido}/tasks/${encodeURIComponent(id)}/responder`, { texto })
/** Entrega a task aberta à Arquiteta: o servidor abre a atividade pela SPEC e a liga à task. `slug` é a atividade aberta. */
/** Iniciar agora uma task REGISTRADA (sem SPEC): o texto dela vai como pedido, pelo fluxo de sempre, e a atividade aberta fica ligada à task. */
export const iniciarTask = (apelido: string, id: string) => escrever<TaskGravada & { slug: string }>(`/api/projetos/${apelido}/tasks/${encodeURIComponent(id)}/iniciar`, {})
/** A atividade só registrada vira uma task nova, que entra na fila da PO. */
export const registrarAtividadeComoTask = (apelido: string, slug: string) => escrever<TaskGravada>(`/api/projetos/${apelido}/tasks`, { atividade: slug })
export const entregarTask = (apelido: string, id: string) => escrever<TaskGravada & { slug: string }>(`/api/projetos/${apelido}/tasks/${encodeURIComponent(id)}/entregar`, {})

/**
 * As tasks de TODOS os projetos (a Principal), relidas na cadência da lista. Sem chave, como `/api/atividades`. `recarregar` refaz já
 * e não apaga o que está na tela (senão a home piscaria "Carregando" a cada gravação).
 */
export function useTasks() {
  const [dados, setDados] = useState<TasksDoProjeto[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pedido, setPedido] = useState(0)
  useEffect(() => {
    let vivo = true
    const ler = () =>
      json<{ projetos: TasksDoProjeto[] }>('/api/tasks')
        .then((d) => vivo && (setDados(d.projetos), setErro(null)))
        .catch((e: unknown) => vivo && setErro(String(e)))
    ler()
    const t = setInterval(ler, LISTA_MS)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [pedido])
  return { dados, erro, recarregar: () => setPedido((n) => n + 1) }
}

// As tasks do Azure de um projeto (Configuração). A leitura pede a chave (a organização e o estado da leitura são do projeto); as escritas, também.
export const lerTasksDoAzure = (apelido: string) => lerComChave<EstadoDeTasksDoAzure>(`/api/projetos/${apelido}/tasks-azure`)
export const salvarTasksDoAzure = (apelido: string, config: ConfigDeTasksDoAzure) => escrever<{ config: ConfigDeTasksDoAzure }>(`/api/projetos/${apelido}/tasks-azure`, config)
export type LeituraDoAzure = { cards: number; atualizadas: string[] }
export const sincronizarTasksDoAzure = (apelido: string) => escrever<LeituraDoAzure>(`/api/projetos/${apelido}/tasks-azure/sincronizar`, {})
