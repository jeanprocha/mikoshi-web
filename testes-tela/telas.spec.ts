import { expect, test } from '@playwright/test'
import { abrir, TELAS } from './telas.ts'

// Regressão visual: a folha de estilos é uma só, e uma regra pode vazar para outra tela. Mudança de propósito se aprova gerando a
// referência de novo (`npm run test:tela:atualizar`) e olhando o diff das imagens.

for (const t of TELAS) {
  test(`tela: ${t.nome}`, async ({ page }, info) => {
    test.skip(t.so !== undefined && t.so !== info.project.name, 'tela só deste tamanho')
    await abrir(page, t, info.project.name === 'celular')
    await expect(page).toHaveScreenshot(`${t.nome}.png`)
  })
}
