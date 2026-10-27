// O texto do ok do merge que a ponte escreve (`gate-merge`): os blocos que a tela tira do markdown para mostrar
// estruturados. Sem Node e sem DOM, como spec.ts: o cartão (web/src/Pedido.tsx) e os testes importam daqui.

/**
 * G.29 bloco 1b: o bloco do cartão do merge com o que a Arquiteta documentou por `documentar` (sem fase), como
 * `blocoDaDocumentacaoNoCartao` da ponte (mikoshi, src/main/agentes/ferramentas-fechamento.ts) o escreve — o título e, por
 * linha, "- d-N (base da verdade|base de conhecimento): `a`, `b` — motivo". A lista de documentos da base da verdade
 * ("**Base da verdade:**") é outro bloco e continua como está.
 */
export const BLOCO_DA_DOCUMENTACAO = '**Documentação escrita pela arquiteta (documentar):**'
export type DocumentacaoDoCartao = { id: string; base: string; arquivos: string[]; motivo: string }

/** Tira o bloco da documentação do texto do merge e devolve os itens; `itens` vazio (e o texto intacto) quando não o tem. */
export function extrairDocumentacaoDoMerge(texto: string): { texto: string; itens: DocumentacaoDoCartao[] } {
  const inicio = texto.indexOf(BLOCO_DA_DOCUMENTACAO)
  if (inicio === -1) return { texto, itens: [] }
  // O bloco vai até a linha em branco seguinte (o próximo bloco da ponte) ou o fim.
  const corpo = texto.slice(inicio + BLOCO_DA_DOCUMENTACAO.length)
  const fim = corpo.search(/\n\s*\n/)
  const linhas = (fim === -1 ? corpo : corpo.slice(0, fim)).split('\n')
  const itens: DocumentacaoDoCartao[] = []
  for (const l of linhas) {
    const m = /^- (\S+) \(([^)]*)\): (.*?)(?: — (.*))?$/.exec(l.trim())
    if (!m) continue
    itens.push({ id: m[1]!, base: m[2]!, arquivos: [...m[3]!.matchAll(/`([^`]+)`/g)].map((x) => x[1]!), motivo: (m[4] ?? '').trim() })
  }
  if (!itens.length) return { texto, itens: [] }
  const resto = texto.slice(0, inicio).replace(/\n*$/, '') + (fim === -1 ? '' : corpo.slice(fim))
  return { texto: resto, itens }
}
