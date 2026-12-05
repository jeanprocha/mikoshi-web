import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { criarServidor } from '../servidor/http.ts'
import { abertura, criarRecebida, homeDe, lerProjetos, MODELO_ARQUITETA } from '../servidor/projetos.ts'
import { raizTemporaria } from './apoio.ts'

// ------------------------------------------------------------------ registro

test('projetos: lê o projetos.json, normaliza o apelido e ignora o inválido', () => {
  const raiz = raizTemporaria()
  assert.deepEqual(
    lerProjetos(raiz).map((p) => p.apelido),
    ['demo', 'laboratorio', 'sandbox']
  )
  writeFileSync(
    join(raiz, 'mikoshi-web/projetos.json'),
    JSON.stringify([{ apelido: 'DKT', pasta: '/home/jean/projetos/dkt' }, { apelido: '../fora', pasta: '/x' }, { apelido: 'sem-pasta' }, { apelido: 'dkt', pasta: '/dup' }])
  )
  assert.deepEqual(lerProjetos(raiz), [{ apelido: 'dkt', pasta: '/home/jean/projetos/dkt' }])
})

test('projetos: sem projetos.json, cada pasta de ~/projetos vira um projeto', () => {
  const raiz = raizTemporaria()
  rmSync(join(raiz, 'mikoshi-web/projetos.json'))
  mkdirSync(join(raiz, 'projetos/alfa'), { recursive: true })
  mkdirSync(join(raiz, 'projetos/beta'), { recursive: true })
  writeFileSync(join(raiz, 'projetos/nao-e-pasta.txt'), '')
  assert.deepEqual(
    lerProjetos(raiz).map((p) => [p.apelido, p.pasta]),
    [
      ['alfa', join(raiz, 'projetos/alfa')],
      ['beta', join(raiz, 'projetos/beta')]
    ]
  )
})

test('abertura: o mesmo envelope `iniciar` que a v1 manda', () => {
  const linha = abertura({ apelido: 'laboratorio', pasta: '/home/jean/projetos/laboratorio' }, 'duplicar uma tarefa')
  assert.ok(linha.endsWith('\n'))
  const j = JSON.parse(linha)
  assert.deepEqual(Object.keys(j), ['cmd', 'pedidoBase64', 'mensagemJeanBase64', 'projeto', 'home'])
  assert.equal(j.cmd, 'iniciar')
  assert.equal(Buffer.from(j.pedidoBase64, 'base64').toString('utf8'), 'duplicar uma tarefa')
  assert.equal(j.mensagemJeanBase64, j.pedidoBase64)
  assert.deepEqual(j.projeto, { apelido: 'laboratorio', pasta: '/home/jean/projetos/laboratorio' })
  assert.equal(j.home, '/home/jean')
  assert.equal(homeDe('/root/x'), '/root')
  assert.equal(homeDe('/srv/campo'), '/home/jean')
})

// ------------------------------------------------------------------ rotas

async function servidor(raiz: string, vivas: Set<string>, lancadas: { chave: string; modelo: string }[], falhar = false) {
  const s = criarServidor(
    { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null },
    {
      intervaloMs: 100,
      pingMs: 60000,
      // "Sem systemd" dito aqui, não deduzido da máquina: o padrão do servidor usa o systemctl de verdade onde a unidade da Conversa
      // está instalada, e este ajudante é o caso de fora da VPS (07/11: num dev em Linux o teste quebrava).
      systemd: null,
      checarSessao: async (a) => vivas.has(a),
      autorizar: () => true,
      lancar: async (chave, modelo) => {
        if (falhar) throw new Error('tmux: sem servidor')
        lancadas.push({ chave, modelo })
      }
    }
  )
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}

const abrir = (base: string, apelido: string, corpo: unknown, cab: Record<string, string> = {}) =>
  fetch(`${base}/api/projetos/${apelido}/atividades`, { method: 'POST', headers: { 'content-type': 'application/json', ...cab }, body: JSON.stringify(corpo) })

test('GET /api/projetos: estado da Arquiteta, contagens e recentes', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz, new Set(['laboratorio']), [])
  const lista = (await (await fetch(`${base}/api/projetos`)).json()) as any[]
  const por = Object.fromEntries(lista.map((p) => [p.apelido, p]))
  // laboratorio e demo têm pergunta aberta nas fixtures; sandbox não tem nada.
  assert.equal(por.laboratorio.arquiteta, 'espera-voce')
  assert.equal(por.demo.arquiteta, 'espera-voce')
  assert.equal(por.sandbox.arquiteta, 'livre')
  assert.equal(por.laboratorio.emCurso, 1)
  assert.equal(por.laboratorio.concluidas, 3)
  assert.ok(por.laboratorio.recentes.length <= 3)
  assert.equal(por.laboratorio.recentes[0].slug, 'laboratorio-2026-10-16-tarefas-vencidas-simulada')
  assert.equal(por.sandbox.ultimaEm, null)

  rmSync(join(raiz, 'mikoshi-ponte/sessoes/arq-laboratorio.pergunta.json'))
  const de_novo = (await (await fetch(`${base}/api/projetos`)).json()) as any[]
  assert.equal(de_novo.find((p) => p.apelido === 'laboratorio').arquiteta, 'trabalhando')
})

test('abrir: grava o pedido, limpa a sessão anterior, zera o fluxo e lança', async () => {
  const raiz = raizTemporaria()
  const sessoes = join(raiz, 'mikoshi-ponte/sessoes')
  for (const s of ['interromper', 'jsonl.visto', 'resposta.json', 'recado.json']) writeFileSync(join(sessoes, `arq-sandbox.${s}`), 'velho')
  writeFileSync(join(sessoes, 'arq-sandbox.pergunta.json'), '{"id":"velha"}')
  writeFileSync(join(sessoes, 'arq-sandbox.jsonl'), '{"event":"texto","texto":"de outra atividade"}\n')
  writeFileSync(join(sessoes, 'arq-sandbox.aviso.json'), '{"fica":true}')
  const lancadas: { chave: string; modelo: string }[] = []
  const base = await servidor(raiz, new Set(), lancadas)

  const r = await abrir(base, 'sandbox', { pedido: '  Quero um comando duplicar.  ' })
  assert.equal(r.status, 202)
  assert.deepEqual(lancadas, [{ chave: 'arq-sandbox', modelo: MODELO_ARQUITETA }])
  const pedido = JSON.parse(readFileSync(join(sessoes, 'arq-sandbox.pedido.json'), 'utf8'))
  assert.equal(Buffer.from(pedido.pedidoBase64, 'base64').toString('utf8'), 'Quero um comando duplicar.')
  assert.deepEqual(pedido.projeto, { apelido: 'sandbox', pasta: '/home/jean/projetos/sandbox' })
  for (const s of ['interromper', 'jsonl.visto', 'resposta.json', 'recado.json', 'pergunta.json']) assert.equal(existsSync(join(sessoes, `arq-sandbox.${s}`)), false, s)
  assert.equal(readFileSync(join(sessoes, 'arq-sandbox.jsonl'), 'utf8'), '')
  assert.equal(existsSync(join(sessoes, 'arq-sandbox.aviso.json')), true, 'o aviso é o outbox: fica')
})

test('abrir: recusas sem tocar em nada', async () => {
  const raiz = raizTemporaria()
  const sessoes = join(raiz, 'mikoshi-ponte/sessoes')
  const lancadas: { chave: string; modelo: string }[] = []
  const base = await servidor(raiz, new Set(['laboratorio']), lancadas)
  const erro = async (r: Response) => ({ status: r.status, erro: ((await r.json()) as { erro: string }).erro })
  const jsonlAntes = readFileSync(join(sessoes, 'arq-laboratorio.jsonl'), 'utf8')

  assert.deepEqual(await erro(await abrir(base, 'laboratorio', { pedido: 'x' })), { status: 409, erro: 'arquiteta-ocupada' })
  assert.deepEqual(await erro(await abrir(base, 'nao-existe', { pedido: 'x' })), { status: 404, erro: 'projeto-inexistente' })
  assert.deepEqual(await erro(await abrir(base, 'sandbox', { pedido: '   ' })), { status: 400, erro: 'pedido-invalido' })
  assert.deepEqual(await erro(await abrir(base, 'sandbox', { pedido: 'x'.repeat(20_001) })), { status: 400, erro: 'pedido-invalido' })
  assert.deepEqual(await erro(await abrir(base, 'sandbox', {})), { status: 400, erro: 'pedido-invalido' })
  assert.equal((await abrir(base, 'sandbox', { pedido: 'x' }, { origin: 'https://site-qualquer.example' })).status, 403)
  const texto = await fetch(`${base}/api/projetos/sandbox/atividades`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"pedido":"x"}' })
  assert.equal(texto.status, 415)

  assert.deepEqual(lancadas, [])
  assert.equal(readFileSync(join(sessoes, 'arq-laboratorio.jsonl'), 'utf8'), jsonlAntes)
  assert.equal(existsSync(join(sessoes, 'arq-laboratorio.pergunta.json')), true)
  assert.equal(existsSync(join(sessoes, 'arq-sandbox.pedido.json')), false)
})

test('abrir: a atividade nasce no envio (recebida), com o slug na resposta; a sobra de antes vai para o backlog', async () => {
  const raiz = raizTemporaria()
  const base = await servidor(raiz, new Set(), [])
  const r = await abrir(base, 'sandbox', { pedido: 'Confira a homologação por tipo de OS.' })
  assert.equal(r.status, 202)
  const { slug } = (await r.json()) as { slug: string }
  assert.match(slug, /^sandbox-\d{4}-\d{2}-\d{2}-confira-a-homologacao-por-tipo-de-os$/)
  const a = JSON.parse(readFileSync(join(raiz, 'atividades', slug, 'atividade.json'), 'utf8'))
  assert.equal(a.estado, 'recebida')
  assert.equal(a.objetivo, 'Confira a homologação por tipo de OS.')
  assert.equal(a.apelido, 'sandbox')
  assert.deepEqual(a.fases, [])
  assert.match(readFileSync(join(raiz, 'atividades', slug, 'historico.md'), 'utf8'), /> Confira a homologação/)

  // Outro pedido antes de a Arquiteta decidir: a recebida velha fecha como respondida (concluída, nunca cancelada) e é arquivada.
  const r2 = await abrir(base, 'sandbox', { pedido: 'Outra coisa.' })
  const { slug: slug2 } = (await r2.json()) as { slug: string }
  assert.notEqual(slug2, slug)
  assert.equal(existsSync(join(raiz, 'atividades', slug)), false)
  const velha = JSON.parse(readFileSync(join(raiz, 'backlog', slug, 'atividade.json'), 'utf8'))
  assert.equal(velha.estado, 'concluida')
  assert.equal(velha.respondida, true)
  assert.equal(typeof velha.concluidaEm, 'string')
  assert.match(readFileSync(join(raiz, 'backlog', slug, 'historico.md'), 'utf8'), /## Respondida/)
  assert.equal(JSON.parse(readFileSync(join(raiz, 'atividades', slug2, 'atividade.json'), 'utf8')).estado, 'recebida')

  // A lista já mostra a recebida em curso.
  const lista = (await (await fetch(`${base}/api/atividades`)).json()) as { emCurso: { slug: string; estado: string }[] }
  assert.ok(lista.emCurso.some((x) => x.slug === slug2 && x.estado === 'recebida'))

  // A velha aparece no backlog como respondida, não como cancelada.
  const depois = (await (await fetch(`${base}/api/atividades`)).json()) as { backlog: { slug: string; estado: string; respondida?: boolean }[] }
  const naLista = depois.backlog.find((x) => x.slug === slug)
  assert.equal(naLista?.estado, 'concluida')
  assert.equal(naLista?.respondida, true)
})

test('abrir: pedido grande (um SPEC colado) passa; falha do tmux vira 500 com a mensagem', async () => {
  const raiz = raizTemporaria()
  const ok = await servidor(raiz, new Set(), [])
  assert.equal((await abrir(ok, 'sandbox', { pedido: 'ç'.repeat(20_000) })).status, 202)
  const ruim = await servidor(raiz, new Set(), [], true)
  const r = await abrir(ruim, 'sandbox', { pedido: 'x' })
  assert.equal(r.status, 500)
  const j = (await r.json()) as { erro: string; mensagem: string }
  assert.equal(j.erro, 'falha-ao-lancar')
  assert.match(j.mensagem, /sem servidor/)
  // A Arquiteta não subiu: a atividade que nasceu neste envio some junto. A do pedido anterior (sem sessão de pé,
  // então sobra) já tinha ido para o backlog como respondida.
  const vivas = existsSync(join(raiz, 'atividades')) ? readdirSync(join(raiz, 'atividades')).filter((s) => s.startsWith('sandbox-')) : []
  assert.equal(vivas.length, 0, JSON.stringify(vivas))
  assert.equal(readdirSync(join(raiz, 'backlog')).filter((s) => s.startsWith('sandbox-')).length, 1)
})

// §11 R4 (31/10): a conversa da atividade nasce com ela.
test('abrir: a conversa da atividade nasce com ela — a primeira mensagem (pedido e pasta) na fila de ca-<slug> e a unidade de pé; não numa rodada de teste; sem systemd, nada', async () => {
  const raiz = raizTemporaria()
  const chamadas: string[] = []
  const s = criarServidor(
    { raiz, porta: 0, host: '127.0.0.1', pastaWeb: null, referencias: resolve('fixtures/referencias') },
    { intervaloMs: 100, pingMs: 60000, despachoMs: 0, checarSessao: async () => false, autorizar: () => true, lancar: async () => {}, systemd: async (acao, unidade) => (chamadas.push(`${acao} ${unidade}`), true) }
  )
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
  after(() => {
    s.closeAllConnections()
    s.close()
  })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const r = await abrir(base, 'sandbox', { pedido: 'Confira a homologação por tipo de OS.\nSem mexer no banco.' })
  assert.equal(r.status, 202)
  const j = (await r.json()) as { slug: string; conversa?: { chave: string; subiu: boolean } }
  // 06/11 (lote B): a abertura não abre turno — fica guardada e vai com a primeira mensagem de verdade; a unidade não sobe agora.
  assert.deepEqual(j.conversa, { chave: `ca-${j.slug}`, subiu: false })
  assert.deepEqual(chamadas, [])
  const base_ = join(raiz, 'mikoshi-ponte', 'conversas', `ca-${j.slug}`)
  assert.equal(existsSync(join(base_, 'entrada.jsonl')), false, 'nada na fila')
  const abertura = JSON.parse(readFileSync(join(base_, 'abertura.json'), 'utf8')) as { texto: string; contexto: unknown }
  assert.deepEqual(abertura.contexto, { tela: 'atividade', slug: j.slug })
  assert.match(abertura.texto, /acabou de nascer/)
  assert.ok(abertura.texto.includes(join(raiz, 'atividades', j.slug)), 'a pasta da atividade, com a barra do sistema')
  assert.match(abertura.texto, /> Confira a homologação por tipo de OS\.\n> Sem mexer no banco\./)
  assert.match(abertura.texto, /não conduz a atividade/)
  assert.match(abertura.texto, /Responda a ela, não a este contexto/)
  // 15/11 (E5): as regras de cartão (perguntas da PO, comportamento × nota de execução, formato, tamanho) moram só no prompt de sistema do chat
  // (mikoshi, ponte/conversa-projeto.mjs); a abertura traz fatos e aponta para lá, sem repetir regra que pudesse contradizê-lo.
  assert.match(abertura.texto, /prompt de sistema/, 'aponta para as regras')
  assert.match(abertura.texto, /"Para conferir"/, 'diz que o aviso do merge traz o que a Mikoshi mediu')
  for (const regra of [/a resposta vai NELAS/, /COMPORTAMENTO é tudo o que a pessoa/, /não cite o número do cartão/, /duas a quatro frases/, /160 palavras/]) assert.doesNotMatch(abertura.texto, regra, `regra duplicada na abertura: ${regra}`)
  // A primeira mensagem do Jean leva a abertura antes dela, uma vez só.
  const m = await fetch(`${base}/api/conversas/ca-${j.slug}/mensagem`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: 'oi' }) })
  assert.ok(m.status < 300, String(m.status))
  {
    const fila = readFileSync(join(base_, 'entrada.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { texto: string; em: string })
    assert.equal(fila.length, 2)
    assert.match(fila[0]!.texto, /acabou de nascer/)
    assert.equal(fila[1]!.texto, 'oi')
    // 22/11: a tela reconhece a fala do Jean pela hora da fila; a abertura, gravada no mesmo instante, tem de ficar com a hora MENOR.
    assert.ok(fila[1]!.em > fila[0]!.em, `a mensagem (${fila[1]!.em}) vem depois da abertura (${fila[0]!.em})`)
    assert.equal(((await m.json()) as { em: string }).em, fila[1]!.em)
    assert.equal(existsSync(join(base_, 'abertura.json')), false)
  }

  // 05/12 (decisão do Jean): a atividade aberta pela conversa do Claude Code (`semConversa: true`) nasce SEM o chat da web: quem lê o
  // cartão e recomenda é a própria sessão. Sem a conversa não há acompanhamento, e nenhuma unidade sobe.
  const r3 = await abrir(base, 'sandbox', { pedido: 'Pedido vindo da conversa do Claude.', semConversa: true })
  assert.equal(r3.status, 202)
  const j3 = (await r3.json()) as { slug: string; conversa?: unknown }
  assert.equal(typeof j3.slug, 'string', 'a atividade nasce como as outras')
  assert.equal(j3.conversa, undefined, 'sem a conversa da atividade')
  assert.equal(existsSync(join(raiz, 'mikoshi-ponte', 'conversas', `ca-${j3.slug}`)), false)
  assert.ok(!(chamadas as string[]).some((c) => c.includes(j3.slug)), 'e nenhuma unidade de chat foi consultada ou subida para ela')
  // Só o booleano `true` vale: qualquer outra coisa abre com a conversa, como sempre.
  const r4 = await abrir(base, 'sandbox', { pedido: 'Pedido comum, com um campo torto.', semConversa: 'sim' })
  assert.equal(typeof ((await r4.json()) as { conversa?: { chave: string } }).conversa?.chave, 'string')

  // Sem systemd (fora da VPS): a atividade nasce igual, sem conversa.
  const semSystemd = await servidor(raiz, new Set(), [])
  const r2 = await abrir(semSystemd, 'sandbox', { pedido: 'Outra.' })
  const j2 = (await r2.json()) as { slug: string; conversa?: unknown }
  assert.equal(j2.conversa, undefined)
  assert.equal(existsSync(join(raiz, 'mikoshi-ponte', 'conversas', `ca-${j2.slug}`)), false)
})

// 21/11 (B5): o comando `/exec-spec PROJ` não entra no nome da pasta; o título do documento, sim.
test('criarRecebida: /exec-spec e /exec-plan dão o nome pelo título do documento; sem documento ou pedido comum, o texto de sempre', () => {
  const raiz = raizTemporaria()
  const nome = (pedido: string) => criarRecebida(raiz, 'proj', pedido, new Date(2026, 10, 21)).slug
  assert.equal(nome('/exec-spec PROJ\n\n# Poda das bases: Ação e Fé (v2)\n\ncorpo'), 'proj-2026-11-21-poda-das-bases-acao-e-fe-v2')
  assert.equal(nome('/exec-plan\n   \n## Plano do Cache\ncorpo'), 'proj-2026-11-21-plano-do-cache')
  assert.equal(nome('/exec-spec PROJ'), 'proj-2026-11-21-exec-spec-proj')
  assert.equal(nome('/exec-spec PROJ\n\n---\n'), 'proj-2026-11-21-exec-spec-proj-2')
  assert.equal(nome('/exec-specificar algo'), 'proj-2026-11-21-exec-specificar-algo')
  assert.equal(nome('Confira a homologação por tipo de OS.'), 'proj-2026-11-21-confira-a-homologacao-por-tipo-de-os')
})
