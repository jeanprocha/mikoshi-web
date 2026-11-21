import type { Page } from '@playwright/test'

// As telas que os testes visitam, cada uma já no estado a medir. O relógio fica parado: "há 9 dias" e a hora da baia não mudam.

export const AGORA = new Date('2026-11-04T12:00:00Z')
const LAB = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
const REIN = 'rein-2026-10-27-tarefas-vencidas-na-listagem'
const DEMO = 'demo-2026-10-16-renomear-uma-tarefa'

export type Tela = {
  nome: string
  rota: string
  so?: 'desktop' | 'celular'
  preparar?: (p: Page, celular: boolean) => Promise<void>
}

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
  // A Principal desenha as tasks de todos os projetos depois de lê-las: espera o cabeçalho e a primeira ficha, senão a captura pega a tela vazia.
  { nome: 'home', rota: '/', preparar: async (p) => void (await p.locator('.tasks-cab').first().waitFor(), await p.locator('.task-bloco').first().waitFor()) },
  // Espera o cabeçalho das tasks (a tela do projeto em volta da task trocou os botões `.ir-nova` pelo `.tasks-cab`) e a lista chegar.
  { nome: 'projeto', rota: '/p/laboratorio', preparar: async (p) => void (await p.locator('.tasks-cab').first().waitFor(), await p.locator('.task-bloco').first().waitFor()) },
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
      // A página do projeto agora desenha as tasks depois de lê-las: espera a lista, senão a captura pega a tela ainda vazia.
      await p.locator('.task-bloco').first().waitFor()
      await p.locator('.uso-botao').click()
      await p.locator('.uso-cartao').waitFor()
    }
  }
]

// A casca do celular (largura até 860 px) trocou todas as telas, inclusive Configuração, Régua, Terminal e Banco. Ela tem a sua lista, e a da mesa (TELAS)
// segue como estava: só o projeto `desktop` a usa. Os endereços do que só existe no celular vão depois do `#`.
const esperar = (seletor: string) => async (p: Page) => void (await p.locator(seletor).first().waitFor())

export const TELAS_CELULAR: Tela[] = [
  { nome: 'home', rota: '/', preparar: esperar('.cel a[href^="/p/"]') },
  { nome: 'projeto', rota: '/p/laboratorio', preparar: esperar('.c-detalhes') },
  { nome: 'projeto-registradas', rota: '/p/rein#registradas', preparar: esperar('.c-registrada') },
  { nome: 'projeto-concluidas', rota: '/p/laboratorio#concluidas', preparar: esperar('.c-concluida') },
  { nome: 'nova-atividade', rota: '/p/laboratorio/nova', preparar: esperar('.cel textarea') },
  { nome: 'atividade', rota: `/a/${LAB}`, preparar: esperar('.cel h1') },
  { nome: 'cartao-comando', rota: `/a/${LAB}#pedido`, preparar: esperar('.c-pedido-rolagem .pedido') },
  { nome: 'cartao-plano', rota: `/a/${DEMO}#pedido`, preparar: esperar('.c-pedido-rolagem .pedido') },
  { nome: 'cartao-merge', rota: `/a/${REIN}#pedido`, preparar: esperar('.c-pedido-rolagem .pedido') },
  { nome: 'atividade-chat', rota: `/a/${LAB}#conversa`, preparar: esperar('.msg-linha') },
  { nome: 'conversa-principal', rota: '/#conversar', preparar: esperar('.msg-linha') },
  { nome: 'conversa-projeto', rota: '/p/laboratorio#conversa', preparar: esperar('.msg-linha') },
  { nome: 'ler', rota: '/#ler' },
  { nome: 'documentos', rota: `/a/${REIN}#docs` },
  { nome: 'spec', rota: `/a/${REIN}#doc=SPEC.md`, preparar: esperar('.c-dobra') },
  { nome: 'diff', rota: `/a/${REIN}#doc=fases/fase-3.diff`, preparar: esperar('.cel .c-leitor') },
  { nome: 'configuracao', rota: '/p/laboratorio/config', preparar: esperar('.c-cfg-lista') },
  { nome: 'configuracao-secao', rota: '/p/laboratorio/config/vpn', preparar: esperar('.c-cfg .cfg-bloco') },
  { nome: 'regua', rota: '/regua' },
  { nome: 'regua-referencia', rota: '/regua/rein-pendencia-na-os' },
  // O servidor de testes não tem terminal nem banco: a referência é a frase de "não deu", que também precisa caber e ser legível.
  { nome: 'terminal', rota: '/#terminal', preparar: esperar('.cel :text("Não consegui abrir o terminal")') },
  { nome: 'banco', rota: '/p/laboratorio#banco', preparar: esperar('.cel :text("Este projeto não tem banco configurado")') }
]

/** A tela de um nome, na lista do projeto em que o teste roda. */
export const telaDe = (nome: string, celular: boolean): Tela => {
  const t = (celular ? TELAS_CELULAR : TELAS).find((x) => x.nome === nome)
  if (!t) throw new Error(`tela sem esse nome: ${nome}`)
  return t
}

/** As telas que o projeto visita. */
export const telasDo = (celular: boolean): Tela[] => (celular ? TELAS_CELULAR : TELAS.filter((t) => t.so !== 'celular'))

/** Abre a tela com o relógio parado, espera as fontes e deixa no estado medido. */
export async function abrir(p: Page, t: Tela, celular: boolean) {
  await p.clock.setFixedTime(AGORA)
  const [caminho = '/', marca] = t.rota.split('#')
  await p.goto(`${caminho}?sem-transicao${marca ? `#${marca}` : ''}`)
  await p.locator(celular ? '.cel' : '.mesa').waitFor()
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
