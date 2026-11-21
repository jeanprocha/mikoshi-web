// Monta as tasks de exemplo das fixtures (fixtures/raiz/tasks/**) para a tela do Projeto em volta da task. Determinístico: nenhuma
// data de "agora", só datas fixas perto do relógio parado dos testes de tela (2026-11-04T12:00Z). Idempotente: apaga e recria
// `fixtures/raiz/tasks`.
//
// Usa as atividades que JÁ existem nas fixtures (scripts/montar-vivas.mjs e fixtures/raiz/backlog), sem criar nenhuma:
//   laboratorio  a viva com pergunta aberta (espera o dono) e três concluídas no backlog (duas ligadas a task, a terceira fica SEM
//                task, para o grupo "Atividades sem task");
//   ctrle2       a viva em `qa` (corre): é a única viva que corre sem pergunta num projeto da raiz de fixtures.
//
// NÃO grava `mikoshi-ponte/tasks.mjs`: a tela das fixtures é só leitura (sem o módulo, a tela diz "Só leitura").
//
// Uso: node scripts/montar-tasks.mjs

import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const RAIZ = 'fixtures/raiz/tasks'
rmSync(RAIZ, { recursive: true, force: true })

const VIVA_COM_PERGUNTA = 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
const CONCLUIDA_A = 'laboratorio-2026-09-14-renomear-uma-tarefa'
const CONCLUIDA_B = 'laboratorio-2026-09-15-tarefas-vencidas-na-listagem'
// laboratorio-2026-09-15-etiquetas-nas-tarefas-2 fica de fora de propósito: é a atividade sem task.
const VIVA_QUE_CORRE = 'ctrle2-2026-10-27-renomear-uma-tarefa'

const iso = (dia, hora) => `2026-11-${dia}T${hora}:00.000Z`

/** Grava uma task no formato que a ponte grava (`task.json`) e, se vierem, `SPEC.md`, `azure.md` e `eventos.jsonl`. */
function gravar(apelido, t, { spec, azureMd, eventos } = {}) {
  const dir = join(RAIZ, apelido, t.id)
  mkdirSync(dir, { recursive: true })
  const reg = {
    v: 1,
    id: t.id,
    apelido,
    titulo: t.titulo,
    status: t.status,
    origem: t.origem ?? { tipo: 'jean' },
    pai: t.pai ?? null,
    azure: t.azure ?? null,
    spec: t.spec ?? null,
    atividades: t.atividades ?? [],
    criadaEm: t.criadaEm,
    mudouEm: t.mudouEm ?? t.criadaEm,
    ...(t.pedido ? { pedido: t.pedido } : {}),
    ...(t.motivo ? { motivo: t.motivo } : {}),
    ...(t.perguntas ? { perguntas: t.perguntas } : {})
  }
  writeFileSync(join(dir, 'task.json'), JSON.stringify(reg, null, 2) + '\n')
  if (spec) writeFileSync(join(dir, 'SPEC.md'), spec)
  if (azureMd) writeFileSync(join(dir, 'azure.md'), azureMd)
  if (eventos) writeFileSync(join(dir, 'eventos.jsonl'), eventos.map((e) => JSON.stringify(e)).join('\n') + '\n')
}

const SPEC_CURTA = `# SPEC — Produtos: buscar por código

## Objetivo
Buscar um produto pelo código na api/v1 do Ctrl-e, para a OS deixar de ler a tabela de produtos direto.

## Como saber que ficou certo
- C1: quando o código existe, a rota devolve descrição, unidade e preço (prova: api)
- C2: quando o código não existe, devolve 404 com "produto não encontrado" (prova: api)
- C3: quando a OS abre, o item mostra a descrição que veio da rota (prova: tela)
`

// Passa das 30 linhas de propósito: a tela a recolhe atrás de "Ver a SPEC".
const SPEC_LONGA = `# SPEC — Segunda poda da base de armadilhas

## Objetivo
Reduzir a base de armadilhas do Laboratório ao que ainda faz um agente errar, sem perder o porquê de cada regra que fica.

## Dentro
- ler as armadilhas atuais e marcar as que o código já diz
- apagar as que viraram teste
- juntar as que dizem a mesma coisa

## Fora
- mudar a documentação de produto
- mexer no CLAUDE.md do repositório

## Decisões já tomadas
- o teto é de 120 linhas
- cada armadilha que fica leva uma linha de porquê
- nada de histórico de quando a regra nasceu
- armadilha de ambiente (PATH, line endings) fica agrupada no começo

## Como saber que ficou certo
- C1: quando a base for aberta, ela deve ter no máximo 120 linhas
- C2: quando uma armadilha ficar, ela deve dizer o porquê numa linha
- C3: quando uma armadilha sair, ela deve ter um teste ou um trecho de código que a substitui
- C4: quando o diff for revisado, nenhum arquivo fora da base de armadilhas deve ter mudado

## Riscos
- apagar uma regra que ainda pega alguém: por isso cada saída aponta o teste que a cobre
- a base ficar curta demais e perder o contexto: por isso o piso é de 40 linhas

## Não verificado
- se há armadilhas no CLAUDE.md que repetem as da base
`

const AZURE_MD = `# 22276 — consumir clientes do ctrle6 no ctrle7 OS3

Estado: In Progress · Item pai: 22068 (Projeto OS Field)

## Descrição
<p>Trocar a leitura direta da tabela de clientes do ctrle6 pela api/v1 do Ctrl-e, na OS3 do ctrle7.</p>
<script>alert('texto de terceiros: a tela não interpreta HTML')</script>

## Comentários
- Jeni (03/11 16:40): a rota de busca por documento já está na homologação.
- Marcos (04/11 09:05): falta decidir o que fazer com cliente sem endereço.
`

// ------------------------------------------------------------------ laboratorio

// O card pai, com seis tasks filhas: uma espera o dono, uma aberta com SPEC, uma nova, duas finalizadas.
gravar(
  'laboratorio',
  {
    id: '22276',
    titulo: 'consumir clientes do ctrle6 no ctrle7 OS3',
    status: 'aberta',
    origem: { tipo: 'azure', ref: '22276' },
    azure: { id: 22276, estado: 'In Progress', titulo: 'consumir clientes do ctrle6 no ctrle7 OS3', pai: 22068 },
    criadaEm: iso('01', '10:00'),
    mudouEm: iso('04', '09:10'),
    pedido: 'Card do Azure 22276: a OS3 deve ler clientes pela api/v1 e deixar de consultar o banco do ctrle6.'
  },
  {
    azureMd: AZURE_MD,
    eventos: [{ em: iso('04', '09:12'), tipo: 'comentario', por: 'jean', texto: 'Quebrar em seis tasks pequenas, uma por rota.' }]
  }
)
gravar('laboratorio', {
  id: '22276.1',
  pai: '22276',
  titulo: 'Cliente: buscar e criar pela api/v1',
  status: 'finalizada',
  origem: { tipo: 'azure', ref: '22276' },
  atividades: [CONCLUIDA_A],
  criadaEm: iso('01', '10:30'),
  mudouEm: '2026-09-14T22:10:00.000Z'
})
gravar('laboratorio', {
  id: '22276.2',
  pai: '22276',
  titulo: 'Endereço: buscar pela api/v1',
  status: 'finalizada',
  origem: { tipo: 'azure', ref: '22276' },
  atividades: [CONCLUIDA_B],
  criadaEm: iso('01', '10:40'),
  mudouEm: '2026-09-15T03:50:00.000Z'
})
gravar(
  'laboratorio',
  {
    id: '22276.3',
    pai: '22276',
    titulo: 'Produtos: buscar por código',
    status: 'aberta',
    origem: { tipo: 'azure', ref: '22276' },
    spec: { em: iso('04', '10:05'), por: 'po', tipo: 'código', porte: 'pequena', criterios: 3 },
    criadaEm: iso('04', '10:00'),
    mudouEm: iso('04', '10:05'),
    pedido: 'Buscar um produto pelo código na api/v1 do Ctrl-e.\nA OS passa a mostrar a descrição que veio da rota.'
  },
  {
    spec: SPEC_CURTA,
    eventos: [{ em: iso('04', '10:30'), tipo: 'comentario', por: 'jean', texto: 'Pode seguir com o 404 em português.' }]
  }
)
gravar('laboratorio', {
  id: '22276.4',
  pai: '22276',
  titulo: 'Serviços: listar pela api/v1',
  status: 'aberta',
  origem: { tipo: 'azure', ref: '22276' },
  spec: { em: iso('04', '08:00'), por: 'po', tipo: 'código', porte: 'média', criterios: 4 },
  atividades: [VIVA_COM_PERGUNTA],
  criadaEm: iso('04', '07:50'),
  mudouEm: iso('04', '11:48')
})
gravar('laboratorio', {
  id: '22276.5',
  pai: '22276',
  titulo: 'Serviços: buscar por código',
  status: 'nova',
  origem: { tipo: 'azure', ref: '22276' },
  criadaEm: iso('04', '11:51'),
  pedido: 'Buscar um serviço pelo código na api/v1.'
})

// Um card do Azure sem filhas, nova.
gravar(
  'laboratorio',
  {
    id: '22422',
    titulo: 'atividade do tecnico',
    status: 'nova',
    origem: { tipo: 'azure', ref: '22422' },
    azure: { id: 22422, estado: 'New', titulo: 'atividade do tecnico', pai: 22068 },
    criadaEm: iso('04', '09:12')
  },
  { azureMd: '# 22422 — atividade do tecnico\n\nEstado: New · Item pai: 22068\n\n## Descrição\nO técnico registra a atividade feita na OS pelo celular.\n' }
)

// Uma task do Jean aberta, sem card, com SPEC longa (recolhida na tela).
gravar(
  'laboratorio',
  {
    id: 'T41',
    titulo: 'Segunda poda da base de armadilhas do Laboratório',
    status: 'aberta',
    origem: { tipo: 'chat' },
    spec: { em: iso('04', '11:20'), por: 'po', tipo: 'documentação', porte: 'pequena', criterios: 4 },
    criadaEm: iso('04', '11:15'),
    mudouEm: iso('04', '11:20'),
    pedido: 'Reduzir a base de armadilhas ao que ainda faz um agente errar.'
  },
  { spec: SPEC_LONGA }
)

// Uma finalizada e uma cancelada no topo (as duas fechadas do pai ficam sob ele): é o que enche a linha "Finalizadas" do pé.
gravar('laboratorio', { id: 'T40', titulo: 'Conferir o README do Laboratório', status: 'finalizada', origem: { tipo: 'jean' }, criadaEm: iso('02', '09:00'), mudouEm: iso('02', '15:30') })
gravar('laboratorio', { id: 'T39', titulo: 'Trocar o gerador de ids', status: 'cancelada', origem: { tipo: 'jean' }, motivo: 'não vale mais', criadaEm: iso('02', '08:00'), mudouEm: iso('02', '08:40') })

// Três pendências.
for (const [n, titulo] of [
  [1, 'README sem exemplo de listar --vencidas'],
  [2, 'testar.mjs não cobre prazo em formato inválido'],
  [3, 'mensagem de erro de --ordem sem sugestão de valor']
]) {
  gravar('laboratorio', {
    id: `P${n}`,
    titulo,
    status: 'pendencia',
    origem: { tipo: 'pendencia', nota: 'achado do review sem decisão' },
    criadaEm: iso('03', `1${n}:00`)
  })
}

// A configuração do Azure e a última leitura (ok), como a web as grava.
writeFileSync(join(RAIZ, 'laboratorio', '.azure.json'), JSON.stringify({ projeto: 'Rein Team', itens: [22068], responsavel: null }, null, 2) + '\n')
writeFileSync(join(RAIZ, 'laboratorio', '.azure-estado.json'), JSON.stringify({ ultima: { em: iso('04', '11:57'), ok: true }, vistos: {} }, null, 2) + '\n')

// ------------------------------------------------------------------ ctrle2

// A viva em `qa` corre: a task fica `executando`. Sem o projeto no registro das fixtures, a tela do projeto só aparece por
// causa da atividade; serve para ver o tom "executando" numa tela real.
gravar('ctrle2', {
  id: 'T7',
  titulo: 'Renomear uma tarefa pela linha de comando',
  status: 'aberta',
  origem: { tipo: 'jean' },
  spec: { em: iso('04', '08:00'), por: 'po', tipo: 'código', porte: 'pequena', criterios: 2 },
  atividades: [VIVA_QUE_CORRE],
  criadaEm: iso('04', '07:40'),
  mudouEm: iso('04', '08:30')
})
