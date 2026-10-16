// As opções de uma pergunta da Arquiteta. Na ponte da v1 (`perguntar_ao_jean`,
// G.17 §A) cada opção é `{ rotulo, porque }` e a `recomendacao` é o rótulo de
// uma delas, letra por letra. Texto puro também é aceito, para não quebrar com
// um bundle mais antigo.

export type Opcao = { rotulo: string; porque?: string }

export function opcoesDe(cru: unknown): Opcao[] {
  if (!Array.isArray(cru)) return []
  return cru
    .map((o): Opcao | null => {
      if (typeof o === 'string') return o.trim() ? { rotulo: o } : null
      if (o && typeof o === 'object' && typeof (o as Opcao).rotulo === 'string') {
        const { rotulo, porque } = o as Opcao
        return typeof porque === 'string' && porque.trim() ? { rotulo, porque } : { rotulo }
      }
      return null
    })
    .filter((o): o is Opcao => o !== null)
}
