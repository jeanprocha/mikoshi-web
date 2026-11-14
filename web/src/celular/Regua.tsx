// A Régua no celular: as rodadas de teste de cada referência, para consulta (ver a última rodada e comparar com as anteriores).
// A navegação é da casca; o conteúdo é a `Regua` de hoje, sem reescrever a lógica. O que ela tem de pensado para o computador
// (cabeçalho em ficha, tabela larga, botões em caixa-alta) é acertado em regua.css.

import { Regua } from '../Regua.tsx'
import { Barra } from './pecas.tsx'
import { ir } from './rota.ts'
import './regua.css'

export function ReguaDoCelular({ referencia }: { referencia: string | null }) {
  return (
    <div className="c-tela">
      <Barra titulo={referencia ?? 'Régua'} voltarPara={referencia ? '/regua' : '/'} />
      <div className="c-rolagem">
        <div className="c-miolo c-regua">
          <h1 className="c-so-leitor" tabIndex={-1}>
            {referencia ? `Régua: ${referencia}` : 'Régua'}
          </h1>
          {/* A mesma Régua da mesa: ela já chama os dados e abre os documentos da rodada. */}
          <Regua referencia={referencia} aoReferencia={(r) => ir('/regua/' + encodeURIComponent(r))} aoTodas={() => ir('/regua')} />
        </div>
      </div>
    </div>
  )
}
