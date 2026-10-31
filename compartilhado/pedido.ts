/**
 * O REFINO do cartão (pedido do Jean, 30/10/2026): em toda interação a tela diz QUEM pediu, O QUE é o pedido (aprovação,
 * permissão, confirmação, pergunta, replanejamento) e mostra só o que ele precisa para decidir, num bloco próprio; o
 * resto é registro, recolhido. O texto do cartão continua inteiro no `.pergunta.json` e na Frequência — aqui ninguém
 * perde nada, só deixa de ler duas vezes.
 *
 * Tudo puro, sem React: a classificação lê `tipo`, `opcoes` e o começo do `texto`; o refino conhece os moldes que a
 * plataforma usa nos cartões de ambiente (comando, envio, plano de publicação, "faça você") e tira deles o que é
 * boilerplate dos botões ("Só o botão Executar roda…"). Cartão que não é de molde (pergunta livre, gates) passa com o
 * texto como está, menos o bloco do pedido original do Jean, que vai para o registro.
 */
import { type Opcao, opcoesDe } from './opcoes.ts'
import { alvoDoGate, ehGate, type Pergunta } from './tipos.ts'

export type Natureza = 'aprovacao' | 'permissao' | 'confirmacao' | 'pergunta' | 'replanejamento'

export type Bloco =
  | { tipo: 'comando'; comando: string; pasta: string | null }
  /** O plano de fases, estruturado (`pergunta.fases`): número, nome e o teste de cada uma; a prosa inteira fica no registro. */
  | { tipo: 'fases'; itens: { numero: number; nome: string; teste: string | null }[] }
  | { tipo: 'envio'; de: string; para: string; tamanho: string | null }
  | { tipo: 'passos'; itens: string[]; conferencias: string[]; pasta: string | null }
  | { tipo: 'porque'; texto: string }
  | { tipo: 'texto'; markdown: string }

export type Refino = {
  natureza: Natureza
  /** O rótulo curto da natureza, para o cabeçalho e a aba: "Permissão · comando no servidor". */
  rotulo: string
  /** O ambiente da ficha quando o cartão é de ambiente ("homologacao"). */
  ambiente: string | null
  /** A manchete: a `frase` da ponte quando existe e não repete o texto. */
  titulo: string | null
  /** O que o Jean precisa ver para decidir, na ordem. */
  blocos: Bloco[]
  /** O texto inteiro, quando o destaque deixou algo de fora; `null` quando o destaque já é tudo. */
  registro: string | null
}

/** Os papéis que pedem (E2: `claude`, o Claude Code da Conversa de projeto); `plataforma` quando o cartão nasce da ponte sem perna (raro). */
export type Quem = 'po' | 'arquiteta' | 'techlead' | 'qa' | 'claude' | 'plataforma'

const ROTULO_DO_GATE: Record<string, string> = { spec: 'Aprovação · SPEC', plano: 'Aprovação · plano', merge: 'Aprovação · merge na base', conclusao: 'Aprovação · concluir a atividade' }

const temOpcao = (opcoes: Opcao[], rotulo: string) => opcoes.some((o) => o.rotulo === rotulo)

const NATUREZAS: readonly Natureza[] = ['aprovacao', 'permissao', 'confirmacao', 'pergunta', 'replanejamento']

/** A natureza e o rótulo do pedido: o que a ferramenta declarou (a partir de 30/10) e, sem isso, a forma do cartão. */
export function naturezaDoPedido(p: Pergunta): { natureza: Natureza; rotulo: string } {
  // Declarada por quem perguntou: vale para cartão novo que a tela ainda não conhece pela forma.
  if (p.natureza && (NATUREZAS as readonly string[]).includes(p.natureza) && p.rotulo?.trim()) return { natureza: p.natureza as Natureza, rotulo: p.rotulo.trim() }
  const opcoes = opcoesDe(p.opcoes)
  if (ehGate(p.tipo)) {
    const alvo = alvoDoGate(p.tipo)
    const fundido = alvo === 'plano' && !!p.spec
    return { natureza: 'aprovacao', rotulo: fundido ? 'Aprovação · SPEC e plano' : (ROTULO_DO_GATE[alvo] ?? 'Aprovação') }
  }
  if (temOpcao(opcoes, 'Executar o plano')) return { natureza: 'permissao', rotulo: 'Permissão · plano de publicação' }
  if (temOpcao(opcoes, 'Rodei')) return { natureza: 'confirmacao', rotulo: 'Confirmação · comando seu no servidor' }
  if (temOpcao(opcoes, 'Executar')) {
    return { natureza: 'permissao', rotulo: /^Posso ENVIAR/i.test(p.texto) ? 'Permissão · envio ao servidor' : /dados de teste/i.test(p.texto) ? 'Permissão · dados de teste' : 'Permissão · comando no servidor' }
  }
  if (opcoes.length && /\bacrescentad[ao]s?\b/i.test(p.texto) && /\bfases?\b/i.test(p.texto) && temOpcao(opcoes, 'Continuar')) {
    return { natureza: 'replanejamento', rotulo: 'Replanejamento · novas fases' }
  }
  return { natureza: 'pergunta', rotulo: opcoes.length ? 'Pergunta · com opções' : 'Pergunta' }
}

/**
 * Quem pediu: o `ator` que a ponte grava no cartão (a partir de 30/10); antes dele, o ator da linha `pergunta` da
 * Frequência com o mesmo id; sem os dois, o papel que o tipo implica (SPEC é da PO; plano, merge e conclusão, da Arquiteta).
 */
export function quemDoPedido(p: Pergunta, linhas?: readonly { tipo: string; perguntaId?: string; ator?: string }[]): Quem {
  const doCartao = papelOuNulo(p.ator)
  if (doCartao) return doCartao
  const linha = linhas?.find((l) => l.tipo === 'pergunta' && l.perguntaId === p.id)
  const daLinha = papelOuNulo(linha?.ator)
  if (daLinha) return daLinha
  if (p.tipo === 'gate-spec') return 'po'
  if (ehGate(p.tipo)) return 'arquiteta'
  return 'plataforma'
}

function papelOuNulo(x: unknown): Quem | null {
  return x === 'po' || x === 'arquiteta' || x === 'techlead' || x === 'qa' || x === 'claude' ? x : null
}

// ------------------------------------------------------------------ os moldes dos cartões de ambiente (arquiteta.ts)

/** Frases que só explicam os botões — já estão nos botões. Saem do destaque, ficam no registro. */
const BOILERPLATE: RegExp[] = [
  /^Só o botão "Executar" roda o comando, uma vez\. Qualquer outra resposta não roda nada\.$/m,
  /^Nada no servidor é sobrescrito: se o destino já existir, o envio falha\. Só o botão "Executar" envia, uma vez\.$/m,
  /^Só o botão "Executar o plano" roda, uma vez, exatamente nesta ordem\..*$/m,
  /^Rode você no servidor e clique "Rodei" quando tiver rodado\..*$/m
]

const SEPARADOR_DO_PEDIDO = /\n\n---\n\n\*\*/

/** O texto antes do bloco "---\n\n**Pedido…**" que a ponte cola nos gates (o pedido original do Jean) — ele já o escreveu. */
function semPedidoOriginal(texto: string): { destaque: string; cortou: boolean } {
  const m = SEPARADOR_DO_PEDIDO.exec(texto)
  if (!m) return { destaque: texto, cortou: false }
  return { destaque: texto.slice(0, m.index).trim(), cortou: true }
}

function fence(texto: string): string | null {
  const m = /```[a-z]*\n([\s\S]*?)\n```/.exec(texto)
  return m ? m[1]!.trim() : null
}

function porque(texto: string): string | null {
  const m = /^Por quê:\s*([\s\S]*?)(?:\n\n|$)/m.exec(texto)
  return m ? m[1]!.trim() : null
}

const pastaDe = (texto: string): string | null => /\(pasta ([^)\s]+)\)/.exec(texto)?.[1] ?? null
const ambienteDe = (texto: string): string | null => /\b(?:em|para) "([^"]+)"/.exec(texto)?.[1] ?? null

function semBoilerplate(texto: string): string {
  let t = texto
  for (const re of BOILERPLATE) t = t.replace(re, '')
  return t.replace(/\n{3,}/g, '\n\n').trim()
}

/** As linhas "N. …" de uma seção que começa em `cabecalho` e vai até a próxima linha em branco dupla ou o fim. */
function listaNumerada(texto: string, cabecalho: RegExp): string[] {
  const m = cabecalho.exec(texto)
  if (!m) return []
  const resto = texto.slice(m.index + m[0].length)
  const itens: string[] = []
  for (const linha of resto.split('\n')) {
    const item = /^\s*\d+\.\s+(.*)$/.exec(linha)
    if (item) itens.push(item[1]!.trim())
    else if (itens.length && linha.trim() === '') break
    else if (itens.length) break
  }
  return itens
}

function refinoDeComando(texto: string): Bloco[] {
  const blocos: Bloco[] = []
  const comando = fence(texto)
  if (comando) blocos.push({ tipo: 'comando', comando, pasta: pastaDe(texto) })
  const pq = porque(texto)
  if (pq) blocos.push({ tipo: 'porque', texto: pq })
  return blocos
}

function refinoDeEnvio(texto: string): Bloco[] {
  const blocos: Bloco[] = []
  const de = /^- de \(esta VPS\): `([^`]+)`(?: — ([^\n]+))?/m.exec(texto)
  const para = /^- para \(servidor, pasta nova\): `([^`]+)`/m.exec(texto)
  if (de && para) blocos.push({ tipo: 'envio', de: de[1]!, para: para[1]!, tamanho: de[2]?.trim() ?? null })
  const pq = porque(texto)
  if (pq) blocos.push({ tipo: 'porque', texto: pq })
  return blocos
}

function refinoDePlano(texto: string): Bloco[] {
  const blocos: Bloco[] = []
  const itens = listaNumerada(texto, /\*\*Passos\*\*\n/)
  const conferencias = listaNumerada(texto, /\*\*Conferências depois\*\*[^\n]*\n/)
  if (itens.length) blocos.push({ tipo: 'passos', itens, conferencias, pasta: pastaDe(texto) })
  const pq = porque(texto)
  if (pq) blocos.push({ tipo: 'porque', texto: pq })
  return blocos
}

/** O refino inteiro: natureza, manchete, blocos do destaque e o registro. */
export function refinarPedido(p: Pergunta): Refino {
  const { natureza, rotulo } = naturezaDoPedido(p)
  const texto = p.texto ?? ''
  const titulo = p.frase && p.frase.trim() && p.frase.trim() !== texto.trim() ? p.frase.trim() : null
  const ambiente = natureza === 'permissao' || natureza === 'confirmacao' ? ambienteDe(texto) : null

  if (natureza === 'permissao' || natureza === 'confirmacao') {
    const blocos = /Posso ENVIAR/i.test(texto) ? refinoDeEnvio(texto) : /PLANO DE PUBLICAÇÃO/i.test(texto) ? refinoDePlano(texto) : refinoDeComando(texto)
    // Molde reconhecido: o destaque são os blocos, e o texto inteiro vai para o registro. Molde que não casou (um cartão de
    // outra ponte, ou "dados de teste"): o texto sem o boilerplate é o destaque, e o registro só existe se algo saiu.
    if (blocos.length) return { natureza, rotulo, ambiente, titulo, blocos, registro: texto }
    const limpo = semBoilerplate(texto)
    return { natureza, rotulo, ambiente, titulo, blocos: [{ tipo: 'texto', markdown: limpo }], registro: limpo !== texto.trim() ? texto : null }
  }

  // O gate do plano com as fases estruturadas (30/10, pedido do Jean): o que decide é a lista de fases (nome e teste) e o que a
  // Arquiteta decidiu por conta própria; a instrução inteira de cada fase fica no registro, para quem quiser ler antes de aprovar.
  if (p.tipo === 'gate-plano' && Array.isArray(p.fases) && p.fases.length) {
    const itens = p.fases
      .map((f) => (f && typeof f === 'object' ? (f as { numero?: unknown; nome?: unknown; teste?: unknown }) : null))
      .filter((f): f is { numero?: unknown; nome?: unknown; teste?: unknown } => !!f && typeof f.nome === 'string')
      .map((f, i) => ({ numero: typeof f.numero === 'number' ? f.numero : i + 1, nome: String(f.nome), teste: typeof f.teste === 'string' && f.teste.trim() ? f.teste.trim() : null }))
    if (itens.length) {
      const blocos: Bloco[] = [{ tipo: 'fases', itens }]
      const decisoes = typeof p.decisoes === 'string' ? p.decisoes.trim() : Array.isArray(p.decisoes) ? p.decisoes.map(String).join('\n').trim() : ''
      if (decisoes && !/^nada\.?$/i.test(decisoes)) blocos.push({ tipo: 'porque', texto: decisoes })
      return { natureza, rotulo, ambiente, titulo, blocos, registro: texto }
    }
  }
  // Gates, perguntas e replanejamento: o texto como veio, menos o pedido original do Jean (vai ao registro).
  const { destaque, cortou } = semPedidoOriginal(texto)
  return { natureza, rotulo, ambiente, titulo, blocos: destaque ? [{ tipo: 'texto', markdown: destaque }] : [], registro: cortou ? texto : null }
}

/** O nome que a aba da gaveta, o aviso da mesa e a barra AGORA mostram: "Techlead · Permissão · comando no servidor". */
export function rotuloCompletoDoPedido(p: Pergunta, quem: Quem, nomes: Record<string, string>): string {
  const { rotulo } = naturezaDoPedido(p)
  const nome = quem === 'plataforma' ? null : (nomes[quem] ?? quem)
  return nome ? `${nome} · ${rotulo}` : rotulo
}
