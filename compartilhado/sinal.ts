// O status de uma atividade numa cor só, decidido num lugar só: a página da atividade
// (a bolinha da coluna da rota) e a aba dela na barra de abas leem a mesma função, então
// a cor e o texto nunca divergem. Sem React e sem Node: a tela e os testes importam daqui.
//
// A regra que importa (2026-10-24): "Esperando você" é a PERGUNTA aberta, não o estado
// da atividade. Depois de uma devolução a atividade segue em `aguardando-ok` enquanto a
// Arquiteta refaz o plano, e não há nada para o Jean responder: ali ela está trabalhando.

import type { EstadoAtividade } from './tipos.ts'

export type CorDoSinal = 'verde' | 'amarelo' | 'vermelho' | 'neutro'

export type EntradaDoSinal = {
  estado: EstadoAtividade
  respondida?: boolean
  /** A pergunta aberta DESTA atividade (o servidor a entrega no detalhe e, no resumo, em `perguntaAberta`). */
  pergunta: { tipo: string } | null
  /** A última sessão da Arquiteta do projeto caiu com erro e nada começou depois. */
  falhou: { mensagem: string } | null
  /** A sessão da Arquiteta do projeto: `livre` é "não está de pé". Desconhecida (projetos ainda carregando) vale como de pé. */
  arquiteta?: 'livre' | 'trabalhando' | 'espera-voce'
  /** Há uma fase em curso (só muda o texto de "Executando"). */
  temFase: boolean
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
  if (e.estado === 'concluida') return { cor: 'neutro', rotulo: e.respondida ? 'Respondida' : 'Concluída', motivo: null, ...fim }
  if (e.estado === 'cancelada') return { cor: 'neutro', rotulo: 'Cancelada', motivo: null, ...fim }
  if (e.pergunta) return { cor: 'amarelo', rotulo: 'Esperando você', motivo: ESPERA[e.pergunta.tipo] ?? 'Uma pergunta da Arquiteta', comFase: true }
  if (e.falhou) return { cor: 'vermelho', rotulo: 'A sessão da Arquiteta caiu', motivo: e.falhou.mensagem, comFase: true }
  // Sem pergunta aberta, uma atividade que diz estar andando com a sessão fora do ar é erro, não espera.
  if ((e.estado === 'executando' || e.estado === 'spec' || e.estado === 'aguardando-ok') && e.arquiteta === 'livre') {
    return { cor: 'vermelho', rotulo: 'A Arquiteta parou', motivo: 'A sessão dela não está rodando, e nada foi perguntado.', comFase: true }
  }
  if (e.estado === 'aguardando-ok') return { cor: 'verde', rotulo: 'Arquiteta trabalhando', motivo: 'Não há nada para você responder agora: ela está preparando o próximo passo.', comFase: true }
  if (e.estado === 'executando') return { cor: 'verde', rotulo: 'Executando', motivo: e.temFase ? null : 'Entre uma fase e outra', comFase: true }
  if (e.estado === 'spec') return { cor: 'verde', rotulo: 'Escrevendo a SPEC', motivo: null, ...fim }
  // Nasce no envio: a sessão pode ainda estar subindo, então "livre" aqui não é "parou".
  if (e.estado === 'recebida') return { cor: 'verde', rotulo: 'Lendo o pedido', motivo: 'A Arquiteta está decidindo o que é: trabalho ou pergunta', ...fim }
  return { cor: 'neutro', rotulo: e.rotuloDoEstado, motivo: null, ...fim }
}

/** O que a Arquiteta recebe quando o Jean manda assumir uma atividade registrada: o texto que ela já entende (`assumir`, no lado dela). */
export const pedidoDeAssumir = (titulo: string): string => `Assuma a atividade registrada "${titulo}"`
