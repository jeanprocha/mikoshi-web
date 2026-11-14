import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { abrir, TELAS, TELAS_CELULAR } from './telas.ts'

// O axe em cada tela (WCAG 2 A e AA). Ele acha só parte dos problemas de acessibilidade: não substitui usar a tela no teclado.

const DESKTOP = TELAS.map((t) => ({ ...t, titulo: `axe: ${t.nome}`, so: t.so ?? ('desktop' as const) }))
const CELULAR = TELAS_CELULAR.map((t) => ({ ...t, titulo: `axe do celular: ${t.nome}`, so: 'celular' as const }))

for (const t of [...DESKTOP, ...CELULAR]) {
  test(t.titulo, async ({ page }, info) => {
    test.skip(t.so !== info.project.name, 'tela só deste tamanho')
    await abrir(page, t, info.project.name === 'celular')
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const resumo = violations.map((v) => `${v.id} [${v.impact}] ${v.nodes.length}x: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
    expect(resumo).toEqual([])
  })
}
