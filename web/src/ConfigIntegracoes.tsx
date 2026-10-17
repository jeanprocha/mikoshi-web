// As integrações de conta do projeto além do git: Vercel e Railway
// (servidor/integracoes.ts). O token é testado no serviço e vai para a conta do
// projeto na VPS; daqui para a frente a tela só sabe se ele existe. O nível e a
// lista de projetos vão para a ficha, que a ponte lê ao abrir cada sessão.

import { useEffect, useState } from 'react'
import type { EstadoIntegracao, EstadoIntegracoes, NivelIntegracao, ServicoIntegracao } from '../../compartilhado/tipos.ts'
import { escrever, lerComChave } from './dados.ts'

const NIVEIS: { id: NivelIntegracao; titulo: string; texto: string }[] = [
  { id: 'nenhum', titulo: 'Desligada', texto: 'A Arquiteta não recebe as ferramentas do serviço.' },
  { id: 'leitura', titulo: 'Só leitura', texto: 'Ver projetos, deploys, logs e os nomes das variáveis.' },
  { id: 'total', titulo: 'Total', texto: 'Também definir variáveis e domínios. Redeploy, promover e rollback só com o deploy autônomo; apagar e comprar continuam sendo seus.' }
]

const SOBRE: Record<ServicoIntegracao, { nome: string; variavel: string; token: string; limite: string }> = {
  vercel: {
    nome: 'Vercel',
    variavel: 'VERCEL_TOKEN',
    token: 'Crie um token em vercel.com/account/tokens, com o escopo do time onde ficam os projetos.',
    limite: 'Marcados: a Arquiteta só mexe nesses. Nenhum marcado: vale para todos os que o token enxerga. Por enquanto a ponte usa sempre o time jeanprochas-projects.'
  },
  railway: {
    nome: 'Railway',
    variavel: 'RAILWAY_API_TOKEN',
    token: 'Crie um token em railway.com/account/tokens. Um token de time (workspace) enxerga só os projetos daquele time.',
    limite: 'Na Railway a ponte não aplica lista de projetos: o limite é o que o token enxerga. Para restringir, use um token de um time só com estes projetos.'
  }
}

function Servico({ apelido, servico, estado, gerenciavel, aoMudar }: { apelido: string; servico: ServicoIntegracao; estado: EstadoIntegracao; gerenciavel: boolean; aoMudar: () => void }) {
  const s = SOBRE[servico]
  const [token, setToken] = useState('')
  const [nivel, setNivel] = useState<NivelIntegracao>(estado.nivel)
  const [marcados, setMarcados] = useState<string[]>(estado.projetos)
  const [visiveis, setVisiveis] = useState<string[] | null>(null)
  const [falhaLista, setFalhaLista] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    setNivel(estado.nivel)
  }, [estado.nivel])
  useEffect(() => {
    setMarcados(estado.projetos)
  }, [estado.projetos.join('\n')])
  useEffect(() => {
    if (!estado.conectado) {
      setVisiveis(null)
      return
    }
    let vivo = true
    setFalhaLista(null)
    void lerComChave<string[]>(`/api/projetos/${apelido}/integracoes/${servico}/projetos`).then((r) => {
      if (!vivo) return
      setVisiveis(r.ok ? r.dados : null)
      setFalhaLista(r.ok ? null : r.mensagem)
    })
    return () => {
      vivo = false
    }
  }, [apelido, servico, estado.conectado])

  async function salvar(corpo: Record<string, unknown>, ok: string) {
    setOcupado(true)
    setErro(null)
    setAviso(null)
    const r = await escrever(`/api/projetos/${apelido}/integracoes`, { servico, ...corpo })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    setToken('')
    setAviso(ok)
    aoMudar()
  }

  const mudouRegra = nivel !== estado.nivel || marcados.join('\n') !== estado.projetos.join('\n')
  const lista = [...new Set([...(visiveis ?? []), ...marcados])].sort((a, b) => a.localeCompare(b))

  return (
    <section className="cfg-bloco" aria-label={s.nome}>
      <div className="rotulo">{s.nome}</div>
      <div className="corpo">
        <p className="cfg-linha">
          {estado.conectado ? (
            <>
              Conectado{estado.usuario ? <> como <b>{estado.usuario}</b></> : null}. O token fica na conta do projeto (<code>{s.variavel}</code>) e não volta para a tela.
            </>
          ) : (
            <>
              <b>Não conectado.</b> {s.token}
            </>
          )}
        </p>
        {gerenciavel && (
          <div className="cfg-linha-form">
            <input
              className="campo-nome campo-token"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={estado.conectado ? 'Colar um token novo para trocar' : `Token da ${s.nome}`}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              aria-label={`Token da ${s.nome}`}
            />
            <button className="botao principal" disabled={!token.trim() || ocupado} onClick={() => void salvar({ token }, `Token testado na ${s.nome} e guardado.`)}>
              {ocupado ? 'Testando…' : estado.conectado ? 'Trocar token' : 'Conectar'}
            </button>
          </div>
        )}

        {estado.conectado && (
          <>
            <div className="niveis" role="radiogroup" aria-label={`Nível da ${s.nome}`}>
              {NIVEIS.map((n) => (
                <button key={n.id} role="radio" aria-checked={nivel === n.id} className="nivel" disabled={!gerenciavel || ocupado} onClick={() => setNivel(n.id)}>
                  <strong>
                    {n.titulo}
                    {estado.nivel === n.id && <span className="rec">atual</span>}
                  </strong>
                  <span>{n.texto}</span>
                </button>
              ))}
            </div>
            {nivel !== 'nenhum' && (
              <div className="cfg-projetos-servico">
                <div className="cfg-nota">{s.limite}</div>
                {falhaLista && lista.length === 0 ? (
                  <p className="cfg-nada">Não consegui ler os projetos: {falhaLista}</p>
                ) : visiveis === null && lista.length === 0 ? (
                  <p className="cfg-nada">Lendo os projetos que o token enxerga…</p>
                ) : lista.length === 0 ? (
                  <p className="cfg-nada">O token não enxerga nenhum projeto.</p>
                ) : servico === 'vercel' ? (
                  <div className="cfg-marcar">
                    {lista.map((p) => (
                      <label key={p} className="cfg-check">
                        <input
                          type="checkbox"
                          checked={marcados.includes(p)}
                          disabled={!gerenciavel || ocupado}
                          onChange={(e) => setMarcados((m) => (e.target.checked ? [...m, p] : m.filter((x) => x !== p)))}
                        />
                        {p}
                        {visiveis && !visiveis.includes(p) && <span className="cfg-nada"> (o token não enxerga mais)</span>}
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="cfg-nomes">
                    {lista.map((p) => (
                      <code key={p}>{p}</code>
                    ))}
                  </p>
                )}
              </div>
            )}
            {gerenciavel && (
              <div className="cfg-linha-form">
                <button
                  className="botao principal"
                  disabled={!mudouRegra || ocupado}
                  onClick={() => void salvar({ nivel, ...(servico === 'vercel' ? { projetos: nivel === 'nenhum' ? estado.projetos : marcados } : {}) }, 'Salvo. Vale a partir da próxima sessão da Arquiteta neste projeto.')}
                >
                  Salvar
                </button>
              </div>
            )}
          </>
        )}
        {aviso && <p className="cfg-ok">{aviso}</p>}
        {erro && (
          <p className="recusa" role="alert">
            {erro}
          </p>
        )}
      </div>
    </section>
  )
}

export function ConfigIntegracoes({ apelido, estado, aoMudar }: { apelido: string; estado: EstadoIntegracoes; aoMudar: () => void }) {
  return (
    <>
      {!estado.gerenciavel && (
        <p className="cfg-nota">A ficha deste projeto foi escrita à mão e usa uma conta compartilhada: as integrações aparecem como estão e se ajustam na VPS, em ~/acessos.</p>
      )}
      {(['vercel', 'railway'] as const).map((s) => (
        <Servico key={s} apelido={apelido} servico={s} estado={estado[s]} gerenciavel={estado.gerenciavel} aoMudar={aoMudar} />
      ))}
    </>
  )
}
