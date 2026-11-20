// Os tetos e as regras que a PONTE aplica à lista de repositórios da ficha (`validarRepositorios`, em
// `mikoshi/src/main/repositorios.ts`). Desde 20/11 a ponte NÃO abre a atividade se a lista estiver inválida; então a ficha
// precisa recusar ao SALVAR o que a ponte recusaria ao abrir, senão o dono só descobre com o pedido já feito.
//
// Os números são copiados de lá (esta tela não importa código do outro repositório) e PRECISAM ANDAR JUNTOS: mudou um teto na
// ponte, mude aqui no mesmo dia. A suíte `testes/protecao.test.ts` trava o valor de cada um.

export const LIMITES_DA_FICHA = {
  /** `validarRepositorios`: "mais de 20 repositórios". */
  repositorios: 20,
  /** `validarRepositorios`: `r.protegidos.length > 50`. */
  protegidos: 50,
  /** `ESCRITA_SO_EM_MAX` (era 20 e derrubou a ficha do Ctrle, de 30 caminhos, em 18/11). */
  escritaSoEm: 200,
  /** `relativoSeguro`: `c.length > 300`. */
  caminho: 300,
  /** `NOME`: até 60 caracteres, começando por letra ou número. */
  nome: 60
} as const

/** `NOME` da ponte: o nome do repositório é o nome da pasta dele. */
export const NOME_DO_REPOSITORIO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/
/** `BRANCH` da ponte (mais estrita que a da tela: não começa com `-`, `/` ou `.` nem termina em `.`). */
export const BRANCH_DA_PONTE = /^(?![-/.])(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,120}(?<![/.])$/

/** O que a ponte chama de `relativoSeguro`: relativo, sem `..` e sem segmento vazio, até o teto. */
export function caminhoRelativoSeguro(c: string): boolean {
  if (!c || c.length > LIMITES_DA_FICHA.caminho || c.startsWith('/') || c.startsWith('\\')) return false
  return !c.split(/[\\/]/).some((p) => p === '..' || p === '')
}

/** Mensagem de teto estourado: diz a contagem e o teto ("42 caminhos em 'escrita só em'; o teto é 200"). */
export function acimaDoTeto(quantos: number, teto: number, singular: string, plural: string, onde: string): string | null {
  return quantos > teto ? `${quantos} ${quantos === 1 ? singular : plural} ${onde}; o teto é ${teto}.` : null
}
