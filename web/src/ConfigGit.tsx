// O bloco Git da aba Configuração: conectar o GitHub do projeto, a identidade
// dos commits, o nível de git do Claude e os repositórios. O token vai num
// campo só de escrita e nunca volta para a tela.

import { useEffect, useId, useState } from 'react'
import { frasesDaSincronizacao, lerItensDigitados, linhaDaUltimaLeitura } from '../../compartilhado/tasks.ts'
import type { EstadoDeTasksDoAzure, EstadoGit, NivelGit } from '../../compartilhado/tipos.ts'
import { escrever, lerComChave, lerTasksDoAzure, salvarTasksDoAzure, sincronizarTasksDoAzure } from './dados.ts'
import { relativo } from './formatos.ts'

const NIVEIS: { id: NivelGit; titulo: string; texto: string }[] = [
  { id: 'so-local', titulo: 'Só local', texto: 'Commit na branch da atividade, sem push.' },
  { id: 'branch-da-atividade', titulo: 'Branch da atividade', texto: 'Push só da branch da atividade. PR e merge são seus. É a regra de hoje.' },
  { id: 'abre-pr', titulo: 'Abre PR', texto: 'Publica a branch e abre o pull request. O merge é seu.' },
  { id: 'merge-autonomo', titulo: 'Merge autônomo', texto: 'Abre o PR e faz o merge na base depois da revisão. Onde o merge publica sozinho, isto é deploy autônomo.' }
]

type Repo = { provedor: 'github' | 'azure'; id: string; dono: string; nome: string; privado: boolean; atualizadoEm: string | null }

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
    const r = await escrever(`/api/projetos/${apelido}/repositorios`, escolhido.provedor === 'azure' ? { provedor: 'azure', id: escolhido.id } : { dono: escolhido.dono, nome: escolhido.nome })
    setOcupado(null)
    if (!r.ok) return setErro((e) => ({ ...e, repos: r.mensagem }))
    setEscolhido(null)
    setRepos(null)
    aoMudar()
  }

  if (!git.gerenciavel)
    return (
      <>
        <section className="cfg-bloco" aria-label="Git">
          <div className="rotulo">Git</div>
          <div className="corpo">
            <p className="cfg-linha">
              A ficha deste projeto foi escrita à mão e usa a conta <b>{git.conta}</b>, compartilhada com outras integrações. Por enquanto, o git dele continua se ajustando na VPS, em ~/acessos. Nível de git hoje:{' '}
              <b>{NIVEIS.find((n) => n.id === git.nivel)?.titulo ?? 'Branch da atividade'}</b>.
            </p>
          </div>
        </section>
        {/* A ficha escrita à mão também pode ter o Azure conectado (o token mora na conta), e as tasks dependem só disso: sem este bloco aqui o projeto não teria onde marcar os itens. */}
        {git.azure && <ConfigTasksDoAzure apelido={apelido} />}
      </>
    )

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

      <ConfigAzure apelido={apelido} azure={git.azure} aoMudar={aoMudar} />
      {/* O bloco das tasks só existe com o Azure conectado: sem o token a ponte não tem como ler os cards (a rota recusa com 409). */}
      {git.azure && <ConfigTasksDoAzure apelido={apelido} />}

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
                    <b>
                      {r.url.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '')}
                      {r.somenteLeitura && <span className="selo">só leitura</span>}
                    </b>
                    <code>{r.pasta}</code>
                    {r.erro && <span className="recusa">{r.erro}</span>}
                  </span>
                  <span className="cfg-repo-estado">
                    {r.estado === 'pronto' ? 'clonado' : r.estado === 'clonando' ? 'clonando…' : r.estado === 'erro' ? 'falhou' : 'pasta sumiu'}
                  </span>
                  {r.estado === 'pronto' && <BranchBase apelido={apelido} pasta={r.pasta} base={r.branchBase ?? null} atual={r.branchAtual ?? null} aoMudar={aoMudar} />}
                  {r.estado === 'pronto' && <RegrasRepo apelido={apelido} r={r} aoMudar={aoMudar} />}
                </li>
              ))}
            </ul>
          ) : git.pastaEhRepositorio ? (
            <p className="cfg-linha">A pasta deste projeto já é um repositório. Vários repositórios num projeto assim ficam para depois.</p>
          ) : (
            <p className="cfg-linha">Nenhum repositório ainda.</p>
          )}
          {git.repositorios.filter((r) => r.estado === 'pronto').length > 1 ? (
            <p className="cfg-nota">
              Não existe repositório principal. Cada fase da atividade trabalha num repositório, e cada repositório tocado ganha a sua branch, publicada no remoto dele. Os só leitura entram como consulta: a Arquiteta lê e não escreve neles.
            </p>
          ) : (
            <p className="cfg-nota">Não existe repositório principal. Com um só, ele é a pasta onde a Arquiteta trabalha.</p>
          )}

          {(git.conectado || git.azure) && !(git.pastaEhRepositorio && !git.repositorios.length) && (
            <>
              {repos === null ? (
                <div className="cfg-linha-form">
                  <button className="botao" disabled={ocupado !== null} onClick={() => void carregarRepos()}>
                    {ocupado === 'lista' ? 'Buscando os repositórios…' : 'Adicionar repositório'}
                  </button>
                </div>
              ) : (
                <div className="cfg-escolher">
                  <input className="campo-nome" placeholder="Filtrar" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar repositórios" />
                  {visiveis.length ? (
                    <ul className="cfg-lista-gh" role="listbox" aria-label="Repositórios que o token enxerga">
                      {visiveis.map((r) => (
                        <li key={`${r.provedor}:${r.id}`}>
                          <button role="option" aria-selected={escolhido?.id === r.id && escolhido.provedor === r.provedor} onClick={() => setEscolhido(r)}>
                            <b>
                              {r.dono}/{r.nome}
                            </b>
                            <small>{r.provedor === 'azure' ? 'Azure DevOps' : 'GitHub'} · {r.privado ? 'privado' : 'público'}</small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="cfg-nada">O token não enxerga nenhum repositório{filtro ? ' com esse nome' : ''}.</p>
                  )}
                  <div className="cfg-linha-form">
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

/** A branch de onde nascem as branches das atividades neste repositório; a lista vem do remoto. */
function BranchBase({ apelido, pasta, base, atual, aoMudar }: { apelido: string; pasta: string; base: string | null; atual: string | null; aoMudar: () => void }) {
  const nome = pasta.split(/[\\/]/).pop() ?? pasta
  const [branches, setBranches] = useState<string[] | null>(null)
  const [escolhida, setEscolhida] = useState(base ?? '')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  async function carregar() {
    setOcupado(true)
    setErro(null)
    const r = await lerComChave<{ branches: string[]; base: string | null }>(`/api/projetos/${apelido}/repositorios/${encodeURIComponent(nome)}/branches`)
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    setBranches(r.dados.branches)
    setEscolhida(r.dados.base ?? r.dados.branches[0] ?? '')
  }

  async function salvar(qual = escolhida) {
    setOcupado(true)
    setErro(null)
    const r = await escrever<{ ambientesAtualizados: number; checkout?: { feito: boolean; mensagem: string } }>(`/api/projetos/${apelido}/branch-base`, { repositorio: nome, branchBase: qual })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    const co = r.checkout ? ` ${r.checkout.feito ? 'Clone' : 'Checkout não feito'}: ${r.checkout.mensagem.replace(/^clone /, '')}.` : ''
    setAviso(`${r.ambientesAtualizados ? `Base salva, também no ambientes.json (${r.ambientesAtualizados} ambiente${r.ambientesAtualizados === 1 ? '' : 's'}).` : 'Base salva.'}${co}`)
    setBranches(null)
    aoMudar()
  }

  return (
    <div className="cfg-base">
      <span className="cfg-nota">branch base</span>
      {branches === null ? (
        <>
          <code>{base ?? 'não definida'}</code>
          <button className="link" disabled={ocupado} onClick={() => void carregar()}>
            {ocupado ? 'buscando…' : 'trocar'}
          </button>
          {base && atual && atual !== base && (
            <>
              <span className="recusa">o clone está em {atual}</span>
              <button className="link" disabled={ocupado} onClick={() => void salvar(base)}>
                {ocupado ? 'levando…' : `levar para ${base}`}
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <select className="campo-nome" value={escolhida} onChange={(e) => setEscolhida(e.target.value)} aria-label={`Branch base de ${nome}`}>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <button className="botao principal" disabled={ocupado || !escolhida || (escolhida === base && atual === base)} onClick={() => void salvar()}>
            Salvar
          </button>
          <button className="link" onClick={() => setBranches(null)}>
            cancelar
          </button>
        </>
      )}
      {aviso && <span className="cfg-ok">{aviso}</span>}
      {erro && <span className="recusa">{erro}</span>}
    </div>
  )
}

/** Só leitura e arquivos protegidos de um repositório (servidor/protecao.ts). */
function RegrasRepo({ apelido, r, aoMudar }: { apelido: string; r: EstadoGit['repositorios'][number]; aoMudar: () => void }) {
  const nome = r.pasta.split(/[\\/]/).pop() ?? r.pasta
  const [aberto, setAberto] = useState(false)
  const [leitura, setLeitura] = useState(!!r.somenteLeitura)
  const [protegidos, setProtegidos] = useState((r.protegidos ?? []).join('\n'))
  const [escrita, setEscrita] = useState((r.escritaSoEm ?? []).join('\n'))
  const [mergeDoJean, setMergeDoJean] = useState(!!r.mergeDoJean)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  async function salvar() {
    setOcupado(true)
    setErro(null)
    const lista = protegidos.split('\n').map((l) => l.trim()).filter(Boolean)
    const pastas = escrita.split('\n').map((l) => l.trim()).filter(Boolean)
    const res = await escrever<{ notas: string[] }>(`/api/projetos/${apelido}/repositorio-regras`, { repositorio: nome, somenteLeitura: leitura, protegidos: lista, escritaSoEm: leitura ? [] : pastas, mergeDoJean })
    setOcupado(false)
    if (!res.ok) return setErro(res.mensagem)
    setAviso(['Regras salvas e aplicadas no clone.', ...res.notas].join(' '))
    setAberto(false)
    aoMudar()
  }

  const resumo = [
    r.somenteLeitura ? 'só leitura' : r.escritaSoEm?.length ? `escreve só em ${r.escritaSoEm.join(', ')}` : 'pode commitar',
    r.mergeDoJean ? (r.escritaSoEm?.length ? 'merge pela Mikoshi, com seu ok' : 'merge seu (PR)') : null,
    r.protegidos?.length ? `${r.protegidos.length} protegido${r.protegidos.length === 1 ? '' : 's'}` : null
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="cfg-regras">
      {!aberto ? (
        <>
          <span className="cfg-nota">regras</span>
          <code>{resumo}</code>
          <button className="link" onClick={() => setAberto(true)}>
            mudar
          </button>
          {aviso && <span className="cfg-ok">{aviso}</span>}
        </>
      ) : (
        <div className="cfg-regras-form">
          <label className="cfg-check">
            <input type="checkbox" checked={leitura} onChange={(e) => setLeitura(e.target.checked)} disabled={ocupado} /> só leitura: nada de commit, push, branch ou PR (travado no próprio git)
          </label>
          {!leitura && (
            <label className="campo-texto">
              <span>Escrita só em · pastas em que o Claude escreve, uma por linha (vazio = o repositório inteiro); o resto fica só leitura</span>
              <textarea className="comentario cfg-alvos" rows={2} spellCheck={false} value={escrita} onChange={(e) => setEscrita(e.target.value)} placeholder="api/v1" disabled={ocupado} />
            </label>
          )}
          {!leitura && (
            <label className="cfg-check">
              <input type="checkbox" checked={mergeDoJean} onChange={(e) => setMergeDoJean(e.target.checked)} disabled={ocupado} /> push na base travado no git: agente nenhum empurra para a base. Sem pastas de escrita, o merge é meu, por PR (a Mikoshi só publica a branch); com pastas de escrita (repositório de outra equipe), a Mikoshi faz o merge quando eu aprovo o cartão de merge
            </label>
          )}
          <label className="campo-texto">
            <span>Arquivos protegidos · o Claude não lê; um caminho por linha, relativo ao repositório</span>
            <textarea className="comentario cfg-alvos" rows={3} spellCheck={false} value={protegidos} onChange={(e) => setProtegidos(e.target.value)} placeholder="app/config/config.php" disabled={ocupado} />
          </label>
          <div className="cfg-linha-form">
            <button className="botao principal" disabled={ocupado} onClick={() => void salvar()}>
              {ocupado ? 'Aplicando…' : 'Salvar regras'}
            </button>
            <button className="link" disabled={ocupado} onClick={() => (setAberto(false), setErro(null))}>
              cancelar
            </button>
          </div>
          <p className="cfg-nota">Protegido fica sem permissão de leitura no disco e fora do onboarding. Um agente com acesso ao terminal ainda conseguiria desfazer; travar de vez é uma mudança na ponte.</p>
        </div>
      )}
      {erro && <span className="recusa">{erro}</span>}
    </div>
  )
}

/** O Azure DevOps do projeto: organização e token pessoal (PAT), testados antes de guardar. */
function ConfigAzure({ apelido, azure, aoMudar }: { apelido: string; azure: EstadoGit['azure']; aoMudar: () => void }) {
  const [org, setOrg] = useState(azure?.organizacao ?? '')
  const [token, setToken] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  async function conectar() {
    setOcupado(true)
    setErro(null)
    setAviso(null)
    const r = await escrever(`/api/projetos/${apelido}/git`, { provedor: 'azure', organizacao: org, token })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    setToken('')
    setAviso('Token testado no Azure DevOps e guardado.')
    aoMudar()
  }

  return (
    <section className="cfg-bloco" aria-label="Azure DevOps">
      <div className="rotulo">Azure DevOps</div>
      <div className="corpo">
        <p className="cfg-linha">
          {azure ? (
            <>
              Conectado à organização <b>{azure.organizacao}</b>
              {azure.usuario ? <> como <b>{azure.usuario}</b></> : null}. O token fica em <code>~/acessos/_contas/web-{apelido}.env</code> e não volta para a tela.
            </>
          ) : (
            <>
              <b>Não conectado.</b> Para repositórios no Azure DevOps: crie um token pessoal (PAT) na organização, com o escopo <b>Code: Read & write</b> (e <b>Work Items: Read</b>, para as tasks do Azure aparecerem aqui), e informe o nome da organização (o que vem depois de dev.azure.com/).
            </>
          )}
        </p>
        <div className="cfg-linha-form">
          <input className="campo-nome" placeholder="organização" value={org} onChange={(e) => setOrg(e.target.value)} aria-label="Organização do Azure DevOps" maxLength={50} />
          <input
            className="campo-nome campo-token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={azure ? 'Colar um token novo para trocar' : 'Token pessoal (PAT)'}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            aria-label="Token do Azure DevOps"
          />
          <button className="botao principal" disabled={!org.trim() || !token.trim() || ocupado} onClick={() => void conectar()}>
            {ocupado ? 'Testando…' : azure ? 'Trocar token' : 'Conectar'}
          </button>
        </div>
        {aviso && <p className="cfg-ok">{aviso}</p>}
        {erro && (
          <p className="recusa" role="alert">
            {erro}
          </p>
        )}
        <p className="cfg-nota">
          O push e a branch das atividades funcionam com o Azure DevOps. Abrir PR e fazer merge lá a Arquiteta ainda não sabe: a ponte só tem a integração do GitHub.
        </p>
      </div>
    </section>
  )
}

/**
 * As tasks do Azure: de quais itens (pais) a Mikoshi lê os cards filhos. A Mikoshi só LÊ o Azure; a configuração mora no projeto
 * (`/api/projetos/<a>/tasks-azure`) e a leitura corre sozinha a cada poucos minutos, então "Sincronizar agora" só adianta o relógio.
 */
function ConfigTasksDoAzure({ apelido }: { apelido: string }) {
  const [estado, setEstado] = useState<EstadoDeTasksDoAzure | null>(null)
  const [falhaDeLeitura, setFalhaDeLeitura] = useState<string | null>(null)
  const [projeto, setProjeto] = useState('')
  const [itens, setItens] = useState('')
  const [responsavel, setResponsavel] = useState('')
  const [ocupado, setOcupado] = useState<'salvar' | 'sincronizar' | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const idProjeto = useId()
  const idItens = useId()
  const idResp = useId()

  /** Lê o estado; `preencher` põe o salvo nos campos (na primeira leitura e depois de salvar, nunca por cima do que o Jean está digitando). */
  async function ler(preencher: boolean) {
    const r = await lerTasksDoAzure(apelido)
    if (!r.ok) return setFalhaDeLeitura(r.mensagem)
    setFalhaDeLeitura(null)
    setEstado(r.dados)
    if (preencher) {
      setProjeto(r.dados.config?.projeto ?? '')
      setItens(r.dados.config?.itens.join(', ') ?? '')
      setResponsavel(r.dados.config?.responsavel ?? '')
    }
  }
  useEffect(() => {
    void ler(true)
    // O apelido não muda sem remontar a tela (a Configuração leva a chave do projeto).
  }, [apelido])

  const lidos = lerItensDigitados(itens)
  const salvo = estado?.config ?? null
  const mudou = projeto.trim() !== (salvo?.projeto ?? '') || (lidos.ok && lidos.itens.join(',') !== (salvo?.itens ?? []).join(',')) || responsavel.trim() !== (salvo?.responsavel ?? '')
  const podeSalvar = !!estado && ocupado === null && lidos.ok && projeto.trim() !== '' && mudou
  // O botão só existe com o que a rota exige: configuração salva com item e a ponte com o módulo (senão ela recusa com 409).
  const podeSincronizar = !!estado && estado.moduloDasTasks && (salvo?.itens.length ?? 0) > 0

  async function salvar() {
    if (!lidos.ok) return
    setOcupado('salvar')
    setErro(null)
    setAviso(null)
    const r = await salvarTasksDoAzure(apelido, { projeto: projeto.trim(), itens: lidos.itens, responsavel: responsavel.trim() || null })
    setOcupado(null)
    if (!r.ok) return setErro(r.mensagem)
    setAviso('Configuração salva. Os cards novos entram na próxima leitura.')
    await ler(true)
  }

  async function sincronizar() {
    setOcupado('sincronizar')
    setErro(null)
    setAviso(null)
    const r = await sincronizarTasksDoAzure(apelido)
    setOcupado(null)
    if (!r.ok) setErro(r.mensagem)
    else setAviso(frasesDaSincronizacao(r))
    await ler(false)
  }

  return (
    <section className="cfg-bloco" aria-label="Tasks do Azure">
      <div className="rotulo">Tasks do Azure</div>
      <div className="corpo">
        <p className="cfg-linha">A Mikoshi só lê o Azure. Entram como task os cards filhos dos itens que você marcar aqui; card novo aparece sozinho, em até 5 minutos.</p>

        <div className="tasks-cfg-campo">
          <label htmlFor={idProjeto}>Projeto no Azure</label>
          <input id={idProjeto} className="campo-nome" value={projeto} maxLength={64} disabled={ocupado !== null} onChange={(e) => setProjeto(e.target.value)} spellCheck={false} />
          <span className="cfg-nota">o nome do projeto no endereço do board: dev.azure.com/organização/PROJETO/… ou organização.visualstudio.com/PROJETO/… (não é o título do item)</span>
        </div>
        <div className="tasks-cfg-campo">
          <label htmlFor={idItens}>Itens acompanhados</label>
          <input id={idItens} className="campo-nome" value={itens} disabled={ocupado !== null} onChange={(e) => setItens(e.target.value)} spellCheck={false} inputMode="numeric" aria-invalid={!lidos.ok} aria-describedby={lidos.ok ? undefined : `${idItens}-erro`} />
          <span className="cfg-nota">o número do item pai, por exemplo 22068; vários, separados por vírgula ou espaço</span>
          {!lidos.ok && (
            <p id={`${idItens}-erro`} className="recusa" role="alert">
              {lidos.erro}
            </p>
          )}
        </div>
        <div className="tasks-cfg-campo">
          <label htmlFor={idResp}>Só os cards de</label>
          <input id={idResp} className="campo-nome" value={responsavel} maxLength={120} disabled={ocupado !== null} onChange={(e) => setResponsavel(e.target.value)} spellCheck={false} />
          <span className="cfg-nota">seu nome ou e-mail como aparece no Azure; vazio traz os de todos. Os cards das outras pessoas ficam só para consulta do chat, sem virar task</span>
        </div>

        <div className="cfg-linha-form">
          <button className="botao principal" disabled={!podeSalvar} onClick={() => void salvar()}>
            {ocupado === 'salvar' ? 'Salvando…' : 'Salvar'}
          </button>
          {podeSincronizar && (
            <button className="botao" disabled={ocupado !== null} onClick={() => void sincronizar()}>
              {ocupado === 'sincronizar' ? 'Lendo o Azure…' : 'Sincronizar agora'}
            </button>
          )}
        </div>
        {aviso && <p className="cfg-ok">{aviso}</p>}
        {erro && (
          <p className="recusa" role="alert">
            {erro}
          </p>
        )}
        {falhaDeLeitura && (
          <p className="recusa" role="alert">
            Não consegui ler o estado das tasks do Azure: {falhaDeLeitura}
          </p>
        )}
        {estado && (
          <p className="cfg-nota">
            {estado.moduloDasTasks
              ? linhaDaUltimaLeitura(estado.ultima, (iso) => relativo(iso, Date.now()))
              : 'A ponte desta máquina ainda não tem o módulo das tasks: a configuração fica salva e a leitura começa quando ele chegar.'}
          </p>
        )}
      </div>
    </section>
  )
}
