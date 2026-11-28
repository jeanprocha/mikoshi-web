// O servidor dos testes de tela: o real, sobre uma CÓPIA das fixtures e o front compilado, sem a simulação ao vivo. Nada muda
// sozinho, então uma captura de hoje compara com a de ontem. Acrescenta à cópia o que as fixtures não têm: uma conversa de atividade
// (aviso, anotação, resposta com seções e marcador), um cartão de comando aberto e o uso do plano.

import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { criarServidor } from '../servidor/http.ts'

const PORTA = 47861
const raiz = mkdtempSync(join(tmpdir(), 'mikoshi-tela-'))
cpSync('fixtures/raiz', raiz, { recursive: true })

const SLUG = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
const ponte = join(raiz, 'mikoshi-ponte')
const em = (m: number) => new Date(Date.UTC(2026, 10, 4, 11, m)).toISOString()

writeFileSync(
  join(ponte, 'uso-do-plano.json'),
  JSON.stringify({
    em: em(55),
    plano: 'max',
    limites: [
      { kind: 'weekly_scoped', group: 'weekly', percent: 96, severity: 'critical', resets_at: '2026-11-11T13:00:00+00:00', scope: { model: { id: null, display_name: 'Fable' } } },
      { kind: 'weekly_all', group: 'weekly', percent: 83, severity: 'warning', resets_at: '2026-11-11T13:00:00+00:00', scope: null }
    ]
  })
)
writeFileSync(
  join(ponte, 'sessoes', 'arq-laboratorio.pergunta.json'),
  JSON.stringify({
    id: 'cmd-0411',
    tipo: 'pergunta',
    ator: 'techlead',
    em: em(10),
    texto: 'Posso rodar em "homologacao" (pasta /var/www/api):\n\n```\nphp artisan migrate --pretend\n```\n\nPor quê: conferir o SQL da migração antes de publicar.\n\nSó o botão "Executar" roda o comando, uma vez. Qualquer outra resposta não roda nada.',
    opcoes: [{ rotulo: 'Executar' }, { rotulo: 'Não executar' }]
  })
)
// 28/11: o arquivo que a ponte grava com as atividades que CITAM cada task (`.citacoes.json`). A 22276.4 tem quatro, de quatro estados;
// as outras tasks do Laboratório ficam sem, para a tela provar a seção que some. Dados inventados.
const citacao = (slug: string, titulo: string, estado: string, viva: boolean, criadaEm: string | null, fechadaEm: string | null) => ({ slug, titulo, estado, viva, criadaEm, fechadaEm })
writeFileSync(
  join(raiz, 'tasks', 'laboratorio', '.citacoes.json'),
  JSON.stringify({
    v: 1,
    porTask: {
      '22276.4': [
        citacao('laboratorio-2026-10-16-tarefas-vencidas-simulada', 'Busca por código na listagem de produtos', 'executando', true, '2026-11-20T15:00:00.000Z', null),
        citacao('laboratorio-2026-11-18-busca-por-codigo-api', 'Rota de busca por código na api', 'concluida', false, '2026-11-18T13:00:00.000Z', '2026-11-18T16:30:00.000Z'),
        citacao('laboratorio-2026-11-15-busca-por-codigo-teste', 'Primeira tentativa da busca por código', 'cancelada', false, '2026-11-15T13:00:00.000Z', '2026-11-15T14:00:00.000Z'),
        citacao('laboratorio-2026-11-12-busca-por-codigo-pedido', 'Pedido da busca por código', 'registrada', false, '2026-11-12T13:00:00.000Z', null)
      ]
    },
    pastas: {}
  })
)
const REIN = join(raiz, 'atividades', 'rein-2026-10-27-tarefas-vencidas-na-listagem', 'atividade.json')
writeFileSync(REIN, JSON.stringify({ ...JSON.parse(readFileSync(REIN, 'utf8')), estado: 'aguardando-merge' }, null, 2))
writeFileSync(
  join(ponte, 'sessoes', 'arq-rein.pergunta.json'),
  JSON.stringify({
    id: 'merge-0411',
    tipo: 'gate-merge',
    em: em(40),
    frase: 'O merge de Tarefas vencidas na listagem espera o seu ok.',
    texto: 'Pronto para o merge de **Tarefas vencidas na listagem**.\n\n**Fica de fora:** o README sobre `--vencidas` com `--todas` virou atividade registrada.\n\n**Roteiro para você testar:**\n\n1. `node bin/tarefa.js listar --vencidas`\n2. `node bin/tarefa.js listar --ordem prazo`',
    repositorios: [{ nome: 'laboratorio', branch: 'mikoshi/rein-2026-10-27-tarefas-vencidas', base: 'main', commits: [{ sha: '4be1c07', assunto: 'vencida() e ordenarPorPrazo() no domínio' }, { sha: '9a77d3e', assunto: 'marca "vencida" na linha da listagem' }] }]
  })
)
const resposta = [
  '## O que aconteceu',
  'O techlead quer rodar `php artisan migrate --pretend` na homologação.',
  '',
  '## Avaliação',
  'É só leitura: o `--pretend` mostra o SQL e não grava nada no banco.',
  '',
  '## Ação recomendada',
  'Liberar o comando.',
  '',
  '```acao',
  JSON.stringify({ cartao: 'cmd-0411', resposta: 'Executar' }),
  '```',
  '',
  '## Mensagem pronta',
  '```',
  'Na fase 3, a coluna pendencia_ctrle fica TINYINT(1) NOT NULL DEFAULT 0 com COMMENT; não mexa no índice de os_id nem na view v_os_abertas, que o Ctrl-e lê direto.',
  '',
  'Na fase 4, a prova roda no teste05 com a OS 1034 e a 1021: uma com pendência, outra sem.',
  '',
  'O resto do plano segue como está.',
  '```',
  '',
  '| Critério | Situação |',
  '|---|---|',
  '| C1 | provado |',
  '| C2 | falta a tela |',
  '',
  // 12/11: o "Por quê" nasce recolhido, como o "Como conferi".
  '## Por quê',
  'O --pretend não grava nada; negar só atrasa a fase 3.'
].join('\n')
// 09/11: um cartão anterior, já respondido pelo Jean — o aviso dele e a recomendação do Claude ficam em tom de registro.
appendFileSync(
  join(ponte, 'sessoes', 'arq-laboratorio.jsonl'),
  [
    { em: em(1), event: 'pergunta', id: 'cmd-0311', tipo: 'pergunta', ator: 'techlead', texto: 'Posso ligar a VPN da REIN na VPS?', opcoes: [{ rotulo: 'Executar' }, { rotulo: 'Não executar' }] },
    { em: em(3), event: 'resposta', id: 'cmd-0311', tipo: 'pergunta', texto: 'Executar — o techlead liga a VPN e segue para a fase 2.', aprovado: false },
    // O cartão aberto (o mesmo do .pergunta.json) também está no log, como a ponte grava: o aviso dele ganha o título.
    { em: em(10), event: 'pergunta', ...JSON.parse(readFileSync(join(ponte, 'sessoes', 'arq-laboratorio.pergunta.json'), 'utf8')) }
  ]
    .map((e) => JSON.stringify(e))
    .join('\n') + '\n'
)
const eventos = [
  { em: em(0), event: 'conversa-aberta', apelido: `ca-${SLUG}`, tipo: 'atividade', modelo: 'claude-opus-5', pasta: '/home/jean/projetos/laboratorio', permissoes: 'auto', retomada: false },
  { em: em(1), ator: 'jean', event: 'texto', origem: 'acompanhamento', texto: 'Aviso do acompanhamento: pergunta, algo deu errado.\n\n- **PERGUNTA** — o techlead pergunta se pode ligar a VPN da REIN na VPS.\n- **ALGO DEU ERRADO** — a fase 1 não alcançou o teste05 sem a VPN.' },
  { em: em(1), event: 'turno-inicio' },
  { em: em(2), ator: 'claude', event: 'texto', texto: '## Ação recomendada\nClique em **Executar**.\n\n## Por quê\nSem a VPN a fase 1 não chega ao teste05; ligar não muda nada no banco.' },
  { em: em(2), event: 'turno-fim', custoUsd: 0.05 },
  { em: em(4), event: 'anotacao', origem: 'acompanhamento', texto: 'Anotado pelo acompanhamento: decisão.\n\n- **DECISÃO** — o techlead: divido em duas fases.' },
  { em: em(11), ator: 'jean', event: 'texto', origem: 'acompanhamento', texto: 'Aviso do acompanhamento: pergunta, andamento.\n\n- **PERGUNTA** — o techlead pergunta se pode rodar `php artisan migrate --pretend`. Cartão aberto: id `cmd-0411` · botões: "Executar" | "Não executar".\n- **ANDAMENTO** — Fase 2 (listar --vencidas) concluída (2 min, US$ 0,35).' },
  { em: em(11), event: 'turno-inicio' },
  { em: em(12), ator: 'claude', event: 'texto', texto: resposta },
  { em: em(12), event: 'turno-fim', custoUsd: 0.12 },
  { em: em(20), ator: 'jean', event: 'texto', origem: 'acompanhamento', texto: 'Aviso do acompanhamento: algo deu errado.\n\n- **ALGO DEU ERRADO** — Fase 3 (marca "vencida" na linha) terminou com o teste FALHANDO (código 1, `node testar.mjs`).' },
  { em: em(30), ator: 'jean', event: 'texto', texto: 'e se a migração falhar?' },
  { em: em(31), event: 'turno-inicio' },
  { em: em(31), ator: 'claude', event: 'texto', texto: 'Nada muda no banco: o `--pretend` só imprime o SQL.' },
  { em: em(31), event: 'turno-fim', custoUsd: 0.04 }
]
mkdirSync(join(ponte, 'conversas', `ca-${SLUG}`), { recursive: true })
writeFileSync(join(ponte, 'sessoes', `cp-ca-${SLUG}.jsonl`), eventos.map((e) => JSON.stringify(e)).join('\n') + '\n')

const servidor = criarServidor(
  { raiz, porta: PORTA, host: '127.0.0.1', pastaWeb: resolve('web/dist'), referencias: resolve('fixtures/referencias'), regua: resolve('fixtures/regua') },
  { checarSessao: async () => true, autorizar: () => true, systemd: null, terminal: null, despachoMs: 0, varreduraMs: 0, usoDoPlanoMs: 0, acompanhamentoMs: 0 }
)
servidor.listen(PORTA, '127.0.0.1', () => console.log(`[testes de tela] http://127.0.0.1:${PORTA} · raiz ${raiz}`))
for (const sinal of ['SIGTERM', 'SIGINT'] as const)
  process.on(sinal, () => {
    servidor.close()
    rmSync(raiz, { recursive: true, force: true })
    process.exit(0)
  })
