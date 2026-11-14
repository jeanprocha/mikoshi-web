// A tela do projeto: a cabeça (nome, notas, os dois caminhos), o que cai nele (a sessão da Arquiteta, a pergunta solta) e as
// listas pela ordem de quem precisa de você: sua vez, em curso, registradas, concluídas. É a mesma verdade da Visão geral da
// mesa (web/src/Projeto.tsx), com a cara da Linha.

import { useMemo, useState } from 'react'
import { ESTADOS_ATIVOS, type Resumo } from '../../../compartilhado/tipos.ts'
import { AcoesDaRegistrada } from '../AcoesDaRegistrada.tsx'
import { pede } from '../Ficha.tsx'
import { data, projeto as nomeDoProjeto, usd } from '../formatos.ts'
import { Pedido } from '../Pedido.tsx'
import { Barra, corDaLinha, Icone, LinhaDaAtividade, type PedidoAberto, Sigla, useDados, usePedidosAbertos } from './pecas.tsx'
import { Elo, ir } from './rota.ts'
import './projeto.css'

const SEM_RESUMOS: Resumo[] = []
/** Quantas concluídas saem antes do botão "Mostrar as outras": na REIN eram 89, e a lista virava uma parede (30/10, mesa). */
const MOSTRAR = 12
/** Registradas: um projeto real tem 46, cada uma com dois botões (~9.000 px). A tela mostra as 5 mais recentes. */
const MOSTRAR_REGISTRADAS = 5

const ARQUITETA = { livre: 'livre', trabalhando: 'trabalhando', 'espera-voce': 'espera você' } as const

/** A espera mais antiga primeiro (quem pediu há mais tempo está parado há mais tempo). Sem hora conhecida, no fim. */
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

/** "3/3 fases · 12 nov · US$ 1,55", sem o que não houver. */
function fatosDaConcluida(r: Resumo): string {
  const f: string[] = []
  if (r.fases.total > 0) f.push(`${r.fases.ok}/${r.fases.total} fases`)
  const d = data(r.concluidaEm ?? r.criadaEm)
  if (d) f.push(d)
  if (r.custo.totalUsd > 0) f.push(usd(r.custo.totalUsd))
  return f.join(' · ')
}

export function Projeto({ apelido }: { apelido: string }) {
  const { lista, projetos, reler, relerProjetos } = useDados()
  const [todas, setTodas] = useState(false)
  // Guardado com o apelido: trocar de projeto recolhe de novo sem efeito nem chave.
  const [todasRegistradas, setTodasRegistradas] = useState<string | null>(null)
  const registrado = projetos?.find((x) => x.apelido === apelido) ?? null

  const doProjeto = useMemo(() => (lista?.emCurso ?? SEM_RESUMOS).filter((a) => a.apelido === apelido), [lista, apelido])
  const pedidos = usePedidosAbertos(doProjeto)
  const suaVez = useMemo(() => doProjeto.filter(pede).sort(porEspera(pedidos)), [doProjeto, pedidos])
  const emCurso = useMemo(() => doProjeto.filter((a) => !pede(a) && ESTADOS_ATIVOS.includes(a.estado)).sort((a, b) => Date.parse(b.criadaEm) - Date.parse(a.criadaEm)), [doProjeto])
  const registradas = useMemo(() => doProjeto.filter((a) => a.estado === 'registrada' && !pede(a)).sort((a, b) => Date.parse(b.criadaEm) - Date.parse(a.criadaEm)), [doProjeto])
  const concluidas = useMemo(() => (lista?.backlog ?? SEM_RESUMOS).filter((a) => a.apelido === apelido), [lista, apelido])

  const carregando = lista === null || projetos === null
  const desconhecido = !carregando && !registrado && doProjeto.length === 0 && concluidas.length === 0
  const vazio = !carregando && !desconhecido && doProjeto.length === 0 && concluidas.length === 0
  const visiveis = todas ? concluidas : concluidas.slice(0, MOSTRAR)
  const escondidas = concluidas.length - visiveis.length
  const abertasRegistradas = todasRegistradas === apelido
  const registradasVisiveis = abertasRegistradas ? registradas : registradas.slice(0, MOSTRAR_REGISTRADAS)
  const registradasEscondidas = registradas.length - registradasVisiveis.length

  const abrir = (slug: string) => ir(`/a/${slug}`)
  const mudou = () => {
    reler()
    relerProjetos()
  }

  const falhou = registrado?.falhou ?? null
  const onb = registrado?.onboarding
  const aviso =
    onb && (onb.falta || onb.naFila > 0)
      ? (onb.bloqueio ?? (onb.naFila > 0 ? `${onb.naFila === 1 ? '1 pedido espera' : `${onb.naFila} pedidos esperam`} o onboarding terminar; ele sobe sozinho depois.` : 'Este projeto ainda não tem a documentação (.IA). O primeiro pedido começa pelo onboarding, numa aba própria.'))
      : null

  return (
    <div className="c-tela" data-projeto={apelido}>
      <Barra titulo="Projeto" voltarPara="/" lateral={registrado ? `Arquiteta: ${ARQUITETA[registrado.arquiteta]}` : undefined} />
      <div className={`c-rolagem ${corDaLinha(apelido, projetos)}`}>
        <div className="c-miolo c-cabeca">
          <h1 tabIndex={-1}>
            <Sigla apelido={apelido} como="img" /> {nomeDoProjeto(apelido)}
          </h1>
          {registrado?.notas && <p className="c-estado-frase">{registrado.notas}</p>}
          {!desconhecido && (
            <div className="c-botoes">
              <Elo para={`/p/${apelido}/nova`} className="c-botao c-botao--cheio">
                Pedir neste projeto
              </Elo>
              <Elo para={`/p/${apelido}#conversa`} className="c-botao">
                Conversar
              </Elo>
            </div>
          )}
        </div>

        {falhou && (
          <div className="c-miolo">
            <div className="c-aviso c-projeto-aviso" role="alert">
              <b>A última sessão da Arquiteta neste projeto caiu</b>
              {falhou.em ? ` (${new Date(falhou.em).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })})` : ''}
              <p className="c-erro-frase">{falhou.mensagem.split('\n')[0]!.trim()}</p>
              <p>
                {falhou.login ? (
                  <>
                    O login do Claude Code na VPS expirou, e nenhuma sessão da Arquiteta roda até você entrar de novo. No seu terminal, rode <code>ssh -t mikoshi claude</code>, digite <code>/login</code> e siga o endereço que ele mostrar. Depois, entregue o pedido de novo.
                  </>
                ) : (
                  'Nada foi feito nesta sessão. Veja o erro acima e entregue o pedido de novo quando der.'
                )}
              </p>
            </div>
          </div>
        )}

        {registrado?.perguntaSolta && (
          <div className="c-miolo c-pergunta-solta">
            <p>A Arquiteta perguntou antes de abrir a atividade:</p>
            <Pedido key={registrado.perguntaSolta.id} slug={apelido} pergunta={registrado.perguntaSolta} caminho={`/api/projetos/${apelido}/responder`} aoResponder={relerProjetos} />
          </div>
        )}

        {aviso && (
          <div className="c-miolo">
            <p className="c-aviso c-projeto-aviso" role="status">
              {aviso}
            </p>
          </div>
        )}

        <div className="c-miolo c-lista-fim">
          {carregando && <p className="c-sem">Carregando as atividades…</p>}
          {desconhecido && <p className="c-sem">Não achei este projeto.</p>}
          {vazio && <p className="c-sem">Nenhuma atividade neste projeto ainda. A primeira começa pelo Pedir.</p>}

          {suaVez.length > 0 && (
            <>
              <h2 className="c-titulo-secao">
                Sua vez <span>{suaVez.length}</span>
              </h2>
              {suaVez.map((r) => (
                <LinhaDaAtividade key={r.slug} resumo={r} pedido={pedidos.get(r.slug)} />
              ))}
            </>
          )}

          {emCurso.length > 0 && (
            <>
              <h2 className="c-titulo-secao">
                Em curso <span>{emCurso.length}</span>
              </h2>
              {emCurso.map((r) => (
                <LinhaDaAtividade key={r.slug} resumo={r} />
              ))}
            </>
          )}

          {registradas.length > 0 && (
            <>
              <h2 className="c-titulo-secao">
                Registradas <span>{registradas.length}</span>
              </h2>
              {registradasVisiveis.map((r) => (
                <div key={r.slug} className="c-registrada">
                  <h3>{r.titulo}</h3>
                  <p className="c-de">ainda sem rodar</p>
                  <AcoesDaRegistrada slug={r.slug} apelido={apelido} titulo={r.titulo} arquiteta={registrado?.arquiteta} aoAbrir={abrir} aoMudar={mudou} />
                </div>
              ))}
              {registradasEscondidas > 0 && (
                <button type="button" className="c-botao c-botao--larga c-mais" onClick={() => setTodasRegistradas(apelido)}>
                  Mostrar as outras {registradasEscondidas}
                </button>
              )}
              {abertasRegistradas && registradas.length > MOSTRAR_REGISTRADAS && (
                <button type="button" className="c-botao c-botao--larga c-mais" onClick={() => setTodasRegistradas(null)}>
                  Mostrar só as {MOSTRAR_REGISTRADAS} primeiras
                </button>
              )}
            </>
          )}

          {concluidas.length > 0 && (
            <>
              <h2 className="c-titulo-secao">
                Concluídas <span>{concluidas.length}</span>
              </h2>
              {visiveis.map((r) => (
                <Elo key={r.slug} para={`/a/${r.slug}`} className="c-concluida">
                  <strong>{r.titulo}</strong>
                  <small>{fatosDaConcluida(r)}</small>
                </Elo>
              ))}
              {escondidas > 0 && (
                <button type="button" className="c-botao c-botao--larga c-mais" onClick={() => setTodas(true)}>
                  Mostrar as outras {escondidas}
                </button>
              )}
              {todas && concluidas.length > MOSTRAR && (
                <button type="button" className="c-botao c-botao--larga c-mais" onClick={() => setTodas(false)}>
                  Mostrar só as {MOSTRAR} primeiras
                </button>
              )}
            </>
          )}

          {registrado && (
            <section className="c-bloco c-bloco--links" aria-label="Ferramentas do projeto">
              <Elo para={`/p/${apelido}/config`} className="c-seguir">
                <span>Configuração{onb?.falta ? ' · falta a .IA' : ''}</span>
                <Icone nome="segue" />
              </Elo>
              <Elo para={`/p/${apelido}#banco`} className="c-seguir">
                Banco do projeto
                <Icone nome="segue" />
              </Elo>
              <Elo para="/#terminal" className="c-seguir">
                Terminal na VPS
                <Icone nome="segue" />
              </Elo>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
