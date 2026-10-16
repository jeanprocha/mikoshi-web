// O que a plataforma pergunta ao GitHub, com o token do projeto: quem é o dono
// do token e quais repositórios ele enxerga. Injetável, para os testes não
// saírem para a rede.

export type RepositorioGitHub = { dono: string; nome: string; privado: boolean; url: string; atualizadoEm: string }

export type ClienteGitHub = {
  /** O login do dono do token; `null` quando o GitHub recusa o token. */
  usuario(token: string): Promise<{ login: string; venceEm: string | null } | null>
  repositorios(token: string): Promise<RepositorioGitHub[]>
  /** O endereço de clone de um repositório. */
  urlDeClone(dono: string, nome: string): string
}

const API = 'https://api.github.com'

function cabecalhos(token: string) {
  return { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28', 'user-agent': 'mikoshi-web' }
}

export const githubDeVerdade: ClienteGitHub = {
  async usuario(token) {
    const r = await fetch(`${API}/user`, { headers: cabecalhos(token), signal: AbortSignal.timeout(10_000) })
    if (r.status === 401 || r.status === 403) return null
    if (!r.ok) throw new Error(`o GitHub respondeu ${r.status}`)
    const j = (await r.json()) as { login?: string }
    if (!j.login) return null
    return { login: j.login, venceEm: r.headers.get('github-authentication-token-expiration') }
  },
  async repositorios(token) {
    const todos: RepositorioGitHub[] = []
    for (let pagina = 1; pagina <= 5; pagina++) {
      const r = await fetch(`${API}/user/repos?per_page=100&sort=updated&page=${pagina}`, { headers: cabecalhos(token), signal: AbortSignal.timeout(15_000) })
      if (!r.ok) throw new Error(`o GitHub respondeu ${r.status} ao listar os repositórios`)
      const lote = (await r.json()) as { name: string; owner: { login: string }; private: boolean; html_url: string; updated_at: string }[]
      for (const x of lote) todos.push({ dono: x.owner.login, nome: x.name, privado: x.private, url: x.html_url, atualizadoEm: x.updated_at })
      if (lote.length < 100) break
    }
    return todos
  },
  urlDeClone: (dono, nome) => `https://github.com/${dono}/${nome}.git`
}
