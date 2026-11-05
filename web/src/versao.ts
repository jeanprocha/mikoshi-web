// 05/11 (pedido do Jean): a tela é uma página só e não se recarrega sozinha. Depois de um deploy, uma aba aberta segue na versão
// anterior, e o que acabou de ir ao ar parece não existir (o botão Copiar "sumido" do cartão foi isso). A aba compara o que carregou
// com o index.html do servidor e, se mudou, pede para recarregar.
//
// A comparação usa o nome dos arquivos do build, que trazem o hash do conteúdo: assim não depende de ninguém lembrar de subir um
// número de versão, e o desenvolvimento local (sem /assets/ no index) nunca avisa.

const ARQUIVOS = /<script\b[^>]*\bsrc="(\/assets\/[^"]+)"|<link\b(?=[^>]*\brel="stylesheet")[^>]*\bhref="(\/assets\/[^"]+)"/g

/** O script e a folha do build que um HTML carrega. Vazia quando não há nenhum: uma página de erro não é uma versão nova. */
export function assinaturaDaPagina(html: string): string {
  return [...html.matchAll(ARQUIVOS)]
    .map((m) => m[1] ?? m[2])
    .sort()
    .join(' ')
}

/** Só vale com as duas assinaturas conhecidas. */
export function ehVersaoNova(carregada: string, noServidor: string): boolean {
  return carregada !== '' && noServidor !== '' && carregada !== noServidor
}

let nova: string | null = null
const ouvintes = new Set<() => void>()

/** A assinatura da versão que está no servidor, quando não é a desta aba. */
export const versaoNova = (): string | null => nova

/** Para o `useSyncExternalStore` do aviso. */
export function ouvirVersao(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte)
  return () => ouvintes.delete(ouvinte)
}

/** Tipos mínimos, como na guarda do login: os testes rodam sem DOM. */
type Buscar = (url: string, init: { redirect: 'manual'; cache: 'no-store' }) => Promise<Pick<Response, 'ok' | 'text'>>
type Janela = {
  document: { head: { innerHTML: string }; visibilityState: string; addEventListener: (tipo: string, f: () => void) => void }
  addEventListener: (tipo: string, f: () => void) => void
}

function marcar(valor: string | null) {
  if (valor === nova) return
  nova = valor
  for (const o of ouvintes) o()
}

/**
 * Lê o index.html sem seguir desvio: com o login do Cloudflare vencido, a resposta é o desvio para o login, e quem cuida disso é a
 * guarda do login. Sem resposta legível, fica como está. Se o servidor voltou à versão desta aba (um deploy desfeito), o aviso sai.
 */
export async function conferirVersao(carregada: string, buscar: Buscar = (url, init) => fetch(url, init as RequestInit)): Promise<void> {
  try {
    const r = await buscar('/', { redirect: 'manual', cache: 'no-store' })
    if (!r.ok) return
    const noServidor = assinaturaDaPagina(await r.text())
    if (noServidor === '') return
    marcar(ehVersaoNova(carregada, noServidor) ? noServidor : null)
  } catch {
    // sem rede: a próxima conferência resolve
  }
}

const INTERVALO_MS = 3 * 60_000

/** Confere ao abrir, a cada 3 minutos com a aba à vista e ao voltar para a aba, que é quando o Jean ia olhar a tela velha. */
export function vigiarVersao(w: Janela = globalThis as unknown as Janela) {
  const carregada = assinaturaDaPagina(w.document.head.innerHTML)
  if (carregada === '') return
  const conferir = () => {
    if (w.document.visibilityState === 'visible') void conferirVersao(carregada)
  }
  conferir()
  setInterval(conferir, INTERVALO_MS)
  w.document.addEventListener('visibilitychange', conferir)
  w.addEventListener('focus', conferir)
}
