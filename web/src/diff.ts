// Diff unificado (o `fases/fase-N.diff` que a ponte grava) em linhas tipadas,
// com a numeração de cada lado.

export type LinhaDiff =
  | { t: 'arquivo'; s: string }
  | { t: 'trecho'; s: string }
  | { t: 'mais'; s: string; b: number }
  | { t: 'menos'; s: string; a: number }
  | { t: 'ctx'; s: string; a: number; b: number }

export function lerDiff(texto: string): LinhaDiff[] {
  const r: LinhaDiff[] = []
  let a = 0
  let b = 0
  for (const s of texto.split('\n')) {
    if (s.startsWith('diff --git')) r.push({ t: 'arquivo', s: s.replace(/^diff --git a\/(\S+) b\/\S+$/, '$1') })
    else if (/^(index |--- |\+\+\+ |new file|deleted file|similarity|rename )/.test(s)) continue
    else if (s.startsWith('@@')) {
      const m = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(s)
      a = m ? Number(m[1]) : 0
      b = m ? Number(m[2]) : 0
      r.push({ t: 'trecho', s: s.replace(/^@@[^@]*@@ ?/, '') })
    } else if (s.startsWith('+')) r.push({ t: 'mais', s: s.slice(1), b: b++ })
    else if (s.startsWith('-')) r.push({ t: 'menos', s: s.slice(1), a: a++ })
    else if (s !== '' || r.length) r.push({ t: 'ctx', s: s.slice(1), a: a++, b: b++ })
  }
  return r
}

export function resumoDoDiff(linhas: LinhaDiff[]) {
  let mais = 0
  let menos = 0
  let arquivos = 0
  for (const l of linhas) {
    if (l.t === 'mais') mais++
    else if (l.t === 'menos') menos++
    else if (l.t === 'arquivo') arquivos++
  }
  return { mais, menos, arquivos }
}

/** Nome legível de um documento da pasta da atividade. */
export function nomeDoDocumento(caminho: string): string {
  const m = /^fases\/(fase|review)-(\d+)\.\w+$/.exec(caminho)
  if (m) return m[1] === 'fase' ? `Fase ${m[2]} · diff` : `Fase ${m[2]} · review`
  // G.29 bloco 1b: o snapshot de uma documentação que a Arquiteta fez por `documentar` (d-N), sem fase.
  const doc = /^fases\/doc-(\d+)\.diff$/.exec(caminho)
  if (doc) return `Documentação ${doc[1]} · diff`
  // G.29 bloco 1: a verificação mecânica do projeto que o harness gravou antes e depois do dev.
  const verif = /^fases\/verificacao-fase-(\d+)\.(antes|depois)\.json$/.exec(caminho)
  if (verif) return `Fase ${verif[1]} · verificação (${verif[2]})`
  if (caminho === 'historico.md') return 'Histórico'
  if (caminho === 'JUIZ.md') return 'Juízo'
  if (caminho === 'fases/achados.jsonl') return 'Achados'
  // G.29: os arquivos dos agentes. QA.md é o relatório (o que o Jean lê); qa.json é o mesmo veredito em dados.
  if (caminho === 'QA.md') return 'QA'
  if (caminho === 'qa.json') return 'QA (dados)'
  // As rodadas anteriores que `escreverQa` guarda quando a seguinte é gravada (qa.rodada-1.json, QA.rodada-1.md).
  const rodada = /^(qa|QA)\.rodada-(\d+)\.(json|md)$/.exec(caminho)
  if (rodada) return `QA · rodada ${rodada[2]}${rodada[3] === 'json' ? ' (dados)' : ''}`
  if (caminho === 'pendencias.json') return 'Pendências'
  if (caminho === 'triagem.json') return 'Triagem'
  if (caminho === 'atividade.json') return 'atividade.json'
  return caminho.replace(/\.md$/, '')
}
