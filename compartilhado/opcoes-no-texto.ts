// 22/11/2026: as opções que a PO escreveu DENTRO do texto da pergunta ("… Opções: (a) X; (b) Y. Recomendo (a)."). É o formato das
// tasks de antes de a PO gravar `perguntasComOpcoes`, e é o que o modelo faz quando escapa do campo: o dono lia as opções no texto e
// não tinha nenhuma para marcar. A leitura é conservadora de propósito: na dúvida devolve `null`, e a pergunta aparece como veio.

import type { Opcao } from './opcoes.ts'

export type PerguntaLidaDoTexto = { texto: string; opcoes: Opcao[]; recomendacao?: string }
export type LimitesDasOpcoes = { maxOpcoes: number; maxRotulo: number; maxPorque: number }

type Marca = { letra: string; de: number; ate: number }

/** As marcas "(a)", "(b)"… do texto. A que vem colada numa palavra ("item(s)") não é marca de lista. */
const marcasDe = (t: string): Marca[] => [...t.matchAll(/(?<![\p{L}\d])\(([a-z])\)/giu)].map((m) => ({ letra: m[1]!.toLowerCase(), de: m.index, ate: m.index + m[0].length }))

/**
 * Onde a frase que começa em `de` termina: `fim` é o índice do sinal que a fecha (ponto, interrogação, exclamação ou quebra de linha) e
 * `retoma` o do que vem depois dele. Ponto dentro de parênteses não fecha ("(p. ex. Coluna)"), nem o que não é seguido de maiúscula
 * ("v1.2", "etc. e tal").
 */
function fimDaFrase(t: string, de: number): { fim: number; retoma: number; sinal: string } {
  let fundo = 0
  for (let i = de; i < t.length; i++) {
    const c = t[i]!
    if (c === '(') fundo++
    else if (c === ')') fundo = Math.max(0, fundo - 1)
    else if (c === '\n') return { fim: i, retoma: i + 1, sinal: c }
    else if (fundo === 0 && (c === '.' || c === '!' || c === '?')) {
      const resto = t.slice(i + 1)
      if (/^\s*$/u.test(resto) || /^\s+["“'(]?\p{Lu}/u.test(resto)) return { fim: i, retoma: i + 1, sinal: c }
    }
  }
  return { fim: t.length, retoma: t.length, sinal: '' }
}

const frasesDe = (t: string): string[] => {
  const saida: string[] = []
  for (let de = 0; de < t.length; ) {
    const f = fimDaFrase(t, de)
    const frase = t.slice(de, f.retoma).trim()
    if (frase) saida.push(frase)
    de = f.retoma
  }
  return saida
}

/** O rótulo como a opção mostra: sem o separador da lista no fim ("; ", ", ou"), numa linha só e com a primeira letra maiúscula. */
function rotuloDe(trecho: string): string {
  const t = trecho
    .replace(/\s+/gu, ' ')
    .replace(/[\s;,.]+$/u, '')
    .replace(/\s(?:ou|e)$/iu, '')
    .replace(/[\s;,.]+$/u, '')
    .trim()
  return t ? t[0]!.toLocaleUpperCase('pt-BR') + t.slice(1) : t
}

/** "Recomendo (a)", "Sugiro a opção (b)", "Minha recomendação é (a)": a palavra que recomenda, antes da marca e na mesma frase. */
const RECOMENDA = /(?:^|[^\p{L}])(?:recomend\p{L}*|sugiro|sugest\p{L}*|prefiro)[^.!?()]*$/iu
/** O que explica a recomendação ("porque é a mais usada"); o resto da frase ("mas preciso da confirmação") não é porquê de nada. */
const EXPLICA = /^(?:porque|pois|já que|por ser)\s/iu

/**
 * A pergunta com as opções tiradas do texto, ou `null` quando o texto não tem uma lista "(a) … (b) …" que dê para ler com certeza.
 * Cai em `null`, e não num palpite: lista com mais opções que o teto, rótulo vazio, longo demais ou repetido, texto sem nada antes
 * da lista, e letra de opção citada fora da lista e da frase da recomendação (a opção perde a letra, então a citação ficaria solta).
 */
export function opcoesDoTexto(original: string, lim: LimitesDasOpcoes): PerguntaLidaDoTexto | null {
  const marcas = marcasDe(original)
  // A lista começa no primeiro "(a)" que tem um "(b)" logo em seguida, e vai até onde as letras seguem em ordem.
  const ini = marcas.findIndex((m, i) => m.letra === 'a' && marcas[i + 1]?.letra === 'b')
  if (ini < 0) return null
  let ult = ini + 1
  while (marcas[ult + 1]?.letra === String.fromCharCode(marcas[ult]!.letra.charCodeAt(0) + 1)) ult++
  const lista = marcas.slice(ini, ult + 1)
  if (lista.length > lim.maxOpcoes) return null

  const fecho = fimDaFrase(original, lista.at(-1)!.ate)
  const rotulos = lista.map((m, i) => rotuloDe(original.slice(m.ate, i + 1 < lista.length ? lista[i + 1]!.de : fecho.fim)))
  if (rotulos.some((r) => !r || r.length > lim.maxRotulo)) return null
  if (new Set(rotulos.map((r) => r.toLocaleLowerCase('pt-BR'))).size !== rotulos.length) return null
  const letras = lista.map((m) => m.letra)

  // O que vem antes da lista é a pergunta; a etiqueta "Opções:" que a anuncia sai junto com a lista.
  let antes = original
    .slice(0, lista[0]!.de)
    .replace(/(?:as\s+)?(?:op[çc][õo]es|alternativas)(?:\s+s[ãa]o)?\s*:?\s*$/iu, '')
    .trim()
  if (!antes) return null
  // "Prefere (a) X ou (b) Y?": a interrogação que fechava a lista volta para a pergunta.
  if (fecho.sinal === '?' && !/[.?!:]$/u.test(antes)) antes += '?'

  const opcoes: Opcao[] = rotulos.map((rotulo) => ({ rotulo }))
  let recomendacao: string | undefined
  const sobra: string[] = []
  for (const frase of frasesDe(original.slice(fecho.retoma))) {
    const citadas = marcasDe(frase).filter((m) => letras.includes(m.letra))
    const unica = citadas.length === 1 ? citadas[0]! : null
    if (recomendacao === undefined && unica && RECOMENDA.test(frase.slice(0, unica.de))) {
      const i = letras.indexOf(unica.letra)
      recomendacao = rotulos[i]!
      const porque = frase.slice(unica.ate).replace(/^[\s,;:—–-]+/u, '').replace(/[\s.]+$/u, '')
      if (EXPLICA.test(porque) && porque.length <= lim.maxPorque) opcoes[i] = { rotulo: rotulos[i]!, porque: porque[0]!.toLocaleUpperCase('pt-BR') + porque.slice(1) }
      continue
    }
    if (citadas.length > 0) return null
    sobra.push(frase)
  }
  if (marcasDe(antes).some((m) => letras.includes(m.letra))) return null

  return { texto: [antes, ...sobra].join(' '), opcoes, ...(recomendacao ? { recomendacao } : {}) }
}
