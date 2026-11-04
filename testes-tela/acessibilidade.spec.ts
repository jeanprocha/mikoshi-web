import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { abrir, TELAS } from './telas.ts'

// O axe em cada tela (WCAG 2 A e AA). Ele acha só parte dos problemas de acessibilidade: não substitui usar a tela no teclado.

for (const t of TELAS) {
  test(`axe: ${t.nome}`, async ({ page }, info) => {
    test.skip(t.so !== undefined && t.so !== info.project.name, 'tela só deste tamanho')
    await abrir(page, t, info.project.name === 'celular')
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const resumo = violations.map((v) => `${v.id} [${v.impact}] ${v.nodes.length}x: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
    expect(resumo).toEqual([])
  })
}
