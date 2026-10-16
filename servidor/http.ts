// O servidor HTTP: API de leitura, SSE por atividade, a resposta do Jean à
// Arquiteta (a única escrita) e o front estático.
//
// Sem framework: `node:http` cobre tudo sem dependência nenhuma na VPS. Escuta
// só em loopback (config.host); a escrita ainda exige JSON e mesma origem,
// para nenhuma outra página aberta no navegador do Jean conseguir postar aqui.

import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, relative, resolve } from 'node:path'
import { detalhe, listar, localizar, perguntasAbertas } from './atividades.ts'
import type { Config } from './config.ts'
import { listarDocumentos, lerDocumento } from './documentos.ts'
import { fonteDoHistorico, lerHistorico, parsearLinha, Segmentador } from './historico.ts'
import { checarSessaoTmux, type ChecarSessao, responder } from './respostas.ts'
import { seguir } from './seguidor.ts'

const VERSAO = '0.1.0'

function json(res: ServerResponse, status: number, corpo: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(corpo))
}

const naoEncontrado = (res: ServerResponse, o = 'não encontrado') => json(res, 404, { erro: o })

function inteiro(v: string | null, padrao: number): number {
  const n = v === null ? NaN : Number(v)
  return Number.isInteger(n) && n >= 0 ? n : padrao
}

// ------------------------------------------------------------------ SSE

export type OpcoesSse = { intervaloMs?: number; pingMs?: number; checarSessao?: ChecarSessao }

/**
 * Um fluxo por atividade. Manda, nesta ordem: o estado atual (`atividade`), os
 * eventos do histórico a partir de `desde`, e depois cada evento novo quando a
 * ponte escreve. Também avisa quando o `atividade.json` ou a pergunta mudam, e
 * manda `reiniciar` quando o arquivo recomeça ou a pasta migra para o backlog
 * — nesses dois casos o `seq` antigo perde o sentido e a tela relê do zero.
 */
function fluxoDaAtividade(cfg: Config, req: IncomingMessage, res: ServerResponse, slug: string, desdePedido: number, op: OpcoesSse) {
  const inicial = detalhe(cfg.raiz, slug)
  if (!inicial) return naoEncontrado(res)

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no'
  })
  res.write('retry: 2000\n\n')

  const enviar = (evento: string, dados: unknown, id?: number) => {
    if (res.writableEnded) return
    res.write(`${id !== undefined ? `id: ${id}\n` : ''}event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`)
  }

  let desde = desdePedido
  let local = inicial.resumo.local
  let marca = `${inicial.modificadoEm}|${inicial.pergunta?.id ?? ''}`
  enviar('atividade', inicial)

  let pararSeguidor: (() => void) | null = null
  function seguirFonte() {
    pararSeguidor?.()
    const fonte = fonteDoHistorico(cfg.raiz, slug)
    if (!fonte) return
    let seg = new Segmentador()
    pararSeguidor = seguir({
      arquivo: fonte.arquivo,
      intervaloMs: op.intervaloMs,
      aoLinha(linha, seq) {
        const ev = parsearLinha(linha, seq)
        if (!ev) return
        for (const x of seg.empurrar(ev)) if (x.slug === slug && x.ev.seq >= desde) enviar('evento', x.ev, x.ev.seq)
      },
      aoReiniciar() {
        seg = new Segmentador()
        desde = 0
        enviar('reiniciar', { motivo: 'arquivo-recomecou' })
      }
    })
  }
  seguirFonte()

  // O `atividade.json` e a pergunta não estão no JSONL com a forma que a tela
  // precisa: conferir a cada tique é barato (dois `stat` e um JSON pequeno).
  const tique = setInterval(() => {
    const d = detalhe(cfg.raiz, slug)
    if (!d) return
    if (d.resumo.local !== local) {
      local = d.resumo.local
      desde = 0
      enviar('reiniciar', { motivo: 'migrou-para-o-backlog' })
      enviar('atividade', d)
      seguirFonte()
      return
    }
    const nova = `${d.modificadoEm}|${d.pergunta?.id ?? ''}`
    if (nova !== marca) {
      marca = nova
      enviar('atividade', d)
    }
  }, op.intervaloMs ?? 1000)
  const ping = setInterval(() => !res.writableEnded && res.write(': ping\n\n'), op.pingMs ?? 15000)

  const fechar = () => {
    clearInterval(tique)
    clearInterval(ping)
    pararSeguidor?.()
  }
  req.on('close', fechar)
  res.on('close', fechar)
}

// ------------------------------------------------------------------ estático

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon'
}

function estatico(cfg: Config, caminho: string, res: ServerResponse): boolean {
  if (!cfg.pastaWeb) return false
  const raiz = resolve(cfg.pastaWeb)
  let alvo = resolve(raiz, '.' + decodeURIComponent(caminho))
  if (relative(raiz, alvo).startsWith('..')) return false
  const st = existsSync(alvo) ? statSync(alvo) : null
  if (!st || !st.isFile()) alvo = join(raiz, 'index.html') // rota do front: o React decide
  res.writeHead(200, {
    'content-type': MIME[extname(alvo)] ?? 'application/octet-stream',
    'cache-control': alvo.includes(`${join(raiz, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
  })
  createReadStream(alvo).pipe(res)
  return true
}

// ------------------------------------------------------------------ rotas

const ROTA_ATIVIDADE = /^\/api\/atividades\/([a-z0-9][a-z0-9-]{0,159})(?:\/(documentos|historico|eventos)(?:\/(.+))?)?$/
const ROTA_RESPONDER = /^\/api\/atividades\/([a-z0-9][a-z0-9-]{0,159})\/responder$/
const LIMITE_CORPO = 16 * 1024

/** Mesma origem: sem Origin (curl, o próprio servidor) ou Origin igual ao Host do pedido. */
function mesmaOrigem(req: IncomingMessage): boolean {
  const origem = req.headers.origin
  if (!origem) return true
  try {
    return new URL(origem).host === req.headers.host
  } catch {
    return false
  }
}

function lerCorpo(req: IncomingMessage): Promise<unknown> {
  return new Promise((ok, falha) => {
    let tamanho = 0
    const partes: Buffer[] = []
    req.on('data', (p: Buffer) => {
      tamanho += p.length
      if (tamanho > LIMITE_CORPO) {
        falha(new Error('grande demais'))
        req.destroy()
        return
      }
      partes.push(p)
    })
    req.on('end', () => {
      try {
        ok(JSON.parse(Buffer.concat(partes).toString('utf8')))
      } catch {
        falha(new Error('json inválido'))
      }
    })
    req.on('error', falha)
  })
}

async function rotaResponder(cfg: Config, req: IncomingMessage, res: ServerResponse, slug: string, checar: ChecarSessao) {
  if (!mesmaOrigem(req)) return json(res, 403, { erro: 'origem-recusada', mensagem: 'Pedido de outra origem.' })
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, 415, { erro: 'tipo-recusado', mensagem: 'O corpo precisa ser JSON.' })
  let corpo: unknown
  try {
    corpo = await lerCorpo(req)
  } catch {
    return json(res, 400, { erro: 'corpo-invalido', mensagem: 'Corpo inválido.' })
  }
  const r = await responder(cfg.raiz, slug, corpo, checar)
  if (!r.ok) return json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })
  const gate = r.gravado.aprovado === undefined ? '' : r.gravado.aprovado ? ' (plano aprovado)' : ' (plano devolvido)'
  console.log(`[mikoshi-web] resposta gravada para ${slug}${gate}`)
  return json(res, 202, { ok: true })
}

export function criarServidor(cfg: Config, op: OpcoesSse = {}): Server {
  return createServer((req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const p = url.pathname
      if (req.method === 'POST') {
        const r = ROTA_RESPONDER.exec(p)
        if (!r) return json(res, 405, { erro: 'método não permitido' })
        rotaResponder(cfg, req, res, r[1] as string, op.checarSessao ?? checarSessaoTmux).catch((err: unknown) => {
          if (!res.headersSent) json(res, 500, { erro: 'erro interno' })
          console.error('[mikoshi-web]', err)
        })
        return
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { erro: 'método não permitido' })

      if (p === '/api/saude') return json(res, 200, { ok: true, versao: VERSAO })
      if (p === '/api/atividades') return json(res, 200, listar(cfg.raiz))
      if (p === '/api/perguntas') return json(res, 200, perguntasAbertas(cfg.raiz))

      const m = ROTA_ATIVIDADE.exec(p)
      if (m) {
        const slug = m[1] as string
        const sub = m[2]
        const resto = m[3]
        if (!sub) {
          const d = detalhe(cfg.raiz, slug)
          const onde = localizar(cfg.raiz, slug)
          if (!d || !onde) return naoEncontrado(res)
          return json(res, 200, { ...d, documentos: listarDocumentos(onde.pasta) })
        }
        if (sub === 'documentos') {
          const onde = localizar(cfg.raiz, slug)
          if (!onde) return naoEncontrado(res)
          if (!resto) return json(res, 200, listarDocumentos(onde.pasta))
          const doc = lerDocumento(onde.pasta, decodeURIComponent(resto))
          return doc ? json(res, 200, doc) : naoEncontrado(res, 'documento não encontrado')
        }
        if (sub === 'historico' && !resto) {
          const h = lerHistorico(cfg.raiz, slug, inteiro(url.searchParams.get('desde'), 0), inteiro(url.searchParams.get('limite'), 500))
          return h ? json(res, 200, h) : naoEncontrado(res)
        }
        if (sub === 'eventos' && !resto) {
          const ultimo = req.headers['last-event-id']
          const desde = typeof ultimo === 'string' && ultimo !== '' ? inteiro(ultimo, -1) + 1 : inteiro(url.searchParams.get('desde'), 0)
          return fluxoDaAtividade(cfg, req, res, slug, desde, op)
        }
        return naoEncontrado(res)
      }

      if (p.startsWith('/api/')) return naoEncontrado(res)
      if (estatico(cfg, p, res)) return
      return naoEncontrado(res)
    } catch (err) {
      if (!res.headersSent) json(res, 500, { erro: 'erro interno' })
      console.error('[mikoshi-web]', err)
    }
  })
}
