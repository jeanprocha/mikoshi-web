import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// O front mora em web/; em dev, /api e /preview (o preview da atividade) vão
// para o servidor da fase 1 (MIKOSHI_PORTA, 47840 por padrão) e o Vite escuta
// em WEB_PORTA (5173). No build, sai em web/dist, que o servidor serve sozinho
// (MIKOSHI_WEB).
const servidor = `http://127.0.0.1:${process.env.MIKOSHI_PORTA ?? 47840}`
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2023' },
  server: {
    port: Number(process.env.WEB_PORTA ?? 5173),
    strictPort: true,
    proxy: { '/api': { target: servidor, changeOrigin: false }, '/preview': { target: servidor, changeOrigin: false } }
  }
})
