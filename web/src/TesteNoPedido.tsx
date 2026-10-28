// "Rodada de teste" na tela de nova atividade (G30): em vez de escrever o pedido, o Jean escolhe uma referência. O pedido é o
// `pedido.md` dela, só para ler — a rodada tem de ser comparável com as anteriores, então o texto não se edita. A atividade
// nasce marcada como teste: um dublê responde os cartões no lugar do Jean e, no fim, a plataforma mede em vez de pedir o merge.
//
// Este arquivo só desenha o painel; o estado mora em NovaAtividade.tsx, que é quem entrega o pedido.

import { ateMinimoDe, ETAPAS_ATE, ETAPAS_DESDE, type EtapaAte, type EtapaDesde, etapasCompativeis, type PedidoDeTeste, type Referencia, RITMO_MAXIMO_MS, RITMO_PADRAO_MS, ROTULO_ATE, ROTULO_DESDE } from '../../compartilhado/teste.ts'

/** O que o Jean escolheu no painel. O ritmo fica em texto (segundos) enquanto ele digita. */
export type EscolhaDeTeste = { referencia: string | null; desde: EtapaDesde; ate: EtapaAte; ritmoSegundos: string }

export const ESCOLHA_INICIAL: EscolhaDeTeste = { referencia: null, desde: 'inicio', ate: 'merge', ritmoSegundos: String(RITMO_PADRAO_MS / 1000) }

/** O ritmo em milissegundos, ou `null` se o texto não é um número dentro do que o servidor aceita. */
export function ritmoEmMs(segundos: string): number | null {
  if (!segundos.trim()) return null
  const n = Number(segundos.replace(',', '.'))
  return Number.isFinite(n) && n >= 0 && n <= RITMO_MAXIMO_MS / 1000 ? Math.round(n * 1000) : null
}

/** O `teste` que vai no pedido, ou `null` enquanto falta a referência ou o ritmo não é válido. */
export function pedidoDeTesteDaEscolha(e: EscolhaDeTeste): PedidoDeTeste | null {
  const ritmo = ritmoEmMs(e.ritmoSegundos)
  if (!e.referencia || ritmo === null) return null
  return { referencia: e.referencia, desde: e.desde, ate: e.ate, ritmoDoDubleMs: ritmo }
}

export function TesteNoPedido(p: {
  referencias: Referencia[] | null
  erro: string | null
  escolha: EscolhaDeTeste
  ocupado: boolean
  aoMudar: (e: EscolhaDeTeste) => void
}) {
  const { escolha, referencias } = p
  const ref = referencias?.find((r) => r.id === escolha.referencia) ?? null
  // Só as paradas que cabem depois da partida escolhida: partir da SPEC aprovada e parar na SPEC não faria nada.
  const paradas = ETAPAS_ATE.filter((a) => etapasCompativeis(escolha.desde, a))
  const mudar = (c: Partial<EscolhaDeTeste>) => {
    const nova = { ...escolha, ...c }
    // Trocou a partida e a parada não cabe mais: sobe para a primeira que cabe.
    if (!etapasCompativeis(nova.desde, nova.ate)) nova.ate = ateMinimoDe(nova.desde)
    p.aoMudar(nova)
  }
  const ritmoValido = ritmoEmMs(escolha.ritmoSegundos) !== null

  return (
    <div className="teste-painel" role="group" aria-label="Rodada de teste">
      <p className="teste-nota">
        Um dublê do Jean responde os cartões (aprova, escolhe a recomendada) e, no fim, a plataforma mede a rodada e a guarda na Régua em vez de pedir o merge. <b>Teste nunca faz merge.</b>
      </p>

      <div className="campo-texto">
        <span id="teste-referencia">Referência</span>
        {!referencias ? (
          <p className="nova-aviso">{p.erro ? 'Não consegui ler as referências no servidor.' : 'Carregando as referências…'}</p>
        ) : referencias.length === 0 ? (
          <p className="nova-aviso">Nenhuma referência na pasta das referências (cada uma é uma pasta com o pedido.md).</p>
        ) : (
          <div className="escolha" role="radiogroup" aria-labelledby="teste-referencia">
            {referencias.map((r) => (
              <button key={r.id} role="radio" aria-checked={r.id === escolha.referencia} className="opcao-projeto" disabled={p.ocupado} onClick={() => mudar({ referencia: r.id })}>
                {r.id}
                <small>{r.conferencias === null ? 'sem gabarito' : `${r.conferencias} conferências`}</small>
              </button>
            ))}
          </div>
        )}
      </div>

      <label className="campo-texto">
        <span>O pedido da referência (somente leitura)</span>
        <textarea className="comentario pedido-novo" value={ref?.pedido ?? ''} readOnly placeholder="Escolha uma referência: o texto dela aparece aqui." />
      </label>

      <div className="teste-campos">
        <label className="campo-texto">
          <span>Parte de</span>
          <select className="teste-select" value={escolha.desde} disabled={p.ocupado} onChange={(e) => mudar({ desde: e.target.value as EtapaDesde })}>
            {ETAPAS_DESDE.map((d) => (
              <option key={d} value={d}>
                {ROTULO_DESDE[d]}
              </option>
            ))}
          </select>
        </label>
        <label className="campo-texto">
          <span>Para em</span>
          <select className="teste-select" value={escolha.ate} disabled={p.ocupado} onChange={(e) => mudar({ ate: e.target.value as EtapaAte })}>
            {paradas.map((a) => (
              <option key={a} value={a}>
                {ROTULO_ATE[a]}
              </option>
            ))}
          </select>
        </label>
        <label className="campo-texto">
          <span>Ritmo do dublê (s por cartão)</span>
          <input className="teste-select" type="number" inputMode="decimal" min={0} max={RITMO_MAXIMO_MS / 1000} step={1} value={escolha.ritmoSegundos} disabled={p.ocupado} aria-invalid={!ritmoValido || undefined} onChange={(e) => mudar({ ritmoSegundos: e.target.value })} />
        </label>
      </div>

      {escolha.desde !== 'inicio' && (
        <p className="teste-aviso" role="status">
          A web não restaura etapas: elas se restauram pela CLI, <code>npm run teste -- etapa</code>. Partir de {ROTULO_DESDE[escolha.desde]} só faz sentido com a atividade já restaurada por ela.
        </p>
      )}
      {!ritmoValido && (
        <p className="teste-aviso" role="alert">
          O ritmo vai de 0 a {RITMO_MAXIMO_MS / 1000} segundos.
        </p>
      )}
    </div>
  )
}
