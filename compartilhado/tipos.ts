// Os tipos que o servidor entrega e o front lê. Só tipos, sem código: o
// navegador importa daqui sem puxar nada de Node.

import type { EtiquetaDeRepositorio } from './etiquetas.ts'
import type { EntradaDoDiario } from './diario.ts'
import type { Opcao } from './opcoes.ts'
import type { TesteDaAtividade } from './teste.ts'

// G.29: `plano`, `qa`, `revisao` e `aguardando-merge` nascem da divisão da Arquiteta em agentes (docs/PLANO-G29.md §2).
// Atividade antiga, sem esses estados, lê como sempre.
export type EstadoAtividade =
  | 'registrada'
  | 'recebida'
  | 'spec'
  | 'plano'
  | 'aguardando-ok'
  | 'executando'
  | 'qa'
  | 'revisao'
  | 'aguardando-merge'
  | 'concluida'
  | 'cancelada'

/**
 * Os estados em que há uma sessão conduzindo a atividade. Uma lista só, para o servidor (fila, perguntas, recado) e o
 * front (quem aceita recado) nunca divergirem: no G.29 a cópia do front ficou velha uma vez e ia recusar recado na QA.
 * `recebida` (2026-10-22): a atividade nasce no envio do pedido, antes de a Arquiteta ler, e já é ativa.
 */
export const ESTADOS_ATIVOS: readonly EstadoAtividade[] = ['recebida', 'spec', 'plano', 'aguardando-ok', 'executando', 'qa', 'revisao', 'aguardando-merge']

export type EstadoFase = 'pendente' | 'em-curso' | 'ok'

/** O agente que tem a bola (G.29): o papel da sessão que conduz a atividade agora. */
export type Papel = 'po' | 'arquiteta' | 'techlead' | 'qa'
/**
 * De onde a fase nasceu: do plano aprovado, de uma reprovação da QA, do review final, da decisão da Arquiteta na triagem ou
 * do próprio techlead (G.29 bloco 1b, decisão 8 do Jean: a correção pequena, dentro do que a atividade já tocou, é dele).
 */
export type OrigemDaFase = 'plano' | 'qa' | 'review' | 'triagem' | 'techlead'

/**
 * G.29 bloco 1: o que o harness mediu com os `comandosDeVerificacao` do projeto (lint, typecheck, format…) antes e depois
 * do dev. `nova_falha`: um comando que passava antes da fase falha depois dela — o techlead não fecha a fase como ok com isso.
 * `resumo` é a linha que a ponte escreve ("`npm run lint` → 1 (antes 0, NOVO) · …"). Lido com `verificacaoDaFase`.
 */
export type VerificacaoDaFase = {
  nova_falha: boolean
  resumo: string
  novas: { comando: string; codigo: number }[]
  antigas: { comando: string; codigo: number }[]
}

/**
 * G.29 bloco 1b (decisão 9 do Jean): uma documentação que a Arquiteta escreveu por `documentar` no fechamento — sem fase,
 * por um subagente só de documentação. O snapshot fica em `fases/doc-N.diff` (o `N` do `id` `d-N`). Lido com `documentacoesDe`.
 */
export type DocumentacaoFeita = {
  /** `d-1`, `d-2`… a ordem em que foram feitas. */
  id: string
  em?: string
  arquivos: string[]
  /** O que o review, o teste ou a decisão mostrou que precisava estar escrito. */
  motivo: string
  /** `verdade` (docs/ fora da .IA, README: entra só com o ok do Jean no merge) ou `conhecimento` (docs/.IA, CLAUDE.md). */
  base: 'verdade' | 'conhecimento'
  custoUsd: number | null
  modelo?: string
  /** 15/11 (commit 4fb6aa7 da mikoshi): `agente` quando quem escreveu foi o agente de documentação da base da verdade, não a Arquiteta. */
  origem?: 'agente'
}

/**
 * G.29 (28/10, regra do Jean na rodada 0 da REIN): o teste da fase é o que o techlead DECIDIU por `decidir_teste` — o arquivo e o
 * caso, e se é novo, estendido ou já coberto —, não o filtro largo do plano (na rodada 0 o filtro eram 673 testes e 20 min).
 * Vem em `atividade.json` e em `plano.json` (`fases[].testeDecidido`). Lido com `testeDecididoDe`.
 */
export type TesteDecidido = {
  arquivo: string
  caso: string
  /** `null` quando o arquivo traz um valor fora de novo, estendido e já-coberto: a linha sai sem a situação. */
  situacao: 'novo' | 'estendido' | 'ja-coberto' | null
  redundancia: string
  comando?: string
  em?: string
  tentativa?: number
}

export type Fase = {
  numero: number
  nome: string
  instrucao?: string
  teste?: string
  depende?: number[]
  atende?: string[]
  estado: EstadoFase
  tentativa?: number
  modelo?: string
  evidencia?: string
  emCursoDesde?: string
  concluidaEm?: string
  /** Lido com `origemDaFase`: o valor vem de um arquivo que outro programa escreve. */
  origem?: string
  /** G.29: como provar a fase (o plano escreve; a tela mostra no título da fase). */
  comoProvar?: string
  /** G.29 bloco 1: as convenções do projeto que a fase segue, cada uma com a fonte. Lido com `padroesDaFase`. */
  padroes?: unknown
  /** G.29 bloco 1: a verificação mecânica do projeto na última tentativa. Lido com `verificacaoDaFase`. */
  verificacao?: unknown
  /** G.29 (28/10): o teste que o techlead decidiu para a fase. Lido com `testeDecididoDe`. */
  testeDecidido?: unknown
  acrescentadaEm?: string
  /**
   * 16/11 (299f211 da mikoshi): a triagem dispensou a fase — ela NÃO rodou e não vai rodar. O `estado` fica `ok` de propósito (quem só conhece
   * pendente | em-curso | ok não quebra); quem precisa distinguir lê este campo (`dispensaDe`, em dispensa.ts).
   */
  dispensada?: { motivo: string; triagem: string; em: string }
  /** 16/11: as fases que a triagem pôs no lugar desta (o motivo diz "substituída pela(s) fase(s) N da triagem t-X"). */
  substituidaPor?: number[]
  [campo: string]: unknown
}

export type Atividade = {
  apelido: string
  slug: string
  titulo: string
  objetivo?: string
  estado: EstadoAtividade
  fases: Fase[]
  criadaEm: string
  concluidaEm?: string
  /** G.29: o papel com a bola agora. Ausente (atividade antiga) é a Arquiteta. Lido com `papelDe`. */
  agente?: string
  /** O pedido que a Arquiteta só respondeu, sem abrir trabalho: fecha como concluída, mas não é atividade de verdade. */
  respondida?: boolean
  criterios?: { id: string; texto: string }[]
  custoFasesUsd?: number
  custoConducaoUsd?: number
  custoTotalUsd?: number
  /**
   * 16/11 (299f211 da mikoshi): a triagem encerrou a atividade sem código (a prova mostrou que o plano não se cumpre e nenhuma fase de código
   * rodou). As pendentes foram dispensadas, a QA não roda e a atividade vai ao fechamento sem merge: não é uma entrega. Lido com `encerradaSemCodigoDe`.
   */
  encerradaSemCodigo?: { triagem: string; motivo: string; evidencia: string; fases: number[]; em: string }
  /** G.29 bloco 1b: quantas fases de correção o techlead abriu sozinho (a ponte recusa acima do teto). Lido com `correcoesDoTechleadDe`. */
  correcoesDoTechlead?: unknown
  /** G.29 bloco 1b: as documentações que a Arquiteta fez por `documentar`, sem fase. Lido com `documentacoesDe`. */
  documentacoes?: unknown
  [campo: string]: unknown
}

/**
 * Decisão do Jean, 28/10: a QA roda em Sonnet por padrão; Haiku só com motivo (na rodada 0 a QA em Haiku errou em série). Vem em
 * `plano.json.qa` e é espelhado em `atividade.json.qa`. `modelo` fica texto aberto: um modelo que a tela não conhece aparece
 * pelo nome em vez de sumir. Lido com `modeloDaQaDe`.
 */
export type ModeloDaQaNaTela = { modelo: string; motivo: string | null }

/**
 * O `preview-ativo.json` da pasta da atividade (D1 da rodada 0 da REIN): o registro que `subir_preview` grava com a entrada de
 * demonstração e o login `preview` que a QA usa. `dePe` é do servidor, não do arquivo: o processo do `preview.json` está vivo
 * (`true`), morreu (`false`) ou não há `preview.json` para conferir (`null`). Lido com `previewAtivoDe`.
 */
export type PreviewAtivo = {
  url: string
  entrada: string
  login: string
  subidoEm: string | null
  repositorio?: string
  dePe: boolean | null
  /**
   * 15/11 (ambiente por atividade): o estado que a plataforma grava — o ambiente da atividade sobe e reinicia sozinho. `null` no registro
   * antigo (de `subir_preview`, sem estado). `encerrado` é derrubado de propósito (merge, conclusão, cancelamento); `caiu` não era para
   * acontecer e traz o `motivo`. Lido com `previewAtivoDe`; a tela decide o que mostrar com `vistaDoAmbiente`.
   */
  estado?: EstadoDoAmbiente | null
  motivo?: string | null
  /** Quando o estado mudou (ISO). */
  em?: string | null
  /** A foto da árvore de cada repositório (repositório → sha) do ambiente de agora. */
  foto?: Record<string, string> | null
  /** A foto do reinício feito na entrega à QA: o código que a QA prova. */
  entrega?: { em: string; foto: Record<string, string> } | null
}

export type EstadoDoAmbiente = 'subindo' | 'de-pe' | 'reiniciando' | 'caiu' | 'encerrado'

/** O `.pergunta.json` que a ponte grava (`ponte/ponte-arquiteta.mjs#perguntar`). */
export type Pergunta = {
  id: string
  tipo: 'gate-plano' | 'pergunta' | string
  texto: string
  frase?: string
  /** Quem pediu (30/10): o papel da perna que chamou `perguntar` (`po`, `arquiteta`, `techlead`, `qa`). Ponte anterior não grava; a tela cai na linha da Frequência. */
  ator?: string
  /** 30/10: a natureza e o rótulo declarados pela ferramenta que perguntou (aprovação, permissão…). Sem eles, `naturezaDoPedido` deduz pela forma. */
  natureza?: string
  rotulo?: string
  /** Na ponte da v1, `{ rotulo, porque }`; texto puro de um bundle antigo também vale. Ler com `opcoesDe`. */
  opcoes?: (string | { rotulo: string; porque?: string })[]
  recomendacao?: string
  fases?: unknown[]
  /** Lista nas fixtures; texto único (markdown) na ponte de verdade. Ler com cuidado. */
  decisoes?: unknown[] | string
  /** Só no `gate-merge` (ok do merge na base, docs/PLANO-MERGE-MULTI-REPO.md da v1): o que entra em cada base. */
  repositorios?: RepositorioDoMerge[]
  /** No `gate-spec` (ok da SPEC antes do plano, docs/PLANO-GATE-SPEC.md da v1), e no `gate-plano` quando a SPEC trivial vai junto. */
  spec?: SpecDoGate
  /**
   * 14/11 (ponto 3 da avaliação da semana, mudança 1; repositório mikoshi): nos oks da SPEC, do plano e do merge. `pedir` — o Jean ainda não
   * viu: se o chat recomendar "Devolver com comentário", o acompanhamento devolve ao emissor sozinho (`respondidoPor: 'chat'`). `feita` — o
   * cartão de depois, com o que o chat apontou e a resposta do emissor em `conferenciaDoChat`.
   */
  conferencia?: 'pedir' | 'feita'
  conferenciaDoChat?: { em: string; pontos: string; quem: string; resposta: string }
  em?: string
}

export type RepositorioDoMerge = { nome: string; branch: string; base: string; commits: { sha: string; assunto: string }[] }

/** G.29: por onde um critério da SPEC se prova (`spec.json`): a tela, a API ou só lendo o código. */
export type ProvaPor = 'tela' | 'api' | 'codigo'

/** A SPEC no pedido de ok: objetivo e critérios vêm do disco; escopo, decisões e discovery, da Arquiteta. */
export type SpecDoGate = {
  objetivo: string
  dentro: string[]
  fora: string[]
  /** `provaPor` (G.29): por onde o critério se prova — o selo "tela | API | código" ao lado dele. Ausente = a ponte não declarou. */
  criterios: { id: string; texto: string; provaPor?: ProvaPor }[]
  decisoes: string[]
  lido: string[]
  naoVerificado: string[]
  /**
   * A declaração de contrato (item 4 da reavaliação de capacidades da Mikoshi, 2026-10-25): a SPEC de uma atividade de
   * desenvolvimento num projeto com vários repositórios diz se muda algo que outro repositório usa e quem usa. Ausente nos outros casos.
   */
  contrato?: ContratoDaSpec
  /**
   * Item 15 das pendências da v2: a pergunta da PO que não trava a SPEC vai junto no cartão do ok da SPEC (um clique só).
   * Cada uma tem opções com o porquê e, às vezes, a recomendada; o Jean responde no mesmo ok (`respostas` no `.resposta.json`).
   * Ausente ou vazio: nada muda no cartão.
   */
  perguntas?: PerguntaDaSpec[]
}

export type PerguntaDaSpec = { id: string; texto: string; opcoes: Opcao[]; recomendacao?: string }

export type ContratoDaSpec = {
  muda: boolean
  oQue?: string
  nasceEm?: string
  consumidores: { repositorio: string; onde: string; comoProcurei: string }[]
}

/** Os pedidos de ok: o da SPEC, o do plano, o do merge na base e o de concluir sem merge. Todos se respondem com aprovar ou devolver. */
export const ehGate = (tipo: string | undefined) => tipo === 'gate-spec' || tipo === 'gate-plano' || tipo === 'gate-merge' || tipo === 'gate-conclusao'

/** Sobre o que é o ok pedido. */
export type AlvoDoGate = 'spec' | 'plano' | 'merge' | 'conclusao'
export const alvoDoGate = (tipo: string | undefined): AlvoDoGate =>
  tipo === 'gate-spec' ? 'spec' : tipo === 'gate-merge' ? 'merge' : tipo === 'gate-conclusao' ? 'conclusao' : 'plano'

export type Local = 'atividades' | 'backlog'

export type Resumo = {
  slug: string
  apelido: string
  titulo: string
  estado: EstadoAtividade
  local: Local
  criadaEm: string
  concluidaEm: string | null
  /** `true` quando era só uma pergunta ou um comando curto: a tela diz "Respondida", não "Concluída". */
  respondida?: true
  /** `ok` NÃO conta as dispensadas (não foram entregues); `dispensadas` é quantas a triagem dispensou (16/11). Ausente em resumo de servidor antigo. */
  fases: { total: number; ok: number; emCurso: number; acrescentadas: number; dispensadas?: number }
  /** 16/11: a triagem encerrou a atividade sem código; a tela diz "Encerrada sem código" no lugar de "Concluída". */
  encerradaSemCodigo?: true
  criterios: number
  custo: { fasesUsd: number; conducaoUsd: number; totalUsd: number; /** Estimativa ao vivo (a atividade está rodando): a tela mostra "≈". */ aoVivo?: boolean }
  perguntaAberta: { id: string; tipo: string } | null
  /** G.29: o papel com a bola, já validado (`papelDe`); sempre presente, `arquiteta` quando a atividade não diz. */
  agente: Papel
  /** G30: a atividade é uma rodada de teste (a marca `teste` do atividade.json, lida com `testeDe`). Ausente nas atividades comuns. */
  teste?: TesteDaAtividade
  /** 22/11: em quais repositórios a atividade mexe, pelo tipo (Web, Api, Mobile): das fases do plano, do merge ou, sem eles, do título. Ausente em servidor antigo. */
  etiquetas?: EtiquetaDeRepositorio[]
}

// ---- Os arquivos de passagem do G.29 (docs/PLANO-G29.md §3), já lidos e validados por compartilhado/agentes.ts.

/** O resultado de um critério na prova da QA. */
export type ResultadoQa = 'passou' | 'falhou' | 'nao-testavel-aqui' | 'nao-provado'
export type CriterioQa = { id: string; resultado: ResultadoQa; prova?: string; como?: string; oQueVi?: string; esperava?: string; porque?: string }
export type NotaQa = { nivel: string; oQue: string; onde?: string; prova?: string }
/** O `qa.json`: o veredito por critério. `provados` é quantos passaram; `total`, quantos critérios a QA listou. */
export type Qa = { rodada: number; em?: string; veredito: 'aprovado' | 'reprovado'; criterios: CriterioQa[]; notas: NotaQa[]; provados: number; total: number }

/** Uma pendência do `pendencias.json`: o que ficou para depois, com o motivo. `subAtividade` é o slug quando virou atividade registrada. */
export type Pendencia = { id: string; titulo: string; motivo: string; nivel: string; achados: string[]; subAtividade: string | null }

/** O `triagem.json`: o techlead pergunta, a Arquiteta responde no mesmo arquivo. Sem `resposta`, está aberta. */
export type Triagem = {
  id: string
  em?: string
  motivo: string
  fase: number | null
  bloqueia: boolean
  achados: string[]
  resposta: { em?: string; decisao: 'fase' | 'pendencia' | 'jean' | 'encerrar' | string; fases: number[]; pendencias: string[]; texto: string } | null
}

/**
 * `qa`, `pendencias` e `triagem` vêm sempre no detalhe (`null` sem o arquivo, ou com ele fora da forma): assim o SSE,
 * que a tela junta por cima do detalhe anterior, também APAGA o que sumiu da pasta.
 */
export type Detalhe = {
  resumo: Resumo
  atividade: Atividade
  pergunta: Pergunta | null
  modificadoEm: number
  qa?: Qa | null
  pendencias?: Pendencia[] | null
  triagem?: Triagem | null
  /** O modelo da QA que o `plano.json` decidiu (`null` sem plano ou sem a decisão): o cartão do plano o mostra antes de qualquer espelho no atividade.json. */
  planoQa?: ModeloDaQaNaTela | null
  /** O `preview-ativo.json` da atividade, quando existe. */
  preview?: PreviewAtivo | null
  /** 06/11: o diário da atividade, níveis 1 e 2 (para o Jean e resumo), em ordem de hora. O técnico fica no arquivo. */
  diario?: EntradaDoDiario[]
  /** 06/11: a frase de cada fase do plano no jeito do Jean (número → frase), quando o redator já a escreveu. */
  resumoDoPlano?: Record<number, string>
  /** 06/11 (plano por tópicos): o que cada fase entrega, um exemplo real e a solução escolhida, quando o redator já os escreveu. */
  topicosDoPlano?: Record<number, { faz: string; exemplo: string; como: string }>
}

export type TipoDocumento = 'markdown' | 'diff' | 'json' | 'jsonl' | 'texto'

export type Documento = {
  caminho: string
  tipo: TipoDocumento
  bytes: number
  modificadoEm: number
  /** Número da fase quando o arquivo é `fases/fase-N.diff`, `fases/review-N.md` ou `fases/verificacao-fase-N.<antes|depois>.json`. */
  fase: number | null
  /** G.29 bloco 1b: o número da documentação quando o arquivo é `fases/doc-N.diff` (o snapshot de `documentar`); `null` nos outros. */
  documentacao: number | null
}

export type Conteudo = Documento & { conteudo: string; cortado: boolean }

/** Um projeto que a Arquiteta conhece (`<raiz>/mikoshi-web/projetos.json`). */
export type Projeto = { apelido: string; pasta: string; notas?: string; /** O nome dado na tela; sem ele, a tela usa o apelido. */ nome?: string; criadoEm?: string; /** Nome do executor remoto (servidor/executor.ts): a sessão da Arquiteta roda lá, não num tmux desta VPS. Ausente: como sempre. */ executor?: string }

/** O nível de git do Claude no projeto (servidor/gitprojeto.ts). */
export type NivelGit = 'so-local' | 'branch-da-atividade' | 'abre-pr' | 'merge-autonomo'

/** Não existe repositório principal; `branchBase` é de onde nascem as branches das atividades nele. */
export type RepositorioDoProjeto = {
  url: string
  pasta: string
  branchBase?: string
  /** Nada de commit, push, branch ou PR (servidor/protecao.ts). */
  somenteLeitura?: boolean
  /** Arquivos que o Claude não lê, relativos ao repositório. */
  protegidos?: string[]
  /** As únicas pastas em que se escreve (ex.: `api/v1` no Ctrl-e); ausente = o repositório inteiro. */
  escritaSoEm?: string[]
  /** O merge na base é do Jean, por PR: a Mikoshi publica a branch e para aí. */
  mergeDoJean?: boolean
  /**
   * A base deste repositório recebe commits de fora da Mikoshi (a 6.6.1 do Core, de outra equipe): quando ela anda e o git junta sem conflito, a
   * plataforma faz o merge commit no ok do merge, em vez de recusar por não ser avanço rápido (task 22577, 19/12). Efeito único: não mexe em
   * escrita, em gancho nem em PR. Sem efeito com `mergeDoJean` sem `escritaSoEm` (o PR do Jean vence); não vale com `somenteLeitura`.
   */
  baseAndaSozinha?: boolean
  /** O repositório que guarda a base da verdade (docs/) do projeto. Escrito à mão na ficha; a tela ainda não o edita. */
  baseDaVerdade?: boolean
}

export type EstadoGit = {
  /** A tela pode mexer: ficha com conta própria do projeto, ou ainda sem ficha. */
  gerenciavel: boolean
  conta: string | null
  conectado: boolean
  usuario: string | null
  /** O Azure DevOps do projeto (organização e, quando o token deixa ver, o e-mail), ou `null`. */
  azure: { organizacao: string; usuario: string | null } | null
  nivel: NivelGit | null
  identidade: { nome: string; email: string } | null
  repositorios: (RepositorioDoProjeto & { estado: 'pronto' | 'clonando' | 'erro' | 'faltando'; erro?: string; /** A branch em que o clone está agora. */ branchAtual?: string | null })[]
  /** A pasta do projeto já é um repositório (projeto antigo, de um repositório só). */
  pastaEhRepositorio: boolean
  niveisDisponiveis: NivelGit[]
}

/**
 * A configuração de um projeto, só para ler (servidor/configuracao.ts): a ficha
 * de acessos do G.22. Dos `.env` vêm só os nomes das variáveis; `nomes: null`
 * quando o arquivo não existe.
 */
export type ConfiguracaoProjeto = {
  apelido: string
  projeto: Projeto | null
  ficha: {
    caminho: string
    modificadoEm: number
    documento: string
    politica: Record<string, unknown> | null
    erroPolitica: string | null
  } | null
  segredos: { caminho: string; nomes: string[] | null }
  conta: { nome: string; caminho: string; nomes: string[] | null } | null
  git: EstadoGit
  /** Sem segredo: só se o token existe, o nível e os projetos. */
  integracoes: EstadoIntegracoes
  /** A VPN do projeto (tipo, perfil e o que conferir); sem segredo. */
  rede: ConfigRede
  onboarding: EstadoOnboarding
}

/** As integrações de conta além do git (servidor/integracoes.ts). */
export type ServicoIntegracao = 'vercel' | 'railway'
export type NivelIntegracao = 'nenhum' | 'leitura' | 'total'
export type EstadoIntegracao = { conectado: boolean; usuario: string | null; nivel: NivelIntegracao; projetos: string[] }
export type EstadoIntegracoes = { gerenciavel: boolean; vercel: EstadoIntegracao; railway: EstadoIntegracao }

/** O ambiente de uma variável do projeto (servidor/variaveis.ts). */
export type AmbienteVar = 'dev' | 'hml' | 'prod' | 'geral'

/** Uma variável de ambiente do projeto. `valor` só vem quando NÃO é segredo. */
export type Variavel = {
  nome: string
  ambiente: AmbienteVar
  /** banco, plataforma, ssh, vpn ou avulsa */
  grupo: string
  descricao: string
  segredo: boolean
  definida: boolean
  atualizadaEm: string | null
  valor?: string
}

export type EstadoVariaveis = { caminho: string; existe: boolean; modificadoEm: number | null; itens: Variavel[] }

/** O onboarding automático (servidor/onboarding.ts): a .IA do projeto e a de cada repositório, e a fila. */
export type EstadoOnboarding = {
  /** Só projeto criado pela tela entra no onboarding automático. */
  aplica: boolean
  projeto: { pasta: string; pronta: boolean }
  repositorios: { url: string; pasta: string; /** Onde a .IA dele mora (docs/.IA). */ ia: string; pronta: boolean; /** Tem o environment/ambientes.json da Mikoshi. */ ambiente: boolean; branchBase?: string; somenteLeitura?: boolean; protegidos?: string[]; navegador?: { ferramenta: 'Playwright' | 'Cypress'; onde: string; script: string | null } }[]
  /** Alguma .IA falta: o próximo pedido começa pelo onboarding. */
  falta: boolean
  fila: { pedidos: { resumo: string; em: string }[]; onboardingEm: string | null; bloqueio: string | null }
}

export type ResumoProjeto = Projeto & {
  /** `espera-voce`: há pergunta aberta; `trabalhando`: a sessão tmux está de pé. */
  arquiteta: 'livre' | 'trabalhando' | 'espera-voce'
  emCurso: number
  concluidas: number
  ultimaEm: string | null
  recentes: Pick<Resumo, 'slug' | 'titulo' | 'estado' | 'local' | 'criadaEm' | 'respondida' | 'encerradaSemCodigo'>[]
  /** O onboarding automático: falta .IA, pedidos esperando, e o motivo se a fila parou. */
  onboarding: { falta: boolean; naFila: number; bloqueio: string | null }
  /** A última sessão da Arquiteta neste projeto morreu com erro e nada começou depois. `login`: foi o login do Claude Code. */
  falhou: { mensagem: string; em: string | null; login: boolean; /** `repositorios-invalidos`: a ponte não abriu a atividade por causa da lista da ficha (a mensagem vem inteira). */ tipo?: 'repositorios-invalidos' } | null
  /** Pergunta da Arquiteta feita antes de existir atividade em curso (no onboarding, por exemplo). */
  perguntaSolta: Pergunta | null
  /**
   * Só em projeto com executor (marco 2, atividades em paralelo): `vivas` são as atividades ativas do projeto (a `recebida` conta), `teto` o
   * máximo por projeto que o executor anuncia, `total` as ativas de todos os projetos do mesmo executor e `tetoTotal` o máximo da soma
   * (`null` = o executor não limita a soma). Ausente: a Arquiteta do projeto é uma só e `arquiteta` diz se está livre, como sempre.
   * `vivas` e `total` contam SÓ as atividades da pista `instancia`; as da pista `vps` não gastam vaga do teto.
   */
  paralelo?: { vivas: number; teto: number; total: number; tetoTotal: number | null }
  /** Só em projeto com executor: a pista `vps` (a Arquiteta na VPS, uma por vez, como num projeto sem executor). `viva`: o tmux dela está de pé. */
  vps?: { viva: boolean }
}

// ---- A Conversa (E2 e §11 de docs/CONVERSA-NA-WEB.md): Claude Code puro dentro da web. A CHAVE diz qual: `principal` (a
// sessão principal, uma só, na home e em qualquer projeto), `ca-<slug>` (a sessão da atividade, que nasce com ela) ou o
// apelido de um projeto (a conversa por projeto de 30/10, que a tela não abre mais, mas a ponte ainda serve).

export type TipoDaConversa = 'principal' | 'atividade' | 'projeto'

/**
 * A etiqueta de contexto (§11 R2): em que tela o Jean estava ao escrever. A web manda com cada mensagem da principal; a ponte a
 * põe na frente do texto que o Claude lê e a grava no evento `texto` do Jean, que a Frequência mostra como uma etiqueta.
 */
export type ContextoDaConversa = { tela: 'home' } | { tela: 'projeto'; apelido: string } | { tela: 'atividade'; slug: string }

/** O modelo que a Conversa roda: o seletor da caixa grava `conversas/<chave>/modelo.json`. */
export type ModeloDaConversa = 'opus' | 'sonnet'

/**
 * O que `GET /api/conversas/<chave>` devolve e o SSE manda como `estado` (ao conectar e a cada mudança): o `sessao.json`,
 * o `systemd`, o cartão aberto e o que o jsonl da conversa diz (turno em curso, custo somado dos `uso`).
 */
export type EstadoDaConversa = {
  chave: string
  tipo: TipoDaConversa
  /** O projeto da conversa: o da chave, ou o da atividade; `null` na principal (ela está em todos). */
  apelido: string | null
  /** O slug da atividade, na conversa de atividade. */
  slug: string | null
  /** A unidade `mikoshi-conversa@<chave>` está de pé (`is-active`); `null` quando o servidor não tem o executor de systemctl. */
  viva: boolean | null
  /** O id da sessão do SDK (`sessao.json`); `null` antes do primeiro `init`, ou depois de "Nova conversa". */
  sessionId: string | null
  /** O modelo ESCOLHIDO (`modelo.json`, senão o da sessão, senão `opus`): é o valor do seletor. */
  modelo: ModeloDaConversa
  /** O id completo do modelo da sessão em curso (`sessao.json.model`, ex.: `claude-opus-5`); `null` sem sessão. */
  modeloEmUso: string | null
  criadaEm: string | null
  retomadaEm: string | null
  /** Entre um `turno-inicio` e o `turno-fim` (ou a queda do processo): o Claude está pensando ou rodando ferramenta. */
  turnoEmCurso: boolean
  /** A soma dos `uso` do jsonl, estimada pela tabela de preços (compartilhado/custo.ts): de hoje (dia local do servidor) e desta conversa inteira. */
  custoHojeUsd: number
  custoTotalUsd: number
  /** O `cp-<apelido>.pergunta.json`: o cartão aberto (natureza `permissao` ou `pergunta`), ou `null`. */
  perguntaAberta: Pergunta | null
  /** O `em` da última mensagem do Jean que a fila consumiu (`texto` com `ator: 'jean'`). */
  ultimaMensagemEm: string | null
  /** O `em` do último evento do jsonl. */
  ultimoEventoEm: string | null
  /** Quantas permissões o Jean mandou lembrar nesta conversa (`permissoes.json`). */
  lembradas: number
  /** Quantos eventos o jsonl tem (o `seq` seguinte): a tela sabe se o histórico que leu está inteiro. */
  eventos: number
}

/** A VPN do projeto (servidor/rede.ts). `snx-rs` é a da DKT, pelo vpn.sh da ponte. */
export type TipoVpn = 'nenhuma' | 'openvpn3' | 'snx-rs'
/**
 * A ficha de VPN do projeto (tela Rede). `ligarNaAtividade` (13/12, decisão do Jean, por projeto): a VPN sobe quando uma atividade abre e
 * fica de pé até ela acabar, e o vigia da ponte a religa se cair (ponte/ambiente.mjs, `vpnNaAberturaDaAtividade`). Desligada, a atividade
 * liga a VPN só quando uma ferramenta precisa, e também a segura até o fim.
 */
export type ConfigRede = { tipo: TipoVpn; perfil: string | null; alvos: string[]; ligarNaAtividade: boolean }
export type EstadoRede = ConfigRede & { perfis: string[]; snxDisponivel: boolean; atualizadaEm: string | null }
/**
 * O botão VPN da atividade (31/10): `ligada` é o túnel de pé agora; `nossa`, que foi a web que subiu (e então ela cai sozinha
 * em `caiEm`, 10 min depois da última ação: consulta, tráfego no túnel ou o Jean na tela); `erro`, a última subida que falhou
 * (a bolinha fica vermelha até dar certo ou desligar); `desligadaPorInatividadeEm`, a hora em que a regra a derrubou, para a
 * tela dizer "caiu por falta de uso" em vez de "desligada à mão" (some quando alguém liga ou desliga).
 */
export type EstadoDaVpn = {
  tipo: TipoVpn
  nome: string | null
  ligada: boolean
  nossa: boolean
  caiEm: string | null
  erro: string | null
  desligadaPorInatividadeEm: string | null
  /** 13/12: o projeto liga a VPN quando a atividade abre (`ConfigRede.ligarNaAtividade`). */
  ligaNaAbertura: boolean
  /**
   * 13/12: o Jean a desligou à mão, confirmando, com atividade viva (`atividades`, só as que seguem vivas). Enquanto houver, nada da
   * plataforma a religa sozinho; some quando ele religa ou quando essas atividades acabam.
   */
  desligadaAMao: { quando: string | null; atividades: string[] } | null
}
/** Uma linha do que aconteceu no teste: `ok` null é só informação. */
export type EtapaTeste = { texto: string; ok: boolean | null }
export type ResultadoRede = { ok: boolean; etapas: EtapaTeste[]; ms: number }

/** O banco de um ambiente, montado das variáveis <prefixo>DB_* (servidor/banco.ts). Sem a senha. */
export type TipoBanco = 'mariadb' | 'sqlserver' | 'postgres'
export type ConjuntoBanco = {
  prefixo: string
  ambiente: AmbienteVar
  host: string | null
  porta: string | null
  base: string | null
  usuario: string | null
  temSenha: boolean
  tipo: TipoBanco | null
  /** O console e o chat podem escrever neste banco (servidor/banco.ts#aceitaEscrita). */
  escrita: boolean
  /** Segundo banco de DEV ou HML: a escrita dele se liga e desliga na Configuração. */
  escritaConfiguravel: boolean
  /** Campos que faltam para testar. */
  falta: string[]
}
export type EstadoBanco = { conjuntos: ConjuntoBanco[]; vpn: TipoVpn; tiposDisponiveis: TipoBanco[] }
export type ResultadoBanco = { ok: boolean; etapas: EtapaTeste[]; versao: string | null; tabelas: number | null; ms: number }

/**
 * A ficha de QA do projeto (servidor/qa.ts): o `navegador.json` que a ponte lê para `testar_na_tela` e `chamar_api`,
 * com os campos novos do G.29 (§5 item 1). `hosts`, `logins` e cada passo seguem o esquema da ponte (mikoshi,
 * src/main/navegador.ts) à letra.
 */
/** Um passo de tela do login, como `validarPassos` da ponte o aceita (`{{usuario}}`, `{{senha}}` e `{{url}}` só aqui). */
export type PassoDeTelaQa = { acao: string; url?: string; alvo?: string; texto?: string; tecla?: string; ms?: number; nome?: string; exato?: boolean }
export type LoginQa = {
  nome: string
  descricao?: string
  /** A tela de login. Ausente: o valor da variável `url` (ou `NAVEGADOR_<NOME>_URL`) do segredos.env. */
  url?: string
  /** NOMES de variáveis do segredos.env, nunca valores. Ausente: `NAVEGADOR_<NOME>_URL|USUARIO|SENHA`. */
  segredos?: { url?: string; usuario?: string; senha?: string }
  passos: PassoDeTelaQa[]
  entrouQuando: { texto?: string; urlContem?: string }
  hosts?: string[]
}
/**
 * Um roteiro de tela do projeto (mikoshi, navegador.ts `RoteiroDeTela`; FLUXO-V3 F7/PENDENCIAS-V3 1.21): os passos de `testar_na_tela` que já se sabe
 * que andam ("criar OS pela tela"). A ponte os entrega à QA; a tela de Configuração ainda não os edita — o servidor os lê e os guarda.
 */
export type RoteiroDeTelaQa = { nome: string; para: string; passos: PassoDeTelaQa[]; nota?: string }
export type FichaQa = {
  /** Hosts de tela e de API (uma lista só: a ponte usa a mesma para as duas provas). */
  hosts: string[]
  logins: LoginQa[]
  /** Roteiros de tela (passthrough: sem UI própria). Ausente na ficha sem roteiros. */
  roteiros?: RoteiroDeTelaQa[]
  /** O nome de um ambiente do ambientes.json (ex.: teste05). */
  ambienteDeTeste?: string
  podeCriarDados?: boolean
  /** Comandos ou rotas, texto livre, um por linha. */
  dadosDeTeste?: { criar: string[]; limpar: string[] }
  observacoes?: string
}
export type EstadoQa = {
  caminho: string
  existe: boolean
  modificadoEm: number | null
  /** `null` sem arquivo, ou com arquivo que não abre (`erro` diz). */
  ficha: FichaQa | null
  erro: string | null
  /** Os nomes dos ambientes do ambientes.json do projeto, para escolher o de teste. */
  ambientes: string[]
  /** Os NOMES das variáveis do segredos.env, para escolher usuário e senha do login. */
  variaveis: string[]
}

// ---- O terminal da web (31/10): shells na VPS, em abas (servidor/terminal.ts).

/** Uma aba do terminal: um shell no servidor. `codigo` é o de saída do shell quando `vivo` é falso. */
export type ResumoDoTerminal = { id: string; titulo: string; criadoEm: string; colunas: number; linhas: number; vivo: boolean; codigo: number | null }

/**
 * 31/10: uma aba do chat principal. `principal` é a primeira; `principal-<id>` as que o "+" abre. Cada uma é uma sessão do Claude
 * Code. `titulo` é o que o Jean deu ou o começo da primeira mensagem; `null` enquanto o chat está vazio.
 */
export type ChatPrincipal = { chave: string; titulo: string | null; criadoEm: string | null; esperaVoce: boolean; /** Fechado: fora das abas, mas na lista de chats (reabre). */ fechado?: boolean; fechadoEm?: string | null; /** O título foi dado pelo Jean (renomear), não o da primeira mensagem. */ renomeado?: boolean }

// ---- A gaveta Banco (31/10, fase 1): o console SQL de leitura (servidor/console-banco.ts).

/** Um ambiente de banco do projeto na gaveta: `pronto` diz se dá para consultar; senão, `motivo`. Sem senha, sempre. */
/** `escrita`: o console aceita INSERT/UPDATE/DELETE neste ambiente (DEV_ e HML_, e o segundo banco deles em que o dono ligou). */
export type AmbienteDoConsole = { prefixo: string; ambiente: AmbienteVar; tipo: TipoBanco | null; host: string | null; base: string | null; usuario: string | null; pronto: boolean; motivo: string | null; escrita: boolean }
export type ColunaDoEsquema = { nome: string; tipo: string; nula: boolean; chave: string | null }
export type TabelaDoEsquema = { nome: string; tipo: 'tabela' | 'visao'; colunas: ColunaDoEsquema[] }
/** O resultado de uma consulta: `cortado` quando passou de `max` linhas; `celulasCortadas`, os textos longos que chegaram cortados. */
export type ResultadoDoConsole = { colunas: string[]; linhas: (string | null)[][]; cortado: boolean; max: number; celulasCortadas: number; ms: number; alvo: string; rede: string[]; escrita?: EscritaDoConsole }
/** Uma escrita do console: a prévia (rodou e desfez) ou a gravada; `afetadas` null quando o banco não disse. */
export type EscritaDoConsole = { modo: 'previa' | 'gravada'; afetadas: number | null; tabela: string | null; semWhere: boolean }
/** O lote de escritas numa transação só (`POST …/console-banco/lote`): um `comandos` por instrução, na ordem. */
export type ResultadoDoLote = { modo: 'previa' | 'gravado'; lote: string; confere: boolean; comandos: { afetadas: number | null; linhasEsperadas: number; tabela: string | null }[]; ms: number; alvo: string; rede: string[] }

// ---- As tasks do Azure DevOps (21/11/2026): o Azure é só leitura; a web guarda a configuração e a última sincronização.

/** O que o dono marcou para acompanhar: o nome do projeto NO AZURE, os itens (pais) e, se quiser, só os cards de uma pessoa. */
export type ConfigDeTasksDoAzure = { projeto: string; itens: number[]; responsavel: string | null }
export type UltimaSincronizacaoDeTasks = { em: string; ok: boolean; cards?: number; criadas?: string[]; atualizadas?: string[]; mensagem?: string }
export type EstadoDeTasksDoAzure = {
  conectado: boolean
  organizacao: string | null
  config: ConfigDeTasksDoAzure | null
  /** A ponte desta máquina já tem o `tasks.mjs`. */
  moduloDasTasks: boolean
  ultima: UltimaSincronizacaoDeTasks | null
}

// ---- As tasks do projeto na tela (21/11/2026). O contrato de arquivo é da ponte (`tasks.mjs`); a web só lê e pede a gravação.

export type StatusDaTask = 'nova' | 'aberta' | 'executando' | 'espera-voce' | 'pendencia' | 'bloqueada' | 'erro' | 'cancelada' | 'finalizada'
export type TaskDaTela = {
  id: string
  apelido: string
  titulo: string
  /** O status que a tela mostra: o gravado, ou o que a última atividade ligada diz quando ela corre ou concluiu. */
  status: StatusDaTask
  /** O status gravado no registro. */
  gravado: Exclude<StatusDaTask, 'executando'>
  pai: string | null
  origem: { tipo: string; ref?: string; nota?: string }
  azure: { id: number; estado?: string; titulo?: string; pai?: number } | null
  spec: { em: string; por: string; tipo: string; porte: string; criterios: number } | null
  /** 22/11: em quais repositórios a task mexe, pelo tipo: os da atividade ligada, o "Dentro" da SPEC ou, sem eles, o título. Ausente em servidor antigo. */
  etiquetas?: EtiquetaDeRepositorio[]
  perguntas: string[]
  /**
   * 21/11: as mesmas perguntas da PO, com ids `q1..qn` e, quando a ponte gravou `perguntasComOpcoes`, as opções e a recomendada de cada
   * uma. Sempre do tamanho de `perguntas`; sem opções gravadas (ou com o campo torto) cada uma vem com `opcoes: []`.
   */
  perguntasDaPo: PerguntaDaSpec[]
  /** 21/11: o que a PO das tasks (segundo plano) já fez nesta task; `null` sem rastro dela (ou rastro torto). `proposta` só quando ela propôs dividir. */
  po: { tentativas: number; resultado: string; proposta: { titulo: string }[] } | null
  motivo: string | null
  criadaEm: string
  mudouEm: string
  /** Os slugs ligados, na ordem. */
  atividades: string[]
  /** O resumo da ÚLTIMA atividade ligada (o mesmo que as fichas usam), quando a pasta existe. */
  atividade: Resumo | null
  temRetratoDoAzure: boolean
  /**
   * 28/11: quantas atividades CITAM esta task no texto (a ponte as acha e grava em `.citacoes.json`), mesmo sem estarem ligadas a ela em
   * `atividades`. Só a contagem, para a lista não inflar. Ausente em servidor antigo.
   */
  citacoes?: { total: number; concluidas: number }
}
/** Uma atividade que cita a task no texto. `estado` é o do `atividade.json`; as datas vêm `null` quando a ponte não as achou. */
export type CitacaoDeAtividade = { slug: string; titulo: string; estado: string; viva: boolean; criadaEm: string | null; fechadaEm: string | null }
export type EventoDaTask = { em: string; tipo: string; por?: string; texto?: string; de?: string; para?: string; motivo?: string; slug?: string }
export type DetalheDaTask = TaskDaTela & {
  pedido: string | null
  specMd: string | null
  retratoDoAzure: string | null
  eventos: EventoDaTask[]
  /** 28/11: as atividades que citam a task, da mais nova para a mais antiga (no máximo 50). Vazia sem o arquivo da ponte. */
  citadaPor?: CitacaoDeAtividade[]
}
export type TasksDoProjeto = {
  apelido: string
  /** A ponte desta máquina tem o comando das tasks: sem ele a tela só lê. */
  moduloDasTasks: boolean
  tasks: TaskDaTela[]
  /** As atividades do projeto que nenhuma task cita (antes da adoção, são todas): a tela continua mostrando-as. */
  semTask: string[]
  /**
   * A PO das tasks: `ligada` = o arquivo da ponte existe; `rodando` = o id da task que ela escreve agora, só quando é deste projeto;
   * `pausa` = a fila parou sozinha porque a API recusou a sessão (login, limite do plano), com o motivo e até quando. Ausente sem pausa.
   */
  po: { ligada: boolean; rodando: string | null; pausa?: { ate: string; motivo: string } }
  /** Os itens do Azure acompanhados e a última leitura; `null` sem configuração. Sem a organização (a rota de leitura não pede chave). */
  azure: { itens: number[]; ultima: { em: string; ok: boolean; mensagem?: string } | null } | null
}
