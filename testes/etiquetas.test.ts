import assert from 'node:assert/strict'
import { test } from 'node:test'
import { etiquetaDoRepositorio, etiquetasDoTexto, etiquetasDosRepositorios } from '../compartilhado/etiquetas.ts'
import { codigoDaTask, STATUS_COM_ETIQUETAS } from '../compartilhado/tasks.ts'
import { etiquetasDaAtividade } from '../servidor/atividades.ts'
import { lerTasksDoProjeto } from '../servidor/tasks.ts'
import { listar } from '../servidor/atividades.ts'
import type { Atividade } from '../compartilhado/tipos.ts'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { raizTemporaria } from './apoio.ts'

// 22/11 (pedido do Jean): as etiquetas de repositório (Web, Api, Mobile) à direita da linha da task, e o código da task à esquerda,
// que é o do card do Azure quando a task tem card lá.

test('etiqueta do repositório: o sufixo do nome diz o tipo; outro repositório não ganha etiqueta', () => {
  assert.equal(etiquetaDoRepositorio('Ctrle7Web'), 'web')
  assert.equal(etiquetaDoRepositorio('Ctrle7Api'), 'api')
  assert.equal(etiquetaDoRepositorio('Ctrle7Mobile'), 'mobile')
  assert.equal(etiquetaDoRepositorio('loja-api'), 'api')
  assert.equal(etiquetaDoRepositorio('Ctrle'), null)
  assert.equal(etiquetaDoRepositorio('Core'), null)
  assert.deepEqual(etiquetasDosRepositorios(['Ctrle7Mobile', 'Ctrle', 'Ctrle7Api', undefined, 'Ctrle7Api', 'Ctrle7Web']), ['web', 'api', 'mobile'], 'sempre na mesma ordem, sem repetir')
  assert.deepEqual(etiquetasDosRepositorios([]), [])
})

test('etiquetas do texto: o nome do repositório e a palavra escrita como nome; "api/v1" e "web" em minúsculas não contam', () => {
  assert.deepEqual(etiquetasDoTexto('Ctrle7Web: o lápis mostra o campo\nCtrle7Api: a rota grava'), ['web', 'api'])
  assert.deepEqual(etiquetasDoTexto('Mobile passa a chamar a Api no endereço com base (/ctrle7/<base>/<versão>/)'), ['api', 'mobile'])
  assert.deepEqual(etiquetasDoTexto('Web: comentários e testes ainda usam /entrar?cliente= (useEntrar.ts:2)'), ['web'])
  assert.deepEqual(etiquetasDoTexto('Poda das bases de armadilhas da Api e do Web'), ['web', 'api'])
  assert.deepEqual(etiquetasDoTexto('Na api/v1 do Ctrl-e só fica PHP: README e SQL'), [], 'a api/v1 é do legado, não o repositório da Api')
  assert.deepEqual(etiquetasDoTexto('Serviços: listar pela api/v1'), [])
  assert.deepEqual(etiquetasDoTexto('a página web do cliente e o app mobile'), [], 'em minúsculas é palavra comum, não o nome do repositório')
  assert.deepEqual(etiquetasDoTexto('GET /Api/Common/Cliente/Get responde 200'), [], 'a palavra dentro de um caminho não conta')
  assert.deepEqual(etiquetasDoTexto('Card da OS sem a observação de cliente antigo'), [])
  // O pedaço de um nome de variável não é o nome do repositório: a P1 da REIN ganhava API por causa de "API_URL".
  assert.deepEqual(etiquetasDoTexto('Mobile por base: o Ctrle7Mobile precisa montar o API_URL com /ctrle7/<base>/'), ['mobile'])
  assert.deepEqual(etiquetasDoTexto('a variável WEB_PORTA e a MIKOSHI_WEB'), [])
  assert.deepEqual(etiquetasDoTexto(''), [])
})

test('etiquetas da atividade: as fases do plano valem mais que o merge, e o merge mais que o título', () => {
  const a = (extra: Record<string, unknown>) => ({ apelido: 'rein', slug: 's', titulo: 'Web e nginx passam a chamar a Api', estado: 'registrada', fases: [], criadaEm: 'x', custoFasesUsd: 0, ...extra }) as unknown as Atividade
  assert.deepEqual(etiquetasDaAtividade(a({})), ['web', 'api'], 'só registrada: o que o título sugere')
  assert.deepEqual(etiquetasDaAtividade(a({ merges: { Ctrle7Mobile: { sha: 'x' } } })), ['mobile'], 'com merge, os repositórios dele')
  assert.deepEqual(etiquetasDaAtividade(a({ merges: { Ctrle7Mobile: {} }, fases: [{ n: 1, nome: 'f', estado: 'ok', repositorio: 'Ctrle7Api' }, { n: 2, nome: 'g', estado: 'pendente' }] })), ['api'], 'com plano, os das fases')
  assert.deepEqual(etiquetasDaAtividade(a({ titulo: 'Card da OS sem a observação', fases: [{ n: 1, nome: 'f', estado: 'ok', repositorio: 'Ctrle' }] })), [], 'repositório de outro tipo: sem etiqueta')
})

test('etiquetas da task: o "Dentro" da SPEC diz os repositórios; sem SPEC, o título; e o resumo da atividade leva as dela', () => {
  const raiz = raizTemporaria()
  const pasta = join(raiz, 'tasks', 'laboratorio', 'T90')
  mkdirSync(pasta, { recursive: true })
  const reg = { v: 1, id: 'T90', apelido: 'laboratorio', titulo: 'Observação do cliente', status: 'aberta', origem: { tipo: 'chat' }, pai: null, azure: null, spec: null, atividades: [], criadaEm: '2026-11-04T11:20:00.000Z', mudouEm: '2026-11-04T11:30:00.000Z' }
  writeFileSync(join(pasta, 'task.json'), JSON.stringify(reg))
  writeFileSync(join(pasta, 'SPEC.md'), '# T\n\n## Objetivo\nO Ctrle7Mobile fica como está.\n\n## Escopo\n### Dentro\n- Ctrle7Api: a rota grava\n- Ctrle7Web: o lápis mostra\n### Fora\n- Ctrle7Mobile\n\n## Como saber que ficou certo\n- C1: quando abre, vê\n')
  mkdirSync(join(raiz, 'tasks', 'laboratorio', 'T91'), { recursive: true })
  writeFileSync(join(raiz, 'tasks', 'laboratorio', 'T91', 'task.json'), JSON.stringify({ ...reg, id: 'T91', titulo: 'Mobile: o card da OS mostra a observação', status: 'pendencia' }))
  const lista = listar(raiz)
  const tasks = lerTasksDoProjeto(raiz, 'laboratorio', lista).tasks
  assert.deepEqual(tasks.find((t) => t.id === 'T90')!.etiquetas, ['web', 'api'], 'só o "Dentro": o Mobile citado no objetivo e no "Fora" não entra')
  assert.deepEqual(tasks.find((t) => t.id === 'T91')!.etiquetas, ['mobile'], 'sem SPEC, o título')
  assert.deepEqual(tasks.find((t) => t.id === 'T41')!.etiquetas, [], 'projeto de um repositório só: sem etiqueta')
  assert.ok([...lista.emCurso, ...lista.backlog].every((a) => Array.isArray(a.etiquetas)), 'todo resumo de atividade traz o campo')
})

test('código da task: o do card do Azure quando a task tem card lá; as etiquetas valem para nova, aberta, registrada e executando', () => {
  assert.equal(codigoDaTask({ id: 'T3', azure: null }), 'T3')
  assert.equal(codigoDaTask({ id: '22276', azure: { id: 22276 } }), '22276', 'a que nasceu do card já tem o número dele')
  assert.equal(codigoDaTask({ id: '22276.4', azure: { id: 22276 } }), '22276.4', 'a filha mantém o número dela')
  assert.equal(codigoDaTask({ id: 'T7', azure: { id: 22531 } }), '22531', 'a que foi ligada a um card depois mostra o do card')
  assert.equal(codigoDaTask({ id: 'P2', azure: { id: 22527, estado: 'Active' } }), '22527')
  assert.deepEqual([...STATUS_COM_ETIQUETAS].sort(), ['aberta', 'executando', 'nova', 'pendencia'])
})
