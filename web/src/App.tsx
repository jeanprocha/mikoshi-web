import { useEffect, useRef, useState } from 'react'
import { Baia } from './Baia.tsx'
import { Gaveta } from './Gaveta.tsx'
import { useAgora, useAtividade, useLista } from './dados.ts'
import { useSlug } from './navegacao.ts'
import { Trabalho } from './Trabalho.tsx'

export function App() {
  const { lista, erro, reler } = useLista()
  const [slug, ir] = useSlug()
  const agora = useAgora()
  const { detalhe, linhas, conexao, erro: erroAtividade, desdeVivo } = useAtividade(slug)
  const [fase, setFase] = useState<number | null>(null)
  const [gaveta, setGaveta] = useState<{ aberta: boolean; doc: string | null }>({ aberta: false, doc: null })
  const quemAbriu = useRef<Element | null>(null)

  const abrirGaveta = (doc?: string) => {
    // Sem documento pedido, abre no diff da fase filtrada, se houver.
    const daFase = fase !== null && detalhe?.documentos.some((d) => d.caminho === `fases/fase-${fase}.diff`) ? `fases/fase-${fase}.diff` : null
    quemAbriu.current = document.activeElement
    setGaveta((g) => ({ aberta: true, doc: doc ?? daFase ?? g.doc }))
  }
  const fecharGaveta = () => {
    setGaveta((g) => ({ ...g, aberta: false }))
    const q = quemAbriu.current
    const destino = q instanceof HTMLElement && q !== document.body && document.contains(q) && !q.closest('#gaveta') ? q : document.querySelector<HTMLElement>('.chamar-pasta')
    requestAnimationFrame(() => destino?.focus())
  }

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return gaveta.aberta && fecharGaveta()
      const digitando = e.target instanceof Element && e.target.closest('textarea, input, select, [contenteditable]')
      if (digitando || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key.toLowerCase() === 'd' && detalhe) {
        e.preventDefault()
        gaveta.aberta ? fecharGaveta() : abrirGaveta()
      }
    }
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  })

  // Sem atividade no endereço: abre a que mais pede o Jean (a lista já vem nessa ordem).
  useEffect(() => {
    if (slug || !lista) return
    const primeira = lista.emCurso[0] ?? lista.backlog[0]
    if (primeira) ir(primeira.slug, true)
  }, [slug, lista])
  useEffect(() => {
    setFase(null)
    setGaveta({ aberta: false, doc: null })
  }, [slug])

  // Pergunta que abre ou fecha muda a ficha de grupo: a lista relê na hora.
  const perguntaAberta = detalhe?.pergunta?.id ?? null
  const estadoAtual = detalhe?.resumo.estado
  useEffect(() => {
    if (detalhe) reler()
  }, [perguntaAberta, estadoAtual])

  useEffect(() => {
    document.title = detalhe ? `${detalhe.resumo.titulo} · Mikoshi` : 'Mikoshi'
  }, [detalhe?.resumo.titulo])

  return (
    <>
    <div className={`mesa${gaveta.aberta ? ' gaveta-aberta' : ''}`} inert={gaveta.aberta}>
      <Baia lista={lista} erro={erro} aberta={slug} agora={agora} aoAbrir={(s) => ir(s)} conexao={conexao} />
      {detalhe ? (
        <Trabalho detalhe={detalhe} linhas={linhas} desdeVivo={desdeVivo} conexao={conexao} agora={agora} fase={fase} aoFiltrar={setFase} gavetaAberta={gaveta.aberta} aoChamarPasta={abrirGaveta} />
      ) : (
        <main className="trabalho">
          <div className="vazio">
            {erroAtividade ? (
              <>
                <strong>Não achei esta atividade.</strong>Ela pode ter sido renomeada ou apagada na VPS. Escolha outra na baia.
              </>
            ) : slug ? (
              <>
                <strong>Abrindo a atividade…</strong>
              </>
            ) : lista && !lista.emCurso.length && !lista.backlog.length ? (
              <>
                <strong>Nenhuma atividade ainda.</strong>Quando a Arquiteta registrar a primeira, ela aparece na baia.
              </>
            ) : (
              <strong>Carregando…</strong>
            )}
          </div>
        </main>
      )}
    </div>
    {slug && detalhe && <Gaveta aberta={gaveta.aberta} slug={slug} titulo={detalhe.resumo.titulo} doc={gaveta.doc} aoEscolher={(c) => setGaveta({ aberta: true, doc: c })} aoFechar={fecharGaveta} />}
    </>
  )
}
