// A VPN do projeto e o "Testar conexão" (servidor/rede.ts e servidor/banco.ts).
// Quem aperta o botão é o Jean: a VPS sobe a VPN, confere e derruba. Também o
// teste do banco de cada ambiente, com as credenciais salvas nas variáveis.

import { useEffect, useState } from 'react'
import type { ConjuntoBanco, EstadoBanco, EstadoRede, EtapaTeste, ResultadoBanco, ResultadoRede, TipoBanco, TipoVpn } from '../../compartilhado/tipos.ts'
import { escrever, lerComChave } from './dados.ts'

function Recusa({ texto }: { texto: string | null }) {
  return texto ? (
    <p className="recusa" role="alert">
      {texto}
    </p>
  ) : null
}

/** O que aconteceu num teste, linha a linha. */
export function Resultado({ ok, etapas, ms }: { ok: boolean; etapas: EtapaTeste[]; ms: number }) {
  return (
    <div className="teste" data-ok={ok}>
      <div className="teste-cab">
        <span className="marca" aria-hidden="true" />
        <strong>{ok ? 'Conexão ok' : 'Falhou'}</strong>
        <small>{(ms / 1000).toFixed(1)} s</small>
      </div>
      <ul>
        {etapas.map((e, i) => (
          <li key={i} data-ok={e.ok === null ? undefined : e.ok}>
            {e.texto}
          </li>
        ))}
      </ul>
    </div>
  )
}

const TIPOS: { id: TipoVpn; titulo: string; texto: string }[] = [
  { id: 'nenhuma', titulo: 'Nenhuma', texto: 'A VPS alcança tudo direto pela internet.' },
  { id: 'openvpn3', titulo: 'OpenVPN 3', texto: 'Um perfil importado no openvpn3 da VPS, como o da REIN.' },
  { id: 'snx-rs', titulo: 'Check Point (snx-rs)', texto: 'A VPN da DKT, pelo vpn.sh da ponte.' }
]

export function ConfigRede({ apelido, aoMudar }: { apelido: string; aoMudar: () => void }) {
  const [estado, setEstado] = useState<EstadoRede | null>(null)
  const [erroLeitura, setErroLeitura] = useState<string | null>(null)
  const [tipo, setTipo] = useState<TipoVpn>('nenhuma')
  const [perfil, setPerfil] = useState('')
  const [alvos, setAlvos] = useState('')
  const [ligarNaAtividade, setLigarNaAtividade] = useState(false)
  const [ocupado, setOcupado] = useState<null | 'salvar' | 'testar'>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [resultado, setResultado] = useState<ResultadoRede | null>(null)
  const [vez, setVez] = useState(0)

  useEffect(() => {
    let vivo = true
    void lerComChave<EstadoRede>(`/api/projetos/${apelido}/rede`).then((r) => {
      if (!vivo) return
      if (!r.ok) {
        setErroLeitura(r.mensagem)
        return
      }
      setEstado(r.dados)
      setErroLeitura(null)
      setTipo(r.dados.tipo)
      setPerfil(r.dados.perfil ?? r.dados.perfis[0] ?? '')
      setAlvos(r.dados.alvos.join('\n'))
      setLigarNaAtividade(r.dados.ligarNaAtividade)
    })
    return () => {
      vivo = false
    }
  }, [apelido, vez])

  const lista = alvos
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const mudou =
    !!estado &&
    (tipo !== estado.tipo || (tipo === 'openvpn3' && perfil !== (estado.perfil ?? '')) || lista.join('\n') !== estado.alvos.join('\n') || (tipo !== 'nenhuma' && ligarNaAtividade !== estado.ligarNaAtividade))

  async function salvar() {
    setOcupado('salvar')
    setErro(null)
    const r = await escrever(`/api/projetos/${apelido}/rede`, { tipo, perfil: tipo === 'openvpn3' ? perfil : null, alvos: lista, ligarNaAtividade: tipo !== 'nenhuma' && ligarNaAtividade })
    setOcupado(null)
    if (!r.ok) return setErro(r.mensagem)
    setVez((n) => n + 1)
    aoMudar()
  }

  async function testar() {
    setOcupado('testar')
    setErro(null)
    setResultado(null)
    const r = await escrever<{ resultado: ResultadoRede }>(`/api/projetos/${apelido}/testar-rede`, {})
    setOcupado(null)
    if (!r.ok) return setErro(r.mensagem)
    setResultado(r.resultado)
  }

  return (
    <section className="cfg-bloco" aria-label="Conexão">
      <div className="rotulo">Conexão</div>
      <div className="corpo">
        {!estado ? (
          erroLeitura ? <Recusa texto={erroLeitura} /> : <p className="cfg-nada">Lendo a VPN do projeto…</p>
        ) : (
          <>
            <div className="niveis" role="radiogroup" aria-label="Tipo de VPN">
              {TIPOS.map((t) => (
                <button key={t.id} role="radio" aria-checked={tipo === t.id} className="nivel" disabled={ocupado !== null || (t.id === 'snx-rs' && !estado.snxDisponivel)} onClick={() => setTipo(t.id)}>
                  <strong>
                    {t.titulo}
                    {estado.tipo === t.id && <span className="rec">atual</span>}
                  </strong>
                  <span>{t.texto}</span>
                </button>
              ))}
            </div>

            {tipo === 'openvpn3' &&
              (estado.perfis.length ? (
                <label className="campo-texto cfg-campo-curto">
                  <span>Perfil no openvpn3 da VPS</span>
                  <select className="campo-nome" value={perfil} onChange={(e) => setPerfil(e.target.value)} disabled={ocupado !== null}>
                    {estado.perfis.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="cfg-nada">Nenhum perfil importado no openvpn3 da VPS. O perfil (.ovpn) entra pelo terminal, com openvpn3 config-import.</p>
              ))}

            {/* 13/12 (decisão do Jean): por projeto, a VPN sobe quando a atividade abre e fica até ela acabar. */}
            {tipo !== 'nenhuma' && (
              <>
                <label className="cfg-check">
                  <input type="checkbox" checked={ligarNaAtividade} onChange={(e) => setLigarNaAtividade(e.target.checked)} disabled={ocupado !== null} /> Ligar a VPN quando uma atividade abrir
                </label>
                <p className="cfg-nota">
                  {ligarNaAtividade
                    ? 'A VPN sobe assim que a atividade abre e só cai quando ela termina (concluída ou cancelada). Se cair no meio, a Mikoshi religa em até 5 min.'
                    : 'A atividade liga a VPN só quando uma ferramenta precisa (banco, preview, API do cliente) e, a partir daí, a segura até o fim.'}
                  {tipo === 'openvpn3' && ' Ligar a VPN na VPS derruba a sua conexão com o mesmo perfil no computador.'}
                </p>
              </>
            )}

            <label className="campo-texto">
              <span>O que conferir · host:porta, um por linha</span>
              <textarea className="comentario cfg-alvos" rows={3} spellCheck={false} value={alvos} onChange={(e) => setAlvos(e.target.value)} placeholder={'192.168.2.89:22\n192.168.2.10:3306'} disabled={ocupado !== null} />
            </label>

            <div className="cfg-linha-form">
              <button className="botao principal" disabled={!mudou || ocupado !== null} onClick={() => void salvar()}>
                {ocupado === 'salvar' ? 'Salvando…' : 'Salvar'}
              </button>
              <button className="botao" disabled={mudou || ocupado !== null || (estado.tipo === 'nenhuma' && !estado.alvos.length)} onClick={() => void testar()}>
                {ocupado === 'testar' ? 'Testando…' : 'Testar conexão'}
              </button>
              {mudou && <span className="cfg-nota">salve antes de testar</span>}
              {ocupado === 'testar' && <span className="cfg-nota">{estado.tipo === 'nenhuma' ? 'conferindo os endereços…' : 'subindo a VPN, conferindo e derrubando · até 1 min'}</span>}
            </div>
            <Recusa texto={erro} />
            {resultado && <Resultado {...resultado} />}
            <p className="cfg-nota">No teste, a VPN só fica de pé enquanto ele roda e cai sozinha em 5 min se algo travar. Desligar à mão com uma atividade em curso pede confirmação, e aí a Mikoshi não a religa até você ligar de novo ou a atividade acabar.</p>
          </>
        )}
      </div>
    </section>
  )
}

const NOME_TIPO: Record<TipoBanco, string> = { mariadb: 'MariaDB/MySQL', sqlserver: 'SQL Server', postgres: 'PostgreSQL' }
const NOME_AMBIENTE: Record<string, string> = { dev: 'Desenvolvimento', hml: 'Homologação', prod: 'Produção', geral: 'Geral' }

function rotuloDo(c: ConjuntoBanco) {
  const id = c.prefixo.replace(/^(DEV_|HML_|PROD_)/, '').replace(/_$/, '')
  return `${NOME_AMBIENTE[c.ambiente] ?? c.ambiente}${id ? ` · ${id}` : ''}`
}

function UmBanco({ apelido, c, disponiveis, aoMudar, aoMudarEscrita }: { apelido: string; c: ConjuntoBanco; disponiveis: TipoBanco[]; aoMudar: () => void; aoMudarEscrita: (e: EstadoBanco) => void }) {
  const [tipo, setTipo] = useState<TipoBanco | ''>(c.tipo ?? '')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [resultado, setResultado] = useState<ResultadoBanco | null>(null)

  async function mudarEscrita(escrita: boolean) {
    setOcupado(true)
    setErro(null)
    const r = await escrever<EstadoBanco>(`/api/projetos/${apelido}/banco/escrita`, { prefixo: c.prefixo, escrita })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    aoMudarEscrita(r)
  }

  async function testar() {
    setOcupado(true)
    setErro(null)
    setResultado(null)
    const r = await escrever<{ resultado: ResultadoBanco }>(`/api/projetos/${apelido}/testar-banco`, { prefixo: c.prefixo, ...(tipo ? { tipo } : {}) })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    setResultado(r.resultado)
    if (tipo !== c.tipo) aoMudar()
  }

  return (
    <li className="banco">
      <div className="banco-cab">
        <strong>{rotuloDo(c)}</strong>
        <code>
          {c.host ?? '—'}
          {c.porta ? `:${c.porta}` : ''}
          {c.base ? `/${c.base}` : ''}
        </code>
        <span className="cfg-nada">{c.usuario ? `como ${c.usuario}` : ''}</span>
      </div>
      {c.escritaConfiguravel ? (
        <label className="cfg-check">
          <input type="checkbox" checked={c.escrita} onChange={(e) => void mudarEscrita(e.target.checked)} disabled={ocupado} /> Aceita escrita pelo console e pelo chat
        </label>
      ) : (
        <p className="cfg-nota">{c.escrita ? 'Aceita escrita' : 'Só leitura'}</p>
      )}
      {c.falta.length > 0 ? (
        <p className="cfg-nada">Falta {c.falta.join(', ')} para testar. Complete em Credenciais, acima.</p>
      ) : (
        <div className="cfg-linha-form">
          <select className="campo-nome" value={tipo} onChange={(e) => setTipo(e.target.value as TipoBanco)} disabled={ocupado} aria-label={`Tipo do banco ${rotuloDo(c)}`}>
            <option value="" disabled>
              tipo do banco
            </option>
            {(['mariadb', 'sqlserver', 'postgres'] as TipoBanco[]).map((t) => (
              <option key={t} value={t} disabled={!disponiveis.includes(t)}>
                {NOME_TIPO[t]}
                {disponiveis.includes(t) ? '' : ' (sem cliente na VPS)'}
              </option>
            ))}
          </select>
          <button className="botao" disabled={!tipo || ocupado} onClick={() => void testar()}>
            {ocupado ? 'Testando…' : 'Testar conexão'}
          </button>
        </div>
      )}
      <Recusa texto={erro} />
      {resultado && <Resultado {...resultado} />}
    </li>
  )
}

export function TestarBanco({ apelido, versao, aoMudar }: { apelido: string; versao: number | null; aoMudar: () => void }) {
  const [estado, setEstado] = useState<EstadoBanco | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [vez, setVez] = useState(0)
  useEffect(() => {
    let vivo = true
    void lerComChave<EstadoBanco>(`/api/projetos/${apelido}/banco`).then((r) => {
      if (!vivo) return
      if (r.ok) {
        setEstado(r.dados)
        setErro(null)
      } else setErro(r.mensagem)
    })
    return () => {
      vivo = false
    }
  }, [apelido, versao, vez])

  return (
    <section className="cfg-bloco" aria-label="Teste">
      <div className="rotulo">Teste</div>
      <div className="corpo">
        {!estado ? (
          erro ? <Recusa texto={erro} /> : <p className="cfg-nada">Lendo os bancos…</p>
        ) : !estado.conjuntos.length ? (
          <p className="cfg-nada">Nenhum banco ainda. Adicione as credenciais acima (pelo menos o host) e o teste aparece aqui.</p>
        ) : (
          <>
            <p className="cfg-linha">
              {estado.vpn === 'nenhuma' ? (
                'A VPS entra no banco direto, sem VPN.'
              ) : (
                <>
                  O teste sobe a <b>VPN do projeto</b> antes e derruba depois (seção VPN).
                </>
              )}{' '}
              Só lê: a versão do servidor e quantas tabelas a base tem.
            </p>
            <ul className="bancos">
              {estado.conjuntos.map((c) => (
                <UmBanco key={c.prefixo} apelido={apelido} c={c} disponiveis={estado.tiposDisponiveis} aoMudarEscrita={(e) => {
                    // A resposta já traz os bancos: a caixa muda na hora, e a lista de variáveis relê.
                    setEstado(e)
                    aoMudar()
                  }} aoMudar={() => {
                    setVez((n) => n + 1)
                    aoMudar()
                  }}
                />
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  )
}
