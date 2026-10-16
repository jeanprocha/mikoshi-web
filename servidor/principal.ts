import { lerConfig } from './config.ts'
import { criarServidor } from './http.ts'

const cfg = lerConfig()
const servidor = criarServidor(cfg)

servidor.listen(cfg.porta, cfg.host, () => {
  console.log(`[mikoshi-web] http://${cfg.host}:${cfg.porta} · raiz ${cfg.raiz} · front ${cfg.pastaWeb ?? '(ainda não compilado)'}`)
})

for (const sinal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sinal, () => {
    servidor.close()
    servidor.closeAllConnections()
    process.exit(0)
  })
}
