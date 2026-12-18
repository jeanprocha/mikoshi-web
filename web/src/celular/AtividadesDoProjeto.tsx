// A lista inteira das atividades registradas e das concluídas de um projeto. Saíram da tela do projeto (que virava uma parede: 46
// registradas e 89 concluídas na REIN) para uma tela com endereço própria, /p/<apelido>#registradas e #concluidas, porque assim o
// voltar do celular leva de uma atividade aberta de volta à lista, e a troca entre as duas listas não empilha histórico.

import { useMemo, useState } from 'react'
import { type Resumo } from '../../../compartilhado/tipos.ts'
import { fraseDoResumoDeFases, ROTULO_ENCERRADA } from '../../../compartilhado/dispensa.ts'
import { AcoesDaRegistrada } from '../AcoesDaRegistrada.tsx'
import { pede } from '../Ficha.tsx'
import { data, projeto as nomeDoProjeto, usd } from '../formatos.ts'
import type { Lista } from '../dados.ts'
import { Barra, Sigla, useDados } from './pecas.tsx'
import { Elo, ir } from './rota.ts'
import './projeto.css'

export type QualLista = 'registradas' | 'concluidas'

const SEM_RESUMOS: Resumo[] = []
/** Acima disto a lista ganha o campo de filtro: com poucas linhas ele só ocuparia lugar. */
const FILTRAR_ACIMA_DE = 12

const maisRecenteDe = (r: Resumo) => Date.parse(r.concluidaEm ?? r.criadaEm) || 0

/** As registradas do projeto (as que ainda não têm pergunta aberta), a mais recente primeiro. */
export function registradasDo(lista: Lista | null, apelido: string): Resumo[] {
  return (lista?.emCurso ?? SEM_RESUMOS).filter((a) => a.apelido === apelido && a.estado === 'registrada' && !pede(a)).sort((a, b) => maisRecenteDe(b) - maisRecenteDe(a))
}

/** As concluídas do projeto, a mais recente primeiro. */
export function concluidasDo(lista: Lista | null, apelido: string): Resumo[] {
  return (lista?.backlog ?? SEM_RESUMOS).filter((a) => a.apelido === apelido).sort((a, b) => maisRecenteDe(b) - maisRecenteDe(a))
}

/** "3/3 fases · 12 nov · US$ 1,55", sem o que não houver. */
function fatosDaConcluida(r: Resumo): string {
  const f: string[] = []
  // 16/11: encerrada pela triagem sem código não é uma entrega: a linha diz isso antes das fases.
  if (r.encerradaSemCodigo) f.push(ROTULO_ENCERRADA)
  if (r.fases.total > 0) f.push(fraseDoResumoDeFases(r.fases))
  const d = data(r.concluidaEm ?? r.criadaEm)
  if (d) f.push(d)
  if (r.custo.totalUsd > 0) f.push(usd(r.custo.totalUsd))
  return f.join(' · ')
}

/** Para o filtro: sem maiúsculas e sem acentos, assim "reuniao" acha "Reunião". */
const simples = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function AtividadesDoProjeto({ apelido, qual }: { apelido: string; qual: QualLista }) {
  const { lista, projetos, reler, relerProjetos } = useDados()
  const registrado = projetos?.find((x) => x.apelido === apelido) ?? null
  // O texto guarda de quem é (projeto e lista): trocar de lista, de projeto ou voltar pelo histórico começa sem filtro, sem efeito.
  const [digitado, setDigitado] = useState({ de: '', texto: '' })

  const registradas = useMemo(() => registradasDo(lista, apelido), [lista, apelido])
  const concluidas = useMemo(() => concluidasDo(lista, apelido), [lista, apelido])

  // Aberta numa lista vazia com a outra cheia, mostra a que tem coisa: a pessoa chegou por um endereço que já não vale.
  const mostrada: QualLista = qual === 'registradas' && registradas.length === 0 && concluidas.length > 0 ? 'concluidas' : qual === 'concluidas' && concluidas.length === 0 && registradas.length > 0 ? 'registradas' : qual
  const itens = mostrada === 'registradas' ? registradas : concluidas
  const comFiltro = itens.length > FILTRAR_ACIMA_DE
  const de = `${apelido}#${mostrada}`
  const filtro = digitado.de === de ? digitado.texto : ''
  const busca = simples(filtro.trim())
  const visiveis = comFiltro && busca ? itens.filter((r) => simples(r.titulo).includes(busca)) : itens

  const abrir = (slug: string) => ir(`/a/${slug}`)
  const mudou = () => {
    reler()
    relerProjetos()
  }

  return (
    <div className="c-tela" data-projeto={apelido}>
      <Barra titulo="Atividades" voltarPara={`/p/${apelido}`} />
      <div className="c-miolo c-cabeca c-atividades-cab">
        <h1 tabIndex={-1}>
          <Sigla apelido={apelido} como="img" /> {nomeDoProjeto(apelido)}
        </h1>
        <nav className="c-troca" aria-label="Qual lista">
          {(['registradas', 'concluidas'] as const).map((q) => {
            const n = q === 'registradas' ? registradas.length : concluidas.length
            return (
              <Elo
                key={q}
                para={`/p/${apelido}#${q}`}
                className={q === mostrada ? 'c-botao c-botao--cheio' : 'c-botao'}
                aria-current={q === mostrada ? 'page' : undefined}
                // Trocar de lista não empilha histórico: o voltar do celular tem de ir ao projeto.
                onClick={(e) => {
                  e.preventDefault()
                  ir(`/p/${apelido}#${q}`, true)
                }}
              >
                {q === 'registradas' ? 'Registradas' : 'Concluídas'} <span className="c-troca__n">{n}</span>
              </Elo>
            )
          })}
        </nav>
      </div>

      <div className="c-rolagem">
        <div className="c-miolo c-lista-fim">
          {lista === null && <p className="c-sem">Carregando as atividades…</p>}
          {lista !== null && itens.length === 0 && <p className="c-sem">{mostrada === 'registradas' ? 'Nenhuma registrada neste projeto.' : 'Nenhuma concluída neste projeto.'}</p>}

          {comFiltro && (
            <input type="search" className="c-filtro" aria-label="Filtrar pelo título" placeholder="Filtrar pelo título" value={filtro} onChange={(e) => setDigitado({ de, texto: e.target.value })} autoComplete="off" />
          )}
          {comFiltro && visiveis.length === 0 && <p className="c-sem">Nenhuma com esse título.</p>}

          {mostrada === 'registradas'
            ? visiveis.map((r) => (
                <div key={r.slug} className="c-registrada">
                  <h3>{r.titulo}</h3>
                  <p className="c-de">ainda sem rodar</p>
                  <AcoesDaRegistrada slug={r.slug} apelido={apelido} titulo={r.titulo} arquiteta={registrado?.arquiteta} paralelo={registrado?.paralelo} aoAbrir={abrir} aoMudar={mudou} />
                </div>
              ))
            : visiveis.map((r) => (
                <Elo key={r.slug} para={`/a/${r.slug}`} className="c-concluida">
                  <strong>{r.titulo}</strong>
                  <small>{fatosDaConcluida(r)}</small>
                </Elo>
              ))}
        </div>
      </div>
    </div>
  )
}
