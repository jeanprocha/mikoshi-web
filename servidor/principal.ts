import { lerConfig } from './config.ts'
import { criarServidor } from './http.ts'

const cfg = lerConfig()
// MIKOSHI_CHECAR_SESSAO=0 desliga a conferência do tmux (fora da VPS não há tmux).
const servidor = criarServidor(cfg, process.env.MIKOSHI_CHECAR_SESSAO === '0' ? { checarSessao: async () => true } : {})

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
