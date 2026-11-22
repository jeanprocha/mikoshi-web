// As rotas da mesa (o endereço de cada tela), como funções puras: o `navegacao.ts` as liga ao `location` e à History, e os testes as
// chamam sem navegador. Cada projeto é uma workstation (uma por vez na tela) e cada atividade ou task é uma aba dentro dela.

// 31/10 (docs/CONVERSA-NA-WEB.md §11): a Conversa não é mais uma aba por projeto — é o painel da sessão principal, na home
// e no projeto, e o chat da atividade na tela dela. `/p/<apelido>/conversa` (30/10) cai na Visão geral do projeto.
export type Rota = { tipo: 'inicio' } | { tipo: 'projeto'; apelido: string } | { tipo: 'task'; apelido: string; id: string } | { tipo: 'nova'; apelido: string } | { tipo: 'config'; apelido: string; secao?: string } | { tipo: 'atividade'; slug: string } | { tipo: 'regua'; referencia?: string }

export function doCaminho(caminhoAtual: string): Rota {
  const g = /^\/regua(?:\/([A-Za-z0-9][A-Za-z0-9._-]{0,79}))?\/?$/.exec(caminhoAtual)
  if (g) return g[1] ? { tipo: 'regua', referencia: g[1] } : { tipo: 'regua' }
  const a = /^\/a\/([a-z0-9][a-z0-9-]{0,159})\/?$/.exec(caminhoAtual)
  if (a) return { tipo: 'atividade', slug: a[1]! }
  // O id da task é o mesmo da ponte: T/P e número, ou o número do card do Azure, com `.n` nas filhas. Aqui basta letras, dígitos e ponto
  // (quem confere o formato de verdade é o servidor, que responde 404 a um id que não existe).
  const t = /^\/p\/([a-z0-9][a-z0-9._-]{0,40})\/t\/([A-Za-z0-9][A-Za-z0-9.]{0,19})\/?$/.exec(caminhoAtual)
  if (t) return { tipo: 'task', apelido: t[1]!, id: t[2]! }
  const p = /^\/p\/([a-z0-9][a-z0-9._-]{0,40})(?:\/(nova|config|conversa)(?:\/([a-z]{1,20}))?)?\/?$/.exec(caminhoAtual)
  if (p) return p[2] === 'nova' ? { tipo: 'nova', apelido: p[1]! } : p[2] === 'config' ? { tipo: 'config', apelido: p[1]!, ...(p[3] ? { secao: p[3] } : {}) } : { tipo: 'projeto', apelido: p[1]! }
  return { tipo: 'inicio' }
}

export const caminho = (r: Rota) =>
  r.tipo === 'regua' ? (r.referencia ? `/regua/${r.referencia}` : '/regua') : r.tipo === 'atividade' ? `/a/${r.slug}` : r.tipo === 'projeto' ? `/p/${r.apelido}` : r.tipo === 'task' ? `/p/${r.apelido}/t/${r.id}` : r.tipo === 'nova' ? `/p/${r.apelido}/nova` : r.tipo === 'config' ? `/p/${r.apelido}/config${r.secao ? `/${r.secao}` : ''}` : '/'

