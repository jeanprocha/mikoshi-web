// A Frequência por perna (item 22 das pendências da v2, 28/10): depois da divisão da Arquiteta em agentes (G.29), o
// Jean não conseguia acompanhar a lista plana de linhas. Cada evento `agente` abre uma PERNA — quem conduz, com que
// modelo, por quanto tempo e a que custo — e as linhas que vêm até a próxima troca ficam dentro dela. Um JSONL sem
// `agente` (a Arquiteta de antes do G.29) cai numa perna única.
//
// Sem Node e sem DOM: a tela agrupa, os testes conferem. O que é texto de apresentação (o nome da perna, a frase do
// "agora") também mora aqui, para ser testado sem React.

import { alvoLegivel, FRASE_DO_PRAZO, opcaoDoPrazo, quemRespondeu, type Ator, type Condutor, ehCondutor, ehMecanica, emOrdem, type Linha, type SessaoDaPerna, type SessaoNovaDaPerna } from './linhas.ts'

export type LinhaAgente = Extract<Linha, { tipo: 'agente' }>

export type Perna = {
  /** A linha `agente` que abriu a perna; `null` na perna única de um JSONL sem o evento. */
  abertura: LinhaAgente | null
  papel: Condutor
  momento: string | null
  modelo: string | null
  sessao: SessaoDaPerna | null
  /** Por que a sessão da perna nasceu nova (o `sessao-nova` que veio antes do `agente`); `null` sem ele. */
  sessaoNova: SessaoNovaDaPerna | null
  /** O `em` da abertura (ou da primeira linha, na perna única). */
  inicio: string | undefined
  /** O `em` da abertura da perna seguinte, ou da conclusão quando ela está nesta perna; `null` = ainda em curso. */
  fim: string | null
  /** A soma dos `uso` do papel na perna; `null` quando não houve `uso` (JSONL antigo). */
  custoUsd: number | null
  /** As linhas da perna, em ordem de hora, sem a própria abertura. */
  linhas: Linha[]
}

const nova = (abertura: LinhaAgente | null, primeira?: Linha): Perna => ({
  abertura,
  papel: abertura?.papel ?? 'arquiteta',
  momento: abertura?.momento ?? null,
  modelo: abertura?.modelo ?? null,
  sessao: abertura?.sessao ?? null,
  sessaoNova: abertura?.sessaoNova ?? null,
  inicio: abertura?.em ?? primeira?.em,
  fim: null,
  custoUsd: abertura?.custoUsd ?? null,
  linhas: []
})

/** O ator da linha quando é um dos que conduzem (o Claude da Conversa, a Arquiteta, a PO…); `null` nas outras. */
const condutorDaLinha = (l: Linha): Condutor | null => ('ator' in l && ehCondutor(l.ator) ? l.ator : null)

/** As pernas, em ordem de hora. Vazio para zero linhas. */
export function pernasDe(linhas: readonly Linha[]): Perna[] {
  const pernas: Perna[] = []
  let atual: Perna | null = null
  /** A perna única (sem `agente`) ainda sem dono: o papel é o do primeiro condutor que falar nela. */
  let semDono: Perna | null = null
  for (const l of emOrdem(linhas)) {
    if (l.tipo === 'agente') {
      atual = nova(l)
      pernas.push(atual)
      continue
    }
    if (!atual) {
      // Linhas antes da primeira troca (ou JSONL sem troca nenhuma): a perna é de quem conduz — o Claude da Conversa (E2),
      // ou a Arquiteta de antes do G.29, como sempre foi.
      atual = nova(null, l)
      semDono = atual
      pernas.push(atual)
    }
    if (semDono === atual) {
      const c = condutorDaLinha(l)
      if (c) {
        atual.papel = c
        semDono = null
      }
    }
    atual.linhas.push(l)
    // A conclusão fecha a última perna: o relógio dela não pode seguir correndo depois que a atividade acabou.
    if (l.tipo === 'conclusao' && l.em) atual.fim = l.em
  }
  for (let i = 0; i < pernas.length - 1; i++) {
    const p = pernas[i]!
    if (p.fim === null) p.fim = pernas[i + 1]!.inicio ?? null
  }
  return pernas
}

/**
 * Quanto a perna durou. Em curso (sem `fim`), vai até `agora`; sem `agora` (a atividade não está mais viva e o JSONL
 * não trouxe conclusão), até a última linha dela. `null` sem hora de início.
 */
export function duracaoDaPerna(p: Perna, agora: number | null): number | null {
  if (!p.inicio) return null
  const fim = p.fim ? Date.parse(p.fim) : agora !== null ? agora : Date.parse(p.linhas.at(-1)?.em ?? p.inicio)
  return Math.max(0, fim - Date.parse(p.inicio))
}

const NOME_DO_PAPEL: Record<Condutor, string> = { po: 'PO', arquiteta: 'Arquiteta', techlead: 'Techlead', qa: 'QA', claude: 'Claude' }

/** "Arquiteta · fechamento", "Techlead", "QA": o nome da perna no cabeçalho da seção. */
export function nomeDaPerna(p: Pick<Perna, 'papel' | 'momento'>): string {
  return p.momento ? `${NOME_DO_PAPEL[p.papel]} · ${p.momento}` : NOME_DO_PAPEL[p.papel]
}

/** O que a etiqueta de sessão diz: `sessão nova`, `retomada`, `fork`. */
export const SESSAO_ROTULO: Record<SessaoDaPerna, string> = { nova: 'sessão nova', retomada: 'retomada', fork: 'fork' }

const mil = (n: number) => Math.round(n / 1000)

/**
 * O chip de uma sessão que nasceu nova por um motivo (evento `sessao-nova`, 28/10): "sessão nova (contexto 159 mil > 150 mil)".
 * O teto é a regra de contexto da ponte; sem os números (sessão podada/compactada, motivos de outra natureza), a razão em palavras.
 */
export function rotuloDaSessaoNova(s: SessaoNovaDaPerna): string {
  const motivo = (() => {
    switch (s.motivo) {
      case 'contexto-grande':
        if (s.tokens !== null && s.teto !== null) return `contexto ${mil(s.tokens)} mil > ${mil(s.teto)} mil`
        if (s.tokens !== null) return `contexto ${mil(s.tokens)} mil`
        return s.razao === 'podado' ? 'contexto compactado' : 'contexto grande'
      case 'retomada-falhou':
        return 'a retomada falhou'
      case 'papel-diferente':
        return 'a sessão era de outro papel'
      case 'atividade-anterior-fechada':
        return 'a atividade anterior fechou'
      case 'atividade-fechada-e-pedido-novo':
        return 'atividade fechada, pedido novo'
      default:
        return s.motivo.replace(/-/g, ' ')
    }
  })()
  return `sessão nova (${motivo})`
}

/**
 * De quem é a linha, para o filtro por papel. As que não trazem ator: o início de fase é de quem conduz a perna (o
 * techlead manda o dev rodar), o fim é do dev, gate e resposta são do Jean, review é do revisor, a conclusão é da Arquiteta.
 */
export function atorDaLinha(l: Linha, papelDaPerna: Condutor): Ator {
  switch (l.tipo) {
    case 'fala':
    case 'ferramentas':
    case 'pergunta':
    case 'mecanica':
    case 'permissao':
    case 'turno-fim':
      return l.ator
    case 'agente':
      return l.papel
    case 'fase-inicio':
      return papelDaPerna
    case 'fase-fim':
      return 'executor'
    case 'gate':
    case 'resposta':
    case 'duble':
      // O dublê faz o papel do Jean na rodada de teste: o filtro por "Jean" o inclui.
      return 'jean'
    case 'review':
      return 'revisor'
    case 'conclusao':
    case 'rodada-de-teste':
      return 'arquiteta'
  }
}

/** Os chips do filtro, na ordem da tela: quem conduz, depois quem trabalha, depois o Jean. */
export const ATORES_DO_FILTRO: readonly Ator[] = ['po', 'arquiteta', 'techlead', 'qa', 'executor', 'revisor', 'jean']

/**
 * As pernas que a tela mostra com os filtros aplicados: por fase (a Rota) e por ator (os chips; `null` = todos). Uma perna
 * fica se sobrou linha nela — ou, sem filtro de fase, se o papel dela está entre os escolhidos ou é a perna em curso (a
 * última): a troca de bola que acabou de acontecer precisa aparecer mesmo antes da primeira linha.
 */
export function filtrarPernas(pernas: readonly Perna[], atores: ReadonlySet<Ator> | null, fase: number | null): Perna[] {
  const saida: Perna[] = []
  pernas.forEach((p, i) => {
    const linhas = p.linhas.filter((l) => (fase === null || l.fase === fase) && (atores === null || atores.has(atorDaLinha(l, p.papel))))
    const ultima = i === pernas.length - 1
    const doPapel = atores === null || atores.has(p.papel)
    if (linhas.length > 0 || (fase === null && doPapel && (ultima || atores !== null))) saida.push({ ...p, linhas })
  })
  return saida
}

/** Um marco à vista, ou uma sequência de passos mecânicos recolhida numa linha só ("N passos mecânicos · ver"). */
export type Bloco = { tipo: 'marco'; linha: Linha } | { tipo: 'mecanicos'; linhas: Linha[]; passos: number }

/** Quantos passos uma linha vale na contagem do bloco recolhido: cada ferramenta conta; o resto, um. */
const passosDe = (l: Linha) => (l.tipo === 'ferramentas' ? l.itens.length : 1)

/** As linhas de uma perna em blocos: os marcos soltos, e cada corrida de linhas mecânicas junta num bloco. */
export function blocosDe(linhas: readonly Linha[]): Bloco[] {
  const blocos: Bloco[] = []
  for (const l of linhas) {
    if (!ehMecanica(l)) {
      blocos.push({ tipo: 'marco', linha: l })
      continue
    }
    const ultimo = blocos.at(-1)
    if (ultimo?.tipo === 'mecanicos') {
      ultimo.linhas.push(l)
      ultimo.passos += passosDe(l)
    } else blocos.push({ tipo: 'mecanicos', linhas: [l], passos: passosDe(l) })
  }
  return blocos
}

/** As fases que começaram e ainda não terminaram (o contador vivo do separador): pela ordem das linhas. */
export function fasesEmCurso(linhas: readonly Linha[]): Set<number> {
  const abertas = new Set<number>()
  for (const l of emOrdem(linhas)) {
    if (l.tipo === 'fase-inicio') abertas.add(l.fase)
    if (l.tipo === 'fase-fim') abertas.delete(l.fase)
  }
  return abertas
}

const curta = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

/**
 * O que a perna está fazendo, numa frase curta (a Linha de passos, o status do chat): a última ferramenta ou o último marco. Texto puro
 * (sem markdown), porque a barra é uma linha só.
 */
export function descricaoDaLinha(l: Linha): string {
  switch (l.tipo) {
    case 'fala':
      return curta(l.texto.replace(/[*`_#>]/g, ''), 110)
    case 'ferramentas': {
      const u = l.itens.at(-1)
      return u ? `${u.nome}${u.alvo ? ` ${u.alvo}` : ''}` : 'ferramenta'
    }
    case 'fase-inicio':
      return `começou a fase ${l.fase} · ${l.nome}${l.retomada ? ' (retomada, resposta do techlead)' : l.tentativa > 1 ? ` (tentativa ${l.tentativa})` : ''}`
    case 'fase-fim':
      return `fase ${l.fase} terminou${l.codigo === 0 ? ': teste passou' : l.codigo === null ? '' : ': teste falhou'}`
    case 'gate':
      if (l.respondidoPor === 'prazo') return `${FRASE_DO_PRAZO} (${alvoLegivel(l)})`
      return `${quemRespondeu(l.respondidoPor, 'o Jean').replace(/^O /, 'o ')} ${l.aprovado ? 'aprovou' : 'devolveu'} (${alvoLegivel(l)})`
    case 'pergunta':
      return `perguntou: ${curta(l.texto.replace(/[*`_#>]/g, ''), 90)}`
    case 'resposta':
      if (l.respondidoPor === 'prazo') return `${FRASE_DO_PRAZO}${opcaoDoPrazo(l.texto) ? `: ${curta(opcaoDoPrazo(l.texto) as string, 90)}` : ''}`
      return `${quemRespondeu(l.respondidoPor, 'o Jean').replace(/^O /, 'o ')} respondeu: ${curta(l.texto, 90)}`
    case 'duble':
      return `dublê: ${l.cartao} · ${l.decisao}`
    case 'rodada-de-teste':
      return l.placar ? `rodada de teste medida: ${l.placar.ok} de ${l.placar.total}` : 'rodada de teste medida'
    case 'review':
      return l.final ? 'review final entregue' : 'review da fase entregue'
    case 'mecanica':
      return l.texto
    case 'conclusao':
      return 'concluiu a atividade'
    case 'agente':
      return 'acabou de receber a bola'
    case 'permissao':
      return `permissão ${l.toolName}: ${l.estado === 'pedida' ? 'espera você' : l.estado}${l.resumo ? ` · ${curta(l.resumo, 70)}` : ''}`
    case 'turno-fim':
      return l.erro ? `turno terminou com erro: ${curta(l.erro, 80)}` : l.interrompido ? 'turno interrompido' : `turno terminou${l.custoUsd !== null ? ` · US$ ${l.custoUsd.toFixed(2).replace('.', ',')}` : ''}${l.duracaoMs !== null ? ` · ${Math.round(l.duracaoMs / 1000)} s` : ''}`
  }
}

/** O status do turno em curso no fim do chat (31/10): o passo da vez numa frase e desde quando ele começou. */
export type AgoraDoChat = { fazendo: string; desde: string | undefined }

/**
 * 31/10 (Conversa): o que o Claude está fazendo agora, lido da última linha — a ferramenta que roda (o relógio conta do
 * começo dela, não do grupo), "pensando" depois de uma ferramenta que já voltou ou de uma fala dele, "lendo" depois da
 * mensagem do Jean. `null` sem linha nenhuma. Substitui a barra AGORA, que ficava fora da conversa.
 */
export function agoraDoChat(linhas: readonly Linha[]): AgoraDoChat | null {
  const l = linhas.at(-1)
  if (!l) return null
  if (l.tipo === 'ferramentas') {
    const i = l.itens.at(-1)
    if (!i) return { fazendo: 'pensando', desde: l.em }
    const inicio = i.em ?? l.em
    if (i.ok === undefined) return { fazendo: `${i.nome}${i.alvo ? ` ${i.alvo}` : ''}`, desde: inicio }
    // A ferramenta voltou e a próxima ainda não começou: o modelo está decidindo o passo seguinte.
    const fim = inicio && i.ms != null ? new Date(Date.parse(inicio) + i.ms).toISOString() : inicio
    return { fazendo: 'pensando', desde: fim }
  }
  if (l.tipo === 'fala') return { fazendo: l.ator === 'jean' ? 'lendo a sua mensagem' : 'pensando', desde: l.em }
  if (l.tipo === 'permissao' && l.estado === 'pedida') return { fazendo: `espera a sua permissão · ${l.toolName}`, desde: l.em }
  return { fazendo: descricaoDaLinha(l), desde: l.em }
}

/** Um bloco do chat: a linha solta, ou o trabalho do meio de um turno do Claude junto ("Claude conferiu N coisas"). */
export type BlocoDoChat = { tipo: 'marco'; linha: Linha } | { tipo: 'conferiu'; linhas: Linha[]; coisas: number }

const doMeioDoTurno = (l: Linha) => (l.tipo === 'ferramentas' && l.ator === 'claude') || (l.tipo === 'fala' && l.ator === 'claude' && !l.aviso && !l.anotado)

/**
 * 06/11 (atividade teste, item 4): no chat, cada turno vira UM grupo com o que o Claude fez no caminho — as ferramentas e as
 * falas de passagem ("Vou ler a SPEC…", "Agora o código…") — e a resposta, que é a última fala do turno, solta depois dele.
 * Qualquer outra linha (a mensagem do Jean, o aviso, o fim do turno, a permissão) fecha a corrida.
 */
export function blocosDoChat(linhas: readonly Linha[]): BlocoDoChat[] {
  const r: BlocoDoChat[] = []
  let corrida: Linha[] = []
  const fechar = () => {
    if (!corrida.length) return
    const ultimaFala = corrida.findLastIndex((l) => l.tipo === 'fala')
    const resposta = ultimaFala >= 0 ? corrida[ultimaFala]! : null
    const meio = corrida.filter((_, i) => i !== ultimaFala)
    const coisas = meio.reduce((s, l) => s + (l.tipo === 'ferramentas' ? l.itens.length : 0), 0)
    // Uma ferramenta sozinha, sem fala de passagem, já é o grupo dela: não precisa de outro por cima.
    if (meio.length === 1 && meio[0]!.tipo === 'ferramentas') r.push({ tipo: 'marco', linha: meio[0]! })
    else if (meio.length) r.push({ tipo: 'conferiu', linhas: meio, coisas })
    if (resposta) r.push({ tipo: 'marco', linha: resposta })
    corrida = []
  }
  for (const l of linhas) {
    if (doMeioDoTurno(l)) corrida.push(l)
    else {
      fechar()
      r.push({ tipo: 'marco', linha: l })
    }
  }
  fechar()
  return r
}
