// Copiar para a área de transferência: o texto, o ícone do botão e a leitura do que está aberto na tela.

/** Sem a API (página fora de contexto seguro, como o túnel por IP), vai pelo caminho antigo, um campo escondido. */
export async function copiarTexto(texto: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(texto)
  } catch {
    const t = document.createElement('textarea')
    t.value = texto
    t.style.position = 'fixed'
    t.style.opacity = '0'
    document.body.appendChild(t)
    t.select()
    document.execCommand('copy')
    t.remove()
  }
}

export function IconeCopiar({ feito }: { feito: boolean }) {
  return feito ? (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 8.5l3.2 3.2L13 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M10.5 3.5v-1h-8v8h1" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  )
}

const PARAGRAFO = new Set(['P', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'PRE', 'BLOCKQUOTE', 'DETAILS'])

/** Duas células lado a lado numa grade ou flex, com texto nas duas: na cópia ficam numa linha só, como na tela (id, critério e selo). */
function naMesmaLinha(a: Element | null, b: Element | null): boolean {
  const pai = a?.parentElement
  if (!a || !b || !pai || !a.textContent?.trim() || !b.textContent?.trim()) return false
  if (!/flex|grid/.test(getComputedStyle(pai).display)) return false
  const ra = a.getBoundingClientRect()
  const rb = b.getBoundingClientRect()
  return ra.width > 0 && rb.width > 0 && rb.top < ra.bottom && ra.top < rb.bottom && ra.right <= rb.left + 1
}

/**
 * O texto do que está aberto dentro de `raiz`, como se lê na tela. Lê a árvore em vez de `innerText` porque este traz o que a folha
 * põe em cima do texto (rótulo em caixa alta vira "DECIDIU SEM VOCÊ") e os botões do cartão ("VER COMPLETO") junto. Assim a mesma função
 * serve ao resumo e ao completo, sem uma segunda montagem do cartão que um dia deixaria de bater com a tela.
 */
export function textoVisivel(raiz: HTMLElement): string {
  let s = ''
  // Depois do marcador de lista, o bloco que vem dentro do item continua na mesma linha.
  let aposMarcador = false
  // O rótulo de seção fica colado no que ele nomeia.
  let aposRotulo = false
  const quebra = (n: 1 | 2) => {
    if (s === '' || aposMarcador) return
    const alvo = aposRotulo ? 1 : n
    const fim = s.match(/\n*$/)?.[0].length ?? 0
    if (fim < alvo) s += '\n'.repeat(alvo - fim)
  }
  const escrever = (t: string) => {
    const inicio = s === '' || s.endsWith('\n') || aposMarcador
    const limpo = inicio ? t.trimStart() : t
    if (limpo === '') return
    s += limpo
    aposMarcador = false
    aposRotulo = false
  }
  const andar = (no: Node, emPre: boolean, nivel: number) => {
    if (no.nodeType === Node.TEXT_NODE) {
      const cru = no.textContent ?? ''
      escrever(emPre ? cru : cru.replace(/\s+/g, ' '))
      return
    }
    if (!(no instanceof Element)) return
    const tag = no.tagName
    // A opção de uma pergunta é botão e é conteúdo; os outros botões são ação do cartão.
    if (tag === 'BUTTON' && !no.classList.contains('opcao')) return
    if (tag === 'svg' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'HR' || tag === 'IMG') return
    if (tag === 'DETAILS' && !(no as HTMLDetailsElement).open) return
    if (tag === 'BR') return void (s += '\n')
    if (tag === 'INPUT') {
      const i = no as HTMLInputElement
      if (i.type === 'radio' || i.type === 'checkbox') {
        escrever(i.checked ? '(x) ' : '( ) ')
        aposMarcador = true
      }
      return
    }
    // O campo de escrever só conta quando já tem texto: o rótulo de um campo vazio não diz nada a quem lê a cópia.
    if (no.classList.contains('campo-texto')) {
      const valor = no.querySelector('textarea')?.value.trim()
      if (valor) {
        quebra(1)
        escrever(`${no.querySelector('span')?.textContent ?? ''}: ${valor}`)
        quebra(1)
      }
      return
    }
    if (no.classList.contains('rec')) return escrever(` (${no.textContent})`)
    const estilo = getComputedStyle(no)
    if (estilo.display === 'none' || estilo.visibility === 'hidden') return

    const celula = tag === 'TD' || tag === 'TH'
    const inline = celula || estilo.display === 'inline' || estilo.display === 'contents' || estilo.display.startsWith('inline')
    const separado = estilo.display.startsWith('inline-')
    const emLista = no.parentElement?.closest('li') !== null
    const antes: 1 | 2 = (PARAGRAFO.has(tag) && !emLista) || no.classList.contains('quem') ? 2 : 1
    const depois: 1 | 2 = PARAGRAFO.has(tag) && !emLista ? 2 : 1

    const comAnterior = naMesmaLinha(no.previousElementSibling, no)
    const comProximo = naMesmaLinha(no, no.nextElementSibling)
    if (comAnterior) {
      s = s.replace(/\n+$/, '')
      s += ' · '
      aposMarcador = true
    } else if (!inline) quebra(antes)
    if (separado && !s.endsWith(' ')) escrever(' ')
    if (celula && no.previousElementSibling) escrever(' | ')
    if (tag === 'LI') {
      const lista = no.parentElement
      const ordem = lista?.tagName === 'OL' ? `${[...lista.children].indexOf(no) + 1}. ` : '- '
      s += '  '.repeat(nivel) + ordem
      aposMarcador = true
    }
    const proximoNivel = tag === 'UL' || tag === 'OL' ? nivel + (emLista ? 1 : 0) : nivel
    for (const filho of no.childNodes) andar(filho, emPre || tag === 'PRE', proximoNivel)
    if (tag === 'LI') aposMarcador = false
    if (separado) escrever(' ')
    if (!inline && !comProximo) quebra(depois)
    if (no.classList.contains('quem')) aposRotulo = true
  }
  for (const filho of raiz.childNodes) andar(filho, false, 0)
  return s
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
