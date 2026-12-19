// As regras de cada repositório de um projeto, além da permissão de git do
// projeto inteiro:
//
//   só leitura   nada de commit, push, branch ou PR. Garantido no próprio git:
//                o endereço de push aponta para um destino que não existe e os
//                ganchos pre-commit e pre-push recusam com o motivo. Um agente
//                com Bash ainda poderia desfazer; travar de vez é coisa da ponte.
//   protegidos   arquivos que o Claude não lê (credenciais versionadas, como o
//                config do Core): ficam sem permissão nenhuma no disco (000),
//                saem do onboarding e aparecem na ficha como "não ler".
//
// E o checkout da branch base: trocar a base na tela faz o clone ir para ela
// (fetch + checkout + avanço rápido), se não houver mudança local. Depois de
// qualquer checkout as proteções são reaplicadas, porque o git recria os
// arquivos com a permissão padrão.

import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join, normalize, sep } from 'node:path'
import type { RepositorioDoProjeto } from '../compartilhado/tipos.ts'
import { caminhos } from './config.ts'
import { gravarPoliticaDaTela, lerPoliticaDaTela, repositoriosDaArquiteta } from './gitprojeto.ts'
import { acimaDoTeto, LIMITES_DA_FICHA } from './limites-da-ficha.ts'
import { lerProjetos } from './projetos.ts'
import { chavesDoProjeto } from './sessao-chave.ts'

type Recusa = { ok: false; status: 400 | 404 | 409 | 500; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

const MARCA_GANCHO = '# mikoshi-web: repositório só leitura'
// Escrita só em algumas pastas e merge do Jean (2026-10-22, o Ctrl-e na fase 1 da REIN): os ganchos recusam o
// commit fora das pastas e o push direto na base. A ponte já recusa antes; o git é a segunda trava.
const MARCA_GANCHO_PASTAS = '# mikoshi-web: escrita só em algumas pastas'
const PUSH_BLOQUEADO = 'somente-leitura://mikoshi-web'
const CAMINHO = /^[A-Za-z0-9._@+-][A-Za-z0-9._@+/-]{0,199}$/

function saidaGit(args: string[], cwd: string, timeout = 120_000): Promise<{ ok: boolean; saida: string }> {
  return new Promise((ok) =>
    execFile('git', args, { cwd, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (erro, stdout, stderr) =>
      ok({ ok: !erro, saida: erro ? String(stderr).trim().split('\n').slice(-3).join(' ') || String(erro.message) : String(stdout) })
    )
  )
}

/** A branch em que o clone está, lida do HEAD (sem rodar git). */
export function branchAtual(pasta: string): string | null {
  try {
    const m = /^ref: refs\/heads\/(.+)$/m.exec(readFileSync(join(pasta, '.git', 'HEAD'), 'utf8'))
    return m ? m[1]!.trim() : null
  } catch {
    return null
  }
}

const repositorios = (raiz: string, apelido: string) => ((lerPoliticaDaTela(raiz, apelido)?.git as { repositorios?: RepositorioDoProjeto[] } | undefined)?.repositorios ?? [])

/** Um caminho relativo ao repositório que não sai dele. */
function dentro(pasta: string, rel: string): string | null {
  if (!CAMINHO.test(rel) || rel.split('/').some((p) => p === '..' || p === '.' || p === '')) return null
  const abs = normalize(join(pasta, rel))
  return abs.startsWith(normalize(pasta) + sep) && !abs.includes(`${sep}.git${sep}`) ? abs : null
}

/** Aplica no disco e no git as regras de um repositório. `antes` são as regras anteriores (para desfazer o que saiu). */
export async function aplicarRegras(r: RepositorioDoProjeto, antes?: RepositorioDoProjeto): Promise<string[]> {
  const notas: string[] = []
  const pasta = r.pasta
  if (!existsSync(join(pasta, '.git'))) return ['o clone não está na pasta']
  // Mudança de permissão não vira diferença no git.
  await saidaGit(['config', '--local', 'core.fileMode', 'false'], pasta)

  // Só leitura: a docs/.IA inteira fica local (nunca vira mudança no git).
  const exclude = join(pasta, '.git', 'info', 'exclude')
  // O exclude do git não aceita comentário na mesma linha: o marcador vai na linha de cima.
  const linhas = existsSync(exclude) ? readFileSync(exclude, 'utf8').split('\n') : []
  const MARCA = '# mikoshi-web: repositório só leitura, a docs/.IA é local'
  const sem: string[] = []
  for (let i = 0; i < linhas.length; i++) {
    if (linhas[i] === MARCA) {
      if (linhas[i + 1] === 'docs/.IA/') i++
      continue
    }
    sem.push(linhas[i]!)
  }
  while (sem.length && sem[sem.length - 1] === '') sem.pop()
  const novo = r.somenteLeitura ? [...sem, MARCA, 'docs/.IA/', ''] : [...sem, '']
  if (novo.join('\n') !== linhas.join('\n')) {
    mkdirSync(join(pasta, '.git', 'info'), { recursive: true })
    writeFileSync(exclude, novo.join('\n'))
  }

  const ganchos = join(pasta, '.git', 'hooks')
  if (r.somenteLeitura) {
    await saidaGit(['config', '--local', 'remote.origin.pushurl', PUSH_BLOQUEADO], pasta)
    mkdirSync(ganchos, { recursive: true })
    for (const g of ['pre-commit', 'pre-push']) {
      writeFileSync(
        join(ganchos, g),
        `#!/bin/sh\n${MARCA_GANCHO}\necho "Este repositório é só leitura na Mikoshi (Configuração > Integrações > Repositórios): nada de ${g === 'pre-commit' ? 'commit' : 'push'}." >&2\nexit 1\n`,
        { mode: 0o755 }
      )
    }
  } else {
    const atual = await saidaGit(['config', '--local', '--get', 'remote.origin.pushurl'], pasta)
    if (atual.ok && atual.saida.trim() === PUSH_BLOQUEADO) await saidaGit(['config', '--local', '--unset', 'remote.origin.pushurl'], pasta)
    for (const g of ['pre-commit', 'pre-push']) {
      const arq = join(ganchos, g)
      if (existsSync(arq) && /mikoshi-web: (repositório só leitura|escrita só em)/.test(readFileSync(arq, 'utf8'))) unlinkSync(arq)
    }
    const pastas = (r.escritaSoEm ?? []).filter((p) => /^[A-Za-z0-9._/-]{1,120}$/.test(p) && !p.split('/').includes('..'))
    if (pastas.length) {
      mkdirSync(ganchos, { recursive: true })
      // 17/11 (REIN, Ctrl-e acha o C7): a entrada pode ser um ARQUIVO (`includes/classes/utilitarios/EmbutidoC7.php`): a tela e a guarda
      // da ponte aceitam, e só com `entrada/*` o gancho barraria o commit dele no fim da atividade. Cada entrada casa por ela mesma e
      // pelo que há dentro dela.
      const casos = pastas.map((p) => p.replace(/\/+$/, '')).map((p) => `${p}|${p}/*`).join('|')
      writeFileSync(
        join(ganchos, 'pre-commit'),
        `#!/bin/sh\n${MARCA_GANCHO_PASTAS}\nfora=""\nfor f in $(git diff --cached --name-only); do\n  case "$f" in\n    ${casos}) ;;\n    *) fora="$fora $f" ;;\n  esac\ndone\nif [ -n "$fora" ]; then\n  echo "Neste repositório a Mikoshi só escreve em ${pastas.join(', ')} (Configuração > Integrações > Repositórios). Fora disso:$fora" >&2\n  exit 1\nfi\n`,
        { mode: 0o755 }
      )
      notas.push(`escrita só em ${pastas.join(', ')}`)
    }
    if (r.mergeDoJean) {
      mkdirSync(ganchos, { recursive: true })
      const base = (r.branchBase ?? '').replace(/[^A-Za-z0-9._/-]/g, '')
      // Decisão do Jean (2026-10-25): num repositório de outra equipe (com pastas de escrita, como o Ctrl-e) o merge na base
      // passou a ser feito PELA PLATAFORMA, com o ok dele no cartão de merge ao concluir a atividade. O gancho continua
      // barrando todo push na base — o dos agentes, o de quem rodar `git push` à mão. A plataforma (a ponte da Mikoshi) é a
      // única que o pula, e só nesse passo: `git push --no-verify` depois do ok, quando o gancho do clone é ESTE (a ponte
      // confere a marca da segunda linha, `MARCA_GANCHO_PASTAS`). Por isso o gancho NÃO lê variável de ambiente nenhuma:
      // não há trinco escrito aqui para um agente descobrir, e `--no-verify` o envelope já barra a eles.
      // Sem pastas de escrita o repositório segue como antes: o merge é do Jean, por PR.
      const pelaPlataforma = pastas.length > 0
      const mensagem = pelaPlataforma
        ? 'O merge na base deste repositório é feito pela plataforma (Mikoshi) com o ok do Jean no cartão de merge ao concluir a atividade; agente nenhum empurra para cá. A Mikoshi só publica a branch da atividade.'
        : 'O merge na base deste repositório é do Jean, por PR: a Mikoshi só publica a branch da atividade.'
      writeFileSync(
        join(ganchos, 'pre-push'),
        `#!/bin/sh\n${MARCA_GANCHO_PASTAS}\nwhile read local_ref local_sha remote_ref remote_sha; do\n  case "$remote_ref" in\n    refs/heads/master|refs/heads/main${base ? `|refs/heads/${base}` : ''}) echo "${mensagem}" >&2; exit 1 ;;\n  esac\ndone\nexit 0\n`,
        { mode: 0o755 }
      )
      notas.push(pelaPlataforma ? 'push na base recusado a quem não é a plataforma: o merge sai pelo cartão de merge, com o seu ok' : 'push na base recusado: o merge é seu, por PR')
    }
  }

  const agora = new Set(r.protegidos ?? [])
  for (const rel of antes?.protegidos ?? []) {
    if (agora.has(rel)) continue
    const abs = dentro(pasta, rel)
    if (abs && existsSync(abs)) chmodSync(abs, 0o644)
    if (abs) await saidaGit(['update-index', '--no-skip-worktree', '--', rel], pasta)
  }
  for (const rel of agora) {
    const abs = dentro(pasta, rel)
    if (!abs) continue
    if (!existsSync(abs)) {
      notas.push(`${rel} não existe nesta branch (fica protegido quando aparecer)`)
      continue
    }
    if (statSync(abs).isFile()) {
      chmodSync(abs, 0o000)
      // Sem leitura, o git não consegue comparar o arquivo e o marca como modificado
      // (visto no Core em 2026-10-18). skip-worktree: ele nem tenta ler.
      await saidaGit(['update-index', '--skip-worktree', '--', rel], pasta)
    }
  }
  return notas
}

/** Leva o clone para a branch base, se não houver mudança local, e reaplica as proteções. */
export async function checkoutDaBase(r: RepositorioDoProjeto): Promise<{ feito: boolean; mensagem: string }> {
  const base = r.branchBase
  if (!base) return { feito: false, mensagem: 'sem branch base' }
  const pasta = r.pasta
  if (branchAtual(pasta) === base) {
    await aplicarRegras(r)
    return { feito: true, mensagem: `já estava em ${base}` }
  }
  // Os protegidos voltam a ser legíveis só para o git poder trocar a branch.
  for (const rel of r.protegidos ?? []) {
    const abs = dentro(pasta, rel)
    if (abs && existsSync(abs)) chmodSync(abs, 0o644)
    if (abs) await saidaGit(['update-index', '--no-skip-worktree', '--', rel], pasta)
  }
  try {
    const sujo = await saidaGit(['status', '--porcelain', '--untracked-files=no'], pasta)
    if (!sujo.ok) return { feito: false, mensagem: `não consegui ler o estado do clone: ${sujo.saida}` }
    if (sujo.saida.trim()) return { feito: false, mensagem: `há mudanças locais no clone; ele continua em ${branchAtual(pasta) ?? '?'}` }
    const f = await saidaGit(['fetch', '--quiet', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], pasta, 10 * 60_000)
    if (!f.ok) return { feito: false, mensagem: `fetch de ${base} falhou: ${f.saida}` }
    const existe = (await saidaGit(['rev-parse', '--verify', '--quiet', `refs/heads/${base}`], pasta)).ok
    const c = existe ? await saidaGit(['checkout', '--quiet', base], pasta) : await saidaGit(['checkout', '--quiet', '-b', base, '--track', `origin/${base}`], pasta)
    if (!c.ok) return { feito: false, mensagem: `checkout de ${base} falhou: ${c.saida}` }
    if (existe) {
      const ff = await saidaGit(['merge', '--ff-only', '--quiet', `origin/${base}`], pasta)
      if (!ff.ok) return { feito: true, mensagem: `em ${base}, mas não avançou até origin/${base} (${ff.saida})` }
    }
    return { feito: true, mensagem: `clone em ${base}` }
  } finally {
    await aplicarRegras(r)
  }
}

const MARCA_INICIO = '<!-- repositorios:inicio (mantido pela mikoshi-web; não edite à mão) -->'
const MARCA_FIM = '<!-- repositorios:fim -->'

/** A seção da ficha que a Arquiteta lê: o que é só leitura e o que não se lê. */
function sincronizarFicha(raiz: string, apelido: string) {
  const arq = join(raiz, 'acessos', apelido, 'ACESSOS.md')
  if (!existsSync(arq)) return
  const texto = readFileSync(arq, 'utf8')
  const repos = repositorios(raiz, apelido)
  const linhas = repos.map((r) => {
    const nome = basename(r.pasta)
    const partes = [`- \`${nome}\` (\`${r.pasta}\`): base \`${r.branchBase ?? '?'}\``]
    partes.push(r.somenteLeitura ? '**só leitura**: nada de commit, push, branch ou PR' : 'pode commitar conforme o nível de git do projeto')
    if (r.protegidos?.length) partes.push(`**não leia, não abra e não cite**: ${r.protegidos.map((p) => `\`${p}\``).join(', ')}`)
    return partes.join(' · ')
  })
  const secao = `${MARCA_INICIO}\n## Repositórios\n\n${linhas.length ? linhas.join('\n') : 'Nenhum ainda.'}\n${MARCA_FIM}`
  const i = texto.indexOf(MARCA_INICIO)
  const f = texto.indexOf(MARCA_FIM)
  const novo = i >= 0 && f > i ? texto.slice(0, i) + secao + texto.slice(f + MARCA_FIM.length) : `${texto.trimEnd()}\n\n${secao}\n`
  writeFileSync(arq, novo, { mode: 0o600 })
}

export async function salvarRegrasRepositorio(raiz: string, apelido: string, corpo: unknown): Promise<{ ok: true; notas: string[] } | Recusa> {
  const p = lerProjetos(raiz).find((x) => x.apelido === apelido)
  if (!p) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const antes = repositorios(raiz, apelido).find((r) => basename(r.pasta) === c.repositorio)
  if (!antes) return recusa(404, 'repositorio-inexistente', 'Repositório não encontrado neste projeto.')
  if (typeof c.somenteLeitura !== 'boolean') return recusa(400, 'regra-invalida', 'Diga se o repositório é só leitura.')
  const brutos = Array.isArray(c.protegidos) ? c.protegidos : []
  // O teto é o da ponte (era 30 aqui e 50 lá): a ponte recusa a atividade inteira se passar, então a recusa é ao salvar.
  const protegidosDemais = acimaDoTeto(brutos.length, LIMITES_DA_FICHA.protegidos, 'arquivo', 'arquivos', 'em "protegidos"')
  if (protegidosDemais) return recusa(400, 'protegidos-demais', protegidosDemais)
  const protegidos: string[] = []
  for (const b of brutos) {
    const t = typeof b === 'string' ? b.trim().replace(/^\.?\//, '') : ''
    if (!t) continue
    if (!dentro(antes.pasta, t)) return recusa(400, 'caminho-invalido', `"${String(b).slice(0, 80)}" não é um caminho dentro do repositório (ex.: app/config/config.php).`)
    if (existsSync(join(antes.pasta, t)) && statSync(join(antes.pasta, t)).isDirectory()) return recusa(400, 'caminho-e-pasta', `"${t}" é uma pasta; proteja os arquivos dela, um por linha.`)
    if (!protegidos.includes(t)) protegidos.push(t)
  }
  // Escrita só em algumas pastas e merge do Jean (2026-10-22). Pasta: caminho relativo que não sai do repositório.
  const brutasEscrita = Array.isArray(c.escritaSoEm) ? c.escritaSoEm : []
  const escritaDemais = acimaDoTeto(brutasEscrita.length, LIMITES_DA_FICHA.escritaSoEm, 'caminho', 'caminhos', "em 'escrita só em'")
  if (escritaDemais) return recusa(400, 'escrita-so-em-demais', escritaDemais)
  const escritaSoEm: string[] = []
  for (const b of brutasEscrita) {
    const t = typeof b === 'string' ? b.trim().replace(/^\.?\//, '').replace(/\/+$/, '') : ''
    if (!t) continue
    if (!dentro(antes.pasta, t)) return recusa(400, 'caminho-invalido', `"${String(b).slice(0, 80)}" não é uma pasta dentro do repositório (ex.: api/v1).`)
    if (!escritaSoEm.includes(t)) escritaSoEm.push(t)
  }
  if (escritaSoEm.length && c.somenteLeitura) return recusa(400, 'regra-invalida', 'Só leitura e pastas de escrita ao mesmo tempo não combinam: escolha um.')
  const mergeDoJean = c.mergeDoJean === true
  // 19/12 (task 22577): a 6.6.1 do Core recebeu um commit de outra equipe no meio da atividade e o merge foi recusado por não ser avanço rápido.
  // Ao contrário de `mergeDoJean` (ausente = desliga), AUSENTE mantém o que a ficha tem: a tela de hoje não manda o campo, e salvar as
  // regras por ela não pode desligá-lo sem querer. `false` apaga o campo (a ficha não acumula `false`). O campo não instala gancho nenhum.
  if (c.baseAndaSozinha !== undefined && c.baseAndaSozinha !== null && typeof c.baseAndaSozinha !== 'boolean') return recusa(400, 'regra-invalida', 'baseAndaSozinha é verdadeiro ou falso.')
  let baseAndaSozinha = typeof c.baseAndaSozinha === 'boolean' ? c.baseAndaSozinha : antes.baseAndaSozinha === true
  // Ficha que ficaria só leitura COM a marca: a ponte recusa essa lista inteira e a atividade não abriria. A marca que já estava cai, e a nota diz.
  // O conector manda o estado inteiro (com o `true` que já estava), então "já estava ligada" vale tanto com o campo ausente quanto com `true`.
  const jaLigada = antes.baseAndaSozinha === true
  const perdeuAMarca = baseAndaSozinha && c.somenteLeitura === true && jaLigada
  if (perdeuAMarca) baseAndaSozinha = false
  // As duas combinações que a ponte não honra, pelo estado FINAL da ficha: só leitura nunca mergeia, e `mergeDoJean` sem pasta de escrita é PR do
  // Jean (a marca ficaria sem efeito). Só recusa quem LIGA agora: desligar, ou salvar outra regra de uma ficha antiga, segue passando.
  if (c.baseAndaSozinha === true && !jaLigada) {
    if (c.somenteLeitura) return recusa(400, 'regra-invalida', 'Só leitura e base que anda sozinha ao mesmo tempo não combinam: um repositório só leitura não recebe merge.')
    if (mergeDoJean && !escritaSoEm.length) return recusa(400, 'regra-invalida', 'Base que anda sozinha não vale com merge do Jean sem pastas de escrita: o merge é do Jean, por PR, e a marca não teria efeito.')
  }
  const depois: RepositorioDoProjeto = {
    ...antes,
    somenteLeitura: c.somenteLeitura,
    protegidos,
    ...(escritaSoEm.length ? { escritaSoEm } : { escritaSoEm: undefined }),
    ...(mergeDoJean ? { mergeDoJean: true } : { mergeDoJean: undefined }),
    ...(baseAndaSozinha ? { baseAndaSozinha: true } : { baseAndaSozinha: undefined })
  }
  gravarPoliticaDaTela(raiz, apelido, p.nome ?? apelido, (pol) => {
    const git = (pol.git ?? {}) as { repositorios?: RepositorioDoProjeto[] }
    return { ...pol, git: { ...git, repositorios: (git.repositorios ?? []).map((r) => (r.pasta === antes.pasta ? depois : r)) } }
  })
  const notas = await aplicarRegras(depois, antes)
  if (perdeuAMarca) notas.push('a marca "base anda sozinha" saiu: um repositório só leitura não recebe merge')
  sincronizarFicha(raiz, apelido)
  avisarASessaoDasRegras(raiz, apelido)
  return { ok: true, notas }
}

/**
 * 17/11 (REIN, Ctrl-e acha o C7): a Arquiteta pediu ao Jean para ampliar o "escrita só em" do Ctrle no meio da atividade; ele salvou,
 * respondeu o cartão, e a guarda seguiu negando: a ponte recebe a lista de repositórios UMA vez, no pedido de abertura. A saída foi
 * cancelar a atividade e reenviar o pedido (12 minutos). Agora cada vez que as regras de um repositório são salvas a lista inteira,
 * como a Arquiteta a recebe, vai para `sessoes/<chave>.repositorios.json` (a `arq-<apelido>`, ou a `at-<slug>` de cada atividade ativa no projeto com executor), com a hora. A ponte que está rodando relê o arquivo
 * a cada retorno de ferramenta e aplica as REGRAS (escrita só em, protegidos, merge do Jean) aos repositórios que já tinha; a que
 * nascer depois ignora o que for mais velho que ela (a lista dela já veio com a regra). Falha aqui não desfaz o que foi salvo.
 */
export function avisarASessaoDasRegras(raiz: string, apelido: string): void {
  try {
    const sessoes = caminhos(raiz).sessoes
    if (!existsSync(sessoes)) return
    const conteudo = `${JSON.stringify({ em: new Date().toISOString(), repositorios: repositoriosDaArquiteta(raiz, apelido) })}\n`
    // Com executor cada atividade ativa tem a sessão dela (`at-<slug>`), e todas precisam saber da regra nova; sem, é a `arq-` do projeto.
    // A `arq-` do onboarding também recebe: é a sessão que ainda pode estar de pé sem atividade.
    for (const { chave } of chavesDoProjeto(raiz, apelido)) {
      const arquivo = join(sessoes, `${chave}.repositorios.json`)
      const temporario = `${arquivo}.web-${process.pid}-${Date.now()}`
      writeFileSync(temporario, conteudo, 'utf8')
      renameSync(temporario, arquivo)
    }
  } catch {
    // a regra já está salva; a sessão em curso só não fica sabendo
  }
}

/** Depois de salvar a base: leva o clone para ela. */
export async function aposTrocarBase(raiz: string, apelido: string, repositorio: unknown): Promise<{ feito: boolean; mensagem: string }> {
  const r = repositorios(raiz, apelido).find((x) => basename(x.pasta) === repositorio)
  if (!r) return { feito: false, mensagem: 'repositório não encontrado' }
  const res = await checkoutDaBase(r)
  sincronizarFicha(raiz, apelido)
  return res
}
