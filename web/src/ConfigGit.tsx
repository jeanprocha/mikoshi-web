// O bloco Git da aba Configuração: conectar o GitHub do projeto, a identidade
// dos commits, o nível de git do Claude e os repositórios. O token vai num
// campo só de escrita e nunca volta para a tela.

import { useState } from 'react'
import type { EstadoGit, NivelGit } from '../../compartilhado/tipos.ts'
import { escrever, lerComChave } from './dados.ts'

const NIVEIS: { id: NivelGit; titulo: string; texto: string }[] = [
  { id: 'so-local', titulo: 'Só local', texto: 'Commit na branch da atividade, sem push.' },
  { id: 'branch-da-atividade', titulo: 'Branch da atividade', texto: 'Push só da branch da atividade. PR e merge são seus. É a regra de hoje.' },
  { id: 'abre-pr', titulo: 'Abre PR', texto: 'Publica a branch e abre o pull request. O merge é seu.' },
  { id: 'merge-autonomo', titulo: 'Merge autônomo', texto: 'Abre o PR e faz o merge na base depois da revisão. Onde o merge publica sozinho, isto é deploy autônomo.' }
]

type Repo = { dono: string; nome: string; privado: boolean; atualizadoEm: string }

function Recusa({ texto }: { texto: string | null }) {
  return texto ? (
    <p className="recusa" role="alert">
      {texto}
    </p>
  ) : null
}

export function ConfigGit({ apelido, git, aoMudar }: { apelido: string; git: EstadoGit; aoMudar: () => void }) {
  const [token, setToken] = useState('')
  const [nome, setNome] = useState(git.identidade?.nome ?? '')
  const [email, setEmail] = useState(git.identidade?.email ?? '')
  const atual: NivelGit = git.nivel ?? 'branch-da-atividade'
  const [nivel, setNivel] = useState<NivelGit>(atual)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [erro, setErro] = useState<Record<string, string | null>>({})
  const [aviso, setAviso] = useState<Record<string, string | null>>({})
  const [repos, setRepos] = useState<Repo[] | null>(null)
  const [filtro, setFiltro] = useState('')
  const [escolhido, setEscolhido] = useState<Repo | null>(null)
  const [principal, setPrincipal] = useState(false)

  async function salvar(bloco: string, corpo: Record<string, unknown>, ok: string) {
    setOcupado(bloco)
    setErro((e) => ({ ...e, [bloco]: null }))
    setAviso((a) => ({ ...a, [bloco]: null }))
    const r = await escrever(`/api/projetos/${apelido}/git`, corpo)
    setOcupado(null)
    if (!r.ok) return setErro((e) => ({ ...e, [bloco]: r.mensagem }))
    setAviso((a) => ({ ...a, [bloco]: ok }))
    if (bloco === 'token') setToken('')
    aoMudar()
  }

  async function carregarRepos() {
    setOcupado('lista')
    setErro((e) => ({ ...e, repos: null }))
    const r = await lerComChave<Repo[]>(`/api/projetos/${apelido}/github/repositorios`)
    setOcupado(null)
    if (!r.ok) return setErro((e) => ({ ...e, repos: r.mensagem }))
    setRepos(r.dados)
  }

  async function clonar() {
    if (!escolhido) return
    setOcupado('clonar')
    setErro((e) => ({ ...e, repos: null }))
    const r = await escrever(`/api/projetos/${apelido}/repositorios`, { dono: escolhido.dono, nome: escolhido.nome, principal })
    setOcupado(null)
    if (!r.ok) return setErro((e) => ({ ...e, repos: r.mensagem }))
    setEscolhido(null)
    setRepos(null)
    aoMudar()
  }

  if (!git.gerenciavel)
    return (
      <section className="cfg-bloco" aria-label="Git">
        <div className="rotulo">Git</div>
        <div className="corpo">
          <p className="cfg-linha">
            A ficha deste projeto foi escrita à mão e usa a conta <b>{git.conta}</b>, compartilhada com outras integrações. Por enquanto, o git dele continua se ajustando na VPS, em ~/acessos. Nível de git hoje:{' '}
            <b>{NIVEIS.find((n) => n.id === git.nivel)?.titulo ?? 'Branch da atividade'}</b>.
          </p>
        </div>
      </section>
    )

  const temPrincipal = git.repositorios.some((r) => r.principal)
  const visiveis = (repos ?? []).filter((r) => `${r.dono}/${r.nome}`.toLowerCase().includes(filtro.trim().toLowerCase())).slice(0, 50)

  return (
    <>
      <section className="cfg-bloco" aria-label="GitHub">
        <div className="rotulo">GitHub</div>
        <div className="corpo">
          <p className="cfg-linha">
            {git.conectado ? (
              <>
                Conectado{git.usuario ? <> como <b>{git.usuario}</b></> : null}. O token fica em <code>~/acessos/_contas/web-{apelido}.env</code> e não volta para a tela.
              </>
            ) : (
              <>
                <b>Ainda não conectado.</b> Use um token só deste projeto: no GitHub, crie um token fine-grained com acesso <b>só aos repositórios deste projeto</b>, permissão <b>Contents: leitura e escrita</b> e, para os níveis "Abre PR" e "Merge autônomo", também <b>Pull requests: leitura e escrita</b>.
              </>
            )}
          </p>
          <div className="cfg-linha-form">
            <input
              className="campo-nome campo-token"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={git.conectado ? 'Colar um token novo para trocar' : 'github_pat_… ou ghp_…'}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              aria-label="Token do GitHub"
            />
            <button className="botao principal" disabled={!token.trim() || ocupado !== null} onClick={() => void salvar('token', { token }, 'Token testado no GitHub e guardado.')}>
              {ocupado === 'token' ? 'Testando…' : git.conectado ? 'Trocar token' : 'Conectar'}
            </button>
            <a className="link cfg-nota" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
              criar o token no GitHub
            </a>
          </div>
          {aviso.token && <p className="cfg-ok">{aviso.token}</p>}
          <Recusa texto={erro.token ?? null} />

          <div className="cfg-linha-form">
            <input className="campo-nome" placeholder="Nome nos commits" value={nome} onChange={(e) => setNome(e.target.value)} aria-label="Nome nos commits" maxLength={80} />
            <input className="campo-nome" placeholder="E-mail nos commits" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-mail nos commits" maxLength={120} />
            <button
              className="botao"
              disabled={!nome.trim() || !email.trim() || ocupado !== null || (nome === git.identidade?.nome && email === git.identidade?.email)}
              onClick={() => void salvar('identidade', { identidade: { nome, email } }, 'Identidade salva; vale nos clones deste projeto.')}
            >
              Salvar identidade
            </button>
          </div>
          {aviso.identidade && <p className="cfg-ok">{aviso.identidade}</p>}
          <Recusa texto={erro.identidade ?? null} />
        </div>
      </section>

      <section className="cfg-bloco" aria-label="Permissão de git">
        <div className="rotulo">Permissão de git</div>
        <div className="corpo">
          <div className="niveis" role="radiogroup" aria-label="Nível de git do Claude">
            {NIVEIS.map((n) => {
              const disponivel = git.niveisDisponiveis.includes(n.id)
              return (
                <button key={n.id} role="radio" aria-checked={nivel === n.id} className="nivel" disabled={!disponivel || ocupado !== null} onClick={() => setNivel(n.id)}>
                  <strong>
                    {n.titulo}
                    {atual === n.id && <span className="rec">atual</span>}
                    {!disponivel && <span className="rec">ainda não disponível</span>}
                  </strong>
                  <span>{n.texto}</span>
                </button>
              )
            })}
          </div>
          <p className="cfg-nota">Valem em todos: nada de force push, nada de reescrever o histórico da base, nada de apagar branch ou repositório, e nada de push direto na base sem PR.</p>
          <div className="cfg-linha-form">
            <button className="botao principal" disabled={nivel === atual || ocupado !== null} onClick={() => void salvar('nivel', { nivel }, 'Nível salvo. Vale a partir da próxima sessão da Arquiteta neste projeto.')}>
              Salvar nível
            </button>
          </div>
          {aviso.nivel && <p className="cfg-ok">{aviso.nivel}</p>}
          <Recusa texto={erro.nivel ?? null} />
        </div>
      </section>

      <section className="cfg-bloco" aria-label="Repositórios">
        <div className="rotulo">Repositórios</div>
        <div className="corpo">
          {git.repositorios.length > 0 ? (
            <ul className="cfg-repos">
              {git.repositorios.map((r) => (
                <li key={r.url} data-estado={r.estado}>
                  <span className="marca-aba" aria-hidden="true" />
                  <span className="cfg-repo-nome">
                    <b>{r.url.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '')}</b>
                    <code>{r.pasta}</code>
                    {r.erro && <span className="recusa">{r.erro}</span>}
                  </span>
                  <span className="cfg-repo-estado">
                    {r.principal && <span className="rec">principal</span>}
                    {r.estado === 'pronto' ? 'clonado' : r.estado === 'clonando' ? 'clonando…' : r.estado === 'erro' ? 'falhou' : 'pasta sumiu'}
                  </span>
                </li>
              ))}
            </ul>
          ) : git.pastaEhRepositorio ? (
            <p className="cfg-linha">A pasta deste projeto já é um repositório. Vários repositórios num projeto assim ficam para depois.</p>
          ) : (
            <p className="cfg-linha">Nenhum repositório ainda. O primeiro vira o principal: é onde a Arquiteta trabalha.</p>
          )}
          <p className="cfg-nota">Com mais de um, a Arquiteta trabalha só no principal por enquanto.</p>

          {git.conectado && !(git.pastaEhRepositorio && !git.repositorios.length) && (
            <>
              {repos === null ? (
                <div className="cfg-linha-form">
                  <button className="botao" disabled={ocupado !== null} onClick={() => void carregarRepos()}>
                    {ocupado === 'lista' ? 'Buscando no GitHub…' : 'Adicionar repositório'}
                  </button>
                </div>
              ) : (
                <div className="cfg-escolher">
                  <input className="campo-nome" placeholder="Filtrar" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar repositórios" />
                  {visiveis.length ? (
                    <ul className="cfg-lista-gh" role="listbox" aria-label="Repositórios que o token enxerga">
                      {visiveis.map((r) => (
                        <li key={`${r.dono}/${r.nome}`}>
                          <button role="option" aria-selected={escolhido?.nome === r.nome && escolhido.dono === r.dono} onClick={() => setEscolhido(r)}>
                            <b>
                              {r.dono}/{r.nome}
                            </b>
                            <small>{r.privado ? 'privado' : 'público'}</small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="cfg-nada">O token não enxerga nenhum repositório{filtro ? ' com esse nome' : ''}.</p>
                  )}
                  <div className="cfg-linha-form">
                    {temPrincipal && (
                      <label className="cfg-check">
                        <input type="checkbox" checked={principal} onChange={(e) => setPrincipal(e.target.checked)} /> tornar o principal
                      </label>
                    )}
                    <button className="botao principal" disabled={!escolhido || ocupado !== null} onClick={() => void clonar()}>
                      {ocupado === 'clonar' ? 'Começando…' : escolhido ? `Clonar ${escolhido.nome}` : 'Escolha um repositório'}
                    </button>
                    <button className="botao" onClick={() => (setRepos(null), setEscolhido(null))}>
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          <Recusa texto={erro.repos ?? null} />
        </div>
      </section>
    </>
  )
}
