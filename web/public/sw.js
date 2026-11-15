// 15/11: o service worker da Mikoshi — só avisos por push (servidor/push.ts), nenhum cache: a tela continua vindo do servidor.
// O conteúdo do push é o JSON `{ titulo, corpo, url, tag }`. O iPhone exige que TODO push mostre uma notificação, então ela sai
// sempre, mesmo com conteúdo ilegível. Fica na raiz (/sw.js) para o escopo ser o site inteiro.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (e) => {
  let d = {}
  try {
    d = e.data ? e.data.json() : {}
  } catch {
    d = { corpo: e.data ? e.data.text() : '' }
  }
  const texto = (v, padrao) => (typeof v === 'string' && v ? v : padrao)
  e.waitUntil(
    self.registration.showNotification(texto(d.titulo, 'Mikoshi'), {
      body: texto(d.corpo, ''),
      // A mesma tag troca a notificação em vez de empilhar duas do mesmo cartão.
      ...(typeof d.tag === 'string' && d.tag ? { tag: d.tag } : {}),
      icon: '/icone-192.png',
      data: { url: texto(d.url, '/') }
    })
  )
})

// O clique abre o app na atividade: reaproveita a janela já aberta (o app instalado), senão abre uma.
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const destino = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href
  e.waitUntil(
    (async () => {
      const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const j of janelas) {
        if (new URL(j.url).origin !== self.location.origin) continue
        try {
          await j.focus()
          if ('navigate' in j) await j.navigate(destino)
          return
        } catch {
          // janela que não aceita navegar: abre uma nova
        }
      }
      await self.clients.openWindow(destino)
    })()
  )
})
