// A ficha de QA do projeto (servidor/qa.ts): o navegador.json que a ponte lê
// para `testar_na_tela` e `chamar_api`, preenchido pela tela em vez de à mão
// (G29 melhorias por agente, §5 item 1). Login é só NOME de variável do
// segredos.env; valor nunca passa por aqui. Sem a chave do navegador a seção
// fica só para ler: a ficha aparece, os campos ficam desabilitados.

import { useEffect, useState } from 'react'
import type { EstadoQa, FichaQa, LoginQa } from '../../compartilhado/tipos.ts'
import { escrever, useChave } from './dados.ts'

const LIMITE_OBSERVACOES = 600

/** Os passos de um login novo: o que quase todo formulário de login pede. O Jean ajusta os alvos. */
const PASSOS_DE_EXEMPLO: LoginQa['passos'] = [
  { acao: 'digitar', alvo: 'rotulo=Usuário', texto: '{{usuario}}' },
  { acao: 'digitar', alvo: 'rotulo=Senha', texto: '{{senha}}' },
  { acao: 'clicar', alvo: 'papel=button:Entrar' }
]

/** Os nomes que a ponte usa quando a ficha não declara (`chavesDeSegredo` do navegador.ts). */
const nomePadrao = (login: string, campo: 'URL' | 'USUARIO' | 'SENHA') => `NAVEGADOR_${login.toUpperCase().replace(/[^A-Z0-9]+/g, '_') || 'LOGIN'}_${campo}`

/** A linha do índice: "3 hosts · login por VAR · teste05", ou "sem ficha de QA". */
export function resumoDaFichaQa(estado: EstadoQa | null): { texto: string; estado: 'ok' | 'vazio' | 'atencao' } {
  if (!estado) return { texto: 'lendo…', estado: 'vazio' }
  if (estado.erro) return { texto: 'arquivo não abre', estado: 'atencao' }
  const f = estado.ficha
  if (!f || (!f.hosts.length && !f.logins.length && !f.ambienteDeTeste)) return { texto: 'sem ficha de QA', estado: 'vazio' }
  const partes = [`${f.hosts.length} host${f.hosts.length === 1 ? '' : 's'}`]
  const l = f.logins[0]
  if (l) partes.push(`login por ${l.segredos?.usuario ?? nomePadrao(l.nome, 'USUARIO')}`)
  if (f.ambienteDeTeste) partes.push(f.ambienteDeTeste)
  return { texto: partes.join(' · '), estado: 'ok' }
}

// ------------------------------------------------------------------ o formulário
// O que a tela edita é texto; vira a ficha (listas, JSON dos passos) na hora de salvar.
type LoginEmEdicao = { nome: string; descricao: string; url: string; varUrl: string; varUsuario: string; varSenha: string; texto: string; urlContem: string; hosts: string; passos: string }
type Form = { hosts: string; logins: LoginEmEdicao[]; ambienteDeTeste: string; podeCriarDados: boolean | null; criar: string; limpar: string; observacoes: string }

const linhas = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean)
const jsonDosPassos = (p: LoginQa['passos']) => p.map((x) => JSON.stringify(x)).join('\n')

function loginParaEdicao(l: LoginQa): LoginEmEdicao {
  return {
    nome: l.nome,
    descricao: l.descricao ?? '',
    url: l.url ?? '',
    varUrl: l.segredos?.url ?? '',
    varUsuario: l.segredos?.usuario ?? '',
    varSenha: l.segredos?.senha ?? '',
    texto: l.entrouQuando.texto ?? '',
    urlContem: l.entrouQuando.urlContem ?? '',
    hosts: (l.hosts ?? []).join('\n'),
    passos: jsonDosPassos(l.passos)
  }
}

function formDe(f: FichaQa | null): Form {
  return {
    hosts: (f?.hosts ?? []).join('\n'),
    logins: (f?.logins ?? []).map(loginParaEdicao),
    ambienteDeTeste: f?.ambienteDeTeste ?? '',
    podeCriarDados: f?.podeCriarDados ?? null,
    criar: (f?.dadosDeTeste?.criar ?? []).join('\n'),
    limpar: (f?.dadosDeTeste?.limpar ?? []).join('\n'),
    observacoes: f?.observacoes ?? ''
  }
}

/** Os passos como o Jean digitou: um objeto JSON por linha, ou uma lista JSON inteira. */
function lerPassos(texto: string): { ok: true; passos: unknown[] } | { ok: false; erro: string } {
  const t = texto.trim()
  if (!t) return { ok: true, passos: [] }
  try {
    if (t.startsWith('[')) {
      const j: unknown = JSON.parse(t)
      return Array.isArray(j) ? { ok: true, passos: j } : { ok: false, erro: 'os passos precisam ser uma lista' }
    }
    return { ok: true, passos: linhas(t).map((l) => JSON.parse(l) as unknown) }
  } catch (e) {
    return { ok: false, erro: `passo que não é JSON (${String((e as Error).message).slice(0, 80)})` }
  }
}

function corpoDoForm(f: Form): { ok: true; corpo: Record<string, unknown> } | { ok: false; erro: string } {
  const logins: Record<string, unknown>[] = []
  for (const l of f.logins) {
    const p = lerPassos(l.passos)
    if (!p.ok) return { ok: false, erro: `Login "${l.nome || '?'}": ${p.erro}.` }
    logins.push({
      nome: l.nome.trim(),
      descricao: l.descricao,
      url: l.url,
      segredos: { url: l.varUrl, usuario: l.varUsuario, senha: l.varSenha },
      passos: p.passos,
      entrouQuando: { texto: l.texto, urlContem: l.urlContem },
      hosts: linhas(l.hosts)
    })
  }
  return {
    ok: true,
    corpo: {
      hosts: linhas(f.hosts),
      logins,
      ambienteDeTeste: f.ambienteDeTeste,
      ...(f.podeCriarDados === null ? {} : { podeCriarDados: f.podeCriarDados }),
      dadosDeTeste: { criar: linhas(f.criar), limpar: linhas(f.limpar) },
      observacoes: f.observacoes
    }
  }
}

export function ConfigQa({ apelido, aoMudar }: { apelido: string; aoMudar: (e: EstadoQa) => void }) {
  const [estado, setEstado] = useState<EstadoQa | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [salvoEm, setSalvoEm] = useState<number | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const { estado: chave } = useChave()
  const liberado = chave?.liberado === true

  useEffect(() => {
    let vivo = true
    fetch(`/api/projetos/${apelido}/qa`, { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((e: EstadoQa) => {
        if (!vivo) return
        setEstado(e)
        setForm(formDe(e.ficha))
        aoMudar(e)
      })
      .catch(() => vivo && setErro('Não consegui ler a ficha de QA no servidor.'))
    return () => {
      vivo = false
    }
  }, [apelido, aoMudar])

  async function salvar() {
    if (!form) return
    const c = corpoDoForm(form)
    if (!c.ok) return setErro(c.erro)
    setOcupado(true)
    setErro(null)
    const r = await escrever<EstadoQa>(`/api/projetos/${apelido}/qa`, c.corpo)
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    setEstado(r)
    setForm(formDe(r.ficha))
    setSalvoEm(Date.now())
    aoMudar(r)
  }

  const muda = (parte: Partial<Form>) => setForm((f) => (f ? { ...f, ...parte } : f))
  const mudaLogin = (i: number, parte: Partial<LoginEmEdicao>) => setForm((f) => (f ? { ...f, logins: f.logins.map((l, j) => (j === i ? { ...l, ...parte } : l)) } : f))
  const travado = !liberado || ocupado

  return (
    <>
      <section className="cfg-bloco" aria-label="Onde a QA entra">
        <div className="rotulo">Acesso</div>
        <div className="corpo">
          {estado && (
            <p className="cfg-linha">
              <code>{estado.caminho}</code>
              {estado.existe ? '' : ' · ainda não existe; é criado ao salvar'}
            </p>
          )}
          {estado?.erro && (
            <p className="recusa" role="alert">
              {estado.erro} A tela não grava por cima de um arquivo que não lê.
            </p>
          )}
          {!estado && !erro && <p className="cfg-nada">Lendo…</p>}
          {chave && !liberado && <p className="cfg-nada">Só leitura: este navegador não está liberado para escrever (Liberar escrita, no canto da tela).</p>}
          {form && (
            <>
              <label className="campo-texto">
                <span>Hosts de tela e de API · um por linha</span>
                <textarea className="cfg-alvos qa-largo" value={form.hosts} onChange={(e) => muda({ hosts: e.target.value })} disabled={travado} placeholder={'cdn.exemplo.com\n*.exemplo.com\nhttps://teste.exemplo.com/app/'} aria-label="Hosts" />
              </label>
              <p className="cfg-nota">A ponte só abre e só chama o que estiver aqui (ou no url dos ambientes do ambientes.json, ou no preview vivo da atividade). Nome da máquina, com porta e pasta se for o caso; um endereço completo vira a entrada certa ao salvar.</p>

              <label className="campo-texto cfg-campo-curto">
                <span>Ambiente de teste</span>
                {estado?.ambientes.length ? (
                  <select className="campo-nome" value={form.ambienteDeTeste} onChange={(e) => muda({ ambienteDeTeste: e.target.value })} disabled={travado}>
                    <option value="">nenhum</option>
                    {[...estado.ambientes, ...(form.ambienteDeTeste && !estado.ambientes.includes(form.ambienteDeTeste) ? [form.ambienteDeTeste] : [])].map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                ) : (
                  <input className="campo-nome" value={form.ambienteDeTeste} onChange={(e) => muda({ ambienteDeTeste: e.target.value })} disabled={travado} placeholder="ex.: teste05 (o nome no ambientes.json)" maxLength={41} />
                )}
              </label>

              <div className="campo-texto">
                <span>Pode criar dados no ambiente de teste?</span>
                <div className="escolha" role="radiogroup" aria-label="Pode criar dados">
                  {[
                    { v: true, t: 'Sim' },
                    { v: false, t: 'Não' },
                    { v: null, t: 'Não dito' }
                  ].map((o) => (
                    <button key={String(o.v)} type="button" role="radio" className="opcao-projeto" aria-checked={form.podeCriarDados === o.v} onClick={() => muda({ podeCriarDados: o.v })} disabled={travado}>
                      {o.t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="var-campos">
                <label className="campo-texto">
                  <span>Criar dados de teste · um comando ou rota por linha</span>
                  <textarea className="cfg-alvos qa-largo" value={form.criar} onChange={(e) => muda({ criar: e.target.value })} disabled={travado} placeholder="POST /api/v1/os com o corpo de exemplo da SPEC" />
                </label>
                <label className="campo-texto">
                  <span>Limpar dados de teste · um por linha</span>
                  <textarea className="cfg-alvos qa-largo" value={form.limpar} onChange={(e) => muda({ limpar: e.target.value })} disabled={travado} placeholder="DELETE /api/v1/os/:id (os criados pela prova)" />
                </label>
              </div>

              <label className="campo-texto">
                <span>Observações · o que a QA deve saber</span>
                <textarea className="cfg-alvos qa-largo qa-baixo" value={form.observacoes} onChange={(e) => muda({ observacoes: e.target.value })} disabled={travado} maxLength={LIMITE_OBSERVACOES} placeholder="ex.: o ipcaptcha libera o login no teste05; não criar OS em produção" />
              </label>
            </>
          )}
        </div>
      </section>

      {form && estado && (
        <section className="cfg-bloco" aria-label="Logins declarados">
          <div className="rotulo">Logins</div>
          <div className="corpo">
            {form.logins.length === 0 && <p className="cfg-nada">Nenhum login declarado: a prova de tela só abre páginas sem sessão.</p>}
            {form.logins.map((l, i) => (
              <Login key={i} l={l} variaveis={estado.variaveis} travado={travado} muda={(p) => mudaLogin(i, p)} tirar={() => muda({ logins: form.logins.filter((_, j) => j !== i) })} />
            ))}
            <div className="cfg-linha-form var-modelos">
              <button
                className="botao"
                disabled={travado}
                onClick={() => muda({ logins: [...form.logins, { ...loginParaEdicao({ nome: form.logins.length ? `login${form.logins.length + 1}` : 'padrao', passos: PASSOS_DE_EXEMPLO, entrouQuando: {} }) }] })}
              >
                + Login
              </button>
              <span className="cfg-nota">Usuário e senha são NOMES de variáveis do segredos.env (seção Variáveis de ambiente); o valor nunca passa por aqui.</span>
            </div>
          </div>
        </section>
      )}

      {form && (
        <div className="cfg-linha-form cfg-rodape">
          <button className="botao principal" disabled={travado} onClick={() => void salvar()}>
            {ocupado ? 'Salvando…' : 'Salvar ficha'}
          </button>
          {salvoEm && !erro && <span className="cfg-ok">salva</span>}
          {erro && (
            <p className="recusa" role="alert">
              {erro}
            </p>
          )}
        </div>
      )}
    </>
  )
}

function EscolhaDeVariavel({ rotulo, valor, padrao, variaveis, travado, aoMudar }: { rotulo: string; valor: string; padrao: string; variaveis: string[]; travado: boolean; aoMudar: (v: string) => void }) {
  // A lista do segredos.env mais a que a ficha já cita (pode ainda não existir no arquivo).
  const opcoes = [...new Set([...variaveis, ...(valor ? [valor] : [])])].sort()
  return (
    <label className="campo-texto">
      <span>{rotulo}</span>
      {opcoes.length ? (
        <select className="campo-nome" value={valor} onChange={(e) => aoMudar(e.target.value)} disabled={travado}>
          <option value="">{padrao} (padrão)</option>
          {opcoes.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      ) : (
        <input className="campo-nome" value={valor} onChange={(e) => aoMudar(e.target.value.toUpperCase())} disabled={travado} placeholder={padrao} maxLength={64} />
      )}
    </label>
  )
}

function Login({ l, variaveis, travado, muda, tirar }: { l: LoginEmEdicao; variaveis: string[]; travado: boolean; muda: (p: Partial<LoginEmEdicao>) => void; tirar: () => void }) {
  return (
    <div className="qa-login">
      <div className="qa-login-cab">
        <code>{l.nome || '?'}</code>
        <button className="link" disabled={travado} onClick={tirar}>
          tirar
        </button>
      </div>
      <div className="var-campos">
        <label className="campo-texto">
          <span>Nome · o `entrar_como` da ponte</span>
          <input className="campo-nome" value={l.nome} onChange={(e) => muda({ nome: e.target.value })} disabled={travado} placeholder="ex.: suporte" maxLength={41} />
        </label>
        <label className="campo-texto">
          <span>Descrição</span>
          <input className="campo-nome" value={l.descricao} onChange={(e) => muda({ descricao: e.target.value })} disabled={travado} maxLength={300} />
        </label>
        <label className="campo-texto">
          <span>URL da tela de login</span>
          <input className="campo-nome" value={l.url} onChange={(e) => muda({ url: e.target.value })} disabled={travado} placeholder="https://… (vazio: a variável da URL)" />
        </label>
        <EscolhaDeVariavel rotulo="Variável do usuário" valor={l.varUsuario} padrao={nomePadrao(l.nome, 'USUARIO')} variaveis={variaveis} travado={travado} aoMudar={(v) => muda({ varUsuario: v })} />
        <EscolhaDeVariavel rotulo="Variável da senha" valor={l.varSenha} padrao={nomePadrao(l.nome, 'SENHA')} variaveis={variaveis} travado={travado} aoMudar={(v) => muda({ varSenha: v })} />
        <EscolhaDeVariavel rotulo="Variável da URL (se não houver URL acima)" valor={l.varUrl} padrao={nomePadrao(l.nome, 'URL')} variaveis={variaveis} travado={travado} aoMudar={(v) => muda({ varUrl: v })} />
        <label className="campo-texto">
          <span>Entrou quando aparece o texto</span>
          <input className="campo-nome" value={l.texto} onChange={(e) => muda({ texto: e.target.value })} disabled={travado} placeholder="ex.: Painel" maxLength={300} />
        </label>
        <label className="campo-texto">
          <span>… e/ou a URL contém</span>
          <input className="campo-nome" value={l.urlContem} onChange={(e) => muda({ urlContem: e.target.value })} disabled={travado} placeholder="ex.: /painel" maxLength={300} />
        </label>
        <label className="campo-texto">
          <span>Hosts só deste login · um por linha</span>
          <textarea className="cfg-alvos qa-largo qa-baixo" value={l.hosts} onChange={(e) => muda({ hosts: e.target.value })} disabled={travado} placeholder="ex.: o host depois do handoff" />
        </label>
      </div>
      <label className="campo-texto">
        <span>Passos do login · um objeto JSON por linha, com {'{{usuario}}'} e {'{{senha}}'}</span>
        <textarea className="cfg-alvos qa-largo qa-passos" value={l.passos} onChange={(e) => muda({ passos: e.target.value })} disabled={travado} spellCheck={false} />
      </label>
      <p className="cfg-nota">Ações: abrir, clicar, digitar, teclar, esperar, ler, foto, conferir. Alvo sem prefixo é texto visível; `rotulo=`, `placeholder=`, `papel=button:Entrar` e `css=` como em testar_na_tela.</p>
    </div>
  )
}
