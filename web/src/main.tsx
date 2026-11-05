import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { instalarGuardaDoLogin } from './login.ts'
import { vigiarVersao } from './versao.ts'
import './estilos.css'

// 03/11: antes de qualquer chamada à /api — o login do Cloudflare que expira vira aviso, não "servidor fora".
instalarGuardaDoLogin()
vigiarVersao()

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
