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
