// A configuração de um projeto, só para ler: a ficha de acessos do G.22, que a
// ponte da v1 já lê ao abrir cada sessão da Arquiteta.
//
//   ~/acessos/<apelido>/ACESSOS.md    a ficha: markdown com um bloco JSON (a política)
//   ~/acessos/<apelido>/segredos.env  segredos só deste projeto (600)
//   ~/acessos/_contas/<conta>.env     os tokens da conta que a ficha aponta (600)
//
// Dos `.env` sai só o NOME de cada variável. O valor é lido junto com a linha e
// descartado ali mesmo: nunca entra na resposta, no log ou na tela.
// Projeto sem ficha segue as regras de hoje (push só da branch da atividade,
// merge e deploy do Jean) — é o que a ponte faz, e é o que a tela diz.

import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ConfiguracaoProjeto } from '../compartilhado/tipos.ts'
import { estadoGit } from './gitprojeto.ts'
import { estadoIntegracoes } from './integracoes.ts'
import { lerConfigRede } from './rede.ts'
import { estadoOnboarding } from './onboarding.ts'
import { lerProjetos } from './projetos.ts'

const LIMITE_FICHA = 256 * 1024
const NOME_CONTA = /^[a-z0-9][a-z0-9._-]{0,40}$/i
const BLOCO_JSON = /```json\s*\n([\s\S]*?)\n```/

/** Os nomes das variáveis de um `.env`, sem os valores. */
export function nomesDoEnv(arquivo: string): string[] | null {
  if (!existsSync(arquivo)) return null
  const nomes = new Set<string>()
  for (const linha of readFileSync(arquivo, 'utf8').split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(linha)
    if (m) nomes.add(m[1]!)
  }
  return [...nomes]
}

export function lerConfiguracao(raiz: string, apelido: string): ConfiguracaoProjeto {
  const projeto = lerProjetos(raiz).find((p) => p.apelido === apelido) ?? null
  const pasta = join(raiz, 'acessos', apelido)
  const arqFicha = join(pasta, 'ACESSOS.md')
  const cfg: ConfiguracaoProjeto = {
    apelido,
    projeto,
    ficha: null,
    segredos: { caminho: `~/acessos/${apelido}/segredos.env`, nomes: nomesDoEnv(join(pasta, 'segredos.env')) },
    conta: null,
    git: estadoGit(raiz, apelido),
    integracoes: estadoIntegracoes(raiz, apelido),
    rede: lerConfigRede(raiz, apelido),
    onboarding: estadoOnboarding(raiz, apelido)
  }
  if (!existsSync(arqFicha)) return cfg

  const st = statSync(arqFicha)
  const texto = readFileSync(arqFicha, 'utf8').slice(0, LIMITE_FICHA)
  const bloco = BLOCO_JSON.exec(texto)
  let politica: Record<string, unknown> | null = null
  let erroPolitica: string | null = bloco ? null : 'A ficha não tem o bloco ```json com a política; a ponte segue as regras de hoje.'
  if (bloco) {
    try {
      const j: unknown = JSON.parse(bloco[1]!)
      if (j && typeof j === 'object' && !Array.isArray(j)) politica = j as Record<string, unknown>
      else erroPolitica = 'O bloco JSON da ficha não é um objeto; a ponte segue as regras de hoje.'
    } catch (e) {
      erroPolitica = `O bloco JSON da ficha não abre (${String((e as Error).message).slice(0, 120)}); a ponte segue as regras de hoje.`
    }
  }
  cfg.ficha = {
    caminho: `~/acessos/${apelido}/ACESSOS.md`,
    modificadoEm: st.mtimeMs,
    // O documento para gente, sem o bloco da política, que a tela mostra à parte.
    documento: bloco ? texto.replace(bloco[0], '').replace(/\n{3,}/g, '\n\n').trim() : texto.trim(),
    politica,
    erroPolitica
  }
  const conta = politica?.conta
  if (typeof conta === 'string' && NOME_CONTA.test(conta))
    cfg.conta = { nome: conta, caminho: `~/acessos/_contas/${conta}.env`, nomes: nomesDoEnv(join(raiz, 'acessos', '_contas', `${conta}.env`)) }
  return cfg
}
