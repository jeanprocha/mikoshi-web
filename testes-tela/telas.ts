import type { Page } from '@playwright/test'

// As telas que os testes visitam, cada uma já no estado a medir. O relógio fica parado: "há 9 dias" e a hora da baia não mudam.

export const AGORA = new Date('2026-11-04T12:00:00Z')
const LAB = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
const REIN = 'rein-2026-10-27-tarefas-vencidas-na-listagem'
const DEMO = 'demo-2026-10-16-renomear-uma-tarefa'

export type Tela = { nome: string; rota: string; so?: 'desktop' | 'celular'; preparar?: (p: Page, celular: boolean) => Promise<void> }

const fecharGaveta = async (p: Page) => {
  await p.locator('.gaveta button', { hasText: 'Fechar' }).click()
  await p.waitForTimeout(450)
}
const abrirAbaChat = async (p: Page, celular: boolean) => {
  if (celular) await p.getByRole('button', { name: 'Chat', exact: true }).or(p.getByRole('tab', { name: 'Chat', exact: true })).first().click()
}
const abrirPasso = async (p: Page, etapa: string) => {
  await p.locator('.lista-passos .passo-alvo', { hasText: etapa }).first().click()
  await p.locator('.passo-conteudo').first().waitFor()
}

export const TELAS: Tela[] = [
  { nome: 'home', rota: '/' },
  { nome: 'projeto', rota: '/p/laboratorio', preparar: async (p) => void (await p.locator('.ir-nova').first().waitFor()) },
  { nome: 'nova-atividade', rota: '/p/laboratorio/nova', preparar: async (p) => void (await p.locator('.aba-nova .pedido-novo').waitFor({ state: 'attached' })) },
  { nome: 'configuracao', rota: '/p/laboratorio/config', preparar: async (p) => void (await p.locator('.cfg-indice').waitFor()) },
  { nome: 'regua', rota: '/regua' },
  {
    nome: 'atividade-chat',
    rota: `/a/${LAB}`,
    preparar: async (p, celular) => {
      await fecharGaveta(p)
      await abrirAbaChat(p, celular)
      await p.locator('.msg-linha').first().waitFor()
    }
  },
  {
    nome: 'atividade-passo-aberto',
    rota: `/a/${REIN}`,
    so: 'desktop',
    preparar: async (p) => {
      await fecharGaveta(p)
      await abrirPasso(p, 'DEV 3')
    }
  },
  { nome: 'cartao-comando', rota: `/a/${LAB}`, preparar: async (p) => void (await p.locator('.gaveta .pedido').waitFor()) },
  { nome: 'cartao-plano', rota: `/a/${DEMO}`, so: 'desktop', preparar: async (p) => void (await p.locator('.gaveta .pedido').waitFor()) },
  { nome: 'cartao-merge', rota: `/a/${REIN}`, so: 'desktop', preparar: async (p) => void (await p.locator('.gaveta .pedido').waitFor()) },
  {
    nome: 'documento-diff',
    rota: `/a/${REIN}`,
    so: 'desktop',
    preparar: async (p) => {
      await p.locator('.gaveta .indice button', { hasText: 'Fases' }).click()
      await p.locator('.grupo-painel .itens button').first().click()
      await p.waitForTimeout(500)
    }
  },
  {
    nome: 'uso-do-plano',
    rota: '/p/laboratorio',
    so: 'desktop',
    preparar: async (p) => {
      await p.locator('.uso-botao').click()
      await p.locator('.uso-cartao').waitFor()
    }
  }
]

/** Abre a tela com o relógio parado, espera as fontes e deixa no estado medido. */
export async function abrir(p: Page, t: Tela, celular: boolean) {
  await p.clock.setFixedTime(AGORA)
  await p.goto(`${t.rota}?sem-transicao`)
  await p.locator('.mesa').waitFor()
  await p.waitForLoadState('load')
  await p.waitForTimeout(600)
  await t.preparar?.(p, celular)
  // A imagem e a fonte mudam a altura do chat; só depois dá para fixar a rolagem dele no fim, sem animação.
  await p.addStyleTag({ content: '* { scroll-behavior: auto !important; }' })
  await p.evaluate(`Promise.all([document.fonts.ready, ...[...document.images].map((i) => Promise.race([i.decode().catch(() => null), new Promise((r) => setTimeout(r, 1500))]))]).then(() => {
    document.querySelectorAll('.freq.chat').forEach((f) => { f.scrollTop = f.scrollHeight })
  })`)
  await p.waitForTimeout(400)
}
