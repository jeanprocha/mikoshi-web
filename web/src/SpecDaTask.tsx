// 22/11/2026: a SPEC na tela da task, em folha. Antes era o SPEC.md corrido numa coluna de 72 caracteres, com todos os títulos em
// rótulo miúdo: sobrava metade da tela e nada se destacava (pedido do Jean). Agora cada parte do molde tem o seu lugar e o seu peso:
// o título e o objetivo em cima, os critérios (o que ele aprova) logo depois, o escopo lado a lado e, num tom acima, o que a PO
// escolheu sozinha, que é o que ele confere antes de entregar. A ordem é a do cartão de SPEC da atividade.
//
// A largura útil depende do divisor da tela, não da janela: por isso as faixas se reorganizam por container query (`folha-spec`).
// SPEC fora do molde (sem objetivo e sem critério) aparece como documento, como antes.

import { type ReactNode, useId, useMemo } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { lerSpecDaTask, type ProvaDoCriterio } from '../../compartilhado/spec-da-task.ts'

/**
 * O código em linha não quebra no meio de uma palavra: o navegador quebra depois de hífen, e `--arquivo` virava "--" numa linha e
 * "arquivo" na outra. Cada palavra curta fica inteira; a longa (um caminho comprido) ainda pode quebrar, para não estourar a coluna.
 */
const PALAVRA_INTEIRA = 28
function Codigo({ children }: { children?: ReactNode }) {
  if (typeof children !== 'string') return <code>{children}</code>
  return (
    <code>
      {children.split(/(\s+)/).map((x, i) =>
        x.trim() && x.length <= PALAVRA_INTEIRA ? (
          <span key={i} className="inteira">
            {x}
          </span>
        ) : (
          x
        )
      )}
    </code>
  )
}

/** Os títulos do markdown descem de nível: a folha já tem o h3 do título e os h4 dos blocos. */
const TITULOS = { h1: 'h5', h2: 'h5', h3: 'h5', h4: 'h6', h5: 'h6', code: Codigo } as const
const Md = ({ children }: { children: string }) => (
  <Markdown remarkPlugins={[remarkGfm]} components={TITULOS}>
    {children}
  </Markdown>
)
/** Um item de lista ou um critério: markdown de uma linha, sem o parágrafo em volta (ele quebraria a grade da linha). */
const MdLinha = ({ children }: { children: string }) => (
  <Markdown remarkPlugins={[remarkGfm]} components={{ ...TITULOS, p: ({ children: c }) => <>{c}</> }}>
    {children}
  </Markdown>
)

const ROTULO_DA_PROVA: Record<ProvaDoCriterio, string> = { tela: 'tela', api: 'API', codigo: 'código' }
const DICA_DA_PROVA: Record<ProvaDoCriterio, string> = {
  tela: 'A QA abre o sistema e confere pela tela',
  api: 'A QA chama a API e confere a resposta',
  codigo: 'Só se prova lendo o código (fica para o review final)'
}

function Bloco(p: { titulo: string; n?: number; nota?: string; classe?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className={`folha-spec-bloco${p.classe ? ` ${p.classe}` : ''}`} aria-labelledby={id}>
      <h4 id={id}>
        {p.titulo}
        {/* O espaço é para quem ouve: sem ele o título seria lido "Dentro5". */}
        {p.n !== undefined && " "}
        {p.n !== undefined && <span className="folha-spec-n">{p.n}</span>}
      </h4>
      {p.nota && <p className="folha-spec-nota">{p.nota}</p>}
      {p.children}
    </section>
  )
}

const Lista = ({ itens, classe }: { itens: string[]; classe?: string }) => (
  <ul className={`folha-spec-lista${classe ? ` ${classe}` : ''}`}>
    {itens.map((t, i) => (
      <li key={i}>
        <span>
          <MdLinha>{t}</MdLinha>
        </span>
      </li>
    ))}
  </ul>
)

/** As provas dos critérios numa linha: "5 pela tela · 2 no código". Sem prova declarada em nenhum, nada. */
function resumoDasProvas(provas: (ProvaDoCriterio | undefined)[]): string {
  const n = (p: ProvaDoCriterio) => provas.filter((x) => x === p).length
  return [
    [n('tela'), 'pela tela'],
    [n('api'), 'pela API'],
    [n('codigo'), 'no código']
  ]
    .filter(([k]) => (k as number) > 0)
    .map(([k, r]) => `${k} ${r}`)
    .join(' · ')
}

export function SpecDaTask(p: { md: string; meta: string }) {
  const spec = useMemo(() => lerSpecDaTask(p.md), [p.md])
  if (!spec)
    return (
      <>
        {p.meta && <p className="task-quieto">{p.meta}</p>}
        <div className="task-doc doc">
          <Md>{p.md}</Md>
        </div>
      </>
    )

  // Tipo e porte já estão na linha de cima (vêm do registro da task); do Ambiente só aparece o que ela não diz.
  const ambiente = spec.ambiente.filter((a) => !['tipo', 'porte'].includes(a.chave.toLowerCase()))
  const meta = [p.meta, ...ambiente.map((a) => `${a.chave} ${a.valor}`)].filter(Boolean).join(' · ')
  const provas = resumoDasProvas(spec.criterios.map((c) => c.prova))
  const exp = spec.experiencia
  const temExperiencia = exp !== null || spec.experienciaMd !== null

  return (
    <div className="folha-spec">
      <header className="folha-spec-cab">
        {spec.titulo && <h3 className="folha-spec-titulo">{spec.titulo}</h3>}
        {meta && <p className="task-quieto">{meta}</p>}
      </header>

      {(spec.objetivo || spec.pedido) && (
        <div className={`folha-spec-faixa${spec.objetivo && spec.pedido ? ' dupla larga' : ''}`}>
          {spec.objetivo && (
            <Bloco titulo="Objetivo" classe="objetivo">
              <div className="folha-spec-prosa">
                <Md>{spec.objetivo}</Md>
              </div>
            </Bloco>
          )}
          {spec.pedido && (
            <Bloco titulo="O pedido" classe="pedido-original">
              <div className="folha-spec-prosa">
                <Md>{spec.pedido}</Md>
              </div>
            </Bloco>
          )}
        </div>
      )}

      {spec.criterios.length > 0 && (
        <div className="folha-spec-faixa">
          <Bloco titulo="Como saber que ficou certo" n={spec.criterios.length} nota={provas ? `Prova: ${provas}.` : undefined}>
            <ol className="folha-spec-criterios">
              {spec.criterios.map((c) => (
                <li key={c.id}>
                  <span className="folha-spec-id">{c.id}</span>
                  <span className="folha-spec-linha">
                    <MdLinha>{c.texto}</MdLinha>
                  </span>
                  {c.prova && (
                    <span className="folha-spec-prova" title={DICA_DA_PROVA[c.prova]}>
                      {ROTULO_DA_PROVA[c.prova]}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </Bloco>
        </div>
      )}

      {(spec.dentro.length > 0 || spec.fora.length > 0) && (
        <div className={`folha-spec-faixa${spec.dentro.length > 0 && spec.fora.length > 0 ? ' dupla' : ''}`}>
          {spec.dentro.length > 0 && (
            <Bloco titulo="Dentro" n={spec.dentro.length}>
              <Lista itens={spec.dentro} />
            </Bloco>
          )}
          {spec.fora.length > 0 && (
            <Bloco titulo="Fora" n={spec.fora.length} classe="fora">
              <Lista itens={spec.fora} classe="oca" />
            </Bloco>
          )}
        </div>
      )}

      {(spec.decisoesDaPo.length > 0 || spec.decisoes.length > 0) && (
        <div className={`folha-spec-faixa${spec.decisoesDaPo.length > 0 && spec.decisoes.length > 0 ? ' dupla' : ''}`}>
          {/* O que a PO escolheu sozinha sobe um tom: é o que o dono confere, porque o pedido não dizia. */}
          {spec.decisoesDaPo.length > 0 && (
            <Bloco titulo="A PO decidiu sem você" n={spec.decisoesDaPo.length} nota="O pedido não dizia e o código não decide: a escolha foi dela." classe="da-po">
              <Lista itens={spec.decisoesDaPo} classe="cheia" />
            </Bloco>
          )}
          {spec.decisoes.length > 0 && (
            <Bloco titulo="Já estava decidido" n={spec.decisoes.length}>
              <Lista itens={spec.decisoes} />
            </Bloco>
          )}
        </div>
      )}

      {(temExperiencia || spec.perguntasParaArquiteta.length > 0) && (
        <div className={`folha-spec-faixa${temExperiencia && spec.perguntasParaArquiteta.length > 0 ? ' dupla larga' : ''}`}>
          {temExperiencia && (
            <Bloco titulo="Experiência" classe="experiencia">
              {exp ? (
                <div className="folha-spec-partes">
                  {exp.fluxo.length > 0 && (
                    <div>
                      <h5>Fluxo</h5>
                      <ol className="folha-spec-passos">
                        {exp.fluxo.map((t, i) => (
                          <li key={i}>
                            <span>
                              <MdLinha>{t}</MdLinha>
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {exp.le && (
                    <div>
                      <h5>O que a pessoa lê</h5>
                      <p className="folha-spec-texto">
                        <MdLinha>{exp.le}</MdLinha>
                      </p>
                    </div>
                  )}
                  {exp.muda.length > 0 && (
                    <div>
                      <h5>O que muda em cada tela</h5>
                      <Lista itens={exp.muda} />
                    </div>
                  )}
                  {exp.cenarios.length > 0 && (
                    <div>
                      <h5>Cenários</h5>
                      <ul className="folha-spec-cenarios">
                        {exp.cenarios.map((c, i) => (
                          <li key={i}>
                            {c.id && <span className="folha-spec-id">{c.id}</span>}
                            <span className="folha-spec-linha">
                              <MdLinha>{c.texto}</MdLinha>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="folha-spec-prosa">
                  <Md>{spec.experienciaMd ?? ''}</Md>
                </div>
              )}
            </Bloco>
          )}
          {spec.perguntasParaArquiteta.length > 0 && (
            <Bloco titulo="Perguntas para a Arquiteta" n={spec.perguntasParaArquiteta.length} nota="O como fica com ela: responde ao montar o plano.">
              <Lista itens={spec.perguntasParaArquiteta} />
            </Bloco>
          )}
        </div>
      )}

      {spec.outras.map((s, i) => (
        <div className="folha-spec-faixa" key={i}>
          <Bloco titulo={s.titulo || 'Texto fora de seção'}>
            <div className="folha-spec-prosa">
              <Md>{s.md}</Md>
            </div>
          </Bloco>
        </div>
      ))}
    </div>
  )
}
