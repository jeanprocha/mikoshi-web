// A gaveta Banco (31/10, fase 1): um console SQL de leitura para o banco de cada ambiente do projeto, saindo da direita como
// Documentos e Terminal. Em cima, o ambiente (as variáveis <prefixo>DB_* da Configuração → Base de dados); à esquerda, as
// tabelas e colunas (clicar numa tabela abre as 100 primeiras linhas; clicar numa coluna põe o nome no editor); à direita, o
// editor SQL (CodeMirror, com o dialeto e o autocompletar das tabelas) e a grade do resultado, que exporta CSV.
//
// Só leitura: o servidor recusa o que não for SELECT/WITH, roda numa transação só de leitura e devolve no máximo 500 linhas
// (servidor/console-banco.ts). A VPN do projeto sobe sozinha na primeira consulta. Tudo pede a chave do navegador liberado.
// A gaveta fica montada (como a do terminal): fechar e abrir de novo mantém o SQL, o resultado e o ambiente.

import { autocompletion } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { MariaSQL, MSSQL, sql } from '@codemirror/lang-sql'
import { bracketMatching, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { oneDark } from '@codemirror/theme-one-dark'
import { EditorView, keymap, lineNumbers, placeholder } from '@codemirror/view'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AmbienteDoConsole, ResultadoDoConsole, TabelaDoEsquema } from '../../compartilhado/tipos.ts'
import { bancoApi } from './dados.ts'
import { projeto as nomeDoProjeto } from './formatos.ts'

const NOME_AMBIENTE: Record<string, string> = { dev: 'DEV', hml: 'Homologação', prod: 'Produção', geral: 'Geral' }
const NOME_TIPO: Record<string, string> = { mariadb: 'MariaDB', sqlserver: 'SQL Server', postgres: 'PostgreSQL' }

function lerLocal(chave: string): string | null {
  try {
    return localStorage.getItem(chave)
  } catch {
    return null
  }
}
function gravarLocal(chave: string, valor: string) {
  try {
    localStorage.setItem(chave, valor)
  } catch {
    /* sem armazenamento: vale só nesta página */
  }
}

/** "SELECT * FROM t LIMIT 100" no MariaDB, "SELECT TOP 100 * FROM t" no SQL Server. */
const consultaDaTabela = (tabela: string, tipo: string | null) => (tipo === 'sqlserver' ? `SELECT TOP 100 * FROM ${tabela.split('.').map((p) => `[${p}]`).join('.')}` : `SELECT * FROM \`${tabela}\` LIMIT 100`)

/** O CSV do resultado: ";" como separador e o BOM, que é como o Excel em português abre sem perguntar nada. */
function csvDe(r: ResultadoDoConsole): string {
  const campo = (v: string | null) => (v === null ? '' : /[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return '﻿' + [r.colunas.map(campo).join(';'), ...r.linhas.map((l) => l.map(campo).join(';'))].join('\r\n')
}

export function GavetaBanco(p: { aberta: boolean; apelido: string | null; aoFechar: () => void }) {
  const [ambientes, setAmbientes] = useState<AmbienteDoConsole[] | null>(null)
  const [prefixo, setPrefixo] = useState<string | null>(null)
  const [erroAmbientes, setErroAmbientes] = useState<string | null>(null)
  const [esquema, setEsquema] = useState<TabelaDoEsquema[] | null>(null)
  const [lendoEsquema, setLendoEsquema] = useState(false)
  const [erroEsquema, setErroEsquema] = useState<string | null>(null)
  const [filtro, setFiltro] = useState('')
  const [abertas, setAbertas] = useState<Set<string>>(new Set())
  const [resultado, setResultado] = useState<ResultadoDoConsole | null>(null)
  const [erroConsulta, setErroConsulta] = useState<string | null>(null)
  const [rodando, setRodando] = useState(false)
  const caixaDoEditor = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const linguagem = useRef(new Compartment())
  const rodarRef = useRef<() => void>(() => undefined)
  const apelido = p.apelido
  // Onde o SQL do ambiente aberto fica guardado; o editor nasce uma vez, então lê daqui (não do fechamento da primeira abertura).
  const chaveDoSql = useRef('')
  const ambiente = ambientes?.find((a) => a.prefixo === prefixo) ?? null
  chaveDoSql.current = apelido && prefixo !== null ? `mikoshi-web:banco-sql:${apelido}:${prefixo}` : ''

  // Os ambientes do projeto: lidos ao abrir a gaveta num projeto novo.
  useEffect(() => {
    if (!p.aberta || !apelido) return
    let vivo = true
    setAmbientes(null)
    setErroAmbientes(null)
    void bancoApi.ambientes(apelido).then((r) => {
      if (!vivo) return
      if (!r.ok) return setErroAmbientes(r.mensagem)
      setAmbientes(r.ambientes)
      const lembrado = lerLocal(`mikoshi-web:banco-ambiente:${apelido}`)
      const prontos = r.ambientes.filter((a) => a.pronto)
      setPrefixo((prontos.find((a) => a.prefixo === lembrado) ?? prontos.find((a) => a.ambiente === 'hml') ?? prontos[0] ?? r.ambientes[0])?.prefixo ?? null)
    })
    return () => {
      vivo = false
    }
  }, [p.aberta, apelido])

  // O esquema do ambiente escolhido (a primeira leitura sobe a VPN, se o projeto tem).
  useEffect(() => {
    if (!p.aberta || !apelido || !ambiente?.pronto) {
      setEsquema(null)
      return
    }
    let vivo = true
    setLendoEsquema(true)
    setErroEsquema(null)
    setEsquema(null)
    gravarLocal(`mikoshi-web:banco-ambiente:${apelido}`, ambiente.prefixo)
    void bancoApi.esquema(apelido, ambiente.prefixo).then((r) => {
      if (!vivo) return
      setLendoEsquema(false)
      if (!r.ok) return setErroEsquema(r.mensagem)
      setEsquema(r.tabelas)
    })
    return () => {
      vivo = false
    }
  }, [p.aberta, apelido, ambiente?.prefixo, ambiente?.pronto])

  // O editor: nasce uma vez; o dialeto e as tabelas do autocompletar trocam com o ambiente e o esquema.
  useEffect(() => {
    if (!caixaDoEditor.current || editor.current) return
    const executar = Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => (rodarRef.current(), true) }]))
    editor.current = new EditorView({
      parent: caixaDoEditor.current,
      state: EditorState.create({
        doc: '',
        extensions: [executar, lineNumbers(), history(), bracketMatching(), autocompletion(), keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]), syntaxHighlighting(defaultHighlightStyle, { fallback: true }), oneDark, linguagem.current.of(sql({ dialect: MariaSQL, upperCaseKeywords: true })), placeholder('SELECT … (Ctrl+Enter roda)'), EditorView.lineWrapping, EditorView.updateListener.of((u) => u.docChanged && chaveDoSql.current && gravarLocal(chaveDoSql.current, u.state.doc.toString()))]
      })
    })
    return () => {
      editor.current?.destroy()
      editor.current = null
    }
  }, [])
  // O SQL guardado de cada ambiente volta quando o ambiente muda.
  useEffect(() => {
    const v = editor.current
    if (!v || !apelido || prefixo === null) return
    const guardado = lerLocal(`mikoshi-web:banco-sql:${apelido}:${prefixo}`) ?? ''
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: guardado } })
    setResultado(null)
    setErroConsulta(null)
  }, [apelido, prefixo])
  useEffect(() => {
    const v = editor.current
    if (!v) return
    const schema: Record<string, string[]> = {}
    for (const t of esquema ?? []) schema[t.nome] = t.colunas.map((c) => c.nome)
    v.dispatch({ effects: linguagem.current.reconfigure(sql({ dialect: ambiente?.tipo === 'sqlserver' ? MSSQL : MariaSQL, schema, upperCaseKeywords: true })) })
  }, [esquema, ambiente?.tipo])
  // Ao abrir, o cursor vai para o editor.
  useEffect(() => {
    if (p.aberta) setTimeout(() => editor.current?.focus(), 80)
  }, [p.aberta])

  async function rodar(sqlDado?: string) {
    const v = editor.current
    if (!apelido || !ambiente?.pronto || rodando) return
    const texto = sqlDado ?? v?.state.doc.toString() ?? ''
    if (!texto.trim()) return
    setRodando(true)
    setErroConsulta(null)
    const r = await bancoApi.consulta(apelido, ambiente.prefixo, texto)
    setRodando(false)
    if (!r.ok) {
      setResultado(null)
      return setErroConsulta(r.mensagem)
    }
    setResultado(r.resultado)
  }
  rodarRef.current = () => void rodar()

  function abrirTabela(t: TabelaDoEsquema) {
    const q = consultaDaTabela(t.nome, ambiente?.tipo ?? null)
    const v = editor.current
    v?.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: q } })
    void rodar(q)
  }
  function inserir(texto: string) {
    const v = editor.current
    if (!v) return
    const { from, to } = v.state.selection.main
    v.dispatch({ changes: { from, to, insert: texto }, selection: { anchor: from + texto.length } })
    v.focus()
  }
  function exportar() {
    if (!resultado || !apelido) return
    const url = URL.createObjectURL(new Blob([csvDe(resultado)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `consulta-${apelido}-${(prefixo ?? '').replace(/_$/, '').toLowerCase() || 'geral'}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const tabelasFiltradas = useMemo(() => {
    const f = filtro.trim().toLowerCase()
    return (esquema ?? []).filter((t) => !f || t.nome.toLowerCase().includes(f) || t.colunas.some((c) => c.nome.toLowerCase().includes(f)))
  }, [esquema, filtro])

  return (
    <>
      <div className="veu veu-banco" aria-hidden="true" onClick={p.aoFechar} />
      <aside className="banco-gaveta" id="banco-gaveta" role="dialog" aria-modal="true" aria-label="Banco" aria-hidden={!p.aberta}>
        <div className="gaveta-cab">
          <div>
            <h2>Banco{apelido ? ` · ${nomeDoProjeto(apelido)}` : ''}</h2>
            <span className="sub">somente leitura · no máximo 500 linhas por consulta · a VPN do projeto sobe sozinha</span>
          </div>
          <div className="banco-cab-acoes">
            {ambientes && ambientes.length > 0 && (
              <select className="banco-ambiente" value={prefixo ?? ''} onChange={(e) => setPrefixo(e.target.value)} aria-label="Ambiente do banco">
                {ambientes.map((a) => (
                  <option key={a.prefixo} value={a.prefixo} disabled={!a.pronto}>
                    {NOME_AMBIENTE[a.ambiente] ?? a.ambiente} · {a.prefixo || 'geral'} · {a.tipo ? NOME_TIPO[a.tipo] : 'sem tipo'}
                    {a.base ? ` · ${a.base}` : ''}
                    {a.pronto ? '' : ` (${a.motivo})`}
                  </option>
                ))}
              </select>
            )}
            <button className="fechar" onClick={p.aoFechar} aria-label="Fechar o banco">
              Fechar
            </button>
          </div>
        </div>

        {!apelido ? (
          <div className="banco-aviso">Abra uma atividade: a gaveta Banco usa os bancos do projeto dela.</div>
        ) : erroAmbientes ? (
          <div className="banco-aviso" role="alert">
            <strong>Não consegui ler os bancos do projeto.</strong>
            <span>{erroAmbientes}</span>
          </div>
        ) : ambientes && ambientes.length === 0 ? (
          <div className="banco-aviso">
            <strong>Este projeto não tem banco configurado.</strong>
            <span>Cadastre em Configuração → Base de dados (host, base, usuário, senha e tipo de cada ambiente).</span>
          </div>
        ) : null}

        <div className="banco-corpo" hidden={!apelido || !!erroAmbientes || (ambientes !== null && ambientes.length === 0)}>
          <nav className="banco-esquema" aria-label="Tabelas">
            <input className="banco-filtro" placeholder="Filtrar tabelas e colunas" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar tabelas e colunas" />
            {ambiente && !ambiente.pronto && <p className="banco-esquema-msg">Este ambiente não está pronto: {ambiente.motivo}.</p>}
            {lendoEsquema && <p className="banco-esquema-msg">Lendo as tabelas{ambientes ? '' : '…'} (a primeira vez sobe a VPN)…</p>}
            {erroEsquema && (
              <p className="banco-esquema-msg erro" role="alert">
                {erroEsquema}
              </p>
            )}
            {esquema && (
              <>
                <p className="banco-esquema-conta">
                  {tabelasFiltradas.length} de {esquema.length} tabelas
                </p>
                <ul>
                  {tabelasFiltradas.map((t) => {
                    const aberta = abertas.has(t.nome) || (filtro.trim() !== '' && t.colunas.some((c) => c.nome.toLowerCase().includes(filtro.trim().toLowerCase())))
                    return (
                      <li key={t.nome}>
                        <div className="banco-tabela" data-visao={t.tipo === 'visao' || undefined}>
                          <button
                            className="banco-seta"
                            aria-expanded={aberta}
                            aria-label={aberta ? `Recolher as colunas de ${t.nome}` : `Ver as colunas de ${t.nome}`}
                            onClick={() =>
                              setAbertas((s) => {
                                const n = new Set(s)
                                if (n.has(t.nome)) n.delete(t.nome)
                                else n.add(t.nome)
                                return n
                              })
                            }
                          >
                            {aberta ? '▾' : '▸'}
                          </button>
                          <button className="banco-tabela-nome" onClick={() => abrirTabela(t)} title={`Abrir as 100 primeiras linhas de ${t.nome}${t.tipo === 'visao' ? ' (visão)' : ''}`}>
                            {t.nome}
                          </button>
                          <small>{t.colunas.length}</small>
                        </div>
                        {aberta && (
                          <ul className="banco-colunas">
                            {t.colunas.map((c) => (
                              <li key={c.nome}>
                                <button onClick={() => inserir(c.nome)} title={`Pôr "${c.nome}" no editor`}>
                                  {c.chave === 'PRI' && <b className="banco-pk">PK</b>}
                                  <span>{c.nome}</span>
                                  <small>
                                    {c.tipo}
                                    {c.nula ? '' : ' · not null'}
                                  </small>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </nav>

          <section className="banco-trabalho" aria-label="Consulta">
            <div className="banco-editor" ref={caixaDoEditor} />
            <div className="banco-barra">
              <button className="botao principal" onClick={() => void rodar()} disabled={rodando || !ambiente?.pronto} title="Rodar a consulta (Ctrl+Enter)">
                {rodando ? 'Rodando…' : 'Executar'}
              </button>
              <span className="banco-status" role="status">
                {resultado && !rodando
                  ? `${resultado.linhas.length} ${resultado.linhas.length === 1 ? 'linha' : 'linhas'}${resultado.cortado ? ` (cortado em ${resultado.max})` : ''} · ${resultado.ms} ms${resultado.celulasCortadas ? ` · ${resultado.celulasCortadas} texto(s) longo(s) cortado(s)` : ''}`
                  : rodando
                    ? 'consultando…'
                    : 'Ctrl+Enter roda a consulta'}
              </span>
              <button className="botao" onClick={exportar} disabled={!resultado || resultado.linhas.length === 0} title="Baixar o resultado em CSV (abre no Excel)">
                Exportar CSV
              </button>
            </div>
            <div className="banco-resultado">
              {erroConsulta ? (
                <p className="banco-erro" role="alert">
                  {erroConsulta}
                </p>
              ) : resultado ? (
                resultado.colunas.length === 0 ? (
                  <p className="banco-vazio">Nenhuma linha.</p>
                ) : (
                  <table className="banco-grade">
                    <thead>
                      <tr>
                        <th className="n">#</th>
                        {resultado.colunas.map((c, i) => (
                          <th key={i}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {resultado.linhas.map((l, i) => (
                        <tr key={i}>
                          <td className="n">{i + 1}</td>
                          {l.map((v, j) => (
                            <td key={j} className={v === null ? 'nulo' : undefined} title={v ?? 'NULL'}>
                              {v ?? 'NULL'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : (
                <p className="banco-vazio">Escreva uma consulta e rode, ou clique numa tabela à esquerda para ver as 100 primeiras linhas.</p>
              )}
            </div>
          </section>
        </div>
      </aside>
    </>
  )
}
