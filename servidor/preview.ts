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

import { createReadStream, existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { request, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, relative, resolve } from 'node:path'
import { localizar } from './atividades.ts'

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

function vivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** O preview de pé da atividade; `null` sem registro ou com o processo morto. */
export function lerPreview(pastaAtividade: string): PreviewVivo | null {
  try {
    const p = JSON.parse(readFileSync(join(pastaAtividade, 'preview.json'), 'utf8')) as PreviewVivo
    if (!Number.isInteger(p.pid) || !Array.isArray(p.rotas)) return null
    return vivo(p.pid) ? p : null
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
  const p = onde ? lerPreview(onde.pasta) : null
  if (!p) return texto(res, 404, 'Este preview não está de pé — ele cai quando o ok do merge é respondido (ou no prazo).')
  // Sem a barra final, o build (base `/preview/<slug>/`) não acharia os assets.
  if (caminho === '') {
    res.writeHead(302, { location: `/preview/${slug}/${busca}` })
    return void res.end()
  }
  const resto = caminho.replace(/^\//, '')
  const rota = [...p.rotas].sort((a, b) => b.prefixo.length - a.prefixo.length).find((r) => resto.startsWith(r.prefixo))
  if (!rota) return texto(res, 404, 'Nenhuma rota do preview atende este caminho.')
  if (rota.porta) return proxy(req, res, rota.porta, `/${resto}${busca}`)
  if (rota.pasta) return arquivo(req, res, rota.pasta, resto.slice(rota.prefixo.length))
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

function arquivo(req: IncomingMessage, res: ServerResponse, pasta: string, caminho: string): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') return texto(res, 405, 'método não permitido')
  const raiz = resolve(pasta)
  let alvo: string
  try {
    alvo = resolve(raiz, '.' + decodeURIComponent('/' + caminho))
  } catch {
    return texto(res, 400, 'caminho inválido')
  }
  if (relative(raiz, alvo).startsWith('..')) return texto(res, 404, 'fora do preview')
  const st = existsSync(alvo) ? statSync(alvo) : null
  if (!st || !st.isFile()) alvo = join(raiz, 'index.html') // rota do front: o router decide
  if (!existsSync(alvo)) return texto(res, 404, 'o build do preview não tem index.html')
  res.writeHead(200, {
    'content-type': MIME[extname(alvo)] ?? 'application/octet-stream',
    'cache-control': alvo.startsWith(join(raiz, 'assets')) ? 'public, max-age=31536000, immutable' : 'no-cache'
  })
  if (req.method === 'HEAD') return void res.end()
  createReadStream(alvo).pipe(res)
}

/**
 * O "Derrubar preview" do cartão: SIGTERM no grupo do processo (o comando
 * derruba contêiner e build sozinho) e o registro some. A ponte, quando o gate
 * for respondido, acha o registro já apagado e não faz nada.
 */
export function derrubarPreviewDaAtividade(raiz: string, slug: string): { ok: true; derrubado: boolean } | { ok: false; status: 404; codigo: string; mensagem: string } {
  const onde = localizar(raiz, slug)
  if (!onde) return { ok: false, status: 404, codigo: 'atividade-inexistente', mensagem: 'Atividade não encontrada.' }
  const p = lerPreview(onde.pasta)
  if (p) {
    try {
      process.kill(process.platform === 'win32' ? p.pid : -p.pid, 'SIGTERM')
    } catch {
      /* já tinha caído */
    }
  }
  rmSync(join(onde.pasta, 'preview.json'), { force: true })
  return { ok: true, derrubado: p !== null }
}
