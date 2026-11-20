// O status de uma atividade numa cor só, decidido num lugar só: a página da atividade
// (a bolinha da coluna da rota) e a aba dela na barra de abas leem a mesma função, então
// a cor e o texto nunca divergem. Sem React e sem Node: a tela e os testes importam daqui.
//
// A regra que importa (2026-10-24): "Esperando você" é a PERGUNTA aberta, não o estado
// da atividade. Depois de uma devolução a atividade segue em `aguardando-ok` enquanto a
// Arquiteta refaz o plano, e não há nada para o Jean responder: ali ela está trabalhando.

import { ROTULO_ENCERRADA } from './dispensa.ts'
import type { EstadoAtividade, Papel } from './tipos.ts'

/** Os estados em que "a sessão não está de pé e nada foi perguntado" é erro (todos os ativos menos `recebida`, que ainda pode estar subindo). */
const ESTADOS_COM_SESSAO: readonly EstadoAtividade[] = ['spec', 'plano', 'aguardando-ok', 'executando', 'qa', 'revisao', 'aguardando-merge']

export type CorDoSinal = 'verde' | 'amarelo' | 'vermelho' | 'neutro'

export type EntradaDoSinal = {
  estado: EstadoAtividade
  respondida?: boolean
  /** 16/11: a triagem encerrou a atividade sem código; fechada, ela não é uma "Concluída" com entrega. */
  encerradaSemCodigo?: boolean
  /** A pergunta aberta DESTA atividade (o servidor a entrega no detalhe e, no resumo, em `perguntaAberta`). */
  pergunta: { tipo: string } | null
  /** A última sessão da Arquiteta do projeto caiu com erro e nada começou depois. */
  falhou: { mensagem: string; tipo?: string } | null
  /** A sessão da Arquiteta do projeto: `livre` é "não está de pé". Desconhecida (projetos ainda carregando) vale como de pé. */
  arquiteta?: 'livre' | 'trabalhando' | 'espera-voce'
  /** Há uma fase em curso (só muda o texto de "Executando"). */
  temFase: boolean
  /**
   * G.29, 28/10: o papel com a bola (`resumo.agente`). O rótulo diz QUEM está trabalhando, não só o estado: em `spec` a
   * Arquiteta pode estar no discovery de uma atividade de um ok só (o Jean viu "Escrevendo a SPEC" com a Arquiteta medindo o
   * banco e achou o status errado), e em `executando` a bola pode estar com ela (triagem, fechamento) e não com o techlead.
   */
  agente?: Papel
  /** O rótulo do estado, para o caso sem cor (registrada). */
  rotuloDoEstado: string
}

export type DecisaoDoSinal = {
  cor: CorDoSinal
  rotulo: string
  /** O que se espera do Jean, ou o erro. */
  motivo: string | null
  /** A tela mostra a fase em curso e o relógio dela (verde, amarelo e vermelho de uma atividade andando). */
  comFase: boolean
}

export const ESPERA: Record<string, string> = { 'gate-spec': 'O seu ok na SPEC', 'gate-plano': 'O seu ok no plano', 'gate-merge': 'O seu ok no merge', 'gate-conclusao': 'O seu ok para concluir' }

export function decidirSinal(e: EntradaDoSinal): DecisaoDoSinal {
  const fim = { comFase: false }
  if (e.estado === 'concluida' && e.encerradaSemCodigo) return { cor: 'neutro', rotulo: ROTULO_ENCERRADA, motivo: 'A triagem parou a atividade: nenhum código foi escrito e não houve merge.', ...fim }
  if (e.estado === 'concluida') return { cor: 'neutro', rotulo: e.respondida ? 'Respondida' : 'Concluída', motivo: null, ...fim }
  if (e.estado === 'cancelada') return { cor: 'neutro', rotulo: 'Cancelada', motivo: null, ...fim }
  if (e.pergunta) return { cor: 'amarelo', rotulo: 'Esperando você', motivo: ESPERA[e.pergunta.tipo] ?? 'Uma pergunta da Arquiteta', comFase: true }
  if (e.falhou) return { cor: 'vermelho', rotulo: e.falhou.tipo === 'repositorios-invalidos' ? 'A atividade não abriu' : 'A sessão da Arquiteta caiu', motivo: e.falhou.mensagem, comFase: true }
  // Sem pergunta aberta, uma atividade que diz estar andando com a sessão fora do ar é erro, não espera.
  // G.29: os estados novos (plano, qa, revisao, aguardando-merge) também têm uma sessão por trás — a de quem tem a bola.
  if (ESTADOS_COM_SESSAO.includes(e.estado) && e.arquiteta === 'livre') {
    return { cor: 'vermelho', rotulo: 'A Arquiteta parou', motivo: 'A sessão dela não está rodando, e nada foi perguntado.', comFase: true }
  }
  if (e.estado === 'aguardando-ok') return { cor: 'verde', rotulo: 'Arquiteta trabalhando', motivo: 'Não há nada para você responder agora: ela está preparando o próximo passo.', comFase: true }
  if (e.estado === 'executando') {
    if (e.agente === 'arquiteta') return { cor: 'verde', rotulo: 'Arquiteta decidindo', motivo: 'O techlead passou a bola a ela: uma triagem ou o fechamento.', comFase: true }
    return { cor: 'verde', rotulo: e.agente === 'techlead' ? 'Techlead executando' : 'Executando', motivo: e.temFase ? null : 'Entre uma fase e outra', comFase: true }
  }
  if (e.estado === 'spec') {
    if (e.agente === 'po') return { cor: 'verde', rotulo: 'PO escrevendo a SPEC', motivo: null, ...fim }
    if (e.agente === 'arquiteta') return { cor: 'verde', rotulo: 'Arquiteta no discovery', motivo: 'Ela mede o projeto e escreve a SPEC; numa atividade de um ok só, o plano vem junto.', ...fim }
    return { cor: 'verde', rotulo: 'Escrevendo a SPEC', motivo: null, ...fim }
  }
  if (e.estado === 'plano') return { cor: 'verde', rotulo: 'Arquiteta planejando', motivo: 'Ela escreve o plano a partir da SPEC aprovada.', ...fim }
  // A QA não é um gate (G.29 §0): é trabalho andando, e o veredito dela chega anexado ao ok do merge.
  if (e.estado === 'qa') return { cor: 'verde', rotulo: 'QA provando', motivo: 'A QA prova os critérios da SPEC pela interface, sem ler o código.', comFase: true }
  if (e.estado === 'revisao') return { cor: 'verde', rotulo: 'Arquiteta fechando', motivo: 'Ela faz o review final, consolida e prepara o boletim.', comFase: true }
  // Com a pergunta aberta o caso já saiu acima (amarelo, "o seu ok no merge"); aqui o ok foi dado e ela faz o merge.
  if (e.estado === 'aguardando-merge') return { cor: 'verde', rotulo: 'Arquiteta no merge', motivo: 'Não há nada para você responder agora: ela está cuidando do merge.', ...fim }
  // Nasce no envio: a sessão pode ainda estar subindo, então "livre" aqui não é "parou".
  if (e.estado === 'recebida') return { cor: 'verde', rotulo: 'Lendo o pedido', motivo: 'A Arquiteta está decidindo o que é: trabalho ou pergunta', ...fim }
  return { cor: 'neutro', rotulo: e.rotuloDoEstado, motivo: null, ...fim }
}

/** O que a Arquiteta recebe quando o Jean manda assumir uma atividade registrada: o texto que ela já entende (`assumir`, no lado dela). */
export const pedidoDeAssumir = (titulo: string): string => `Assuma a atividade registrada "${titulo}"`
