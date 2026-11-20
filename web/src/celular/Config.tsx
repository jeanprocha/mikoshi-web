// A Configuração de um projeto no celular: a lista das seções (/p/<apelido>/config) e uma seção aberta
// (/p/<apelido>/config/<id>). A navegação é nova; o conteúdo de cada seção é o componente `Configuracao` da mesa, que já sabe
// montar cada formulário (git, VPN, banco, QA, variáveis, decisões, ficha). Reaproveitá-lo inteiro, com o índice e o título
// dele escondidos por CSS (config.css), mexe menos no código antigo do que remontar as sete seções com as mesmas props.

import { Configuracao, SECOES, type IdSecao } from '../Configuracao.tsx'
import { projeto as nomeDoProjeto } from '../formatos.ts'
import { Barra, corDaLinha, Icone, Sigla, useDados } from './pecas.tsx'
import { Elo, ir } from './rota.ts'
import './config.css'

export function ConfigDoCelular({ apelido, secao }: { apelido: string; secao: string | null }) {
  const { projetos, agora } = useDados()
  const nome = nomeDoProjeto(apelido)
  const atual = secao === null ? null : (SECOES.find((s) => s.id === secao) ?? null)
  const falhou = projetos?.find((p) => p.apelido === apelido)?.falhou ?? null

  if (atual) {
    return (
      <div className="c-tela" data-projeto={apelido}>
        <Barra titulo={atual.nome} lateral={nome} voltarPara={`/p/${apelido}/config`} />
        <div className={`c-rolagem ${corDaLinha(apelido, projetos)}`}>
          <div className="c-miolo c-cfg">
            <h1 className="c-so-leitor" tabIndex={-1}>
              {atual.nome} · {nome}
            </h1>
            {/* A chave refaz a seção (formulários abertos, avisos) ao trocar de uma para outra. */}
            <Configuracao key={atual.id} apelido={apelido} secao={atual.id} aoSecao={(s: IdSecao) => ir(`/p/${apelido}/config/${s}`)} agora={agora} falhou={falhou} />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="c-tela" data-projeto={apelido}>
      <Barra titulo="Configuração" lateral={nome} voltarPara={`/p/${apelido}`} />
      <div className={`c-rolagem ${corDaLinha(apelido, projetos)}`}>
        <div className="c-miolo c-cabeca">
          <h1 tabIndex={-1}>
            <Sigla apelido={apelido} como="img" /> {nome}
          </h1>
          {secao !== null && (
            <p className="c-estado-frase" role="alert">
              A seção “{secao}” não existe. Escolha uma da lista.
            </p>
          )}
        </div>
        {falhou && (
          <div className="c-miolo">
            <div className="c-aviso" role="alert">
              <b>{falhou.tipo === 'repositorios-invalidos' ? 'A atividade não abriu' : 'A última sessão da Arquiteta neste projeto caiu'}</b>
              <p className="c-cfg-erro">{falhou.mensagem.split('\n')[0]!.trim()}</p>
              <p>{falhou.tipo === 'repositorios-invalidos' ? 'Corrija as regras dos repositórios abaixo, em Integrações, e abra a atividade de novo.' : falhou.login ? 'O login do Claude Code na VPS expirou. Entre de novo pelo terminal (ssh -t mikoshi claude, depois /login) e entregue o pedido de novo.' : 'Nada foi feito nesta sessão. Entregue o pedido de novo quando der.'}</p>
            </div>
          </div>
        )}
        <div className="c-miolo c-lista-fim">
          <nav className="c-docs c-cfg-lista" aria-label="Seções da configuração">
            {SECOES.map((s) => (
              <Elo key={s.id} para={`/p/${apelido}/config/${s.id}`} className="c-doc">
                <span>
                  <b>{s.nome}</b>
                  <small>{s.texto}</small>
                </span>
                <Icone nome="segue" />
              </Elo>
            ))}
          </nav>
        </div>
      </div>
    </div>
  )
}
