// 21/12/2026: as imagens e os anexos de um card do Azure. O retrato de um card é lido por agentes que não abrem endereço remoto: uma imagem
// colada no comentário aparecia como `![x](https://dev.azure.com/...)` (ou sumia, no HTML) e o que ela mostrava se perdia. Aqui o arquivo é
// baixado para o disco e o texto do retrato aponta para o caminho local.
//
// O token do Azure só sai para `https://dev.azure.com/<organização>/...` e `https://<organização>.visualstudio.com/...`. O Azure pode
// responder ao anexo com um redirecionamento para um armazenamento de arquivos: ele é seguido UMA vez, só em https e SEM o cabeçalho de
// autorização (o token nunca viaja para um host que não é o do Azure DevOps).

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AnexoDoCard } from './azure.ts'

export const LIMITE_POR_ARQUIVO = 15 * 1024 * 1024
export const LIMITE_POR_CARD = 150 * 1024 * 1024
export const PRAZO_POR_ARQUIVO_MS = 30_000
/**
 * O tempo que os downloads de UM card podem gastar. O ciclo de 5 minutos tem o prazo de 20 s para começar a ler cards de referência
 * (`PRAZO_DAS_REFERENCIAS_MS`), conferido ANTES de cada card: um card que começou dentro do prazo termina os próprios anexos, mas nunca passa
 * destes 60 s, então a leitura inteira fica em torno de 20 s + 60 s + o card que vem em seguida, e o botão "sincronizar" (que espera a
 * mesma trava) não fica preso por minutos. O que não coube no orçamento é falha TRANSITÓRIA: o card não guarda a marca e a próxima leitura
 * continua de onde parou (o arquivo já baixado não é baixado de novo).
 */
export const ORCAMENTO_DOS_ANEXOS_MS = 60_000

const VIDEO = new Set(['mp4', 'mov', 'avi', 'mkv', 'webm'])
const AUDIO = new Set(['mp3', 'wav', 'm4a'])
/** Baixados (podem servir a uma pessoa), mas um agente não os abre direto. */
const NAO_ABRE = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'zip', 'rar', '7z', 'gz', 'tgz', 'tar', 'bz2', 'xz', 'exe', 'msi', 'dll', 'bin', 'iso', 'dmg', 'bak', 'mdb', 'accdb', 'pbix'])
const TIPOS_DE_IMAGEM: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/svg+xml': 'svg' }

export const MOTIVO_NAO_ABRE = 'baixado, formato que os agentes não abrem direto'
export const MOTIVO_EXTERNA = 'imagem externa, não baixada'

/** Onde o arquivo apareceu: o texto vai tal e qual para a seção do retrato. */
export type Referencia = {
  /** O guid do anexo quando o endereço o traz; senão o endereço inteiro. Dois lugares que citam o mesmo arquivo viram uma referência só. */
  chave: string
  url: string
  nome: string
  fontes: string[]
  tamanhoConhecido: number | null
  /** Veio de `<img>` ou `![](...)` no texto (a que vira `[imagem: ...]`), em vez de só do anexo do card. */
  deImagem: boolean
}

export type ArquivoDoCard = Referencia & {
  /** Só quando o arquivo está no disco. */
  caminho: string | null
  bytes: number | null
  lido: boolean
  /** O que faltou (ou o aviso, no baixado que o agente não abre). `null` quando lido. */
  motivo: string | null
  /** Falha passageira (rede, tempo, 5xx): a leitura do card não pode ser dada como terminada. */
  transitorio: boolean
}

// ------------------------------------------------------------------ nomes e endereços

const GUID = /\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i

export const guidDe = (url: string): string | null => GUID.exec(url)?.[1]?.toLowerCase() ?? null
const chaveDe = (url: string) => guidDe(url) ?? `u:${url}`
/** Os 8 primeiros caracteres do guid (ou do hash do endereço, quando não há guid) abrem o nome do arquivo no disco. */
const prefixoDe = (url: string) => (guidDe(url) ?? createHash('sha1').update(url).digest('hex')).slice(0, 8)

/** Só `[A-Za-z0-9._-]`, até 80 caracteres e nunca caminho: o nome vem de gente e vira nome de arquivo no servidor. */
export function nomeSaneado(nome: string): string {
  const base = nome.split(/[\\/]/).pop() ?? ''
  let n = base.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_')
  if (!n || /^_*$/.test(n)) n = 'arquivo'
  if (n.length > 80) {
    const ponto = n.lastIndexOf('.')
    const ext = ponto > 0 && n.length - ponto <= 11 ? n.slice(ponto) : ''
    n = `${n.slice(0, 80 - ext.length)}${ext}`
  }
  return n
}

const extensaoDe = (nome: string) => {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(nome)
  return m ? m[1]!.toLowerCase() : ''
}

/** O endereço só serve ao token se for do Azure DevOps da organização do projeto, em https e sem porta nem credencial embutida. */
export function enderecoDoAzure(url: string, organizacao: string): URL | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null
  const org = organizacao.toLowerCase()
  const host = u.hostname.toLowerCase()
  if (host === 'dev.azure.com') return u.pathname.toLowerCase().startsWith(`/${org}/`) ? u : null
  if (host === `${org}.visualstudio.com`) return u
  return null
}

// ------------------------------------------------------------------ achar as imagens no texto

const IMG_HTML = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi
const IMG_MD = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
const entidade = (s: string) => s.replace(/&amp;/g, '&').replace(/&#38;/g, '&').replace(/&quot;/g, '"')

function nomeDoEndereco(url: string, alt: string): string {
  try {
    const f = new URL(url).searchParams.get('fileName')
    if (f) return f
  } catch {
    // data: ou endereço torto
  }
  return /\.[A-Za-z0-9]{1,8}$/.test(alt.trim()) ? alt.trim() : ''
}

/** As imagens que o texto (HTML ou Markdown, como o Azure guardou) cita, na ordem em que aparecem. */
export function imagensDoTexto(cru: string): { url: string; nome: string }[] {
  const achadas: { i: number; url: string; nome: string }[] = []
  for (const m of cru.matchAll(IMG_HTML)) {
    const url = entidade((m[1] ?? m[2] ?? '').trim())
    achadas.push({ i: m.index!, url, nome: nomeDoEndereco(url, /\balt\s*=\s*"([^"]*)"/i.exec(m[0])?.[1] ?? '') })
  }
  for (const m of cru.matchAll(IMG_MD)) {
    const url = entidade(m[2]!.trim())
    achadas.push({ i: m.index!, url, nome: nomeDoEndereco(url, m[1] ?? '') })
  }
  return achadas.sort((a, b) => a.i - b.i).map(({ url, nome }) => ({ url, nome }))
}

/** Troca cada imagem do texto cru pelo que `trocar` devolve (o caminho local ou o aviso), antes de o HTML virar texto. */
export function trocarImagens(cru: string, trocar: (img: { url: string; nome: string }) => string): string {
  return cru
    .replace(IMG_HTML, (todo, a?: string, b?: string) => trocar({ url: entidade((a ?? b ?? '').trim()), nome: nomeDoEndereco(entidade((a ?? b ?? '').trim()), /\balt\s*=\s*"([^"]*)"/i.exec(todo)?.[1] ?? '') }))
    .replace(IMG_MD, (_t, alt: string, url: string) => trocar({ url: entidade(url.trim()), nome: nomeDoEndereco(entidade(url.trim()), alt ?? '') }))
}

/** Junta as referências de vários lugares, sem repetir o mesmo arquivo (as fontes se somam). */
export class Coletor {
  readonly porChave = new Map<string, Referencia>()
  imagem(url: string, nome: string, fonte: string) {
    this.somar(url, nome, fonte, null, true)
  }
  anexo(a: AnexoDoCard, fonte: string) {
    this.somar(a.url, a.nome, fonte, a.tamanho, false)
  }
  private somar(url: string, nome: string, fonte: string, tamanho: number | null, deImagem: boolean) {
    const chave = chaveDe(url)
    const j = this.porChave.get(chave)
    if (j) {
      if (!j.fontes.includes(fonte)) j.fontes.push(fonte)
      if (!j.nome && nome) j.nome = nome
      if (j.tamanhoConhecido === null) j.tamanhoConhecido = tamanho
      j.deImagem ||= deImagem
      return
    }
    this.porChave.set(chave, { chave, url, nome, fontes: [fonte], tamanhoConhecido: tamanho, deImagem })
  }
  get lista() {
    return [...this.porChave.values()]
  }
}

export const chaveDaImagem = chaveDe

// ------------------------------------------------------------------ gravar

/** Escrita atômica: um leitor nunca vê o arquivo pela metade. O temporário fica na mesma pasta para o `rename` não cruzar volumes. */
export function gravarAtomico(arquivo: string, conteudo: string | Uint8Array) {
  mkdirSync(dirname(arquivo), { recursive: true })
  const tmp = `${arquivo}.${process.pid}.tmp`
  writeFileSync(tmp, conteudo)
  renameSync(tmp, arquivo)
}

// ------------------------------------------------------------------ baixar

type Baixado = { ok: true; dados: Uint8Array; tipo: string } | { ok: false; motivo: string; transitorio: boolean }
const falha = (motivo: string, transitorio = false): Baixado => ({ ok: false, motivo, transitorio })
const REDIRECIONAMENTOS = new Set([301, 302, 303, 307, 308])

async function baixarUma(url: string, token: string, buscar: typeof fetch, tempoMs: number, esperaHtml: boolean): Promise<Baixado> {
  const sinal = AbortSignal.timeout(Math.max(1, tempoMs))
  try {
    let r = await buscar(url, { headers: { authorization: `Basic ${Buffer.from(`:${token}`).toString('base64')}`, accept: '*/*' }, redirect: 'manual', signal: sinal })
    if (REDIRECIONAMENTOS.has(r.status)) {
      const destino = (() => {
        try {
          return new URL(r.headers.get('location') ?? '', url)
        } catch {
          return null
        }
      })()
      await r.body?.cancel().catch(() => {})
      if (!destino || destino.protocol !== 'https:') return falha('o Azure redirecionou para um endereço que não é https')
      // Um redirecionamento só, e SEM o token: o destino costuma ser um armazenamento que já traz a permissão no próprio endereço.
      r = await buscar(destino.href, { headers: { accept: '*/*' }, redirect: 'manual', signal: sinal })
      if (REDIRECIONAMENTOS.has(r.status)) {
        await r.body?.cancel().catch(() => {})
        return falha('o endereço do arquivo redirecionou de novo')
      }
    }
    if (r.status !== 200) {
      await r.body?.cancel().catch(() => {})
      if (r.status === 404 || r.status === 410) return falha(`o arquivo não existe mais no Azure (${r.status})`)
      if ([203, 401, 403].includes(r.status)) return falha(`o Azure recusou entregar o arquivo (${r.status})`)
      if (r.status >= 500 || r.status === 429 || r.status === 408) return falha(`falha passageira do Azure (${r.status})`, true)
      return falha(`o Azure respondeu ${r.status}`)
    }
    const tipo = (r.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    // Token inválido às vezes vira uma página de login com status 200: ela não pode virar um ".png" no disco.
    if (tipo === 'text/html' && !esperaHtml) {
      await r.body?.cancel().catch(() => {})
      return falha('o Azure devolveu uma página em vez do arquivo')
    }
    const declarado = Number(r.headers.get('content-length'))
    if (Number.isFinite(declarado) && declarado > LIMITE_POR_ARQUIVO) {
      await r.body?.cancel().catch(() => {})
      return falha('acima do limite de 15 MB por arquivo')
    }
    const partes: Uint8Array[] = []
    let total = 0
    const leitor = r.body?.getReader()
    if (leitor) {
      for (;;) {
        const { done, value } = await leitor.read()
        if (done) break
        total += value.length
        if (total > LIMITE_POR_ARQUIVO) {
          await leitor.cancel().catch(() => {})
          return falha('acima do limite de 15 MB por arquivo')
        }
        partes.push(value)
      }
    }
    return { ok: true, dados: Buffer.concat(partes), tipo }
  } catch {
    // Rede, DNS, conexão cortada ou prazo: nunca a mensagem do erro (o texto de uma falha de rede pode citar o endereço inteiro).
    return falha('falha de rede ou tempo esgotado', true)
  }
}

export type AmbienteDeAnexos = {
  token: string
  organizacao: string
  buscar: typeof fetch
  /** `<referencia-do-azure>/anexos/<id do card>`. */
  pasta: string
  relogioMs: () => number
}

/**
 * Baixa (ou reconhece no disco) cada referência do card. Nunca lança: o que não deu certo fica no `ArquivoDoCard`, com o motivo e se foi
 * passageiro. O arquivo que já existe com o mesmo guid não é baixado de novo (um anexo do Azure não muda).
 */
export async function obterArquivos(refs: Referencia[], a: AmbienteDeAnexos): Promise<ArquivoDoCard[]> {
  // O relógio só começa a contar no primeiro download: card sem arquivo a baixar não gasta orçamento nem toca no relógio.
  let fim: number | null = null
  let usado = 0
  const saida: ArquivoDoCard[] = []
  const noDisco = existsSync(a.pasta) ? readdirSync(a.pasta) : []
  for (const ref of refs) {
    const base: ArquivoDoCard = { ...ref, caminho: null, bytes: null, lido: false, motivo: null, transitorio: false }
    const nome = nomeSaneado(ref.nome || (ref.deImagem ? 'imagem' : 'anexo'))
    const ext = extensaoDe(nome)
    const prefixo = `${prefixoDe(ref.url)}-`
    const marcar = (motivo: string, transitorio = false) => saida.push({ ...base, motivo, transitorio })
    const abre = () => !NAO_ABRE.has(ext)
    // Vídeo e áudio nunca são baixados: pesam e nenhum agente os lê.
    if (VIDEO.has(ext)) {
      marcar('não lido: vídeo')
      continue
    }
    if (AUDIO.has(ext)) {
      marcar('não lido: áudio')
      continue
    }
    if (/^data:/i.test(ref.url)) {
      marcar('imagem embutida no texto (data:), não lida')
      continue
    }
    if (!enderecoDoAzure(ref.url, a.organizacao)) {
      marcar(ref.deImagem ? MOTIVO_EXTERNA : 'endereço fora do Azure DevOps, não baixado')
      continue
    }
    const existente = noDisco.find((n) => n.startsWith(prefixo) && !n.endsWith('.tmp'))
    if (existente) {
      const caminho = join(a.pasta, existente)
      const bytes = statSync(caminho).size
      usado += bytes
      saida.push({ ...base, caminho, bytes, lido: abre(), motivo: abre() ? null : MOTIVO_NAO_ABRE })
      continue
    }
    if (ref.tamanhoConhecido !== null && ref.tamanhoConhecido > LIMITE_POR_ARQUIVO) {
      marcar('acima do limite de 15 MB por arquivo')
      continue
    }
    if (ref.tamanhoConhecido !== null && usado + ref.tamanhoConhecido > LIMITE_POR_CARD) {
      marcar('acima do limite de 150 MB por card')
      continue
    }
    fim ??= a.relogioMs() + ORCAMENTO_DOS_ANEXOS_MS
    const restante = fim - a.relogioMs()
    if (restante <= 0) {
      marcar('o tempo reservado aos anexos deste card acabou (a próxima leitura continua)', true)
      continue
    }
    const r = await baixarUma(ref.url, a.token, a.buscar, Math.min(PRAZO_POR_ARQUIVO_MS, restante), /^(html?|txt)$/.test(ext))
    if (!r.ok) {
      marcar(r.motivo, r.transitorio)
      continue
    }
    if (usado + r.dados.length > LIMITE_POR_CARD) {
      marcar('acima do limite de 150 MB por card')
      continue
    }
    // Sem extensão no nome (imagem colada), o tipo que o Azure informou dá uma.
    const extra = !ext && TIPOS_DE_IMAGEM[r.tipo] ? `.${TIPOS_DE_IMAGEM[r.tipo]}` : ''
    const caminho = join(a.pasta, `${prefixo}${nome}${extra}`)
    gravarAtomico(caminho, r.dados)
    noDisco.push(`${prefixo}${nome}${extra}`)
    usado += r.dados.length
    const extFinal = ext || extensaoDe(extra)
    saida.push({ ...base, caminho, bytes: r.dados.length, lido: !NAO_ABRE.has(extFinal), motivo: NAO_ABRE.has(extFinal) ? MOTIVO_NAO_ABRE : null })
  }
  return saida
}

// ------------------------------------------------------------------ como aparece no retrato

export const tamanhoLegivel = (n: number | null) => (n === null ? 'tamanho desconhecido' : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

/** O estado de uma linha da seção: "lido", ou o motivo (o "baixado, formato..." e o "imagem externa..." já dizem tudo sozinhos). */
export function estadoDoArquivo(f: ArquivoDoCard): string {
  if (f.lido) return 'lido'
  const m = f.motivo ?? 'motivo não registrado'
  return /^(não lido|baixado|imagem externa|imagem embutida)/.test(m) ? m : `não lido: ${m}`
}

/** No lugar da imagem, dentro do texto: o caminho (se lida) ou o aviso. Nunca some. */
export function marcaDaImagem(f: ArquivoDoCard | undefined, nome: string): string {
  if (f?.lido && f.caminho) return `[imagem: ${f.caminho}]`
  const quem = nomeSaneado(f?.nome || nome || 'imagem')
  return `[imagem não lida: ${quem} (${f ? estadoDoArquivo(f) : 'não encontrada entre os anexos'})]`
}
