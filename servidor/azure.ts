// O Azure DevOps de um projeto (os repositórios do REIN estão lá): quem é o
// dono do token pessoal (PAT) e quais repositórios a organização tem. Mesma
// ideia do github.ts, injetável para os testes não saírem para a rede.
//
// Autenticação: Basic com usuário vazio e o PAT como senha. Um PAT inválido o
// Azure DevOps não responde com 401 sempre: às vezes devolve 203 com a página
// de login, por isso só 200 conta como "aceitou".

export type RepositorioAzure = { id: string; projeto: string; nome: string; urlWeb: string; urlClone: string; desativado: boolean }

export type ClienteAzure = {
  /** `null` quando o Azure DevOps recusa o token para essa organização. */
  testar(token: string, organizacao: string): Promise<{ usuario: string | null } | null>
  repositorios(token: string, organizacao: string): Promise<RepositorioAzure[]>
}

export const ORGANIZACAO = /^[A-Za-z0-9][A-Za-z0-9-]{0,49}$/

const cabecalhos = (token: string) => ({ authorization: `Basic ${Buffer.from(`:${token}`).toString('base64')}`, accept: 'application/json' })

/** Tira o `org@` do endereço de clone que a API devolve: a credencial vem do helper, não da URL. */
export const urlSemUsuario = (u: string) => u.replace(/^https:\/\/[^@/]+@/, 'https://')

export const azureDeVerdade: ClienteAzure = {
  async testar(token, organizacao) {
    const r = await fetch(`https://dev.azure.com/${organizacao}/_apis/projects?api-version=7.1&$top=1`, { headers: cabecalhos(token), redirect: 'manual', signal: AbortSignal.timeout(10_000) })
    if (r.status !== 200) {
      if ([203, 302, 401, 403, 404].includes(r.status)) return null
      throw new Error(`o Azure DevOps respondeu ${r.status}`)
    }
    // Quem é: o perfil exige escopo próprio; sem ele, segue sem o nome.
    let usuario: string | null = null
    try {
      const p = await fetch('https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.1', { headers: cabecalhos(token), redirect: 'manual', signal: AbortSignal.timeout(10_000) })
      if (p.status === 200) usuario = ((await p.json()) as { displayName?: string; emailAddress?: string }).emailAddress ?? null
    } catch {
      /* sem o nome, sem problema */
    }
    return { usuario }
  },
  async repositorios(token, organizacao) {
    const r = await fetch(`https://dev.azure.com/${organizacao}/_apis/git/repositories?api-version=7.1`, { headers: cabecalhos(token), redirect: 'manual', signal: AbortSignal.timeout(15_000) })
    if (r.status !== 200) throw new Error(`o Azure DevOps respondeu ${r.status} ao listar os repositórios`)
    const j = (await r.json()) as { value?: { id: string; name: string; project?: { name?: string }; remoteUrl?: string; webUrl?: string; isDisabled?: boolean }[] }
    return (j.value ?? [])
      .filter((x) => x.remoteUrl)
      .map((x) => ({ id: x.id, projeto: x.project?.name ?? '', nome: x.name, urlWeb: x.webUrl ?? '', urlClone: urlSemUsuario(x.remoteUrl!), desativado: x.isDisabled === true }))
  }
}

// ------------------------------------------------------------------ work items (21/11/2026)
// O Azure é SÓ LEITURA para a plataforma (decisão do dono): este cliente nunca escreve lá. Fica à parte do `ClienteAzure`
// de propósito: há dublês do `ClienteAzure` em outros testes, e acrescentar método ali os quebraria.

export type ItemDoAzure = {
  id: number
  titulo: string
  estado: string
  tipo: string
  responsavel: { nome: string; email: string | null } | null
  iteracao: string | null
  mudouEm: string | null
  descricao: string | null
  filhos: number[]
}
export type ComentarioDoAzure = { por: string; em: string; texto: string }

export type ClienteDeItensDoAzure = {
  /** Os itens pedidos. `relacoes: true` traz `filhos` (e não traz os campos de texto longos); sem ele traz os campos. Id que não existe fica de fora. */
  itens(token: string, organizacao: string, projeto: string, ids: number[], opcoes?: { relacoes?: boolean }): Promise<ItemDoAzure[]>
  comentarios(token: string, organizacao: string, projeto: string, id: number): Promise<ComentarioDoAzure[]>
}

/** O Azure recusou (token sem permissão, página de login, projeto que não existe): a diferença de um erro de rede. */
export class RecusaDoAzure extends Error {
  readonly status: number
  constructor(status: number, mensagem: string) {
    super(mensagem)
    this.status = status
  }
}

/** O teto do `workitemsbatch` da API. */
const LOTE_DE_ITENS = 200
const CAMPOS_DO_ITEM = ['System.Id', 'System.Title', 'System.State', 'System.WorkItemType', 'System.AssignedTo', 'System.IterationPath', 'System.ChangedDate', 'System.Description']

/** As mensagens nunca levam o token nem os cabeçalhos: só o status e o nome do projeto/organização. */
function conferirResposta(status: number, organizacao: string, projeto: string) {
  if (status === 200) return
  if ([203, 302, 401, 403].includes(status)) throw new RecusaDoAzure(status, 'o Azure DevOps recusou o token para ler os work items (ele precisa da permissão Work Items: Read)')
  if (status === 404) throw new RecusaDoAzure(404, `o Azure DevOps não achou o projeto "${projeto}" na organização "${organizacao}"`)
  throw new Error(`o Azure DevOps respondeu ${status} ao ler os work items`)
}

/** `System.AssignedTo` vem como objeto (`displayName`, `uniqueName`) ou como texto `Nome <email>`, conforme a versão e o escopo do token. */
function responsavelDe(v: unknown): ItemDoAzure['responsavel'] {
  if (v && typeof v === 'object') {
    const o = v as { displayName?: unknown; uniqueName?: unknown }
    const nome = typeof o.displayName === 'string' ? o.displayName.trim() : ''
    const email = typeof o.uniqueName === 'string' && o.uniqueName.trim() ? o.uniqueName.trim() : null
    return nome || email ? { nome: nome || (email as string), email } : null
  }
  if (typeof v === 'string' && v.trim()) {
    const m = /^(.*?)\s*<([^<>]*)>\s*$/.exec(v.trim())
    if (m) return { nome: m[1]!.trim() || m[2]!.trim(), email: m[2]!.trim() || null }
    return { nome: v.trim(), email: v.includes('@') ? v.trim() : null }
  }
  return null
}

/** O id de um work item é o último segmento numérico do endereço da relação. */
function idDaRelacao(url: string): number | null {
  const segmentos = url.split(/[?#]/)[0]!.split('/').filter((s) => /^\d+$/.test(s))
  const n = Number(segmentos[segmentos.length - 1])
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

type ItemCru = { id?: unknown; fields?: Record<string, unknown>; relations?: { rel?: unknown; url?: unknown }[] } | null

function itemDe(cru: ItemCru): ItemDoAzure | null {
  if (!cru || typeof cru.id !== 'number') return null
  const f = cru.fields ?? {}
  const texto = (k: string) => (typeof f[k] === 'string' ? (f[k] as string) : null)
  const filhos: number[] = []
  for (const r of cru.relations ?? []) {
    if (r?.rel !== 'System.LinkTypes.Hierarchy-Forward' || typeof r.url !== 'string') continue
    const id = idDaRelacao(r.url)
    if (id !== null && !filhos.includes(id)) filhos.push(id)
  }
  return {
    id: cru.id,
    titulo: texto('System.Title') ?? '',
    estado: texto('System.State') ?? '',
    tipo: texto('System.WorkItemType') ?? '',
    responsavel: responsavelDe(f['System.AssignedTo']),
    iteracao: texto('System.IterationPath'),
    mudouEm: texto('System.ChangedDate'),
    descricao: texto('System.Description'),
    filhos
  }
}

export function criarClienteDeItens(buscar: typeof fetch = fetch): ClienteDeItensDoAzure {
  const base = (organizacao: string, projeto: string) => `https://dev.azure.com/${organizacao}/${encodeURIComponent(projeto)}/_apis/wit`
  return {
    async itens(token, organizacao, projeto, ids, opcoes = {}) {
      const itens: ItemDoAzure[] = []
      for (let i = 0; i < ids.length; i += LOTE_DE_ITENS) {
        // `$expand` e `fields` não combinam na API: com as relações vêm todos os campos, sem elas pedimos só os que usamos.
        const corpo = opcoes.relacoes ? { ids: ids.slice(i, i + LOTE_DE_ITENS), errorPolicy: 'omit', $expand: 'relations' } : { ids: ids.slice(i, i + LOTE_DE_ITENS), errorPolicy: 'omit', fields: CAMPOS_DO_ITEM }
        const r = await buscar(`${base(organizacao, projeto)}/workitemsbatch?api-version=7.1`, {
          method: 'POST',
          headers: { ...cabecalhos(token), 'content-type': 'application/json' },
          body: JSON.stringify(corpo),
          redirect: 'manual',
          signal: AbortSignal.timeout(15_000)
        })
        conferirResposta(r.status, organizacao, projeto)
        const j = (await r.json()) as { value?: ItemCru[] }
        // Com `errorPolicy: omit` o que não existe pode vir `null`.
        for (const cru of j.value ?? []) {
          const item = itemDe(cru)
          if (item) itens.push(item)
        }
      }
      return itens
    },
    async comentarios(token, organizacao, projeto, id) {
      const r = await buscar(`${base(organizacao, projeto)}/workItems/${id}/comments?api-version=7.1-preview.4&$top=50&order=desc`, { headers: cabecalhos(token), redirect: 'manual', signal: AbortSignal.timeout(15_000) })
      conferirResposta(r.status, organizacao, projeto)
      const j = (await r.json()) as { comments?: { text?: unknown; createdBy?: { displayName?: unknown }; createdDate?: unknown }[] }
      return (j.comments ?? []).map((c) => ({
        por: typeof c.createdBy?.displayName === 'string' ? c.createdBy.displayName : 'alguém',
        em: typeof c.createdDate === 'string' ? c.createdDate : '',
        texto: typeof c.text === 'string' ? c.text : ''
      }))
    }
  }
}

export const itensDoAzureDeVerdade = criarClienteDeItens()
