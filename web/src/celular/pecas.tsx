// As peças que as telas do celular dividem: o ícone, a sigla da linha, o trajeto (a assinatura do desenho), a linha curta de
// uma atividade, a barra de dentro e o que a casca entrega a todas (os dados já lidos). O desenho está em casca.css.

import { createContext, type CSSProperties, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { opcoesDe } from '../../../compartilhado/opcoes.ts'
import { decidirSinal } from '../../../compartilhado/sinal.ts'
import { ESTADOS_ATIVOS, type EstadoAtividade, type Resumo, type ResumoProjeto } from '../../../compartilhado/tipos.ts'
import type { Lista } from '../dados.ts'
import { ATOR, ESTADO, projeto, relativo, sigla } from '../formatos.ts'
import { Elo, voltar } from './rota.ts'
import './casca.css'

// ------------------------------------------------------------------ ícone

/** Os mesmos traçados do sprite do protótipo: traço quadrado, sem preenchimento, na cor do texto. */
const TRACADOS = {
  volta: { d: 'M15 5l-7 7 7 7', largura: 2.5 },
  segue: { d: 'M9 5l7 7-7 7', largura: 2.5 },
  abre: { d: 'M5 9l7 7 7-7', largura: 2.5 },
  envia: { d: 'M12 19V6M6 11l6-6 6 6', largura: 2.5 },
  ok: { d: 'M5 12.5l4.5 4.5L19 7.5', largura: 3 },
  x: { d: 'M7 7l10 10M17 7L7 17', largura: 3 }
} as const

export type NomeDoIcone = keyof typeof TRACADOS

export function Icone({ nome, className }: { nome: NomeDoIcone; className?: string }) {
  const t = TRACADOS[nome]
  return (
    <svg className={className ? `c-i ${className}` : 'c-i'} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={t.d} fill="none" stroke="currentColor" strokeWidth={t.largura} strokeLinecap="square" />
    </svg>
  )
}

// ------------------------------------------------------------------ o que a casca entrega às telas

export type Dados = {
  lista: Lista | null
  projetos: ResumoProjeto[] | null
  agora: number
  reler: () => void
  relerProjetos: () => void
  erro: string | null
}

export const DadosDaCasca = createContext<Dados | null>(null)

export function useDados(): Dados {
  const d = useContext(DadosDaCasca)
  if (!d) throw new Error('useDados fora do AppCelular')
  return d
}

// ------------------------------------------------------------------ a cor da linha

const LINHAS = ['c-l-azul', 'c-l-verde', 'c-l-laranja', 'c-l-roxo', 'c-l-petroleo', 'c-l-magenta', 'c-l-marrom'] as const

/**
 * Os projetos que a casca conhece: os registrados, na ordem em que vêm, e depois os apelidos que só aparecem nas atividades (a
 * mesa os lista também, ver Baia.tsx), em ordem alfabética para a lista não mudar de lugar quando uma atividade nova chega. É a
 * base estável da cor da linha e da lista de projetos do Início.
 */
export function apelidosDaCasca(lista: Lista | null, projetos: readonly { apelido: string }[] | null): string[] {
  const vistos = new Set<string>()
  const todos: string[] = []
  for (const p of projetos ?? []) if (!vistos.has(p.apelido)) (vistos.add(p.apelido), todos.push(p.apelido))
  const soAtividades = new Set<string>()
  for (const a of [...(lista?.emCurso ?? []), ...(lista?.backlog ?? [])]) if (!vistos.has(a.apelido)) soAtividades.add(a.apelido)
  return [...todos, ...[...soAtividades].sort((x, y) => x.localeCompare(y, 'pt-BR'))]
}

/**
 * A ordem das linhas que `corDaLinha` usa. Mora fora do React porque `corDaLinha` é chamada em dezenas de pontos (cada tela, cada
 * linha) só com o apelido e a lista de registrados; a casca a atualiza a cada leitura de dados, antes de pintar os filhos, com
 * um valor derivado (o mesmo para os mesmos dados), então ler dela durante o render não dá resultado diferente entre passadas.
 */
let ordemDasLinhas: readonly string[] = []
export function definirOrdemDasLinhas(apelidos: readonly string[]) {
  ordemDasLinhas = apelidos
}

/**
 * A cor de um projeto pela posição dele na união estável de projetos (`apelidosDaCasca`): a mesma cor por onde ele aparecer, e
 * sem repetir cor enquanto houver cor livre (são sete). Amarelo e vermelho nunca são cor de linha, porque são sinais (a vez é
 * sua, deu erro). Projeto que a lista ainda não trouxe (a primeira pintura) usa a lista de registrados, e depois um hash do
 * apelido, para a cor não piscar quando a lista chega.
 */
export function corDaLinha(apelido: string, projetos: readonly { apelido: string }[] | null): string {
  const j = ordemDasLinhas.indexOf(apelido)
  if (j >= 0) return LINHAS[j % LINHAS.length]!
  const i = projetos?.findIndex((p) => p.apelido === apelido) ?? -1
  if (i >= 0) return LINHAS[i % LINHAS.length]!
  let h = 0
  for (const c of apelido) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return LINHAS[h % LINHAS.length]!
}

/**
 * A etiqueta da linha (três letras). `como`: `plana` quando o nome do projeto vem escrito ao lado (nas listas); `img` no
 * título da tela, onde o leitor de tela lê "Demo:" antes do título; `link` quando a sigla leva à tela do projeto.
 */
export function Sigla({ apelido, como = 'plana', className }: { apelido: string; como?: 'plana' | 'img' | 'link'; className?: string }) {
  const { projetos } = useDados()
  const classe = `c-sigla ${corDaLinha(apelido, projetos)}${className ? ` ${className}` : ''}`
  if (como === 'link') {
    return (
      <Elo para={`/p/${apelido}`} className={classe} aria-label={`${sigla(apelido)}, projeto ${projeto(apelido)}`}>
        {sigla(apelido)}
      </Elo>
    )
  }
  if (como === 'img') {
    return (
      <span className={classe} role="img" aria-label={`${sigla(apelido)}, ${projeto(apelido)}:`}>
        {sigla(apelido)}
      </span>
    )
  }
  return <span className={classe}>{sigla(apelido)}</span>
}

// ------------------------------------------------------------------ o trajeto

export const PARADAS = ['PEDIDO', 'SPEC', 'PLANO', 'FASES', 'QA', 'MERGE'] as const

/** `parada`: nem anda nem espera você (registrada ou cancelada): o disco vazio. */
export type No = { pos: number; marca: 'vez' | 'anda' | 'erro' | 'fim' | 'parada'; rotulo: string | null; fala: string }

const POSICAO: Record<EstadoAtividade, number> = {
  registrada: 0,
  recebida: 0,
  spec: 1,
  plano: 2,
  'aguardando-ok': 2,
  executando: 3,
  qa: 4,
  revisao: 4,
  'aguardando-merge': 5,
  concluida: 5,
  cancelada: 0
}

/** O sinal da atividade (`decidirSinal`), com a sessão da Arquiteta do projeto e a fase em curso. É o mesmo da mesa. */
function sinalDe(r: Resumo, p?: ResumoProjeto | null) {
  return decidirSinal({ estado: r.estado, respondida: r.respondida, encerradaSemCodigo: r.encerradaSemCodigo, pergunta: r.perguntaAberta, falhou: p?.falhou ?? null, arquiteta: p?.arquiteta, temFase: r.fases.emCurso > 0, rotuloDoEstado: ESTADO[r.estado], agente: r.agente })
}

export function noTrajeto(r: Resumo, p?: ResumoProjeto | null): No {
  const pos = POSICAO[r.estado]
  // Registrada ainda não tem sessão: um erro da Arquiteta do projeto não é dela, então nem passa pelo sinal.
  const cor = r.estado === 'concluida' || r.estado === 'registrada' || r.estado === 'cancelada' ? 'neutro' : sinalDe(r, p).cor
  const marca: No['marca'] = r.estado === 'concluida' ? 'fim' : cor === 'amarelo' ? 'vez' : cor === 'vermelho' ? 'erro' : cor === 'verde' ? 'anda' : 'parada'
  const rotulo = r.estado === 'executando' && r.fases.total > 0 ? `FASE ${Math.min(r.fases.ok + 1, r.fases.total)}/${r.fases.total}` : null
  const onde = rotulo ?? PARADAS[pos]!
  const situacao = r.estado === 'registrada' ? 'Registrada, ainda não rodou.' : r.estado === 'cancelada' ? 'Cancelada.' : { vez: 'A vez é sua.', erro: 'Parada por erro.', fim: 'Concluída.', anda: 'Em andamento.', parada: 'Sem andamento.' }[marca]
  return { pos, marca, rotulo, fala: `Parada: ${onde}. ${situacao}` }
}

export function Trajeto({ no, curto }: { no: No; curto?: boolean }) {
  return (
    <div className={curto ? 'c-trajeto c-trajeto--curto' : 'c-trajeto'} style={{ '--pos': no.pos } as CSSProperties} role="img" aria-label={no.fala}>
      <span className="c-trajeto__feito" />
      <span className={`c-trajeto__marca ${no.marca}`}>
        {no.marca === 'erro' && <Icone nome="x" />}
        {no.marca === 'fim' && <Icone nome="ok" />}
      </span>
      <ol aria-hidden="true">
        {PARADAS.map((nome, i) => (
          <li key={nome} className={i < no.pos ? 'feita' : i === no.pos ? 'aqui' : undefined}>
            {i === no.pos && no.rotulo ? no.rotulo : nome}
          </li>
        ))}
      </ol>
    </div>
  )
}

// ------------------------------------------------------------------ o pedido que espera

/** O nome curto do que a atividade pede, para a linha da lista e o cabeçalho (o cartão inteiro vem na tela do pedido). */
export function rotuloCurtoDoPedido(p: { tipo: string; opcoes?: unknown; spec?: unknown }): string {
  if (p.tipo === 'gate-spec') return 'SPEC para aprovar'
  if (p.tipo === 'gate-plano') return p.spec ? 'SPEC e plano para aprovar' : 'Plano para aprovar'
  if (p.tipo === 'gate-merge') return 'Merge na base'
  if (p.tipo === 'gate-conclusao') return 'Concluir a atividade'
  const opcoes = opcoesDe(p.opcoes)
  if (opcoes.some((o) => o.rotulo === 'Executar')) return 'Comando no servidor'
  return opcoes.length > 0 ? 'Pergunta com opções' : 'Pergunta'
}

export type PedidoAberto = { em?: string; rotulo: string; frase: string | null }

/** Quanto tempo esperar antes de tentar de novo o detalhe que falhou: a lista relê a cada 4 s e não pode martelar o servidor. */
const REPETIR_APOS_MS = 30_000

/**
 * O resumo da lista só diz `{ id, tipo }` da pergunta aberta; o rótulo certo (SPEC junto do plano, comando…), a frase e a hora
 * em que ela abriu estão no detalhe. Busca UMA vez por par (atividade, pergunta), sem SSE. Falha de rede deixa a linha sem o
 * tempo: nada quebra, e a mesma pergunta só é tentada de novo depois de 30 s.
 */
export function usePedidosAbertos(resumos: readonly Resumo[]): Map<string, PedidoAberto> {
  const achados = useRef(new Map<string, PedidoAberto>())
  const tentou = useRef(new Map<string, number>())
  const [versao, setVersao] = useState(0)
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  useEffect(() => {
    for (const r of resumos) {
      const p = r.perguntaAberta
      if (!p) continue
      const chave = `${r.slug}:${p.id}`
      const antes = tentou.current.get(chave)
      if (achados.current.has(chave) || (antes !== undefined && Date.now() - antes < REPETIR_APOS_MS)) continue
      tentou.current.set(chave, Date.now())
      void fetch(`/api/atividades/${r.slug}`, { headers: { accept: 'application/json' } })
        .then((resp) => (resp.ok ? (resp.json() as Promise<{ pergunta?: { id: string; tipo: string; em?: string; frase?: string; opcoes?: unknown; spec?: unknown } | null }>) : null))
        .then((d) => {
          const q = d?.pergunta
          if (!q || !montado.current) return
          // Guarda pelo id que o servidor devolveu: a pergunta pode ter mudado entre a lista e o detalhe.
          achados.current.set(`${r.slug}:${q.id}`, { em: q.em, rotulo: rotuloCurtoDoPedido(q), frase: q.frase?.trim() || null })
          setVersao((n) => n + 1)
        })
        .catch(() => {})
    }
  }, [resumos])

  return useMemo(() => {
    const por = new Map<string, PedidoAberto>()
    for (const r of resumos) {
      const g = r.perguntaAberta && achados.current.get(`${r.slug}:${r.perguntaAberta.id}`)
      if (g) por.set(r.slug, g)
    }
    return por
    // `versao` entra para o mapa refazer quando um detalhe chega; o resto vem de `resumos`.
  }, [resumos, versao])
}

/** "agora", "há 12 min", "há 3 h", "há 2 dias". Data que não lê vira vazio, nunca "há NaN min". */
export function haCurto(iso: string | undefined, agora: number): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return ''
  return relativo(iso, agora)
}

// ------------------------------------------------------------------ a linha de uma atividade

/** O motivo do erro em uma linha só: a mensagem da sessão que caiu pode vir com várias. */
const umaLinha = (s: string) => {
  const l = s.split('\n')[0]!.trim()
  return l.length > 160 ? `${l.slice(0, 157)}…` : l
}

/**
 * A linha curta de uma atividade (uma parada na lista). Com pedido aberto leva à conversa da atividade (`#conversa`, onde a recomendação espera por último), senão à atividade.
 * `comProjeto`: no Início, onde a lista mistura projetos, o cabeçalho traz a sigla e o nome; no projeto, traz o rótulo do
 * pedido ou quem tem a bola.
 */
export function LinhaDaAtividade({ resumo: r, comProjeto, pedido }: { resumo: Resumo; comProjeto?: boolean; pedido?: PedidoAberto }) {
  const { projetos, agora } = useDados()
  const p = projetos?.find((x) => x.apelido === r.apelido) ?? null
  const no = noTrajeto(r, p)
  const espera = r.perguntaAberta ? (pedido ?? { rotulo: rotuloCurtoDoPedido({ tipo: r.perguntaAberta.tipo }) }) : null
  const ativa = ESTADOS_ATIVOS.includes(r.estado)
  const quem = ATOR[r.agente]
  // No Início o erro vira etiqueta cheia no lugar da palavra "parada" (a hora de uma parada por erro não é a que importa); no
  // projeto o cabeçalho segue com o rótulo e o tempo, onde a etiqueta desalinharia a coluna.
  const etiquetaDeErro = comProjeto === true && no.marca === 'erro' && !espera
  const quando = espera ? haCurto(pedido?.em, agora) : no.marca === 'erro' ? 'parada' : comProjeto && ativa ? quem : ESTADO[r.estado]
  const motivo = no.marca === 'erro' ? sinalDe(r, p).motivo : null
  return (
    <Elo para={espera ? `/a/${r.slug}#conversa` : `/a/${r.slug}`} className={`c-parada c-parada--curta ${corDaLinha(r.apelido, projetos)}`}>
      <div className="c-parada__cab">
        {comProjeto ? (
          <>
            <Sigla apelido={r.apelido} />
            <span>{projeto(r.apelido)}</span>
          </>
        ) : (
          <span className="c-de">{espera ? espera.rotulo : quem}</span>
        )}
        {etiquetaDeErro ? <span className="c-etiqueta c-etiqueta--erro c-ha-etiqueta">Parada por erro</span> : <span className={no.marca === 'erro' ? 'c-ha c-ha--erro' : 'c-ha'}>{quando}</span>}
      </div>
      <h3>{r.titulo}</h3>
      {comProjeto && espera && (
        <p className="c-parada__pede">
          <span className="c-etiqueta c-etiqueta--vez">{espera.rotulo}</span>
        </p>
      )}
      {motivo && <p className="c-erro-frase">{umaLinha(motivo)}</p>}
      <Trajeto no={no} curto />
    </Elo>
  )
}

// ------------------------------------------------------------------ a barra de dentro

/**
 * A barra preta das telas de dentro. Com `voltarPara` ganha o botão de voltar (volta pelo histórico da casca; aberta direto por
 * um link, vai para esse endereço); sem ele é a barra de uma aba.
 */
export function Barra({
  titulo,
  lateral,
  lateralEhDado,
  voltarPara,
}: {
  titulo: ReactNode
  lateral?: ReactNode
  /** O texto lateral é tempo, custo ou tamanho (vai em mono); frase continua em Overpass. */
  lateralEhDado?: boolean
  voltarPara?: string
}) {
  return (
    <header className={voltarPara === undefined ? 'c-barra c-barra--aba' : 'c-barra'}>
      {voltarPara !== undefined && (
        <Elo
          para={voltarPara}
          className="c-voltar"
          aria-label="Voltar"
          onClick={(e) => {
            e.preventDefault()
            voltar(voltarPara)
          }}
        >
          <Icone nome="volta" />
        </Elo>
      )}
      <strong>{titulo}</strong>
      {lateral != null && <small className={lateralEhDado ? 'c-dado' : undefined}>{lateral}</small>}
    </header>
  )
}
