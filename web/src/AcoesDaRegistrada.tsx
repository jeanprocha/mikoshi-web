// A atividade só registrada ("ainda sem rodar") pede uma decisão do Jean. 22/11 (pedido dele): registrada e pendência são a mesma
// coisa, e dentro dela há duas saídas: INICIAR essa task (assumir já, o que este bloco sempre fez) ou REGISTRAR como task (ela vira
// uma task nova, e a PO escreve a SPEC antes de alguém iniciar). Cancelar continua aqui.
//
// Assumir chama `POST /api/atividades/<slug>/assumir`. Sem executor, manda à Arquiteta do projeto o pedido `Assuma a atividade registrada "<título>"` pelo MESMO caminho da caixa
// de Nova atividade (projetos.ts#assumirRegistrada delega a abrirAtividade): a plataforma grava a casca `recebida`, a Arquiteta lê o pedido, assume a
// registrada e fecha a casca. A tela abre na aba da casca na hora, como na Nova atividade.
// Cancelar fecha a registrada sem rodar (servidor/cancelamento.ts); pede um segundo clique para confirmar.

import { useState } from 'react'
import { frasesDoTeto, vagaDoProjeto } from '../../compartilhado/paralelo.ts'
import type { ResumoProjeto } from '../../compartilhado/tipos.ts'
import { escrever, registrarAtividadeComoTask } from './dados.ts'

type Situacao = { fase: 'pronto' } | { fase: 'assumindo' } | { fase: 'registrando' } | { fase: 'virou'; id: string } | { fase: 'confirmando' } | { fase: 'cancelando' } | { fase: 'erro'; mensagem: string }

export function AcoesDaRegistrada(p: { slug: string; apelido: string; titulo: string; arquiteta?: ResumoProjeto['arquiteta']; paralelo?: ResumoProjeto['paralelo']; aoAbrir: (slug: string) => void; aoMudar: () => void }) {
  const [s, setS] = useState<Situacao>({ fase: 'pronto' })
  // Sem `arquiteta` (resumo ainda não chegou) não se sabe: vale livre. Com `paralelo` só o teto trava.
  const vaga = p.arquiteta === undefined ? null : vagaDoProjeto({ arquiteta: p.arquiteta, paralelo: p.paralelo })
  const ocupada = vaga?.ocupada ?? false
  const ocupado = s.fase === 'assumindo' || s.fase === 'cancelando' || s.fase === 'registrando' || s.fase === 'virou'

  async function assumir() {
    setS({ fase: 'assumindo' })
    // A rota decide o caminho: com executor a instância assume ESTA registrada (a aba é a dela); sem, nasce a casca de sempre.
    const r = await escrever<{ atividade: string | null }>(`/api/atividades/${p.slug}/assumir`, {})
    if (!r.ok) return setS({ fase: 'erro', mensagem: r.mensagem })
    p.aoMudar()
    // Sem atividade (projeto no onboarding: o pedido espera na fila), não há aba para abrir.
    if (r.atividade) p.aoAbrir(r.atividade)
    else setS({ fase: 'pronto' })
  }

  async function registrar() {
    setS({ fase: 'registrando' })
    const r = await registrarAtividadeComoTask(p.apelido, p.slug)
    if (!r.ok) return setS({ fase: 'erro', mensagem: r.mensagem })
    setS({ fase: 'virou', id: r.task.id })
    p.aoMudar()
  }

  async function cancelar() {
    setS({ fase: 'cancelando' })
    const r = await escrever(`/api/atividades/${p.slug}/cancelar`, {})
    if (!r.ok) return setS({ fase: 'erro', mensagem: r.mensagem })
    p.aoMudar()
  }

  return (
    <section className="registrada-acoes" aria-label="O que fazer com esta atividade">
      <button className="botao principal" disabled={ocupado || s.fase === 'confirmando' || ocupada} onClick={() => void assumir()} title={ocupada ? (vaga?.teto ? 'O teto de atividades em paralelo foi atingido' : 'A Arquiteta do projeto está ocupada') : 'Pede à Arquiteta que assuma esta task agora'}>
        {s.fase === 'assumindo' ? 'Iniciando…' : 'Iniciar essa task'}
      </button>
      <button className="botao" disabled={ocupado || s.fase === 'confirmando'} onClick={() => void registrar()} title="Vira uma task nova: a PO escreve a SPEC e ela fica pronta para iniciar">
        {s.fase === 'registrando' ? 'Registrando…' : 'Registrar como task'}
      </button>
      {s.fase === 'confirmando' ? (
        <>
          <button className="botao" onClick={() => void cancelar()}>
            Confirmar o cancelamento
          </button>
          <button className="botao" onClick={() => setS({ fase: 'pronto' })}>
            Voltar
          </button>
        </>
      ) : (
        <button className="botao" disabled={ocupado} onClick={() => setS({ fase: 'confirmando' })}>
          {s.fase === 'cancelando' ? 'Cancelando…' : 'Cancelar'}
        </button>
      )}
      {s.fase === 'virou' && <p className="nota">Virou a task {s.id}: ela está em "Novas e abertas", na página do projeto, e a PO escreve a SPEC.</p>}
      {ocupada && s.fase !== 'confirmando' && s.fase !== 'virou' && <p className="nota">{vaga?.teto ? `${frasesDoTeto(vaga.teto, p.apelido)} Ou registre como task.` : `A Arquiteta de ${p.apelido} está ${p.arquiteta === 'trabalhando' ? 'trabalhando' : 'esperando uma resposta sua'}: uma task por vez. Inicie quando ela terminar, ou registre como task.`}</p>}
      {s.fase === 'confirmando' && <p className="nota">Cancelar fecha esta atividade sem rodar e a manda para o backlog. Não dá para desfazer pela tela.</p>}
      {s.fase === 'erro' && (
        <p className="recusa" role="alert">
          {s.mensagem}
        </p>
      )}
    </section>
  )
}
