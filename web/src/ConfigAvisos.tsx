// Avisos neste aparelho (15/11): liga e desliga o push do celular (servidor/push.ts). A escolha vale para este aparelho, não para o
// projeto: o bloco mora em Configuração porque é onde o Jean já liga o resto. Sem a chave do navegador liberada o servidor recusa.

import { useEffect, useState } from 'react'
import { desligarAvisos, ligarAvisos, type Situacao, situacaoDosAvisos } from './avisos.ts'

const FRASE: Record<Situacao, string> = {
  'sem-suporte': 'Este navegador não faz avisos por push.',
  'precisa-instalar': 'No iPhone os avisos só funcionam com o app instalado: toque em Compartilhar, “Adicionar à Tela de Início”, e abra a Mikoshi por esse ícone.',
  bloqueado: 'Os avisos estão bloqueados neste aparelho. Libere a permissão nas configurações do navegador ou do aparelho e volte aqui.',
  desligado: 'Desligados: a Mikoshi só chama quando você abre a tela.',
  ligado: 'Ligados: este aparelho recebe um aviso quando um cartão chega à sua tela e quando algo dá errado.'
}

export function ConfigAvisos() {
  const [situacao, setSituacao] = useState<Situacao | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    void situacaoDosAvisos().then((s) => vivo && setSituacao(s))
    return () => {
      vivo = false
    }
  }, [])

  const alternar = async () => {
    setOcupado(true)
    setErro(null)
    const r = situacao === 'ligado' ? await desligarAvisos() : await ligarAvisos()
    if (!r.ok) setErro(r.mensagem)
    setSituacao(await situacaoDosAvisos())
    setOcupado(false)
  }

  const pode = situacao === 'ligado' || situacao === 'desligado'
  return (
    <section className="cfg-bloco" aria-label="Avisos neste aparelho">
      <div className="rotulo">Avisos neste aparelho</div>
      <div className="corpo">
        <p className="cfg-linha">{situacao ? FRASE[situacao] : 'Lendo…'}</p>
        {pode && (
          <button className="botao" onClick={() => void alternar()} disabled={ocupado} aria-pressed={situacao === 'ligado'}>
            {ocupado ? 'Um instante…' : situacao === 'ligado' ? 'Desligar' : 'Ligar'}
          </button>
        )}
        {erro && (
          <p className="recusa" role="alert">
            {erro}
          </p>
        )}
      </div>
    </section>
  )
}
