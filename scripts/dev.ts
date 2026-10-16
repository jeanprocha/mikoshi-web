// Desenvolvimento do front: o servidor com a simulação ao vivo (47840) e o
// Vite (5173) juntos. Abra http://127.0.0.1:5173/. Ctrl+C encerra os dois.
// Para rodar uma segunda instância: MIKOSHI_PORTA=47850 WEB_PORTA=5174.

import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))

const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
const filhos = [
  spawn(process.execPath, ['scripts/simular-ao-vivo.ts'], { stdio: 'inherit' }),
  spawn(process.execPath, [vite, '--config', 'web/vite.config.ts', '--host', '127.0.0.1'], { stdio: 'inherit' })
]
const encerrar = () => {
  for (const f of filhos) f.kill('SIGTERM')
  process.exit(0)
}
process.on('SIGINT', encerrar)
process.on('SIGTERM', encerrar)
for (const f of filhos) f.on('exit', (c) => c && c !== 0 && encerrar())
