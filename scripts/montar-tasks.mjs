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
    ...(t.perguntas ? { perguntas: t.perguntas } : {}),
    ...(t.perguntasComOpcoes ? { perguntasComOpcoes: t.perguntasComOpcoes } : {}),
    ...(t.po ? { po: t.po } : {})
  }
  writeFileSync(join(dir, 'task.json'), JSON.stringify(reg, null, 2) + '\n')
  if (spec) writeFileSync(join(dir, 'SPEC.md'), spec)
  if (azureMd) writeFileSync(join(dir, 'azure.md'), azureMd)
  if (eventos) writeFileSync(join(dir, 'eventos.jsonl'), eventos.map((e) => JSON.stringify(e)).join('\n') + '\n')
}

const SPEC_CURTA = `# Produtos: buscar por código

## Objetivo
Buscar um produto pelo código na api/v1 do Ctrl-e, para a OS deixar de ler a tabela de produtos direto. Hoje a OS lê a tabela do legado, e cada mudança de coluna lá quebra a tela aqui.

## O pedido
"Agora o foco é pôr produtos e serviços pela api/v1."

## Escopo
### Dentro
- a rota que devolve um produto pelo código
- a OS mostrando a descrição que veio da rota
### Fora
- a listagem de produtos
- qualquer mudança na tabela do legado

## Decisões já tomadas
- produto que não existe responde 404, com a mensagem em português
- a OS não guarda cópia da descrição: lê da rota a cada abertura

## Como saber que ficou certo
- C1: quando o código existe, a rota deve devolver descrição, unidade e preço (prova: api)
- C2: quando o código não existe, a rota deve devolver 404 com a mensagem "produto não encontrado" (prova: api)
- C3: quando a OS abre, o item deve mostrar a descrição que veio da rota (prova: tela)

## Experiência
Fluxo: 1. O técnico abre a OS. 2. A tela busca cada item pelo código. 3. Ele vê a descrição, a unidade e o preço de cada item.
O que ela lê: "produto não encontrado"
O que muda em cada tela: OS — a descrição do item passa a vir da rota
Cenários: C1: quando a rota é chamada com um código que existe, então a resposta traz descrição, unidade e preço. C2: quando a rota é chamada com um código que não existe, então a resposta é 404 com "produto não encontrado". C3: quando o técnico abre a OS, então ele vê no item a descrição que veio da rota.

## Ambiente
tipo: desenvolvimento
porte: pequeno
`

// As duas SPECs são VÁLIDAS no leitor de SPEC de verdade da ponte (`lerSpecPronta`): conferidas em 21/11/2026. A primeira versão destas
// fixtures não passava (faltava o "Dentro" do escopo e o tipo e porte), e uma fixture de SPEC que a ponte recusaria ensina errado.
// Esta passa das 30 linhas de propósito: a tela a recolhe atrás de "Ver a SPEC".
const SPEC_LONGA = `# Segunda poda da base de armadilhas do Laboratório

## Objetivo
Reduzir a base de armadilhas do Laboratório ao que ainda faz um agente errar, sem perder o porquê de cada regra que fica. A primeira poda cumpriu o teto de linhas, mas deixou itens que o código ou um teste já dizem.

## O pedido
"O Laboratório merece uma segunda poda, com mais critério."

## Escopo
### Dentro
- ler as armadilhas atuais e marcar as que o código já diz
- apagar as que viraram teste
- juntar as que dizem a mesma coisa
### Fora
- mudar a documentação de produto
- mexer no CLAUDE.md do repositório

## Decisões já tomadas
- o teto é de 120 linhas
- cada armadilha que fica leva uma linha de porquê
- nada de histórico de quando a regra nasceu
- armadilha de ambiente (PATH, fim de linha) fica agrupada no começo

## Como saber que ficou certo
- C1: quando a base for aberta, ela deve ter no máximo 120 linhas (prova: codigo)
- C2: quando uma armadilha ficar, ela deve dizer o porquê numa linha (prova: codigo)
- C3: quando uma armadilha sair, ela deve ter um teste ou um trecho de código que a substitui (prova: codigo)
- C4: quando o diff for revisado, nenhum arquivo fora da base de armadilhas deve ter mudado (prova: codigo)

## Ambiente
tipo: documentacao
porte: pequeno
`

const AZURE_MD = `# 22276 — consumir clientes do ctrle6 no ctrle7 OS3

Estado: In Progress · Item pai: 22068 (Projeto OS Field)

## Descrição
<p>Trocar a leitura direta da tabela de clientes do ctrle6 pela api/v1 do Ctrl-e, na OS3 do ctrle7.</p>
<script>alert('texto de terceiros: a tela não interpreta HTML')</script>

## Comentários
- Colega do time (03/11 16:40): a rota de busca por documento já está na homologação.
- Outra pessoa do time (04/11 09:05): falta decidir o que fazer com cliente sem endereço.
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
    spec: { em: iso('04', '10:05'), por: 'po', tipo: 'desenvolvimento', porte: 'pequeno', criterios: 3 },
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
  spec: { em: iso('04', '08:00'), por: 'po', tipo: 'desenvolvimento', porte: 'medio', criterios: 4 },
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

// A PO das tasks tem dúvida: a task espera o dono (sem atividade) e traz as perguntas dela e o rastro da primeira tentativa.
gravar('laboratorio', {
  id: '22276.6',
  pai: '22276',
  titulo: 'Serviços: criar e editar pela api/v1',
  status: 'espera-voce',
  origem: { tipo: 'azure', ref: '22276' },
  perguntas: ['A edição de um serviço também muda o preço, ou só a descrição?', 'O serviço apagado some da listagem ou fica marcado como inativo?', 'Quem pode criar um serviço novo: qualquer técnico ou só o gestor?'],
  // O que a ponte grava a partir de 21/11, junto de `perguntas` (mesma ordem, mesmo tamanho): a primeira pergunta com três opções e a
  // recomendada, a segunda sem nada (resposta livre) e a terceira só com a recomendação em texto (a resposta que a PO daria).
  perguntasComOpcoes: [
    {
      texto: 'A edição de um serviço também muda o preço, ou só a descrição?',
      opcoes: [
        { rotulo: 'Só a descrição', porque: 'O preço tem tabela própria e uma rota que já o altera; mexer nos dois aqui duplica a regra.' },
        { rotulo: 'Descrição e preço', porque: 'A OS poderia corrigir o preço no mesmo passo, mas passa a exigir a permissão de preço.' },
        { rotulo: 'Só o preço' }
      ],
      recomendacao: 'Só a descrição'
    },
    { texto: 'O serviço apagado some da listagem ou fica marcado como inativo?', opcoes: [] },
    { texto: 'Quem pode criar um serviço novo: qualquer técnico ou só o gestor?', opcoes: [], recomendacao: 'Só o gestor, como já é no cadastro de produtos.' }
  ],
  po: { tentativas: 1, ultimaEm: iso('04', '11:58'), resultado: 'perguntas' },
  criadaEm: iso('04', '11:52'),
  mudouEm: iso('04', '11:58'),
  pedido: 'Criar e editar um serviço pela api/v1.'
}, {
  // A PO guarda as perguntas abertas também como comentário (o cartão as mostra: o comentário da última rodada não se repete em
  // Comentários); o de uma rodada antiga, já respondida, segue como histórico.
  eventos: [
    { em: iso('04', '10:30'), tipo: 'comentario', por: 'po', texto: 'Perguntas para o dono:\n1. O serviço tem preço fixo ou por hora?' },
    { em: iso('04', '10:40'), tipo: 'comentario', por: 'jean', texto: '1. O serviço tem preço fixo ou por hora? — Resposta: Preço fixo.' },
    { em: iso('04', '11:58'), tipo: 'comentario', por: 'po', texto: 'Perguntas para o dono:\n1. A edição de um serviço também muda o preço, ou só a descrição?\n2. O serviço apagado some da listagem ou fica marcado como inativo?\n3. Quem pode criar um serviço novo: qualquer técnico ou só o gestor?' }
  ]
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
    spec: { em: iso('04', '11:20'), por: 'po', tipo: 'documentacao', porte: 'pequeno', criterios: 4 },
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
  spec: { em: iso('04', '08:00'), por: 'po', tipo: 'desenvolvimento', porte: 'pequeno', criterios: 2 },
  atividades: [VIVA_QUE_CORRE],
  criadaEm: iso('04', '07:40'),
  mudouEm: iso('04', '08:30')
})
