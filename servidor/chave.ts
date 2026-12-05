// Libera, lista e revoga os navegadores que podem escrever na plataforma.
// Roda na VPS, no terminal do Jean:
//
//   ssh -t mikoshi node --no-warnings mikoshi-web/servidor/chave.ts autorizar <hash> "<nome>"
//   ssh -t mikoshi node --no-warnings mikoshi-web/servidor/chave.ts listar
//   ssh -t mikoshi node --no-warnings mikoshi-web/servidor/chave.ts revogar "<nome>"
//   ssh -t mikoshi node --no-warnings mikoshi-web/servidor/chave.ts conversa      (libera o Claude Code a abrir atividade e responder cartão; ver chaves.ts)
//
// `autorizar` e `revogar` exigem terminal interativo e um "sim" digitado: é o
// que separa o Jean de um agente, que roda sem terminal. O hash vem da tela
// (Liberar escrita); a chave em si nunca sai do navegador.

import { createInterface } from 'node:readline/promises'
import { type Chave, caminhoChaves, caminhoDaChaveDaConversa, criarChaveDaConversa, gravarChaves, HASH, lerChaves, NOME_DA_CHAVE_DA_CONVERSA, revogarChaveDaConversa } from './chaves.ts'
import { lerConfig } from './config.ts'

const raiz = lerConfig().raiz
const [comando, ...resto] = process.argv.slice(2)

function sair(mensagem: string, codigo = 1): never {
  console.error(mensagem)
  process.exit(codigo)
}

async function confirmar(pergunta: string): Promise<boolean> {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    sair('Este comando precisa de um terminal interativo. Rode com ssh -t, do seu terminal.')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const r = (await rl.question(`${pergunta} Digite sim para confirmar: `)).trim().toLowerCase()
  rl.close()
  return r === 'sim'
}

const curto = (h: string) => `${h.slice(0, 8)}…`

if (comando === 'listar') {
  const chaves = lerChaves(raiz)
  if (!chaves.length) console.log(`Nenhum navegador liberado (${caminhoChaves(raiz)}).`)
  for (const c of chaves) console.log(`${c.nome.padEnd(24)} ${curto(c.hash)}  liberado em ${c.criadaEm.slice(0, 16).replace('T', ' ')}`)
} else if (comando === 'autorizar') {
  const [hash, ...nomeEmPartes] = resto
  if (!hash || !HASH.test(hash)) sair('Uso: autorizar <hash de 64 caracteres, da tela Liberar escrita> "<nome>"')
  const nome = (nomeEmPartes.join(' ').trim() || 'navegador').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40) || 'navegador'
  const chaves = lerChaves(raiz)
  if (chaves.some((c) => c.hash === hash)) sair(`Este navegador já está liberado (${curto(hash)}).`, 0)
  if (!(await confirmar(`Liberar o navegador "${nome}" (${curto(hash)}) para responder à Arquiteta e abrir atividades?`))) sair('Nada mudou.')
  const nova: Chave = { nome, hash, criadaEm: new Date().toISOString() }
  gravarChaves(raiz, [...chaves, nova])
  console.log(`Liberado: ${nome} (${curto(hash)}). A tela percebe sozinha em alguns segundos.`)
} else if (comando === 'revogar') {
  const alvo = resto.join(' ').trim()
  if (!alvo) sair('Uso: revogar "<nome>" ou revogar <começo do hash>')
  const chaves = lerChaves(raiz)
  const sai = chaves.filter((c) => c.nome === alvo || (alvo.length >= 6 && c.hash.startsWith(alvo)))
  if (!sai.length) sair(`Nenhum navegador com o nome ou hash "${alvo}".`)
  if (!(await confirmar(`Revogar ${sai.map((c) => `"${c.nome}" (${curto(c.hash)})`).join(', ')}?`))) sair('Nada mudou.')
  gravarChaves(raiz, chaves.filter((c) => !sai.includes(c)))
  // A chave da conversa tem também o arquivo no cofre: revogada, ele sai junto (o hash sem a chave não serve a ninguém).
  if (sai.some((c) => c.nome === NOME_DA_CHAVE_DA_CONVERSA)) revogarChaveDaConversa(raiz)
  console.log(`Revogado. ${chaves.length - sai.length} chave(s) continuam liberadas.`)
} else if (comando === 'conversa') {
  // 05/12: a chave do Claude Code (o servidor MCP da ponte), para ele abrir atividade e responder cartão pela mesma trava das
  // escritas. Gerada e guardada aqui, nunca impressa; o ok de cada abertura e de cada resposta continua sendo o cartão de permissão
  // do Claude Code. A trava não distingue o que a chave faz: quem a tem pode tudo o que um navegador liberado pode.
  const ja = lerChaves(raiz).some((c) => c.nome === NOME_DA_CHAVE_DA_CONVERSA)
  const pergunta = ja
    ? 'O Claude Code já está liberado. Trocar a chave dele por uma nova (a antiga deixa de valer)?'
    : 'Liberar o Claude Code (as sessões que você abre na VPS) para abrir atividades e responder os cartões delas (ok de SPEC, plano, merge e conclusão) na plataforma? Cada abertura e cada resposta continuam pedindo o seu ok no cartão de permissão do Claude.'
  if (!(await confirmar(pergunta))) sair('Nada mudou.')
  const r = criarChaveDaConversa(raiz)
  console.log(`Liberado: ${NOME_DA_CHAVE_DA_CONVERSA} (${curto(r.hash)}). A chave ficou em ${caminhoDaChaveDaConversa(raiz)} e não é mostrada. Para tirar: revogar "${NOME_DA_CHAVE_DA_CONVERSA}".`)
} else {
  sair('Comandos: autorizar <hash> "<nome>" · listar · revogar "<nome>" · conversa')
}
