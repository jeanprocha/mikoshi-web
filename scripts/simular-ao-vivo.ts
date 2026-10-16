// Sobe o servidor da fase 1 sobre uma CÓPIA das fixtures e faz a atividade
// viva do laboratório "acontecer agora": desloca os horários do JSONL vivo para
// que o último evento seja de alguns segundos atrás, e depois acrescenta, um
// por um, os eventos reais que vieram em seguida na atividade original (o
// resto da fase 4), com a hora de agora. Quando a fase 4 termina, marca a fase
// como ok no atividade.json e põe a 5 em curso. Tudo pelo caminho real: a tela
// recebe pelo SSE, como vai receber da VPS.
//
// Uso: npm run simular   (ou npm run dev, que sobe isto e o Vite juntos)
// Nada nas fixtures do repositório é alterado.

import { appendFileSync, cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { criarServidor } from '../servidor/http.ts'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))

const INTERVALO_MS = Number(process.env.SIMULAR_INTERVALO_MS ?? 2500)
const PORTA = Number(process.env.MIKOSHI_PORTA ?? 47840)

// Pasta fixa, recriada a cada início: no Windows o processo morto à força não
// passa pela limpeza do SIGINT, e uma pasta nova por execução se acumulava.
const raiz = join(tmpdir(), 'mikoshi-simulacao')
rmSync(raiz, { recursive: true, force: true })
cpSync('fixtures/raiz', raiz, { recursive: true })
const limpar = () => rmSync(raiz, { recursive: true, force: true })

const vivo = join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-laboratorio.jsonl')
const ativ = join(raiz, 'atividades', 'laboratorio-2026-10-16-tarefas-vencidas-simulada', 'atividade.json')
const demo = join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.jsonl')
const EM = /"em":"([^"]+)"/g

/** Desloca todos os `em` do arquivo para o último cair em `ultimo`. */
function aproximar(arquivo: string, ultimo: number) {
  const texto = readFileSync(arquivo, 'utf8')
  const ems = [...texto.matchAll(EM)].map((m) => Date.parse(m[1]!)).filter(Number.isFinite)
  const delta = ultimo - Math.max(...ems)
  writeFileSync(arquivo, texto.replace(EM, (_, em: string) => `"em":"${new Date(Date.parse(em) + delta).toISOString()}"`))
  return delta
}
const agora = Date.now()
aproximar(vivo, agora - 15_000)
aproximar(demo, agora - 6 * 60_000)
aproximar(join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-laboratorio.pergunta.json'), agora - 15_000)
aproximar(join(raiz, 'mikoshi-ponte', 'sessoes', 'arq-demo.pergunta.json'), agora - 6 * 60_000)
for (const [arquivo, delta] of [
  [ativ, 0],
  [join(raiz, 'atividades', 'demo-2026-10-16-renomear-uma-tarefa', 'atividade.json'), 0]
] as const) {
  const a = JSON.parse(readFileSync(arquivo, 'utf8'))
  a.criadaEm = new Date(agora - (arquivo === ativ ? 8 : 25) * 60_000 + delta).toISOString()
  writeFileSync(arquivo, JSON.stringify(a, null, 2))
}

// Os próximos eventos reais: linhas 300 a 377 da atividade original (fim da fase 4).
const proximos = readFileSync(join('fixtures/raiz/backlog/laboratorio-2026-09-15-tarefas-vencidas-na-listagem/sessao.jsonl'), 'utf8')
  .split('\n')
  .slice(300, 378)
  .filter((l) => l.trim())

const servidor = criarServidor({ raiz, porta: PORTA, host: '127.0.0.1', pastaWeb: null })
servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`[simulação] servidor em http://127.0.0.1:${PORTA} sobre ${raiz}`)
  console.log(`[simulação] um evento a cada ${INTERVALO_MS} ms (${proximos.length} no total)`)
})

let i = 0
const t = setInterval(() => {
  const linha = proximos[i++]
  if (!linha) {
    clearInterval(t)
    const a = JSON.parse(readFileSync(ativ, 'utf8'))
    const f4 = a.fases.find((f: { numero: number }) => f.numero === 4)
    const f5 = a.fases.find((f: { numero: number }) => f.numero === 5)
    if (f4) Object.assign(f4, { estado: 'ok', concluidaEm: new Date().toTimeString().slice(0, 5) })
    if (f5) Object.assign(f5, { estado: 'em-curso', emCursoDesde: new Date().toTimeString().slice(0, 5) })
    writeFileSync(ativ, JSON.stringify(a, null, 2))
    console.log('[simulação] fase 4 concluída no atividade.json; fim do roteiro')
    return
  }
  appendFileSync(vivo, linha.replace(EM, `"em":"${new Date().toISOString()}"`) + '\n')
}, INTERVALO_MS)

for (const sinal of ['SIGINT', 'SIGTERM'] as const)
  process.on(sinal, () => {
    clearInterval(t)
    servidor.closeAllConnections()
    servidor.close()
    limpar()
    process.exit(0)
  })
