// A tela "Decidir": o que espera você primeiro, depois o que anda, depois os projetos. Uma pessoa, uma mão, um ou dois
// minutos: a primeira atividade que pede já vem aberta, com o botão que leva ao pedido; responder é no cartão, na tela dele.

import { Fragment, type ReactNode, useMemo, useRef, useState } from 'react'
import { ESTADOS_ATIVOS, type Resumo } from '../../../compartilhado/tipos.ts'
import { fraseDoResumoDeFases, ROTULO_ENCERRADA } from '../../../compartilhado/dispensa.ts'
import { pede } from '../Ficha.tsx'
import { plural, projeto, usd } from '../formatos.ts'
import { NovoProjeto } from '../NovoProjeto.tsx'
import { apelidosDaCasca, corDaLinha, haCurto, Icone, LinhaDaAtividade, noTrajeto, type PedidoAberto, rotuloCurtoDoPedido, Sigla, Trajeto, useDados, usePedidosAbertos } from './pecas.tsx'
import { Elo, ir } from './rota.ts'

const SEM_RESUMOS: Resumo[] = []

/** A espera mais antiga primeiro: quem pediu há mais tempo é quem está parado há mais tempo. Sem hora conhecida, no fim. */
function porEspera(pedidos: Map<string, PedidoAberto>) {
  const quando = (r: Resumo) => {
    const t = Date.parse(pedidos.get(r.slug)?.em ?? '')
    return Number.isFinite(t) ? t : Infinity
  }
  return (a: Resumo, b: Resumo) => {
    const x = quando(a)
    const y = quando(b)
    return x === y ? 0 : x < y ? -1 : 1
  }
}

/** `3 fases · 2 critérios · US$ 1,55`, sem o que for zero. */
function fatosDe(r: Resumo): string {
  const f: string[] = []
  if (r.encerradaSemCodigo) f.push(ROTULO_ENCERRADA)
  if (r.fases.total > 0) f.push(fraseDoResumoDeFases(r.fases))
  if (r.criterios > 0) f.push(plural(r.criterios, 'critério', 'critérios'))
  if (r.custo.totalUsd > 0) f.push(`${r.custo.aoVivo ? '≈ ' : ''}${usd(r.custo.totalUsd)}`)
  return f.join(' · ')
}

export function Inicio() {
  const { lista, projetos, erro, reler, relerProjetos } = useDados()
  // O diálogo de novo projeto é o da mesa (só o nome); a casca só o abre e leva a pessoa à Configuração do projeto criado.
  const [criando, setCriando] = useState(false)
  const emCurso = lista?.emCurso ?? SEM_RESUMOS
  const pedidos = usePedidosAbertos(emCurso)
  const secaoEmCurso = useRef<HTMLHeadingElement>(null)

  const suaVez = useMemo(() => emCurso.filter(pede).sort(porEspera(pedidos)), [emCurso, pedidos])
  const andando = useMemo(() => emCurso.filter((a) => !pede(a) && ESTADOS_ATIVOS.includes(a.estado)).sort((a, b) => Date.parse(b.criadaEm) - Date.parse(a.criadaEm)), [emCurso])
  const emErro = useMemo(() => andando.filter((a) => noTrajeto(a, projetos?.find((p) => p.apelido === a.apelido)).marca === 'erro').length, [andando, projetos])

  // Os projetos são a união da mesa (Baia.tsx): os registrados e os apelidos que só aparecem nas atividades. O que não é registrado
  // não tem estado da Arquiteta nem data da última atividade da sessão: entra só pelas contagens, e a data vem da atividade mais recente.
  const ordenados = useMemo(() => {
    const todas = [...emCurso, ...(lista?.backlog ?? SEM_RESUMOS)]
    const linhas = apelidosDaCasca(lista, projetos).map((apelido) => {
      const registrado = projetos?.find((p) => p.apelido === apelido) ?? null
      const dele = todas.filter((a) => a.apelido === apelido)
      const ultima = Math.max(0, ...dele.map((a) => Date.parse(a.criadaEm) || 0))
      const espera = registrado ? registrado.arquiteta === 'espera-voce' : dele.some(pede)
      const trabalha = registrado?.arquiteta === 'trabalhando'
      return { apelido, registrado, ordem: espera ? 0 : trabalha ? 1 : 2, ultima: registrado?.ultimaEm ? Date.parse(registrado.ultimaEm) || ultima : ultima }
    })
    // Quem pede você primeiro, depois quem trabalha, depois o resto; dentro de cada grupo, o mais recente antes (a mesma ordem da mesa).
    return linhas.sort((a, b) => a.ordem - b.ordem || b.ultima - a.ultima)
  }, [lista, projetos, emCurso])

  const carregando = lista === null && erro === null
  const semConexao = lista === null && erro !== null
  const [primeira, ...outras] = suaVez

  const irParaEmCurso = () => {
    const reduzido = matchMedia('(prefers-reduced-motion: reduce)').matches
    secaoEmCurso.current?.scrollIntoView({ behavior: reduzido ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <section className="c-tela c-decidir" aria-label="Decidir">
      <header className="c-faixa c-miolo">
        <div className="c-faixa__topo">
          MIKOSHI <span className={erro !== null ? 'c-aovivo c-aovivo--fora' : 'c-aovivo'}>{erro !== null ? 'sem conexão' : 'ao vivo'}</span>
        </div>
        <h1 tabIndex={-1}>
          {carregando ? (
            'Carregando…'
          ) : semConexao ? (
            'Sem conexão'
          ) : suaVez.length === 0 ? (
            'Nada espera você'
          ) : (
            <>
              <b>{suaVez.length}</b> {suaVez.length === 1 ? 'espera' : 'esperam'} você
            </>
          )}
        </h1>
        {lista !== null &&
          (andando.length > 0 ? (
            <button className="c-faixa__estado" type="button" onClick={irParaEmCurso}>
              <span>
                <b>{andando.length}</b> em curso
              </span>
              {emErro > 0 && (
                <>
                  <span className="c-ponto" aria-hidden="true" />
                  <span>
                    <b>{emErro}</b> {emErro === 1 ? 'parada' : 'paradas'} por erro
                  </span>
                </>
              )}
              <Icone nome="abre" />
            </button>
          ) : (
            <div className="c-faixa__estado c-faixa__estado--fixo">
              <span>Nada em curso</span>
            </div>
          ))}
      </header>

      <div className="c-rolagem">
        {semConexao && (
          <div className="c-miolo c-vazio">
            <h2>Não consegui falar com a Mikoshi.</h2>
            <p>O servidor não respondeu ({erro}). Tento de novo a cada poucos segundos; a lista aparece sozinha quando ele voltar.</p>
          </div>
        )}
        {lista !== null && erro !== null && (
          <div className="c-miolo">
            <p className="c-aviso" role="status">
              A conexão falhou agora. O que está na tela pode estar desatualizado.
            </p>
          </div>
        )}

        {primeira && (
          <div className="c-miolo">
            <section aria-label="Sua vez">
              <PedidoEmDestaque resumo={primeira} pedido={pedidos.get(primeira.slug)} />
              {outras.map((r) => (
                <LinhaDaAtividade key={r.slug} resumo={r} comProjeto pedido={pedidos.get(r.slug)} />
              ))}
            </section>
          </div>
        )}

        {lista !== null && suaVez.length === 0 && andando.length === 0 && (
          <div className="c-miolo c-vazio">
            <h2>Nada em andamento agora.</h2>
            <p>Quando você pedir uma atividade, ela aparece aqui. A aba Pedir começa uma.</p>
          </div>
        )}

        {andando.length > 0 && (
          <div className="c-miolo">
            <h2 className="c-titulo-secao" ref={secaoEmCurso}>
              Em curso <span>{andando.length}</span>
            </h2>
            {andando.map((r) => (
              <LinhaDaAtividade key={r.slug} resumo={r} comProjeto />
            ))}
          </div>
        )}

        <div className="c-miolo c-lista-fim">
          <h2 className="c-titulo-secao">Projetos</h2>
          {projetos !== null && lista !== null && ordenados.length === 0 && <p className="c-sem">Nenhum projeto registrado ainda.</p>}
          {ordenados.map((x) => {
            const dele = emCurso.filter((a) => a.apelido === x.apelido)
            // Três contas separadas, as mesmas da faixa e da tela do projeto: quem espera você, quem anda (estado ativo, sem pedido)
            // e quem só está registrada (ainda sem rodar). Somar tudo como "em curso" dizia "46 em curso" sob uma faixa "Nada em curso".
            const vez = lista ? dele.filter(pede).length : 0
            const curso = lista ? dele.filter((a) => !pede(a) && ESTADOS_ATIVOS.includes(a.estado)).length : (x.registrado?.emCurso ?? 0)
            const registradas = lista ? dele.filter((a) => !pede(a) && a.estado === 'registrada').length : 0
            const partes: ReactNode[] = []
            if (vez > 0)
              partes.push(
                <b key="vez">
                  <span className="c-vez-ponto" aria-hidden="true" />
                  {vez === 1 ? '1 espera você' : `${vez} esperam você`}
                </b>,
              )
            if (curso > 0) partes.push(`${curso} em curso`)
            if (registradas > 0) partes.push(plural(registradas, 'registrada', 'registradas'))
            return (
              <Elo key={x.apelido} para={`/p/${x.apelido}`} className={`c-proj ${corDaLinha(x.apelido, projetos)}`}>
                <Sigla apelido={x.apelido} />
                <span>
                  <strong>{projeto(x.apelido)}</strong>
                  <small>
                    {partes.length === 0
                      ? 'nada em curso'
                      : partes.map((t, i) => (
                          <Fragment key={i}>
                            {i > 0 && ' · '}
                            {t}
                          </Fragment>
                        ))}
                  </small>
                </span>
                <Icone nome="segue" />
              </Elo>
            )
          })}
          <section className="c-bloco c-bloco--links" aria-label="Ferramentas">
            <button type="button" className="c-seguir" onClick={() => setCriando(true)}>
              Novo projeto
              <Icone nome="segue" />
            </button>
            <Elo para="/regua" className="c-seguir">
              Régua: rodadas de teste
              <Icone nome="segue" />
            </Elo>
            <Elo para="/#terminal" className="c-seguir">
              Terminal na VPS
              <Icone nome="segue" />
            </Elo>
          </section>
        </div>
      </div>
      <NovoProjeto
        aberto={criando}
        aoFechar={() => setCriando(false)}
        aoCriado={(apelido) => {
          setCriando(false)
          relerProjetos()
          reler()
          ir(`/p/${apelido}/config`)
        }}
      />
    </section>
  )
}

/** A atividade que pede você, aberta: o pedido em uma linha, onde ela está no trajeto e o botão que leva ao cartão. */
function PedidoEmDestaque({ resumo: r, pedido }: { resumo: Resumo; pedido: PedidoAberto | undefined }) {
  const { projetos, agora } = useDados()
  const no = noTrajeto(r, projetos?.find((p) => p.apelido === r.apelido))
  const rotulo = pedido?.rotulo ?? rotuloCurtoDoPedido({ tipo: r.perguntaAberta?.tipo ?? '' })
  const fatos = fatosDe(r)
  return (
    <article className={`c-parada ${corDaLinha(r.apelido, projetos)}`}>
      <div className="c-parada__cab">
        <Sigla apelido={r.apelido} />
        <span>{projeto(r.apelido)}</span>
        <span className="c-ha">{haCurto(pedido?.em, agora)}</span>
      </div>
      <h2>{r.titulo}</h2>
      <p className="c-parada__pede">
        <span className="c-etiqueta c-etiqueta--vez">{rotulo}</span>
        {pedido?.frase && <span className="c-parada__frase">{pedido.frase}</span>}
      </p>
      <Trajeto no={no} />
      {fatos && <p className="c-fatos">{fatos}</p>}
      <Elo para={`/a/${r.slug}#conversa`} className="c-botao c-botao--cheio c-botao--larga">
        Decidir
      </Elo>
    </article>
  )
}
