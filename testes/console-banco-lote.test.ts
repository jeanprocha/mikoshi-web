import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { ExecutorBanco } from '../servidor/banco.ts'
import { type ComandoDoLote, type ExecutorLote, gravarLoteNoConsole, type ModoDoLote, type RespostaDoLote, scriptDoLote, zerarVpnsDoConsole } from '../servidor/console-banco.ts'
import { criarProjeto } from '../servidor/gitprojeto.ts'
import { criarServidor } from '../servidor/http.ts'
import type { ExecutorRede } from '../servidor/rede.ts'
import { salvarVariavel } from '../servidor/variaveis.ts'
import { raizTemporaria } from './apoio.ts'

// O lote do console (28/12): várias escritas numa transação só, tudo ou nada. O banco aqui é de mentira; o texto do script é
// conferido letra por letra, porque é ele que garante que nada fica pela metade.

const SENHA = 's3nh4-do-banco'
const PORQUE = 'limpar a massa de teste da baixa 123'
const S1 = 'DELETE FROM lancamento WHERE baixa_id = 7'
const S2 = 'UPDATE titulo SET status = 1 WHERE id = 3'

const redeParada: ExecutorRede = {
  perfis: async () => [],
  snxDisponivel: () => false,
  dePe: async () => true,
  trafego: async () => 0,
  subir: async () => ({ ok: true, linhas: [] }),
  descer: async () => ({ linhas: [] }),
  tcp: async () => true
}
const bancoDisponivel: ExecutorBanco = { disponiveis: async () => ['mariadb', 'sqlserver'], consultar: async () => ({ ok: true, versao: 'x', tabelas: 0 }) }

function projeto() {
  zerarVpnsDoConsole()
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  for (const [prefixo, ambiente, tipo] of [['HML_', 'hml', 'mariadb'], ['DEV_', 'dev', 'sqlserver'], ['PROD_', 'prod', 'mariadb'], ['HML_CORE_', 'hml', 'mariadb']] as const)
    for (const [campo, valor] of [['HOST', '10.0.0.1'], ['BASE', 'ctrle7'], ['USUARIO', 'app'], ['SENHA', SENHA], ['TIPO', tipo]] as const)
      assert.deepEqual(salvarVariavel(raiz, 'rein', { acao: 'salvar', nome: `${prefixo}DB_${campo}`, ambiente, grupo: 'banco', descricao: 't', segredo: campo === 'SENHA', valor }), { ok: true })
  return raiz
}

/** O executor de mentira: `previa` e `gravar` são o que o banco responderia em cada passo. */
function loteFalso(previa: RespostaDoLote = { ok: true, afetadas: [2, 1] }, gravar: RespostaDoLote = previa) {
  const chamadas: { modo: ModoDoLote; comandos: ComandoDoLote[] }[] = []
  const exec: ExecutorLote = async (_c, comandos, modo) => {
    chamadas.push({ modo, comandos })
    return modo === 'previa' ? previa : gravar
  }
  return { exec, chamadas }
}

const opcoes = (lote: ExecutorLote) => ({ consulta: async () => ({ ok: false as const, erro: 'o lote não usa a consulta' }), lote, rede: redeParada, banco: bancoDisponivel })
const corpo = (mais: Record<string, unknown> = {}) => ({ prefixo: 'HML_', porque: PORQUE, comandos: [{ sql: `${S1};`, linhasEsperadas: 2 }, { sql: S2, linhasEsperadas: 1 }], ...mais })
const registro = (raiz: string) => readFileSync(join(raiz, 'mikoshi-web', 'consultas', 'rein.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

test('lote: cada recusa diz o status e o código, e o banco não é tocado', async () => {
  const raiz = projeto()
  const falso = loteFalso()
  const um = (sql: unknown, linhasEsperadas: unknown = 1) => ({ comandos: [{ sql, linhasEsperadas }] })
  const casos: [string, Record<string, unknown>, number, string, RegExp?][] = [
    ['ambiente ausente', { prefixo: undefined }, 400, 'ambiente-invalido'],
    ['ambiente desconhecido', { prefixo: 'HML_X_' }, 404, 'banco-inexistente'],
    ['produção', { prefixo: 'PROD_' }, 409, 'so-leitura', /só leitura/],
    ['segundo banco desligado', { prefixo: 'HML_CORE_' }, 409, 'so-leitura'],
    ['SQL Server', { prefixo: 'DEV_' }, 409, 'lote-sem-suporte', /MariaDB/],
    ['sem lista', { comandos: undefined }, 400, 'lote-invalido'],
    ['lista vazia', { comandos: [] }, 400, 'lote-invalido'],
    ['21 instruções', { comandos: Array.from({ length: 21 }, () => ({ sql: S1, linhasEsperadas: 1 })) }, 400, 'lote-invalido'],
    ['DDL', um('DROP TABLE t'), 400, 'consulta-recusada', /Instrução 1: .*DROP/],
    ['duas instruções numa', um(`${S1}; ${S2}`), 400, 'consulta-recusada'],
    ['comando do cliente', um('UPDATE t SET a = 1 WHERE id = 1 \\r'), 400, 'consulta-recusada', /Barra invertida/],
    ['aspa aberta', um("UPDATE t SET a = 1 WHERE b = '"), 400, 'consulta-recusada', /aspa aberta/],
    ['variável da trava', um('UPDATE t SET a = 1 WHERE (@mk_a1 := 1)'), 400, 'consulta-recusada', /@mk_/],
    ['leitura', um('SELECT 1'), 400, 'leitura-no-lote'],
    ['DELETE sem WHERE', um('DELETE FROM t'), 400, 'sem-where'],
    ['UPDATE com where só dentro de texto', um("UPDATE t SET obs = 'where'"), 400, 'sem-where'],
    ...[0, 501, 1.5, '2', undefined].map((n): [string, Record<string, unknown>, number, string] => [`linhas ${String(n)}`, { comandos: [{ sql: S1, linhasEsperadas: n }] }, 400, 'linhas-invalidas']),
    ['soma acima de 2000', { comandos: Array.from({ length: 5 }, () => ({ sql: S1, linhasEsperadas: 500 })) }, 400, 'linhas-demais'],
    ['sem porquê', { porque: undefined }, 400, 'porque-invalido'],
    ['porquê curto', { porque: 'limpar' }, 400, 'porque-invalido'],
    ['porquê longo', { porque: 'x'.repeat(401) }, 400, 'porque-invalido'],
    ['card com letra', { card: 'AB123' }, 400, 'card-invalido'],
    ['card curto', { card: 12 }, 400, 'card-invalido'],
    ['origem com maiúscula', { origem: 'Chat' }, 400, 'origem-invalida'],
    ['origem longa', { origem: 'a'.repeat(31) }, 400, 'origem-invalida']
  ]
  for (const [nome, mudanca, status, codigo, mensagem] of casos) {
    const r = await gravarLoteNoConsole(raiz, 'rein', corpo({ gravar: true, ...mudanca }), opcoes(falso.exec))
    assert.ok(!r.ok, nome)
    assert.deepEqual([r.status, r.codigo], [status, codigo], nome)
    if (mensagem) assert.match(r.mensagem, mensagem, nome)
  }
  const fora = await gravarLoteNoConsole(raiz, 'nao-existe', corpo(), opcoes(falso.exec))
  assert.ok(!fora.ok && fora.codigo === 'projeto-inexistente')
  assert.equal(falso.chamadas.length, 0)
})

test('lote: a prévia roda e diz se confere; sem gravar nunca há modo gravar; o registro tem uma linha por instrução', async () => {
  const raiz = projeto()
  const falso = loteFalso()
  const r = await gravarLoteNoConsole(raiz, 'rein', corpo({ card: 22685, origem: 'chat-web' }), opcoes(falso.exec))
  assert.ok(r.ok)
  assert.deepEqual([r.resultado.modo, r.resultado.confere], ['previa', true])
  assert.match(r.resultado.lote, /^[0-9a-f]{8}$/)
  assert.deepEqual(r.resultado.comandos, [{ afetadas: 2, linhasEsperadas: 2, tabela: 'lancamento' }, { afetadas: 1, linhasEsperadas: 1, tabela: 'titulo' }])
  assert.deepEqual(falso.chamadas, [{ modo: 'previa', comandos: [{ sql: S1, linhasEsperadas: 2 }, { sql: S2, linhasEsperadas: 1 }] }])
  assert.deepEqual(
    registro(raiz).map((l) => [l.sql, l.lote, l.n, l.de, l.porque, l.card, l.origem, l.escrita, l.ok, l.afetadas, l.linhasEsperadas, l.prefixo]),
    [
      [S1, r.resultado.lote, 1, 2, PORQUE, '22685', 'chat-web', 'previa', true, 2, 2, 'HML_'],
      [S2, r.resultado.lote, 2, 2, PORQUE, '22685', 'chat-web', 'previa', true, 1, 1, 'HML_']
    ]
  )

  const outro = loteFalso({ ok: true, afetadas: [2, 4] })
  const n = await gravarLoteNoConsole(raiz, 'rein', corpo(), opcoes(outro.exec))
  assert.ok(n.ok && n.resultado.confere === false && n.resultado.modo === 'previa')
  assert.equal(registro(raiz).at(-1).card, undefined, 'sem card, sem o campo')
})

test('lote: gravar com os números certos roda a prévia e depois grava; com número diferente o modo gravar não é chamado', async () => {
  const raiz = projeto()
  const certo = loteFalso()
  const r = await gravarLoteNoConsole(raiz, 'rein', corpo({ gravar: true }), opcoes(certo.exec))
  assert.ok(r.ok && r.resultado.modo === 'gravado' && r.resultado.confere)
  assert.deepEqual(certo.chamadas.map((c) => c.modo), ['previa', 'gravar'])
  assert.deepEqual(registro(raiz).map((l) => l.escrita), ['gravada', 'gravada'])

  const errado = loteFalso({ ok: true, afetadas: [2, 4] })
  const d = await gravarLoteNoConsole(raiz, 'rein', corpo({ gravar: true }), opcoes(errado.exec))
  assert.ok(!d.ok && d.status === 409 && d.codigo === 'linhas-diferentes')
  assert.match(d.mensagem, /instrução 1: 2 \(esperava 2\); instrução 2: 4 \(esperava 1\)\. Nada foi gravado/)
  assert.deepEqual(errado.chamadas.map((c) => c.modo), ['previa'])
  assert.deepEqual(registro(raiz).slice(-2).map((l) => [l.escrita, l.ok, l.afetadas]), [['desfeita', false, 2], ['desfeita', false, 4]])
})

test('lote: falha na prévia ou na gravação; guarda; gravação incerta; a senha nunca sai', async () => {
  const raiz = projeto()
  const boa: RespostaDoLote = { ok: true, afetadas: [2, 1] }
  const erro = `ERROR 1451 usando ${SENHA}`
  const casos: [string, RespostaDoLote, RespostaDoLote, number, string, RegExp, string, ModoDoLote[]][] = [
    ['prévia', { ok: false, erro }, boa, 502, 'banco', /Nada foi gravado/, 'desfeita', ['previa']],
    ['gravação', boa, { ok: false, erro }, 502, 'banco', /Nada foi gravado/, 'desfeita', ['previa', 'gravar']],
    ['guarda', boa, { ok: false, erro, falha: 'guarda', afetadas: [2, 9] }, 409, 'lote-desfeito', /instrução 2: 9 \(esperava 1\).*nada foi gravado/, 'desfeita', ['previa', 'gravar']],
    ['incerta', boa, { ok: false, erro, falha: 'incerta' }, 502, 'gravacao-incerta', /NÃO sei/, 'incerta', ['previa', 'gravar']]
  ]
  for (const [nome, previa, gravar, status, codigo, mensagem, escrita, modos] of casos) {
    const falso = loteFalso(previa, gravar)
    const r = await gravarLoteNoConsole(raiz, 'rein', corpo({ gravar: true }), opcoes(falso.exec))
    assert.ok(!r.ok, nome)
    assert.deepEqual([r.status, r.codigo], [status, codigo], nome)
    assert.match(r.mensagem, mensagem, nome)
    assert.ok(!r.mensagem.includes(SENHA), nome)
    assert.deepEqual(falso.chamadas.map((c) => c.modo), modos, nome)
    assert.deepEqual(registro(raiz).slice(-2).map((l) => [l.escrita, l.ok]), [[escrita, false], [escrita, false]], nome)
  }
  const lanca: ExecutorLote = async (_c, _k, modo) => {
    if (modo === 'gravar') throw new Error('o processo caiu')
    return boa
  }
  const r = await gravarLoteNoConsole(raiz, 'rein', corpo({ gravar: true }), opcoes(lanca))
  assert.ok(!r.ok && r.codigo === 'gravacao-incerta', 'exceção na gravação não afirma que nada ficou')
  assert.ok(!JSON.stringify(registro(raiz)).includes(SENHA))
})

test('script do MariaDB: uma transação, um ROW_COUNT por instrução, ROLLBACK na prévia e a guarda antes do COMMIT só ao gravar', () => {
  const comandos = [{ sql: '<s1>', linhasEsperadas: 2 }, { sql: '<s2>', linhasEsperadas: 1 }]
  const passos = 'SET SESSION innodb_lock_wait_timeout=15; START TRANSACTION; <s1>; SET @mk_a1 = ROW_COUNT(); SELECT @mk_a1 AS mk_a1; <s2>; SET @mk_a2 = ROW_COUNT(); SELECT @mk_a2 AS mk_a2;'
  assert.equal(scriptDoLote(comandos, 'previa'), `${passos} ROLLBACK;`)
  assert.equal(scriptDoLote(comandos, 'gravar'), `${passos} SET @mk_dif = IF(@mk_a1 = 2 AND @mk_a2 = 1, 0, 1); SELECT (SELECT 1 FROM (SELECT 1 UNION ALL SELECT 2) mk_x WHERE @mk_dif = 1) AS mk_guarda; COMMIT;`)
  assert.throws(() => scriptDoLote([{ sql: '<s1>', linhasEsperadas: '1 OR 1' as unknown as number }], 'gravar'), /inteiro/)
})

test('rota do lote: mesma porta das escritas (chave, JSON, mesma origem) e o invólucro { ok, resultado }', async () => {
  const raiz = projeto()
  const falso = loteFalso()
  const subir = async (autorizar: boolean) => {
    const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, despachoMs: 0, varreduraMs: 0, checarSessao: async () => false, autorizar: () => autorizar, systemd: null, terminal: null, banco: bancoDisponivel, rede: redeParada, loteBanco: falso.exec })
    await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
    after(() => {
      s.closeAllConnections()
      s.close()
    })
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}/api/projetos/rein/console-banco/lote`
  }
  const url = await subir(true)
  const postar = (onde: string, cabecalhos: Record<string, string> = {}) => fetch(onde, { method: 'POST', headers: { 'content-type': 'application/json', ...cabecalhos }, body: JSON.stringify(corpo({ gravar: true })) })
  assert.equal((await postar(await subir(false))).status, 401)
  assert.equal((await postar(url, { origin: 'http://outro.example' })).status, 403)
  assert.equal((await postar(url, { 'content-type': 'text/plain' })).status, 415)
  assert.equal(falso.chamadas.length, 0)
  const r = await postar(url)
  assert.equal(r.status, 200)
  const j = (await r.json()) as { ok: boolean; resultado: { modo: string } }
  assert.deepEqual([j.ok, j.resultado.modo], [true, 'gravado'])
})
