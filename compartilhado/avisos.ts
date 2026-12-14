// 02/11 (pedido do Jean): a conversa da atividade ACOMPANHA a atividade. Até 01/11 ela só falava quando o Jean escrevia (o
// andamento era só da Linha de passos); agora o servidor junta o que aconteceu de importante — um ok pedido, uma pergunta, algo
// que deu errado, uma decisão, o andamento por cima — e manda à conversa como AVISO, que o Claude avalia e responde com uma ação
// recomendada. Aqui fica a regra, pura: o que vira fato, o que é urgente e quando juntar. O servidor só lê os arquivos e grava a
// fila (servidor/acompanhamento.ts).

import { origemDaFase } from './agentes.ts'
import { descricaoDoCartao } from './cartao.ts'
import { rotuloDaDecisao } from './dispensa.ts'
import { type Linha, opcaoDoPrazo, voltaDepoisDaTriagem } from './linhas.ts'
import { alvoDoGate, ehGate, type Fase, type Pergunta, type Qa, type Triagem } from './tipos.ts'

/** `qa`, `triagem` e `correcao` (fase acrescentada pela QA, pelo review ou pela triagem) entraram no lote de 02/11 (C2). */
export type TipoDoFato = 'gate' | 'pergunta' | 'erro' | 'publicacao' | 'qa' | 'triagem' | 'correcao' | 'decisao' | 'andamento' | 'conclusao'

/**
 * C3 (02/11): só o que pede avaliação acorda o modelo. Decisão e andamento sozinhos ficam ANOTADOS na conversa (uma linha de
 * sistema, sem turno) e vão junto no próximo aviso que abrir turno — antes, cada resumo de andamento custava um turno do Opus.
 */
// 06/11 (S5 de docs/AVALIACAO-VISIBILIDADE-ATIVIDADE.md, repositório mikoshi): o chat virou CONSELHEIRO — só o cartão que espera
// o Jean (ok ou pergunta) acorda o modelo. Erro, QA, triagem, publicação e conclusão o Jean lê no diário e na Linha de passos;
// aqui eles ficam anotados e vão junto no próximo aviso. Na 6.2 da REIN o chat custou US$ 19,82 acordando a cada fato.
export const acordaOModelo = (f: Pick<Fato, 'tipo'>): boolean => f.tipo === 'gate' || f.tipo === 'pergunta'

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
  /** O último aviso mandado (ou anotação feita); `null` antes do primeiro. */
  ultimoEnvio: string | null
  /** C3: os fatos já anotados na conversa sem acordar o modelo, que vão junto no próximo aviso. Estado de antes de 02/11 não tem. */
  anotados?: FatoVisto[]
}

/** O que cair junto de um urgente em até 1 minuto vai no mesmo aviso (uma fase que falha costuma trazer o review e a troca de agente). */
export const JUNTAR_MS = 60_000
/** O andamento (o que não é urgente) sai no máximo a cada 10 minutos: é a visão por cima, o passo a passo é da Linha de passos. */
export const RESUMO_MS = 10 * 60_000
/**
 * 04/11: até aqui o cartão vai inteiro no aviso. Cortado em 700 caracteres, 23 dos 26 cartões do Serviço chegavam pela metade e o chat gastava
 * ferramentas para reler o que já estava pronto. O maior teve 17 mil: o resto ele lê no arquivo do cartão.
 */
export const TETO_DO_CARTAO_NO_AVISO = 6_000

const ROTULO_DO_GATE = { spec: 'o ok da SPEC', plano: 'o ok do plano', merge: 'o ok do merge', conclusao: 'o ok para concluir sem merge' } as const
const PAPEL: Record<string, string> = { arquiteta: 'a Arquiteta', po: 'a PO', techlead: 'o techlead', qa: 'a QA', executor: 'o dev', revisor: 'o revisor' }

const curto = (s: string, n: number): string => {
  // O resumo de uma fase vem em markdown (negrito, títulos, listas): no item do aviso vira texto corrido.
  // Bloco de código vira código em linha: três crases soltas no meio da frase quebrariam o markdown do aviso.
  const t = s.replace(/```[a-z]*/g, '`').replace(/\*\*|__|^#+\s*/gm, '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

const dinheiro = (v: number | null): string => (v === null ? '' : `US$ ${v.toFixed(2).replace('.', ',')}`)

const minutos = (ms: number | null): string => (ms === null ? '' : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`)

/**
 * 14/11 (ponto 3 da avaliação da semana, mudança 1; repositório mikoshi): o que abre o aviso de um ok em conferência. A regra do chat
 * (`ponte/conversa-projeto.mjs`) procura esta frase.
 */
export const AVISO_DA_CONFERENCIA =
  'CONFERÊNCIA — este cartão ainda NÃO foi ao Jean. Se há o que o emissor deve corrigir antes, recomende "Devolver com comentário" com os pontos numerados no comentário: a devolução vai ao emissor sem o Jean ver, uma vez, e ele recebe o cartão corrigido com os seus pontos e a resposta. Nada a corrigir: recomende ao Jean como sempre.'

/** O texto do cartão sem mexer em nada: o chat confere comando e parâmetro, e a forma importa. */
function textoDoCartao(texto: string): string {
  const t = texto.trim()
  return t.length > TETO_DO_CARTAO_NO_AVISO ? `${t.slice(0, TETO_DO_CARTAO_NO_AVISO)}… (cortado: o cartão inteiro está no \`.pergunta.json\` do projeto)` : t
}

/**
 * A pergunta aberta da atividade (o `.pergunta.json` do projeto) como fato: um gate ou uma pergunta, sempre urgente. C1 (02/11):
 * leva o cartão como ele é — id, tipo, natureza, os botões exatos e o que o texto livre faz —, para a Conversa recomendar um
 * clique que existe (ela recomendou "colar no cartão" num cartão que só tinha botões).
 */
export function fatoDaPergunta(p: Pergunta, paraConferir: string | null = null): Fato {
  const quem = p.ator && PAPEL[p.ator] ? PAPEL[p.ator] : 'a Arquiteta'
  const c = p.conferenciaDoChat
  const partes = [
    // 14/11 (ponto 3 da avaliação da semana, mudança 1): o primeiro cartão de um ok passa pelo chat antes do Jean.
    p.conferencia === 'pedir' && ehGate(p.tipo) ? AVISO_DA_CONFERENCIA : '',
    ehGate(p.tipo) ? `${quem} pede ${p.tipo === 'gate-plano' && p.spec ? 'o ok da SPEC e do plano (um ok só)' : ROTULO_DO_GATE[alvoDoGate(p.tipo)]}.` : `${quem} pergunta.`,
    p.texto.trim() ? `Texto: "${textoDoCartao(p.texto)}"` : '',
    c ? `Este cartão já passou pela sua conferência: você devolveu "${curto(c.pontos, 1200)}" e ${c.quem} respondeu "${curto(c.resposta, 1200)}". Agora é o Jean: confira se a resposta resolve e recomende como sempre.` : '',
    p.recomendacao ? `Recomendação de quem perguntou: ${p.recomendacao}.` : '',
    descricaoDoCartao(p),
    // 15/11 (E2): o que a web mediu na pasta da atividade, só no ok do merge (servidor/para-conferir.ts).
    paraConferir ?? ''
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
  // 14/11 (ponto 4): a retomada depois da triagem é a volta normal do techlead; só o relançamento é a sessão que parou.
  let agenteAnterior: Extract<Linha, { tipo: 'agente' }> | null = null
  for (const l of linhas) {
    if (l.tipo === 'fase-inicio') nomes.set(l.fase, l.nome)
    const anterior = agenteAnterior
    if (l.tipo === 'agente') agenteAnterior = l
    if (!l.em || l.em < desde) continue
    const fase = (n: number | null) => {
      if (n === null) return ''
      const nome = nomes.get(n)
      return nome && nome !== `Fase ${n}` ? `Fase ${n} (${nome})` : `Fase ${n}`
    }
    switch (l.tipo) {
      case 'fase-fim': {
        const medida = [minutos(l.ms), dinheiro(l.custoUsd)].filter(Boolean).join(', ')
        // 08/11: a volta do dev que parou numa dúvida (ou no teste vermelho) não conclui a fase: o techlead responde e o mesmo dev continua.
        if (l.impasse === 'duvida' || l.impasse === 'vermelho') {
          r.push({ chave: `fase-fim:${l.fase}:${l.em}`, tipo: 'andamento', urgente: false, texto: `${fase(l.fase)}: o dev parou ${l.impasse === 'duvida' ? 'com uma dúvida' : 'com o teste vermelho'} e devolveu ao techlead${medida ? ` (${medida})` : ''} — ${curto(l.resumo.replace(/^DÚVIDA do dev \([^)]*\):\s*/, ''), 240)}` })
          break
        }
        // 14/11 (ponto 4, docs/AVALIACAO-PONTO-4-ROTULOS.md do repositório mikoshi): impasse e teste vermelho são o ciclo do techlead e do
        // dev, não "algo deu errado" — eram 14 dos 141 alarmes falsos da semana de 09/11.
        if (l.impasse) {
          r.push({ chave: `fase-fim:${l.fase}:${l.em}`, tipo: 'triagem', urgente: false, texto: `${fase(l.fase)} parou num impasse e vai à triagem${medida ? ` (${medida})` : ''}: ${curto(l.resumo, 240)}` })
          break
        }
        if (l.codigo !== null && l.codigo !== 0)
          r.push({ chave: `fase-fim:${l.fase}:${l.em}`, tipo: 'andamento', urgente: false, texto: `${fase(l.fase)} terminou com o teste falhando (código ${l.codigo}${l.comando ? `, \`${curto(l.comando, 120)}\`` : ''}): volta ao techlead. ${curto(l.resumo, 300)}` })
        // Fase que passou é andamento: o resumo do dev é passo a passo e fica na Linha de passos.
        else r.push({ chave: `fase-fim:${l.fase}:${l.em}`, tipo: 'andamento', urgente: false, texto: `${fase(l.fase)} concluída${medida ? ` (${medida})` : ''}.` })
        break
      }
      case 'mecanica':
        // 14/11 (ponto 4): só o alarme (erro de processo, login, teto de trocas, publicação não provada) é "algo deu errado". A verificação
        // nova e a suíte vermelha (58 dos 141 da semana) são andamento: a fase as corrige, e a marca vermelha fica na Linha de passos.
        if (l.alarme) r.push({ chave: `mecanica:${l.em}`, tipo: 'erro', urgente: true, texto: `${PAPEL[l.ator] ?? l.ator}${l.fase !== null ? `, na ${fase(l.fase)}` : ''}: ${curto(l.texto, 300)}` })
        else if (l.falha) r.push({ chave: `mecanica:${l.em}`, tipo: 'andamento', urgente: false, texto: `${PAPEL[l.ator] ?? l.ator}${l.fase !== null ? `, na ${fase(l.fase)}` : ''}: ${curto(l.texto, 300)}` })
        break
      case 'turno-fim':
        if (l.erro) r.push({ chave: `turno-fim:${l.em}`, tipo: 'erro', urgente: true, texto: `um turno terminou com erro: ${curto(l.erro, 300)}` })
        break
      case 'review':
        // 14/11 (ponto 4): o review que bloqueia é o review fazendo o trabalho dele — vira fase de correção, não erro.
        if (l.achados && l.achados.bloqueia > 0)
          r.push({ chave: `review:${l.em}`, tipo: 'correcao', urgente: false, texto: `o review${l.final ? ' final' : ''} pediu correção: ${l.achados.bloqueia} achado(s) que bloqueiam, ${l.achados.corrige} a corrigir.` })
        // 15/11: "passou" só com corrige e bloqueia zerados; com corrige > 0 o review final pediu correção (a fase de correção nasce dele).
        else if (l.final && l.achados && l.achados.corrige > 0) r.push({ chave: `review:${l.em}`, tipo: 'correcao', urgente: false, texto: `o review final pediu correção: ${l.achados.corrige} a corrigir.` })
        else if (l.final) r.push({ chave: `review:${l.em}`, tipo: 'andamento', urgente: false, texto: `review final passou${l.achados ? ` (${l.achados.nit} detalhes)` : ''}.` })
        break
      case 'gate':
        r.push({ chave: `gate:${l.perguntaId || l.em}`, tipo: 'decisao', urgente: false, texto: `${l.specJunto ? 'o ok da SPEC e do plano' : ROTULO_DO_GATE[l.alvo]} foi ${l.aprovado ? 'DADO' : 'NEGADO (devolvido)'} ${l.respondidoPor === 'duble' ? 'pelo dublê' : l.respondidoPor === 'chat' ? 'pelo chat, na conferência antes do Jean' : 'pelo Jean'}${l.texto.trim() ? `: "${curto(l.texto, 300)}"` : ''}.` })
        break
      case 'resposta':
        // 14/12: o prazo da pergunta venceu e a Arquiteta seguiu a recomendação sem o Jean. É o único `resposta` urgente: ele precisa saber na hora
        // (e o push sai por `avisosPendentes`, em servidor/acompanhamento.ts) para devolver o merge ou mandar um recado se discordar.
        if (l.respondidoPor === 'prazo') {
          r.push({ chave: `resposta:${l.perguntaId || l.em}`, tipo: 'decisao', urgente: true, texto: `a Arquiteta seguiu a recomendação sem a sua resposta (o prazo venceu): ${opcaoDoPrazo(l.texto) ? `"${curto(opcaoDoPrazo(l.texto) as string, 300)}"` : `"${curto(l.texto, 300)}"`}. A decisão vai em destaque no cartão do merge; para mudar, mande um recado à atividade.` })
          break
        }
        r.push({ chave: `resposta:${l.perguntaId || l.em}`, tipo: 'decisao', urgente: false, texto: `pergunta respondida ${l.respondidoPor === 'duble' ? 'pelo dublê' : l.respondidoPor === 'chat' ? 'pelo chat, na conferência antes do Jean' : 'pelo Jean'}: "${curto(l.texto, 300)}".` })
        break
      case 'duble':
        r.push({ chave: `duble:${l.em}`, tipo: 'decisao', urgente: false, texto: `o dublê decidiu no cartão ${l.cartao}: ${l.decisao}.` })
        break
      case 'agente': {
        const quem = PAPEL[l.papel] ?? l.papel
        // 14/11 (ponto 4): a ponte marca "retomada" em dois casos (ponte-arquiteta.mjs): a volta do techlead depois da triagem, no mesmo
        // processo (53 de 56 na semana de 09/11), e o relançamento da mesma perna (a sessão parou: as outras 3 foram o login expirado).
        if (l.motivo === 'retomada' && voltaDepoisDaTriagem(l, anterior)) r.push({ chave: `agente:${l.em}`, tipo: 'andamento', urgente: false, texto: `${quem} voltou depois da triagem${l.momento ? ` (${l.momento})` : ''}.` })
        else if (l.motivo === 'retomada') r.push({ chave: `agente:${l.em}`, tipo: 'erro', urgente: false, texto: `a sessão ${/^[oa] /.test(quem) ? `d${quem}` : `de ${quem}`} tinha parado e foi relançada${l.momento ? ` (${l.momento})` : ''}.` })
        else r.push({ chave: `agente:${l.em}`, tipo: 'andamento', urgente: false, texto: `${quem} assumiu${l.momento ? ` (${l.momento})` : ''}.` })
        break
      }
      case 'fala':
        // As falas-marco de quem conduz são as decisões dele ao longo do caminho (triagem, replanejamento, achado).
        // O veredito da QA e a triagem chegam por inteiro pelos arquivos (`fatosDoDetalhe`): a frase-marco deles repetiria.
        if (l.marco && l.ator !== 'jean' && l.ator !== 'claude' && !MARCO_DO_DETALHE.test(l.texto)) {
          const urgente = MARCO_URGENTE.exec(l.texto)
          if (urgente) r.push({ chave: `marco:${l.em}`, tipo: urgente[1] ? 'publicacao' : 'erro', urgente: true, texto: curto(l.texto, 600) })
          else r.push({ chave: `marco:${l.em}`, tipo: 'decisao', urgente: false, texto: `${PAPEL[l.ator] ?? l.ator}: ${curto(l.texto, 400)}` })
        }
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

/** As frases-marco (compartilhado/linhas.ts) dos eventos que `fatosDoDetalhe` já conta pelos arquivos. */
const MARCO_DO_DETALHE = /^(Veredito da QA|Pediu triagem|Respondeu a triagem)\b/
/**
 * 04/11: as frases-marco que acordam o chat. A publicação sem cartão, em especial: era no cartão que o chat barrava plano errado, então agora ele
 * confere logo depois de rodar. O grupo 1 só casa a publicação; o resto é erro.
 */
const MARCO_URGENTE = /^(?:(Publicação em .* sem novo cartão)|Reload em .* falhou|Documentação de fundo falhou)/

const RESULTADO_DO_CRITERIO: Record<string, string> = { passou: 'passou', falhou: 'FALHOU', 'nao-testavel-aqui': 'não testável aqui', 'nao-provado': 'sem prova' }
const QUEM_ACRESCENTOU: Record<string, string> = { qa: 'a QA', review: 'o review final', triagem: 'a triagem' }

/**
 * C2 (02/11): o que os arquivos da atividade dizem e o histórico só resume — o veredito da QA por critério (`qa.json`), as fases
 * que a QA, o review e a triagem acrescentaram (as "Corrigir Cn", com `origem` no atividade.json) e a triagem, pedido e
 * resposta (`triagem.json`). Tudo acorda o modelo: cada um muda o rumo da atividade.
 */
export function fatosDoDetalhe(d: { fases?: readonly Fase[]; qa?: Qa | null; triagem?: Triagem | null }, desde: string): Fato[] {
  const r: Fato[] = []
  const novo = (em: string | undefined) => !em || em >= desde
  const qa = d.qa
  if (qa && novo(qa.em)) {
    const criterios = qa.criterios
      .map((c) => {
        const res = RESULTADO_DO_CRITERIO[c.resultado] ?? c.resultado
        const pq = c.resultado === 'passou' ? '' : [c.oQueVi && `viu: ${curto(c.oQueVi, 160)}`, c.esperava && `esperava: ${curto(c.esperava, 160)}`, c.porque && curto(c.porque, 160)].filter(Boolean).join('; ')
        return `${c.id} ${res}${pq ? ` (${pq})` : ''}`
      })
      .join('; ')
    r.push({ chave: `qa:${qa.rodada}:${qa.veredito}:${qa.provados}`, tipo: 'qa', urgente: true, texto: `veredito da QA (rodada ${qa.rodada}): ${qa.veredito === 'aprovado' ? 'APROVADO' : 'REPROVADO'} — ${qa.provados} de ${qa.total} critérios provados.${criterios ? ` Por critério: ${criterios}.` : ''}` })
  }
  for (const f of d.fases ?? []) {
    const origem = origemDaFase(f.origem)
    if (!origem || !QUEM_ACRESCENTOU[origem]) continue
    r.push({ chave: `fase-acrescentada:${f.numero}`, tipo: 'correcao', urgente: true, texto: `${QUEM_ACRESCENTOU[origem]} acrescentou a fase ${f.numero}: ${curto(f.nome, 160)}.` })
  }
  const t = d.triagem
  if (t && novo(t.em)) {
    r.push({ chave: `triagem:${t.id}`, tipo: 'triagem', urgente: true, texto: `o techlead pediu TRIAGEM à Arquiteta${t.fase !== null ? ` na fase ${t.fase}` : ''}${t.bloqueia ? ' (bloqueia um critério)' : ''}: ${curto(t.motivo, 400)}` })
    if (t.resposta)
      r.push({ chave: `triagem:${t.id}:resposta`, tipo: 'triagem', urgente: true, texto: `a Arquiteta respondeu a triagem: ${rotuloDaDecisao(t.resposta.decisao)}${t.resposta.fases.length ? ` (fases ${t.resposta.fases.join(', ')})` : ''}${t.resposta.pendencias.length ? ` (pendências ${t.resposta.pendencias.join(', ')})` : ''}${t.resposta.texto.trim() ? `: ${curto(t.resposta.texto, 400)}` : '.'}` })
  }
  return r
}

/**
 * Um tique: junta os fatos novos aos pendentes e decide se é hora de mandar. Urgente sai quando ninguém novo chegou há
 * `JUNTAR_MS`; o resto, quando também passaram `RESUMO_MS` desde o último aviso. Uma pergunta que já não está aberta (o Jean
 * respondeu antes do aviso sair) cai da fila: a resposta dela vira a decisão. Devolve o estado novo e o que mandar (ou `null`).
 */
export function tique(
  estado: EstadoDoAcompanhamento,
  fatos: readonly Fato[],
  aberta: string | null,
  agora: Date
): { estado: EstadoDoAcompanhamento; /** O aviso que abre turno: os fatos novos e os anotados antes (C3), que vão junto. */ enviar: { fatos: FatoVisto[]; anotados: FatoVisto[] } | null; /** C3: hora de mandar, mas nada pede avaliação — só anotar. */ anotar: FatoVisto[] | null } {
  const vistos = new Set(estado.vistos)
  const visto = agora.toISOString()
  const novos = fatos.filter((f) => !vistos.has(f.chave)).map((f) => ({ ...f, visto }))
  for (const f of novos) vistos.add(f.chave)
  const pendentes = [...estado.pendentes, ...novos].filter((f) => !f.chave.startsWith('pergunta:') || f.chave === `pergunta:${aberta}`)
  const anotados = estado.anotados ?? []
  const proximo: EstadoDoAcompanhamento = { ...estado, vistos: [...vistos], pendentes, anotados }
  if (!pendentes.length) return { estado: proximo, enviar: null, anotar: null }
  const t = agora.getTime()
  const ultimoVisto = Math.max(...pendentes.map((f) => Date.parse(f.visto)))
  // 04/11: cartão não espera o minuto de juntar. O aviso levava de 84 a 120 s, e às vezes o Jean respondia antes da análise.
  const temCartao = pendentes.some((f) => f.chave.startsWith('pergunta:'))
  const calmo = temCartao || t - ultimoVisto >= JUNTAR_MS
  const urgente = pendentes.some((f) => f.urgente)
  const desdeOUltimo = t - Date.parse(estado.ultimoEnvio ?? estado.desde)
  if (!calmo || !(urgente || desdeOUltimo >= RESUMO_MS)) return { estado: proximo, enviar: null, anotar: null }
  if (pendentes.some(acordaOModelo)) return { estado: { ...proximo, pendentes: [], anotados: [], ultimoEnvio: visto }, enviar: { fatos: pendentes, anotados }, anotar: null }
  return { estado: { ...proximo, pendentes: [], anotados: [...anotados, ...pendentes], ultimoEnvio: visto }, enviar: null, anotar: pendentes }
}

const ROTULO_DO_TIPO: Record<TipoDoFato, string> = { gate: 'PEDE SEU OK', pergunta: 'PERGUNTA', erro: 'ALGO DEU ERRADO', publicacao: 'PUBLICAÇÃO SEM CARTÃO', qa: 'QA', triagem: 'TRIAGEM', correcao: 'CORREÇÃO', decisao: 'DECISÃO', andamento: 'ANDAMENTO', conclusao: 'CONCLUSÃO' }
const ORDEM: TipoDoFato[] = ['gate', 'pergunta', 'erro', 'publicacao', 'qa', 'triagem', 'correcao', 'conclusao', 'decisao', 'andamento']

/** Os itens de uma lista de fatos: o urgente inteiro; do resto, só os últimos `TETO_DO_RESTO` (é a visão por cima). */
function itens(fatos: readonly Fato[]): { linhas: string[]; tipos: TipoDoFato[] } {
  // Dez minutos de uma atividade animada são muitas falas-marco.
  const resto = fatos.filter((f) => !f.urgente)
  const cortados = Math.max(0, resto.length - TETO_DO_RESTO)
  const ordenados = [...fatos.filter((f) => f.urgente), ...resto.slice(cortados)].sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo))
  return {
    linhas: [...ordenados.map((f) => `- **${ROTULO_DO_TIPO[f.tipo]}** — ${f.texto}`), ...(cortados ? [`- (mais ${cortados} de andamento e decisões antes destes: estão na Linha de passos)`] : [])],
    tipos: [...new Set(ordenados.map((f) => f.tipo))]
  }
}

/**
 * O texto do aviso que entra na conversa e abre turno: a primeira linha é o cabeçalho (a tela o mostra na faixa), depois um item
 * por fato, do mais urgente ao andamento. C3: o que foi só anotado desde o último aviso vem no fim, para o modelo ter o caminho.
 */
export function textoDoAviso(fatos: readonly Fato[], anotados: readonly Fato[] = []): string {
  const { linhas, tipos } = itens(fatos)
  const antes = anotados.length ? itens(anotados).linhas : []
  return [`Aviso do acompanhamento: ${tipos.map((t) => ROTULO_DO_TIPO[t].toLowerCase()).join(', ')}.`, '', ...linhas, ...(antes.length ? ['', 'Anotado antes, sem pedir avaliação (já está na conversa):', ...antes] : [])].join('\n')
}

/** C3: a anotação — o mesmo formato do aviso, com o cabeçalho que a tela reconhece como linha de sistema (não abre turno). */
export function textoDaAnotacao(fatos: readonly Fato[]): string {
  const { linhas, tipos } = itens(fatos)
  return [`Anotado pelo acompanhamento: ${tipos.map((t) => ROTULO_DO_TIPO[t].toLowerCase()).join(', ')}.`, '', ...linhas].join('\n')
}

/** Quantos fatos não urgentes cabem num aviso. */
export const TETO_DO_RESTO = 12

/**
 * 06/11 (atividade teste, item 2): o que a faixa do aviso mostra no chat — uma frase por fato, sem o cartão inteiro (que já está
 * na dock) e sem o que só serve ao modelo (os botões, o "anotado antes", o contexto da abertura). O texto inteiro continua indo
 * ao modelo e fica a um clique na tela.
 */
export function resumoDoAviso(corpo: string): string {
  // O que vem depois destes marcadores não é deste aviso: o já anotado e o contexto da abertura (servidor/conversa.ts).
  const fim = Math.min(...[ANOTADO_ANTES, SEPARADOR_DA_ABERTURA].map((m) => corpo.indexOf(m)).filter((i) => i >= 0), corpo.length)
  const fatos = corpo
    .slice(0, fim)
    .split('\n')
    .filter((l) => /^- \*\*/.test(l))
  if (!fatos.length) return corpo.slice(0, fim).trim()
  return fatos
    .map((l) => {
      const corte = l.search(/ (?:Texto: "|Cartão aberto: |Recomendação de quem perguntou: )/)
      return corte > 0 ? l.slice(0, corte) : l
    })
    .join('\n')
}

const ANOTADO_ANTES = 'Anotado antes, sem pedir avaliação'
/** Entre o aviso e o contexto da abertura, quando o primeiro aviso leva a abertura junto (abertura sem turno próprio). */
export const SEPARADOR_DA_ABERTURA = '\n\n---\nContexto da atividade (a primeira mensagem desta conversa):\n\n'

// ------------------------------------------------------------------ o aviso cujo cartão o Jean já respondeu (09/11)

/** O que o Jean fez num cartão, em poucas palavras ("Plano aprovado", "Executar"), e quando. */
export type RespostaDoCartao = { rotulo: string; em: string | null; peloDuble: boolean; /** 14/12: o prazo fechou o cartão; ninguém "respondeu". */ peloPrazo?: boolean }
/** `pergunta`: o cartão como foi mostrado, para a dock reabri-lo (sem ele, linha de log antiga, só o resumo). */
export type CartaoDaAtividade = { id: string; em: string | null; pergunta: Pergunta | null; resposta: RespostaDoCartao | null }
export type CartaoRespondido = CartaoDaAtividade & { resposta: RespostaDoCartao }

const ROTULO_DA_APROVACAO: Record<ReturnType<typeof alvoDoGate>, string> = { spec: 'SPEC aprovada', plano: 'Plano aprovado', merge: 'Merge aprovado', conclusao: 'Conclusão aprovada' }
const ROTULO_DA_DEVOLUCAO: Record<ReturnType<typeof alvoDoGate>, string> = { spec: 'SPEC devolvida', plano: 'Plano devolvido', merge: 'Merge devolvido', conclusao: 'Conclusão devolvida' }
const TETO_DO_ROTULO = 90

const encurtar = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t)

/**
 * A resposta numa frase curta. O ok diz o que foi aprovado (o texto "Aprovado pela tela." não informa nada); a devolução leva o
 * comentário; a resposta de uma pergunta é a opção escolhida — a ponte grava "Rótulo — o que acontece", e o rótulo basta.
 */
export function rotuloDaResposta(l: Extract<Linha, { tipo: 'gate' | 'resposta' }>): string {
  if (l.tipo === 'gate') {
    if (l.aprovado) return l.specJunto && l.alvo === 'plano' ? 'SPEC e plano aprovados' : ROTULO_DA_APROVACAO[l.alvo]
    const comentario = l.texto.trim()
    return comentario ? encurtar(`${ROTULO_DA_DEVOLUCAO[l.alvo]}: ${comentario}`, TETO_DO_ROTULO) : ROTULO_DA_DEVOLUCAO[l.alvo]
  }
  // Resposta por prazo: o texto é o aviso da ponte, não "Rótulo — porquê"; o rótulo é a opção recomendada que a Arquiteta seguiu.
  const opcao = l.respondidoPor === 'prazo' ? (opcaoDoPrazo(l.texto) ?? '') : l.texto.split(' — ')[0]!.trim()
  return encurtar(opcao || 'Respondido', TETO_DO_ROTULO)
}

/** Os cartões da atividade, na ordem em que nasceram, cada um com a resposta (ou `null`, enquanto espera o Jean). */
export function cartoesDaAtividade(linhas: readonly Linha[]): CartaoDaAtividade[] {
  const cartoes: CartaoDaAtividade[] = []
  const porId = new Map<string, CartaoDaAtividade>()
  for (const l of linhas) {
    if (l.tipo === 'pergunta' && l.perguntaId) {
      const c: CartaoDaAtividade = { id: l.perguntaId, em: l.em ?? null, pergunta: l.cartao ?? null, resposta: null }
      cartoes.push(c)
      porId.set(l.perguntaId, c)
    } else if ((l.tipo === 'gate' || l.tipo === 'resposta') && l.perguntaId) {
      const c = porId.get(l.perguntaId)
      if (c) c.resposta = { rotulo: rotuloDaResposta(l), em: l.em ?? null, peloDuble: l.respondidoPor === 'duble', ...(l.respondidoPor === 'prazo' ? { peloPrazo: true } : {}) }
    }
  }
  return cartoes
}

/** Folga entre o relógio do aviso e o do cartão: os dois são gravados por processos diferentes. */
const FOLGA_MS = 5000

/**
 * O cartão de que um aviso fala: o servidor só manda o cartão no aviso enquanto ele espera o Jean (servidor/acompanhamento.ts), então
 * é o mais novo que já tinha nascido e ainda não tinha resposta quando o aviso chegou. Sem cartão aberto naquela hora, `null`.
 */
export function cartaoDoAviso(cartoes: readonly CartaoDaAtividade[], em: string): CartaoDaAtividade | null {
  const t = Date.parse(em)
  if (Number.isNaN(t)) return null
  for (let i = cartoes.length - 1; i >= 0; i--) {
    const c = cartoes[i]!
    const nasceu = c.em ? Date.parse(c.em) : NaN
    if (Number.isNaN(nasceu) || nasceu > t + FOLGA_MS) continue
    const respondeu = c.resposta?.em ? Date.parse(c.resposta.em) : NaN
    return !c.resposta || Number.isNaN(respondeu) || respondeu >= t - FOLGA_MS ? c : null
  }
  return null
}

/**
 * Pedido do Jean (09/11): o aviso de um cartão e a recomendação do Claude levam o nome do cartão como título ("Arquiteta ·
 * Aprovação · plano"); respondido o cartão, o turno inteiro (o aviso, o que o Claude conferiu, a recomendação, o fim do turno) vira
 * um cartão cinza curto — o que era, o que o Jean fez e o "Ver na dock".
 *
 * `porFala`: o cartão de cada aviso e de cada fala do Claude que veio depois dele (respondido ou não). `recolhidas`: as linhas do
 * turno de um cartão já respondido, menos o próprio aviso, que a tela troca pelo cartão curto. O turno acaba no aviso seguinte ou
 * numa mensagem do Jean — a conversa dele com o Claude depois disso fica à vista.
 */
export function cartoesDasFalas(linhas: readonly Linha[], cartoes: readonly CartaoDaAtividade[]): { porFala: Map<string, CartaoDaAtividade>; recolhidas: Set<string> } {
  const porFala = new Map<string, CartaoDaAtividade>()
  const recolhidas = new Set<string>()
  let atual: CartaoDaAtividade | null = null
  for (const l of linhas) {
    if (l.tipo === 'fala' && l.anotado) continue
    if (l.tipo === 'fala' && l.aviso) {
      atual = l.em ? cartaoDoAviso(cartoes, l.em) : null
      if (atual) porFala.set(l.id, atual)
      continue
    }
    if (l.tipo === 'fala' && l.ator === 'jean') {
      atual = null
      continue
    }
    if (!atual) continue
    if (l.tipo === 'fala' && !l.marco) porFala.set(l.id, atual)
    // O marco de abertura da sessão ("Conversa aberta em …") não é do turno do cartão: fica.
    if (atual.resposta && !(l.tipo === 'fala' && l.marco)) recolhidas.add(l.id)
  }
  return { porFala, recolhidas }
}
