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

import { alvoLegivel, type Linha } from './linhas.ts'
import type { Fase, Qa, Triagem } from './tipos.ts'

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

const PAPEL: Record<string, string> = { arquiteta: 'Arquiteta', po: 'PO', techlead: 'Techlead', qa: 'QA', executor: 'Dev', revisor: 'Revisor', jean: 'Você', claude: 'Chat', duble: 'Dublê' }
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

/** As frases-marco que os arquivos da atividade contam por inteiro (`entradasDoDetalhe`): a fala repetiria. */
const MARCO_DO_DETALHE = /^(Veredito da QA|Pediu triagem|Respondeu a triagem)\b/

const ROTULO_DO_ALVO: Record<string, string> = { spec: 'a SPEC', plano: 'o plano', merge: 'o merge', conclusao: 'a conclusão sem merge' }

function nomeDaFase(nomes: ReadonlyMap<number, string>, n: number | null): string {
  if (n === null) return ''
  const nome = nomes.get(n)
  return nome && nome !== `Fase ${n}` ? `fase ${n} (${nome})` : `fase ${n}`
}

/**
 * Os fatos das linhas do histórico (compartilhado/linhas.ts). `nomes` dá o nome da fase quando a linha só traz o número.
 * Um grupo de ferramentas só entra quando outra linha veio depois dele (enquanto é o último, ele ainda cresce).
 */
export function entradasDasLinhas(linhas: readonly Linha[], nomes: ReadonlyMap<number, string> = new Map()): EntradaDoDiario[] {
  const r: EntradaDoDiario[] = []
  const nomesVistos = new Map(nomes)
  linhas.forEach((l, i) => {
    if (l.tipo === 'fase-inicio') nomesVistos.set(l.fase, l.nome)
    if (!l.em) return
    const base = { em: l.em, fonte: 'plataforma' as const }
    switch (l.tipo) {
      case 'agente':
        if (l.motivo === 'retomada') r.push({ ...base, id: `agente:${l.em}`, nivel: 1, papel: l.papel, fase: null, titulo: `${papelLegivel(l.papel)} foi retomada: a sessão tinha parado${l.momento ? ` (${l.momento})` : ''}` })
        else r.push({ ...base, id: `agente:${l.em}`, nivel: 2, papel: l.papel, fase: null, titulo: `${papelLegivel(l.papel)} assumiu${l.momento ? ` (${l.momento})` : ''}` })
        return
      case 'fase-inicio':
        r.push({ ...base, id: `fase-inicio:${l.fase}:${l.tentativa}:${l.em}`, nivel: 1, papel: 'executor', fase: l.fase, titulo: l.tentativa > 1 ? `Fase ${l.fase} de novo (tentativa ${l.tentativa}): ${l.nome}` : `Começou a fase ${l.fase}: ${l.nome}` })
        return
      case 'fase-fim': {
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
        if (l.marco && !MARCO_DO_DETALHE.test(l.texto)) {
          r.push({ ...base, id: `marco:${l.em}`, nivel: 2, papel: l.ator, fase: l.fase, titulo: curto(l.texto, TITULO), texto: l.texto, redigir: true })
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
        r.push({ ...base, id: `mecanica:${l.em}`, nivel: l.falha ? 1 : 3, papel: l.ator, fase: l.fase, titulo: l.falha ? `Problema: ${curto(l.texto, TITULO)}` : curto(l.texto, TITULO), texto: l.texto, ...(l.falha ? { redigir: true as const } : {}) })
        return
      case 'turno-fim':
        if (l.erro) r.push({ ...base, id: `turno-fim:${l.em}`, nivel: 1, papel: l.ator, fase: null, titulo: `Uma sessão terminou com erro: ${curto(l.erro, TITULO)}`, texto: l.erro })
        return
      case 'pergunta': {
        const titulo = l.gate ? `Cartão para você: pede o seu ok (${l.specJunto ? 'SPEC e plano' : 'decisão'})` : `Cartão para você: ${curto(l.texto, TITULO)}`
        const opcoes = l.opcoes.length ? `\n\nOpções: ${l.opcoes.map((o) => o.rotulo).join(' · ')}` : ''
        r.push({ ...base, id: `pergunta:${l.perguntaId || l.em}`, nivel: 1, fonte: 'cartao', papel: l.ator, fase: l.fase, titulo, texto: `${l.texto.trim()}${opcoes}${l.recomendacao ? `\n\nRecomendação: ${l.recomendacao}` : ''}`, ref: l.perguntaId, redigir: true })
        return
      }
      case 'gate':
        r.push({ ...base, id: `gate:${l.perguntaId || l.em}`, nivel: 1, fonte: 'resposta', papel: l.respondidoPor === 'duble' ? 'duble' : 'jean', fase: null, titulo: `${l.respondidoPor === 'duble' ? 'O dublê' : 'Você'} ${l.aprovado ? 'aprovou' : 'devolveu'} ${l.specJunto ? 'a SPEC e o plano' : (ROTULO_DO_ALVO[l.alvo] ?? alvoLegivel(l))}`, ...(l.texto.trim() ? { texto: l.texto.trim() } : {}), ref: l.perguntaId })
        return
      case 'resposta':
        r.push({ ...base, id: `resposta:${l.perguntaId || l.em}`, nivel: 1, fonte: 'resposta', papel: l.respondidoPor === 'duble' ? 'duble' : 'jean', fase: l.fase, titulo: `${l.respondidoPor === 'duble' ? 'O dublê respondeu' : 'Você respondeu'}: ${curto(l.texto, TITULO)}`, texto: l.texto, ref: l.perguntaId })
        return
      case 'duble':
        r.push({ ...base, id: `duble:${l.em}`, nivel: 2, papel: 'duble', fase: null, titulo: `O dublê decidiu no cartão ${l.cartao}: ${l.decisao}` })
        return
      case 'review': {
        const a = l.achados
        const titulo = a && a.bloqueia > 0 ? `Review${l.final ? ' final' : ''} achou ${a.bloqueia} ${a.bloqueia === 1 ? 'problema que bloqueia' : 'problemas que bloqueiam'}${a.corrige ? ` e ${a.corrige} a corrigir` : ''}` : `Review${l.final ? ' final' : ''} passou${a && a.corrige ? ` (${a.corrige} a corrigir)` : ''}`
        r.push({ ...base, id: `review:${l.em}`, nivel: l.final || (a?.bloqueia ?? 0) > 0 ? 1 : 2, papel: 'revisor', fase: l.fase, titulo })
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

/** O que os arquivos da atividade dizem por inteiro: o veredito da QA, as fases acrescentadas e a triagem. */
export function entradasDoDetalhe(d: { fases?: readonly Fase[]; qa?: Qa | null; triagem?: Triagem | null }): EntradaDoDiario[] {
  const r: EntradaDoDiario[] = []
  const qa = d.qa
  if (qa && qa.em) {
    const falhou = qa.criterios.filter((c) => c.resultado !== 'passou')
    const texto = qa.criterios.map((c) => `${c.id}: ${c.resultado === 'passou' ? 'passou' : c.resultado === 'falhou' ? 'FALHOU' : c.resultado}${c.resultado === 'passou' ? '' : [c.oQueVi && ` — viu: ${curto(c.oQueVi, 200)}`, c.esperava && ` — esperava: ${curto(c.esperava, 200)}`].filter(Boolean).join('')}`).join('\n')
    r.push({ id: `qa:${qa.rodada}:${qa.veredito}:${qa.provados}`, em: qa.em, nivel: 1, fonte: 'plataforma', papel: 'qa', fase: null, titulo: qa.veredito === 'aprovado' ? `QA aprovou (rodada ${qa.rodada}): ${qa.provados} de ${qa.total} critérios provados` : `QA reprovou (rodada ${qa.rodada}): ${falhou.length} de ${qa.total} ${falhou.length === 1 ? 'critério falhou' : 'critérios falharam'}`, texto, ref: `rodada ${qa.rodada}` })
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
      r.push({ id: `triagem:${t.id}:resposta`, em: t.resposta.em ?? t.em, nivel: 2, fonte: 'plataforma', papel: 'arquiteta', fase: t.fase, titulo: `Arquiteta decidiu a triagem: ${decisao}`, ...(t.resposta.texto.trim() ? { texto: t.resposta.texto.trim() } : {}), redigir: true })
    }
  }
  return r
}

/** Um evento cru do chat da atividade (`sessoes/cp-ca-<slug>.jsonl`). */
export type EventoDoChat = { em?: string; event?: string; ator?: string; texto?: string; erro?: string }
/** Uma mensagem da fila do chat (`conversas/ca-<slug>/entrada.jsonl`): a do Jean, ou o aviso do acompanhamento. */
export type MensagemDaFila = { em?: string; texto?: string; origem?: string }

/**
 * O chat da atividade: as mensagens do Jean (a fila, sem os avisos do acompanhamento) e a RESPOSTA de cada turno do Claude — o
 * último texto antes do `turno-fim`; os textos do meio ("vou conferir…") são técnicos.
 */
export function entradasDoChat(eventos: readonly EventoDoChat[], fila: readonly MensagemDaFila[]): EntradaDoDiario[] {
  const r: EntradaDoDiario[] = []
  for (const m of fila) {
    if (!m.em || !m.texto?.trim() || m.origem) continue
    r.push({ id: `chat-jean:${m.em}`, em: m.em, nivel: 1, fonte: 'chat-jean', papel: 'jean', fase: null, titulo: `Você no chat: ${curto(m.texto, TITULO)}`, texto: m.texto })
  }
  let textos: EventoDoChat[] = []
  for (const e of eventos) {
    if (e.event === 'turno-inicio') textos = []
    else if (e.event === 'texto' && e.ator !== 'jean' && e.texto?.trim() && e.em) textos.push(e)
    else if (e.event === 'turno-fim') {
      const resposta = textos.at(-1)
      textos.slice(0, -1).forEach((t) => r.push({ id: `chat-claude:${t.em}`, em: t.em!, nivel: 3, fonte: 'chat-claude', papel: 'claude', fase: null, titulo: `Chat: ${curto(t.texto!, TITULO)}` }))
      if (resposta) r.push({ id: `chat-claude:${resposta.em}`, em: resposta.em!, nivel: 1, fonte: 'chat-claude', papel: 'claude', fase: null, titulo: `Chat: ${curto(acaoDaResposta(resposta.texto!), TITULO)}`, texto: resposta.texto, redigir: true })
      textos = []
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
export function entradasDoPlano(cabecalhos: readonly { titulo: string; em: string }[]): EntradaDoDiario[] {
  return cabecalhos.map((c, i) => ({ id: `plano:${i}:${c.titulo}`, em: c.em, nivel: i === 0 ? 1 : 2, fonte: 'documento' as const, papel: 'arquiteta', fase: null, titulo: i === 0 ? `Plano escrito: ${c.titulo}` : `Plano mudou: ${c.titulo}`, ref: 'PLAN.md' }))
}

/** Os cabeçalhos `## ` do PLAN.md. A hora de cada um é a que ele diz entre parênteses (hh:mm) no dia do arquivo; sem hora, a do arquivo. */
export function cabecalhosDoPlano(conteudo: string, modificadoEm: string): { titulo: string; em: string }[] {
  const dia = modificadoEm.slice(0, 10)
  const out: { titulo: string; em: string }[] = []
  for (const m of conteudo.matchAll(/^##\s+(.+)$/gm)) {
    const titulo = m[1]!.trim()
    // Os cabeçalhos são de seções do plano que começam pela palavra do evento ("Plano", "Fase", "Fases"); as seções internas
    // de uma versão ("Teste final", "Critérios de aceite") não são mudança.
    if (!/^(Plano|Fase|Fases)\b/.test(titulo)) continue
    const h = /\((\d{2}):(\d{2})\)/.exec(titulo)
    // A hora é de Brasília no dia do arquivo; a que passaria da hora do arquivo é do dia anterior (a atividade virou a meia-noite).
    let em = h ? Date.parse(`${dia}T${h[1]}:${h[2]}:00-03:00`) : Date.parse(modificadoEm)
    if (em > Date.parse(modificadoEm)) em -= 24 * 60 * 60_000
    out.push({ titulo, em: new Date(em).toISOString() })
  }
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
