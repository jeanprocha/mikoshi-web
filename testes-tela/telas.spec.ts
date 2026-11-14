import { expect, test } from '@playwright/test'
import { abrir, TELAS, TELAS_CELULAR } from './telas.ts'

// Regressão visual: a folha de estilos é uma só, e uma regra pode vazar para outra tela. Mudança de propósito se aprova gerando a
// referência de novo (`npm run test:tela:atualizar`) e olhando o diff das imagens.

// O celular tem a sua lista (a casca trocou as telas abaixo de 860 px); a da mesa segue só no desktop, com os mesmos nomes de antes.
const DESKTOP = TELAS.map((t) => ({ ...t, titulo: `tela: ${t.nome}`, so: t.so ?? ('desktop' as const) }))
const CELULAR = TELAS_CELULAR.map((t) => ({ ...t, titulo: `tela do celular: ${t.nome}`, so: 'celular' as const }))

for (const t of [...DESKTOP, ...CELULAR]) {
  test(t.titulo, async ({ page }, info) => {
    test.skip(t.so !== info.project.name, 'tela só deste tamanho')
    await abrir(page, t, info.project.name === 'celular')
    await expect(page).toHaveScreenshot(`${t.nome}.png`)
  })
}
