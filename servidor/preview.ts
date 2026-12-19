// O preview da atividade (docs/PLANO-PREVIEW-DA-ATIVIDADE.md da v1): enquanto o
// ok do merge espera, a ponte deixa de pé o sistema das branches da atividade e
// grava as rotas no `preview.json` da pasta dela. Aqui a plataforma o serve em
// `/preview/<slug>/`, pelo mesmo túnel do Jean:
//
//   rota com `porta`  proxy para o 127.0.0.1 daquela porta (a API do preview);
//   rota com `pasta`  arquivo do build, com volta ao `index.html` (router history).
//
// O caminho chega sem o `/preview/<slug>/` da frente, e a rota de prefixo mais
// longo vence. Como o resto da leitura da plataforma, não pede a chave: quem
// chega aqui já passou pelo túnel. Derrubar é escrita, e pede.

import { createReadStream, existsSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { request, type IncomingMessage, type ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { localizar } from './atividades.ts'
import { lerProjetos } from './projetos.ts'
import { executorEfetivo } from './sessao-chave.ts'

type Rota = { prefixo: string; porta?: number; pasta?: string }
export type PreviewVivo = { pid: number; base: string; url?: string; rotas: Rota[]; entrada?: string; subiuEm?: string; ttlMin?: number }

export const ROTA_PREVIEW = /^\/preview\/([a-z0-9][a-z0-9-]{0,159})(\/.*)?$/

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
}

// SEGURANÇA (19/12): o `preview.json` é DADO NÃO CONFIÁVEL. A pasta da atividade é gravável pelo agente que trabalha nela e, na pista de
// instância, é o ESPELHO da pasta da instância do notebook. Sem as guardas abaixo, um arquivo forjado servia qualquer pasta da VPS
// (os segredos que o envelope dos agentes protege), fazia proxy para qualquer serviço local e mandava `derrubar` matar o grupo de
// um processo qualquer do usuário. A regra: o preview só vale para o que é do PROJETO da atividade ou dela mesma.

/** Pastas da casa que um preview nunca serve, mesmo "dentro do projeto" por link: segredos, chaves e o código da própria plataforma. */
const PASTAS_PROIBIDAS = ['acessos', '.ssh', '.config', '.claude', 'mikoshi-ponte', 'mikoshi-web']

const real = (caminho: string): string | null => {
  try {
    return realpathSync(caminho)
  } catch {
    return null
  }
}

/** `alvo` é a própria `base` ou está debaixo dela (os dois já reais: `..` e link não enganam). */
const dentro = (base: string, alvo: string): boolean => {
  const r = relative(base, alvo)
  return r === '' || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r))
}

/** O que o preview desta atividade pode tocar: as raízes reais (projeto e a própria pasta) e se a atividade roda na instância. */
type Escopo = { raizes: string[]; raizesDePasta: string[]; instancia: boolean; proibidas: string[] }

/**
 * Onde a `.IA` do projeto mora, na mesma ordem da ponte (mikoshi, src/main/pastaIA.ts:19): `docs/.IA`; a `.IA` da raiz só quando
 * ela existe e a nova não. Não inventar outra ordem: a ficha lida aqui tem de ser a que a ponte leu ao montar o preview.
 */
function pastaIADoProjeto(pastaProjeto: string): string {
  const nova = join(pastaProjeto, 'docs', '.IA')
  if (existsSync(nova)) return nova
  const antiga = join(pastaProjeto, '.IA')
  return existsSync(antiga) ? antiga : nova
}

/**
 * O `build/` do cache comum do preview, REAL, só quando o projeto dono tem a FICHA (`<.IA>/environment/preview.json`, JSON válido).
 *
 * Por quê: na REIN a ponte liga `<atividade>/preview-cache/build` por link ao build do cache comum (mikoshi, src/main/preview.ts:858), e
 * o script do projeto registra a rota estática por esse caminho; o real fica fora do projeto e da atividade. A ficha é confiável porque
 * agente não escreve nela (o envelope bloqueia `.IA/environment/preview.json`) e ela não volta da instância — o `preview.json` da
 * ATIVIDADE continua dado não confiável, e é só ele que escolhe a pasta; a raiz extra vem da ficha, nunca dele. Sem ficha, nada muda.
 *
 * Só `build/`, nunca a raiz do cache: ali moram `copia.json` e `copia.segredo` (o segredo da cópia do banco).
 * A pasta do cache segue `cacheComumDoPreview` da ponte (src/main/preview.ts:849): `env.PREVIEW_CACHE_DIR` da ficha, senão o da
 * plataforma, senão `~/.cache/ctrle7-preview`; aqui valor que não seja texto de caminho absoluto cai para o próximo.
 */
function buildDoCacheComum(pastaProjeto: string): string | null {
  let ficha: { env?: unknown }
  try {
    const bruto: unknown = JSON.parse(readFileSync(join(pastaIADoProjeto(pastaProjeto), 'environment', 'preview.json'), 'utf8'))
    if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return null
    ficha = bruto as { env?: unknown }
  } catch {
    return null
  }
  const doEnv = typeof ficha.env === 'object' && ficha.env !== null ? (ficha.env as Record<string, unknown>).PREVIEW_CACHE_DIR : undefined
  const absoluto = (v: unknown): v is string => typeof v === 'string' && v !== '' && isAbsolute(v)
  const cache = [doEnv, process.env.PREVIEW_CACHE_DIR].find(absoluto) ?? join(homedir(), '.cache', 'ctrle7-preview')
  return real(join(cache, 'build'))
}

/**
 * `null` quando não dá para saber de quem é a atividade (sem `atividade.json` legível): sem dono não há preview.
 * Raiz de projeto que não existe no disco simplesmente fica de fora (sobra a pasta da atividade).
 */
function escopoDe(raiz: string, pastaAtividade: string): Escopo | null {
  let apelido: unknown
  try {
    apelido = (JSON.parse(readFileSync(join(pastaAtividade, 'atividade.json'), 'utf8')) as { apelido?: unknown }).apelido
  } catch {
    return null
  }
  if (typeof apelido !== 'string') return null
  // Pista de instância: o `preview.json` ali é o espelho de OUTRA máquina; os pids e as portas dele não são desta VPS.
  const instancia = executorEfetivo(raiz, apelido, basename(pastaAtividade)) !== null
  const dono = lerProjetos(raiz).find((p) => p.apelido === apelido.toLowerCase())
  const raizes = [real(pastaAtividade), dono ? real(dono.pasta) : null].filter((x): x is string => x !== null)
  // A raiz do cache vale SÓ para a pasta servida (`raizesDePasta`); o pid (`pidDoProjeto`) segue conferido contra `raizes`.
  const doCache = dono ? buildDoCacheComum(dono.pasta) : null
  const raizesDePasta = doCache ? [...raizes, doCache] : raizes
  // A "casa" é a raiz da plataforma (HOME do usuário na VPS) e, por garantia, o HOME do processo.
  const proibidas = [...new Set([raiz, homedir()].flatMap((c) => PASTAS_PROIBIDAS.map((n) => real(join(c, n)))))].filter((x): x is string => x !== null)
  return { raizes, raizesDePasta, instancia, proibidas }
}

const proibido = (e: Escopo, alvoReal: string) => e.proibidas.some((p) => dentro(p, alvoReal))

/** A pasta de uma rota só vale se a real estiver no projeto, na atividade ou no `build/` do cache comum (ver `buildDoCacheComum`) e fora das pastas proibidas; devolve a real. */
function pastaDaRotaValida(e: Escopo, pasta: unknown): string | null {
  if (typeof pasta !== 'string' || !isAbsolute(pasta)) return null
  const r = real(pasta)
  if (r === null || proibido(e, r) || !e.raizesDePasta.some((b) => dentro(b, r))) return null
  return r
}

/** Porta de proxy: inteiro de 1024 a 65535 que não seja a da própria web (senão o preview viraria um laço ou um atalho para as rotas dela). */
function portaValida(porta: unknown, portaDaWeb: number | undefined): porta is number {
  if (!Number.isInteger(porta) || (porta as number) < 1024 || (porta as number) > 65535) return false
  const doEnv = Number(process.env.MIKOSHI_PORTA ?? 47840)
  return porta !== portaDaWeb && porta !== doEnv
}

/** O diretório de trabalho REAL do processo (Linux). `null`: sumiu, sem permissão ou fora do Linux — quem chama trata como "não deu para conferir". */
function cwdDoProcesso(pid: number): string | null {
  return real(`/proc/${pid}/cwd`)
}

/** O pid é de um processo que pode ser deste preview: não é a web, o pai dela nem o init, e trabalha dentro do projeto ou da atividade. */
function pidDoProjeto(e: Escopo, pid: number): { ok: true } | { ok: false; motivo: string } {
  if (pid <= 1 || pid === process.pid || pid === process.ppid) return { ok: false, motivo: 'o pid registrado é o da própria web, o do pai dela ou o init' }
  const cwd = cwdDoProcesso(pid)
  if (cwd === null) return { ok: false, motivo: 'não deu para conferir o diretório de trabalho do processo (ele sumiu ou não há permissão)' }
  if (!e.raizes.some((b) => dentro(b, cwd))) return { ok: false, motivo: 'o processo do registro não trabalha na pasta do projeto nem na da atividade' }
  return { ok: true }
}

function vivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * O preview de pé da atividade; `null` sem registro, com o processo morto, de atividade de instância (o registro é de outra máquina)
 * ou com um pid que não é de um processo do projeto: esse registro não é um preview de pé.
 */
export function lerPreview(raiz: string, pastaAtividade: string): PreviewVivo | null {
  const e = escopoDe(raiz, pastaAtividade)
  return e && !e.instancia ? lerPreviewNoEscopo(e, pastaAtividade) : null
}

/** A atividade roda na instância: o preview dela não está nesta VPS, e daqui não se sabe se está de pé. */
export const previewEDeInstancia = (raiz: string, pastaAtividade: string): boolean => escopoDe(raiz, pastaAtividade)?.instancia === true

function lerPreviewNoEscopo(e: Escopo, pastaAtividade: string): PreviewVivo | null {
  try {
    const p = JSON.parse(readFileSync(join(pastaAtividade, 'preview.json'), 'utf8')) as PreviewVivo
    if (!Number.isInteger(p.pid) || !Array.isArray(p.rotas)) return null
    return vivo(p.pid) && pidDoProjeto(e, p.pid).ok ? p : null
  } catch {
    return null
  }
}

function texto(res: ServerResponse, status: number, corpo: string) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
  res.end(corpo)
}

export function rotaPreview(raiz: string, req: IncomingMessage, res: ServerResponse, slug: string, caminho: string, busca: string): void {
  const onde = localizar(raiz, slug)
  // Atividade de instância ou sem dono: 404 SEM abrir o `preview.json`, que ali é dado de outra máquina (ou forjado).
  const e = onde ? escopoDe(raiz, onde.pasta) : null
  const p = onde && e && !e.instancia ? lerPreviewNoEscopo(e, onde.pasta) : null
  if (!p || !e) return texto(res, 404, 'Este preview não está de pé — ele cai quando o ok do merge é respondido (ou no prazo).')
  // Sem a barra final, o build (base `/preview/<slug>/`) não acharia os assets.
  if (caminho === '') {
    res.writeHead(302, { location: `/preview/${slug}/${busca}` })
    return void res.end()
  }
  const resto = caminho.replace(/^\//, '')
  const rota = [...p.rotas].sort((a, b) => b.prefixo.length - a.prefixo.length).find((r) => resto.startsWith(r.prefixo))
  if (!rota) return texto(res, 404, 'Nenhuma rota do preview atende este caminho.')
  if (rota.porta !== undefined) {
    if (!portaValida(rota.porta, req.socket.localPort)) return texto(res, 404, 'Porta de preview recusada.')
    return proxy(req, res, rota.porta, `/${resto}${busca}`)
  }
  if (rota.pasta !== undefined) {
    const pasta = pastaDaRotaValida(e, rota.pasta)
    if (!pasta) return texto(res, 404, 'Pasta de preview fora do projeto da atividade.')
    return arquivo(req, res, e, pasta, resto.slice(rota.prefixo.length))
  }
  return texto(res, 404, 'Rota do preview sem porta nem pasta.')
}

function proxy(req: IncomingMessage, res: ServerResponse, porta: number, caminho: string): void {
  const host = req.headers.host ?? '127.0.0.1'
  const ida = request(
    {
      host: '127.0.0.1',
      port: porta,
      method: req.method,
      path: caminho,
      // A API do preview monta a URL com o host que o navegador vê.
      headers: { ...req.headers, 'x-forwarded-host': host, 'x-forwarded-proto': 'http', 'x-forwarded-for': req.socket.remoteAddress ?? '' }
    },
    (volta) => {
      res.writeHead(volta.statusCode ?? 502, volta.headers)
      volta.pipe(res)
    }
  )
  ida.on('error', (err) => {
    if (!res.headersSent) texto(res, 502, `A API do preview não respondeu: ${err.message}`)
    else res.destroy()
  })
  req.pipe(ida)
}

function arquivo(req: IncomingMessage, res: ServerResponse, e: Escopo, pastaReal: string, caminho: string): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') return texto(res, 405, 'método não permitido')
  let alvo: string
  try {
    alvo = resolve(pastaReal, '.' + decodeURIComponent('/' + caminho))
  } catch {
    return texto(res, 400, 'caminho inválido')
  }
  // O caminho REAL do arquivo é que vale: link dentro do build apontando para fora (ou para os segredos) não serve.
  const servivel = (c: string): string | null => {
    const r = real(c)
    if (r === null || !dentro(pastaReal, r) || proibido(e, r) || !statSync(r).isFile()) return null
    return r
  }
  if (!dentro(pastaReal, alvo)) return texto(res, 404, 'fora do preview')
  const achado = servivel(alvo) ?? servivel(join(pastaReal, 'index.html')) // rota do front: o router decide
  if (!achado) return texto(res, 404, 'o build do preview não tem index.html')
  res.writeHead(200, {
    'content-type': MIME[extname(achado)] ?? 'application/octet-stream',
    'cache-control': achado.startsWith(join(pastaReal, 'assets')) ? 'public, max-age=31536000, immutable' : 'no-cache'
  })
  if (req.method === 'HEAD') return void res.end()
  createReadStream(achado).pipe(res)
}

/**
 * O "Derrubar preview" do cartão: SIGTERM no grupo do processo (o comando
 * derruba contêiner e build sozinho) e o registro some. A ponte, quando o gate
 * for respondido, acha o registro já apagado e não faz nada.
 */
export function derrubarPreviewDaAtividade(
  raiz: string,
  slug: string
): { ok: true; derrubado: boolean } | { ok: false; status: 404 | 409; codigo: string; mensagem: string } {
  const onde = localizar(raiz, slug)
  if (!onde) return { ok: false, status: 404, codigo: 'atividade-inexistente', mensagem: 'Atividade não encontrada.' }
  const e = escopoDe(raiz, onde.pasta)
  // Instância (ou sem dono): o registro é de outra máquina e seus pids não são desta. Não mata nada, e não mexe no espelho.
  if (!e || e.instancia) return { ok: true, derrubado: false }
  let p: PreviewVivo | null = null
  try {
    const cru = JSON.parse(readFileSync(join(onde.pasta, 'preview.json'), 'utf8')) as PreviewVivo
    if (Number.isInteger(cru.pid) && Array.isArray(cru.rotas) && vivo(cru.pid)) p = cru
  } catch {
    /* sem registro legível */
  }
  if (p) {
    // O pid vem de um arquivo que o agente pode ter escrito: só mata o grupo de um processo que trabalha no projeto ou na atividade.
    const conferido = pidDoProjeto(e, p.pid)
    if (!conferido.ok) return { ok: false, status: 409, codigo: 'preview-nao-conferido', mensagem: `Não derrubei: ${conferido.motivo}.` }
    try {
      process.kill(process.platform === 'win32' ? p.pid : -p.pid, 'SIGTERM')
    } catch {
      /* já tinha caído */
    }
  }
  rmSync(join(onde.pasta, 'preview.json'), { force: true })
  return { ok: true, derrubado: p !== null }
}
