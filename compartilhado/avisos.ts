// 02/11 (pedido do Jean): a conversa da atividade ACOMPANHA a atividade. Até 01/11 ela só falava quando o Jean escrevia (o
// andamento era só da Linha de passos); agora o servidor junta o que aconteceu de importante — um ok pedido, uma pergunta, algo
// que deu errado, uma decisão, o andamento por cima — e manda à conversa como AVISO, que o Claude avalia e responde com uma ação
// recomendada. Aqui fica a regra, pura: o que vira fato, o que é urgente e quando juntar. O servidor só lê os arquivos e grava a
// fila (servidor/acompanhamento.ts).

import { type Linha } from './linhas.ts'
import { opcoesDe } from './opcoes.ts'
import { alvoDoGate, ehGate, type Pergunta } from './tipos.ts'

export type TipoDoFato = 'gate' | 'pergunta' | 'erro' | 'decisao' | 'andamento' | 'conclusao'

/** Uma coisa que aconteceu e o Jean deve saber. `chave` é estável entre leituras (o mesmo fato não avisa duas vezes). */
export type Fato = { chave: string; tipo: TipoDoFato; texto: string; urgente: boolean }

/** O fato com a hora em que o acompanhamento o viu (é dela que o "juntar" conta: o relógio dos eventos pode vir de outra máquina). */
export type FatoVisto = Fato & { visto: string }

export type EstadoDoAcompanhamento = {
  /** Quando o acompanhamento começou (o nascimento da atividade): o que veio antes não é notícia. */
  desde: string
  /** As chaves já vistas (avisadas ou na fila). */
  vistos: string[]
  /** Os fatos vistos e ainda não mandados. */
  pendentes: FatoVisto[]
  /** O último aviso mandado; `null` antes do primeiro. */
  ultimoEnvio: string | null
}

/** O que cair junto de um urgente em até 1 minuto vai no mesmo aviso (uma fase que falha costuma trazer o review e a troca de agente). */
export const JUNTAR_MS = 60_000
/** O andamento (o que não é urgente) sai no máximo a cada 10 minutos: é a visão por cima, o passo a passo é da Linha de passos. */
export const RESUMO_MS = 10 * 60_000

const ROTULO_DO_GATE = { spec: 'o ok da SPEC', plano: 'o ok do plano', merge: 'o ok do merge', conclusao: 'o ok para concluir sem merge' } as const
const PAPEL: Record<string, string> = { arquiteta: 'a Arquiteta', po: 'a PO', techlead: 'o techlead', qa: 'a QA', executor: 'o dev', revisor: 'o revisor' }

const curto = (s: string, n: number): string => {
  // O resumo de uma fase vem em markdown (negrito, títulos, listas): no item do aviso vira texto corrido.
  const t = s.replace(/\*\*|__|^#+\s*/gm, '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

const dinheiro = (v: number | null): string => (v === null ? '' : `US$ ${v.toFixed(2).replace('.', ',')}`)

const minutos = (ms: number | null): string => (ms === null ? '' : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`)

/** A pergunta aberta da atividade (o `.pergunta.json` do projeto) como fato: um gate ou uma pergunta, sempre urgente. */
export function fatoDaPergunta(p: Pergunta): Fato {
  const opcoes = opcoesDe(p.opcoes).map((o) => o.rotulo)
  const quem = p.ator && PAPEL[p.ator] ? PAPEL[p.ator] : 'a Arquiteta'
  const partes = [
    ehGate(p.tipo) ? `${quem} pede ${ROTULO_DO_GATE[alvoDoGate(p.tipo)]}.` : `${quem} pergunta.`,
    p.texto.trim() ? `Texto: "${curto(p.texto, 700)}"` : '',
    opcoes.length ? `Opções: ${opcoes.join(' | ')}.` : '',
    p.recomendacao ? `Recomendação de quem perguntou: ${p.recomendacao}.` : ''
  ]
  return { chave: `pergunta:${p.id}`, tipo: ehGate(p.tipo) ? 'gate' : 'pergunta', texto: partes.filter(Boolean).join(' '), urgente: true }
}

/**
 * Os fatos das linhas da atividade a partir de `desde` (linhas sem hora ficam de fora: não dá para saber se são novas). Só o que
 * importa por cima: falha, decisão, troca de quem conduz, fase concluída, rodada de teste e a conclusão — as ferramentas, as falas
 * comuns e as mecânicas sem falha são da Linha de passos.
 */
export function fatosDasLinhas(linhas: readonly Linha[], desde: string): Fato[] {
  const r: Fato[] = []
  const nomes = new Map<number, string>()
  for (const l of linhas) {
    if (l.tipo === 'fase-inicio') nomes.set(l.fase, l.nome)
    if (!l.em || l.em < desde) continue
    const fase = (n: number | null) => {
      if (n === null) return ''
      const nome = nomes.get(n)
      return nome && nome !== `Fase ${n}` ? `Fase ${n} (${nome})` : `Fase ${n}`
    }
    switch (l.tipo) {
      case 'fase-fim': {
        const medida = [minutos(l.ms), dinheiro(l.custoUsd)].filter(Boolean).join(', ')
        if (l.codigo !== null && l.codigo !== 0)
          r.push({ chave: `fase-fim:${l.fase}:${l.em}`, tipo: 'erro', urgente: true, texto: `${fase(l.fase)} terminou com o teste FALHANDO (código ${l.codigo}${l.comando ? `, \`${curto(l.comando, 120)}\`` : ''}). ${curto(l.resumo, 300)}` })
        // Fase que passou é andamento: o resumo do dev é passo a passo e fica na Linha de passos.
        else r.push({ chave: `fase-fim:${l.fase}:${l.em}`, tipo: 'andamento', urgente: false, texto: `${fase(l.fase)} concluída${medida ? ` (${medida})` : ''}.` })
        break
      }
      case 'mecanica':
        if (l.falha) r.push({ chave: `mecanica:${l.em}`, tipo: 'erro', urgente: true, texto: `${PAPEL[l.ator] ?? l.ator}${l.fase !== null ? `, na ${fase(l.fase)}` : ''}: ${curto(l.texto, 300)}` })
        break
      case 'turno-fim':
        if (l.erro) r.push({ chave: `turno-fim:${l.em}`, tipo: 'erro', urgente: true, texto: `um turno terminou com erro: ${curto(l.erro, 300)}` })
        break
      case 'review':
        if (l.achados && l.achados.bloqueia > 0)
          r.push({ chave: `review:${l.em}`, tipo: 'erro', urgente: true, texto: `o review${l.final ? ' final' : ''} BLOQUEOU: ${l.achados.bloqueia} achado(s) que bloqueiam, ${l.achados.corrige} a corrigir.` })
        else if (l.final) r.push({ chave: `review:${l.em}`, tipo: 'andamento', urgente: false, texto: `review final passou${l.achados ? ` (${l.achados.corrige} a corrigir, ${l.achados.nit} detalhes)` : ''}.` })
        break
      case 'gate':
        r.push({ chave: `gate:${l.perguntaId || l.em}`, tipo: 'decisao', urgente: false, texto: `${ROTULO_DO_GATE[l.alvo]} foi ${l.aprovado ? 'DADO' : 'NEGADO (devolvido)'} ${l.respondidoPor === 'duble' ? 'pelo dublê' : 'pelo Jean'}${l.texto.trim() ? `: "${curto(l.texto, 300)}"` : ''}.` })
        break
      case 'resposta':
        r.push({ chave: `resposta:${l.perguntaId || l.em}`, tipo: 'decisao', urgente: false, texto: `pergunta respondida ${l.respondidoPor === 'duble' ? 'pelo dublê' : 'pelo Jean'}: "${curto(l.texto, 300)}".` })
        break
      case 'duble':
        r.push({ chave: `duble:${l.em}`, tipo: 'decisao', urgente: false, texto: `o dublê decidiu no cartão ${l.cartao}: ${l.decisao}.` })
        break
      case 'agente': {
        const quem = PAPEL[l.papel] ?? l.papel
        if (l.motivo === 'retomada') r.push({ chave: `agente:${l.em}`, tipo: 'erro', urgente: false, texto: `${quem} foi RETOMADA${l.momento ? ` (${l.momento})` : ''}: a sessão tinha parado e o vigia a chamou de volta.` })
        else r.push({ chave: `agente:${l.em}`, tipo: 'andamento', urgente: false, texto: `${quem} assumiu${l.momento ? ` (${l.momento})` : ''}.` })
        break
      }
      case 'fala':
        // As falas-marco de quem conduz são as decisões dele ao longo do caminho (triagem, replanejamento, achado).
        if (l.marco && l.ator !== 'jean' && l.ator !== 'claude') r.push({ chave: `marco:${l.em}`, tipo: 'decisao', urgente: false, texto: `${PAPEL[l.ator] ?? l.ator}: ${curto(l.texto, 400)}` })
        break
      case 'rodada-de-teste':
        r.push({ chave: `rodada:${l.em}`, tipo: 'andamento', urgente: false, texto: `rodada de teste medida${l.placar ? `: ${l.placar.ok} de ${l.placar.total} no gabarito` : ''}.` })
        break
      case 'conclusao':
        r.push({ chave: `conclusao:${l.em}`, tipo: 'conclusao', urgente: true, texto: `a atividade CONCLUIU${l.custo ? ` (${dinheiro(l.custo.total)})` : ''}${l.pendencias ? `, com ${l.pendencias} pendência(s) registrada(s)` : ''}. ${curto(l.texto, 400)}` })
        break
    }
  }
  return r
}

/**
 * Um tique: junta os fatos novos aos pendentes e decide se é hora de mandar. Urgente sai quando ninguém novo chegou há
 * `JUNTAR_MS`; o resto, quando também passaram `RESUMO_MS` desde o último aviso. Uma pergunta que já não está aberta (o Jean
 * respondeu antes do aviso sair) cai da fila: a resposta dela vira a decisão. Devolve o estado novo e o que mandar (ou `null`).
 */
export function tique(estado: EstadoDoAcompanhamento, fatos: readonly Fato[], aberta: string | null, agora: Date): { estado: EstadoDoAcompanhamento; enviar: FatoVisto[] | null } {
  const vistos = new Set(estado.vistos)
  const visto = agora.toISOString()
  const novos = fatos.filter((f) => !vistos.has(f.chave)).map((f) => ({ ...f, visto }))
  for (const f of novos) vistos.add(f.chave)
  const pendentes = [...estado.pendentes, ...novos].filter((f) => !f.chave.startsWith('pergunta:') || f.chave === `pergunta:${aberta}`)
  const proximo: EstadoDoAcompanhamento = { ...estado, vistos: [...vistos], pendentes }
  if (!pendentes.length) return { estado: proximo, enviar: null }
  const t = agora.getTime()
  const ultimoVisto = Math.max(...pendentes.map((f) => Date.parse(f.visto)))
  const calmo = t - ultimoVisto >= JUNTAR_MS
  const urgente = pendentes.some((f) => f.urgente)
  const desdeOUltimo = t - Date.parse(estado.ultimoEnvio ?? estado.desde)
  if (calmo && (urgente || desdeOUltimo >= RESUMO_MS)) return { estado: { ...proximo, pendentes: [], ultimoEnvio: visto }, enviar: pendentes }
  return { estado: proximo, enviar: null }
}

const ROTULO_DO_TIPO: Record<TipoDoFato, string> = { gate: 'PEDE SEU OK', pergunta: 'PERGUNTA', erro: 'ALGO DEU ERRADO', decisao: 'DECISÃO', andamento: 'ANDAMENTO', conclusao: 'CONCLUSÃO' }
const ORDEM: TipoDoFato[] = ['gate', 'pergunta', 'erro', 'conclusao', 'decisao', 'andamento']

/** O texto do aviso que entra na conversa: a primeira linha é o cabeçalho (a tela o mostra na faixa), depois um item por fato, do mais urgente ao andamento. */
export function textoDoAviso(fatos: readonly Fato[]): string {
  // Dez minutos de uma atividade animada são muitas falas-marco: o urgente vai inteiro; do resto, só os últimos (é a visão por cima).
  const resto = fatos.filter((f) => !f.urgente)
  const cortados = Math.max(0, resto.length - TETO_DO_RESTO)
  const ficam = [...fatos.filter((f) => f.urgente), ...resto.slice(cortados)]
  const ordenados = ficam.sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo))
  const tipos = [...new Set(ordenados.map((f) => f.tipo))]
  return [
    `Aviso do acompanhamento: ${tipos.map((t) => ROTULO_DO_TIPO[t].toLowerCase()).join(', ')}.`,
    '',
    ...ordenados.map((f) => `- **${ROTULO_DO_TIPO[f.tipo]}** — ${f.texto}`),
    ...(cortados ? [`- (mais ${cortados} de andamento e decisões antes destes: estão na Linha de passos)`] : [])
  ].join('\n')
}

/** Quantos fatos não urgentes cabem num aviso. */
export const TETO_DO_RESTO = 12
