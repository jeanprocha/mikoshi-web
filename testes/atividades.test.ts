import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { correcoesDoTechleadDe, documentacoesDe, origemDaFase, padroesDaFase, verificacaoDaFase } from '../compartilhado/agentes.ts'
import { custo, detalhe, listar, localizar, marcaDosAgentes, perguntasAbertas, profundidadeDaCadeia } from '../servidor/atividades.ts'
import { DA_PENDENCIA, DEMO, DKT, EM_FECHAMENTO, EM_QA, EM_TRIAGEM, ETIQUETAS, LAB, raizTemporaria, RENOMEAR, VENCIDAS } from './apoio.ts'

const raiz = raizTemporaria()

test('lista separa em curso e backlog', () => {
  const { emCurso, backlog } = listar(raiz)
  assert.deepEqual(emCurso.map((a) => a.slug).sort(), [DEMO, DKT, LAB, EM_QA, EM_TRIAGEM, EM_FECHAMENTO, DA_PENDENCIA].sort())
  assert.deepEqual(backlog.map((a) => a.slug), [VENCIDAS, ETIQUETAS, RENOMEAR], 'backlog do mais recente para o mais antigo')
})

test('em curso: o que espera o Jean vem antes do registrado', () => {
  const { emCurso } = listar(raiz)
  assert.equal(emCurso[emCurso.length - 1]?.slug, DKT)
  assert.ok(emCurso.slice(0, 2).every((a) => a.perguntaAberta !== null))
})

test('resumo da atividade executando', () => {
  const lab = listar(raiz).emCurso.find((a) => a.slug === LAB)!
  assert.equal(lab.estado, 'executando')
  assert.deepEqual(lab.fases, { total: 6, ok: 3, emCurso: 1, acrescentadas: 0 })
  assert.equal(lab.criterios, 6)
  assert.equal(lab.custo.totalUsd.toFixed(2), '1.55')
  assert.deepEqual(lab.perguntaAberta, { id: '1792123200000', tipo: 'pergunta' })
})

test('gate do plano aparece como pergunta da atividade aguardando-ok', () => {
  const d = detalhe(raiz, DEMO)!
  assert.equal(d.resumo.estado, 'aguardando-ok')
  assert.equal(d.pergunta?.tipo, 'gate-plano')
  assert.equal(d.pergunta?.decisoes?.length, 2)
})

test('custo de atividade antiga: custoTotalUsd sem custoFasesUsd era só fases', () => {
  const d = detalhe(raiz, RENOMEAR)!
  assert.equal(d.resumo.custo.totalUsd.toFixed(2), '2.61')
  assert.deepEqual(custo({ ...d.atividade, custoFasesUsd: 1, custoConducaoUsd: 0.5, custoTotalUsd: undefined }), {
    fasesUsd: 1,
    conducaoUsd: 0.5,
    totalUsd: 1.5
  })
})

test('custo ao vivo: enquanto a atividade roda, a estimativa da ponte vale e vem marcada', () => {
  const d = detalhe(raiz, RENOMEAR)!
  const rodando = { ...d.atividade, estado: 'executando' as const, custoFasesUsd: 1, custoConducaoUsd: 0, custoTotalUsd: undefined }
  assert.deepEqual(custo({ ...rodando, custoAoVivoUsd: 3.2 }), { fasesUsd: 1, conducaoUsd: 0, totalUsd: 3.2, aoVivo: true })
  // Estimativa atrasada (menor que o já gravado) não esconde o número real.
  assert.deepEqual(custo({ ...rodando, custoAoVivoUsd: 0.5 }), { fasesUsd: 1, conducaoUsd: 0, totalUsd: 1 })
  // Fechada, vale o total gravado no concluir.
  assert.deepEqual(custo({ ...rodando, estado: 'concluida' as const, custoTotalUsd: 2.5, custoAoVivoUsd: 3.2 }), { fasesUsd: 1, conducaoUsd: 0, totalUsd: 2.5 })
})

test('backlog não tem pergunta, mesmo com arquivo de pergunta do projeto', () => {
  assert.equal(detalhe(raiz, VENCIDAS)?.pergunta, null)
})

test('perguntas abertas de todos os projetos', () => {
  const ps = perguntasAbertas(raiz)
  assert.deepEqual(ps.map((p) => p.slug).sort(), [DEMO, LAB].sort())
})

test('slug inválido ou inexistente não acha nada', () => {
  assert.equal(localizar(raiz, '../backlog'), null)
  assert.equal(localizar(raiz, 'Maiusculo'), null)
  assert.equal(localizar(raiz, 'nao-existe-2026'), null)
  assert.equal(detalhe(raiz, 'nao-existe-2026'), null)
})

test('atividade.json quebrado é ignorado, não derruba a lista', () => {
  const r = raizTemporaria()
  writeFileSync(join(r, 'atividades', DKT, 'atividade.json'), '{ quebrado', 'utf8')
  const { emCurso } = listar(r)
  assert.ok(!emCurso.some((a) => a.slug === DKT))
  assert.equal(emCurso.length, 6)
})

test('pergunta apagada pela ponte some da atividade', () => {
  const r = raizTemporaria()
  rmSync(join(r, 'mikoshi-ponte', 'sessoes', 'arq-laboratorio.pergunta.json'))
  assert.equal(detalhe(r, LAB)?.pergunta, null)
})

/** Grava um atividade.json mínimo (com ou sem origem) em atividades/ ou backlog/ da raiz. */
function gravar(raizDeTeste: string, onde: 'atividades' | 'backlog', slug: string, titulo: string, origem?: { slug: string; titulo: string }) {
  const pasta = join(raizDeTeste, onde, slug)
  mkdirSync(pasta, { recursive: true })
  writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug, apelido: 'lab', titulo, estado: 'concluida', fases: [], criadaEm: '2026-10-24T10:00:00Z', ...(origem ? { origem } : {}) }))
}

test('cadeia de origens: 0 sem origem, 1 com um pai, 3 seguindo atividades e backlog', () => {
  const r = mkdtempSync(join(tmpdir(), 'mikoshi-cadeia-'))
  after(() => rmSync(r, { recursive: true, force: true }))
  gravar(r, 'backlog', 'a-raiz', 'Primeira')
  gravar(r, 'backlog', 'b-filha', 'Segunda', { slug: 'a-raiz', titulo: 'Primeira' })
  gravar(r, 'backlog', 'c-neta', 'Terceira', { slug: 'b-filha', titulo: 'Segunda' })
  gravar(r, 'atividades', 'd-bisneta', 'Quarta', { slug: 'c-neta', titulo: 'Terceira' })
  assert.deepEqual(profundidadeDaCadeia(r, 'a-raiz'), { profundidade: 0, primeira: undefined })
  assert.deepEqual(profundidadeDaCadeia(r, 'b-filha'), { profundidade: 1, primeira: 'Primeira' })
  // A bisneta está em atividades/ e os pais no backlog/: a busca olha nos dois.
  assert.deepEqual(profundidadeDaCadeia(r, 'd-bisneta'), { profundidade: 3, primeira: 'Primeira' })
  assert.deepEqual(profundidadeDaCadeia(r, 'nao-existe'), { profundidade: 0, primeira: undefined })
})

test('cadeia de origens: ciclo para sem repetir; pasta do pai ausente conta o elo e usa o título guardado', () => {
  const r = mkdtempSync(join(tmpdir(), 'mikoshi-cadeia-'))
  after(() => rmSync(r, { recursive: true, force: true }))
  gravar(r, 'backlog', 'x-um', 'Um', { slug: 'x-dois', titulo: 'Dois' })
  gravar(r, 'backlog', 'x-dois', 'Dois', { slug: 'x-um', titulo: 'Um' })
  assert.equal(profundidadeDaCadeia(r, 'x-um').profundidade, 1, 'x-um -> x-dois -> (x-um já visto)')
  gravar(r, 'atividades', 'y-filha', 'Filha', { slug: 'y-sumiu', titulo: 'Pai que sumiu' })
  assert.deepEqual(profundidadeDaCadeia(r, 'y-filha'), { profundidade: 1, primeira: 'Pai que sumiu' })
  // Sem backlog/ nem atividades/ na raiz: não quebra.
  const vazia = mkdtempSync(join(tmpdir(), 'mikoshi-cadeia-'))
  after(() => rmSync(vazia, { recursive: true, force: true }))
  assert.deepEqual(profundidadeDaCadeia(vazia, 'qualquer'), { profundidade: 0, primeira: undefined })
})

test('G.29: o detalhe traz o agente com a bola, a prova da QA, a triagem e as pendências, já validados', () => {
  const qa = detalhe(raiz, EM_QA)!
  assert.deepEqual([qa.resumo.estado, qa.resumo.agente], ['qa', 'qa'])
  assert.deepEqual([qa.qa?.veredito, qa.qa?.provados, qa.qa?.total, qa.qa?.rodada], ['reprovado', 3, 4, 1])
  assert.equal(qa.qa?.criterios.find((c) => c.resultado === 'falhou')?.id, 'C2')
  assert.deepEqual([qa.pendencias, qa.triagem], [null, null], 'sem o arquivo, null explícito: o SSE apaga o que sumiu')
  const correcao = qa.atividade.fases.find((f) => f.numero === 4)
  assert.deepEqual([correcao?.origem, correcao?.estado], ['qa', 'ok'], 'a fase de correção que a reprovação abriu')

  const tri = detalhe(raiz, EM_TRIAGEM)!
  assert.deepEqual([tri.resumo.estado, tri.resumo.agente], ['executando', 'techlead'])
  assert.equal(tri.triagem?.resposta, null, 'aberta: a Arquiteta ainda não respondeu')
  assert.match(tri.triagem?.motivo ?? '', /renumera/)
  assert.deepEqual([tri.triagem?.fase, tri.triagem?.bloqueia], [5, true])

  // G.29 blocos 1 e 1b na viva do techlead: a fase 7 é a correção própria dele, com os padrões e a verificação do projeto.
  const f7 = tri.atividade.fases.find((f) => f.numero === 7)
  assert.deepEqual([origemDaFase(f7?.origem), f7?.estado, padroesDaFase(f7?.padroes).length, verificacaoDaFase(f7?.verificacao)?.nova_falha], ['techlead', 'pendente', 1, true])
  assert.equal(correcoesDoTechleadDe(tri.atividade.correcoesDoTechlead), 1)
  assert.equal(verificacaoDaFase(tri.atividade.fases.find((f) => f.numero === 5)?.verificacao)?.nova_falha, false, 'a fase 5 passou na verificação')

  const fecha = detalhe(raiz, EM_FECHAMENTO)!
  assert.deepEqual([fecha.resumo.estado, fecha.resumo.agente], ['revisao', 'arquiteta'])
  assert.deepEqual([fecha.qa?.veredito, fecha.qa?.provados, fecha.qa?.total], ['aprovado', 6, 6])
  assert.deepEqual(fecha.pendencias?.map((p) => [p.id, p.subAtividade]), [['p-1', DA_PENDENCIA], ['p-2', null]])
  // G.29 bloco 1b: a documentação que a Arquiteta fez por `documentar` chega crua no atividade.json e a tela a lê com `documentacoesDe`.
  const docs = documentacoesDe(fecha.atividade.documentacoes)!
  assert.deepEqual(docs.map((d) => [d.id, d.base, d.arquivos, d.custoUsd]), [['d-1', 'conhecimento', ['docs/.IA/decisoes/0004-estado-vencida-na-listagem.md'], 0.04]])
  assert.equal(correcoesDoTechleadDe(fecha.atividade.correcoesDoTechlead), null, 'a Arquiteta conduziu sem correção do techlead: sem o campo')
  assert.equal(detalhe(raiz, DA_PENDENCIA)?.resumo.estado, 'registrada', 'a pendência registrada existe de verdade, para o link da tela abrir')

  // Atividade de antes do G.29: nenhum campo novo, e a bola é da Arquiteta.
  const lab = detalhe(raiz, LAB)!
  assert.deepEqual([lab.resumo.agente, lab.qa, lab.pendencias, lab.triagem], ['arquiteta', null, null, null])
})

test('G.29: arquivo dos agentes fora da forma vira null, não derruba o detalhe', () => {
  const r = raizTemporaria()
  const pasta = join(r, 'atividades', EM_FECHAMENTO)
  writeFileSync(join(pasta, 'qa.json'), '{ quebrado')
  writeFileSync(join(pasta, 'pendencias.json'), JSON.stringify({ pendencias: 'não é lista' }))
  writeFileSync(join(pasta, 'triagem.json'), JSON.stringify({ id: 't-9' }))
  const d = detalhe(r, EM_FECHAMENTO)!
  assert.deepEqual([d.qa, d.pendencias, d.triagem], [null, null, null])
  assert.equal(d.resumo.slug, EM_FECHAMENTO)
})

test('G.29: a marca dos agentes muda quando um dos três arquivos é gravado ou apagado', async () => {
  const r = raizTemporaria()
  const pasta = join(r, 'atividades', EM_TRIAGEM)
  const a = marcaDosAgentes(pasta)
  await new Promise((ok) => setTimeout(ok, 15))
  writeFileSync(join(pasta, 'qa.json'), '{}')
  const b = marcaDosAgentes(pasta)
  assert.notEqual(a, b)
  rmSync(join(pasta, 'triagem.json'))
  assert.notEqual(b, marcaDosAgentes(pasta))
})

test('G.29: na lista em curso, QA, revisão e merge contam como rodando; plano, como a SPEC', () => {
  const r = mkdtempSync(join(tmpdir(), 'mikoshi-ordem-'))
  after(() => rmSync(r, { recursive: true, force: true }))
  const estados = ['registrada', 'plano', 'spec', 'aguardando-merge', 'revisao', 'qa', 'executando']
  estados.forEach((estado, i) => {
    const pasta = join(r, 'atividades', `a-${estado}`)
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'atividade.json'), JSON.stringify({ slug: `a-${estado}`, apelido: 'lab', titulo: estado, estado, fases: [], criadaEm: `2026-10-27T10:0${i}:00Z` }))
  })
  const ordem = listar(r).emCurso.map((a) => a.estado)
  const rodando = ['executando', 'qa', 'revisao', 'aguardando-merge']
  assert.deepEqual(ordem.slice(0, 4).sort(), [...rodando].sort(), 'os que rodam vêm primeiro')
  assert.deepEqual(ordem.slice(4, 6).sort(), ['plano', 'spec'], 'a SPEC e o plano são a Arquiteta escrevendo, depois de quem roda')
  assert.equal(ordem.at(-1), 'registrada')
})

// 28/10: o modelo da QA do plano.json e o preview-ativo.json chegam no detalhe, já validados.
test('detalhe traz o modelo da QA do plano.json e o preview de pé; sem os arquivos, null', async () => {
  const fecha = detalhe(raiz, EM_FECHAMENTO)!
  assert.deepEqual(fecha.planoQa, { modelo: 'claude-sonnet-5', motivo: null })
  assert.equal(fecha.preview?.dePe, null, 'há o registro, mas sem preview.json a plataforma não sabe se o processo vive')
  assert.match(fecha.preview!.entrada, /\/preview\/rein-2026-10-27-tarefas-vencidas-na-listagem\//)
  assert.deepEqual(detalhe(raiz, DEMO)!.planoQa, { modelo: 'claude-haiku-4-5', motivo: 'as provas são só saída de comando, sem tela nem API: o Haiku dá conta e custa menos' })
  const lab = detalhe(raiz, LAB)!
  assert.deepEqual([lab.planoQa, lab.preview], [null, null])

  // Com o preview.json de um processo que morreu, o registro diz "caiu"; com um vivo (este mesmo processo), "de pé".
  const r = raizTemporaria()
  const pasta = join(r, 'atividades', EM_FECHAMENTO)
  writeFileSync(join(pasta, 'preview.json'), JSON.stringify({ pid: 2 ** 22 + 12345, base: '/preview/x/', rotas: [] }))
  assert.equal(detalhe(r, EM_FECHAMENTO)!.preview?.dePe, false)
  // 19/12: "vivo" agora é um processo que trabalha na pasta do projeto ou da atividade (o pid do registro é dado não confiável).
  const filho = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', cwd: pasta })
  try {
    await new Promise((ok) => setTimeout(ok, 150))
    writeFileSync(join(pasta, 'preview.json'), JSON.stringify({ pid: filho.pid, base: '/preview/x/', rotas: [] }))
    assert.equal(detalhe(r, EM_FECHAMENTO)!.preview?.dePe, true)
    // este mesmo processo (a web) e um vivo de fora do projeto não são um preview de pé
    writeFileSync(join(pasta, 'preview.json'), JSON.stringify({ pid: process.pid, base: '/preview/x/', rotas: [] }))
    assert.equal(detalhe(r, EM_FECHAMENTO)!.preview?.dePe, false)
    // atividade de instância: o registro é de outra máquina, e a web não afirma nada
    writeFileSync(join(pasta, 'preview.json'), JSON.stringify({ pid: filho.pid, base: '/preview/x/', rotas: [] }))
    const nome = JSON.parse(readFileSync(join(pasta, 'atividade.json'), 'utf8')).apelido as string
    writeFileSync(join(r, 'mikoshi-web', 'projetos.json'), JSON.stringify([{ apelido: nome, pasta: pasta, executor: 'notebook' }]))
    assert.equal(detalhe(r, EM_FECHAMENTO)!.preview?.dePe, null)
  } finally {
    filho.kill('SIGKILL')
  }
  // Arquivo torto não derruba o detalhe.
  writeFileSync(join(pasta, 'plano.json'), '{ quebrado')
  writeFileSync(join(pasta, 'preview-ativo.json'), JSON.stringify({ url: 'sem entrada' }))
  const torto = detalhe(r, EM_FECHAMENTO)!
  assert.deepEqual([torto.planoQa, torto.preview], [null, null])
})

test('a marca dos agentes também muda com o plano.json e o preview-ativo.json', async () => {
  const r = raizTemporaria()
  const pasta = join(r, 'atividades', EM_TRIAGEM)
  const a = marcaDosAgentes(pasta)
  await new Promise((ok) => setTimeout(ok, 15))
  writeFileSync(join(pasta, 'plano.json'), '{}')
  const b = marcaDosAgentes(pasta)
  assert.notEqual(a, b)
  await new Promise((ok) => setTimeout(ok, 15))
  writeFileSync(join(pasta, 'preview-ativo.json'), '{}')
  assert.notEqual(b, marcaDosAgentes(pasta))
})

// ---- 06/12: a guarda da lista. O servidor relia todos os `atividade.json` a cada pedido da tela (a cada 4 s por aba), ficava
// parado ~130 ms na VPS, e o terminal da web travava junto. Aqui: o que está quieto não é relido, e nada novo fica para trás.

/** Deixa o arquivo "quieto": com a data no passado, a leitura dele entra na guarda. Devolve a data, para repô-la depois. */
function envelhecer(arquivo: string, segundos = 60): Date {
  const quando = new Date(Date.now() - segundos * 1000)
  utimesSync(arquivo, quando, quando)
  return quando
}
const tituloDe = (lista: { slug: string; titulo: string }[], slug: string) => lista.find((a) => a.slug === slug)?.titulo

test('a guarda da lista: arquivo que acabou de ser gravado é relido a cada pedido', () => {
  const r = raizTemporaria()
  const slug = 'lab-2026-12-06-guarda-recente'
  gravar(r, 'backlog', slug, 'primeiro')
  assert.equal(tituloDe(listar(r).backlog, slug), 'primeiro')
  // Mesmo tamanho, gravado em seguida: sem a folga, data e tamanho iguais passariam por "não mudou".
  gravar(r, 'backlog', slug, 'segundo.')
  assert.equal(tituloDe(listar(r).backlog, slug), 'segundo.')
})

test('a guarda da lista: arquivo quieto não é relido, e a gravação nova aparece', () => {
  const r = raizTemporaria()
  for (const onde of ['atividades', 'backlog'] as const) {
    const slug = `lab-2026-12-06-guarda-${onde}`
    const arquivo = join(r, onde, slug, 'atividade.json')
    const lista = () => (onde === 'atividades' ? listar(r).emCurso : listar(r).backlog)
    gravar(r, onde, slug, 'primeiro')
    const quando = envelhecer(arquivo)
    assert.equal(tituloDe(lista(), slug), 'primeiro')
    // A prova de que não releu: o conteúdo muda por baixo com a mesma data, o mesmo tamanho e o mesmo inode, e a lista não vê.
    gravar(r, onde, slug, 'segundo.')
    utimesSync(arquivo, quando, quando)
    assert.equal(tituloDe(lista(), slug), 'primeiro', `${onde}: releu um arquivo que não mudou`)
    // Gravação de verdade (data nova): aparece no pedido seguinte.
    gravar(r, onde, slug, 'terceiro')
    assert.equal(tituloDe(lista(), slug), 'terceiro', `${onde}: não viu a gravação nova`)
  }
})

test('a guarda da lista: atividade que migra para o backlog troca de lista, e pasta apagada some', () => {
  const r = raizTemporaria()
  const slug = 'lab-2026-12-06-guarda-migra'
  const tem = (l: { slug: string }[]) => l.some((a) => a.slug === slug)
  gravar(r, 'atividades', slug, 'migra')
  envelhecer(join(r, 'atividades', slug, 'atividade.json'))
  assert.ok(tem(listar(r).emCurso))
  assert.ok(tem(listar(r).emCurso), 'a segunda leitura, já pela guarda')
  renameSync(join(r, 'atividades', slug), join(r, 'backlog', slug))
  const depois = listar(r)
  assert.deepEqual([tem(depois.emCurso), tem(depois.backlog), depois.backlog.find((a) => a.slug === slug)?.local], [false, true, 'backlog'])
  rmSync(join(r, 'backlog', slug), { recursive: true })
  const fim = listar(r)
  assert.deepEqual([tem(fim.emCurso), tem(fim.backlog)], [false, false])
})

test('a guarda da lista: quem recebe a lista pode mexer nela sem estragar a seguinte', () => {
  const r = raizTemporaria()
  const slug = 'lab-2026-12-06-guarda-copia'
  gravar(r, 'backlog', slug, 'intacto')
  envelhecer(join(r, 'backlog', slug, 'atividade.json'))
  const a = listar(r).backlog.find((x) => x.slug === slug)!
  a.titulo = 'estragado'
  a.fases.total = 99
  const b = listar(r).backlog.find((x) => x.slug === slug)!
  assert.deepEqual([b.titulo, b.fases.total], ['intacto', 0])
})

test('a guarda da lista: a pergunta aberta muda sem o atividade.json mudar', () => {
  const r = raizTemporaria()
  envelhecer(join(r, 'atividades', LAB, 'atividade.json'))
  const pergunta = () => listar(r).emCurso.find((a) => a.slug === LAB)?.perguntaAberta
  assert.notEqual(pergunta(), null)
  assert.notEqual(pergunta(), null, 'a segunda leitura, já pela guarda')
  rmSync(join(r, 'mikoshi-ponte', 'sessoes', 'arq-laboratorio.pergunta.json'))
  assert.equal(pergunta(), null)
})
