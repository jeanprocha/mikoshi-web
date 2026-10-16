// Serve as três direções visuais da fase 2 (docs/direcoes) pelo próprio
// servidor, contra as fixtures: http://127.0.0.1:47841/
process.env.MIKOSHI_RAIZ ??= 'fixtures/raiz'
process.env.MIKOSHI_WEB ??= 'docs/direcoes'
process.env.MIKOSHI_PORTA ??= '47841'
await import('../servidor/principal.ts')
