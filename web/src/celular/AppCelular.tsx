// A casca do celular: lê os dados uma vez, entrega às telas, escolhe a tela pelo endereço e põe as quatro abas no pé.
// Quem escolhe entre esta casca e a mesa é o App.tsx, pela largura da tela.

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useAgora, useLista, useProjetos } from '../dados.ts'
import { pede } from '../Ficha.tsx'
import { projeto } from '../formatos.ts'
import { Atividade } from './Atividade.tsx'
import { Conversar } from './Conversas.tsx'
import { Inicio } from './Inicio.tsx'
import { Ler } from './Ler.tsx'
import { type Dados, DadosDaCasca } from './pecas.tsx'
import { Pedir } from './Pedir.tsx'
import { Projeto } from './Projeto.tsx'
import { Elo, type Visao } from './rota.ts'

type Aba = 'decidir' | 'conversar' | 'pedir' | 'ler'

/** Projeto e atividade são caminhos que saem do Decidir: é dele que se volta. */
const ABA_DA_TELA: Record<Exclude<Visao['tela'], 'mesa'>, Aba> = { inicio: 'decidir', projeto: 'decidir', atividade: 'decidir', conversar: 'conversar', pedir: 'pedir', ler: 'ler' }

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

  // `reler` e `relerProjetos` ficam de fora das dependências: trocam a cada render, mas só sobem um contador (função estável na prática).
  const dados = useMemo<Dados>(() => ({ lista, projetos, agora, reler, relerProjetos, erro: erroLista ?? erroProjetos }), [lista, projetos, agora, erroLista, erroProjetos])

  const esperam = lista?.emCurso.filter(pede).length ?? 0
  const aba = visao.tela === 'mesa' ? null : ABA_DA_TELA[visao.tela]
  // O cartão do pedido e a conversa da atividade têm a barra de resposta no pé: ela ocupa o lugar das abas.
  const semAbas = visao.tela === 'atividade' && (visao.parte === 'pedido' || visao.parte === 'conversa')

  const tituloDaAtividade = visao.tela === 'atividade' ? [...(lista?.emCurso ?? []), ...(lista?.backlog ?? [])].find((a) => a.slug === visao.slug)?.titulo : undefined
  useEffect(() => {
    const parte = visao.tela === 'atividade' ? (tituloDaAtividade ?? 'Atividade') : visao.tela === 'projeto' ? projeto(visao.apelido) : visao.tela === 'conversar' ? 'Conversar' : visao.tela === 'pedir' ? 'Pedir' : visao.tela === 'ler' ? 'Ler' : null
    document.title = parte ? `${parte} · Mikoshi` : 'Mikoshi'
  }, [visao.tela, visao.tela === 'atividade' ? visao.slug : null, visao.tela === 'projeto' ? visao.apelido : null, tituloDaAtividade, projetos])

  // A cada troca de tela o foco vai para o título dela: quem usa leitor de tela ouve onde chegou, e o teclado começa de lá.
  // A tela da atividade carrega depois do clique: se o título ainda não existe, espera ele nascer (até 4 s).
  const chave = JSON.stringify(visao)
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
          <Conversar />
        ) : visao.tela === 'ler' ? (
          <Ler />
        ) : visao.tela === 'pedir' ? (
          <Pedir apelido={visao.apelido} />
        ) : visao.tela === 'projeto' ? (
          <Projeto apelido={visao.apelido} />
        ) : visao.tela === 'atividade' ? (
          <Atividade key={visao.slug} slug={visao.slug} parte={visao.parte} doc={visao.doc} />
        ) : (
          <Inicio />
        )}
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
