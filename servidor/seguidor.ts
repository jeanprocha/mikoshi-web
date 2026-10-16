// Segue um JSONL que cresce: o `tail -F` da plataforma.
//
// Lê do byte 0, conta linhas (o `seq`), e entrega só as linhas completas com
// `seq >= desdeSeq`. A última linha sem `\n` fica guardada até completar: a
// ponte escreve linha a linha, mas uma leitura pode pegar a escrita no meio.
// O resto guardado é Buffer, não string, para não partir um caractere UTF-8 de
// dois bytes no limite de uma leitura.
//
// Gatilhos: `fs.watch` na PASTA (o arquivo pode ainda não existir, ou ser
// recriado) e um poll de reserva, porque `fs.watch` perde evento em alguns
// sistemas de arquivos. Arquivo que encolhe ou some é recomeço: `aoReiniciar`.

import { closeSync, existsSync, openSync, readSync, statSync, watch, type FSWatcher } from 'node:fs'
import { basename, dirname } from 'node:path'

export type OpcoesSeguidor = {
  arquivo: string
  desdeSeq?: number
  aoLinha: (linha: string, seq: number) => void
  aoReiniciar?: () => void
  intervaloMs?: number
}

export function seguir(op: OpcoesSeguidor): () => void {
  const desde = op.desdeSeq ?? 0
  let offset = 0
  let seq = 0
  let resto: Buffer = Buffer.alloc(0)
  let parado = false
  let lendo = false

  function recomecar() {
    offset = 0
    seq = 0
    resto = Buffer.alloc(0)
    op.aoReiniciar?.()
  }

  function ler() {
    if (parado || lendo) return
    lendo = true
    try {
      if (!existsSync(op.arquivo)) {
        if (offset > 0) recomecar()
        return
      }
      const tamanho = statSync(op.arquivo).size
      if (tamanho < offset) recomecar()
      if (tamanho === offset) return
      const fd = openSync(op.arquivo, 'r')
      try {
        const bloco = Buffer.alloc(tamanho - offset)
        const lidos = readSync(fd, bloco, 0, bloco.length, offset)
        offset += lidos
        let dados = Buffer.concat([resto, bloco.subarray(0, lidos)])
        let i: number
        while ((i = dados.indexOf(0x0a)) !== -1) {
          const linha = dados.subarray(0, i).toString('utf8')
          dados = dados.subarray(i + 1)
          if (seq >= desde) op.aoLinha(linha, seq)
          seq++
        }
        resto = Buffer.from(dados)
      } finally {
        closeSync(fd)
      }
    } catch {
      // Arquivo trocado no meio da leitura: o próximo gatilho tenta de novo.
    } finally {
      lendo = false
    }
  }

  let watcher: FSWatcher | null = null
  try {
    const nome = basename(op.arquivo)
    watcher = watch(dirname(op.arquivo), (_tipo, arquivo) => {
      if (!arquivo || arquivo === nome) ler()
    })
    watcher.on('error', () => {})
  } catch {
    // Pasta ainda não existe: sobra o poll.
  }
  const poll = setInterval(ler, op.intervaloMs ?? 1000)
  poll.unref()
  ler()

  return () => {
    parado = true
    clearInterval(poll)
    watcher?.close()
  }
}
