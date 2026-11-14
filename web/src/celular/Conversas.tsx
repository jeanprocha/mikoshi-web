// As conversas no celular: a principal (a aba Conversar) e a de uma atividade (a parte `#conversa` dela). O chat em si é o de hoje
// (`Conversa` e `ChatsPrincipais`): aqui entram só a barra, a fileira que troca de conversa e o encaixe na altura da tela. O
// que muda no desenho do chat está em conversas.css, sob `.cel`.

import { useEffect, useMemo, useRef } from 'react'
import { cartoesDaAtividade } from '../../../compartilhado/avisos.ts'
import type { Linha } from '../../../compartilhado/linhas.ts'
import { horaIsoDaFase } from '../../../compartilhado/passos.ts'
import { nomeDaPerna, pernasDe } from '../../../compartilhado/pernas.ts'
import { ESTADOS_ATIVOS, type Resumo } from '../../../compartilhado/tipos.ts'
import { ChatsPrincipais } from '../ChatsPrincipais.tsx'
import { Conversa } from '../Conversa.tsx'
import { type DetalheCompleto, useConversa } from '../dados.ts'
import { CartaoDaConversa, type CartaoNaConversa, EVENTO_VER_CARTAO, FaixaDaConversa, type FaixaNaConversa } from '../Frequencia.tsx'
import { projeto, sigla } from '../formatos.ts'
import { corDaLinha, Icone, Sigla, useDados } from './pecas.tsx'
import { Elo, ir, voltar } from './rota.ts'
import './conversas.css'

/**
 * A fileira de conversas: a principal e uma por atividade que anda. A atual leva `aria-current` e é trazida para o meio da
 * fileira (ela rola de lado, e a atividade escolhida não pode ficar escondida atrás da borda). `extra`: a atividade aberta
 * quando ela já saiu das em curso (concluída), para a fileira não perdê-la.
 */
function Trocas({ atual, extra }: { atual: string; extra?: Resumo }) {
  const { lista } = useDados()
  const fileira = useRef<HTMLElement>(null)
  const ativas = (lista?.emCurso ?? []).filter((a) => a.local === 'atividades' && ESTADOS_ATIVOS.includes(a.estado))
  const todas = extra && !ativas.some((a) => a.slug === extra.slug) ? [extra, ...ativas] : ativas

  useEffect(() => {
    // `scrollIntoView` também rolaria a página; só a fileira deve andar, por isso a conta é feita na mão.
    const f = fileira.current
    const a = f?.querySelector<HTMLElement>('[aria-current]')
    if (!f || !a) return
    f.scrollLeft = a.offsetLeft - (f.clientWidth - a.offsetWidth) / 2
  }, [atual, todas.length])

  return (
    <nav className="c-trocas c-miolo" aria-label="Conversas" ref={fileira}>
      <Elo para="/#conversar" className="c-troca" aria-current={atual === 'principal' ? 'page' : undefined}>
        <span className="c-troca__t">Principal</span>
      </Elo>
      {todas.map((a) => (
        <Elo key={a.slug} para={`/a/${a.slug}#conversa`} className="c-troca" aria-current={atual === a.slug ? 'page' : undefined} title={a.titulo}>
          <Sigla apelido={a.apelido} />
          <span className="c-troca__t">{a.titulo}</span>
        </Elo>
      ))}
    </nav>
  )
}

/** A aba Conversar: a conversa principal e a troca entre as conversas. */
export function Conversar() {
  const { agora } = useDados()
  return (
    <div className="c-tela">
      <header className="c-barra c-barra--conversa sem-sigla">
        <strong>Principal</strong>
        <small>uma sessão para todos os projetos</small>
      </header>
      <h1 className="c-so-leitor" tabIndex={-1}>
        Conversa principal
      </h1>
      <Trocas atual="principal" />
      <div className="c-chat">
        <ChatsPrincipais contexto={{ tela: 'home' }} agora={agora} />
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
      <header className={`c-barra c-barra--conversa c-com-volta ${corDaLinha(r.apelido, projetos)}`}>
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
        <span className="c-sigla" role="img" aria-label={`${projeto(r.apelido)}:`}>
          {sigla(r.apelido)}
        </span>
        <strong>{r.titulo}</strong>
        <small>conversa da atividade</small>
      </header>
      <h1 className="c-so-leitor" tabIndex={-1}>
        Conversa da atividade {r.titulo}
      </h1>
      <Trocas atual={slug} extra={r} />
      <div className="c-chat">
        <FaixaDaConversa.Provider value={faixa}>
          <CartaoDaConversa.Provider value={cartaoNaConversa}>
            <Conversa chave={`ca-${slug}`} dados={dados} contexto={null} titulo="Conversa da atividade" descricao="Claude Code na pasta do projeto, com a pasta desta atividade à vista. Nasceu com ela." agora={agora} aoMudar={aoMudar} semCabecalho vazio={{ titulo: 'A conversa desta atividade ainda não começou.', texto: 'Escreva embaixo: a sessão sobe na VPS, na pasta do projeto, lendo a pasta desta atividade. Ela acompanha e explica; quem conduz é a Arquiteta.' }} />
          </CartaoDaConversa.Provider>
        </FaixaDaConversa.Provider>
      </div>
    </div>
  )
}
