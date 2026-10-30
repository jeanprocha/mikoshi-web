import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { criarProjeto } from '../servidor/gitprojeto.ts'
import { criarServidor } from '../servidor/http.ts'
import { lerQa, LIMITE_OBSERVACOES, MAX_PASSOS_DE_LOGIN, normalizarHost, salvarQa } from '../servidor/qa.ts'
import { raizTemporaria } from './apoio.ts'

// O MESMO arquivo que a ponte lê (mikoshi, navegador.ts): docs/.IA/environment/navegador.json dentro da pasta do projeto.
const arquivoDe = (raiz: string, apelido: string) => join(raiz, 'projetos', apelido, 'docs', '.IA', 'environment', 'navegador.json')

const login = {
  nome: 'suporte',
  descricao: 'o usuário de teste do C7',
  url: 'https://cdn.exemplo.com/ctrle7/login',
  segredos: { usuario: 'hml_app_usuario', senha: 'HML_APP_SENHA' },
  passos: [
    { acao: 'digitar', alvo: 'rotulo=Usuário', texto: '{{usuario}}' },
    { acao: 'digitar', alvo: 'rotulo=Senha', texto: '{{senha}}' },
    { acao: 'clicar', alvo: 'papel=button:Entrar' }
  ],
  entrouQuando: { urlContem: '/painel' }
}

test('QA: sem arquivo, a leitura diz onde ele vai nascer e lista o que há para escolher', () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const e = lerQa(raiz, 'rein')
  assert.deepEqual([e.existe, e.ficha, e.erro, e.modificadoEm, e.ambientes, e.variaveis], [false, null, null, null, [], []])
  assert.ok(e.caminho.endsWith('projetos/rein/docs/.IA/environment/navegador.json'), e.caminho)

  // Com ambientes.json e segredos.env no lugar, os NOMES aparecem (nunca valores).
  mkdirSync(join(raiz, 'projetos/rein/docs/.IA/environment'), { recursive: true })
  writeFileSync(join(raiz, 'projetos/rein/docs/.IA/environment/ambientes.json'), JSON.stringify({ teste05: { host: 'c5', pasta: '/x', branchBase: 'develop' }, producao: { host: 'p', pasta: '/y', branchBase: 'master' } }))
  mkdirSync(join(raiz, 'acessos/rein'), { recursive: true })
  writeFileSync(join(raiz, 'acessos/rein/segredos.env'), "HML_APP_USUARIO='suporte'\nHML_APP_SENHA='segredo-mesmo'\n")
  const e2 = lerQa(raiz, 'rein')
  assert.deepEqual(e2.ambientes, ['teste05', 'producao'])
  assert.deepEqual(e2.variaveis, ['HML_APP_USUARIO', 'HML_APP_SENHA'])
  assert.ok(!JSON.stringify(e2).includes('segredo-mesmo'))
})

test('QA: escrita válida grava no esquema da ponte, e a leitura devolve a ficha', () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const r = salvarQa(raiz, 'rein', {
    hosts: ['cdn.exemplo.com', 'https://teste.exemplo.com:8443/app/', ' *.exemplo.com ', 'cdn.exemplo.com', ''],
    logins: [login],
    ambienteDeTeste: 'teste05',
    podeCriarDados: true,
    dadosDeTeste: { criar: ['POST /api/v1/os', '  ', 'node scripts/semear.mjs'], limpar: ['DELETE /api/v1/os/:id'] },
    observacoes: '  o ipcaptcha libera o login  '
  })
  assert.ok(r.ok, JSON.stringify(r))
  assert.equal(r.existe, true)
  assert.ok(typeof r.modificadoEm === 'number')

  const arq = arquivoDe(raiz, 'rein')
  const gravado = JSON.parse(readFileSync(arq, 'utf8'))
  if (process.platform !== 'win32') assert.equal(statSync(arq).mode & 0o777, 0o600)
  // O que a ponte já lê: hosts (endereço completo vira host:porta/caminho; repetido e vazio somem) e logins em mapa.
  assert.deepEqual(gravado.hosts, ['cdn.exemplo.com', 'teste.exemplo.com:8443/app/', '*.exemplo.com'])
  assert.deepEqual(Object.keys(gravado.logins), ['suporte'])
  const s = gravado.logins.suporte
  assert.equal('nome' in s, false, 'o nome é a chave do mapa, não um campo')
  assert.deepEqual(s.segredos, { usuario: 'HML_APP_USUARIO', senha: 'HML_APP_SENHA' }, 'nome de variável sobe para maiúsculas')
  assert.deepEqual(s.passos, login.passos)
  assert.deepEqual(s.entrouQuando, { urlContem: '/painel' })
  assert.equal(s.url, login.url)
  // Os campos novos, que a ponte passa a ler.
  assert.deepEqual([gravado.ambienteDeTeste, gravado.podeCriarDados, gravado.dadosDeTeste, gravado.observacoes], ['teste05', true, { criar: ['POST /api/v1/os', 'node scripts/semear.mjs'], limpar: ['DELETE /api/v1/os/:id'] }, 'o ipcaptcha libera o login'])

  const e = lerQa(raiz, 'rein')
  assert.deepEqual(e.ficha?.logins.map((l) => l.nome), ['suporte'])
  assert.equal(e.ficha?.logins[0]!.segredos?.usuario, 'HML_APP_USUARIO')
  assert.equal(e.ficha?.ambienteDeTeste, 'teste05')

  // Campo esvaziado some do arquivo (não vira "" nem null).
  const r2 = salvarQa(raiz, 'rein', { hosts: ['cdn.exemplo.com'], logins: [], ambienteDeTeste: '', observacoes: '', dadosDeTeste: { criar: [], limpar: [] } })
  assert.ok(r2.ok)
  const g2 = JSON.parse(readFileSync(arq, 'utf8'))
  assert.deepEqual(g2, { hosts: ['cdn.exemplo.com'], logins: {} })
})

test('QA: recusas — host, variável, login sem entrouQuando, passos, ambiente, limites, projeto e pasta', () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const codigo = (corpo: unknown) => {
    const r = salvarQa(raiz, 'rein', corpo)
    return r.ok ? 'ok' : r.codigo
  }
  assert.equal(codigo({ hosts: ['javascript:alert(1)'] }), 'host-invalido')
  assert.equal(codigo({ hosts: ['http://exemplo.com'] }), 'ok')
  assert.equal(codigo({ hosts: ['exemplo com'] }), 'host-invalido')
  assert.equal(codigo({ hosts: ['ftp://exemplo.com'] }), 'host-invalido')
  assert.equal(codigo({ hosts: Array.from({ length: 41 }, (_, i) => `h${i}.exemplo.com`) }), 'hosts-demais')
  assert.equal(codigo({ logins: [{ ...login, segredos: { usuario: '1abc' } }] }), 'variavel-invalida')
  assert.equal(codigo({ logins: [{ ...login, segredos: { senha: 'tem-hifen' } }] }), 'variavel-invalida')
  assert.equal(codigo({ logins: [{ ...login, entrouQuando: {} }] }), 'login-sem-entrou-quando')
  assert.equal(codigo({ logins: [{ ...login, nome: 'com espaço' }] }), 'login-nome-invalido')
  assert.equal(codigo({ logins: [{ ...login, url: 'cdn.exemplo.com/login' }] }), 'login-url-invalida')
  assert.equal(codigo({ logins: [{ ...login, passos: [] }] }), 'passos-vazios')
  assert.equal(codigo({ logins: [{ ...login, passos: 'digitar' }] }), 'passos-invalidos')
  assert.equal(codigo({ logins: [{ ...login, passos: [{ acao: 'apagar' }] }] }), 'passo-invalido')
  assert.equal(codigo({ logins: [{ ...login, passos: [{ acao: 'digitar', alvo: 'x' }] }] }), 'passo-invalido', 'digitar sem texto')
  assert.equal(codigo({ logins: [{ ...login, passos: Array.from({ length: MAX_PASSOS_DE_LOGIN + 1 }, () => ({ acao: 'ler' })) }] }), 'passos-demais')
  assert.equal(codigo({ logins: [login, { ...login }] }), 'login-repetido')
  assert.equal(codigo({ ambienteDeTeste: 'teste 05' }), 'ambiente-invalido')
  assert.equal(codigo({ podeCriarDados: 'sim' }), 'pode-criar-invalido')
  assert.equal(codigo({ dadosDeTeste: { criar: ['x'.repeat(301)] } }), 'dados-invalidos')
  assert.equal(codigo({ dadosDeTeste: { criar: Array.from({ length: 21 }, () => 'x') } }), 'dados-demais')
  assert.equal(codigo({ observacoes: 'x'.repeat(LIMITE_OBSERVACOES + 1) }), 'observacoes-longas')
  assert.equal(codigo({ logins: [{ ...login, passos: [{ acao: 'esperar', ms: 99999 }] }] }), 'passo-invalido')
  // Só a escrita válida (http://exemplo.com) gravou; nenhuma recusa tocou o arquivo.
  assert.deepEqual(lerQa(raiz, 'rein').ficha, { hosts: ['exemplo.com'], logins: [] })

  const outro = salvarQa(raiz, 'nenhum', { hosts: [] })
  assert.equal(!outro.ok && outro.codigo, 'projeto-inexistente')
  // Projeto registrado cuja pasta não existe nesta máquina: a ficha não tem onde morar.
  const registro = join(raiz, 'mikoshi-web/projetos.json')
  writeFileSync(registro, JSON.stringify([...JSON.parse(readFileSync(registro, 'utf8')), { apelido: 'fantasma', pasta: join(raiz, 'projetos', 'nao-existe') }]))
  const semPasta = salvarQa(raiz, 'fantasma', { hosts: ['a.b'] })
  assert.equal(!semPasta.ok && semPasta.status, 409)
  assert.equal(!semPasta.ok && semPasta.codigo, 'pasta-inexistente')
  assert.equal(lerQa(raiz, 'fantasma').existe, false, 'ler não quebra sem a pasta')
})

test('QA: o que a tela não conhece fica no arquivo (no topo e dentro do login); arquivo ilegível não é sobrescrito', () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const arq = arquivoDe(raiz, 'rein')
  mkdirSync(join(arq, '..'), { recursive: true })
  // Uma ficha escrita à mão, com um campo da ponte que a tela não conhece no topo e outro dentro do login.
  writeFileSync(
    arq,
    JSON.stringify({
      provaSemCartao: true,
      hosts: ['antigo.exemplo.com'],
      logins: {
        suporte: { ...login, nome: undefined, descricao: 'antiga', tetoMs: 9000 },
        gerente: { ...login, nome: undefined }
      }
    })
  )
  const lido = lerQa(raiz, 'rein')
  assert.deepEqual(lido.ficha?.logins.map((l) => l.nome), ['suporte', 'gerente'])

  // A tela salva: troca os hosts, tira a descrição do suporte, tira o login gerente, acrescenta o ambiente.
  const r = salvarQa(raiz, 'rein', { hosts: ['novo.exemplo.com'], logins: [{ ...login, descricao: '' }], ambienteDeTeste: 'teste05' })
  assert.ok(r.ok, JSON.stringify(r))
  const g = JSON.parse(readFileSync(arq, 'utf8'))
  assert.equal(g.provaSemCartao, true, 'campo desconhecido no topo preservado')
  assert.equal(g.logins.suporte.tetoMs, 9000, 'campo desconhecido no login preservado')
  assert.equal('descricao' in g.logins.suporte, false, 'campo conhecido esvaziado some')
  assert.equal('gerente' in g.logins, false, 'login tirado da lista sai do arquivo')
  assert.deepEqual([g.hosts, g.ambienteDeTeste], [['novo.exemplo.com'], 'teste05'])

  writeFileSync(arq, '{ isto não é json')
  const e = lerQa(raiz, 'rein')
  assert.equal(e.ficha, null)
  assert.match(e.erro ?? '', /não abre como JSON/)
  const r2 = salvarQa(raiz, 'rein', { hosts: ['x.y'] })
  assert.equal(!r2.ok && r2.codigo, 'ficha-ilegivel')
  assert.equal(readFileSync(arq, 'utf8'), '{ isto não é json', 'o arquivo torto continua lá para o Jean consertar')
})

test('QA: normalizarHost segue a regra da ponte', () => {
  assert.equal(normalizarHost('https://cdn.rein.net.br/ctrle7/'), 'cdn.rein.net.br/ctrle7/')
  assert.equal(normalizarHost('http://127.0.0.1:47840/preview/abc/'), '127.0.0.1:47840/preview/abc/')
  assert.equal(normalizarHost('HTTPS://Exemplo.COM'), 'exemplo.com')
  assert.equal(normalizarHost('*.exemplo.com'), '*.exemplo.com')
  assert.equal(normalizarHost('exemplo.com:8080'), 'exemplo.com:8080')
  assert.equal(normalizarHost('https://exemplo.com/com espaço'), null, 'o caminho codificado (%20) não passa na regra da ponte')
  assert.equal(normalizarHost('exemplo.com/a?b=1'), null)
  assert.equal(normalizarHost('file:///etc/passwd'), null)
})

test('QA: a leitura é livre (é o que vai no prompt) e a escrita passa pela trava do navegador', async () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const sobe = async (autorizar?: () => boolean) => {
    const s = criarServidor({ raiz, porta: 0, host: '127.0.0.1', pastaWeb: null }, { intervaloMs: 100, pingMs: 60000, despachoMs: 0, ...(autorizar ? { autorizar } : {}) })
    await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
    after(() => {
      s.closeAllConnections()
      s.close()
    })
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  }
  const post = (base: string, corpo: unknown) => fetch(`${base}/api/projetos/rein/qa`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })

  const trancado = await sobe()
  const leitura = await fetch(`${trancado}/api/projetos/rein/qa`)
  assert.equal(leitura.status, 200)
  assert.equal(((await leitura.json()) as { existe: boolean }).existe, false)
  assert.equal((await post(trancado, { hosts: ['a.b'] })).status, 401)
  assert.equal((await fetch(`${trancado}/api/projetos/nenhum/qa`)).status, 404)

  const liberado = await sobe(() => true)
  const ok = await post(liberado, { hosts: ['cdn.exemplo.com'], logins: [login], ambienteDeTeste: 'teste05' })
  assert.equal(ok.status, 200)
  const corpo = (await ok.json()) as { ok: boolean; ficha: { hosts: string[] } }
  assert.equal(corpo.ok, true)
  assert.deepEqual(corpo.ficha.hosts, ['cdn.exemplo.com'])
  const recusada = await post(liberado, { hosts: ['sem espaço aqui'] })
  assert.equal(recusada.status, 400)
  assert.equal(((await recusada.json()) as { erro: string }).erro, 'host-invalido')
  const e = (await (await fetch(`${liberado}/api/projetos/rein/qa`)).json()) as { ficha: { ambienteDeTeste?: string } }
  assert.equal(e.ficha.ambienteDeTeste, 'teste05')
})

test('QA: os roteiros de tela (FLUXO-V3 F7) sobrevivem à gravação, aparecem na leitura e se trocam só quando o corpo os traz', () => {
  const raiz = raizTemporaria()
  criarProjeto(raiz, { nome: 'Rein' })
  const arq = arquivoDe(raiz, 'rein')
  mkdirSync(join(arq, '..'), { recursive: true })
  const roteiro = { nome: 'criar OS pela tela', para: 'abrir a tela de nova OS e salvar', passos: [{ acao: 'abrir', url: 'https://cdn.exemplo.com/ctrle7/os/nova' }, { acao: 'clicar', alvo: 'papel=button:Salvar' }], nota: 'o menu "Nova OS" não existe' }
  writeFileSync(arq, JSON.stringify({ hosts: ['cdn.exemplo.com'], logins: { suporte: { ...login, nome: undefined } }, roteiros: [roteiro] }))

  // Leitura: a ficha traz os roteiros (a ponte os lê do mesmo arquivo).
  assert.deepEqual(lerQa(raiz, 'rein').ficha?.roteiros, [roteiro])

  // A tela salva sem falar de roteiros (ela não os edita): continuam no arquivo, intactos.
  const r = salvarQa(raiz, 'rein', { hosts: ['novo.exemplo.com'], logins: [login] })
  assert.ok(r.ok, JSON.stringify(r))
  assert.deepEqual(JSON.parse(readFileSync(arq, 'utf8')).roteiros, [roteiro], 'roteiros preservados quando o corpo não os traz')

  // Quem os traz troca: validados com as regras da ponte (passos, nome único), gravados limpos.
  const novo = { nome: ' abrir a OS ', para: 'abrir a OS pelo número', passos: [{ acao: 'abrir', url: 'https://cdn.exemplo.com/ctrle7/os/17' }], nota: '  ' }
  const r2 = salvarQa(raiz, 'rein', { hosts: ['novo.exemplo.com'], logins: [login], roteiros: [novo] })
  assert.ok(r2.ok, JSON.stringify(r2))
  assert.deepEqual(JSON.parse(readFileSync(arq, 'utf8')).roteiros, [{ nome: 'abrir a OS', para: 'abrir a OS pelo número', passos: novo.passos }])
  assert.equal(r2.ok && r2.ficha?.roteiros?.[0]?.nome, 'abrir a OS')

  // Recusas: nome repetido, passo inventado, sem "para", lista que não é lista.
  const repetido = salvarQa(raiz, 'rein', { hosts: [], roteiros: [novo, { ...novo, nome: 'ABRIR A OS' }] })
  assert.equal(!repetido.ok && repetido.codigo, 'roteiro-repetido')
  const passoInventado = salvarQa(raiz, 'rein', { hosts: [], roteiros: [{ ...novo, passos: [{ acao: 'voar' }] }] })
  assert.equal(!passoInventado.ok && passoInventado.codigo, 'passo-invalido')
  const semPara = salvarQa(raiz, 'rein', { hosts: [], roteiros: [{ nome: 'x', passos: novo.passos }] })
  assert.equal(!semPara.ok && semPara.codigo, 'roteiro-invalido')
  const naoLista = salvarQa(raiz, 'rein', { hosts: [], roteiros: 'nada' })
  assert.equal(!naoLista.ok && naoLista.codigo, 'roteiros-invalidos')
  assert.deepEqual(JSON.parse(readFileSync(arq, 'utf8')).roteiros.map((x: { nome: string }) => x.nome), ['abrir a OS'], 'recusa não grava nada')

  // `roteiros: []` é pedir para apagar.
  const r3 = salvarQa(raiz, 'rein', { hosts: ['novo.exemplo.com'], logins: [login], roteiros: [] })
  assert.ok(r3.ok, JSON.stringify(r3))
  assert.equal('roteiros' in JSON.parse(readFileSync(arq, 'utf8')), false)
  assert.equal(lerQa(raiz, 'rein').ficha?.roteiros, undefined)
})
