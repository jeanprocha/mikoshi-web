// 15/11: o lado do navegador do aviso por push (servidor/push.ts): pedir a permissão, assinar com a chave pública do servidor e
// mandar a assinatura para lá. O recurso nasce desligado; quem liga é o Jean, em Configuração, neste aparelho.

import { escrever } from './dados.ts'

export type Situacao = 'sem-suporte' | 'precisa-instalar' | 'bloqueado' | 'desligado' | 'ligado'

const ehIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const instalado = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
const temSuporte = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** A chave pública do VAPID (base64url) no formato que `pushManager.subscribe` pede. */
function chaveParaBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64url.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

const mesmaChave = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i])

/** O registro do service worker (a raiz, escopo do site inteiro). */
const registrar = () => navigator.serviceWorker.register('/sw.js', { scope: '/' })

/** Ao abrir o app: com o aviso já permitido, mantém o service worker em dia (ele atualiza sozinho quando o sw.js muda). */
export function manterServiceWorker() {
  try {
    if ('serviceWorker' in navigator && 'Notification' in window && Notification.permission === 'granted') void registrar().catch(() => {})
  } catch {
    // sem service worker neste navegador: o aviso fica desligado
  }
}

export async function situacaoDosAvisos(): Promise<Situacao> {
  if (!temSuporte()) return ehIos() && !instalado() ? 'precisa-instalar' : 'sem-suporte'
  if (Notification.permission === 'denied') return 'bloqueado'
  if (Notification.permission !== 'granted') return 'desligado'
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    return (await reg?.pushManager.getSubscription()) ? 'ligado' : 'desligado'
  } catch {
    return 'desligado'
  }
}

export type Resultado = { ok: true } | { ok: false; mensagem: string }

/** Liga: permissão (a primeira chamada, para valer como gesto do clique), service worker, assinatura e envio ao servidor. */
export async function ligarAvisos(): Promise<Resultado> {
  if (!temSuporte()) return { ok: false, mensagem: 'Este navegador não faz avisos por push.' }
  try {
    const permissao = await Notification.requestPermission()
    if (permissao !== 'granted') return { ok: false, mensagem: 'A permissão de avisos não foi dada. Se você a negou, libere-a nas configurações do navegador ou do aparelho.' }
    await registrar()
    const reg = await navigator.serviceWorker.ready
    const resp = await fetch('/api/push/chave', { headers: { accept: 'application/json' } })
    if (!resp.ok) return { ok: false, mensagem: 'O servidor não entregou a chave de avisos.' }
    const chave = chaveParaBytes(((await resp.json()) as { chave: string }).chave)
    let sub = await reg.pushManager.getSubscription()
    // Assinatura feita com outra chave do servidor (ele gerou uma nova): não serve mais, assina de novo.
    if (sub && !mesmaChave(sub.options.applicationServerKey, chave)) {
      await sub.unsubscribe()
      sub = null
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave })
    const r = await escrever('/api/push/assinar', sub.toJSON())
    if (!r.ok) {
      await sub.unsubscribe().catch(() => {})
      return { ok: false, mensagem: r.mensagem }
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, mensagem: `Não consegui ligar os avisos: ${String((e as Error)?.message ?? e)}` }
  }
}

/** Desliga: o servidor esquece este aparelho e o navegador cancela a assinatura. */
export async function desligarAvisos(): Promise<Resultado> {
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      const r = await escrever('/api/push/cancelar', { endpoint: sub.endpoint })
      if (!r.ok) return { ok: false, mensagem: r.mensagem }
      await sub.unsubscribe()
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, mensagem: `Não consegui desligar os avisos: ${String((e as Error)?.message ?? e)}` }
  }
}
