import { defineConfig } from '@playwright/test'

// Os testes de tela (`npm run test:tela`): cada tela comparada com a referência guardada, e o axe em cada uma. Rodam sobre o front
// compilado e as fixtures (testes-tela/servidor.ts). As referências valem para esta máquina: fonte e sistema mudam o desenho, então
// em outro ambiente gere de novo com `npm run test:tela:atualizar`, em vez de comparar.
export default defineConfig({
  testDir: 'testes-tela',
  snapshotPathTemplate: 'testes-tela/referencias/{projectName}/{arg}{ext}',
  outputDir: 'testes-tela/resultado',
  reporter: [['list']],
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: 'disabled', caret: 'hide' } },
  use: { baseURL: 'http://127.0.0.1:47861', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', colorScheme: 'dark' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1500, height: 900 } } },
    // A cena principal do celular é o sol (a pessoa na rua): o tema claro; o desktop segue no escuro.
    { name: 'celular', use: { viewport: { width: 375, height: 812 }, hasTouch: true, colorScheme: 'light' } }
  ],
  webServer: { command: 'npm run web:build && node testes-tela/servidor.ts', url: 'http://127.0.0.1:47861/api/saude', reuseExistingServer: true, timeout: 180_000 }
})
