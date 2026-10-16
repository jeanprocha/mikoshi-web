// A aba Configuração da workstation: a ficha de acessos do projeto (G.22), que
// a ponte da v1 usa ao abrir cada sessão da Arquiteta. O git (GitHub, nível de
// permissão, repositórios) se configura aqui, em ConfigGit.tsx; o resto da
// ficha, por enquanto, se lê aqui e se edita na VPS. Dos `.env` aparecem só os
// nomes das variáveis.

import { useEffect, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ConfiguracaoProjeto } from '../../compartilhado/tipos.ts'
import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import { AvisoFalha } from './AvisoFalha.tsx'
import { ConfigGit } from './ConfigGit.tsx'
import { ConfigOnboarding } from './ConfigOnboarding.tsx'
import { projeto as nomeDoProjeto } from './formatos.ts'

const NIVEL: Record<string, string> = { nenhum: 'desligada', leitura: 'só leitura', total: 'total' }
const CONHECIDAS = new Set(['tipo', 'conta', 'integracoes', 'deploy', 'criar', 'git'])

function useConfiguracao(apelido: string) {
  const [cfg, setCfg] = useState<ConfiguracaoProjeto | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [vez, setVez] = useState(0)
  useEffect(() => {
    let vivo = true
    setErro(null)
    fetch(`/api/projetos/${apelido}/configuracao`, { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? (r.json() as Promise<ConfiguracaoProjeto>) : Promise.reject(new Error(String(r.status)))))
      .then((c) => vivo && setCfg(c))
      .catch((e: unknown) => vivo && setErro(String(e)))
    return () => {
      vivo = false
    }
  }, [apelido, vez])
  // Clone em andamento: relê até terminar.
  // E com pedido na fila do onboarding, relê para mostrar quando ele sobe.
  const clonando = !!cfg?.git.repositorios.some((r) => r.estado === 'clonando') || (cfg?.onboarding.fila.pedidos.length ?? 0) > 0
  useEffect(() => {
    if (!clonando) return
    const t = setInterval(() => setVez((n) => n + 1), 2000)
    return () => clearInterval(t)
  }, [clonando])
  return { cfg, erro, reler: () => setVez((n) => n + 1) }
}

const quando = (ms: number) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace('.', '')

function Nomes({ nomes, vazio }: { nomes: string[] | null; vazio: string }) {
  if (nomes === null) return <span className="cfg-nada">{vazio}</span>
  if (!nomes.length) return <span className="cfg-nada">arquivo sem variáveis</span>
  return (
    <span className="cfg-nomes">
      {nomes.map((n) => (
        <code key={n}>{n}</code>
      ))}
    </span>
  )
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="cfg-bloco" aria-label={titulo}>
      <div className="rotulo">{titulo}</div>
      <div className="corpo">{children}</div>
    </section>
  )
}

export function Configuracao({ apelido, agora, falhou }: { apelido: string; agora: number; falhou: ResumoProjeto['falhou'] }) {
  const { cfg, erro, reler } = useConfiguracao(apelido)
  const nome = nomeDoProjeto(apelido)

  if (!cfg)
    return (
      <main className="trabalho inicio">
        <div className="vazio">{erro ? <strong>Não consegui ler a configuração no servidor.</strong> : <strong>Lendo a configuração…</strong>}</div>
      </main>
    )

  const pol = cfg.ficha?.politica ?? null
  const integracoes = pol && typeof pol.integracoes === 'object' && pol.integracoes ? (pol.integracoes as Record<string, { nivel?: string; projetos?: string[] }>) : null
  const extras = pol ? Object.fromEntries(Object.entries(pol).filter(([k]) => !CONHECIDAS.has(k))) : {}

  return (
    <main className="trabalho inicio pagina-config">
      <div className="inicio-corpo">
        <div className="cfg-cabeca">
          <h1>Configuração · {nome}</h1>
          <p>
            É a ficha de acessos que a Arquiteta recebe ao começar cada sessão neste projeto. O git se configura aqui; o resto da ficha, por enquanto, se edita na VPS: <code>{cfg.ficha?.caminho ?? `~/acessos/${apelido}/ACESSOS.md`}</code>.
          </p>
          <button className="botao" onClick={reler}>
            Ler de novo
          </button>
        </div>

        <AvisoFalha falhou={falhou} />
        <ConfigGit apelido={apelido} git={cfg.git} aoMudar={reler} />
        <ConfigOnboarding apelido={apelido} onb={cfg.onboarding} agora={agora} aoMudar={reler} />

        <Bloco titulo="Ficha">
          {cfg.ficha ? (
            <p className="cfg-linha">
              <code>{cfg.ficha.caminho}</code> · atualizada em {quando(cfg.ficha.modificadoEm)}
            </p>
          ) : (
            <p className="cfg-linha">
              <b>Este projeto não tem ficha.</b> Valem as regras de hoje: push só da branch da atividade, merge e deploy são seus, e nenhuma integração de conta (GitHub, Vercel, Railway) é ligada para a Arquiteta.
            </p>
          )}
          {cfg.ficha?.erroPolitica && (
            <p className="recusa" role="alert">
              {cfg.ficha.erroPolitica}
            </p>
          )}
        </Bloco>

        {pol && (
          <Bloco titulo="Regras">
            <dl className="cfg-tabela">
              <dt>Tipo</dt>
              <dd>{pol.tipo === 'trabalho' ? 'Trabalho: regras antigas de push, merge e deploy' : pol.tipo === 'pessoal' ? 'Pessoal' : String(pol.tipo ?? '—')}</dd>
              <dt>Deploy</dt>
              <dd>{pol.deploy === 'autonomo' ? 'Autônomo: a Arquiteta faz o merge do PR e acompanha o deploy até ficar verde' : pol.deploy === 'jean' ? 'Seu: a Arquiteta não faz merge nem deploy' : String(pol.deploy ?? 'seu (padrão)')}</dd>
              <dt>Criar recursos</dt>
              <dd>{pol.criar === true ? 'Sim, nas contas do projeto (apagar e comprar continuam sendo seus)' : 'Não'}</dd>
              {pol.git !== undefined && (
                <>
                  <dt>Git</dt>
                  <dd>
                    <code>{JSON.stringify(pol.git)}</code>
                  </dd>
                </>
              )}
              <dt>Integrações</dt>
              <dd>
                {integracoes && Object.keys(integracoes).length ? (
                  <ul className="cfg-integracoes">
                    {Object.entries(integracoes).map(([n, v]) => (
                      <li key={n} data-nivel={v?.nivel ?? 'nenhum'}>
                        <b>{n}</b> {NIVEL[v?.nivel ?? 'nenhum'] ?? v?.nivel}
                        {v?.projetos?.length ? <span> · {v.projetos.join(', ')}</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  'nenhuma'
                )}
              </dd>
            </dl>
            {Object.keys(extras).length > 0 && (
              <details className="cfg-extras">
                <summary>Outros campos da política</summary>
                <pre>{JSON.stringify(extras, null, 2)}</pre>
              </details>
            )}
          </Bloco>
        )}

        <Bloco titulo="Credenciais">
          <dl className="cfg-tabela">
            <dt>Conta</dt>
            <dd>
              {cfg.conta ? (
                <>
                  <b>{cfg.conta.nome}</b> · <code>{cfg.conta.caminho}</code>
                  <div>
                    <Nomes nomes={cfg.conta.nomes} vazio="o arquivo da conta não existe" />
                  </div>
                </>
              ) : (
                <span className="cfg-nada">a ficha não aponta uma conta</span>
              )}
            </dd>
            <dt>Só deste projeto</dt>
            <dd>
              <code>{cfg.segredos.caminho}</code>
              <div>
                <Nomes nomes={cfg.segredos.nomes} vazio="nenhum (sem arquivo)" />
              </div>
            </dd>
          </dl>
          <p className="cfg-nota">Aparecem só os nomes das variáveis. Os valores nunca saem da VPS nem entram no contexto de um modelo.</p>
        </Bloco>

        <Bloco titulo="Registro">
          <dl className="cfg-tabela">
            <dt>Pasta</dt>
            <dd>{cfg.projeto ? <code>{cfg.projeto.pasta}</code> : <span className="cfg-nada">fora do registro de projetos</span>}</dd>
            {cfg.projeto?.notas && (
              <>
                <dt>Notas</dt>
                <dd>{cfg.projeto.notas}</dd>
              </>
            )}
          </dl>
        </Bloco>

        {cfg.ficha?.documento && (
          <Bloco titulo="Documento">
            <div className="md cfg-documento">
              <Markdown remarkPlugins={[remarkGfm]}>{cfg.ficha.documento}</Markdown>
            </div>
          </Bloco>
        )}
      </div>
    </main>
  )
}
