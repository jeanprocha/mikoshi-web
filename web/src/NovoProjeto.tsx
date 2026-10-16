// Criar um projeto: só o nome. O apelido sai dele; a pasta nasce vazia em
// ~/projetos/<apelido>. Depois de criar, a tela abre a aba Configuração, onde
// se conecta o GitHub e se escolhem os repositórios.

import { useEffect, useRef, useState } from 'react'
import type { Projeto } from '../../compartilhado/tipos.ts'
import { escrever } from './dados.ts'

const apelidoDe = (nome: string) =>
  nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')

export function NovoProjeto({ aberto, aoFechar, aoCriado }: { aberto: boolean; aoFechar: () => void; aoCriado: (apelido: string) => void }) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const [nome, setNome] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    const d = dialogo.current
    if (!d) return
    if (aberto && !d.open) {
      setNome('')
      setErro(null)
      d.showModal()
    }
    if (!aberto && d.open) d.close()
  }, [aberto])

  async function criar() {
    if (!nome.trim() || ocupado) return
    setOcupado(true)
    setErro(null)
    const r = await escrever<{ projeto: Projeto }>('/api/projetos', { nome })
    setOcupado(false)
    if (!r.ok) return setErro(r.mensagem)
    aoCriado(r.projeto.apelido)
  }

  const apelido = apelidoDe(nome)
  return (
    <dialog ref={dialogo} className="liberar" aria-labelledby="novo-projeto-titulo" onClose={aoFechar}>
      <h2 id="novo-projeto-titulo">Novo projeto</h2>
      <p>Só o nome, por enquanto. Depois, na aba Configuração do projeto, você conecta o GitHub e escolhe os repositórios.</p>
      <label className="campo-texto">
        <span>Nome do projeto</span>
        <input
          className="campo-nome campo-largo"
          value={nome}
          maxLength={60}
          autoFocus
          onChange={(e) => setNome(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void criar()
            }
          }}
          placeholder="Ex.: Loja da Ana"
        />
      </label>
      <p className="dica">{apelido ? <>A pasta vai ser <code>~/projetos/{apelido}</code>.</> : 'O nome precisa ter pelo menos uma letra ou número.'}</p>
      {erro && (
        <p className="recusa" role="alert">
          {erro}
        </p>
      )}
      <div className="acoes">
        <button className="botao principal" disabled={!apelido || ocupado} onClick={() => void criar()}>
          {ocupado ? 'Criando…' : 'Criar projeto'}
        </button>
        <button className="botao" onClick={aoFechar}>
          Cancelar
        </button>
      </div>
    </dialog>
  )
}
