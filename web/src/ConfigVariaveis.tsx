// As variáveis do projeto por ambiente, na aba Configuração: a seção VPN mostra
// as de VPN, a Base de dados as de banco, e Variáveis de ambiente o resto
// (login da plataforma, servidor/SSH, avulsas). Segredo é só de
// escrita: depois de salvo, a tela mostra "definida", nunca o valor.

import { useEffect, useState } from 'react'
import type { AmbienteVar, EstadoVariaveis, Variavel } from '../../compartilhado/tipos.ts'
import { escrever, lerComChave } from './dados.ts'

const AMBIENTES: { id: AmbienteVar; nome: string; prefixo: string }[] = [
  { id: 'dev', nome: 'Desenvolvimento', prefixo: 'DEV_' },
  { id: 'hml', nome: 'Homologação', prefixo: 'HML_' },
  { id: 'prod', nome: 'Produção', prefixo: 'PROD_' },
  { id: 'geral', nome: 'Geral', prefixo: '' }
]

type Campo = { base: string; rotulo: string; segredo: boolean }
const MODELOS: Record<string, { nome: string; campos: Campo[] }> = {
  banco: {
    nome: 'Banco de dados',
    campos: [
      { base: 'DB_HOST', rotulo: 'Host', segredo: false },
      { base: 'DB_PORTA', rotulo: 'Porta', segredo: false },
      { base: 'DB_BASE', rotulo: 'Nome da base', segredo: false },
      { base: 'DB_USUARIO', rotulo: 'Usuário', segredo: false },
      { base: 'DB_SENHA', rotulo: 'Senha', segredo: true }
    ]
  },
  plataforma: {
    nome: 'Login da plataforma',
    campos: [
      { base: 'APP_URL', rotulo: 'Endereço', segredo: false },
      { base: 'APP_USUARIO', rotulo: 'Usuário', segredo: false },
      { base: 'APP_SENHA', rotulo: 'Senha', segredo: true }
    ]
  },
  ssh: {
    nome: 'Servidor e SSH',
    campos: [
      { base: 'SSH_HOST', rotulo: 'Host', segredo: false },
      { base: 'SSH_PORTA', rotulo: 'Porta', segredo: false },
      { base: 'SSH_USUARIO', rotulo: 'Usuário', segredo: false },
      { base: 'SSH_SENHA', rotulo: 'Senha', segredo: true }
    ]
  },
  vpn: {
    nome: 'VPN',
    campos: [
      { base: 'VPN_SERVIDOR', rotulo: 'Servidor', segredo: false },
      { base: 'VPN_USUARIO', rotulo: 'Usuário', segredo: false },
      { base: 'VPN_SENHA', rotulo: 'Senha', segredo: true }
    ]
  }
}
const NOME_GRUPO: Record<string, string> = { banco: 'Banco de dados', plataforma: 'Login da plataforma', ssh: 'Servidor e SSH', vpn: 'VPN', avulsa: 'Outras' }

const limparId = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20)

function Recusa({ texto }: { texto: string | null }) {
  return texto ? (
    <p className="recusa" role="alert">
      {texto}
    </p>
  ) : null
}

/** As variáveis do projeto, lidas uma vez para a página toda (pedem a chave). */
export function useVariaveis(apelido: string) {
  const [estado, setEstado] = useState<EstadoVariaveis | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [vez, setVez] = useState(0)
  useEffect(() => {
    let vivo = true
    void lerComChave<EstadoVariaveis>(`/api/projetos/${apelido}/variaveis`).then((r) => {
      if (!vivo) return
      if (r.ok) {
        setEstado(r.dados)
        setErro(null)
      } else setErro(r.mensagem)
    })
    return () => {
      vivo = false
    }
  }, [apelido, vez])
  return { estado, erro, reler: () => setVez((n) => n + 1) }
}
export type Variaveis = ReturnType<typeof useVariaveis>

export const ehDeOutraSecao = (g: string) => g === 'vpn' || g === 'banco'

export function ConfigVariaveis({ apelido, v, titulo, grupos, modelos, avulsa }: { apelido: string; v: Variaveis; titulo: string; grupos: (g: string) => boolean; modelos: string[]; avulsa: boolean }) {
  const { estado, erro: erroLeitura, reler } = v
  const [ambiente, setAmbiente] = useState<AmbienteVar>('dev')

  const itens = (estado?.itens ?? []).filter((x) => grupos(x.grupo))
  const amb = AMBIENTES.find((a) => a.id === ambiente)!
  const doAmbiente = itens.filter((x) => x.ambiente === ambiente)
  const nomesGrupo = [...new Set(doAmbiente.map((x) => x.grupo))]

  return (
    <section className="cfg-bloco" aria-label={titulo}>
      <div className="rotulo">{titulo}</div>
      <div className="corpo">
        {erroLeitura && !estado && <Recusa texto={erroLeitura} />}

        <div className="escolha" role="tablist" aria-label="Ambiente">
          {AMBIENTES.map((a) => {
            const n = itens.filter((x) => x.ambiente === a.id).length
            return (
              <button key={a.id} role="tab" aria-selected={a.id === ambiente} className="opcao-projeto" aria-checked={a.id === ambiente} onClick={() => setAmbiente(a.id)}>
                {a.nome}
                {n > 0 && <small>{n}</small>}
              </button>
            )
          })}
        </div>

        {estado && doAmbiente.length === 0 && <p className="cfg-nada">Nada em {amb.nome.toLowerCase()} ainda.</p>}
        {nomesGrupo.map((g) => (
          <div key={g} className="var-grupo">
            {nomesGrupo.length > 1 || !modelos.includes(g) ? <h3>{NOME_GRUPO[g] ?? g}</h3> : null}
            <ul className="var-lista">
              {doAmbiente
                .filter((x) => x.grupo === g)
                .map((x) => (
                  <LinhaVariavel key={x.nome} apelido={apelido} v={x} aoMudar={reler} />
                ))}
            </ul>
          </div>
        ))}

        {estado && <Adicionar apelido={apelido} ambiente={amb} existentes={new Set(estado.itens.map((x) => x.nome))} modelos={modelos} avulsa={avulsa} aoMudar={reler} />}
      </div>
    </section>
  )
}

function LinhaVariavel({ apelido, v, aoMudar }: { apelido: string; v: Variavel; aoMudar: () => void }) {
  const [editando, setEditando] = useState(false)
  const [descricao, setDescricao] = useState(v.descricao)
  const [valor, setValor] = useState('')
  const [segredo, setSegredo] = useState(v.segredo)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function salvar() {
    setOcupado(true)
    setErro(null)
    const r = await escrever(`/api/projetos/${apelido}/variaveis`, {
      acao: 'salvar',
      nome: v.nome,
      ambiente: v.ambiente,
      grupo: v.grupo,
      descricao,
      segredo,
      ...(valor !== '' ? { valor } : {})
    })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    setEditando(false)
    setValor('')
    aoMudar()
  }

  async function remover() {
    if (!confirm(`Remover ${v.nome}? O valor sai do arquivo e não volta.`)) return
    setOcupado(true)
    const r = await escrever(`/api/projetos/${apelido}/variaveis`, { acao: 'remover', nome: v.nome })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    aoMudar()
  }

  return (
    <li className="var-linha" data-segredo={v.segredo || undefined}>
      <div className="var-cab">
        <code>{v.nome}</code>
        <span className="var-desc">{v.descricao}</span>
        <span className="var-valor">
          {v.segredo ? (v.definida ? '•••••• definida' : 'não definida') : v.valor || <span className="cfg-nada">vazia</span>}
        </span>
        <span className="var-acoes">
          <button className="link" onClick={() => setEditando((e) => !e)} disabled={ocupado}>
            {editando ? 'cancelar' : 'editar'}
          </button>
          <button className="link" onClick={() => void remover()} disabled={ocupado}>
            remover
          </button>
        </span>
      </div>
      {editando && (
        <div className="var-editar cfg-linha-form">
          <input className="campo-nome" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Descrição" maxLength={200} aria-label={`Descrição de ${v.nome}`} />
          <input
            className="campo-nome"
            type={segredo ? 'password' : 'text'}
            autoComplete="off"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder={segredo ? 'Novo valor (vazio mantém o atual)' : (v.valor ?? 'Valor')}
            aria-label={`Valor de ${v.nome}`}
          />
          <label className="cfg-check">
            <input type="checkbox" checked={segredo} onChange={(e) => setSegredo(e.target.checked)} /> segredo
          </label>
          <button className="botao principal" disabled={ocupado} onClick={() => void salvar()}>
            Salvar
          </button>
        </div>
      )}
      <Recusa texto={erro} />
    </li>
  )
}

function Adicionar({ apelido, ambiente, existentes, modelos, avulsa: comAvulsa, aoMudar }: { apelido: string; ambiente: (typeof AMBIENTES)[number]; existentes: Set<string>; modelos: string[]; avulsa: boolean; aoMudar: () => void }) {
  const [modelo, setModelo] = useState<string | null>(null)
  const [id, setId] = useState('')
  const [valores, setValores] = useState<Record<string, string>>({})
  const [avulsa, setAvulsa] = useState({ nome: '', descricao: '', valor: '', segredo: true })
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const prefixo = `${ambiente.prefixo}${limparId(id) ? `${limparId(id)}_` : ''}`
  const nomeDe = (c: Campo) => `${prefixo}${c.base}`

  async function salvarModelo() {
    const m = MODELOS[modelo!]!
    const preenchidos = m.campos.filter((c) => (valores[c.base] ?? '') !== '')
    if (!preenchidos.length) return setErro('Preencha pelo menos um campo.')
    const repetidos = preenchidos.filter((c) => existentes.has(nomeDe(c)))
    if (repetidos.length) return setErro(`Já existe: ${repetidos.map(nomeDe).join(', ')}. Use um identificador (ex.: ERP) ou edite a existente.`)
    setOcupado(true)
    setErro(null)
    for (const c of preenchidos) {
      const r = await escrever(`/api/projetos/${apelido}/variaveis`, {
        acao: 'salvar',
        nome: nomeDe(c),
        ambiente: ambiente.id,
        grupo: modelo,
        descricao: `${m.nome}${limparId(id) ? ` ${limparId(id)}` : ''}: ${c.rotulo.toLowerCase()}`,
        segredo: c.segredo,
        valor: valores[c.base]
      })
      if (!r.ok) {
        setOcupado(false)
        aoMudar()
        return setErro(`${nomeDe(c)}: ${r.mensagem}`)
      }
    }
    setOcupado(false)
    setModelo(null)
    setValores({})
    setId('')
    aoMudar()
  }

  async function salvarAvulsa() {
    setOcupado(true)
    setErro(null)
    const nome = `${ambiente.prefixo}${limparId(avulsa.nome)}`
    if (existentes.has(nome)) {
      setOcupado(false)
      return setErro(`Já existe ${nome}.`)
    }
    const r = await escrever(`/api/projetos/${apelido}/variaveis`, { acao: 'salvar', nome, ambiente: ambiente.id, grupo: 'avulsa', descricao: avulsa.descricao, segredo: avulsa.segredo, valor: avulsa.valor })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    setModelo(null)
    setAvulsa({ nome: '', descricao: '', valor: '', segredo: true })
    aoMudar()
  }

  if (!modelo)
    return (
      <div className="cfg-linha-form var-modelos">
        <span className="cfg-nota">Adicionar em {ambiente.nome.toLowerCase()}:</span>
        {Object.entries(MODELOS)
          .filter(([k]) => modelos.includes(k))
          .map(([k, m]) => (
          <button key={k} className="botao" onClick={() => setModelo(k)}>
            + {m.nome}
          </button>
        ))}
        {comAvulsa && (
          <button className="botao" onClick={() => setModelo('avulsa')}>
            + Variável avulsa
          </button>
        )}
      </div>
    )

  return (
    <div className="var-novo">
      <h3>
        {modelo === 'avulsa' ? 'Variável avulsa' : MODELOS[modelo]!.nome} · {ambiente.nome}
      </h3>
      {modelo === 'avulsa' ? (
        <div className="var-campos">
          <label className="campo-texto">
            <span>Nome</span>
            <input className="campo-nome" value={avulsa.nome} onChange={(e) => setAvulsa({ ...avulsa, nome: e.target.value })} placeholder="ex.: API_TOKEN" />
          </label>
          <code className="var-previa">{`${ambiente.prefixo}${limparId(avulsa.nome) || '…'}`}</code>
          <label className="campo-texto">
            <span>Descrição</span>
            <input className="campo-nome" value={avulsa.descricao} onChange={(e) => setAvulsa({ ...avulsa, descricao: e.target.value })} maxLength={200} />
          </label>
          <label className="campo-texto">
            <span>Valor</span>
            <input className="campo-nome" type={avulsa.segredo ? 'password' : 'text'} autoComplete="off" value={avulsa.valor} onChange={(e) => setAvulsa({ ...avulsa, valor: e.target.value })} />
          </label>
          <label className="cfg-check">
            <input type="checkbox" checked={avulsa.segredo} onChange={(e) => setAvulsa({ ...avulsa, segredo: e.target.checked })} /> segredo (só de escrita)
          </label>
        </div>
      ) : (
        <div className="var-campos">
          <label className="campo-texto">
            <span>Identificador (opcional, para ter mais de um)</span>
            <input className="campo-nome" value={id} onChange={(e) => setId(e.target.value)} placeholder="ex.: ERP" maxLength={20} />
          </label>
          {MODELOS[modelo]!.campos.map((c) => (
            <label key={c.base} className="campo-texto">
              <span>
                {c.rotulo} <code className="var-previa">{nomeDe(c)}</code>
                {c.segredo && ' · segredo'}
              </span>
              <input
                className="campo-nome"
                type={c.segredo ? 'password' : 'text'}
                autoComplete="off"
                value={valores[c.base] ?? ''}
                onChange={(e) => setValores({ ...valores, [c.base]: e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
      <div className="cfg-linha-form">
        <button className="botao principal" disabled={ocupado || (modelo === 'avulsa' && (!limparId(avulsa.nome) || avulsa.valor === ''))} onClick={() => void (modelo === 'avulsa' ? salvarAvulsa() : salvarModelo())}>
          {ocupado ? 'Salvando…' : 'Salvar'}
        </button>
        <button className="botao" disabled={ocupado} onClick={() => (setModelo(null), setErro(null))}>
          Cancelar
        </button>
        {modelo !== 'avulsa' && <span className="cfg-nota">Campos em branco não são criados.</span>}
      </div>
      <Recusa texto={erro} />
    </div>
  )
}
