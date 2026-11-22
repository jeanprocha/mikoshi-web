// A Conversa (30/10 e §11 de docs/CONVERSA-NA-WEB.md): o Claude Code puro rodando na VPS, dentro da web, numa COLUNA — a
// mesma peça serve à conversa principal (metade esquerda da home e do projeto) e à da atividade. Em cima, o título; no meio o
// transcrito (as mensagens como chat: a do Claude à esquerda, a do Jean à direita, cada uma com copiar e a hora embaixo; as
// ferramentas e os pedidos como na Frequência); o cartão de aprovação ou de pergunta acima da caixa; a caixa, com borda,
// aceita texto e anexos (cole um print, cole um texto longo, arraste ou escolha um arquivo); e embaixo, numa linha só, o
// rodapé: estado, custo de hoje, modelo, Parar e Nova. Quem é a conversa é a CHAVE (`principal`, `ca-<slug>`, um apelido);
// o `contexto` é a etiqueta que vai com cada mensagem da principal (em que tela o Jean está).

import { useEffect, useMemo, useRef, useState } from 'react'
import { type MensagemACaminho, mensagensACaminho, NADA_A_CAMINHO } from '../../compartilhado/mensagens-a-caminho.ts'
import { quemDoPedido, rotuloCompletoDoPedido } from '../../compartilhado/pedido.ts'
import { ultimaRespostaDoJean } from '../../compartilhado/repeticao.ts'
import type { ContextoDaConversa } from '../../compartilhado/tipos.ts'
import { conversaApi, type DadosDaConversa, type EstadoDaConversa } from './dados.ts'
import { Frequencia } from './Frequencia.tsx'
import { UsoDoPlano } from './UsoDoPlano.tsx'
import { ATOR, hora, modeloCurto, projeto as nomeDoProjeto, relativo, rotuloDoContexto, tamanhoCurto, urlDoAnexo, usd } from './formatos.ts'
import { Pedido } from './Pedido.tsx'
import { type AnexoVisivel, VisorDeAnexo } from './VisorDeAnexo.tsx'

const LIMITE = 20_000
const MAX_ANEXOS = 8
const LIMITE_ANEXO = 10 * 1024 * 1024
/** Um texto colado a partir daqui vira anexo (mais de 300 caracteres ou mais de 4 linhas); Ctrl+Shift+V cola por extenso, sempre. */
const COLAR_INLINE_CARACTERES = 300
const COLAR_INLINE_LINHAS = 4

/** O tipo do anexo pelo que o navegador diz e, faltando, pela extensão (o `.md` e o `.log` costumam vir sem tipo). */
const TIPO_POR_EXTENSAO: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain', log: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv', pdf: 'application/pdf' }
const TIPOS_ACEITOS = new Set(Object.values(TIPO_POR_EXTENSAO))
const ACEITA_NO_SELETOR = '.png,.jpg,.jpeg,.gif,.webp,.txt,.log,.md,.json,.csv,.pdf,image/png,image/jpeg,image/gif,image/webp,text/plain,text/markdown,application/json,text/csv,application/pdf'

function tipoDoArquivo(f: File): string | null {
  const dito = f.type.split(';')[0]!.trim().toLowerCase()
  if (TIPOS_ACEITOS.has(dito)) return dito
  const ext = f.name.includes('.') ? f.name.slice(f.name.lastIndexOf('.') + 1).toLowerCase() : ''
  return TIPO_POR_EXTENSAO[ext] ?? null
}

const carimbo = () => hora(new Date().toISOString()).replace(/:/g, '')

type AnexoNaCaixa = { chave: number; nome: string; tipo: string; tamanho: number; estado: 'enviando' | 'pronto' | 'erro'; id?: string; previa?: string; erro?: string }

export function Conversa(p: {
  chave: string
  /** O `useConversa(chave)` de quem monta a coluna. */
  dados: DadosDaConversa
  /** A etiqueta que vai com cada mensagem (só a principal manda; `null` nas outras). */
  contexto: ContextoDaConversa | null
  titulo: string
  /** A linha curta debaixo do título, antes de a sessão existir. */
  descricao: string
  agora: number
  aoMudar?: () => void
  /** O que a frequência vazia diz. */
  vazio: { titulo: string; texto: string }
  /** Sem o cabeçalho (título e sessão): o chat principal o tem na linha das abas. */
  semCabecalho?: boolean
  /** Só o celular: a caixa de envio fica em repouso (só o campo) e abre ao tocar nele. Sem isto a caixa é sempre inteira, como na mesa. */
  recolhe?: boolean
}) {
  const { chave, agora, contexto } = p
  const { estado, linhas, conexao, erro, desdeVivo } = p.dados
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const [erroEnvio, setErroEnvio] = useState<string | null>(null)
  const [anexos, setAnexos] = useState<AnexoNaCaixa[]>([])
  const [arrastando, setArrastando] = useState(false)
  const [visto, setVisto] = useState<AnexoVisivel | null>(null)
  const campo = useRef<HTMLTextAreaElement>(null)
  const seletor = useRef<HTMLInputElement>(null)
  const proximo = useRef(1)
  const colarPuro = useRef(false)
  // A caixa recolhida (celular): "foco" é a pessoa estar com o dedo ou o foco dentro da caixa; o cartão do uso do plano aberto
  // também a mantém aberta. O recolher tem um atraso e olha onde o foco foi parar: no toque, o navegador pode tirar o foco do
  // campo antes de o clique do botão (Anexar, Enviar, o anel) valer, e uma caixa que encolhe nesse meio tempo perde o clique.
  const [foco, setFoco] = useState(false)
  const [usoAberto, setUsoAberto] = useState(false)
  const caixa = useRef<HTMLDivElement>(null)
  const tocando = useRef(0) // quantos toques estão na caixa (ou acabaram de sair: o respiro do clique)
  const recolher = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pergunta = estado?.perguntaAberta ?? null
  const anterior = useMemo(() => ultimaRespostaDoJean(linhas), [linhas])
  // 22/11 (o chat ficou lento para digitar): o transcrito tem milhares de elementos e cada tecla desta caixa o desenhava de novo
  // (o texto mora neste componente). A Frequência agora só redesenha quando o que ELA recebe muda; por isso o que vai para ela
  // é estável entre uma tecla e outra: o objeto do chat, o nome do pedido e a lista das mensagens a caminho.
  const chat = useMemo(() => ({ chave }), [chave])
  const quemPede = useMemo(() => (pergunta ? quemDoPedido(pergunta, linhas) : null), [pergunta, linhas])
  const nomeDoPedido = useMemo(() => (pergunta && quemPede ? rotuloCompletoDoPedido(pergunta, quemPede, ATOR) : null), [pergunta, quemPede])
  // As mensagens que o servidor aceitou e a ponte ainda não escreveu no transcrito (compartilhado/mensagens-a-caminho.ts).
  // O cartão também não muda com a digitação: o elemento é o mesmo de uma tecla para a outra, e o React não o desenha de novo.
  const aoMudar = p.aoMudar
  const cartao = useMemo(() => pergunta && <Pedido key={pergunta.id} slug={chave} pergunta={pergunta} caminho={`/api/conversas/${chave}/responder`} {...(quemPede ? { quem: quemPede } : {})} anterior={anterior} aoResponder={() => aoMudar?.()} />, [pergunta, chave, quemPede, anterior, aoMudar])
  const [enviadas, setEnviadas] = useState<readonly MensagemACaminho[]>(NADA_A_CAMINHO)
  const aCaminho = useMemo(() => mensagensACaminho(enviadas, linhas), [enviadas, linhas])
  useEffect(() => {
    if (aCaminho !== enviadas) setEnviadas(aCaminho)
  }, [aCaminho, enviadas])
  const subindo = anexos.some((a) => a.estado === 'enviando')
  const prontos = anexos.filter((a) => a.estado === 'pronto')

  const soltarPrevias = (lista: AnexoNaCaixa[]) => lista.forEach((a) => a.previa && URL.revokeObjectURL(a.previa))

  // Trocar de conversa limpa a caixa, os anexos e os avisos.
  useEffect(() => {
    setTexto('')
    setAviso(null)
    setErroEnvio(null)
    setFoco(false)
    setUsoAberto(false)
    setEnviadas(NADA_A_CAMINHO)
    setAnexos((antes) => {
      soltarPrevias(antes)
      return []
    })
  }, [chave])
  useEffect(() => () => clearTimeout(recolher.current), [])

  // Enquanto houver texto ou anexo pendente a caixa não recolhe, mesmo sem foco: senão a pessoa digita, toca fora e perde o Enviar.
  const recolhida = !!p.recolhe && !foco && !usoAberto && texto === '' && anexos.length === 0
  const noFoco = () => {
    clearTimeout(recolher.current)
    setFoco(true)
  }
  const foraDoFoco = (e: React.FocusEvent) => {
    if (e.relatedTarget instanceof Node && caixa.current?.contains(e.relatedTarget)) return
    clearTimeout(recolher.current)
    recolher.current = setTimeout(() => {
      if (tocando.current === 0 && !caixa.current?.contains(document.activeElement)) setFoco(false)
    }, 200)
  }
  // O dedo na caixa aberta a segura aberta até soltar (mais um respiro para o clique), tenha o navegador dado foco ao botão ou não.
  // Só segura: abrir é do foco, porque a caixa crescer no meio do toque desloca o campo e o dedo solta em outro lugar.
  const aoTocar = () => {
    tocando.current++
    clearTimeout(recolher.current)
    const soltou = () => {
      removeEventListener('pointerup', soltou)
      removeEventListener('pointercancel', soltou)
      setTimeout(() => {
        tocando.current--
        if (tocando.current === 0 && !caixa.current?.contains(document.activeElement)) setFoco(false)
      }, 300)
    }
    addEventListener('pointerup', soltou)
    addEventListener('pointercancel', soltou)
  }

  useEffect(() => {
    if (estado) p.aoMudar?.()
  }, [pergunta?.id ?? null, estado?.viva ?? null])

  /** Entrega o arquivo à VPS na hora em que entra na caixa; a mensagem só leva o id. */
  function adicionar(arquivos: { blob: Blob; nome: string; tipo: string }[]) {
    setErroEnvio(null)
    const lugar = MAX_ANEXOS - anexos.length
    if (arquivos.length > lugar) setErroEnvio(`Cabem ${MAX_ANEXOS} anexos por mensagem.`)
    for (const a of arquivos.slice(0, Math.max(0, lugar))) {
      if (a.blob.size > LIMITE_ANEXO) {
        setErroEnvio(`"${a.nome}" passa de ${LIMITE_ANEXO / 1024 / 1024} MB.`)
        continue
      }
      const local = proximo.current++
      const previa = a.tipo.startsWith('image/') ? URL.createObjectURL(a.blob) : undefined
      setAnexos((l) => [...l, { chave: local, nome: a.nome, tipo: a.tipo, tamanho: a.blob.size, estado: 'enviando', ...(previa ? { previa } : {}) }])
      void conversaApi.anexar(chave, a.blob, a.nome, a.tipo).then((r) => {
        setAnexos((l) => l.map((x) => (x.chave !== local ? x : r.ok ? { ...x, estado: 'pronto', id: r.id, nome: r.nome } : { ...x, estado: 'erro', erro: r.mensagem })))
      })
    }
  }
  function adicionarArquivos(lista: File[]) {
    const certos: { blob: Blob; nome: string; tipo: string }[] = []
    for (const f of lista) {
      const tipo = tipoDoArquivo(f)
      if (!tipo) {
        setErroEnvio(`"${f.name || 'arquivo'}": aceito imagem, texto (txt, md, json, csv) e pdf.`)
        continue
      }
      // O print colado chega como "image.png": um nome que diga o que é.
      const nome = /^image\.\w+$/i.test(f.name) || !f.name ? `print-${carimbo()}.${tipo.split('/')[1] === 'jpeg' ? 'jpg' : tipo.split('/')[1]}` : f.name
      certos.push({ blob: f, nome, tipo })
    }
    if (certos.length) adicionar(certos)
  }
  function tirar(local: number) {
    setAnexos((l) => {
      soltarPrevias(l.filter((x) => x.chave === local))
      return l.filter((x) => x.chave !== local)
    })
  }

  async function enviar() {
    const t = texto.trim()
    if ((!t && prontos.length === 0) || enviando || subindo) return
    setEnviando(true)
    setErroEnvio(null)
    setAviso(null)
    const r = await conversaApi.mensagem(chave, t, contexto, prontos.map((a) => a.id!))
    setEnviando(false)
    if (!r.ok) return setErroEnvio(r.mensagem)
    // A mensagem aparece no fim do chat já, sem esperar a ponte escrevê-la no transcrito (com um turno em curso, só no fim dele).
    const em = r.em
    if (em) setEnviadas((l) => [...l, { em, texto: t, anexos: prontos.length }])
    setTexto('')
    setAnexos((l) => {
      soltarPrevias(l)
      return l.filter((a) => a.estado === 'erro')
    })
    if (r.subiu) setAviso('A Conversa está subindo na VPS; a primeira resposta leva alguns segundos a mais.')
    setTimeout(() => campo.current?.focus(), 0)
  }
  async function parar() {
    const r = await conversaApi.parar(chave)
    if (!r.ok) setErroEnvio(r.mensagem)
    else setAviso('Pedi para parar o turno; ela termina a ferramenta em curso e para.')
  }
  async function trocarModelo(modelo: 'opus' | 'sonnet') {
    const r = await conversaApi.modelo(chave, modelo)
    if (!r.ok) setErroEnvio(r.mensagem)
    else setAviso(modelo === 'opus' ? 'Opus a partir do próximo turno.' : 'Sonnet a partir do próximo turno: mais rápido e mais barato, pensa menos.')
  }

  // Colar: o print vira anexo; o texto longo também; Ctrl+Shift+V cola o texto por extenso, como o navegador faz.
  function aoColar(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    if (colarPuro.current) {
      colarPuro.current = false
      return
    }
    const arquivos = [...e.clipboardData.files]
    if (arquivos.length) {
      e.preventDefault()
      adicionarArquivos(arquivos)
      return
    }
    const colado = e.clipboardData.getData('text/plain')
    if (colado && (colado.length > COLAR_INLINE_CARACTERES || colado.split('\n').length > COLAR_INLINE_LINHAS)) {
      e.preventDefault()
      adicionar([{ blob: new Blob([colado], { type: 'text/plain' }), nome: `texto-colado-${carimbo()}.txt`, tipo: 'text/plain' }])
      setAviso('O texto colado virou anexo. Ctrl+Shift+V cola o texto por extenso aqui na caixa.')
    }
  }

  const resumoDaSessao = estado?.sessionId
    ? [`sessão ${estado.sessionId}`, estado.criadaEm && `desde ${hora(estado.criadaEm, false)}`, estado.ultimaMensagemEm && `última ${relativo(estado.ultimaMensagemEm, agora)}`, estado.custoTotalUsd > 0 && `total ${usd(estado.custoTotalUsd)}`].filter(Boolean).join(' · ')
    : p.descricao

  // O que a caixa sugere: a etiqueta diz onde o Jean está; a principal fala daquele lugar.
  const onde = contexto ? rotuloDoContexto(contexto) : null
  const placeholder = pergunta
    ? 'Há um cartão esperando você acima. Uma mensagem aqui entra na fila e o Claude a lê depois de você responder o cartão.'
    : estado?.turnoEmCurso
      ? 'O Claude está trabalhando; o que você escrever entra na fila e ele lê no próximo turno.'
      : onde
        ? `Fale com o Claude Code (${onde}): o que avaliar, mudar, implantar, ou uma pergunta. Ctrl+Enter envia.`
        : `Fale com o Claude Code${estado?.apelido ? ` de ${nomeDoProjeto(estado.apelido)}` : ''}: o que avaliar, mudar, implantar, ou uma pergunta. Ctrl+Enter envia.`

  return (
    <section className="conversa" aria-label={p.titulo}>
      {/* O título e a sessão numa linha só; o que não couber vira reticências (o title tem a frase inteira). */}
      {!p.semCabecalho && (
      <header className="conversa-cab">
        <h2>{p.titulo}</h2>
        <div className="sub" title={resumoDaSessao}>
          {estado?.sessionId ? (
            <>
              <code>sessão {estado.sessionId.slice(0, 8)}</code>
              {estado.criadaEm && <span> · desde {hora(estado.criadaEm, false)}</span>}
              {estado.ultimaMensagemEm && <span> · última {relativo(estado.ultimaMensagemEm, agora)}</span>}
              {estado.custoTotalUsd > 0 && <span> · total {usd(estado.custoTotalUsd)}</span>}
            </>
          ) : (
            <span>{p.descricao}</span>
          )}
          {conexao === 'reconectando' && <span className="sem-conexao"> · sem conexão, tentando de novo</span>}
        </div>
      </header>
      )}

      <div className="corpo conversa-corpo">
        <div className="leitura" aria-label="Transcrito">
          {erro ? (
            <div className="vazio">
              <strong>Não consegui ler esta Conversa.</strong>
              {erro}
            </div>
          ) : (
            <Frequencia linhas={linhas} fase={null} desdeVivo={desdeVivo} perguntaAberta={pergunta?.id ?? null} pedido={nomeDoPedido} estado="conversa" detalhes={true} agora={agora} ativa={!!estado?.turnoEmCurso} atores={null} vazio={p.vazio} chat={chat} aCaminho={aCaminho} />
          )}
        </div>

        {/* O cartão de permissão ou de pergunta do Claude mora aqui, acima da caixa — não na gaveta, que é da atividade. */}
        {cartao && (
          <div className="conversa-pedido" aria-label="O Claude pede">
            {cartao}
          </div>
        )}

        <div className="conversa-caixa" ref={caixa} data-recolhida={recolhida || undefined} {...(p.recolhe ? { onFocus: noFoco, onBlur: foraDoFoco, onPointerDown: aoTocar } : {})}>
          <div
            className="caixa-bloco"
            data-arrastando={arrastando || undefined}
            onDragOver={(e) => {
              if (![...e.dataTransfer.types].includes('Files')) return
              e.preventDefault()
              setArrastando(true)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false)
            }}
            onDrop={(e) => {
              setArrastando(false)
              if (!e.dataTransfer.files.length) return
              e.preventDefault()
              adicionarArquivos([...e.dataTransfer.files])
            }}
          >
            {anexos.length > 0 && (
              <ul className="anexos-lista" aria-label="Anexos desta mensagem">
                {anexos.map((a) => (
                  <li key={a.chave} className="anexo-chip" data-estado={a.estado} title={a.erro ?? `${a.nome} · ${tamanhoCurto(a.tamanho)}`}>
                    {/* Clicar no anexo (depois de enviado) abre o visor. */}
                    <button type="button" className="anexo-abrir" disabled={a.estado !== 'pronto'} onClick={() => a.id && setVisto({ nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, url: urlDoAnexo(chave, a.id) })} title={a.erro ?? (a.estado === 'pronto' ? `Abrir ${a.nome}` : a.nome)}>
                      {a.previa ? <img src={a.previa} alt="" /> : <span className="anexo-tipo" aria-hidden="true">{a.tipo === 'application/pdf' ? 'PDF' : 'TXT'}</span>}
                      <span className="anexo-nome">{a.nome}</span>
                      <small>{a.estado === 'enviando' ? 'enviando…' : a.estado === 'erro' ? 'falhou' : tamanhoCurto(a.tamanho)}</small>
                    </button>
                    <button type="button" className="anexo-tirar" onClick={() => tirar(a.chave)} aria-label={`Tirar o anexo ${a.nome}`}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <label className="campo-texto">
              <span className="so-leitor">Mensagem para o Claude</span>
              <textarea
                ref={campo}
                className="comentario pedido-novo"
                rows={3}
                value={texto}
                disabled={enviando}
                maxLength={LIMITE}
                onChange={(e) => {
                  setTexto(e.target.value)
                  if (erroEnvio) setErroEnvio(null)
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
                    colarPuro.current = true
                    setTimeout(() => (colarPuro.current = false), 800)
                  }
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault()
                    void enviar()
                  }
                }}
                onPaste={aoColar}
                placeholder={placeholder}
              />
            </label>
            <div className="caixa-linha">
              <button type="button" className="botao anexar" onClick={() => seletor.current?.click()} disabled={anexos.length >= MAX_ANEXOS} title="Anexar arquivo: imagem, texto ou pdf. Também dá para colar um print, ou arrastar o arquivo para cá.">
                Anexar
              </button>
              <input ref={seletor} type="file" multiple hidden accept={ACEITA_NO_SELETOR} onChange={(e) => {
                adicionarArquivos([...(e.target.files ?? [])])
                e.target.value = ''
              }} />
              <span className="nova-pe-texto">
                {aviso && (
                  <span className="situacao" role="status">
                    {aviso}
                  </span>
                )}
                {erroEnvio && (
                  <span className="recusa" role="alert">
                    {erroEnvio}
                  </span>
                )}
                {!aviso && !erroEnvio && !recolhida && (onde ? <span className="situacao">{texto.trim() ? 'Ctrl+Enter envia · ' : ''}vai com a etiqueta “{onde}”</span> : texto.trim() ? <span className="situacao">Ctrl+Enter envia</span> : null)}
              </span>
              <button className="botao principal" disabled={enviando || subindo || (!texto.trim() && prontos.length === 0)} onClick={() => void enviar()}>
                {enviando ? 'Enviando…' : subindo ? 'Anexando…' : 'Enviar'}
              </button>
            </div>
          </div>

          {/* O rodapé: uma linha só. 03/11 (pedido do Jean): sem o estado ("De pé"), sem o custo de hoje e sem o "Nova" (recomeçar
              a sessão); à esquerda o Parar, quando há turno, à direita — embaixo do Enviar — o anel do uso semanal e o modelo. */}
          {visto && <VisorDeAnexo anexo={visto} aoFechar={() => setVisto(null)} />}

          <footer className="conversa-rodape">
            {estado?.turnoEmCurso && (
              <button className="botao" onClick={() => void parar()} title="Corta o turno em curso: o Claude termina a ferramenta que está rodando e para">
                Parar
              </button>
            )}
            <span className="rodape-direita">
              <UsoDoPlano agora={agora} {...(p.recolhe ? { aoAbrir: setUsoAberto } : {})} />
              <select className="modelo-conversa" aria-label="Modelo da Conversa" title={estado?.modeloEmUso ? `Sessão em ${modeloCurto(estado.modeloEmUso)}` : undefined} value={estado?.modelo ?? 'opus'} onChange={(e) => void trocarModelo(e.target.value as 'opus' | 'sonnet')} disabled={!estado}>
                <option value="opus">{modeloCurto('claude-opus-5')}</option>
                <option value="sonnet">{modeloCurto('claude-sonnet-5')}</option>
              </select>
            </span>
          </footer>
        </div>
      </div>
    </section>
  )
}
