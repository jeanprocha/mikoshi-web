// A mesa: a ficha grande da atividade aberta e, embaixo, a tela dividida ao meio (31/10, §11 R5 de
// docs/CONVERSA-NA-WEB.md): à esquerda a Conversa da atividade — o Claude Code que nasceu com ela, na pasta do projeto —
// e à direita a Linha de passos: o status da atividade (a bolinha verde, amarela ou vermelha), o aviso do pedido que
// espera o Jean e a lista de passos (uma linha por perna e uma por fase), que abre e mostra o que a Frequência mostrava
// daquele trecho. A Frequência inteira e a Rota saíram daqui.
//
// O pedido (ok do plano ou pergunta) mora em Pedido.tsx; os documentos abrem
// na gaveta (Gaveta.tsx), chamada pelo botão ou por "ver diff".

import { useEffect, useMemo, useState } from 'react'
import { ESTADOS_ATIVOS, type ResumoProjeto } from '../../compartilhado/tipos.ts'
import { type Linha, medidasDasFases } from '../../compartilhado/linhas.ts'
import { horaIsoDaFase, passosDe } from '../../compartilhado/passos.ts'
import { cartoesDaAtividade } from '../../compartilhado/avisos.ts'
import { decidirSinal } from '../../compartilhado/sinal.ts'
import { AmbienteDaAtividade } from './Ambiente.tsx'
import type { Conexao, DadosDaConversa, DetalheCompleto } from './dados.ts'
import { AcoesDaRegistrada } from './AcoesDaRegistrada.tsx'
import { BotaoVpn } from './BotaoVpn.tsx'
import { Conversa } from './Conversa.tsx'
import { Dividido } from './Dividido.tsx'
import { CartaoDaConversa, type CartaoNaConversa, FaixaDaConversa, type FaixaNaConversa } from './Frequencia.tsx'
import { nomeDaPerna, pernasDe } from '../../compartilhado/pernas.ts'
import { LinhaDePassos } from './LinhaDePassos.tsx'
import { quemDoPedido } from '../../compartilhado/pedido.ts'
import { rotuloDoPedido } from './Pedido.tsx'
import { aceitaRecado, BotoesDoRecado, type ModoDoRecado, RecadoDaAtividade } from './RecadoDaAtividade.tsx'
import { ESTADO, projeto, relogio, usd } from './formatos.ts'
import { ROTULO_ATE, ROTULO_DESDE, type TesteDaAtividade } from '../../compartilhado/teste.ts'
import { LinkDaRegua, SeloTeste } from './Teste.tsx'
import { encerradaSemCodigoDe, ROTULO_ENCERRADA } from '../../compartilhado/dispensa.ts'
import { DetalheDaEncerrada, SeloEncerrada } from './Encerrada.tsx'

export type Props = {
  /** 21/11: o id da task do projeto que cita esta atividade (`tasks[].atividades`), se houver: vira o link discreto "task <id>" junto do título. */
  taskDaAtividade: string | null
  /** Abre a aba dessa task. */
  aoAbrirTask: (id: string) => void
  detalhe: DetalheCompleto
  linhas: readonly Linha[]
  desdeVivo: number
  conexao: Conexao
  agora: number
  /** §11 R4: a conversa desta atividade (`ca-<slug>`), que nasceu com ela. */
  conversa: DadosDaConversa
  gavetaAberta: boolean
  /** 31/10: o botão Terminal, ao lado de Documentos: abre a gaveta com os shells da VPS. */
  terminalAberto: boolean
  aoAbrirTerminal: () => void
  /** 31/10: o botão Banco, ao lado de Terminal: o console SQL de leitura dos bancos do projeto. */
  bancoAberto: boolean
  aoAbrirBanco: () => void
  aoChamarPasta: (doc?: string) => void
  /** Abre a aba de outra atividade (a casca que "Assumir agora" cria). */
  aoAbrirAtividade: (slug: string) => void
  /** Relê a lista e os projetos depois de assumir ou cancelar. */
  aoMudar: () => void
  /** Do resumo do projeto: se a sessão da Arquiteta está de pé, e se a última caiu com erro. */
  arquiteta?: ResumoProjeto['arquiteta']
  paralelo?: ResumoProjeto['paralelo']
  falhou?: ResumoProjeto['falhou']
}

/**
 * O status da atividade numa bolinha (pedido do Jean, 2026-10-20):
 * verde, ela está trabalhando e tudo certo; amarelo, parada esperando o Jean;
 * vermelho, erro (a sessão caiu, ou a atividade diz que roda e a sessão não
 * está de pé sem nada perguntado); neutro, acabou ou nem começou.
 */
export type Sinal = {
  cor: 'verde' | 'amarelo' | 'vermelho' | 'neutro'
  rotulo: string
  /** O que se espera do Jean, ou o erro. */
  motivo: string | null
  /** A fase em curso, quando há (em verde, amarelo e vermelho). */
  fase: string | null
  /** Desde quando a fase em curso roda: o relógio do bloco. */
  desde: string | null
  /** 06/11 (S5): o último fato de nível 1 do diário — o que acabou de acontecer, na linguagem do Jean. */
  ultimo: { titulo: string; em: string } | null
}

function sinalDaAtividade(d: DetalheCompleto, medidas: ReturnType<typeof medidasDasFases>, arquiteta: Props['arquiteta'], falhou: Props['falhou']): Sinal {
  const r = d.resumo
  const emCurso = d.atividade.fases.find((f) => f.estado === 'em-curso') ?? null
  // A cor e o texto vêm de compartilhado/sinal.ts, o mesmo que pinta a bolinha da aba.
  const x = decidirSinal({ estado: r.estado, respondida: r.respondida, encerradaSemCodigo: r.encerradaSemCodigo, pergunta: d.pergunta, falhou: falhou ?? null, arquiteta, temFase: emCurso !== null, rotuloDoEstado: ESTADO[r.estado], agente: r.agente })
  // 06/11 (S5): a fase diz o que ENTREGA (a frase do redator) e onde está no plano ("fase 8 de 11"), não só o nome técnico.
  const total = d.atividade.fases.length
  const frase = emCurso ? (d.resumoDoPlano?.[emCurso.numero] ?? emCurso.nome) : null
  const ultimo = [...(d.diario ?? [])].reverse().find((e) => e.nivel === 1) ?? null
  return {
    cor: x.cor,
    rotulo: x.rotulo,
    motivo: x.motivo,
    fase: x.comFase && emCurso ? `Agora: ${frase} (fase ${emCurso.numero} de ${total})` : null,
    desde: x.comFase && emCurso ? (medidas[String(emCurso.numero)]?.inicio ?? null) : null,
    ultimo: ultimo ? { titulo: ultimo.titulo, em: ultimo.em } : null
  }
}

/**
 * A ficha da atividade nasce recolhida (só o título, numa linha) e abre por um
 * botão. A escolha é do navegador: aberta numa atividade, aberta nas próximas.
 */
const CHAVE_FICHA = 'mikoshi.ficha-aberta'
function fichaAbertaGuardada(): boolean {
  try {
    return localStorage.getItem(CHAVE_FICHA) === '1'
  } catch {
    return false
  }
}

export function Trabalho(p: Props) {
  const { detalhe, linhas, agora } = p
  // O recado e o cancelamento (28/10): os botões ficam no cabeçalho, ao lado do Documentos, e o formulário abre abaixo
  // dele. `abertura` conta os cliques nos botões: cada um remonta o formulário em branco (é a chave dele).
  const [recado, setRecado] = useState<{ modo: ModoDoRecado; abertura: number }>({ modo: 'fechado', abertura: 0 })
  useEffect(() => setRecado({ modo: 'fechado', abertura: 0 }), [detalhe.resumo.slug])
  const abrirRecado = (m: 'recado' | 'cancelar') => setRecado((x) => ({ modo: m, abertura: x.abertura + 1 }))
  const mudarModoDoRecado = (modo: ModoDoRecado) => setRecado((x) => ({ ...x, modo }))
  const r = detalhe.resumo
  const a = detalhe.atividade
  const encerrada = encerradaSemCodigoDe(a)
  const pergunta = detalhe.pergunta
  // Item 6 (02/11): o cartão aberto chega ao chat, para o botão do marcador `acao` responder pelo mesmo caminho da dock.
  const cartoes = useMemo(() => cartoesDaAtividade(linhas), [linhas])
  const cartaoNaConversa = useMemo<CartaoNaConversa>(() => ({ slug: r.slug, pergunta, teste: !!r.teste, aoResponder: p.aoMudar, cartoes }), [r.slug, pergunta, r.teste, p.aoMudar, cartoes])
  // 08/11 (pedido do Jean): a faixa do chat mostra o que está rolando na fase em curso — ou, entre fases, na vez de quem conduz.
  // Atividade parada ou fechada: sem faixa (e os anotados não ficam no histórico).
  const faixa = useMemo<FaixaNaConversa>(() => {
    if (r.local !== 'atividades' || !ESTADOS_ATIVOS.includes(r.estado)) return null
    const fase = a.fases.find((f) => f.estado === 'em-curso')
    if (fase) {
      // O começo exato da volta em curso: a linha fase-inicio (ISO); a fase de ambiente não tem, e o atividade.json guarda só "HH:MM".
      const desde = [...linhas].reverse().find((l) => l.tipo === 'fase-inicio' && l.fase === fase.numero)?.em ?? horaIsoDaFase(null, fase.emCursoDesde, new Date(agora).toISOString())
      if (desde) return { desde, rotulo: `fase ${fase.numero} · ${fase.nome}` }
    }
    const perna = pernasDe(linhas).at(-1)
    return perna?.inicio ? { desde: perna.inicio, rotulo: nomeDaPerna(perna) } : null
  }, [r.local, r.estado, a.fases, linhas, agora])
  const medidas = medidasDasFases(linhas)
  const inicio = linhas.find((l) => l.em)?.em ?? a.criadaEm
  const fim = a.concluidaEm ? Date.parse(a.concluidaEm) : r.local === 'atividades' && r.estado !== 'registrada' ? agora : null
  const duracao = fim ? fim - Date.parse(inicio) : null
  const espera = pergunta !== null
  const ativa = r.local === 'atividades' && ESTADOS_ATIVOS.includes(r.estado)
  // A Linha de passos: as linhas da Frequência e as fases do plano, em passos (compartilhado/passos.ts).
  const passos = useMemo(() => passosDe(linhas, a.fases, medidas, ativa ? agora : null), [linhas, a.fases, ativa, ativa ? Math.floor(agora / 1000) : 0])
  const [aberta, setAberta] = useState(fichaAbertaGuardada)
  useEffect(() => {
    try {
      localStorage.setItem(CHAVE_FICHA, aberta ? '1' : '0')
    } catch {
      // sem armazenamento (janela anônima, dados bloqueados): a escolha vale só nesta tela
    }
  }, [aberta])

  return (
    <main className="trabalho">
      <header className="cab">
        <div className={`ficha-grande${espera ? ' espera' : ''}`} data-estado={r.estado} data-aberta={aberta || undefined} style={{ viewTransitionName: `f-${r.slug}` }}>
          {/* 28/10: só o nome do projeto — a sigla ao lado do nome era redundante (pedido do Jean). */}
          <div className="ind">{projeto(r.apelido)}</div>
          <div className="titulo" id="ficha-detalhes">
            {/* G30: o selo fica ao lado do título, sempre à vista (recolhida ou aberta): rodada de teste não se confunde com trabalho de verdade. */}
            <div className="titulo-linha">
              <h1 title={aberta ? undefined : r.titulo}>{r.titulo}</h1>
              {r.teste && <SeloTeste teste={r.teste} />}
              {/* 16/11: encerrada pela triagem sem código: a marca fica à vista, e o motivo no detalhe; não pode parecer uma entrega. */}
              {r.encerradaSemCodigo && <SeloEncerrada />}
              {p.taskDaAtividade && (
                <button type="button" className="link-da-task" onClick={() => p.aoAbrirTask(p.taskDaAtividade!)} title={`Abrir a aba da task ${p.taskDaAtividade}, que ligou esta atividade`}>
                  task {p.taskDaAtividade}
                </button>
              )}
            </div>
            {aberta && (
              <>
                <div className="sub">
                  {r.estado === 'concluida' && r.encerradaSemCodigo ? ROTULO_ENCERRADA : ESTADO[r.estado]} · {r.slug}
                </div>
                {r.teste && <FichaDoTeste teste={r.teste} />}
                {encerrada && <DetalheDaEncerrada e={encerrada} />}
                <Branches atividade={a} />
              </>
            )}
          </div>
          {aberta && (
            <>
              <div className="campo">
                <span>Tempo</span>
                <b>{relogio(duracao)}</b>
              </div>
              <div className="campo">
                <span>Custo</span>
                <b title={r.custo.aoVivo ? 'Estimativa enquanto a atividade roda; o valor exato entra ao concluir.' : undefined}>{r.custo.aoVivo ? '≈ ' : ''}{usd(r.custo.totalUsd)}</b>
              </div>
              {/* 28/10: critérios, "com quem" e correções do techlead saíram da ficha (pedido do Jean): o selo da rota já diz quem
                  está com a bola, e os critérios e as correções vivem na frequência e no plano. */}
            </>
          )}
          <button className="expandir" onClick={() => setAberta((v) => !v)} aria-expanded={aberta} aria-controls="ficha-detalhes" aria-label={aberta ? 'Recolher os detalhes da atividade' : 'Ver os detalhes da atividade'} title={aberta ? 'Recolher os detalhes' : 'Estado, branches, tempo, custo e critérios'}>
            <span>{aberta ? 'Recolher' : 'Detalhes'}</span>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 6l4.5 4.5L12.5 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
            </svg>
          </button>
        </div>
        <div className="cab-acoes">
          <button className="chamar-pasta" onClick={() => p.aoChamarPasta()} aria-expanded={p.gavetaAberta} aria-controls="gaveta">
            <strong>
              Documentos<kbd>D</kbd>
            </strong>
            <span>{detalhe.documentos.length === 1 ? '1 arquivo' : `${detalhe.documentos.length} arquivos`}</span>
          </button>
          <button className="chamar-pasta chamar-terminal" onClick={p.aoAbrirTerminal} aria-expanded={p.terminalAberto} aria-controls="terminal-gaveta" title="Um terminal na VPS, na pasta projetos, com várias abas">
            <strong>Terminal</strong>
            <span>na VPS</span>
          </button>
          <button className="chamar-pasta chamar-banco" onClick={p.aoAbrirBanco} aria-expanded={p.bancoAberto} aria-controls="banco-gaveta" title="Consultar o banco do projeto (escrita só nos bancos principais, DEV e HML, com prévia)">
            <strong>Banco</strong>
            <span>SQL</span>
          </button>
          <BotaoVpn apelido={r.apelido} />
          {/* Em andamento: um recado para a Arquiteta, ou o pedido de cancelamento, sem passar por um ok (2026-10-25). */}
          {aceitaRecado(r.estado, r.local) && <BotoesDoRecado modo={recado.modo} aoAbrir={abrirRecado} />}
        </div>
      </header>

      {/* 15/11 (ambiente por atividade): o estado e o link do ambiente que a plataforma sobe e reinicia sozinha, desde a primeira fase. */}
      {r.local === 'atividades' && <AmbienteDaAtividade preview={detalhe.preview} />}

      {aceitaRecado(r.estado, r.local) && <RecadoDaAtividade key={`${r.slug}-${recado.abertura}`} slug={r.slug} modo={recado.modo} aoMudarModo={mudarModoDoRecado} />}

      {/* 29/10: os cartões "Triagem aberta" e "QA em <modelo>" saíram daqui a pedido do Jean — a triagem em curso já aparece na
          Frequência e na gaveta (Triagem), e o modelo da QA está no cartão do plano, onde ele decide. */}


      {/* Registrada: a decisão do Jean é assumir já ou cancelar (a Arquiteta só a assume quando ele manda). */}
      {r.estado === 'registrada' && r.local === 'atividades' && <AcoesDaRegistrada key={r.slug} slug={r.slug} apelido={r.apelido} titulo={r.titulo} arquiteta={p.arquiteta} paralelo={p.paralelo} aoAbrir={p.aoAbrirAtividade} aoMudar={p.aoMudar} />}

      {/* §11 R5: meio a meio — a Conversa da atividade à esquerda, a Linha de passos à direita. */}
      <Dividido className="corpo" rotulo="Passos" esquerda={<FaixaDaConversa.Provider value={faixa}><CartaoDaConversa.Provider value={cartaoNaConversa}><Conversa chave={`ca-${r.slug}`} dados={p.conversa} contexto={null} titulo="Conversa da atividade" descricao="Claude Code na pasta do projeto, com a pasta desta atividade à vista. Nasceu com ela." agora={agora} aoMudar={p.aoMudar} vazio={{ titulo: 'A conversa desta atividade ainda não começou.', texto: 'Escreva embaixo: a sessão sobe na VPS, na pasta do projeto, lendo a pasta desta atividade. Ela acompanha e explica; quem conduz é a Arquiteta.' }} /></CartaoDaConversa.Provider></FaixaDaConversa.Provider>} direita={<LinhaDePassos passos={passos} sinal={sinalDaAtividade(detalhe, medidas, p.arquiteta, p.falhou)} agora={agora} conexao={p.conexao} pedido={pergunta ? rotuloDoPedido(pergunta, quemDoPedido(pergunta, linhas)) : null} aoAbrirPedido={() => p.aoChamarPasta('@pedido')} perguntaAberta={pergunta?.id ?? null} linhas={linhas} desdeVivo={p.desdeVivo} ativa={ativa} referenciaDoTeste={r.teste?.referencia ?? null} diffs={new Set(detalhe.documentos.filter((d) => d.tipo === 'diff').map((d) => d.caminho))} aoVerDiff={(n) => p.aoChamarPasta(`fases/fase-${n}.diff`)} diario={detalhe.diario ?? []} resumoDoPlano={detalhe.resumoDoPlano ?? {}} />} />
    </main>
  )
}

/**
 * O que a ficha aberta diz de uma rodada de teste (G30): que ela não faz merge, de que referência é, de onde parte e onde
 * para, o ritmo do dublê e, fechada, onde parou — com o caminho para a Régua, onde a medição é comparada com as outras.
 */
function FichaDoTeste({ teste }: { teste: TesteDaAtividade }) {
  return (
    <p className="ficha-teste">
      <b>Rodada de teste: sem merge.</b>{' '}
      <span>
        {teste.referencia} · parte de {ROTULO_DESDE[teste.desde]} · para em {ROTULO_ATE[teste.ate]}
        {teste.ritmoDoDubleMs !== null ? ` · dublê ${Math.round(teste.ritmoDoDubleMs / 1000)} s por cartão` : ''}
        {teste.paradoEm ? ` · parou em ${teste.paradoEm}` : ''}
      </span>{' '}
      <LinkDaRegua referencia={teste.referencia}>ver na Régua</LinkDaRegua>
    </p>
  )
}

/** A branch da atividade; com vários repositórios, uma por repositório tocado (`branches` da v1). */
function Branches({ atividade }: { atividade: DetalheCompleto['atividade'] }) {
  const mapa = atividade.branches && typeof atividade.branches === 'object' ? Object.entries(atividade.branches as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string') : []
  if (mapa.length) {
    return (
      <ul className="branches" aria-label="Branches por repositório">
        {mapa.map(([repo, b]) => (
          <li key={repo}>
            <span>{repo}</span>
            <code>{b}</code>
          </li>
        ))}
      </ul>
    )
  }
  if (typeof atividade.branch !== 'string' || !atividade.branch) return null
  return (
    <ul className="branches" aria-label="Branch">
      <li>
        <code>{atividade.branch}</code>
      </li>
    </ul>
  )
}
