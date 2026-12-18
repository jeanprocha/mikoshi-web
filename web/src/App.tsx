// A tela: a baia com as workstations (projetos) à esquerda e, à direita, a home
// ou a workstation aberta, com a barra de abas (Visão geral, uma por atividade,
// e o "+") e o conteúdo da aba ativa. Uma workstation por vez.

import { useEffect, useRef, useState, useSyncExternalStore, useMemo } from 'react'
import { quemDoPedido } from '../../compartilhado/pedido.ts'
import { loginExpirado, ouvirLogin } from './login.ts'
import { ouvirVersao, versaoNova } from './versao.ts'
import { ultimaRespostaDoJean } from '../../compartilhado/repeticao.ts'
import { Abas } from './Abas.tsx'
import { type Ativa, ativaDaTask, rotaDaWorkstation, useAbas } from './abas.ts'
import { Baia } from './Baia.tsx'
import { useAgora, useAtividade, useConversa, useLista, useProjetos, useTasksDoProjeto } from './dados.ts'
import { COM_ARTIGO, projeto } from './formatos.ts'
import { type ContextoDaConversa, ESTADOS_ATIVOS, type TaskDaTela } from '../../compartilhado/tipos.ts'
import { destinoDaTask } from '../../compartilhado/tasks.ts'
import { ABA_CARTAO, Gaveta } from './Gaveta.tsx'
import { cartoesDaAtividade } from '../../compartilhado/avisos.ts'
import { EVENTO_VER_CARTAO } from './Frequencia.tsx'
import { GavetaTerminal } from './GavetaTerminal.tsx'
import { GavetaBanco } from './GavetaBanco.tsx'
import { Inicio } from './Inicio.tsx'
import { Liberar } from './Liberar.tsx'
import { Regua } from './Regua.tsx'
import { NovoProjeto } from './NovoProjeto.tsx'
import { modeloDaQaDe } from '../../compartilhado/agentes.ts'
import { useRota } from './navegacao.ts'
import { Configuracao } from './Configuracao.tsx'
import { ChatsPrincipais } from './ChatsPrincipais.tsx'
import { Dividido } from './Dividido.tsx'
import { AbaNova, Projeto } from './Projeto.tsx'
import { TelaDaTask } from './TelaDaTask.tsx'
import { Trabalho } from './Trabalho.tsx'
import { AppCelular } from './celular/AppCelular.tsx'
import { useCelular, useVisao } from './celular/rota.ts'

const CHAVE_RECOLHIDA = 'mikoshi-web:baia-recolhida'

/**
 * Até 860 px de largura a casca do celular (web/src/celular/) cuida de toda tela, inclusive Configuração, Régua, Terminal e
 * Banco. Acima disso nada mudou: é `AppMesa`, a tela de sempre.
 */
export function App() {
  const celular = useCelular()
  const visao = useVisao()
  if (celular) {
    return (
      <>
        <AvisoDeLogin />
        <AvisoDeVersao />
        <AppCelular visao={visao} />
        <Liberar />
      </>
    )
  }
  return <AppMesa />
}

function AppMesa() {
  const { lista, erro, reler } = useLista()
  const { projetos, erro: erroProjetos, reler: relerProjetos } = useProjetos()
  const [rota, ir] = useRota()
  const slug = rota.tipo === 'atividade' ? rota.slug : null
  const agora = useAgora()
  const { detalhe, linhas, conexao, erro: erroAtividade, desdeVivo } = useAtividade(slug)
  // 09/11: os cartões da atividade com a resposta de cada um — a dock reabre um já respondido pelo "Ver na dock" do chat.
  const cartoes = useMemo(() => cartoesDaAtividade(linhas), [linhas])
  // §11 R4: a conversa da atividade aberta (`ca-<slug>`), a metade esquerda da tela dela.
  const conversaDaAtividade = useConversa(slug ? `ca-${slug}` : null)
  /** 17/11: o cartão que o chat da atividade abriu (permissão do Claude Code); vai também para a dock (ver o efeito do pedido, abaixo). */
  const cartaoDoChat = conversaDaAtividade.estado?.perguntaAberta ?? null
  const [gaveta, setGaveta] = useState<{ aberta: boolean; doc: string | null }>({ aberta: false, doc: null })
  const quemAbriu = useRef<Element | null>(null)
  // 31/10: a gaveta Terminal (shells na VPS, em abas), ao lado da de Documentos. Fica montada: os shells e o fluxo seguem com ela fechada.
  const [terminalAberto, setTerminalAberto] = useState(false)
  const abrirTerminal = () => {
    quemAbriu.current = document.activeElement
    setTerminalAberto(true)
  }
  // 31/10: a gaveta Banco (console SQL de leitura do projeto da atividade aberta), ao lado de Documentos e Terminal.
  const [bancoAberto, setBancoAberto] = useState(false)
  const abrirBanco = () => {
    quemAbriu.current = document.activeElement
    setBancoAberto(true)
  }
  const fecharBanco = () => {
    setBancoAberto(false)
    const q = quemAbriu.current
    const destino = q instanceof HTMLElement && q !== document.body && document.contains(q) && !q.closest('#banco-gaveta') ? q : document.querySelector<HTMLElement>('.chamar-banco')
    setTimeout(() => destino?.focus(), 0)
  }
  const fecharTerminal = () => {
    setTerminalAberto(false)
    const q = quemAbriu.current
    const destino = q instanceof HTMLElement && q !== document.body && document.contains(q) && !q.closest('#terminal-gaveta') ? q : document.querySelector<HTMLElement>('.chamar-terminal')
    setTimeout(() => destino?.focus(), 0)
  }
  // 31/10: no celular, o menu (projetos e Régua) é uma gaveta que vem da direita.
  const [menuAberto, setMenuAberto] = useState(false)
  const [recolhida, setRecolhida] = useState(() => {
    try {
      return localStorage.getItem(CHAVE_RECOLHIDA) === '1'
    } catch {
      return false
    }
  })
  const alternarBaia = () =>
    setRecolhida((r) => {
      try {
        localStorage.setItem(CHAVE_RECOLHIDA, r ? '0' : '1')
      } catch {
        /* sem armazenamento: vale só nesta página */
      }
      return !r
    })
  const [criandoProjeto, setCriandoProjeto] = useState(false)
  /** O "+": põe o cursor no pedido da aba nova. `vez` muda a cada clique. */
  const [pedirNo, setPedirNo] = useState<{ apelido: string; vez: number } | null>(null)

  // A workstation aberta: a do endereço, ou a dona da atividade aberta.
  const dona = slug ? ([...(lista?.emCurso ?? []), ...(lista?.backlog ?? [])].find((a) => a.slug === slug)?.apelido ?? detalhe?.resumo.apelido ?? null) : null
  const ws = rota.tipo === 'projeto' || rota.tipo === 'task' || rota.tipo === 'nova' || rota.tipo === 'config' ? rota.apelido : dona
  const ativa: Ativa = rota.tipo === 'task' ? ativaDaTask(rota.id) : rota.tipo === 'nova' ? 'nova' : rota.tipo === 'config' ? 'config' : slug ?? 'geral'
  // 21/11: as tasks do projeto na tela são lidas aqui (e não só na página do projeto): a barra de abas, a tela da task e o link
  // "task <id>" da atividade precisam das mesmas, e uma leitura só evita três relógios de atualização.
  const tasksDoWs = useTasksDoProjeto(ws)
  const abas = useAbas(ws, lista, tasksDoWs.dados)
  // §11 (docs/CONVERSA-NA-WEB.md, revisão de 31/10 à tarde): a conversa principal é a METADE ESQUERDA da home e das telas do
  // projeto — a direita é o conteúdo da tela —, com a etiqueta de onde o Jean está; na atividade o chat da esquerda é o dela.
  const contextoDaPrincipal: ContextoDaConversa | null = rota.tipo === 'inicio' ? { tela: 'home' } : (rota.tipo === 'projeto' || rota.tipo === 'task' || rota.tipo === 'nova' || rota.tipo === 'config') && ws ? { tela: 'projeto', apelido: ws } : null
  // 31/10: o chat principal tem abas (um chat novo é outra sessão do Claude Code).
  // A seta adia a leitura: `abrirAtividade` é declarada mais abaixo (const), e o JSX desta linha roda antes dela.
  const chatPrincipal = contextoDaPrincipal && <ChatsPrincipais contexto={contextoDaPrincipal} agora={agora} aoAbrirAtividade={(s) => abrirAtividade(s)} />

  // Abrir uma atividade (por clique ou pelo endereço) abre a aba dela; a
  // workstation lembra a última aba vista.
  useEffect(() => {
    if (!ws) return
    if (slug) abas.abrir(slug)
    if (ativa === 'config') abas.abrirConfig()
    if (rota.tipo === 'task') abas.abrirTask(rota.id)
    abas.lembrar(ativa)
  }, [ws, ativa])

  const abrirAtividade = (s: string) => ir({ tipo: 'atividade', slug: s })
  // Clicar numa task (nas listas do projeto e da Principal): a aba da atividade quando a situação da task vem de uma atividade viva,
  // e a aba da própria task em todos os outros casos (a regra é `destinoDaTask`, com teste).
  const abrirTask = (t: TaskDaTela) => {
    const d = destinoDaTask(t)
    ir(d.tipo === 'atividade' ? { tipo: 'atividade', slug: d.slug } : { tipo: 'task', apelido: t.apelido, id: d.id })
  }
  const abrirTaskPorId = (apelido: string, id: string) => ir({ tipo: 'task', apelido, id })
  const abrirWorkstation = (apelido: string) => ir(rotaDaWorkstation(apelido, lista))
  // Clicar no projeto que já está aberto leva à Visão geral dele (pedido do Jean, 2026-10-24); um projeto de fora
  // abre na última aba que ele tinha, como sempre.
  const clicarNoProjeto = (apelido: string) => (apelido === ws ? ir({ tipo: 'projeto', apelido }) : abrirWorkstation(apelido))
  const novaNo = (apelido: string) => {
    setPedirNo((p) => ({ apelido, vez: (p?.vez ?? 0) + 1 }))
    ir({ tipo: 'nova', apelido })
  }
  const fecharAba = (a: (typeof abas.abas)[number]) => {
    if (a.slug === ativa && ws) {
      const i = abas.abas.findIndex((x) => x.slug === a.slug)
      const vizinha = abas.abas[i + 1] ?? abas.abas[i - 1]
      ir(vizinha ? { tipo: 'atividade', slug: vizinha.slug } : { tipo: 'projeto', apelido: ws }, true)
    }
    abas.fechar(a)
  }

  // Fechar a aba da task que está na tela leva à Visão geral do projeto (as tasks não têm "vizinha" como as atividades).
  const fecharTask = (id: string) => {
    if (ativa === ativaDaTask(id) && ws) ir({ tipo: 'projeto', apelido: ws }, true)
    abas.fecharTask(id)
  }

  const fecharConfig = () => {
    if (ativa === 'config' && ws) ir({ tipo: 'projeto', apelido: ws }, true)
    abas.fecharConfig()
  }

  const abrirGaveta = (doc?: string) => {
    quemAbriu.current = document.activeElement
    setGaveta((g) => ({ aberta: true, doc: doc ?? g.doc }))
  }
  const fecharGaveta = () => {
    setGaveta((g) => ({ ...g, aberta: false }))
    const q = quemAbriu.current
    const destino = q instanceof HTMLElement && q !== document.body && document.contains(q) && !q.closest('#gaveta') ? q : document.querySelector<HTMLElement>('.chamar-pasta')
    setTimeout(() => destino?.focus(), 0)
  }

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return gaveta.aberta && fecharGaveta()
      const digitando = e.target instanceof Element && e.target.closest('textarea, input, select, [contenteditable]')
      if (digitando || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === '[' && !gaveta.aberta) {
        e.preventDefault()
        return alternarBaia()
      }
      if (e.key.toLowerCase() === 'd' && detalhe) {
        e.preventDefault()
        gaveta.aberta ? fecharGaveta() : abrirGaveta()
      }
    }
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  })

  useEffect(() => {
    setGaveta({ aberta: false, doc: null })
  }, [slug])

  // 06/11 (atividade teste, item 2): o aviso do chat mostra só a frase do pedido; o botão "Ver na dock" dele abre o cartão aqui.
  useEffect(() => {
    // 08/11 (6.4 da REIN): abre a gaveta no cartão e o DESTACA — com a gaveta já aberta, antes o clique não mudava nada na tela.
    // 09/11: com o id de um cartão já respondido, abre a cópia dele (só leitura); sem id, ou com o do que espera, o cartão aberto.
    const ver = (e: Event) => {
      const id = (e as CustomEvent<{ id?: string } | null>).detail?.id
      if (id && id !== detalhe?.pergunta?.id) abrirGaveta(`${ABA_CARTAO}${id}`)
      else if (detalhe?.pergunta || cartaoDoChat) abrirGaveta('@pedido')
      else return
      setTimeout(() => {
        // 17/11: com o cartão do chat também na dock, o destaque é do cartão da ATIVIDADE (filho direto do leitor); sem ele, do que houver.
        const el = document.querySelector<HTMLElement>('#gaveta .leitor > .pedido') ?? document.querySelector<HTMLElement>('#gaveta .pedido')
        if (!el) return
        el.scrollIntoView({ block: 'start', behavior: 'smooth' })
        el.classList.remove('destacado')
        void el.offsetWidth
        el.classList.add('destacado')
        setTimeout(() => el.classList.remove('destacado'), 1800)
      }, 80)
    }
    addEventListener(EVENTO_VER_CARTAO, ver)
    return () => removeEventListener(EVENTO_VER_CARTAO, ver)
  })

  // Pergunta que abre ou fecha muda a aba e a baia: a lista relê na hora.
  const perguntaAberta = detalhe?.pergunta?.id ?? null
  const estadoAtual = detalhe?.resumo.estado
  useEffect(() => {
    if (detalhe) reler()
  }, [perguntaAberta, estadoAtual])

  // O pedido que espera você é trabalhado na gaveta (2026-10-22): cada pedido NOVO a abre na aba dele.
  // Respondido, a aba some e a gaveta volta ao primeiro documento.
  // 17/11 (pedido do Jean): o cartão do CHAT da atividade (a permissão que o Claude Code pede) também abre a dock. Ele só aparecia na
  // coluna da conversa, ficou 27 minutos sem resposta numa atividade e 7 na seguinte, e nesse tempo o chat não recomenda cartão nenhum.
  const idDoChat = cartaoDoChat?.id ?? null
  const pedidoVisto = useRef<string | null>(null)
  const chatVisto = useRef<string | null>(null)
  useEffect(() => {
    const novoDaAtividade = !!perguntaAberta && perguntaAberta !== pedidoVisto.current
    const novoDoChat = !!idDoChat && idDoChat !== chatVisto.current
    if (perguntaAberta) pedidoVisto.current = perguntaAberta
    if (idDoChat) chatVisto.current = idDoChat
    if (novoDaAtividade || novoDoChat) {
      quemAbriu.current = document.activeElement
      setGaveta({ aberta: true, doc: '@pedido' })
    } else if (!perguntaAberta && !idDoChat) {
      setGaveta((g) => (g.doc === '@pedido' ? { ...g, doc: null } : g))
    }
  }, [perguntaAberta, idDoChat])

  useEffect(() => {
    const onde = ws ? projeto(ws) : null
    // G.29: o título da aba do navegador diz com quem está a bola ("com o techlead"), para ver de outra janela.
    const r = detalhe?.resumo
    const comQuem = slug && r && r.local === 'atividades' && ESTADOS_ATIVOS.includes(r.estado) ? `com ${COM_ARTIGO[r.agente]}` : null
    document.title = [slug ? r?.titulo : rota.tipo === 'task' ? `Task ${rota.id}` : rota.tipo === 'nova' ? 'Iniciar uma task' : rota.tipo === 'config' ? 'Configuração' : rota.tipo === 'regua' ? (rota.referencia ? `Régua ${rota.referencia}` : 'Régua') : null, comQuem, onde ?? (rota.tipo === 'inicio' ? 'Projetos' : null), 'Mikoshi'].filter(Boolean).join(' · ')
  }, [detalhe?.resumo.titulo, detalhe?.resumo.agente, detalhe?.resumo.estado, slug, ws, rota.tipo, rota.tipo === 'task' ? rota.id : null, projetos])

  const registrado = !!ws && !!projetos?.some((p) => p.apelido === ws)

  return (
    <>
      <AvisoDeLogin />
      <AvisoDeVersao />
      <div className={`mesa${gaveta.aberta ? ' gaveta-aberta' : ''}${terminalAberto ? ' terminal-aberto' : ''}${bancoAberto ? ' banco-aberto' : ''}${recolhida ? ' baia-recolhida' : ''}`} inert={gaveta.aberta || terminalAberto || bancoAberto}>
        <Baia
          lista={lista}
          projetos={projetos}
          erro={erro}
          atual={ws}
          recolhida={recolhida}
          aoRecolher={alternarBaia}
          agora={agora}
          aoProjeto={clicarNoProjeto}
          aoInicio={() => ir({ tipo: 'inicio' })}
          reguaAberta={rota.tipo === 'regua'}
          aoRegua={() => ir({ tipo: 'regua' })}
          aoNovaNo={novaNo}
          aoNovoProjeto={() => setCriandoProjeto(true)}
          conexao={slug ? conexao : 'ao-vivo'}
          menuAberto={menuAberto}
          aoMenu={setMenuAberto}
        />
        {rota.tipo === 'inicio' ? (
          <Dividido className="tela" rotulo="Início" esquerda={chatPrincipal} direita={<Inicio projetos={projetos} erro={erroProjetos} lista={lista} agora={agora} pedirNo={pedirNo} aoAbrir={abrirAtividade} aoTask={abrirTask} aoProjeto={abrirWorkstation} aoNovaNo={novaNo} aoMudar={() => (reler(), relerProjetos())} />} />
        ) : rota.tipo === 'regua' ? (
          <Regua referencia={rota.referencia ?? null} aoReferencia={(r) => ir({ tipo: 'regua', referencia: r })} aoTodas={() => ir({ tipo: 'regua' })} />
        ) : (
          <div className="workstation">
            {ws && (
              <Abas
                apelido={ws}
                abas={abas.abas}
                ativa={ativa}
                registrado={registrado}
                projeto={projetos?.find((x) => x.apelido === ws) ?? null}
                aoGeral={() => ir({ tipo: 'projeto', apelido: ws })}
                config={abas.config}
                aoConfig={() => ir({ tipo: 'config', apelido: ws })}
                aoFecharConfig={fecharConfig}
                aoAbrir={abrirAtividade}
                aoFechar={fecharAba}
                tasks={abas.tasks}
                aoAbrirTask={(id) => ir({ tipo: 'task', apelido: ws, id })}
                aoFecharTask={fecharTask}
                aoNova={() => novaNo(ws)}
              />
            )}
            {rota.tipo === 'projeto' || rota.tipo === 'task' || rota.tipo === 'config' || rota.tipo === 'nova' ? (
              <Dividido
                className="tela"
                rotulo={rota.tipo === 'projeto' ? 'Projeto' : rota.tipo === 'task' ? 'Task' : rota.tipo === 'config' ? 'Configuração' : 'Iniciar uma task'}
                esquerda={chatPrincipal}
                direita={
                  rota.tipo === 'projeto' ? (
                    <Projeto apelido={rota.apelido} projetos={projetos} erroProjetos={erroProjetos} lista={lista} agora={agora} aoAbrir={abrirAtividade} aoTask={abrirTask} aoTaskPorId={(id) => abrirTaskPorId(rota.apelido, id)} tasks={tasksDoWs} aoNova={() => novaNo(rota.apelido)} aoConfig={() => ir({ tipo: 'config', apelido: rota.apelido })} terminalAberto={terminalAberto} aoAbrirTerminal={abrirTerminal} bancoAberto={bancoAberto} aoAbrirBanco={abrirBanco} />
                  ) : rota.tipo === 'task' ? (
                    <TelaDaTask key={`${rota.apelido}/${rota.id}`} apelido={rota.apelido} id={rota.id} tasks={tasksDoWs} lista={lista} agora={agora} aoAbrirAtividade={abrirAtividade} terminalAberto={terminalAberto} aoAbrirTerminal={abrirTerminal} bancoAberto={bancoAberto} aoAbrirBanco={abrirBanco} />
                  ) : rota.tipo === 'config' ? (
                    <Configuracao
                      apelido={rota.apelido}
                      secao={rota.secao}
                      aoSecao={(secao) => ir({ tipo: 'config', apelido: rota.apelido, secao })}
                      agora={agora}
                      falhou={projetos?.find((p) => p.apelido === rota.apelido)?.falhou ?? null}
                    />
                  ) : (
                    <AbaNova apelido={rota.apelido} projetos={projetos} erroProjetos={erroProjetos} lista={lista} pedirNo={pedirNo} aoAbrir={abrirAtividade} aoMudar={() => (reler(), relerProjetos())} aoCancelar={() => ir({ tipo: 'projeto', apelido: rota.apelido })} />
                  )
                }
              />
            ) : detalhe ? (
              <Trabalho taskDaAtividade={tasksDoWs.dados?.tasks.find((t) => t.atividades.includes(detalhe.resumo.slug))?.id ?? null} aoAbrirTask={(id) => ir({ tipo: 'task', apelido: detalhe.resumo.apelido, id })} detalhe={detalhe} linhas={linhas} desdeVivo={desdeVivo} conexao={conexao} agora={agora} conversa={conversaDaAtividade} gavetaAberta={gaveta.aberta} terminalAberto={terminalAberto} aoAbrirTerminal={abrirTerminal} bancoAberto={bancoAberto} aoAbrirBanco={abrirBanco} aoChamarPasta={abrirGaveta} aoAbrirAtividade={abrirAtividade} aoMudar={() => (reler(), relerProjetos())} arquiteta={projetos?.find((p) => p.apelido === detalhe.resumo.apelido)?.arquiteta} paralelo={projetos?.find((p) => p.apelido === detalhe.resumo.apelido)?.paralelo} falhou={projetos?.find((p) => p.apelido === detalhe.resumo.apelido)?.falhou ?? null} />
            ) : (
              <main className="trabalho">
                <div className="vazio">
                  {erroAtividade ? (
                    <>
                      <strong>Não achei esta atividade.</strong>Ela pode ter sido renomeada ou apagada na VPS. Escolha outra na baia.
                    </>
                  ) : (
                    <strong>Abrindo a atividade…</strong>
                  )}
                </div>
              </main>
            )}
          </div>
        )}
      </div>
      <GavetaTerminal aberta={terminalAberto} aoFechar={fecharTerminal} />
      {/* O banco é o do projeto na tela: o da atividade aberta ou, na Visão geral (21/11), o do próprio projeto. */}
      <GavetaBanco aberta={bancoAberto} apelido={rota.tipo === 'projeto' || rota.tipo === 'task' ? rota.apelido : (detalhe?.resumo.apelido ?? null)} aoFechar={fecharBanco} />
      <Liberar />
      <NovoProjeto
        aberto={criandoProjeto}
        aoFechar={() => setCriandoProjeto(false)}
        aoCriado={(apelido) => {
          setCriandoProjeto(false)
          relerProjetos()
          reler()
          ir({ tipo: 'config', apelido })
        }}
      />
      {slug && detalhe && <Gaveta aberta={gaveta.aberta} slug={slug} titulo={detalhe.resumo.titulo} doc={gaveta.doc} pergunta={detalhe.pergunta ?? null} doChat={cartaoDoChat ? { pergunta: cartaoDoChat, chave: `ca-${slug}`, quem: quemDoPedido(cartaoDoChat, conversaDaAtividade.linhas), anterior: ultimaRespostaDoJean(conversaDaAtividade.linhas) } : null} quem={detalhe.pergunta ? quemDoPedido(detalhe.pergunta, linhas) : undefined} anterior={ultimaRespostaDoJean(linhas)} qa={detalhe.qa ?? null} modeloDaQa={detalhe.planoQa ?? modeloDaQaDe(detalhe.atividade.qa)} teste={detalhe.resumo.teste ?? null} diario={detalhe.diario ?? []} fases={detalhe.atividade.fases} resumoDoPlano={detalhe.resumoDoPlano ?? {}} topicosDoPlano={detalhe.topicosDoPlano ?? {}} objetivo={typeof detalhe.atividade.objetivo === 'string' ? detalhe.atividade.objetivo : null} criterios={detalhe.atividade.criterios ?? []} cartoes={cartoes} aoEscolher={(c) => setGaveta({ aberta: true, doc: c })} aoFechar={fecharGaveta} />}
    </>
  )
}

/**
 * 03/11 (pedido do Jean): o login do Cloudflare expirou — a faixa no topo diz isso e oferece recarregar (o Access pede o login de
 * novo e volta para a mesma tela). Antes, cada parte da tela mostrava o seu "não consegui falar com o servidor".
 */
function AvisoDeLogin() {
  const expirou = useSyncExternalStore(ouvirLogin, loginExpirado)
  if (!expirou) return null
  return (
    <div className="aviso-login" role="alert">
      <span>
        <b>O login do Cloudflare expirou.</b> O servidor da Mikoshi está no ar, mas nada do que você fizer agora chega até ele: recarregue a página e entre de novo. O que não foi entregue (uma mensagem, uma resposta a um cartão) precisa ser feito de novo.
      </span>
      <button type="button" className="botao" onClick={() => window.location.reload()}>
        Recarregar
      </button>
    </div>
  )
}

/**
 * 05/11 (pedido do Jean): saiu versão nova e esta aba segue na anterior. Não recarrega sozinha porque o texto ainda não enviado se
 * perderia, e não é a faixa do topo porque nada parou de funcionar e ela cobriria o cabeçalho da gaveta. "Agora não" vale até o
 * próximo deploy.
 */
function AvisoDeVersao() {
  const nova = useSyncExternalStore(ouvirVersao, versaoNova)
  const [dispensada, setDispensada] = useState<string | null>(null)
  if (nova === null || nova === dispensada) return null
  return (
    <div className="aviso-versao" role="status">
      <p>
        <b>Saiu uma versão nova da Mikoshi.</b> Esta aba segue na anterior. Ao recarregar, o texto que você não enviou se perde.
      </p>
      <div className="aviso-versao-acoes">
        <button type="button" className="botao" onClick={() => window.location.reload()}>
          Recarregar
        </button>
        <button type="button" className="botao agora-nao" onClick={() => setDispensada(nova)}>
          Agora não
        </button>
      </div>
    </div>
  )
}
