// 22/11/2026: a SPEC de uma task lida em partes. A tela mostrava o SPEC.md inteiro como um documento corrido, numa coluna estreita e
// com todos os títulos do mesmo tamanho; o dono pediu que a SPEC usasse o espaço e tivesse destaque. Para isso cada parte do molde
// (docs/PADRAO-SPEC-E-PLAN.md do repositório mikoshi) precisa chegar separada: o objetivo, os critérios com o id e a prova, o que a PO
// escolheu sozinha. O que não tem a forma do molde não se perde: a seção desconhecida segue como markdown, e a SPEC sem objetivo nem
// critério devolve `null` (a tela mostra o documento como veio).

export type ProvaDoCriterio = 'tela' | 'api' | 'codigo'
export type CriterioLido = { id: string; texto: string; prova?: ProvaDoCriterio }
export type CenarioLido = { id: string | null; texto: string }
export type ExperienciaLida = { fluxo: string[]; le: string | null; muda: string[]; cenarios: CenarioLido[] }

export type SpecLida = {
  titulo: string | null
  objetivo: string | null
  pedido: string | null
  dentro: string[]
  fora: string[]
  /** As decisões que começam por "Proposta da PO:": a escolha foi dela, e é o que o dono confere antes de entregar. Sem o prefixo. */
  decisoesDaPo: string[]
  decisoes: string[]
  criterios: CriterioLido[]
  experiencia: ExperienciaLida | null
  /** A seção "Experiência" que não tem os quatro rótulos do molde: vai como veio. */
  experienciaMd: string | null
  perguntasParaArquiteta: string[]
  /** As linhas "chave: valor" da seção Ambiente (tipo, porte, ambiente, branch). */
  ambiente: { chave: string; valor: string }[]
  /** Seções que o molde não tem, como vieram. */
  outras: { titulo: string; md: string }[]
}

type Secao = { nome: string; linhas: string[]; sub: { nome: string; linhas: string[] }[] }

const chave = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim()
const comMaiuscula = (t: string) => (t ? t[0]!.toLocaleUpperCase('pt-BR') + t.slice(1) : t)

/** O título e as seções `##`, cada uma com as subseções `###`. Dentro de um bloco de código (cerca) um `#` não é título. */
function secoesDe(md: string): { titulo: string | null; secoes: Secao[] } {
  let titulo: string | null = null
  const secoes: Secao[] = []
  let cerca = false
  for (const linha of md.replace(/\r\n?/gu, '\n').split('\n')) {
    if (/^\s*(?:```|~~~)/u.test(linha)) cerca = !cerca
    const m = cerca ? null : /^(#{1,3})\s+(.+?)\s*#*\s*$/u.exec(linha)
    const atual = secoes.at(-1)
    if (m && m[1] === '#' && titulo === null && secoes.length === 0) titulo = m[2]!
    else if (m && m[1] === '##') secoes.push({ nome: m[2]!, linhas: [], sub: [] })
    else if (m && m[1] === '###' && atual) atual.sub.push({ nome: m[2]!, linhas: [] })
    else if (atual) (atual.sub.at(-1) ?? atual).linhas.push(linha)
    // Texto solto antes da primeira seção: vira uma seção sem nome, para não sumir.
    else if (linha.trim()) secoes.push({ nome: '', linhas: [linha], sub: [] })
  }
  return { titulo, secoes }
}

const MARCA_DE_ITEM = /^\s{0,3}(?:[-*+]|\d+[.)])\s+(.*)$/u

/** Os itens de uma lista. A linha sem marca continua o item anterior (ou é um item, se for a primeira). */
function itensDe(linhas: string[]): string[] {
  const saida: string[] = []
  for (const l of linhas) {
    const m = MARCA_DE_ITEM.exec(l)
    if (m) saida.push(m[1]!.trim())
    else if (!l.trim()) continue
    else if (saida.length) saida[saida.length - 1] += ` ${l.trim()}`
    else saida.push(l.trim())
  }
  return saida.filter(Boolean)
}

const texto = (linhas: string[]): string | null => linhas.join('\n').trim() || null

const PROVA = /\s*\(prova:\s*(tela|api|c[oó]digo)\)\s*\.?\s*$/iu

function criterioDe(item: string, i: number): CriterioLido {
  const p = PROVA.exec(item)
  const semProva = p ? item.slice(0, p.index) : item
  const m = /^(C\d+)\s*[:.)]\s*(.*)$/isu.exec(semProva)
  const prova = p ? (p[1]!.toLowerCase().startsWith('c') ? 'codigo' : (p[1]!.toLowerCase() as ProvaDoCriterio)) : undefined
  // SPEC antiga, sem o identificador: o critério vale pela posição, como a ponte faz.
  return { id: m ? m[1]!.toUpperCase() : `C${i + 1}`, texto: (m ? m[2]! : semProva).trim(), ...(prova ? { prova } : {}) }
}

/** "1. a 2. b 3. c" numa linha só vira três passos; os números têm de vir em ordem, a partir do 1. */
function passosDaLinha(t: string): string[] {
  const cortes: { de: number; ate: number }[] = []
  for (const m of t.matchAll(/(?:^|\s)(\d+)[.)]\s+/gu)) if (Number(m[1]) === cortes.length + 1) cortes.push({ de: m.index, ate: m.index + m[0].length })
  // Sem número no começo não é uma lista de passos: é uma frase só.
  if (cortes.length === 0 || t.slice(0, cortes[0]!.de).trim()) return [t.trim()].filter(Boolean)
  return cortes.map((c, i) => t.slice(c.ate, cortes[i + 1]?.de ?? t.length).trim()).filter(Boolean)
}

const cenarioDe = (item: string): CenarioLido => {
  const m = /^(C\d+)\s*:\s*(.*)$/isu.exec(item)
  return m ? { id: m[1]!.toUpperCase(), texto: m[2]!.trim() } : { id: null, texto: item.trim() }
}

/** "C1: … C2: …" numa linha só vira um cenário por critério. */
function cenariosDaLinha(t: string): CenarioLido[] {
  const cortes = [...t.matchAll(/(?:^|\s)(C\d+)\s*:\s+/giu)].map((m) => ({ id: m[1]!.toUpperCase(), de: m.index, ate: m.index + m[0].length }))
  if (cortes.length === 0 || t.slice(0, cortes[0]!.de).trim()) return t.trim() ? [{ id: null, texto: t.trim() }] : []
  return cortes.map((c, i) => ({ id: c.id, texto: t.slice(c.ate, cortes[i + 1]?.de ?? t.length).trim() }))
}

const ROTULOS_DA_EXPERIENCIA: [RegExp, keyof ExperienciaLida][] = [
  [/^fluxo\s*:\s*/iu, 'fluxo'],
  [/^o que (?:ela|ele|a pessoa|o usu[aá]rio) l[eê]\s*:\s*/iu, 'le'],
  [/^o que muda em cada tela\s*:\s*/iu, 'muda'],
  [/^cen[aá]rios\s*:\s*/iu, 'cenarios']
]

const varias = (linhas: string[]) => linhas.filter((l) => MARCA_DE_ITEM.test(l)).length > 1

/** A seção "Experiência" pelos quatro rótulos do molde, na forma de uma linha só ou na de lista. Texto fora deles: `null`. */
function experienciaDe(linhas: string[]): ExperienciaLida | null {
  const partes: Partial<Record<keyof ExperienciaLida, string[]>> = {}
  let atual: string[] | null = null
  for (const l of linhas) {
    const t = l.trim()
    const r = ROTULOS_DA_EXPERIENCIA.find(([re]) => re.test(t))
    if (r) {
      atual = partes[r[1]] ??= []
      const resto = t.replace(r[0], '')
      if (resto) atual.push(resto)
    } else if (atual) atual.push(l)
    else if (t) return null
  }
  if (Object.keys(partes).length === 0) return null
  const de = (k: keyof ExperienciaLida) => partes[k] ?? []
  const junto = (k: keyof ExperienciaLida) => de(k).map((l) => l.trim()).filter(Boolean).join(' ')
  return {
    // "1. a 2. b" numa linha só também começa por marca de lista: só é lista de verdade com mais de uma linha marcada.
    fluxo: varias(de('fluxo')) ? itensDe(de('fluxo')) : passosDaLinha(junto('fluxo')),
    le: junto('le') || null,
    muda: itensDe(de('muda')),
    cenarios: varias(de('cenarios')) ? itensDe(de('cenarios')).map(cenarioDe) : cenariosDaLinha(junto('cenarios').replace(/^[-*+]\s+/u, ''))
  }
}

/** A seção inteira de volta a markdown, com as subseções. */
const mdDa = (s: Secao): string => [...s.linhas, ...s.sub.flatMap((x) => [`### ${x.nome}`, ...x.linhas])].join('\n').trim()

export function lerSpecDaTask(md: string): SpecLida | null {
  const { titulo, secoes } = secoesDe(md)
  const spec: SpecLida = { titulo, objetivo: null, pedido: null, dentro: [], fora: [], decisoesDaPo: [], decisoes: [], criterios: [], experiencia: null, experienciaMd: null, perguntasParaArquiteta: [], ambiente: [], outras: [] }
  const vistas = new Set<string>()
  for (const s of secoes) {
    const nome = chave(s.nome)
    // A seção repetida (ou a que tem subseção onde o molde não prevê) não se adivinha: segue como veio.
    const conhecida = !vistas.has(nome) && (nome === 'escopo' || s.sub.length === 0)
    vistas.add(nome)
    if (conhecida && nome === 'objetivo') spec.objetivo = texto(s.linhas)
    else if (conhecida && (nome === 'o pedido' || nome === 'pedido')) spec.pedido = texto(s.linhas)
    else if (conhecida && nome === 'escopo' && !texto(s.linhas) && s.sub.length > 0 && s.sub.every((x) => ['dentro', 'fora'].includes(chave(x.nome)))) {
      for (const x of s.sub) (chave(x.nome) === 'dentro' ? spec.dentro : spec.fora).push(...itensDe(x.linhas))
    } else if (conhecida && nome === 'decisoes ja tomadas') {
      for (const item of itensDe(s.linhas)) {
        const m = /^proposta da po\s*:\s*/iu.exec(item)
        if (m) spec.decisoesDaPo.push(comMaiuscula(item.slice(m[0].length)))
        else spec.decisoes.push(comMaiuscula(item))
      }
    } else if (conhecida && nome === 'como saber que ficou certo') spec.criterios = itensDe(s.linhas).map(criterioDe)
    else if (conhecida && nome === 'experiencia') {
      spec.experiencia = experienciaDe(s.linhas)
      if (!spec.experiencia) spec.experienciaMd = texto(s.linhas)
    } else if (conhecida && nome === 'perguntas para a arquiteta') spec.perguntasParaArquiteta = itensDe(s.linhas)
    else if (conhecida && nome === 'ambiente') {
      for (const l of s.linhas) {
        const m = /^\s*([^:]+?)\s*:\s*(.+?)\s*$/u.exec(l)
        if (m) spec.ambiente.push({ chave: m[1]!, valor: m[2]! })
      }
    } else if (mdDa(s)) spec.outras.push({ titulo: s.nome, md: mdDa(s) })
  }
  // Sem objetivo e sem critério não é uma SPEC do molde: a tela mostra o documento como veio.
  return spec.objetivo || spec.criterios.length > 0 ? spec : null
}
