// O bloco "Nova atividade": escolher o projeto (na home) ou já estar nele (na
// página do projeto), escrever o pedido e entregar à Arquiteta. O pedido vai
// do mesmo jeito que a v1 entrega (servidor/projetos.ts); quando ela registra a
// atividade, a tela abre nela sozinha.

import { useEffect, useRef, useState } from 'react'
import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import { AvisoFalha } from './AvisoFalha.tsx'
import { abrirAtividade, type Lista, useReferencias } from './dados.ts'
import { projeto, sigla } from './formatos.ts'
import { ESCOLHA_INICIAL, type EscolhaDeTeste, pedidoDeTesteDaEscolha, TesteNoPedido } from './TesteNoPedido.tsx'

const LIMITE = 20_000
const CHAVE_ULTIMO = 'mikoshi-web:ultimo-projeto'

export const ARQUITETA: Record<ResumoProjeto['arquiteta'], string> = { livre: 'Livre', trabalhando: 'Trabalhando', 'espera-voce': 'Espera você' }

function lembrado(): string | null {
  try {
    return localStorage.getItem(CHAVE_ULTIMO)
  } catch {
    return null
  }
}
function lembrar(apelido: string) {
  try {
    localStorage.setItem(CHAVE_ULTIMO, apelido)
  } catch {
    /* sem armazenamento: só não lembra */
  }
}

type Envio =
  | { fase: 'pronto' }
  | { fase: 'enviando' }
  | { fase: 'entregue'; apelido: string; em: number; conhecidas: Set<string>; onboarding: boolean }
  | { fase: 'erro'; mensagem: string }

export function NovaAtividade(p: {
  projetos: ResumoProjeto[] | null
  erro: string | null
  lista: Lista | null
  /** Na página do projeto: o pedido vai para este, sem escolher. */
  fixo?: string
  /** O "+" da baia: põe o cursor no pedido (e, na home, escolhe o projeto). `vez` muda a cada clique. */
  pedirNo: { apelido: string; vez: number } | null
  aoAbrir: (slug: string) => void
  aoMudar: () => void
}) {
  const { projetos, lista } = p
  const [escolhido, setEscolhido] = useState<string | null>(p.fixo ?? null)
  const [pedido, setPedido] = useState('')
  const [envio, setEnvio] = useState<Envio>({ fase: 'pronto' })
  const campo = useRef<HTMLTextAreaElement>(null)
  // G30: "Rodada de teste" troca o pedido escrito pelo da referência (somente leitura) e liga o dublê. Começa desligado, sempre.
  const [modoTeste, setModoTeste] = useState(false)
  const [escolhaTeste, setEscolhaTeste] = useState<EscolhaDeTeste>(ESCOLHA_INICIAL)
  const { referencias, erro: erroReferencias } = useReferencias(modoTeste)
  const pedidoDeTeste = modoTeste ? pedidoDeTesteDaEscolha(escolhaTeste) : null
  const referencia = modoTeste ? (referencias?.find((r) => r.id === escolhaTeste.referencia) ?? null) : null

  useEffect(() => {
    if (p.fixo) setEscolhido(p.fixo)
  }, [p.fixo])

  // Na home, o projeto inicial é o último usado, senão o primeiro com a Arquiteta livre.
  useEffect(() => {
    if (p.fixo || escolhido || !projetos?.length) return
    const ultimo = lembrado()
    const inicial = projetos.find((x) => x.apelido === ultimo) ?? projetos.find((x) => x.arquiteta === 'livre') ?? projetos[0]!
    setEscolhido(inicial.apelido)
  }, [projetos, escolhido, p.fixo])

  // O "+" da baia: cursor no pedido. Um envio em andamento não é atropelado.
  useEffect(() => {
    if (!p.pedirNo || envio.fase === 'enviando' || envio.fase === 'entregue') return
    if (p.fixo && p.pedirNo.apelido !== p.fixo) return
    setEscolhido(p.pedirNo.apelido)
    if (envio.fase === 'erro') setEnvio({ fase: 'pronto' })
    // Temporizador, não requestAnimationFrame: o quadro não roda com a aba em segundo plano.
    setTimeout(() => campo.current?.focus(), 0)
  }, [p.pedirNo?.vez])

  // Entregue: quando a atividade nova aparece na lista, abre.
  useEffect(() => {
    if (envio.fase !== 'entregue' || !lista) return
    const nova = lista.emCurso.find((a) => a.apelido === envio.apelido && !envio.conhecidas.has(a.slug) && Date.parse(a.criadaEm) >= envio.em - 120_000)
    if (nova) p.aoAbrir(nova.slug)
  }, [lista, envio])

  const atual = projetos?.find((x) => x.apelido === escolhido) ?? null
  // A sessão que esta entrega subiu morreu logo (login expirado, por exemplo).
  const caiu = envio.fase === 'entregue' && atual?.falhou && (!atual.falhou.em || Date.parse(atual.falhou.em) >= envio.em - 5000) ? atual.falhou : null
  const ocupada = atual !== null && atual.arquiteta !== 'livre'
  const ocupado = envio.fase === 'enviando' || envio.fase === 'entregue'
  const perguntaAberta = atual?.arquiteta === 'espera-voce' ? lista?.emCurso.find((a) => a.apelido === atual.apelido && a.perguntaAberta) : undefined

  // Em teste o pedido é o da referência; o servidor o relê do pedido.md, então o que vai daqui é só o que a tela mostrou.
  const podeEntregar = !!atual && !ocupada && !ocupado && (modoTeste ? pedidoDeTeste !== null && referencia !== null : pedido.trim() !== '')

  async function entregar() {
    if (!atual || !podeEntregar) return
    const conhecidas = new Set([...(lista?.emCurso ?? []), ...(lista?.backlog ?? [])].map((a) => a.slug))
    setEnvio({ fase: 'enviando' })
    const r = await abrirAtividade(atual.apelido, modoTeste ? referencia!.pedido : pedido, modoTeste ? pedidoDeTeste! : undefined)
    if (!r.ok) return setEnvio({ fase: 'erro', mensagem: r.mensagem })
    lembrar(atual.apelido)
    setEnvio({ fase: 'entregue', apelido: atual.apelido, em: Date.parse(r.em), conhecidas, onboarding: r.onboarding })
    p.aoMudar()
    // A atividade já nasceu no servidor (estado "recebida"): a tela vai para ela na hora, sem esperar a Arquiteta.
    if (r.slug) p.aoAbrir(r.slug)
  }

  function escolher(apelido: string) {
    if (ocupado) return
    setEscolhido(apelido)
    if (envio.fase === 'erro') setEnvio({ fase: 'pronto' })
  }

  // 30/10 (pedido do Jean): o cartão virou um compositor — título e projetos na mesma linha de cabeçalho, a caixa do pedido
  // cresce com o texto, e o rodapé tem a rodada de teste à esquerda e o botão à direita. A coluna de rótulo à esquerda e a
  // caixa fixa de 132px deixavam o cartão oco e alto.
  const pronto = !!projetos && projetos.length > 0 && !(p.fixo && !atual)
  return (
    <section className="nova" aria-labelledby="nova-titulo">
      <header className="nova-cab">
        <div className="rotulo" id="nova-titulo">
          Nova atividade
          <small>{p.fixo ? `o pedido vai para ${projeto(p.fixo)}; a Arquiteta responde com a SPEC e o plano para o seu ok` : 'a Arquiteta responde com a SPEC e o plano para o seu ok'}</small>
        </div>
        {pronto && !p.fixo && (
          <div className="escolha" role="radiogroup" aria-label="Projeto">
            {projetos!.map((x) => (
              <button key={x.apelido} role="radio" aria-checked={x.apelido === escolhido} className="opcao-projeto" data-arquiteta={x.arquiteta} disabled={ocupado} onClick={() => escolher(x.apelido)} title={x.arquiteta !== 'livre' ? `Arquiteta: ${ARQUITETA[x.arquiteta].toLowerCase()}` : `Abrir a atividade em ${projeto(x.apelido)}`}>
                <b>{sigla(x.apelido)}</b>
                {projeto(x.apelido)}
                {x.arquiteta !== 'livre' && <small>{ARQUITETA[x.arquiteta].toLowerCase()}</small>}
              </button>
            ))}
          </div>
        )}
      </header>
      <div className="corpo">
        {!projetos ? (
          <p className="nova-aviso">{p.erro ? 'Não consegui ler os projetos no servidor. Tento de novo em alguns segundos.' : 'Carregando os projetos…'}</p>
        ) : !projetos.length ? (
          <p className="nova-aviso">Nenhum projeto registrado. A lista vem de ~/mikoshi-web/projetos.json na VPS, ou das pastas em ~/projetos.</p>
        ) : p.fixo && !atual ? (
          <p className="nova-aviso">Este projeto não está no registro de projetos, então não dá para abrir atividade nele por aqui.</p>
        ) : (
          <>
            {modoTeste ? (
              <TesteNoPedido referencias={referencias} erro={erroReferencias} escolha={escolhaTeste} ocupado={ocupado} aoMudar={setEscolhaTeste} />
            ) : (
              <label className="campo-texto">
                <span className="so-leitor">O que a Arquiteta deve fazer</span>
                <textarea
                  ref={campo}
                  className="comentario pedido-novo"
                  value={pedido}
                  disabled={ocupado}
                  maxLength={LIMITE}
                  rows={3}
                  onChange={(e) => {
                    setPedido(e.target.value)
                    if (envio.fase === 'erro') setEnvio({ fase: 'pronto' })
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault()
                      void entregar()
                    }
                  }}
                  placeholder={atual ? `O que a Arquiteta deve fazer em ${projeto(atual.apelido)}: o que você quer, por quê, e o que deixa para ela decidir.` : 'O que a Arquiteta deve fazer: o que você quer, por quê, e o que deixa para ela decidir.'}
                />
              </label>
            )}

            {ocupada && atual && envio.fase !== 'entregue' && (
              <p className="nova-aviso" role="status">
                {atual.arquiteta === 'trabalhando' ? (
                  <>A Arquiteta já está trabalhando em {projeto(atual.apelido)}. Uma atividade por vez em cada projeto: espere ela terminar.</>
                ) : (
                  <>
                    A Arquiteta de {projeto(atual.apelido)} espera uma resposta sua
                    {perguntaAberta ? (
                      <>
                        {' em '}
                        <button className="link" onClick={() => p.aoAbrir(perguntaAberta.slug)}>
                          {perguntaAberta.titulo}
                        </button>
                      </>
                    ) : null}
                    . Responda antes de abrir outra.
                  </>
                )}
              </p>
            )}

            <div className="acoes">
              {/* G30: o modo teste. Um alternador, não uma aba: é o mesmo pedido, só que respondido por um dublê e medido no fim. */}
              <div className="teste-chave">
                <button
                  role="switch"
                  aria-checked={modoTeste}
                  className="teste-alternador"
                  disabled={ocupado}
                  onClick={() => {
                    setModoTeste((v) => !v)
                    if (envio.fase === 'erro') setEnvio({ fase: 'pronto' })
                  }}
                  title="Roda uma referência sem você: um dublê responde os cartões e, no fim, mede em vez de pedir o merge"
                >
                  <span className="trilho" aria-hidden="true">
                    <i />
                  </span>
                  Rodada de teste
                </button>
                {modoTeste && <span className="situacao">a atividade nasce marcada TESTE e nunca faz merge</span>}
              </div>
              <div className="entrega">
                {envio.fase === 'pronto' && !modoTeste && pedido.trim() && !ocupada && <span className="situacao">Ctrl+Enter também entrega</span>}
                {envio.fase === 'pronto' && modoTeste && !referencia && !ocupada && <span className="situacao">Escolha uma referência para abrir a rodada</span>}
                {envio.fase === 'enviando' && <span className="situacao">Entregando…</span>}
                {envio.fase === 'entregue' && !caiu && (
                  <span className="situacao" role="status">
                    {envio.onboarding
                      ? 'Entregue. Este projeto ainda não tem a documentação (.IA): a Arquiteta começa pelo onboarding, numa aba própria, e a tela abre nela. O seu pedido espera na fila e começa sozinho quando o onboarding terminar.'
                      : 'Entregue. A Arquiteta está lendo o pedido; quando ela registrar a atividade, a tela abre nela.'}
                  </span>
                )}
                {envio.fase === 'entregue' && (
                  <button
                    className="botao"
                    onClick={() => {
                      setPedido('')
                      setEnvio({ fase: 'pronto' })
                    }}
                  >
                    Escrever outro
                  </button>
                )}
                <button className="botao principal" disabled={!podeEntregar} onClick={() => void entregar()}>
                  {modoTeste ? 'Abrir como teste' : atual && !p.fixo ? `Entregar à Arquiteta · ${sigla(atual.apelido)}` : 'Entregar à Arquiteta'}
                </button>
              </div>
            </div>
            {envio.fase === 'erro' && (
              <p className="recusa" role="alert">
                {envio.mensagem}
              </p>
            )}
            {caiu && <AvisoFalha falhou={caiu} />}
          </>
        )}
      </div>
    </section>
  )
}
