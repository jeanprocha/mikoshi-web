// As conversas no celular: a principal (a aba Conversar, geral ou com a etiqueta de um projeto) e a de uma atividade (a parte
// `#conversa` dela). O chat em si é o de hoje (`Conversa` e `ChatsPrincipais`): aqui entram só a barra com o seletor de conversa (e, na principal, o botão dos chats) e
// o encaixe na altura da tela. O que muda no desenho do chat está em conversas.css, sob `.cel`.

import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { cartoesDaAtividade } from '../../../compartilhado/avisos.ts'
import type { Linha } from '../../../compartilhado/linhas.ts'
import { horaIsoDaFase } from '../../../compartilhado/passos.ts'
import { nomeDaPerna, pernasDe } from '../../../compartilhado/pernas.ts'
import { ESTADOS_ATIVOS, type Resumo } from '../../../compartilhado/tipos.ts'
import { ChatsPrincipais } from '../ChatsPrincipais.tsx'
import { Conversa } from '../Conversa.tsx'
import { type DetalheCompleto, useConversa } from '../dados.ts'
import { CartaoDaConversa, type CartaoNaConversa, EVENTO_VER_CARTAO, FaixaDaConversa, type FaixaNaConversa } from '../Frequencia.tsx'
import { projeto } from '../formatos.ts'
import { apelidosDaCasca, corDaLinha, Icone, type No, noTrajeto, Sigla, useDados } from './pecas.tsx'
import { Elo, ir, voltar } from './rota.ts'
import './conversas.css'

/** A atividade com o lugar dela no trajeto, já calculado: o painel ordena e rotula por isso. */
type ItemDeAtividade = { r: Resumo; no: No }

/** As que esperam você primeiro, depois as paradas por erro, depois as outras pela mais recente. */
const pesoDaMarca = (no: No) => (no.marca === 'vez' ? 0 : no.marca === 'erro' ? 1 : 2)
const porUrgencia = (a: ItemDeAtividade, b: ItemDeAtividade) => pesoDaMarca(a.no) - pesoDaMarca(b.no) || Date.parse(b.r.criadaEm) - Date.parse(a.r.criadaEm)

/** As paradas do método em caixa normal: SPEC e QA são siglas e ficam em maiúsculas, então não dá para converter por regra. */
const NOME_DA_PARADA = ['Pedido', 'SPEC', 'Plano', 'Fases', 'QA', 'Merge'] as const
/** "FASE 4/6" é a legenda em caixa-alta do trajeto; na lista lê-se "Fase 4/6". */
const nomeDaParada = (no: No) => (no.rotulo ? no.rotulo.charAt(0) + no.rotulo.slice(1).toLowerCase() : NOME_DA_PARADA[no.pos]!)

/** Uma linha do painel: o elo já é o alvo de toque inteiro. A conversa escolhida só fecha o painel, sem navegar de novo. */
function Opcao({ para, atual, aoEscolher, className, children }: { para: string; atual: boolean; aoEscolher: () => void; className: string; children: ReactNode }) {
  return (
    <Elo
      para={para}
      className={`c-conv ${className}`}
      aria-current={atual ? 'page' : undefined}
      onClick={(e) => {
        if (atual) e.preventDefault()
        aoEscolher()
      }}
    >
      <span className="c-conv__txt">{children}</span>
      {atual && <Icone nome="ok" />}
    </Elo>
  )
}

/**
 * A lista de conversas: a principal, e um grupo por projeto com a conversa dele (a mesma sessão da principal, com a etiqueta do
 * projeto) e, recuadas embaixo, as atividades em curso. Os projetos com atividade andando vêm primeiro: é nelas que a pessoa
 * costuma querer entrar. `extra`: a atividade aberta quando ela já saiu das em curso (concluída), para a lista não perdê-la.
 */
function ListaDeConversas({ atual, extra, aoEscolher }: { atual: string; extra?: Resumo; aoEscolher: () => void }) {
  const { lista, projetos } = useDados()
  const grupos = useMemo(() => {
    const ativas = (lista?.emCurso ?? []).filter((a) => a.local === 'atividades' && ESTADOS_ATIVOS.includes(a.estado))
    const todas = extra && !ativas.some((a) => a.slug === extra.slug) ? [extra, ...ativas] : ativas
    const porProjeto = new Map<string, ItemDeAtividade[]>()
    for (const r of todas) {
      const no = noTrajeto(r, projetos?.find((x) => x.apelido === r.apelido) ?? null)
      porProjeto.set(r.apelido, [...(porProjeto.get(r.apelido) ?? []), { r, no }])
    }
    const apelidos = apelidosDaCasca(lista, projetos)
    // Um projeto que só a atividade aberta conhece (fora da lista de apelidos) ainda precisa de grupo.
    for (const apelido of porProjeto.keys()) if (!apelidos.includes(apelido)) apelidos.push(apelido)
    const ordem = [...apelidos.filter((x) => porProjeto.has(x)), ...apelidos.filter((x) => !porProjeto.has(x))]
    return ordem.map((apelido) => ({ apelido, atividades: (porProjeto.get(apelido) ?? []).sort(porUrgencia) }))
  }, [lista, projetos, extra])

  return (
    <nav aria-label="Conversas">
      <ul className="c-conv-lista">
        <li>
          <Opcao para="/#conversar" atual={atual === 'principal'} aoEscolher={aoEscolher} className="c-conv--principal">
            <strong>Principal</strong>
            <small>geral, todos os projetos</small>
          </Opcao>
        </li>
        {grupos.map((g) => (
          <li key={g.apelido} className={`c-conv-grupo ${corDaLinha(g.apelido, projetos)}`}>
            <Opcao para={`/p/${g.apelido}#conversa`} atual={atual === `p:${g.apelido}`} aoEscolher={aoEscolher} className="c-conv--projeto">
              <span className="c-conv__projeto">
                <Sigla apelido={g.apelido} />
                <strong>{projeto(g.apelido)}</strong>
              </span>
            </Opcao>
            {g.atividades.length > 0 && (
              <ul className="c-conv-atividades">
                {g.atividades.map(({ r, no }) => (
                  <li key={r.slug}>
                    <Opcao para={`/a/${r.slug}#conversa`} atual={atual === r.slug} aoEscolher={aoEscolher} className="c-conv--atividade">
                      <strong className="c-conv__titulo">{r.titulo}</strong>
                      <small>
                        {nomeDaParada(no)}
                        {no.marca === 'vez' && <span className="c-etiqueta c-etiqueta--vez">espera você</span>}
                        {no.marca === 'erro' && <span className="c-etiqueta c-etiqueta--erro">parada por erro</span>}
                      </small>
                    </Opcao>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}

/**
 * O seletor de conversa: o botão que mostra qual conversa está escolhida, na barra preta, e o painel em tela inteira que lista as
 * outras. Com muitas atividades, uma fileira que rola de lado escondia a que se queria e a "Principal"; a lista vertical, com a
 * atual no meio ao abrir, não esconde nada. O painel é um `<dialog>` (foco preso e Esc de graça, como no NovoProjeto).
 * `atual`: "principal", "p:<apelido>" (a principal com a etiqueta do projeto) ou o slug da atividade.
 */
function Seletor({ atual, apelido, titulo, linha, extra }: { atual: string; apelido: string | null; titulo: string; linha: string; extra?: Resumo }) {
  const [aberto, setAberto] = useState(false)
  const botao = useRef<HTMLButtonElement>(null)
  const dialogo = useRef<HTMLDialogElement>(null)
  const corpo = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    const d = dialogo.current
    if (!d) return
    if (!aberto) {
      if (d.open) d.close()
      return
    }
    if (!d.open) d.showModal()
    // Ao abrir, a conversa escolhida aparece no meio da lista e já tem o foco (o `showModal` focaria o X).
    const c = corpo.current
    const a = c?.querySelector<HTMLElement>('[aria-current]')
    if (!c || !a) return
    a.focus({ preventScroll: true })
    c.scrollTop += a.getBoundingClientRect().top - c.getBoundingClientRect().top - (c.clientHeight - a.offsetHeight) / 2
  }, [aberto])

  return (
    <>
      <button ref={botao} type="button" className="c-seletor" aria-haspopup="dialog" aria-expanded={aberto} onClick={() => setAberto(true)}>
        {/* O nome vem do conteúdo (o axe exige que o nome acessível contenha o texto visível): o prefixo só diz o que o botão faz. */}
        <span className="c-so-leitor">Trocar de conversa. Agora: </span>
        {apelido && <Sigla apelido={apelido} />}
        <span className="c-seletor__txt">
          <strong>{titulo}</strong>
          <small>{linha}</small>
        </span>
        <Icone nome="abre" />
      </button>
      <dialog
        ref={dialogo}
        className="c-painel"
        aria-labelledby={id}
        onClose={() => {
          // Esc, X e escolha chegam aqui: o foco volta ao botão de onde a pessoa saiu.
          setAberto(false)
          botao.current?.focus()
        }}
      >
        <header className="c-painel__faixa">
          <h2 id={id}>Conversar com</h2>
          <button type="button" className="c-painel__fecha" aria-label="Fechar" onClick={() => setAberto(false)}>
            <Icone nome="x" />
          </button>
        </header>
        <div className="c-painel__corpo" ref={corpo}>
          {aberto && <ListaDeConversas atual={atual} extra={extra} aoEscolher={() => setAberto(false)} />}
        </div>
      </dialog>
    </>
  )
}

/** A aba Conversar: a conversa principal, geral ou com a etiqueta de um projeto, e o seletor que troca de conversa. */
export function Conversar({ apelido }: { apelido: string | null }) {
  const { agora, projetos } = useDados()
  // O botão "Chats" é do `ChatsPrincipais` (é ele quem sabe dos chats): a barra só lhe cede o lugar, à direita do seletor.
  const [lugarDosChats, setLugarDosChats] = useState<HTMLElement | null>(null)
  return (
    <div className="c-tela">
      <header className={`c-barra c-barra--seletor${apelido ? ` ${corDaLinha(apelido, projetos)}` : ''}`}>
        <Seletor atual={apelido ? `p:${apelido}` : 'principal'} apelido={apelido} titulo={apelido ? projeto(apelido) : 'Principal'} linha={apelido ? 'principal, no projeto' : 'geral, todos os projetos'} />
        <span className="c-chats-lugar" ref={setLugarDosChats} />
      </header>
      <h1 className="c-so-leitor" tabIndex={-1}>
        {apelido ? `Conversa principal no projeto ${projeto(apelido)}` : 'Conversa principal'}
      </h1>
      <div className="c-chat">
        {/* Uma sessão só: trocar de projeto muda a etiqueta que vai com a mensagem (`contexto`), não o chat. */}
        <ChatsPrincipais contexto={apelido ? { tela: 'projeto', apelido } : { tela: 'home' }} agora={agora} celular={{ lugarDoBotao: lugarDosChats }} />
      </div>
    </div>
  )
}

/** A conversa de uma atividade, dentro da tela dela (`#conversa`). A casca esconde as abas do pé: o chat ocupa a tela. */
export function ConversaDaAtividade({ detalhe, linhas, aoMudar }: { detalhe: DetalheCompleto; linhas: readonly Linha[]; aoMudar: () => void }) {
  const { agora, projetos } = useDados()
  const r = detalhe.resumo
  const a = detalhe.atividade
  const slug = r.slug
  const dados = useConversa(`ca-${slug}`)
  const pergunta = detalhe.pergunta

  // "Ver na dock": no celular não há dock (gaveta); o cartão está na parte `#pedido`. Um cartão já respondido não tem tela
  // própria aqui: o clique leva ao pedido da atividade, que diz que nada espera, e o histórico segue na própria conversa.
  useEffect(() => {
    const ver = () => ir(`/a/${slug}#pedido`)
    addEventListener(EVENTO_VER_CARTAO, ver)
    return () => removeEventListener(EVENTO_VER_CARTAO, ver)
  }, [slug])

  // Os mesmos provedores que o Trabalho.tsx monta: o botão do chat que responde o cartão depende do `CartaoDaConversa`.
  const cartoes = useMemo(() => cartoesDaAtividade(linhas), [linhas])
  const cartaoNaConversa = useMemo<CartaoNaConversa>(() => ({ slug, pergunta, teste: !!r.teste, aoResponder: aoMudar, cartoes }), [slug, pergunta, r.teste, aoMudar, cartoes])
  const faixa = useMemo<FaixaNaConversa>(() => {
    if (r.local !== 'atividades' || !ESTADOS_ATIVOS.includes(r.estado)) return null
    const fase = a.fases.find((f) => f.estado === 'em-curso')
    if (fase) {
      // O começo exato da volta em curso é a linha fase-inicio; a fase de ambiente não tem, e o atividade.json guarda só "HH:MM".
      const desde = [...linhas].reverse().find((l) => l.tipo === 'fase-inicio' && l.fase === fase.numero)?.em ?? horaIsoDaFase(null, fase.emCursoDesde, new Date(agora).toISOString())
      if (desde) return { desde, rotulo: `fase ${fase.numero} · ${fase.nome}` }
    }
    const perna = pernasDe(linhas).at(-1)
    return perna?.inicio ? { desde: perna.inicio, rotulo: nomeDaPerna(perna) } : null
  }, [r.local, r.estado, a.fases, linhas, agora])

  return (
    <div className="c-tela">
      <header className={`c-barra c-barra--seletor c-com-volta ${corDaLinha(r.apelido, projetos)}`}>
        <Elo
          para={`/a/${slug}`}
          className="c-voltar"
          aria-label="Voltar para a atividade"
          onClick={(e) => {
            e.preventDefault()
            voltar(`/a/${slug}`)
          }}
        >
          <Icone nome="volta" />
        </Elo>
        <Seletor atual={slug} apelido={r.apelido} titulo={r.titulo} linha="conversa da atividade" extra={r} />
      </header>
      <h1 className="c-so-leitor" tabIndex={-1}>
        Conversa da atividade {r.titulo}
      </h1>
      <div className="c-chat">
        <FaixaDaConversa.Provider value={faixa}>
          <CartaoDaConversa.Provider value={cartaoNaConversa}>
            <Conversa chave={`ca-${slug}`} dados={dados} contexto={null} titulo="Conversa da atividade" descricao="Claude Code na pasta do projeto, com a pasta desta atividade à vista. Nasceu com ela." agora={agora} aoMudar={aoMudar} semCabecalho recolhe vazio={{ titulo: 'A conversa desta atividade ainda não começou.', texto: 'Escreva embaixo: a sessão sobe na VPS, na pasta do projeto, lendo a pasta desta atividade. Ela acompanha e explica; quem conduz é a Arquiteta.' }} />
          </CartaoDaConversa.Provider>
        </FaixaDaConversa.Provider>
      </div>
    </div>
  )
}
