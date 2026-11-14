// A casca do celular: lê os dados uma vez, entrega às telas, escolhe a tela pelo endereço e põe as quatro abas no pé.
// Quem escolhe entre esta casca e a mesa é o App.tsx, pela largura da tela.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAgora, useLista, useProjetos } from '../dados.ts'
import { pede } from '../Ficha.tsx'
import { projeto } from '../formatos.ts'
import { Atividade } from './Atividade.tsx'
import { AtividadesDoProjeto } from './AtividadesDoProjeto.tsx'
import { ConfigDoCelular } from './Config.tsx'
import { Conversar } from './Conversas.tsx'
import { BancoDoCelular, TerminalDoCelular } from './Ferramentas.tsx'
import { Inicio } from './Inicio.tsx'
import { Ler } from './Ler.tsx'
import { apelidosDaCasca, type Dados, DadosDaCasca, definirOrdemDasLinhas } from './pecas.tsx'
import { Pedir } from './Pedir.tsx'
import { Projeto } from './Projeto.tsx'
import { ReguaDoCelular } from './Regua.tsx'
import { Elo, type Visao } from './rota.ts'

type Aba = 'decidir' | 'conversar' | 'pedir' | 'ler'

/**
 * Projeto e atividade são caminhos que saem do Decidir: é dele que se volta. Os documentos e o leitor (`#docs`, `#doc=`) são do
 * domínio do Ler. Configuração e Régua não são de aba nenhuma: ficam sem aba acesa (null).
 */
const ABA_DA_TELA: Record<Exclude<Visao['tela'], 'terminal' | 'banco'>, Aba | null> = { inicio: 'decidir', projeto: 'decidir', 'atividades-do-projeto': 'decidir', atividade: 'decidir', config: null, regua: null, conversar: 'conversar', pedir: 'pedir', ler: 'ler' }

const ABAS: { aba: Aba; para: string; nome: string }[] = [
  { aba: 'decidir', para: '/', nome: 'Decidir' },
  { aba: 'conversar', para: '/#conversar', nome: 'Conversar' },
  { aba: 'pedir', para: '/#pedir', nome: 'Pedir' },
  { aba: 'ler', para: '/#ler', nome: 'Ler' }
]

export function AppCelular({ visao }: { visao: Visao }) {
  const { lista, erro: erroLista, reler } = useLista()
  const { projetos, erro: erroProjetos, reler: relerProjetos } = useProjetos()
  const agora = useAgora()
  const raiz = useRef<HTMLDivElement>(null)

  // Antes da primeira pintura: sem isto a tela piscaria com os tokens escuros da mesa.
  useLayoutEffect(() => {
    document.documentElement.dataset.casca = 'celular'
    return () => {
      delete document.documentElement.dataset.casca
    }
  }, [])

  // A ordem das cores das linhas vem da união dos projetos; precisa estar pronta antes de qualquer filho pintar uma sigla.
  definirOrdemDasLinhas(useMemo(() => apelidosDaCasca(lista, projetos), [lista, projetos]))

  // `reler` e `relerProjetos` ficam de fora das dependências: trocam a cada render, mas só sobem um contador (função estável na prática).
  const dados = useMemo<Dados>(() => ({ lista, projetos, agora, reler, relerProjetos, erro: erroLista ?? erroProjetos }), [lista, projetos, agora, erroLista, erroProjetos])

  const esperam = lista?.emCurso.filter(pede).length ?? 0
  const aba = visao.tela === 'terminal' || visao.tela === 'banco' ? null : visao.tela === 'atividade' && visao.parte === 'docs' ? 'ler' : ABA_DA_TELA[visao.tela]
  // O cartão do pedido tem a barra de resposta no pé, e o Terminal e o Banco são telas de trabalho com teclado (o teclado do
  // celular já come metade da tela): nelas as abas saem do lugar. A conversa da atividade é uma metade da tela da atividade e
  // mantém as abas (com a caixa de envio recolhida em repouso e a tela baixa com o teclado aberto, elas não atrapalham).
  const semAbas = visao.tela === 'terminal' || visao.tela === 'banco' || (visao.tela === 'atividade' && visao.parte === 'pedido')

  // O Terminal fica MONTADO depois da primeira abertura, mesmo com outra tela na frente: os shells da VPS vivem no componente, e
  // desmontá-lo ao trocar de tela mataria a sessão (e o que ela estava rodando) a cada ida ao Início.
  const [terminalAberto, setTerminalAberto] = useState(visao.tela === 'terminal')
  useEffect(() => {
    if (visao.tela === 'terminal') setTerminalAberto(true)
  }, [visao.tela])

  const tituloDaAtividade = visao.tela === 'atividade' ? [...(lista?.emCurso ?? []), ...(lista?.backlog ?? [])].find((a) => a.slug === visao.slug)?.titulo : undefined
  useEffect(() => {
    const parte = visao.tela === 'atividade' ? (tituloDaAtividade ?? 'Atividade') : visao.tela === 'projeto' ? projeto(visao.apelido) : visao.tela === 'conversar' ? (visao.apelido ? `Conversar · ${projeto(visao.apelido)}` : 'Conversar') : visao.tela === 'pedir' ? 'Pedir' : visao.tela === 'ler' ? 'Ler' : visao.tela === 'config' ? `Configuração · ${projeto(visao.apelido)}` : visao.tela === 'regua' ? (visao.referencia ? `Régua ${visao.referencia}` : 'Régua') : visao.tela === 'terminal' ? 'Terminal' : visao.tela === 'banco' ? `Banco · ${projeto(visao.apelido)}` : visao.tela === 'atividades-do-projeto' ? `${visao.qual === 'registradas' ? 'Registradas' : 'Concluídas'} · ${projeto(visao.apelido)}` : null
    document.title = parte ? `${parte} · Mikoshi` : 'Mikoshi'
  }, [visao.tela, visao.tela === 'atividade' ? visao.slug : null, visao.tela === 'projeto' || visao.tela === 'config' || visao.tela === 'banco' || visao.tela === 'conversar' || visao.tela === 'atividades-do-projeto' ? visao.apelido : null, visao.tela === 'atividades-do-projeto' ? visao.qual : null, visao.tela === 'regua' ? visao.referencia : null, tituloDaAtividade, projetos])

  // A cada troca de tela o foco vai para o título dela: quem usa leitor de tela ouve onde chegou, e o teclado começa de lá.
  // A tela da atividade carrega depois do clique: se o título ainda não existe, espera ele nascer (até 4 s).
  // Fases e Conversa são a mesma tela: trocar entre elas não leva o foco ao título (ele ficaria longe do botão que a pessoa tocou).
  const chave = JSON.stringify(visao.tela === 'atividade' && visao.parte === 'conversa' ? { ...visao, parte: 'resumo' } : visao)
  const antes = useRef<string | null>(null)
  useEffect(() => {
    if (antes.current === null || antes.current === chave) {
      antes.current = chave
      return
    }
    antes.current = chave
    const focar = () => {
      const h1 = raiz.current?.querySelector('h1')
      if (!h1) return false
      if (h1.getAttribute('tabindex') === null) h1.tabIndex = -1
      h1.focus({ preventScroll: true })
      return true
    }
    if (focar() || !raiz.current) return
    const olho = new MutationObserver(() => focar() && olho.disconnect())
    olho.observe(raiz.current, { childList: true, subtree: true })
    const prazo = setTimeout(() => olho.disconnect(), 4000)
    return () => {
      olho.disconnect()
      clearTimeout(prazo)
    }
  }, [chave])

  return (
    <DadosDaCasca.Provider value={dados}>
      <div className="cel" ref={raiz}>
        {visao.tela === 'conversar' ? (
          <Conversar apelido={visao.apelido} />
        ) : visao.tela === 'ler' ? (
          <Ler />
        ) : visao.tela === 'pedir' ? (
          <Pedir apelido={visao.apelido} />
        ) : visao.tela === 'projeto' ? (
          <Projeto apelido={visao.apelido} />
        ) : visao.tela === 'atividades-do-projeto' ? (
          <AtividadesDoProjeto apelido={visao.apelido} qual={visao.qual} />
        ) : visao.tela === 'atividade' ? (
          <Atividade key={visao.slug} slug={visao.slug} parte={visao.parte} doc={visao.doc} />
        ) : visao.tela === 'config' ? (
          <ConfigDoCelular apelido={visao.apelido} secao={visao.secao} />
        ) : visao.tela === 'regua' ? (
          <ReguaDoCelular referencia={visao.referencia} />
        ) : visao.tela === 'banco' ? (
          <BancoDoCelular apelido={visao.apelido} />
        ) : visao.tela === 'terminal' ? null : (
          <Inicio />
        )}
        {(terminalAberto || visao.tela === 'terminal') && <TerminalDoCelular aberto={visao.tela === 'terminal'} />}
        {!semAbas && (
          <nav className="c-abas" aria-label="Seções">
            {ABAS.map((a) => (
              <Elo key={a.aba} para={a.para} aria-current={a.aba === aba ? 'page' : undefined}>
                {a.nome}
                {a.aba === 'decidir' && esperam > 0 && (
                  <span className="c-conta">
                    {esperam}
                    <span className="c-so-leitor"> esperam você</span>
                  </span>
                )}
              </Elo>
            ))}
          </nav>
        )}
      </div>
    </DadosDaCasca.Provider>
  )
}
