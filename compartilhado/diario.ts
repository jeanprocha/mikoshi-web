// 06/11 (pedido do Jean, docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md no repositório mikoshi): o DIÁRIO da atividade. Um fato
// por linha, num arquivo só (`<pasta da atividade>/diario.jsonl`), juntando o que hoje mora em cinco lugares: os eventos da
// ponte, os cartões e as respostas, o chat da atividade, os arquivos de QA, triagem e plano. Cada fato já sai com o NÍVEL —
// para quem ele é:
//   1 · para o Jean: o que mudou no trabalho e o que depende dele (fase começou ou terminou, cartão, veredito, problema);
//   2 · resumo: o que um agente decidiu no caminho (fala-marco, fase acrescentada, triagem, troca de quem conduz);
//   3 · técnico: ferramentas, falas comuns do dev, mecânica.
// O nível é REGRA (aqui, pura): nada some porque um modelo achou que não importava. O redator (servidor/redator.ts) só
// reescreve o TÍTULO dos fatos marcados `redigir`, em linguagem do Jean; o texto original fica em `texto`.
//
// Os ids são estáveis entre leituras: o servidor relê tudo a cada tique e grava só o que ainda não está no arquivo.

import { alvoLegivel, opcaoDoPrazo, type Linha, quemRespondeu, voltaDepoisDaTriagem } from './linhas.ts'
import { fraseDoEncerramento, listaDeFases } from './dispensa.ts'
import { horaDaPonteParaInstante } from './horaDaPonte.ts'
import type { Fase, Pergunta, Qa, Triagem } from './tipos.ts'

export type NivelDoDiario = 1 | 2 | 3
export type FonteDoDiario = 'plataforma' | 'cartao' | 'resposta' | 'chat-jean' | 'chat-claude' | 'documento'

export type EntradaDoDiario = {
  id: string
  em: string
  nivel: NivelDoDiario
  fonte: FonteDoDiario
  /** Quem fez: po, arquiteta, techlead, executor, qa, revisor, jean, claude. */
  papel: string | null
  fase: number | null
  /** Uma frase. Depois do redator, em linguagem do Jean. */
  titulo: string
  /** O texto inteiro de onde o título saiu (cartão, fala, resumo da fase). */
  texto?: string
  /** O id do cartão, o arquivo, a rodada. */
  ref?: string
  /** O título é recorte de texto técnico: o redator deve reescrevê-lo. */
  redigir?: true
  /** O redator reescreveu o título. */
  redigido?: true
}

const PAPEL: Record<string, string> = { arquiteta: 'Arquiteta', po: 'PO', techlead: 'Techlead', qa: 'QA', executor: 'Dev', revisor: 'Revisor', jean: 'Você', claude: 'Chat', duble: 'Dublê', documentador: 'Agente de documentação' }
const papelLegivel = (p: string | null | undefined): string => (p ? (PAPEL[p] ?? p) : 'Mikoshi')

/** Texto corrido, sem markdown, cortado em `n`. */
export function curto(s: string, n: number): string {
  const t = s
    .replace(/```[a-z]*/g, '')
    .replace(/\*\*|__|^#+\s*|^>\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

const TITULO = 140

/** As entidades de HTML que chegam escapadas em textos dos agentes (`&lt;titulo&gt;`). */
function semEntidades(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
}

/** "A Arquiteta foi retomada", "O techlead foi retomado": o particípio concorda com o papel. */
const FEMININOS = new Set(['arquiteta', 'po', 'qa'])
const retomad = (papel: string | null) => (papel && FEMININOS.has(papel) ? 'retomada' : 'retomado')

/** As frases-marco que os arquivos da atividade contam por inteiro (`entradasDoDetalhe`): a fala repetiria. */
const MARCO_DO_DETALHE = /^(Veredito da QA|Pediu triagem|Respondeu a triagem)\b/

const ROTULO_DO_ALVO: Record<string, string> = { spec: 'a SPEC', plano: 'o plano', merge: 'o merge', conclusao: 'a conclusão sem merge' }

function nomeDaFase(nomes: ReadonlyMap<number, string>, n: number | null): string {
  if (n === null) return ''
  const nome = nomes.get(n)
  return nome && nome !== `Fase ${n}` ? `fase ${n} (${nome})` : `fase ${n}`
}

/** Quanto o fim de uma fase espera o resultado do teste dela antes de entrar no diário sem ele. */
export const ESPERA_DO_TESTE_MS = 60_000

export type OpcoesDasLinhas = {
  /** A hora do tique (ms). Sem ela, nada espera (leitura de arquivo pronto, testes). */
  agora?: number
  /** O texto dos achados do último review final (`atividade.json → achadosDoFinal`): o redator tira dele o que falta. */
  achadosDoReviewFinal?: readonly string[]
  /** 15/11 (avaliação de 14/11, item G-redator): o que a Arquiteta decidiu com os achados (fase acrescentada, baixa dada). Segue no texto do redator. */
  decisaoDoReviewFinal?: string
  /** 15/11 (rodada 4 da REIN): os ids (`d-1`) das documentações que o atividade.json diz serem do agente de documentação (`origem: 'agente'`). */
  documentacoesDoAgente?: readonly string[]
  /**
   * 21/11 (B4): o cartão com `conferencia: 'pedir'` ainda está escondido do dono (a conferência do chat não terminou). Sem a função, todo cartão
   * vale como já entregue (leitura de arquivo pronto, testes).
   */
  cartaoRetido?: (cartao: Pergunta) => boolean
}

/** Quanto um `documentacao-feita` sem sinal de quem escreveu espera o `documentacao-da-verdade` (que vem segundos depois) antes de entrar como da Arquiteta. */
const ESPERA_DA_VERDADE_MS = 30_000
const esperaAVerdade = (l: Extract<Linha, { tipo: 'fala' }>, agora: number | undefined, doAgente: boolean) => !!l.documentacao && !doAgente && agora !== undefined && !!l.em && agora - Date.parse(l.em) < ESPERA_DA_VERDADE_MS

/** Há fim de fase esperando o teste? O tique volta na próxima volta mesmo sem mudança nas fontes. */
export function haFimEsperandoTeste(linhas: readonly Linha[], agora: number): boolean {
  return linhas.some((l) => (l.tipo === 'fase-fim' && l.codigo === null && !!l.em && agora - Date.parse(l.em) < ESPERA_DO_TESTE_MS) || (l.tipo === 'fala' && esperaAVerdade(l, agora, false)))
}

/**
 * Os fatos das linhas do histórico (compartilhado/linhas.ts). `nomes` dá o nome da fase quando a linha só traz o número.
 * Um grupo de ferramentas só entra quando outra linha veio depois dele (enquanto é o último, ele ainda cresce).
 */
export function entradasDasLinhas(linhas: readonly Linha[], nomes: ReadonlyMap<number, string> = new Map(), opcoes: OpcoesDasLinhas = {}): EntradaDoDiario[] {
  const r: EntradaDoDiario[] = []
  const nomesVistos = new Map(nomes)
  const ultimoReviewFinal = linhas.findLastIndex((l) => l.tipo === 'review' && l.final)
  let agenteAnterior: Extract<Linha, { tipo: 'agente' }> | null = null
  linhas.forEach((l, i) => {
    if (l.tipo === 'fase-inicio') nomesVistos.set(l.fase, l.nome)
    const anterior = agenteAnterior
    if (l.tipo === 'agente') agenteAnterior = l
    if (!l.em) return
    const base = { em: l.em, fonte: 'plataforma' as const }
    switch (l.tipo) {
      case 'agente':
        // 14/11 (ponto 4, docs/AVALIACAO-PONTO-4-ROTULOS.md do repositório mikoshi): a volta do techlead depois da triagem é o fluxo normal
        // (53 das 56 "retomadas" da semana de 09/11); só o relançamento é a sessão que parou.
        if (l.motivo === 'retomada' && voltaDepoisDaTriagem(l, anterior)) r.push({ ...base, id: `agente:${l.em}`, nivel: 2, papel: l.papel, fase: null, titulo: `${papelLegivel(l.papel)} voltou depois da triagem${l.momento ? ` (${l.momento})` : ''}` })
        else if (l.motivo === 'retomada') r.push({ ...base, id: `agente:${l.em}`, nivel: 1, papel: l.papel, fase: null, titulo: `${papelLegivel(l.papel)} foi ${retomad(l.papel)}: a sessão tinha parado e foi relançada${l.momento ? ` (${l.momento})` : ''}` })
        else r.push({ ...base, id: `agente:${l.em}`, nivel: 2, papel: l.papel, fase: null, titulo: `${papelLegivel(l.papel)} assumiu${l.momento ? ` (${l.momento})` : ''}` })
        return
      case 'fase-inicio':
        // 16/11 (rodada 9): as fases que começam em paralelo ganham UMA entrada, na linha da primeira; as outras do grupo não repetem.
        if (l.paralelo && l.paralelo.length > 1) {
          if (l.fase !== l.paralelo[0]) return
          r.push({ ...base, id: `fase-inicio:${l.fase}:${l.tentativa}:${l.em}`, nivel: 1, papel: 'executor', fase: l.fase, titulo: `Começaram as fases ${listaDeFases(l.paralelo)}, em paralelo` })
          return
        }
        // 06/11 (item 11): a volta diz o porquê — o veredito da reprovação, que o redator passa para a linguagem do Jean.
        // 06/11 (quarta atividade teste): com o papel "executor" o redator escreveu "O dev devolveu a fase 2"; quem devolve é o
        // techlead, que julgou. A volta é dele; o começo da primeira tentativa continua do dev.
        r.push({
          ...base,
          id: `fase-inicio:${l.fase}:${l.tentativa}:${l.em}`,
          nivel: 1,
          papel: l.tentativa > 1 && l.motivo ? 'techlead' : 'executor',
          fase: l.fase,
          titulo: l.retomada ? `Dev retomou a fase ${l.fase} (resposta do techlead): ${l.nome}` : l.tentativa > 1 ? `Fase ${l.fase} de novo (tentativa ${l.tentativa}): ${l.nome}` : `Começou a fase ${l.fase}: ${l.nome}`,
          ...(l.tentativa > 1 && l.motivo ? { texto: `O techlead devolveu a fase ${l.fase} ao dev. Motivo: ${l.motivo}`, redigir: true as const } : {})
        })
        return
      case 'fase-fim': {
        // 08/11: a volta do dev que parou numa dúvida (ou no teste vermelho) não é o fim da fase.
        if (l.impasse === 'duvida' || l.impasse === 'vermelho') {
          r.push({ ...base, id: `fase-fim:${l.fase}:${l.em}`, nivel: 1, papel: 'executor', fase: l.fase, titulo: l.impasse === 'duvida' ? `Dev perguntou ao techlead na ${nomeDaFase(nomesVistos, l.fase)}` : `Dev parou com o teste vermelho na ${nomeDaFase(nomesVistos, l.fase)}`, ...(l.resumo.trim() ? { texto: l.resumo.trim() } : {}) })
          return
        }
        if (l.impasse) {
          r.push({ ...base, id: `fase-fim:${l.fase}:${l.em}`, nivel: 1, papel: 'executor', fase: l.fase, titulo: `Dev parou num impasse na ${nomeDaFase(nomesVistos, l.fase)} (vai à triagem)`, ...(l.resumo.trim() ? { texto: l.resumo.trim() } : {}) })
          return
        }
        // 06/11 (item 10): o resultado do teste chega uns segundos DEPOIS do fim (`teste-da-fase`), e o arquivo do diário só
        // recebe linhas novas. O fim espera o teste, até ESPERA_DO_TESTE_MS.
        if (l.codigo === null && opcoes.agora !== undefined && l.em && opcoes.agora - Date.parse(l.em) < ESPERA_DO_TESTE_MS) return
        const passou = l.codigo === null || l.codigo === 0
        r.push({ ...base, id: `fase-fim:${l.fase}:${l.em}`, nivel: 1, papel: 'executor', fase: l.fase, titulo: passou ? `Dev terminou a ${nomeDaFase(nomesVistos, l.fase)}${l.codigo === 0 ? ': o teste passou' : ''}` : `Dev terminou a ${nomeDaFase(nomesVistos, l.fase)} com o teste falhando`, ...(l.resumo.trim() ? { texto: l.resumo.trim() } : {}) })
        return
      }
      case 'fala': {
        if (l.aviso || l.anotado) return
        if (l.ator === 'jean') {
          r.push({ ...base, id: `fala:${l.em}`, nivel: 1, fonte: 'chat-jean', papel: 'jean', fase: l.fase, titulo: `Você: ${curto(l.texto, TITULO)}`, texto: l.texto })
          return
        }
        if (l.documentacao) {
          // 15/11 (rodada 4 da REIN): quem escreveu foi o agente de documentação da base da verdade, não a Arquiteta (o `documentar` é o mesmo caminho).
          // Sinal: o `documentacao-da-verdade` dos mesmos arquivos ou a `origem: 'agente'` do atividade.json. Sem sinal, espera um pouco por ele e
          // depois segue como "A Arquiteta documentou" (o `documentar` dela, sem o agente).
          const doAgente = !!l.documentacao.doAgente || (!!l.documentacao.id && !!opcoes.documentacoesDoAgente?.includes(l.documentacao.id))
          if (esperaAVerdade(l, opcoes.agora, doAgente)) return
          if (doAgente) {
            const arquivos = l.documentacao.arquivos.map((a) => curto(a, 80)).join(', ')
            r.push({ ...base, id: `marco:${l.em}`, nivel: 2, papel: 'documentador', fase: l.fase, titulo: curto(`O agente de documentação escreveu a base da verdade: ${arquivos}`, TITULO), texto: l.texto })
            return
          }
        }
        if (l.marco && !MARCO_DO_DETALHE.test(l.texto)) {
          // 06/11 (segunda atividade teste): quando o redator descarta a frase (ela citava o arquivo de teste), o título de regra
          // é o que fica — e ele saía "TESTE DECIDIDO · fase 2 · `testar.mjs` · …", com `&lt;` no lugar de `<`.
          const teste = /^TESTE DECIDIDO · fase (\d+) · `[^`]*` · `([\s\S]*)`$/.exec(l.texto.trim())
          const titulo = teste ? `Techlead decidiu o teste da fase ${teste[1]}: ${curto(semEntidades(teste[2]!), TITULO - 40)}` : curto(semEntidades(l.texto), TITULO)
          r.push({ ...base, id: `marco:${l.em}`, nivel: 2, papel: l.ator, fase: l.fase, titulo, texto: l.texto, redigir: true })
          return
        }
        r.push({ ...base, id: `fala:${l.em}:${l.ator}`, nivel: 3, papel: l.ator, fase: l.fase, titulo: curto(l.texto, TITULO), ...(l.texto.length > TITULO ? { texto: l.texto } : {}) })
        return
      }
      case 'ferramentas': {
        // Ainda é o último: o grupo cresce. Entra quando outra linha vier.
        if (i === linhas.length - 1) return
        const ultimo = l.itens.at(-1)
        const falhas = l.itens.filter((x) => x.ok === false).length
        r.push({ ...base, id: `ferramentas:${l.id}`, nivel: 3, papel: l.ator, fase: l.fase, titulo: `${papelLegivel(l.ator)}: ${l.itens.length} ${l.itens.length === 1 ? 'passo' : 'passos'}${falhas ? `, ${falhas} com falha` : ''}${ultimo ? ` (último: ${ultimo.nome}${ultimo.alvo ? ` ${curto(ultimo.alvo, 80)}` : ''})` : ''}` })
        return
      }
      case 'mecanica':
        // 14/11 (ponto 4): "Problema:" e nível 1 só para o alarme (o que parou e pede o Jean); a verificação nova e a suíte vermelha são
        // nível 2, o caminho da fase.
        r.push({ ...base, id: `mecanica:${l.em}`, nivel: l.alarme ? 1 : l.falha ? 2 : 3, papel: l.ator, fase: l.fase, titulo: l.alarme && !l.semRedator ? `Problema: ${curto(l.texto, TITULO)}` : curto(l.texto, TITULO), texto: l.texto, ...(l.alarme && !l.semRedator ? { redigir: true as const } : {}) })
        return
      case 'turno-fim':
        if (l.erro) r.push({ ...base, id: `turno-fim:${l.em}`, nivel: 1, papel: l.ator, fase: null, titulo: `Uma sessão terminou com erro: ${curto(l.erro, TITULO)}`, texto: l.erro })
        return
      case 'pergunta': {
        // 21/11 (B4): o diário dizia "Cartão para você" no instante em que o cartão abria com conferência pedida, e o chat o devolvia ao
        // agente um minuto e meio depois: o dono nunca o viu, e quem acompanha pelo diário foi enganado. Enquanto a conferência não
        // terminou, ou quando ela devolveu, o fato é outro (id próprio, para não repetir); "para você" só quando o cartão chega ao dono.
        if (l.gate && l.cartao?.conferencia === 'pedir') {
          const devolvido = linhas.some((x) => x.tipo === 'gate' && x.perguntaId === l.perguntaId && x.respondidoPor === 'chat' && !x.aprovado)
          if (devolvido || opcoes.cartaoRetido?.(l.cartao)) {
            r.push({ ...base, id: `conferencia:${l.perguntaId || l.em}`, nivel: 2, fonte: 'cartao', papel: l.ator, fase: l.fase, titulo: `Cartão na conferência do chat (${l.specJunto ? 'SPEC e plano' : 'decisão'})`, ref: l.perguntaId })
            return
          }
        }
        const titulo = l.gate ? `Cartão para você: pede o seu ok (${l.specJunto ? 'SPEC e plano' : 'decisão'})` : `Cartão para você: ${curto(l.texto, TITULO)}`
        const opcoesDoCartao = l.opcoes.length ? `\n\nOpções: ${l.opcoes.map((o) => o.rotulo).join(' · ')}` : ''
        r.push({ ...base, id: `pergunta:${l.perguntaId || l.em}`, nivel: 1, fonte: 'cartao', papel: l.ator, fase: l.fase, titulo, texto: `${l.texto.trim()}${opcoesDoCartao}${l.recomendacao ? `\n\nRecomendação: ${l.recomendacao}` : ''}`, ref: l.perguntaId, redigir: true })
        return
      }
      case 'gate':
        r.push({ ...base, id: `gate:${l.perguntaId || l.em}`, nivel: 1, fonte: 'resposta', papel: l.respondidoPor === 'duble' ? 'duble' : l.respondidoPor === 'chat' ? 'claude' : l.respondidoPor === 'prazo' ? 'arquiteta' : 'jean', fase: null, titulo: `${quemRespondeu(l.respondidoPor)} ${l.aprovado ? 'aprovou' : l.respondidoPor === 'chat' ? 'devolveu na conferência, antes de você ver,' : 'devolveu'} ${l.specJunto ? 'a SPEC e o plano' : (ROTULO_DO_ALVO[l.alvo] ?? alvoLegivel(l))}`, ...(l.texto.trim() ? { texto: l.texto.trim() } : {}), ref: l.perguntaId })
        return
      case 'resposta':
        r.push({ ...base, id: `resposta:${l.perguntaId || l.em}`, nivel: 1, fonte: 'resposta', papel: l.respondidoPor === 'duble' ? 'duble' : l.respondidoPor === 'chat' ? 'claude' : l.respondidoPor === 'prazo' ? 'arquiteta' : 'jean', fase: l.fase, titulo: l.respondidoPor === 'prazo' ? `O prazo venceu sem o Jean: a Arquiteta seguiu a recomendação${opcaoDoPrazo(l.texto) ? ` (${curto(opcaoDoPrazo(l.texto) as string, TITULO)})` : ''}` : `${quemRespondeu(l.respondidoPor)} respondeu: ${curto(l.texto, TITULO)}`, texto: l.texto, ref: l.perguntaId })
        return
      case 'duble':
        r.push({ ...base, id: `duble:${l.em}`, nivel: 2, papel: 'duble', fase: null, titulo: `O dublê decidiu no cartão ${l.cartao}: ${l.decisao}` })
        return
      case 'review': {
        const a = l.achados
        // 06/11 (item 9): "passou (1 a corrigir)" se contradizia. Com algo a corrigir, o título diz isso; o redator o reescreve
        // a partir dos achados do review final (o que falta, em palavras do Jean).
        const nome = `Review${l.final ? ' final' : ''}`
        const corrige = a?.corrige ?? 0
        const titulo =
          a && a.bloqueia > 0
            ? `${nome} achou ${a.bloqueia} ${a.bloqueia === 1 ? 'problema que bloqueia' : 'problemas que bloqueiam'}${corrige ? ` e ${corrige} a corrigir` : ''}`
            : corrige > 0
              ? `${nome} pediu correção (${corrige})`
              : `${nome} aprovou`
        const achados = i === ultimoReviewFinal && (a?.bloqueia || corrige) ? (opcoes.achadosDoReviewFinal ?? []).filter((x) => x.trim()) : []
        r.push({ ...base, id: `review:${l.em}`, nivel: l.final || (a?.bloqueia ?? 0) > 0 ? 1 : 2, papel: 'revisor', fase: l.fase, titulo, ...(achados.length ? { texto: `${titulo}. O que falta: ${achados.join(' | ')}${opcoes.decisaoDoReviewFinal ? `. Decisão da Arquiteta: ${opcoes.decisaoDoReviewFinal}` : ''}`, redigir: true as const } : {}) })
        return
      }
      case 'rodada-de-teste':
        r.push({ ...base, id: `rodada:${l.em}`, nivel: 2, papel: 'arquiteta', fase: null, titulo: `Rodada de teste medida${l.placar ? `: ${l.placar.ok} de ${l.placar.total} no gabarito` : ''}` })
        return
      case 'conclusao':
        r.push({ ...base, id: `conclusao:${l.em}`, nivel: 1, papel: 'arquiteta', fase: null, titulo: `Atividade concluída${l.custo ? ` (US$ ${l.custo.total.toFixed(2).replace('.', ',')})` : ''}${l.pendencias ? `, com ${l.pendencias} ${l.pendencias === 1 ? 'pendência' : 'pendências'}` : ''}`, ...(l.texto.trim() ? { texto: l.texto.trim() } : {}) })
        return
      case 'permissao':
        if (l.estado === 'negada') r.push({ ...base, id: `permissao:${l.id}`, nivel: 3, papel: l.ator, fase: l.fase, titulo: `Permissão negada: ${l.toolName}${l.motivo ? ` (${curto(l.motivo, 80)})` : ''}` })
        return
    }
  })
  return r
}

const QUEM_ACRESCENTOU: Record<string, string> = { qa: 'A QA', review: 'O review', triagem: 'A triagem', techlead: 'O techlead' }

/** A decisão sobre a QA que a Arquiteta grava no plano (`atividade.json → qa`). */
export type DecisaoDaQa = { exigida?: unknown; motivo?: unknown }

/** O que os arquivos da atividade dizem por inteiro: o veredito da QA, as fases acrescentadas e a triagem. */
export function entradasDoDetalhe(d: { fases?: readonly Fase[]; qa?: Qa | null; triagem?: Triagem | null; decisaoDaQa?: DecisaoDaQa | null; criterios?: number; reviewFinalEm?: string | null }): EntradaDoDiario[] {
  const r: EntradaDoDiario[] = []
  // 06/11 (item 14): sem QA, o diário dizia nada e o Jean não sabia por quê. A linha entra onde a QA entraria: depois do review final.
  if (d.decisaoDaQa && d.decisaoDaQa.exigida === false && d.reviewFinalEm) {
    const n = d.criterios ?? 0
    r.push({ id: 'qa-dispensada', em: d.reviewFinalEm, nivel: 2, fonte: 'plataforma', papel: 'arquiteta', fase: null, titulo: `QA dispensada: os testes provam ${n ? `os ${n} critérios` : 'os critérios'}`, ...(typeof d.decisaoDaQa.motivo === 'string' && d.decisaoDaQa.motivo.trim() ? { texto: d.decisaoDaQa.motivo.trim() } : {}) })
  }
  const qa = d.qa
  if (qa && qa.em) {
    // 15/11 (rodada 2 da REIN): `qa.total` e `qa.provados` são só dos critérios ENTREGUES nesta rodada (a QA herda os já provados nas
    // anteriores). "9 de 9" escondia 4 critérios sem prova; o título conta os dois e diz que o número é desta rodada.
    const falhou = qa.criterios.filter((c) => c.resultado === 'falhou')
    const semProva = qa.criterios.filter((c) => c.resultado === 'nao-provado').length
    const aSemProva = semProva ? `, ${semProva} sem prova` : ''
    const texto = qa.criterios.map((c) => `${c.id}: ${c.resultado === 'passou' ? 'passou' : c.resultado === 'falhou' ? 'FALHOU' : c.resultado === 'nao-provado' ? 'SEM PROVA' : c.resultado}${c.resultado === 'passou' ? '' : [c.oQueVi && ` — viu: ${curto(c.oQueVi, 200)}`, c.esperava && ` — esperava: ${curto(c.esperava, 200)}`].filter(Boolean).join('')}`).join('\n')
    r.push({ id: `qa:${qa.rodada}:${qa.veredito}:${qa.provados}`, em: qa.em, nivel: 1, fonte: 'plataforma', papel: 'qa', fase: null, titulo: qa.veredito === 'aprovado' ? `QA aprovou (rodada ${qa.rodada}): ${qa.provados} de ${qa.total} critérios provados` : falhou.length ? `QA reprovou (rodada ${qa.rodada}): ${falhou.length} de ${qa.total} ${falhou.length === 1 ? 'critério falhou' : 'critérios falharam'}${aSemProva}` : `QA não provou tudo (rodada ${qa.rodada}): ${qa.provados} de ${qa.total} provados nesta rodada${aSemProva}`, texto, ref: `rodada ${qa.rodada}` })
  }
  for (const f of d.fases ?? []) {
    const quem = typeof f.origem === 'string' ? QUEM_ACRESCENTOU[f.origem] : undefined
    if (!quem || !f.acrescentadaEm) continue
    r.push({ id: `fase-acrescentada:${f.numero}`, em: f.acrescentadaEm, nivel: 2, fonte: 'plataforma', papel: f.origem as string, fase: f.numero, titulo: `${quem} acrescentou a fase ${f.numero}: ${curto(f.nome, 110)}`, ...(typeof f.instrucao === 'string' ? { texto: f.instrucao } : {}), redigir: true })
  }
  const t = d.triagem
  if (t && t.em) {
    r.push({ id: `triagem:${t.id}`, em: t.em, nivel: 1, fonte: 'plataforma', papel: 'techlead', fase: t.fase, titulo: `Techlead parou e pediu decisão à Arquiteta: ${curto(t.motivo, 110)}`, texto: t.motivo, redigir: true })
    if (t.resposta) {
      const decisao = t.resposta.decisao === 'jean' ? 'levou a decisão para você' : t.resposta.decisao === 'fase' ? `abriu ${t.resposta.fases.length > 1 ? `as fases ${t.resposta.fases.join(', ')}` : `a fase ${t.resposta.fases[0] ?? ''}`}` : t.resposta.decisao === 'pendencia' ? 'registrou como pendência' : t.resposta.decisao
      r.push({ id: `triagem:${t.id}:resposta`, em: t.resposta.em ?? t.em, nivel: 2, fonte: 'plataforma', papel: 'arquiteta', fase: t.fase, titulo: t.resposta.decisao === 'encerrar' ? fraseDoEncerramento(t.resposta.fases) : `Arquiteta decidiu a triagem: ${decisao}`, ...(t.resposta.texto.trim() ? { texto: t.resposta.texto.trim() } : {}), redigir: true })
    }
  }
  return r
}

/** Um evento cru do chat da atividade (`sessoes/cp-ca-<slug>.jsonl`). */
export type EventoDoChat = { em?: string; event?: string; ator?: string; texto?: string; erro?: string; custoUsd?: unknown; contexto?: unknown; sessionId?: unknown }
/** Uma mensagem da fila do chat (`conversas/ca-<slug>/entrada.jsonl`): a do Jean, ou o aviso do acompanhamento. */
export type MensagemDaFila = { em?: string; texto?: string; origem?: string; contexto?: unknown }

const dolar = (v: number) => `US$ ${v.toFixed(2).replace('.', ',')}`

/**
 * O chat da atividade: as mensagens do Jean (a fila, sem os avisos do acompanhamento) e a RESPOSTA de cada turno do Claude — o
 * último texto antes do `turno-fim`; os textos do meio ("vou conferir…") são técnicos. Cada turno entra também com o custo
 * (nível 2), para medir o chat como conselheiro.
 */
export function entradasDoChat(eventos: readonly EventoDoChat[], fila: readonly MensagemDaFila[]): EntradaDoDiario[] {
  const r: EntradaDoDiario[] = []
  for (const m of fila) {
    // 06/11 (item 1): a mensagem que abre o chat (com `contexto`) é da plataforma, não do Jean.
    if (!m.em || !m.texto?.trim() || m.origem || m.contexto) continue
    r.push({ id: `chat-jean:${m.em}`, em: m.em, nivel: 1, fonte: 'chat-jean', papel: 'jean', fase: null, titulo: `Você no chat: ${curto(m.texto, TITULO)}`, texto: m.texto })
  }
  let textos: EventoDoChat[] = []
  let daAbertura = false
  // O turno de abertura é o que responde à mensagem de abertura SOZINHA. Desde 06/11 ela vai junto do primeiro aviso, e esse
  // turno é o do aviso — a resposta dele é para o Jean (o `contexto` do turno não distingue os dois).
  let ultimaDoJean = ''
  // 07/11 (6.3 da REIN): o `custoUsd` do turno-fim é o `total_cost_usd` do SDK, ACUMULADO na sessão do chat (0,55 → 1,45 → 1,56),
  // e o diário o mostrava como o custo da resposta. A conta recomeça numa sessão nova (outro sessionId, como na renovação).
  // 16/11: o processo que reabre (`conversa-aberta`) NÃO zera mais a conta. Desde o SDK 0.3.277 a sessão retomada continua o total
  // (o primeiro turno depois da reabertura vem com o custo da sessão inteira), então zerar fazia esse turno entrar todo como custo dele.
  // Log antigo, de quando a sessão retomada recomeçava do zero, cai na regra abaixo: valor menor que o acumulado vale inteiro.
  let sessaoDoCusto = ''
  let acumuladoDaSessao = 0
  for (const e of eventos) {
    if (e.event === 'sessao' && typeof e.sessionId === 'string' && e.sessionId !== sessaoDoCusto) {
      sessaoDoCusto = e.sessionId
      acumuladoDaSessao = 0
    }
    if (e.event === 'texto' && e.ator === 'jean') ultimaDoJean = e.texto ?? ''
    if (e.event === 'turno-inicio') {
      textos = []
      daAbertura = !ultimaDoJean.startsWith('Aviso do acompanhamento') && /acabou de nascer, e você nasceu com ela/.test(ultimaDoJean)
      ultimaDoJean = ''
    } else if (e.event === 'texto' && e.ator !== 'jean' && e.texto?.trim() && e.em) textos.push(e)
    else if (e.event === 'turno-fim') {
      const resposta = textos.at(-1)
      textos.slice(0, -1).forEach((t) => r.push({ id: `chat-claude:${t.em}`, em: t.em!, nivel: 3, fonte: 'chat-claude', papel: 'claude', fase: null, titulo: `Chat: ${curto(t.texto!, TITULO)}` }))
      // A resposta ao turno de abertura é a plataforma conversando com o chat: técnica.
      if (resposta)
        r.push(
          daAbertura
            ? { id: `chat-claude:${resposta.em}`, em: resposta.em!, nivel: 3, fonte: 'chat-claude', papel: 'claude', fase: null, titulo: `Chat (abertura): ${curto(resposta.texto!, TITULO)}` }
            : { id: `chat-claude:${resposta.em}`, em: resposta.em!, nivel: 1, fonte: 'chat-claude', papel: 'claude', fase: null, titulo: `Chat: ${curto(acaoDaResposta(resposta.texto!), TITULO)}`, texto: resposta.texto, redigir: true }
        )
      // 06/11 (item 15): o custo de cada turno, para a régua do chat — a diferença para o acumulado da sessão até o turno anterior.
      if (typeof e.custoUsd === 'number') {
        const doTurno = e.custoUsd >= acumuladoDaSessao ? e.custoUsd - acumuladoDaSessao : e.custoUsd
        acumuladoDaSessao = e.custoUsd
        if (e.em && doTurno > 0) r.push({ id: `chat-custo:${e.em}`, em: e.em, nivel: 2, fonte: 'chat-claude', papel: 'claude', fase: null, titulo: `Chat respondeu${daAbertura ? ' (abertura)' : ''} (${dolar(doTurno)})` })
      }
      textos = []
      daAbertura = false
    }
  }
  return r
}

/** O começo útil da resposta do chat: a seção "Ação recomendada", quando há; senão o texto. */
function acaoDaResposta(texto: string): string {
  const m = /^#{1,3}\s*Ação recomendada\b.*$/im.exec(texto)
  if (!m) return texto
  const resto = texto.slice(m.index + m[0].length)
  const fim = /\n#{1,3}\s/.exec(resto)
  return (fim ? resto.slice(0, fim.index) : resto).trim() || texto
}

/**
 * Um documento novo ou mudado: o PLAN.md é só acréscimo, e cada cabeçalho `## ` é uma versão ou uma mudança (revisão, fase
 * acrescentada, instrução trocada, aprovação); a SPEC muda inteira. `cabecalhos` são os `## ` do PLAN.md, na ordem.
 */
export function entradasDoPlano(todos: readonly CabecalhoDoPlano[]): EntradaDoDiario[] {
  // 15/11 (rodada 2 da REIN): o PLAN.md trouxe duas seções "Plano — revisão (12:51)" iguais (a Arquiteta gravou a mesma revisão duas vezes), e
  // o id leva o índice, então as duas viraram linha, no mesmo segundo. Seção de mesmo título e mesma hora que uma anterior é a mesma mudança.
  const cabecalhos = todos.filter((c, i) => todos.findIndex((o) => o.titulo === c.titulo && o.em === c.em) === i)
  // 06/11 (segunda atividade teste): a Arquiteta escreveu "respostas às perguntas" e "decisões técnicas" ANTES das fases, e
  // o diário chamou a primeira de "escreveu o plano". O plano é a primeira seção que lista fases; antes dela, é anotação
  // (o diário só acrescenta linhas: chamar de "plano" a seção sem fases deixaria dois "escreveu o plano").
  const comFases = cabecalhos.findIndex((c) => (c.fases ?? 0) > 0)
  const doPlano = comFases >= 0 ? comFases : cabecalhos.length
  return cabecalhos.map((c, i) => {
    const base = { id: `plano:${i}:${c.titulo}`, em: c.em, fonte: 'documento' as const, papel: 'arquiteta', fase: null, ref: 'PLAN.md' }
    // 06/11 (item 6): "Plano escrito: Plano (10:19)" não dizia nada. O que importa é quem fez e quantas fases.
    const assunto = c.titulo
      .replace(/\s*\(\d{2}:\d{2}\)/, '')
      .replace(/^Plano\s*(—|-)?\s*/, '')
      .trim()
    const fases = c.fases ? ` (${c.fases} ${c.fases === 1 ? 'fase' : 'fases'})` : ''
    if (i === doPlano) return { ...base, nivel: 1 as const, titulo: `Arquiteta escreveu o plano${fases}` }
    // A aprovação e a fase acrescentada já entram por outra fonte (o cartão respondido; o atividade.json): aqui seriam repetição.
    if (/^Plano aprovado\b/.test(c.titulo) || /^Fases?\s+acrescentadas?\b/.test(c.titulo)) return { ...base, nivel: 3 as const, titulo: `Plano: ${assunto || c.titulo}` }
    // Antes das fases: o que a Arquiteta anotou no plano (respostas, decisões); depois: uma versão nova ou uma mudança.
    if (i < doPlano) return { ...base, nivel: 2 as const, titulo: `Arquiteta anotou no plano: ${assunto || 'notas'}` }
    return { ...base, nivel: 2 as const, titulo: assunto ? `Arquiteta mudou o plano: ${assunto}${fases}` : `Arquiteta refez o plano${fases}` }
  })
}

export type CabecalhoDoPlano = { titulo: string; em: string; /** Quantas fases a seção lista (`1. [ ] **…**`), quando lista. */ fases?: number }

/**
 * Os cabeçalhos `## ` do PLAN.md. A hora de cada um é a que ele diz entre parênteses (hh:mm) no dia do arquivo; sem hora, a do
 * arquivo. 06/11 (item 6): a hora era a do relógio da VPS, em UTC; lida como Brasília, o fato caía um dia antes e fora de ordem.
 * 15/11: desde a implantação da ponte (264fb5c) ela é de Brasília; `horaDaPonteParaInstante` decide o fuso pela data do documento.
 * A que passaria da hora do arquivo é do dia anterior (a atividade virou a meia-noite).
 */
export function cabecalhosDoPlano(conteudo: string, modificadoEm: string): CabecalhoDoPlano[] {
  const limite = Date.parse(modificadoEm)
  const out: CabecalhoDoPlano[] = []
  const secoes = [...conteudo.matchAll(/^##\s+(.+)$/gm)]
  secoes.forEach((m, i) => {
    const titulo = m[1]!.trim()
    // Os cabeçalhos são de seções do plano que começam pela palavra do evento ("Plano", "Fase", "Fases"); as seções internas
    // de uma versão ("Teste final", "Critérios de aceite") não são mudança.
    if (!/^(Plano|Fase|Fases)\b/.test(titulo)) return
    const h = /\((\d{2}):(\d{2})\)/.exec(titulo)
    const em = h ? horaDaPonteParaInstante(h[1]!, h[2]!, limite) : limite
    const corpo = conteudo.slice(m.index! + m[0].length, secoes[i + 1]?.index ?? conteudo.length)
    const fases = [...corpo.matchAll(/^\d+\.\s+\[[ xX~-]\]\s+\*\*/gm)].length
    out.push({ titulo, em: new Date(em).toISOString(), ...(fases ? { fases } : {}) })
  })
  return out
}

/** Junta, tira repetidos por id (o primeiro fica) e ordena por hora. */
export function juntarEntradas(...listas: readonly (readonly EntradaDoDiario[])[]): EntradaDoDiario[] {
  const vistos = new Set<string>()
  const r: EntradaDoDiario[] = []
  for (const l of listas)
    for (const e of l) {
      if (vistos.has(e.id)) continue
      vistos.add(e.id)
      r.push(e)
    }
  return r.sort((a, b) => a.em.localeCompare(b.em))
}

/** A linha do arquivo, lida com tolerância: o que não tem a forma fica de fora. */
export function entradaDoArquivo(v: unknown): EntradaDoDiario | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.em !== 'string' || typeof o.titulo !== 'string' || (o.nivel !== 1 && o.nivel !== 2 && o.nivel !== 3)) return null
  return o as unknown as EntradaDoDiario
}

/** As entradas que cabem num passo da Linha de passos: as da fase, ou as sem fase dentro da janela da perna. */
export function entradasDoTrecho(diario: readonly EntradaDoDiario[], t: { fase: number | null; inicio: string | null; fim: string | null }, nivelMaximo: NivelDoDiario = 2): EntradaDoDiario[] {
  return diario.filter((e) => {
    if (e.nivel > nivelMaximo) return false
    if (t.fase !== null) return e.fase === t.fase
    // O que diz a fase mora na linha dela: a perna não repete.
    if (e.fase !== null) return false
    if (!t.inicio) return false
    return e.em >= t.inicio && (t.fim === null || e.em < t.fim)
  })
}
