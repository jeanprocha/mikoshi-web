// A tela do projeto: a cabeça (nome e os dois caminhos), o que cai nele (a sessão da Arquiteta, a pergunta solta), o que anda e o
// que pede você (sua vez, em curso), os detalhes que se sabem do projeto e as entradas para o resto (registradas e concluídas,
// configuração, banco, terminal). É a mesma verdade da Visão geral da mesa (web/src/Projeto.tsx), com a cara da Linha. As
// registradas e as concluídas não são listadas aqui: são uma tela própria (AtividadesDoProjeto.tsx).

import { useMemo } from 'react'
import { ESTADOS_ATIVOS, type Resumo } from '../../../compartilhado/tipos.ts'
import { pede } from '../Ficha.tsx'
import { data, projeto as nomeDoProjeto, usd } from '../formatos.ts'
import { Pedido } from '../Pedido.tsx'
import { concluidasDo, registradasDo } from './AtividadesDoProjeto.tsx'
import { Barra, corDaLinha, haCurto, Icone, LinhaDaAtividade, type PedidoAberto, Sigla, useDados, usePedidosAbertos } from './pecas.tsx'
import { Elo } from './rota.ts'
import './projeto.css'

const SEM_RESUMOS: Resumo[] = []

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

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

export function Projeto({ apelido }: { apelido: string }) {
  const { lista, projetos, agora, relerProjetos } = useDados()
  const registrado = projetos?.find((x) => x.apelido === apelido) ?? null

  const doProjeto = useMemo(() => (lista?.emCurso ?? SEM_RESUMOS).filter((a) => a.apelido === apelido), [lista, apelido])
  const pedidos = usePedidosAbertos(doProjeto)
  const suaVez = useMemo(() => doProjeto.filter(pede).sort(porEspera(pedidos)), [doProjeto, pedidos])
  const emCurso = useMemo(() => doProjeto.filter((a) => !pede(a) && ESTADOS_ATIVOS.includes(a.estado)).sort((a, b) => Date.parse(b.criadaEm) - Date.parse(a.criadaEm)), [doProjeto])
  const registradas = useMemo(() => registradasDo(lista, apelido), [lista, apelido])
  const concluidas = useMemo(() => concluidasDo(lista, apelido), [lista, apelido])
  // Em curso e concluídas: a registrada ainda não rodou, então não tem custo.
  const custo = useMemo(() => [...doProjeto, ...concluidas].reduce((soma, r) => soma + r.custo.totalUsd, 0), [doProjeto, concluidas])

  const carregando = lista === null || projetos === null
  const desconhecido = !carregando && !registrado && doProjeto.length === 0 && concluidas.length === 0
  const vazio = !carregando && !desconhecido && doProjeto.length === 0 && concluidas.length === 0

  const falhou = registrado?.falhou ?? null
  const onb = registrado?.onboarding
  const aviso =
    onb && (onb.falta || onb.naFila > 0)
      ? (onb.bloqueio ?? (onb.naFila > 0 ? `${onb.naFila === 1 ? '1 pedido espera' : `${onb.naFila} pedidos esperam`} o onboarding terminar; ele sobe sozinho depois.` : 'Este projeto ainda não tem a documentação (.IA). O primeiro pedido começa pelo onboarding, numa aba própria.'))
      : null

  const ultima = haCurto(registrado?.ultimaEm ?? undefined, agora)
  const criadoEm = registrado?.criadoEm ? data(registrado.criadoEm) : ''
  const temDetalhes = !carregando && !desconhecido && (!!registrado || suaVez.length + emCurso.length + registradas.length + concluidas.length > 0)
  // A entrada das atividades que não andam: cai na lista que tem coisa (as registradas, que ainda pedem uma decisão, primeiro).
  const resumoDasListas = [registradas.length > 0 ? plural(registradas.length, 'registrada', 'registradas') : null, concluidas.length > 0 ? plural(concluidas.length, 'concluída', 'concluídas') : null].filter(Boolean).join(' · ')

  return (
    <div className="c-tela" data-projeto={apelido}>
      <Barra titulo="Projeto" voltarPara="/" />
      <div className={`c-rolagem ${corDaLinha(apelido, projetos)}`}>
        <div className="c-miolo c-cabeca">
          <h1 tabIndex={-1}>
            <Sigla apelido={apelido} como="img" /> {nomeDoProjeto(apelido)}
          </h1>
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
              <b>{falhou.tipo === 'repositorios-invalidos' ? 'A atividade não abriu' : 'A última sessão da Arquiteta neste projeto caiu'}</b>
              {falhou.em ? ` (${new Date(falhou.em).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })})` : ''}
              <p className="c-erro-frase">{falhou.mensagem.split('\n')[0]!.trim()}</p>
              <p>
                {falhou.tipo === 'repositorios-invalidos' ? (
                  <>
                    Corrija a lista na ficha do projeto: <Elo para={`/p/${apelido}/config/integracoes`}>abrir as regras dos repositórios</Elo>.
                  </>
                ) : falhou.login ? (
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

          {temDetalhes && (
            <section className="c-detalhes" aria-labelledby="c-detalhes-titulo">
              <h2 id="c-detalhes-titulo" className="c-titulo-secao">
                Detalhes
              </h2>
              {registrado?.notas && <p className="c-detalhes__notas">{registrado.notas}</p>}
              <dl className="c-fatos-proj">
                {registrado && (
                  <div>
                    <dt>Arquiteta</dt>
                    <dd>{ARQUITETA[registrado.arquiteta]}</dd>
                  </div>
                )}
                {suaVez.length > 0 && (
                  <div>
                    <dt>Esperam você</dt>
                    <dd>
                      <span className="c-vez-ponto" aria-hidden="true" />
                      {suaVez.length}
                    </dd>
                  </div>
                )}
                {emCurso.length > 0 && (
                  <div>
                    <dt>Em curso</dt>
                    <dd>{emCurso.length}</dd>
                  </div>
                )}
                {registradas.length > 0 && (
                  <div>
                    <dt>Registradas</dt>
                    <dd>{registradas.length}</dd>
                  </div>
                )}
                {concluidas.length > 0 && (
                  <div>
                    <dt>Concluídas</dt>
                    <dd>{concluidas.length}</dd>
                  </div>
                )}
                {ultima && (
                  <div>
                    <dt>Última atividade</dt>
                    <dd className="c-fato-mono">{ultima}</dd>
                  </div>
                )}
                {custo > 0 && (
                  <div>
                    <dt>Custo somado</dt>
                    <dd className="c-fato-mono">{usd(custo)}</dd>
                  </div>
                )}
                {criadoEm && (
                  <div>
                    <dt>Criado em</dt>
                    <dd>{criadoEm}</dd>
                  </div>
                )}
                {onb?.falta && (
                  <div>
                    <dt>Documentação (.IA)</dt>
                    <dd>falta</dd>
                  </div>
                )}
                {registrado?.pasta && (
                  <div className="c-fato--largo">
                    <dt>Pasta</dt>
                    <dd className="c-fato-mono">{registrado.pasta}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}

          {registrado && (
            <section className="c-bloco c-bloco--links" aria-label="Ferramentas do projeto">
              {resumoDasListas && (
                <Elo para={`/p/${apelido}#${registradas.length > 0 ? 'registradas' : 'concluidas'}`} className="c-seguir">
                  <span>
                    Registradas e concluídas
                    <small className="c-seguir__resumo">{resumoDasListas}</small>
                  </span>
                  <Icone nome="segue" />
                </Elo>
              )}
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
