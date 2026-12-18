// Cancelar uma atividade `registrada` pela tela (2026-10-24).
//
// A registrada é a dívida que a Arquiteta anotou e ainda não começou (nasce de um achado de review). Cancelar é
// fechá-la sem rodar: o mesmo fim que a Mikoshi dá (`atividades.ts#cancelar`), só que feito pela plataforma, que não
// tem a sessão da Arquiteta: estado `cancelada`, `concluidaEm` (a lista do backlog ordena por ele), a história no
// `historico.md` e a pasta movida para `backlog/`. O custo de uma registrada é zero, então não há conta a fechar.
// Só `registrada`: qualquer outro estado tem sessão, fase ou ok em andamento e quem fecha é a Arquiteta.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { lerAtividade, localizar } from './atividades.ts'
import { caminhos } from './config.ts'
import { sessaoRemotaViva } from './executor.ts'
import { chaveDaSessao } from './sessao-chave.ts'

export const MOTIVO_CANCELADA_NA_TELA = 'cancelada pelo Jean na tela'

export type ResultadoCancelar = { ok: true; slug: string } | { ok: false; status: 404 | 409 | 500; codigo: string; mensagem: string }

export function cancelarRegistrada(raiz: string, slug: string, agora = new Date()): ResultadoCancelar {
  const onde = localizar(raiz, slug)
  const a = onde ? lerAtividade(onde.pasta) : null
  if (!onde || !a) return { ok: false, status: 404, codigo: 'atividade-inexistente', mensagem: 'Atividade não encontrada.' }
  if (onde.local !== 'atividades' || a.estado !== 'registrada') {
    return { ok: false, status: 409, codigo: 'nao-e-registrada', mensagem: 'Só dá para cancelar por aqui uma atividade que está só registrada.' }
  }
  // Registrada já lançada num executor (pedido na fila ou sessão de pé): mover a pasta agora tiraria o chão da instância que vai assumi-la.
  // `chaveDaSessao` já diz `at-` só para a pista `instancia` de projeto com executor: a `vps` nunca esteve num executor.
  if (chaveDaSessao(raiz, a.apelido, slug) === `at-${slug}` && sessaoRemotaViva(raiz, `at-${slug}`)) {
    return { ok: false, status: 409, codigo: 'em-lancamento', mensagem: 'Esta atividade está sendo iniciada neste momento. Espere ela aparecer em andamento e cancele por lá.' }
  }
  const c = caminhos(raiz)
  const destino = join(c.backlog, slug)
  if (existsSync(destino)) return { ok: false, status: 409, codigo: 'ja-no-backlog', mensagem: 'Já existe uma atividade com este nome no backlog.' }
  try {
    const arq = join(onde.pasta, 'atividade.json')
    const hora = agora.toISOString()
    writeFileSync(arq, JSON.stringify({ ...a, estado: 'cancelada', canceladaEm: hora, concluidaEm: hora, motivoCancelamento: MOTIVO_CANCELADA_NA_TELA, pasta: destino }, null, 2), 'utf8')
    const hist = join(onde.pasta, 'historico.md')
    const antes = existsSync(hist) ? readFileSync(hist, 'utf8') : ''
    writeFileSync(hist, `${antes}\n## Cancelada\n\n${MOTIVO_CANCELADA_NA_TELA[0]!.toUpperCase()}${MOTIVO_CANCELADA_NA_TELA.slice(1)}. A atividade não chegou a rodar.\n`, 'utf8')
    mkdirSync(c.backlog, { recursive: true })
    renameSync(onde.pasta, destino)
  } catch (err) {
    return { ok: false, status: 500, codigo: 'falha-ao-cancelar', mensagem: `Não consegui cancelar: ${String(err instanceof Error ? err.message : err).slice(0, 200)}` }
  }
  return { ok: true, slug }
}
