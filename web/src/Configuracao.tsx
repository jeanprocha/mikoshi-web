// A aba Configuração da workstation, em seções com um índice ao lado (uma seção
// aberta por vez, no endereço /p/<apelido>/config/<seção>):
//   Integrações   git (GitHub, Azure DevOps, permissão, repositórios) e deploy (Vercel, Railway)
//   VPN           as credenciais de VPN por ambiente
//   Base de dados as credenciais de banco por ambiente
//   QA            a ficha do navegador.json: hosts, login de teste por nome de variável, ambiente de teste
//   Variáveis     o resto: login da plataforma, servidor/SSH, avulsas
//   Ficha         a documentação (.IA) e a ficha de acessos do G.22 como a ponte lê
// Dos `.env` aparecem só os nomes das variáveis; segredo nunca volta para a tela.

import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ConfiguracaoProjeto } from '../../compartilhado/tipos.ts'
import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import { AvisoFalha } from './AvisoFalha.tsx'
import { ConfigAvisos } from './ConfigAvisos.tsx'
import { ConfigGit } from './ConfigGit.tsx'
import { ConfigIntegracoes } from './ConfigIntegracoes.tsx'
import { ConfigRede, TestarBanco } from './ConfigRede.tsx'
import { ConfigOnboarding } from './ConfigOnboarding.tsx'
import { ConfigDecisoes } from './ConfigDecisoes.tsx'
import { ConfigQa, resumoDaFichaQa } from './ConfigQa.tsx'
import type { EstadoQa } from '../../compartilhado/tipos.ts'
import { ConfigVariaveis, ehDeOutraSecao, useVariaveis, type Variaveis } from './ConfigVariaveis.tsx'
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

export type IdSecao = 'integracoes' | 'vpn' | 'banco' | 'qa' | 'variaveis' | 'decisoes' | 'ficha'
export const SECOES: { id: IdSecao; nome: string; texto: string }[] = [
  { id: 'integracoes', nome: 'Integrações', texto: 'Onde estão os repositórios, o que o Claude pode fazer neles e as contas de deploy. Cada projeto tem as suas: os tokens ficam na conta do projeto na VPS e não voltam para a tela.' },
  { id: 'vpn', nome: 'VPN', texto: 'Como a VPS alcança a rede do cliente: o tipo de VPN, o que conferir e o teste. Embaixo, as credenciais de VPN de cada ambiente, se precisar.' },
  { id: 'banco', nome: 'Base de dados', texto: 'Host, base, usuário e senha do banco de cada ambiente, e o teste que confere se a VPS entra com eles.' },
  { id: 'qa', nome: 'QA', texto: 'O que a QA precisa para provar na tela e pela API: os hosts que a ponte pode abrir e chamar, o login de teste (só os nomes das variáveis), o ambiente de teste, o que pode criar e limpar, e o que ela deve saber. É o navegador.json que testar_na_tela e chamar_api leem.' },
  { id: 'variaveis', nome: 'Variáveis de ambiente', texto: 'O resto do que o projeto precisa por ambiente: login da plataforma, servidor e SSH, e variáveis avulsas.' },
  { id: 'decisoes', nome: 'Decisões em vigor', texto: 'O que você decidiu para o projeto e que muda como a Arquiteta lê um pedido. Uma frase cada; ela recebe a lista ao começar cada sessão, junto com as regras do CLAUDE.md e as últimas atividades.' },
  { id: 'ficha', nome: 'Ficha e documentação', texto: 'A documentação (.IA) que o onboarding escreve e a ficha de acessos que a Arquiteta recebe ao começar cada sessão.' }
]

type Estado = 'ok' | 'vazio' | 'atencao'
/** A linha de estado de cada seção no índice. */
function resumoDaSecao(id: IdSecao, cfg: ConfiguracaoProjeto, v: Variaveis, nDecisoes: number | null, qa: EstadoQa | null): { texto: string; estado: Estado } {
  if (id === 'qa') return resumoDaFichaQa(qa)
  if (id === 'decisoes') return nDecisoes ? { texto: `${nDecisoes} em vigor`, estado: 'ok' } : { texto: nDecisoes === 0 ? 'nenhuma' : 'lendo…', estado: 'vazio' }
  if (id === 'integracoes') {
    const ligadas = [cfg.git.conectado && 'GitHub', cfg.git.azure && 'Azure', cfg.integracoes.vercel.conectado && 'Vercel', cfg.integracoes.railway.conectado && 'Railway'].filter(Boolean) as string[]
    return ligadas.length ? { texto: ligadas.join(' · '), estado: 'ok' } : { texto: 'nenhuma conectada', estado: 'vazio' }
  }
  if (id === 'ficha') return cfg.onboarding.aplica && cfg.onboarding.falta ? { texto: 'falta a .IA', estado: 'atencao' } : { texto: cfg.ficha ? 'ficha em dia' : 'sem ficha', estado: cfg.ficha ? 'ok' : 'vazio' }
  if (id === 'vpn' && cfg.rede.tipo !== 'nenhuma') return { texto: cfg.rede.tipo === 'openvpn3' ? `OpenVPN 3 · ${cfg.rede.perfil ?? '?'}` : 'Check Point (snx-rs)', estado: 'ok' }
  if (!v.estado) return { texto: v.erro ? 'navegador sem chave' : 'lendo…', estado: 'vazio' }
  const itens = v.estado.itens.filter((x) => (id === 'variaveis' ? !ehDeOutraSecao(x.grupo) : x.grupo === (id === 'vpn' ? 'vpn' : 'banco')))
  if (!itens.length) return { texto: id === 'vpn' ? 'sem VPN' : 'nada ainda', estado: 'vazio' }
  if (id === 'variaveis') return { texto: `${itens.length} variáve${itens.length === 1 ? 'l' : 'is'}`, estado: 'ok' }
  return { texto: [...new Set(itens.map((x) => x.ambiente))].join(' · '), estado: 'ok' }
}

function Grupo({ nome, texto }: { nome: string; texto: string }) {
  return (
    <div className="cfg-grupo">
      <span>{nome}</span>
      <small>{texto}</small>
    </div>
  )
}


export function Configuracao({ apelido, secao, aoSecao, agora, falhou }: { apelido: string; secao?: string; aoSecao: (s: IdSecao) => void; agora: number; falhou: ResumoProjeto['falhou'] }) {
  const { cfg, erro, reler } = useConfiguracao(apelido)
  const v = useVariaveis(apelido)
  const [nDecisoes, setNDecisoes] = useState<number | null>(null)
  const [qa, setQa] = useState<EstadoQa | null>(null)
  // A contagem do índice, antes de abrir a seção (a seção relê sozinha e atualiza). A ficha de QA, idem.
  useEffect(() => {
    let vivo = true
    fetch(`/api/projetos/${apelido}/decisoes`, { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { decisoes?: unknown[] } | null) => vivo && j && Array.isArray(j.decisoes) && setNDecisoes(j.decisoes.length))
      .catch(() => {})
    fetch(`/api/projetos/${apelido}/qa`, { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? (r.json() as Promise<EstadoQa>) : null))
      .then((e) => vivo && e && setQa(e))
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [apelido])
  const nome = nomeDoProjeto(apelido)
  const atual: IdSecao = SECOES.some((x) => x.id === secao) ? (secao as IdSecao) : 'integracoes'
  const pagina = useRef<HTMLElement>(null)
  // Com chaves: no Chrome novo o scrollTo devolve uma Promise, e o React a tomaria por limpeza.
  useEffect(() => {
    pagina.current?.scrollTo({ top: 0 })
  }, [atual])

  if (!cfg)
    return (
      <main className="trabalho inicio">
        <div className="vazio">{erro ? <strong>Não consegui ler a configuração no servidor.</strong> : <strong>Lendo a configuração…</strong>}</div>
      </main>
    )

  const sec = SECOES.find((x) => x.id === atual)!
  const relerTudo = () => {
    reler()
    v.reler()
  }

  return (
    <main className="trabalho inicio pagina-config" ref={pagina}>
      <div className="inicio-corpo">
        <div className="cfg-cabeca">
          <h1>Configuração · {nome}</h1>
          <button className="botao" onClick={relerTudo}>
            Ler de novo
          </button>
        </div>
        <AvisoFalha falhou={falhou} />

        <div className="cfg-mesa">
          <nav className="cfg-indice" aria-label="Seções da configuração">
            {SECOES.map((x, i) => {
              const r = resumoDaSecao(x.id, cfg, v, nDecisoes, qa)
              return (
                <button key={x.id} className="cfg-item" aria-current={x.id === atual ? 'page' : undefined} onClick={() => aoSecao(x.id)}>
                  <span className="num">{String(i + 1).padStart(2, '0')}</span>
                  <span className="txt">
                    <strong>{x.nome}</strong>
                    <small>{r.texto}</small>
                  </span>
                  <span className="marca" data-estado={r.estado} aria-hidden="true" />
                </button>
              )
            })}
          </nav>

          <div className="cfg-secao" key={atual}>
            <header className="cfg-secao-cab">
              <h2>{sec.nome}</h2>
              <p>{sec.texto}</p>
            </header>
            {atual === 'integracoes' && (
              <>
                <Grupo nome="Git" texto="repositórios e permissão do Claude" />
                <ConfigGit apelido={apelido} git={cfg.git} aoMudar={reler} />
                <Grupo nome="Deploy" texto="contas de hospedagem" />
                <ConfigIntegracoes apelido={apelido} estado={cfg.integracoes} aoMudar={reler} />
                <Grupo nome="Avisos" texto="o celular chama quando algo pede você" />
                <ConfigAvisos />
              </>
            )}
            {atual === 'vpn' && (
              <>
                <ConfigRede apelido={apelido} aoMudar={reler} />
                <ConfigVariaveis apelido={apelido} v={v} titulo="Credenciais" grupos={(g) => g === 'vpn'} modelos={['vpn']} avulsa={false} />
              </>
            )}
            {atual === 'banco' && (
              <>
                <ConfigVariaveis apelido={apelido} v={v} titulo="Credenciais" grupos={(g) => g === 'banco'} modelos={['banco']} avulsa={false} />
                <TestarBanco apelido={apelido} versao={v.estado?.modificadoEm ?? null} aoMudar={v.reler} />
              </>
            )}
            {atual === 'qa' && <ConfigQa apelido={apelido} aoMudar={setQa} />}
            {atual === 'variaveis' && (
              <>
                <ConfigVariaveis apelido={apelido} v={v} titulo="Variáveis" grupos={(g) => !ehDeOutraSecao(g)} modelos={['plataforma', 'ssh']} avulsa />
                <p className="cfg-nota cfg-rodape">
                  Os valores ficam em <code>{v.estado?.caminho ?? `~/acessos/${apelido}/segredos.env`}</code>, com permissão 600. Senha é só de escrita: depois de salva, a tela mostra que está definida, nunca o valor. Por enquanto a Arquiteta vê só os nomes e as descrições; fazer as sessões dela receberem os valores é uma mudança na ponte.
                </p>
              </>
            )}
            {atual === 'decisoes' && <ConfigDecisoes apelido={apelido} aoMudar={setNDecisoes} />}
            {atual === 'ficha' && <Ficha apelido={apelido} cfg={cfg} agora={agora} aoMudar={reler} />}
          </div>
        </div>
      </div>
    </main>
  )
}

function Ficha({ apelido, cfg, agora, aoMudar }: { apelido: string; cfg: ConfiguracaoProjeto; agora: number; aoMudar: () => void }) {
  const pol = cfg.ficha?.politica ?? null
  const integracoes = pol && typeof pol.integracoes === 'object' && pol.integracoes ? (pol.integracoes as Record<string, { nivel?: string; projetos?: string[] }>) : null
  const extras = pol ? Object.fromEntries(Object.entries(pol).filter(([k]) => !CONHECIDAS.has(k))) : {}
  return (
    <>
      <Grupo nome="Documentação" texto="a .IA do projeto e dos repositórios" />
      <ConfigOnboarding apelido={apelido} onb={cfg.onboarding} agora={agora} aoMudar={aoMudar} />
      <Grupo nome="Ficha de acessos" texto="o que a Arquiteta recebe ao começar cada sessão" />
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
              <div className="cfg-nada">se edita na seção Variáveis de ambiente, acima</div>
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
    </>
  )
}
