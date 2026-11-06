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

/** O nome de cada papel no título de um prompt (item 19). */
const PAPEL_DO_PROMPT: Record<string, string> = { po: 'PO', arquiteta: 'Arquiteta', techlead: 'Techlead', qa: 'QA', revisor: 'Revisor', dev: 'Dev' }

/**
 * O nome de um `prompts/*.md` (item 19): `01-po.md` → "Prompt 01 · PO"; `02-arquiteta-plano.md` → "Prompt 02 · Arquiteta · plano";
 * `dev-fase-3-t1.md` → "Pacote do dev · fase 3 · t1"; `revisor-2.md` → "Prompt · Revisor 2"; `qa.md` → "Prompt · QA".
 * `null` quando não é um prompt.
 */
export function nomeDoPrompt(caminho: string): string | null {
  const m = /^prompts\/([A-Za-z0-9._-]+)\.md$/.exec(caminho)
  if (!m) return null
  const nome = m[1]!
  const dev = /^dev-fase-(\d+)(?:-t(\d+))?$/.exec(nome)
  if (dev) return `Pacote do dev · fase ${dev[1]}${dev[2] ? ` · t${dev[2]}` : ''}`
  const numerado = /^(\d+)-([a-z]+)(?:-([a-z-]+))?$/.exec(nome)
  if (numerado) return `Prompt ${numerado[1]} · ${PAPEL_DO_PROMPT[numerado[2]!] ?? numerado[2]}${numerado[3] ? ` · ${numerado[3]}` : ''}`
  const papel = /^([a-z]+)(?:-(\d+))?$/.exec(nome)
  if (papel && PAPEL_DO_PROMPT[papel[1]!]) return `Prompt · ${PAPEL_DO_PROMPT[papel[1]!]}${papel[2] ? ` ${papel[2]}` : ''}`
  return `Prompt · ${nome}`
}

/**
 * Um `prompts/*.md` em seções pelo `## `: o que vem antes do primeiro título é a cabeça (o `# ` do arquivo e a nota da
 * ponte); cada seção leva o título, o corpo cru e quantas linhas tem (o resumo do `details` recolhido).
 */
export function secoesDoPrompt(texto: string): { cabeca: string; secoes: { titulo: string; corpo: string; linhas: number }[] } {
  const partes = texto.split(/^(?=## )/m)
  const cabeca = partes[0]?.startsWith('## ') ? '' : (partes.shift() ?? '').trim()
  const secoes = partes.map((p) => {
    const fim = p.indexOf('\n')
    const titulo = (fim === -1 ? p : p.slice(0, fim)).replace(/^##\s*/, '').trim()
    const corpo = (fim === -1 ? '' : p.slice(fim + 1)).trim()
    return { titulo, corpo, linhas: corpo ? corpo.split('\n').length : 0 }
  })
  return { cabeca, secoes }
}

/**
 * 29/10: a lista de abas da gaveta crescia com cada fase, prompt e pacote do dev (uma atividade com 20 fases chegou a 70 abas) e
 * empurrava a pergunta para fora da vista. Os documentos que o Jean lê ficam à vista ("principal": SPEC, PLAN, QA, pendências,
 * triagem, histórico, juízo, achados, preview ativo); o resto entra em grupos recolhidos, com a contagem.
 */
/**
 * 06/11 (pedido do Jean, S4b de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md): no topo só o que responde "o que foi pedido, feito,
 * achado e o que falta" — SPEC, plano, review, QA, pendências. O que responde "como a Mikoshi trabalhou" (juízo, achados,
 * triagem, histórico, caderno, rodadas antigas da QA, fases, prompts, pacotes, dados) mora numa pasta só, "Mikoshi", que abre
 * em seções. `mikoshi` é a seção dos registros soltos; as outras continuam as de antes.
 */
export type GrupoDoIndice = 'principal' | 'mikoshi' | 'fases' | 'prompts' | 'pacotes' | 'dados'
export const ROTULO_DO_GRUPO: Record<Exclude<GrupoDoIndice, 'principal'>, string> = { mikoshi: 'Registros', fases: 'Fases', prompts: 'Prompts', pacotes: 'Pacotes do dev', dados: 'Dados' }
export const ORDEM_DOS_GRUPOS: Exclude<GrupoDoIndice, 'principal'>[] = ['mikoshi', 'fases', 'prompts', 'pacotes', 'dados']
const PRINCIPAIS = new Set(['SPEC.md', 'PLAN.md', 'REVIEW.md', 'QA.md', 'pendencias.json', 'preview-ativo.json'])
const REGISTROS = new Set(['historico.md', 'JUIZ.md', 'caderno.md', 'triagem.json', 'fases/achados.jsonl', 'diario.jsonl'])
export function grupoDoDocumento(caminho: string): GrupoDoIndice {
  if (PRINCIPAIS.has(caminho)) return 'principal'
  if (REGISTROS.has(caminho) || /^QA\.rodada-\d+\.md$/.test(caminho)) return 'mikoshi'
  if (caminho.startsWith('prompts/')) return nomeDoDocumento(caminho).startsWith('Pacote do dev') ? 'pacotes' : 'prompts'
  if (caminho.startsWith('fases/')) return 'fases'
  if (/\.jsonl?$/.test(caminho)) return 'dados'
  // Um markdown que a plataforma ainda não conhece vai para os registros: no topo, só o que foi escolhido.
  return 'mikoshi'
}

/** A ordem das abas do topo: a de leitura de uma atividade. */
export const ORDEM_DO_TOPO = ['SPEC.md', 'PLAN.md', 'REVIEW.md', 'QA.md', 'pendencias.json', 'preview-ativo.json']

/**
 * 01/11: os documentos de um grupo aberto, em linhas. O que é de uma fase vai à linha dela ("Fase 2": diff, resumo, review;
 * "Fase 1": t1, t2 nos pacotes do dev), em ordem de fase, e o nome perde o que a linha já diz; o que não é de fase (prompts
 * da condução, dados) fica numa linha sem rótulo. Antes eram 30 abas soltas repetindo "Pacote do dev · fase N".
 */
export type LinhaDoGrupo = { rotulo: string | null; itens: { caminho: string; nome: string }[] }
export function linhasDoGrupo(caminhos: readonly string[]): LinhaDoGrupo[] {
  const porFase = new Map<number, LinhaDoGrupo>()
  const soltos: LinhaDoGrupo = { rotulo: null, itens: [] }
  for (const caminho of caminhos) {
    const nome = nomeDoDocumento(caminho)
    const m = /^(?:Fase|Pacote do dev · fase) (\d+)(?: · (.+))?$/.exec(nome)
    if (!m) {
      soltos.itens.push({ caminho, nome: nome.replace(/^Prompt (?=\d)/, '').replace(/^Prompt · /, '') })
      continue
    }
    const n = Number(m[1])
    const linha = porFase.get(n) ?? { rotulo: `Fase ${n}`, itens: [] }
    porFase.set(n, linha)
    linha.itens.push({ caminho, nome: m[2] ?? (nome.startsWith('Pacote') ? 'pacote' : nome) })
  }
  const fases = [...porFase.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l)
  return soltos.itens.length ? [soltos, ...fases] : fases
}

/** Nome legível de um documento da pasta da atividade. */
export function nomeDoDocumento(caminho: string): string {
  const m = /^fases\/(fase|review)-(\d+)\.\w+$/.exec(caminho)
  if (m) return m[1] === 'fase' ? `Fase ${m[2]} · diff` : `Fase ${m[2]} · review`
  // 29/10: o resumo da fase que o historiador grava (`fases/fase-N.resumo.md`) aparecia com o caminho cru.
  const resumo = /^fases\/fase-(\d+)\.resumo\.md$/.exec(caminho)
  if (resumo) return `Fase ${resumo[1]} · resumo`
  const prompt = nomeDoPrompt(caminho)
  if (prompt) return prompt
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
  // 28/10: o plano em dados (fases, teste decidido por fase, modelo da QA) e o registro do preview que a QA usa.
  if (caminho === 'plano.json') return 'Plano (dados)'
  if (caminho === 'preview-ativo.json') return 'Preview ativo'
  if (caminho === 'atividade.json') return 'atividade.json'
  if (caminho === 'caderno.md') return 'Caderno'
  if (caminho === 'REVIEW.md') return 'Review'
  if (caminho === 'PLAN.md') return 'Plano'
  if (caminho === 'diario.jsonl') return 'Diário (arquivo)'
  if (caminho === 'resumo-do-plano.json') return 'Resumo do plano (dados)'
  return caminho.replace(/\.md$/, '')
}
