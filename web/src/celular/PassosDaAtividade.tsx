// A aba "Fases" da atividade no celular: o fluxo INTEIRO da atividade (a SPEC, o plano, cada fase do dev, a triagem, a QA, o
// review, o fechamento), em ordem de hora, os que ainda não começaram no fim. É a Linha de passos da mesa vista num painel de
// 375 px, com a mesma fonte de dados (`passosDe`, de compartilhado/passos.ts): a lista só das fases do plano contava "0/2" numa
// atividade que já tinha passado pela SPEC e pelo plano, e não dizia onde ela estava.
//
// Cada passo nasce FECHADO, como na mesa (o que está em curso ganha só a marca e a rolagem). Fechado cabe em três linhas: a
// etapa e o nome, quem trabalha com o estado e os números, e a última ação. Aberto, a fase do dev mostra o resumo do plano, o
// teste e o link do diff; a perna, a última ação inteira e a parcela dos devs. Os subitens ricos da mesa ficam para depois.

import { useEffect, useMemo } from 'react'
import { medidasDasFases } from '../../../compartilhado/linhas.ts'
import type { Linha } from '../../../compartilhado/linhas.ts'
import { etapaDoPasso, type Passo, passosDe, resumoDosPassos } from '../../../compartilhado/passos.ts'
import { detalheDaDispensa } from '../../../compartilhado/dispensa.ts'
import type { Fase } from '../../../compartilhado/tipos.ts'
import { ATOR, dur, usd } from '../formatos.ts'
import { Icone } from './pecas.tsx'
import { ir } from './rota.ts'

/** O teste da fase saiu diferente de 0 e a fase não foi julgada ok. Fase julgada ok com o teste vermelho é a medição de um vermelho que já existia (a mesa também não a pinta de erro). */
const testeFalhou = (p: Passo) => p.numero !== null && p.codigo !== null && p.codigo !== 0 && p.fase?.estado !== 'ok'

/** O estado em palavra: a fase do dev diz se o teste passou; a perna só diz que acabou. */
function estadoEmPalavra(p: Passo): string {
  // O teste vermelho vale também com a fase ainda em curso (a volta seguinte ainda não terminou): é o que a pessoa precisa saber.
  if (testeFalhou(p)) return 'teste falhou'
  if (p.estado === 'curso') return 'em andamento'
  if (p.estado === 'pendente') return 'a fazer'
  // 16/11: a triagem dispensou a fase; ela não rodou (a ponte a grava `ok`, a tela não pode dizer "feito").
  if (p.estado === 'dispensada') return 'dispensada'
  if (p.numero === null) return 'feito'
  return p.codigo === 0 ? 'passou' : 'feito'
}

function PassoDaLista({ p, nota, slug, comDiff, atual, parado }: { p: Passo; nota: string | undefined; slug: string; comDiff: boolean; atual: boolean; parado: boolean }) {
  const falhou = testeFalhou(p) || parado
  const feito = p.estado === 'feito'
  const curso = p.estado === 'curso'
  const etapa = etapaDoPasso(p)
  // Na perna o nome já é quem conduz ("QA", "Techlead", "Arquiteta · plano"): repetir a etapa ou o condutor na linha de baixo só gasta largura.
  const nomeRepete = p.nome.toLowerCase() === etapa.toLowerCase()
  const quemJaDito = p.numero === null && p.nome.toLowerCase().includes(ATOR[p.ator].toLowerCase())
  const caminhoDoDiff = p.numero !== null ? `fases/fase-${p.numero}.diff` : null
  const dispensada = p.estado === 'dispensada'
  const classeDoDisco = falhou ? 'falha' : dispensada ? 'dispensada' : feito ? 'ok' : curso ? 'vai' : ''
  const custo = p.custoUsd !== null && p.custoUsd > 0 ? usd(p.custoUsd) : null
  return (
    <li aria-current={atual ? 'step' : undefined}>
      <details>
        <summary>
          <span className={`c-fases__n c-passo__disco${classeDoDisco ? ` ${classeDoDisco}` : ''}${p.numero === null ? ' c-passo__disco--perna' : ''}`}>
            {falhou ? <Icone nome="x" /> : feito ? <Icone nome="ok" /> : p.numero !== null ? p.numero : null}
          </span>
          <span className="c-passo">
            <span className="c-passo__titulo" title={p.nome}>
              <span className="c-passo__etapa">{etapa}</span>
              {nomeRepete ? '' : ` ${p.nome}`}
            </span>
            <span className={`c-passo__quem${falhou ? ' falha' : ''}`}>
              {quemJaDito ? '' : `${ATOR[p.ator]} · `}
              {estadoEmPalavra(p)}
              {feito && p.ms !== null && (
                <>
                  {' · '}
                  <span className="c-passo__dado">{dur(p.ms)}</span>
                </>
              )}
              {feito && custo && (
                <>
                  {' · '}
                  <span className="c-passo__dado">{custo}</span>
                </>
              )}
              {p.tentativa > 1 && ` · tentativa ${p.tentativa}`}
            </span>
            <span className={`c-passo__ultima${p.estado === 'pendente' ? ' pendente' : ''}`}>{p.ultima}</span>
          </span>
          <Icone nome="abre" />
        </summary>
        <div className="c-fases__corpo">
          {nota && <p>{nota}</p>}
          <p className="c-passo__inteira">{dispensada ? detalheDaDispensa(p.fase) : p.ultima}</p>
          {p.msDosDevs !== undefined && (
            <p className="c-passo__devs">
              dos quais <span className="c-passo__dado">{dur(p.msDosDevs)}</span> dos devs
            </p>
          )}
          {p.numero !== null && p.codigo !== null && (
            <p className={testeFalhou(p) ? 'c-passo__teste falha' : 'c-passo__teste'}>
              {p.codigo === 0 ? 'Teste passou.' : `Teste saiu com código ${p.codigo}${p.fase?.estado === 'ok' ? '; a fase foi julgada ok' : ''}.`}
            </p>
          )}
          {comDiff && caminhoDoDiff && (
            <a
              className="c-seguir"
              href={`/a/${slug}#doc=${caminhoDoDiff}`}
              onClick={(e) => {
                e.preventDefault()
                ir(`/a/${slug}#doc=${caminhoDoDiff}`)
              }}
            >
              Ver o diff
              <Icone nome="segue" />
            </a>
          )}
        </div>
      </details>
    </li>
  )
}

/**
 * O resumo do topo e a lista de passos. `parada` diz que a atividade está parada por erro: o passo em curso é onde ela parou, e o
 * disco dele vira o de erro. `resumoDoPlano` é a frase de cada fase (o que ela entrega), que a mesa também usa.
 */
export function PassosDaAtividade({ slug, linhas, fases, resumoDoPlano, documentos, agora, ativa, parada }: { slug: string; linhas: readonly Linha[]; fases: readonly Fase[]; resumoDoPlano: Record<number, string> | undefined; documentos: ReadonlySet<string>; agora: number; ativa: boolean; parada: boolean }) {
  const medidas = useMemo(() => medidasDasFases(linhas), [linhas])
  // O relógio do passo em curso corre; a lista só se refaz uma vez por segundo, como na mesa.
  const segundo = ativa ? Math.floor(agora / 1000) : 0
  const passos = useMemo(() => passosDe(linhas, fases, medidas, ativa ? agora : null), [linhas, fases, medidas, ativa, segundo]) // eslint-disable-line react-hooks/exhaustive-deps
  const resumo = resumoDosPassos(passos, ativa ? agora : null)
  // O passo em que a atividade está: o último em curso, como na mesa (a perna do techlead abre antes das fases que ela conduz e fica em curso com elas).
  const idDoCurso = resumo.emCurso?.id ?? null

  // Abrir a aba leva o passo em curso à vista, sem passar por baixo da troca que gruda no topo. Só rola se ele estiver fora.
  useEffect(() => {
    if (!idDoCurso) return
    const li = document.querySelector<HTMLElement>('.c-fases > li[aria-current="step"]')
    const caixa = li?.closest<HTMLElement>('.c-rolagem')
    if (!li || !caixa) return
    const troca = caixa.querySelector<HTMLElement>('.c-atv__troca')
    const alvo = li.getBoundingClientRect()
    const area = caixa.getBoundingClientRect()
    const topo = area.top + (troca?.offsetHeight ?? 0)
    if (alvo.top >= topo && alvo.bottom <= area.bottom) return
    li.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [idDoCurso])

  if (passos.length === 0) return <p className="c-sem">Esta atividade ainda não começou. Os passos aparecem quando a Arquiteta começar.</p>

  const frases = resumoDoPlano ?? {}
  return (
    <>
      <p className="c-passos__resumo">
        {resumo.fases > 0 && (
          <>
            <span className="c-passo__dado">{`${resumo.feitas}/${resumo.fases}`}</span> fases
            {resumo.dispensadas > 0 && `, ${resumo.dispensadas} ${resumo.dispensadas === 1 ? 'dispensada' : 'dispensadas'}`}
          </>
        )}
        {resumo.fases === 0 && (
          <>
            <span className="c-passo__dado">{passos.length}</span> {passos.length === 1 ? 'passo' : 'passos'}
          </>
        )}
        {resumo.totalMs !== null && (
          <>
            {' · '}
            <span className="c-passo__dado">{dur(resumo.totalMs)}</span> no total
          </>
        )}
        {resumo.fases > 0 && (
          <>
            {' · devs '}
            <span className="c-passo__dado">{dur(resumo.ms)}</span>
          </>
        )}
      </p>
      <ol className="c-fases">
        {passos.map((p) => (
          <PassoDaLista key={p.id} p={p} nota={p.numero !== null ? frases[p.numero] : undefined} slug={slug} comDiff={p.numero !== null && documentos.has(`fases/fase-${p.numero}.diff`)} atual={p.id === idDoCurso} parado={parada && p.id === idDoCurso} />
        ))}
      </ol>
    </>
  )
}
