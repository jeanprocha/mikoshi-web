// 22/11/2026 (pedido do Jean): as etiquetas de repositório de uma task. Depois da SPEC a task já sabe, ou tem uma noção, de onde vai
// mexer; a lista mostra isso à direita da linha, no lugar do tempo e do custo, enquanto a task é nova, aberta, registrada ou está em
// execução. São três tipos, os que o C7 da REIN tem (Web, Api e Mobile), cada um com a sua cor; o tipo sai do NOME do repositório
// (o sufixo: `Ctrle7Web`, `Ctrle7Api`, `Ctrle7Mobile`), então vale para qualquer projeto que nomeie os repositórios assim.
// Repositório de outro tipo (o legado, uma biblioteca) não ganha etiqueta.
//
// De onde vem, da fonte mais certa para a mais vaga: os repositórios das fases do plano; os do merge; o "Dentro" da SPEC; o título.
// As duas últimas são leitura de texto, e por isso são só uma noção: a regra é conservadora (a palavra tem de estar escrita como
// nome, com a inicial maiúscula), para "api/v1" e "página web" não virarem etiqueta.

export type EtiquetaDeRepositorio = 'web' | 'api' | 'mobile'

export const ROTULO_DA_ETIQUETA: Record<EtiquetaDeRepositorio, string> = { web: 'WEB', api: 'API', mobile: 'MOBILE' }
export const DICA_DA_ETIQUETA: Record<EtiquetaDeRepositorio, string> = { web: 'Mexe no repositório do Web', api: 'Mexe no repositório da Api', mobile: 'Mexe no repositório do Mobile' }

const ORDEM: readonly EtiquetaDeRepositorio[] = ['web', 'api', 'mobile']
const emOrdem = (s: Set<EtiquetaDeRepositorio>) => ORDEM.filter((e) => s.has(e))

/** O tipo de um repositório pelo nome: o sufixo diz (`Ctrle7Web`, `loja-api`, `AppMobile`). Sem sufixo conhecido, `null`. */
export function etiquetaDoRepositorio(nome: string): EtiquetaDeRepositorio | null {
  const n = nome.trim()
  if (/web$/i.test(n)) return 'web'
  if (/api$/i.test(n)) return 'api'
  if (/mobile$/i.test(n)) return 'mobile'
  return null
}

export function etiquetasDosRepositorios(nomes: readonly unknown[]): EtiquetaDeRepositorio[] {
  const s = new Set<EtiquetaDeRepositorio>()
  for (const n of nomes) {
    const e = typeof n === 'string' ? etiquetaDoRepositorio(n) : null
    if (e) s.add(e)
  }
  return emOrdem(s)
}

/**
 * As etiquetas que um TEXTO sugere (o "Dentro" da SPEC, o título de uma registrada). Conta o nome de um repositório (uma palavra que
 * começa em maiúscula e termina em Web, Api ou Mobile) e a palavra solta escrita como nome ("Web", "Api", "API", "Mobile"). Não conta
 * "api/v1", "/api/", "web" em minúsculas, a palavra colada num caminho nem o pedaço de um nome de variável (`API_URL`).
 */
export function etiquetasDoTexto(texto: string): EtiquetaDeRepositorio[] {
  const s = new Set<EtiquetaDeRepositorio>()
  for (const m of texto.matchAll(/(?<![\p{L}\d/._])[A-Z][A-Za-z0-9]*(Web|Api|Mobile)(?![\p{L}\d_])/gu)) s.add(m[1]!.toLowerCase() as EtiquetaDeRepositorio)
  if (/(?<![\p{L}\d/._])(?:Web|WEB)(?![\p{L}\d/_])/u.test(texto)) s.add('web')
  if (/(?<![\p{L}\d/._])(?:Api|API)(?![\p{L}\d/_])/u.test(texto)) s.add('api')
  if (/(?<![\p{L}\d/._])(?:Mobile|MOBILE)(?![\p{L}\d/_])/u.test(texto)) s.add('mobile')
  return emOrdem(s)
}
