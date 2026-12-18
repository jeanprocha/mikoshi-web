// A tela Pedir: escolher o projeto, escrever o que a Arquiteta deve fazer e entregar. A regra para poder entregar é a da mesa
// (web/src/NovaAtividade.tsx): projeto escolhido, texto, Arquiteta do projeto livre e nenhum envio em andamento. A rodada de
// teste não existe no celular.

import { type FormEvent, useEffect, useRef, useState } from 'react'
import { frasesDoTeto, vagaDoProjeto } from '../../../compartilhado/paralelo.ts'
import { abrirAtividade } from '../dados.ts'
import { projeto as nomeDoProjeto } from '../formatos.ts'
import { Barra, corDaLinha, Sigla, useDados } from './pecas.tsx'
import { Elo, ir } from './rota.ts'
import './projeto.css'

const LIMITE = 20_000
// A mesma chave da mesa: o projeto lembrado vale para as duas telas.
const CHAVE_ULTIMO = 'mikoshi-web:ultimo-projeto'
const CHAVE_RASCUNHO = 'mikoshi-web:rascunho-pedir'

function lembrado(): string | null {
  try {
    return localStorage.getItem(CHAVE_ULTIMO)
  } catch {
    return null
  }
}
function lembrar(apelido: string) {
  try {
    localStorage.setItem(CHAVE_ULTIMO, apelido)
  } catch {
    /* sem armazenamento: só não lembra */
  }
}

// O rascunho vive na sessão da aba do navegador: trocar de aba do pé desmonta esta tela, e o texto não pode ir junto.
function rascunhoSalvo(): string {
  try {
    return sessionStorage.getItem(CHAVE_RASCUNHO) ?? ''
  } catch {
    return ''
  }
}
function guardarRascunho(texto: string) {
  try {
    if (texto) sessionStorage.setItem(CHAVE_RASCUNHO, texto)
    else sessionStorage.removeItem(CHAVE_RASCUNHO)
  } catch {
    /* sem armazenamento: o rascunho só vale enquanto a tela estiver aberta */
  }
}

type Envio = { fase: 'pronto' } | { fase: 'enviando' } | { fase: 'erro'; mensagem: string } | { fase: 'entregue'; apelido: string; onboarding: boolean }

export function Pedir({ apelido }: { apelido: string | null }) {
  const { lista, projetos, erro, reler, relerProjetos } = useDados()
  const [escolhido, setEscolhido] = useState<string | null>(apelido)
  const [texto, setTexto] = useState(rascunhoSalvo)
  const [envio, setEnvio] = useState<Envio>({ fase: 'pronto' })
  const entregueRef = useRef<HTMLHeadingElement>(null)

  // O endereço /p/<apelido>/nova manda no projeto; a troca do endereço (outro projeto, mesma tela) o acompanha.
  useEffect(() => {
    if (apelido) setEscolhido(apelido)
  }, [apelido])

  // Sem projeto no endereço: o último usado, senão o primeiro com a Arquiteta livre.
  useEffect(() => {
    if (escolhido || !projetos?.length) return
    const ultimo = lembrado()
    setEscolhido((projetos.find((x) => x.apelido === ultimo) ?? projetos.find((x) => !vagaDoProjeto(x).ocupada) ?? projetos[0]!).apelido)
  }, [projetos, escolhido])

  useEffect(() => {
    if (envio.fase === 'entregue') entregueRef.current?.focus({ preventScroll: true })
  }, [envio.fase])

  const atual = projetos?.find((x) => x.apelido === escolhido) ?? null
  // Com `paralelo` (projeto com executor) só o teto trava; sem ele, a Arquiteta única do projeto precisa estar livre.
  const vaga = vagaDoProjeto(atual)
  const ocupada = vaga.ocupada
  const enviando = envio.fase === 'enviando'
  const podeEntregar = atual !== null && !ocupada && !enviando && texto.trim() !== ''
  const perguntaAberta = atual?.arquiteta === 'espera-voce' ? lista?.emCurso.find((a) => a.apelido === atual.apelido && a.perguntaAberta) : undefined

  function mudarTexto(v: string) {
    setTexto(v)
    guardarRascunho(v)
    if (envio.fase === 'erro') setEnvio({ fase: 'pronto' })
  }

  function escolher(a: string) {
    setEscolhido(a)
    if (envio.fase === 'erro') setEnvio({ fase: 'pronto' })
  }

  async function entregar(e?: FormEvent) {
    e?.preventDefault()
    if (!atual || !podeEntregar) return
    setEnvio({ fase: 'enviando' })
    const r = await abrirAtividade(atual.apelido, texto)
    // A recusa deixa o texto onde está: quem escreveu não perde o pedido.
    if (!r.ok) return setEnvio({ fase: 'erro', mensagem: r.mensagem })
    lembrar(atual.apelido)
    guardarRascunho('')
    reler()
    relerProjetos()
    // A atividade já nasceu no servidor (estado "recebida"): vai para ela sem esperar a Arquiteta registrar.
    if (r.slug) return ir(`/a/${r.slug}`)
    setTexto('')
    setEnvio({ fase: 'entregue', apelido: atual.apelido, onboarding: r.onboarding })
  }

  const semProjetos = projetos !== null && projetos.length === 0

  return (
    <div className="c-tela" data-projeto={escolhido ?? undefined}>
      <Barra titulo="Pedir" lateral="atividade nova" voltarPara={apelido ? `/p/${apelido}` : undefined} />
      <div className="c-rolagem">
        {envio.fase === 'entregue' ? (
          <div className="c-miolo c-entregue">
            <h2 tabIndex={-1} ref={entregueRef}>
              Pedido entregue
            </h2>
            <p>
              {envio.onboarding
                ? `Este projeto ainda não tem a documentação (.IA): a Arquiteta de ${nomeDoProjeto(envio.apelido)} começa pelo onboarding, numa aba própria. O seu pedido espera na fila e começa sozinho quando o onboarding terminar.`
                : `A Arquiteta de ${nomeDoProjeto(envio.apelido)} recebeu o pedido. Quando ela registrar a atividade, ela ganha nome e segue em Em curso.`}
            </p>
            <Elo para={`/p/${envio.apelido}`} className="c-botao c-botao--cheio c-botao--larga">
              Ver o projeto
            </Elo>
            <button className="c-botao c-botao--larga" type="button" onClick={() => setEnvio({ fase: 'pronto' })}>
              Fazer outro pedido
            </button>
          </div>
        ) : projetos === null ? (
          <div className="c-miolo c-pedir">
            <h1 className="c-so-leitor" tabIndex={-1}>
              Pedir uma atividade nova
            </h1>
            <p className="c-sem">{erro !== null ? 'Não consegui ler os projetos no servidor. Tento de novo em alguns segundos.' : 'Carregando os projetos…'}</p>
          </div>
        ) : semProjetos ? (
          <div className="c-miolo c-pedir">
            <h1 className="c-so-leitor" tabIndex={-1}>
              Pedir uma atividade nova
            </h1>
            <p className="c-sem">Nenhum projeto registrado. A lista vem de ~/mikoshi-web/projetos.json na VPS, ou das pastas em ~/projetos.</p>
          </div>
        ) : (
          <form className="c-miolo c-pedir" onSubmit={(e) => void entregar(e)}>
            <h1 className="c-so-leitor" tabIndex={-1}>
              Pedir uma atividade nova
            </h1>
            <fieldset disabled={enviando}>
              <legend>Em qual projeto</legend>
              <div className="c-escolha">
                {projetos.map((x) => (
                  <label key={x.apelido} className={corDaLinha(x.apelido, projetos)}>
                    <input type="radio" name="projeto" value={x.apelido} checked={x.apelido === escolhido} onChange={() => escolher(x.apelido)} />
                    <Sigla apelido={x.apelido} />
                    <span className="c-nome">{nomeDoProjeto(x.apelido)}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {ocupada && atual && (
              <p className="c-ocupada" role="status">
                {vaga.teto ? (
                  <>{frasesDoTeto(vaga.teto, nomeDoProjeto(atual.apelido))}</>
                ) : atual.arquiteta === 'trabalhando' ? (
                  <>A Arquiteta já está trabalhando em {nomeDoProjeto(atual.apelido)}. Uma atividade por vez em cada projeto: espere ela terminar.</>
                ) : (
                  <>
                    A Arquiteta de {nomeDoProjeto(atual.apelido)} espera uma resposta sua
                    {perguntaAberta ? (
                      <>
                        {' em '}
                        <Elo para={`/a/${perguntaAberta.slug}#conversa`}>{perguntaAberta.titulo}</Elo>
                      </>
                    ) : null}
                    . Responda antes de abrir outra.
                  </>
                )}
              </p>
            )}

            <label htmlFor="pedir-texto">O que a Arquiteta deve fazer</label>
            <textarea
              id="pedir-texto"
              rows={6}
              value={texto}
              disabled={enviando}
              maxLength={LIMITE}
              onChange={(e) => mudarTexto(e.target.value)}
              placeholder="O que você quer, por quê, e o que deixa para ela decidir. Ela responde com a SPEC e o plano para o seu ok."
            />
            <button className="c-botao c-botao--cheio c-botao--larga" type="submit" disabled={!podeEntregar}>
              {enviando ? 'Entregando…' : 'Entregar à Arquiteta'}
            </button>
            {envio.fase === 'erro' && (
              <p className="c-erro-frase" role="alert">
                {envio.mensagem}
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
