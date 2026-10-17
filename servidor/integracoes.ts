// As integrações de conta de um projeto além do git: Vercel e Railway.
//
// Cada projeto configurado pela tela é a sua própria conta (web-<apelido>), e
// os tokens ficam em ~/acessos/_contas/web-<apelido>.env com os nomes que a
// ponte da v1 já lê: VERCEL_TOKEN e RAILWAY_API_TOKEN. A política vai para a
// ficha: `integracoes.vercel` e `integracoes.railway`, com o nível (nenhum,
// leitura, total) e os projetos liberados, que é o formato que
// `interpretarFicha` (v1, src/main/acessos.ts) valida.
//
// Na Vercel, a ponte só deixa mexer nos projetos da lista (sem lista, em todos
// os que o token enxerga). Na Railway a lista não é aplicada: o limite é o token.
//
// Limite conhecido da ponte: na Vercel ela usa sempre o time
// `jeanprochas-projects`; projeto noutro time da Vercel pede uma mudança nela.

import type { EstadoIntegracoes, NivelIntegracao, ServicoIntegracao } from '../compartilhado/tipos.ts'
import { contaWeb, gerenciavel, gravarPoliticaDaTela, lerPoliticaDaTela, lerTokenDaConta, gravarTokenDaConta, temTokenNaConta } from './gitprojeto.ts'
import { lerProjetos } from './projetos.ts'

export type ClienteServico = {
  /** Quem é o dono do token; `null` quando o serviço recusa. */
  testar(token: string): Promise<{ usuario: string } | null>
  /** Os projetos que o token enxerga, pelo nome. */
  projetos(token: string): Promise<string[]>
}

const VARIAVEL: Record<ServicoIntegracao, string> = { vercel: 'VERCEL_TOKEN', railway: 'RAILWAY_API_TOKEN' }
const NOME: Record<ServicoIntegracao, string> = { vercel: 'Vercel', railway: 'Railway' }
const NIVEIS: NivelIntegracao[] = ['nenhum', 'leitura', 'total']

export const vercelDeVerdade: ClienteServico = {
  async testar(token) {
    const r = await fetch('https://api.vercel.com/v2/user', { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
    if (r.status === 401 || r.status === 403) return null
    if (!r.ok) throw new Error(`a Vercel respondeu ${r.status}`)
    const j = (await r.json()) as { user?: { username?: string; email?: string } }
    return { usuario: j.user?.username ?? j.user?.email ?? 'conta da Vercel' }
  },
  async projetos(token) {
    const nomes = new Set<string>()
    const listar = async (time?: string) => {
      const r = await fetch(`https://api.vercel.com/v9/projects?limit=100${time ? `&teamId=${encodeURIComponent(time)}` : ''}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) })
      if (r.ok) for (const p of ((await r.json()) as { projects?: { name: string }[] }).projects ?? []) nomes.add(p.name)
    }
    await listar()
    const t = await fetch('https://api.vercel.com/v2/teams?limit=50', { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
    if (t.ok) for (const time of ((await t.json()) as { teams?: { id: string }[] }).teams ?? []) await listar(time.id)
    return [...nomes].sort((a, b) => a.localeCompare(b))
  }
}

async function railwayGraphql<T>(token: string, query: string): Promise<{ status: number; dados: T | null }> {
  const r = await fetch('https://backboard.railway.com/graphql/v2', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(15_000)
  })
  if (!r.ok) return { status: r.status, dados: null }
  const j = (await r.json()) as { data?: T; errors?: unknown[] }
  return { status: j.errors?.length ? 401 : 200, dados: j.data ?? null }
}

export const railwayDeVerdade: ClienteServico = {
  async testar(token) {
    const r = await railwayGraphql<{ me?: { email?: string; name?: string } }>(token, 'query { me { email name } }')
    if (r.status === 401 || r.status === 403 || !r.dados?.me) return null
    if (r.status !== 200) throw new Error(`a Railway respondeu ${r.status}`)
    return { usuario: r.dados.me.email ?? r.dados.me.name ?? 'conta da Railway' }
  },
  async projetos(token) {
    const r = await railwayGraphql<{ projects?: { edges?: { node: { name: string } }[] } }>(token, 'query { projects { edges { node { name } } } }')
    return (r.dados?.projects?.edges ?? []).map((e) => e.node.name).sort((a, b) => a.localeCompare(b))
  }
}

export type Clientes = Record<ServicoIntegracao, ClienteServico>
export const clientesDeVerdade: Clientes = { vercel: vercelDeVerdade, railway: railwayDeVerdade }

type Recusa = { ok: false; status: 400 | 404 | 409 | 500; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

export function estadoIntegracoes(raiz: string, apelido: string): EstadoIntegracoes {
  const pol = lerPoliticaDaTela(raiz, apelido)
  const integ = (pol?.integracoes ?? {}) as Record<string, { nivel?: NivelIntegracao; projetos?: string[]; usuario?: string }>
  const um = (s: ServicoIntegracao) => ({
    conectado: temTokenNaConta(raiz, apelido, VARIAVEL[s]),
    usuario: integ[s]?.usuario ?? null,
    nivel: integ[s]?.nivel ?? 'nenhum',
    projetos: integ[s]?.projetos ?? []
  })
  return { gerenciavel: gerenciavel(raiz, apelido), vercel: um('vercel'), railway: um('railway') }
}

export async function projetosDoServico(raiz: string, apelido: string, servico: unknown, clientes: Clientes): Promise<{ ok: true; projetos: string[] } | Recusa> {
  if (servico !== 'vercel' && servico !== 'railway') return recusa(400, 'servico-invalido', 'Serviço desconhecido.')
  const token = lerTokenDaConta(raiz, apelido, VARIAVEL[servico])
  if (!token) return recusa(409, 'sem-token', `Conecte a ${NOME[servico]} do projeto primeiro.`)
  try {
    return { ok: true, projetos: await clientes[servico].projetos(token) }
  } catch (e) {
    return recusa(500, 'servico-fora', `Não consegui falar com a ${NOME[servico]}: ${String((e as Error).message).slice(0, 160)}`)
  }
}

/** Conectar (token), e/ou mudar o nível e os projetos liberados de uma integração. */
export async function salvarIntegracao(raiz: string, apelido: string, corpo: unknown, clientes: Clientes): Promise<{ ok: true } | Recusa> {
  const p = lerProjetos(raiz).find((x) => x.apelido === apelido)
  if (!p) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  if (!gerenciavel(raiz, apelido)) return recusa(409, 'ficha-manual', 'A ficha deste projeto foi escrita à mão e usa uma conta compartilhada. Por enquanto, as integrações dele se ajustam na VPS, em ~/acessos.')
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const servico = c.servico
  if (servico !== 'vercel' && servico !== 'railway') return recusa(400, 'servico-invalido', 'Serviço desconhecido.')
  let usuario: string | null = null

  if (c.token !== undefined) {
    const token = typeof c.token === 'string' ? c.token.trim() : ''
    if (!/^[A-Za-z0-9_-]{16,200}$/.test(token)) return recusa(400, 'token-invalido', `Isso não parece um token da ${NOME[servico]}.`)
    let quem: Awaited<ReturnType<ClienteServico['testar']>>
    try {
      quem = await clientes[servico].testar(token)
    } catch (e) {
      return recusa(500, 'servico-fora', `Não consegui falar com a ${NOME[servico]} para testar o token: ${String((e as Error).message).slice(0, 160)}`)
    }
    if (!quem) return recusa(400, 'token-recusado', `A ${NOME[servico]} recusou este token. Confira se ele não venceu e se foi copiado inteiro.`)
    const r = gravarTokenDaConta(raiz, apelido, VARIAVEL[servico], token)
    if (!r.ok) return recusa(409, 'conta-alheia', r.mensagem)
    usuario = quem.usuario
  }
  let nivel: NivelIntegracao | undefined
  if (c.nivel !== undefined) {
    if (!NIVEIS.includes(c.nivel as NivelIntegracao)) return recusa(400, 'nivel-invalido', 'Nível desconhecido.')
    nivel = c.nivel as NivelIntegracao
    if (nivel !== 'nenhum' && !temTokenNaConta(raiz, apelido, VARIAVEL[servico]) && c.token === undefined)
      return recusa(409, 'sem-token', `Conecte a ${NOME[servico]} antes de ligar a integração.`)
  }
  let projetos: string[] | undefined
  if (c.projetos !== undefined) {
    if (!Array.isArray(c.projetos) || c.projetos.some((x) => typeof x !== 'string' || !/^[A-Za-z0-9._ -]{1,100}$/.test(x)) || c.projetos.length > 50)
      return recusa(400, 'projetos-invalidos', 'Lista de projetos inválida.')
    projetos = [...new Set(c.projetos as string[])]
  }
  if (usuario === null && nivel === undefined && projetos === undefined) return recusa(400, 'nada-a-mudar', 'Nada para salvar.')
  gravarPoliticaDaTela(raiz, apelido, p.nome ?? apelido, (pol) => {
    const integracoes = { ...((pol.integracoes ?? {}) as Record<string, Record<string, unknown>>) }
    const atual: Record<string, unknown> = {
      ...(integracoes[servico] ?? { nivel: 'nenhum' }),
      ...(usuario !== null ? { usuario } : {}),
      ...(nivel !== undefined ? { nivel } : {}),
      ...(projetos !== undefined ? { projetos } : {})
    }
    // Lista vazia: sem limite de projeto (a ponte lê ausência como "todos os que o token enxerga").
    if (projetos?.length === 0) delete atual.projetos
    integracoes[servico] = atual
    return { ...pol, conta: contaWeb(apelido), integracoes }
  })
  return { ok: true }
}
