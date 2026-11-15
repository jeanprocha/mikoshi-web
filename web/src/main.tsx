import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { manterServiceWorker } from './avisos.ts'
import { instalarGuardaDoLogin } from './login.ts'
import { vigiarVersao } from './versao.ts'
import './estilos.css'

// 03/11: antes de qualquer chamada à /api — o login do Cloudflare que expira vira aviso, não "servidor fora".
instalarGuardaDoLogin()
vigiarVersao()
// 15/11: com o aviso por push já permitido neste aparelho, mantém o service worker (web/public/sw.js) em dia.
manterServiceWorker()

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
