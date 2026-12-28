// O servidor HTTP: API de leitura, SSE por atividade, as duas escritas (a
// resposta do Jean à Arquiteta e a abertura de uma atividade nova) e o front
// estático.
//
// Sem framework: `node:http` cobre tudo sem dependência nenhuma na VPS. Escuta
// só em loopback (config.host); a escrita ainda exige a chave de um navegador
// liberado (servidor/chaves.ts), JSON e mesma origem,
// para nenhuma outra página aberta no navegador do Jean conseguir postar aqui.

import { createReadStream, existsSync, statSync, watch } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, relative, resolve } from 'node:path'
import { detalhe, lerAtividade, listar, localizar, marcaDosAgentes, perguntasAbertas, profundidadeDaCadeia, type ReterCartao } from './atividades.ts'
import { type Config, pastaDaRegua, pastaDasReferencias } from './config.ts'
import { lerDocumentoDaRodada, lerRegua, listarReferencias, listarRegua } from './teste.ts'
import { listarDocumentos, lerDocumento } from './documentos.ts'
import { eventosDaAtividade, fonteDoHistorico, lerHistorico, parsearLinha, Segmentador } from './historico.ts'
import { alertaDeCadeia, montarTraco } from '../compartilhado/traco.ts'
import { CABECALHO, chaveValida } from './chaves.ts'
import { lerConfiguracao } from './configuracao.ts'
import { lerVariaveis, salvarVariavel } from './variaveis.ts'
import { lerDecisoes, salvarDecisao } from './decisoes.ts'
import { lerQa, salvarQa } from './qa.ts'
import { azureDeVerdade, type ClienteAzure, type ClienteDeItensDoAzure, itensDoAzureDeVerdade } from './azure.ts'
import { estadoDeTasksDoAzure, lerCardAgora, lerConfigDeTasksDoAzure, type RodarTasks, salvarConfigDeTasksDoAzure, sincronizarTasksDoAzure, tasksDaPonte } from './tasks-do-azure.ts'
import { comentarNaTask, criarTask, detalheDaTask, entregarTask, iniciarTask, lerTasksDoProjeto, mudarStatusDaTask, registrarAtividadeComoTask, responderAPo } from './tasks.ts'
import { poDaPonte, type RodarPo, tiqueDaPo } from './po-das-tasks.ts'
import { bancoDeVerdade, estadoBanco, type ExecutorBanco, testarBanco } from './banco.ts'
import { ambientesDoConsole, configurarEscritaDoBanco, CONFERENCIA_VPN_MS, VPN_OCIOSA_MS, conferirVpns, consultaDeVerdade, consultarNoConsole, desligarVpn, esquemaDoConsole, estadoDaVpn, type ExecutorConsulta, type ExecutorLote, gravarLoteNoConsole, ligarVpn, loteDeVerdade, usoDaTela } from './console-banco.ts'
import { aposTrocarBase, salvarRegrasRepositorio } from './protecao.ts'
import { criarPortaria, type Portaria, veioPelaCloudflare } from './portaria.ts'
import { estadoRede, type ExecutorRede, executorDeVerdade, salvarRede, testarRede } from './rede.ts'
import { type Clientes, clientesDeVerdade, estadoIntegracoes, projetosDoServico, salvarIntegracao } from './integracoes.ts'
import { type ClienteGitHub, githubDeVerdade } from './github.ts'
import { branchesDoRepositorio, clonar, criarProjeto, listarRepositorios, salvarBranchBase, salvarGit } from './gitprojeto.ts'
import { despachar, estadoOnboarding, lancarOnboarding, limparFila, removerDaFila } from './onboarding.ts'
import { lerProjetos } from './projetos.ts'
import { checarPorProjeto, lancarPorProjeto, recusaDoExecutor } from './executor.ts'
import { abrirAtividade, assumirRegistrada, lancarTmux, type Lancar, resumirProjetos } from './projetos.ts'
import { checarSessaoTmux, type ChecarSessao, responder, responderNoProjeto } from './respostas.ts'
import { seguir } from './seguidor.ts'
import { cancelarRegistrada } from './cancelamento.ts'
import { mandarRecado, pedirCancelamento } from './recado.ts'
import { derrubarPreviewDaAtividade, ROTA_PREVIEW, rotaPreview } from './preview.ts'
import { type CriadorDePty, criadorDePtyDeVerdade, LIMITE_ENTRADA, pastaDosTerminais, recusaDoTerminal, Terminais } from './terminal.ts'
import { criarChatPrincipal, excluirChatPrincipal, fecharChatPrincipal, listarChatsPrincipais, reabrirChatPrincipal, renomearChatPrincipal } from './conversa.ts'
import { acompanhamentoAberto, acompanharAtividades, avisarPorPush, cartaoRetido, ligarAcompanhamento } from './acompanhamento.ts'
import { assinar as assinarPush, cancelar as cancelarPush, chavesVapid, enviarAviso } from './push.ts'
import { atualizarUsoDoPlano, lerUsoDoPlano } from './usoDoPlano.ts'
import { atualizarDiarios } from './diario.ts'
import { redatorDaPonte } from './redator.ts'
import { enviarMensagem, estadoDaConversa, type ExecutorSystemd, guardarAnexo, lerAnexo, LIMITE_ANEXO, historicoDaConversa, nascerConversaDaAtividade, novaConversa, pararConversa, responderNaConversa, seguirConversa, systemctlPadrao, trocarModelo, varrerConversasDeAtividades } from './conversa.ts'

const VERSAO = '0.1.0'

function json(res: ServerResponse, status: number, corpo: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(corpo))
}

const naoEncontrado = (res: ServerResponse, o = 'não encontrado') => json(res, 404, { erro: o })

function inteiro(v: string | null, padrao: number): number {
  const n = v === null ? NaN : Number(v)
  return Number.isInteger(n) && n >= 0 ? n : padrao
}

// ------------------------------------------------------------------ SSE

/** Diz se o pedido traz a chave de um navegador liberado (servidor/chaves.ts). */
export type Autorizar = (req: IncomingMessage) => boolean

export type OpcoesSse = {
  /** 12/11: a regra que segura o cartão novo na tela até o chat responder (o teste passa a sua). Sem ela: a da VPS, ou nenhuma. */
  reterCartao?: ReterCartao
  /** 31/10: quem confere o login do Cloudflare Access nos pedidos que vêm da internet (o teste passa uma falsa). */
  portaria?: Portaria
  intervaloMs?: number
  pingMs?: number
  checarSessao?: ChecarSessao
  lancar?: Lancar
  autorizar?: Autorizar
  github?: ClienteGitHub
  azure?: ClienteAzure
  /** 21/11: o Azure DevOps lido como work items (só leitura), injetável para os testes. */
  itensDoAzure?: ClienteDeItensDoAzure
  /** 21/11: o comando das tasks da ponte (`tasks.mjs`); `null` = a ponte não o tem. O teste passa um falso. */
  rodarTasks?: (raiz: string) => RodarTasks | null
  /** 21/11: a cada quanto as tasks do Azure são sincronizadas (card novo no board aparece sozinho); 0 desliga (testes). */
  tasksAzureMs?: number
  /** 21/11: o script da PO das tasks (`po-das-tasks.mjs`); `null` = a ponte não o tem. O teste passa um falso. */
  rodarPo?: (raiz: string) => RodarPo | null
  /** 21/11: a cada quanto o tique dispara a fila da PO (só se `po-das-tasks.ligada` existe); 0 desliga (testes). */
  poDasTasksMs?: number
  /** Vercel e Railway, injetáveis para os testes. */
  servicos?: Clientes
  /** A VPN e o banco de verdade; os testes trocam por falsos. */
  rede?: ExecutorRede
  banco?: ExecutorBanco
  /** A cada quanto o despacho da fila do onboarding roda; 0 desliga (testes). */
  despachoMs?: number
  /**
   * E2: o `systemctl --user` da Conversa de projeto. Ausente: o de verdade onde há systemd (a VPS), nenhum fora dela;
   * `null` explícito = nenhum (o que precisa subir a unidade responde 503).
   */
  systemd?: ExecutorSystemd | null
  /** A cada quanto o SSE da conversa pergunta `is-active` ao systemd. */
  vivaMs?: number
  /** §11 R4: a cada quanto parar as conversas de atividades já fechadas; 0 desliga (testes). */
  varreduraMs?: number
  /** 03/11: a cada quanto rodar o script da ponte que lê o uso do plano; 0 desliga (testes). */
  usoDoPlanoMs?: number
  /** 02/11: a cada quanto o acompanhamento lê as atividades e avisa a conversa delas; 0 desliga (testes). */
  acompanhamentoMs?: number
  /** 06/11: a cada quanto o diário de cada atividade (`diario.jsonl`) recebe os fatos novos; 0 desliga (testes). */
  diarioMs?: number
  /** 31/10: quem abre os shells do terminal. Ausente: o ajudante de PTY de verdade onde há (a VPS); `null` explícito = nenhum (503). */
  terminal?: CriadorDePty | null
  /** O que cada terminal guarda de saída para quem reconecta (o teste o encolhe). */
  terminalBuffer?: number
  /** 31/10: quem roda as consultas da gaveta Banco (o teste passa um falso) e quanto a VPN que ela subiu fica de pé ociosa. */
  consultaBanco?: ExecutorConsulta
  vpnOciosaMs?: number
  /** O lote de escritas do console (o teste não tem banco). */
  loteBanco?: ExecutorLote
  /** 20/11: de quanto em quanto tempo o servidor confere o tráfego e o prazo ocioso das VPNs da web; 0 desliga (testes). */
  vpnConferenciaMs?: number
}

/**
 * E2: o fluxo da Conversa de projeto. Manda, nesta ordem: o `estado` (o mesmo JSON do GET), os eventos do `cp-<a>.jsonl` a
 * partir de `desde`, e depois cada evento novo e cada `estado` que mudou; `reiniciar` quando o jsonl recomeça ("nova
 * conversa" o move, e o processo novo começa outro do zero). Sem Segmentador: não há evento `atividade` aqui.
 */
async function fluxoDaConversa(cfg: Config, req: IncomingMessage, res: ServerResponse, chave: string, desde: number, op: OpcoesSse, systemd: ExecutorSystemd | null) {
  const inicial = await estadoDaConversa(cfg.raiz, chave, systemd)
  if (!inicial) return naoEncontrado(res, 'conversa não encontrada')
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no'
  })
  res.write('retry: 2000\n\n')
  const enviar = (evento: string, dados: unknown, id?: number) => {
    if (res.writableEnded) return
    res.write(`${id !== undefined ? `id: ${id}\n` : ''}event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`)
  }
  enviar('estado', inicial)
  const parar = seguirConversa({
    raiz: cfg.raiz,
    chave,
    desde,
    executor: systemd,
    estadoInicial: inicial,
    intervaloMs: op.intervaloMs,
    vivaMs: op.vivaMs,
    aoEstado: (estado) => enviar('estado', estado),
    aoEvento: (ev) => enviar('evento', ev, ev.seq),
    aoReiniciar: () => enviar('reiniciar', { motivo: 'arquivo-recomecou' })
  })
  const ping = setInterval(() => !res.writableEnded && res.write(': ping\n\n'), op.pingMs ?? 15000)
  const fechar = () => {
    clearInterval(ping)
    parar()
  }
  req.on('close', fechar)
  res.on('close', fechar)
}

/**
 * Um fluxo por atividade. Manda, nesta ordem: o estado atual (`atividade`), os
 * eventos do histórico a partir de `desde`, e depois cada evento novo quando a
 * ponte escreve. Também avisa quando o `atividade.json` ou a pergunta mudam, e
 * manda `reiniciar` quando o arquivo recomeça ou a pasta migra para o backlog
 * — nesses dois casos o `seq` antigo perde o sentido e a tela relê do zero.
 */
function fluxoDaAtividade(cfg: Config, req: IncomingMessage, res: ServerResponse, slug: string, desdePedido: number, op: OpcoesSse) {
  const inicial = detalhe(cfg.raiz, slug, op.reterCartao)
  if (!inicial) return naoEncontrado(res)

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no'
  })
  res.write('retry: 2000\n\n')

  const enviar = (evento: string, dados: unknown, id?: number) => {
    if (res.writableEnded) return
    res.write(`${id !== undefined ? `id: ${id}\n` : ''}event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`)
  }

  let desde = desdePedido
  let local = inicial.resumo.local
  // G.29: a marca inclui os mtimes de qa.json, triagem.json e pendencias.json — a QA grava o veredito e a Arquiteta
  // responde a triagem sem tocar no atividade.json, e a tela precisa saber na hora.
  const marcaDe = (d: { modificadoEm: number; pergunta: { id: string } | null }) => {
    const pasta = localizar(cfg.raiz, slug)?.pasta
    return `${d.modificadoEm}|${d.pergunta?.id ?? ''}|${pasta ? marcaDosAgentes(pasta) : ''}`
  }
  let marca = marcaDe(inicial)
  enviar('atividade', inicial)

  let pararSeguidor: (() => void) | null = null
  function seguirFonte() {
    pararSeguidor?.()
    const fonte = fonteDoHistorico(cfg.raiz, slug)
    if (!fonte) return
    let seg = new Segmentador()
    pararSeguidor = seguir({
      arquivo: fonte.arquivo,
      intervaloMs: op.intervaloMs,
      aoLinha(linha, seq) {
        const ev = parsearLinha(linha, seq)
        if (!ev) return
        for (const x of seg.empurrar(ev)) if (x.slug === slug && x.ev.seq >= desde) enviar('evento', x.ev, x.ev.seq)
      },
      aoReiniciar() {
        seg = new Segmentador()
        desde = 0
        enviar('reiniciar', { motivo: 'arquivo-recomecou' })
      }
    })
  }
  seguirFonte()

  // O `atividade.json` e a pergunta não estão no JSONL com a forma que a tela
  // precisa: conferir a cada tique é barato (dois `stat` e um JSON pequeno).
  const tique = setInterval(() => {
    const d = detalhe(cfg.raiz, slug, op.reterCartao)
    if (!d) return
    if (d.resumo.local !== local) {
      local = d.resumo.local
      desde = 0
      enviar('reiniciar', { motivo: 'migrou-para-o-backlog' })
      enviar('atividade', d)
      seguirFonte()
      return
    }
    const nova = marcaDe(d)
    if (nova !== marca) {
      marca = nova
      enviar('atividade', d)
    }
  }, op.intervaloMs ?? 1000)
  const ping = setInterval(() => !res.writableEnded && res.write(': ping\n\n'), op.pingMs ?? 15000)

  const fechar = () => {
    clearInterval(tique)
    clearInterval(ping)
    pararSeguidor?.()
  }
  req.on('close', fechar)
  res.on('close', fechar)
}

// ------------------------------------------------------------------ estático

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon'
}

function estatico(cfg: Config, caminho: string, res: ServerResponse): boolean {
  if (!cfg.pastaWeb) return false
  const raiz = resolve(cfg.pastaWeb)
  let alvo = resolve(raiz, '.' + decodeURIComponent(caminho))
  if (relative(raiz, alvo).startsWith('..')) return false
  const st = existsSync(alvo) ? statSync(alvo) : null
  if (!st || !st.isFile()) alvo = join(raiz, 'index.html') // rota do front: o React decide
  res.writeHead(200, {
    'content-type': MIME[extname(alvo)] ?? 'application/octet-stream',
    'cache-control': alvo.includes(`${join(raiz, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
  })
  createReadStream(alvo).pipe(res)
  return true
}

// ------------------------------------------------------------------ rotas

const ROTA_ATIVIDADE = /^\/api\/atividades\/([a-z0-9][a-z0-9-]{0,159})(?:\/(documentos|historico|eventos|traco)(?:\/(.+))?)?$/
const ROTA_RESPONDER = /^\/api\/atividades\/([a-z0-9][a-z0-9-]{0,159})\/responder$/
/** A régua de uma referência, e um documento de uma rodada dela (MEDICAO.md, JUIZ.md): `/api/regua/<ref>[/rodada-N/<doc>]`. */
const ROTA_REGUA = /^\/api\/regua\/([A-Za-z0-9][A-Za-z0-9._-]{0,79})(?:\/rodada-(\d{1,4})\/([A-Za-z.]{1,20}))?$/
const ROTA_ASSUMIR = /^\/api\/atividades\/([a-z0-9][a-z0-9-]{0,159})\/assumir$/
const ROTA_CANCELAR =/^\/api\/atividades\/([a-z0-9][a-z0-9-]{0,159})\/cancelar$/
/** O recado a uma atividade em andamento e o pedido de cancelamento dela (servidor/recado.ts). */
const ROTA_RECADO = /^\/api\/atividades\/([a-z0-9][a-z0-9-]{0,159})\/(recado|pedir-cancelamento)$/
const ROTA_DERRUBAR_PREVIEW = /^\/api\/atividades\/([a-z0-9][a-z0-9-]{0,159})\/preview\/derrubar$/
const ROTA_ABRIR = /^\/api\/projetos\/([a-z0-9][a-z0-9._-]{0,40})\/atividades$/
const ROTA_CONFIGURACAO = /^\/api\/projetos\/([a-z0-9][a-z0-9_-]{0,40})\/configuracao$/
const ROTA_GIT = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/(git|repositorios|onboarding|responder|variaveis|branch-base|integracoes|rede|testar-rede|testar-banco|banco\/escrita|repositorio-regras|decisoes|qa)$/
const ROTA_REDE_BANCO = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/(rede|banco)$/
const ROTA_INTEGRACOES = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/integracoes(?:\/(vercel|railway)\/projetos)?$/
// As tasks do projeto. `tasks` seguido de `/` ou fim: `tasks-azure` (outra rota) nunca casa, porque o hífen não é nenhum dos dois.
const ROTA_TASKS = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/tasks(?:\/([A-Za-z0-9.]{1,20})(?:\/(comentar|status|entregar|iniciar|responder))?)?$/
/** 21/11: as tasks do Azure de um projeto: GET o estado, POST a configuração, POST `/sincronizar` lê o Azure agora. */
const ROTA_TASKS_AZURE = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/tasks-azure(\/sincronizar)?$/
/** 21/12: ler UM card do Azure agora (campos, todos os comentários, imagens e anexos), sem esperar o ciclo de 5 minutos. */
const ROTA_LER_CARD = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/tasks-azure\/cards\/(\d{1,9})\/ler$/
const ROTA_BRANCHES = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/repositorios\/([A-Za-z0-9._-]{1,100})\/branches$/
const ROTA_GH_REPOS = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/github\/repositorios$/
/**
 * E2 e §11: a Conversa (servidor/conversa.ts), pela CHAVE — `principal`, `ca-<slug>` ou um apelido. GET: o estado, o histórico
 * e o SSE; POST: mensagem, responder, parar, nova, modelo. (Até 31/10 era `/api/projetos/<a>/conversa…`.)
 */
/**
 * 31/10: o terminal (servidor/terminal.ts). É acesso ao shell da VPS: TODAS as rotas, de leitura também, pedem a chave do
 * navegador liberado e a mesma origem. `POST /api/terminais` abre; `…/<id>/entrada`, `…/tamanho` e `…/fechar` escrevem;
 * `GET /api/terminais` lista; `GET …/<id>/saida?desde=<byte>` é o fluxo NDJSON.
 */
/** 31/10: a gaveta Banco (servidor/console-banco.ts). Tudo com a chave do navegador: o dado do banco é do cliente. */
const ROTA_CONSOLE_BANCO = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/console-banco(?:\/(esquema|consulta|lote))?$/
/** 31/10: o botão VPN da atividade (estado, ligar, desligar), com a chave do navegador. */
const ROTA_VPN = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/vpn(?:\/(ligar|desligar|uso))?$/
const ROTA_TERMINAIS = /^\/api\/terminais(?:\/(t[0-9a-f]{8})(?:\/(saida|entrada|tamanho|fechar))?)?$/
const ROTA_CONVERSA = /^\/api\/conversas\/([a-z0-9][a-z0-9._-]{0,200})(?:\/(historico|eventos|mensagem|responder|parar|nova|modelo|anexos|fechar|reabrir|renomear|excluir)(?:\/([A-Za-z0-9][A-Za-z0-9._-]{0,139}))?)?$/
/** A mensagem da Conversa vai até 20 mil caracteres, em UTF-8 e escapados. */
const LIMITE_CORPO_MENSAGEM = 128 * 1024
const LIMITE_CORPO = 16 * 1024
/** O pedido de uma atividade nova pode ser um SPEC colado: 20 mil caracteres, em UTF-8 e escapados. */
const LIMITE_CORPO_PEDIDO = 128 * 1024

/** Mesma origem: sem Origin (curl, o próprio servidor) ou Origin igual ao Host do pedido. */
function mesmaOrigem(req: IncomingMessage): boolean {
  const origem = req.headers.origin
  if (!origem) return true
  try {
    const host = new URL(origem).host
    // Pela Cloudflare (31/10), o host público pode chegar em X-Forwarded-Host se o túnel trocar o Host.
    return host === req.headers.host || (veioPelaCloudflare(req) && host === req.headers['x-forwarded-host'])
  } catch {
    return false
  }
}

function lerCorpo(req: IncomingMessage, limite = LIMITE_CORPO): Promise<unknown> {
  return new Promise((ok, falha) => {
    let tamanho = 0
    const partes: Buffer[] = []
    req.on('data', (p: Buffer) => {
      tamanho += p.length
      if (tamanho > limite) {
        falha(new Error('grande demais'))
        req.destroy()
        return
      }
      partes.push(p)
    })
    req.on('end', () => {
      try {
        ok(JSON.parse(Buffer.concat(partes).toString('utf8')))
      } catch {
        falha(new Error('json inválido'))
      }
    })
    req.on('error', falha)
  })
}

const SEM_CHAVE =
  'Este navegador ainda não está liberado para escrever. Use "Liberar escrita", no canto da tela, e rode o comando que ela mostra no seu terminal.'

/** As escritas passam pela mesma porta: chave do navegador, mesma origem, JSON e tamanho. `null` quando já respondeu a recusa. */
async function corpoDeEscrita(req: IncomingMessage, res: ServerResponse, autorizar: Autorizar, limite?: number): Promise<{ corpo: unknown } | null> {
  // Toda escrita recusada vai ao log: em 2026-10-19, um pedido e um ok da SPEC
  // "sumiram" — a tela não chegou à VPS ou foi recusada, e o log não dizia qual.
  const recusar = (status: number, erro: string, mensagem: string) => {
    console.log(`[mikoshi-web] escrita recusada (${erro}): ${req.method} ${req.url} · origem ${req.headers.origin ?? '-'} · host ${req.headers.host ?? '-'}`)
    return json(res, status, { erro, mensagem }), null
  }
  if (!autorizar(req)) return recusar(401, 'sem-chave', SEM_CHAVE)
  if (!mesmaOrigem(req)) return recusar(403, 'origem-recusada', 'Pedido de outra origem.')
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return recusar(415, 'tipo-recusado', 'O corpo precisa ser JSON.')
  try {
    return { corpo: await lerCorpo(req, limite) }
  } catch {
    return recusar(400, 'corpo-invalido', 'Corpo inválido.')
  }
}

/** O corpo cru de um envio (o anexo): a mesma porta das escritas, mas o corpo é o arquivo, não JSON. */
async function corpoCruDeEscrita(req: IncomingMessage, res: ServerResponse, autorizar: Autorizar, limite: number): Promise<{ dados: Buffer; tipo: string } | null> {
  const recusar = (status: number, erro: string, mensagem: string) => {
    console.log(`[mikoshi-web] escrita recusada (${erro}): ${req.method} ${req.url} · origem ${req.headers.origin ?? '-'} · host ${req.headers.host ?? '-'}`)
    return json(res, status, { erro, mensagem }), null
  }
  if (!autorizar(req)) return recusar(401, 'sem-chave', SEM_CHAVE)
  if (!mesmaOrigem(req)) return recusar(403, 'origem-recusada', 'Pedido de outra origem.')
  const tipo = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()
  if (!tipo) return recusar(415, 'tipo-recusado', 'O envio precisa dizer o tipo do arquivo.')
  const declarado = Number(req.headers['content-length'] ?? 0)
  if (declarado > limite) return recusar(413, 'anexo-grande', `O anexo vai até ${limite / 1024 / 1024} MB.`)
  try {
    const dados = await new Promise<Buffer>((ok, falha) => {
      let tamanho = 0
      const partes: Buffer[] = []
      req.on('data', (p: Buffer) => {
        tamanho += p.length
        if (tamanho > limite) {
          falha(new Error('grande demais'))
          req.destroy()
          return
        }
        partes.push(p)
      })
      req.on('end', () => ok(Buffer.concat(partes)))
      req.on('error', falha)
    })
    return { dados, tipo }
  } catch {
    return recusar(413, 'anexo-grande', `O anexo vai até ${limite / 1024 / 1024} MB.`)
  }
}

/**
 * Depois de abrir uma atividade (pelo botão da Nova atividade ou pela entrega de uma task): a conversa dela nasce junto e o
 * acompanhamento se liga. Um lugar só, para as duas portas fazerem exatamente a mesma coisa.
 */
async function nascerConversaEAcompanhar(raiz: string, apelido: string, slug: string, pedido: string, systemd: ExecutorSystemd | null): Promise<{ chave: string; subiu: boolean } | null> {
  const n = await nascerConversaDaAtividade(raiz, slug, pedido, systemd)
  if (!n.ok) return null
  // 02/11: a conversa acompanha a atividade dela a partir do nascimento (servidor/acompanhamento.ts).
  ligarAcompanhamento(raiz, slug)
  console.log(`[mikoshi-web] ${apelido}: a conversa da atividade ${slug} nasceu (sobe com o primeiro aviso)`)
  return { chave: n.chave, subiu: n.subiu }
}

async function rotaAbrir(cfg: Config, req: IncomingMessage, res: ServerResponse, apelido: string, checar: ChecarSessao, lancar: Lancar, autorizar: Autorizar, systemd: ExecutorSystemd | null) {
  const c = await corpoDeEscrita(req, res, autorizar, LIMITE_CORPO_PEDIDO)
  if (!c) return
  const r = await abrirAtividade(cfg.raiz, apelido, c.corpo, checar, lancar, { referencias: pastaDasReferencias(cfg) })
  if (!r.ok) return json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })
  const corpo = c.corpo && typeof c.corpo === 'object' ? (c.corpo as Record<string, unknown>) : {}
  const teste = corpo.teste ? ' (rodada de teste)' : ''
  console.log(`[mikoshi-web] ${apelido}: ${r.onboarding ? "pedido na fila; onboarding entregue à Arquiteta" : `atividade nova entregue à Arquiteta${teste}`}`)
  // §11 R4: a conversa da atividade nasce com ela — não numa rodada de teste (a medida não leva uma sessão a mais).
  // 05/12 (decisão do Jean): nem na atividade aberta pela conversa do Claude Code (`semConversa: true`, que só a ferramenta
  // `iniciar_atividade` da ponte manda). Lá quem lê o cartão, recomenda e mostra é a própria sessão do Claude: o chat da web seria
  // a segunda avaliação, com custo por atividade. Sem a conversa não há acompanhamento, e o cartão não fica retido para conferência
  // (`cartaoRetido` só segura o de quem tem conversa): ele aparece na hora, na web e na sessão.
  const semConversa = corpo.semConversa === true
  const conversa = r.slug && !corpo.teste && !semConversa && typeof corpo.pedido === 'string' ? await nascerConversaEAcompanhar(cfg.raiz, apelido, r.slug, corpo.pedido, systemd) : null
  if (r.slug && semConversa) console.log(`[mikoshi-web] ${apelido}: ${r.slug} veio da conversa do Claude Code: nasce sem o chat da web`)
  return json(res, 202, { ok: true, em: r.em, onboarding: r.onboarding === true, ...(r.slug ? { slug: r.slug } : {}), ...(r.pista ? { pista: r.pista } : {}), ...(r.pistaPor ? { pistaPor: r.pistaPor } : {}), ...(conversa ? { conversa } : {}) })
}

type ResultadoEscrita = { ok: true; [campo: string]: unknown } | { ok: false; status: number; codigo: string; mensagem: string }

/** Uma escrita da configuração do projeto: a porta das escritas e depois a ação. */
async function rotaConfig(req: IncomingMessage, res: ServerResponse, autorizar: Autorizar, acao: (corpo: unknown) => ResultadoEscrita | Promise<ResultadoEscrita>, sucesso = 200) {
  const c = await corpoDeEscrita(req, res, autorizar)
  if (!c) return
  const r = await acao(c.corpo)
  if (!r.ok) return json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })
  return json(res, sucesso, r)
}

/** Refazer o onboarding agora, ou tirar da fila os pedidos que esperam por ele. */
async function acaoOnboarding(raiz: string, apelido: string, corpo: unknown, checar: ChecarSessao, lancar: Lancar): Promise<ResultadoEscrita> {
  const projeto = lerProjetos(raiz).find((p) => p.apelido === apelido)
  if (!projeto) return { ok: false, status: 404, codigo: 'projeto-inexistente', mensagem: 'Projeto não encontrado.' }
  const acao = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).acao : undefined
  if (acao === 'limpar-fila') {
    limparFila(raiz, apelido)
    return { ok: true }
  }
  if (acao === 'remover-da-fila') {
    // Um pedido só, pela hora em que entrou (21/10: a cópia velha de um pedido ficou na fila e a única saída era limpar tudo).
    const em = (corpo as Record<string, unknown>).em
    if (typeof em !== 'string' || !em) return { ok: false, status: 400, codigo: 'pedido-invalido', mensagem: 'Diga qual pedido tirar da fila.' }
    if (!removerDaFila(raiz, apelido, em)) return { ok: false, status: 409, codigo: 'fora-da-fila', mensagem: 'Este pedido já não está na fila (talvez já tenha subido).' }
    return { ok: true }
  }
  if (acao !== 'refazer') return { ok: false, status: 400, codigo: 'acao-invalida', mensagem: 'Ação desconhecida.' }
  if (!projeto.criadoEm) return { ok: false, status: 409, codigo: 'projeto-antigo', mensagem: 'O onboarding automático vale só para projeto criado pela tela.' }
  const foraDoAr = recusaDoExecutor(raiz, projeto)
  if (foraDoAr) return { ok: false, status: 503, codigo: 'executor-fora-do-ar', mensagem: foraDoAr }
  if (await checar(apelido)) return { ok: false, status: 409, codigo: 'arquiteta-ocupada', mensagem: 'A Arquiteta já está trabalhando neste projeto. Espere ela terminar.' }
  // Com executor o onboarding roda na instância com a chave `arq-`, a mesma da pista `vps` na VPS: com o tmux dela de pé os dois dividiriam a sessão.
  if (projeto.executor && (await checar(apelido, undefined, 'vps'))) return { ok: false, status: 409, codigo: 'pista-vps-ocupada', mensagem: 'Há uma atividade deste projeto rodando na VPS, que usa a mesma sessão do onboarding (que roda na instância). Espere ela terminar.' }
  let refazer = false
  try {
    // "Refazer" só quando já existe .IA para revisar; faltando, é o primeiro onboarding.
    // No teste real, o modo refazer com a .IA vazia fez a Arquiteta estranhar o pedido.
    refazer = !estadoOnboarding(raiz, apelido).falta
    await lancarOnboarding(raiz, projeto, lancar, refazer)
  } catch (err) {
    return { ok: false, status: 500, codigo: 'falha-ao-lancar', mensagem: `Não consegui subir a Arquiteta: ${String((err as Error)?.message ?? err).slice(0, 300)}` }
  }
  console.log(`[mikoshi-web] ${apelido}: onboarding ${refazer ? 'refeito' : 'disparado'} a pedido do Jean`)
  return { ok: true }
}

async function rotaResponder(cfg: Config, req: IncomingMessage, res: ServerResponse, slug: string, checar: ChecarSessao, autorizar: Autorizar, lancar: Lancar) {
  const c = await corpoDeEscrita(req, res, autorizar)
  if (!c) return
  const r = await responder(cfg.raiz, slug, c.corpo, checar, lancar)
  if (!r.ok) return json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })
  const gate = r.gravado.aprovado === undefined ? '' : r.gravado.aprovado ? ' (ok dado)' : ' (devolvido)'
  console.log(`[mikoshi-web] resposta ${r.relancada ? 'entregue relançando a sessão' : 'gravada'} para ${slug}${gate}`)
  return json(res, 202, { ok: true })
}

export function criarServidor(cfg: Config, op: OpcoesSse = {}): Server {
  // Por projeto: com `"executor"` no projetos.json a sessão é conferida e lançada pelos arquivos do executor remoto; sem, o tmux de sempre.
  const checar = checarPorProjeto(cfg.raiz, op.checarSessao ?? checarSessaoTmux)
  const lancar = lancarPorProjeto(cfg.raiz, op.lancar ?? lancarTmux(cfg.raiz))
  const chaveDo = (req: IncomingMessage) => chaveValida(cfg.raiz, req.headers[CABECALHO])
  const autorizar: Autorizar = op.autorizar ?? ((req) => chaveDo(req) !== null)
  const github = op.github ?? githubDeVerdade
  const azure = op.azure ?? azureDeVerdade
  const itensDoAzure = op.itensDoAzure ?? itensDoAzureDeVerdade
  const rodarTasks = op.rodarTasks ?? ((raiz: string) => tasksDaPonte(raiz))
  const rodarPo = op.rodarPo ?? ((raiz: string) => poDaPonte(raiz))
  const servicos = op.servicos ?? clientesDeVerdade
  const rede = op.rede ?? executorDeVerdade(cfg.raiz)
  const banco = op.banco ?? bancoDeVerdade
  // A VPN que a regra derruba por inatividade avisa pelo push que já existe (o mesmo canal dos avisos da atividade).
  const avisarVpn = (apelido: string, quando: string) =>
    enviarAviso(cfg.raiz, { titulo: `${apelido} · VPN desligada`, corpo: `Ficou ${Math.round((op.vpnOciosaMs ?? VPN_OCIOSA_MS) / 60_000)} minutos sem uso, então a VPN foi desligada.`, url: '/', tag: `vpn:${apelido}:${quando}` })
  const opConsole = { consulta: op.consultaBanco ?? consultaDeVerdade, lote: op.loteBanco ?? loteDeVerdade, rede, banco, avisar: avisarVpn, ...(op.vpnOciosaMs !== undefined ? { ociosaMs: op.vpnOciosaMs } : {}) }
  const systemd = op.systemd === undefined ? systemctlPadrao() : op.systemd
  // 12/11 (pedido do Jean): onde o acompanhamento roda (a VPS), a tela segura o cartão novo até o chat responder o aviso dele —
  // o cartão e a recomendação aparecem juntos. Fora dela não há chat para esperar.
  const reter: ReterCartao | undefined = op.reterCartao ?? ((op.acompanhamentoMs ?? 30_000) > 0 && systemd ? (slug, p) => cartaoRetido(cfg.raiz, slug, p) : undefined)
  const opDaTela = { ...op, reterCartao: reter }
  const terminais = new Terminais(op.terminal === undefined ? criadorDePtyDeVerdade() : op.terminal, pastaDosTerminais(cfg.raiz), op.terminalBuffer)
  const portaria = op.portaria ?? criarPortaria(cfg.raiz)
  // 31/10: o que chega pela Cloudflare (a internet) passa pela portaria antes de tudo, até os arquivos da tela; o que chega pelo
  // túnel SSH (127.0.0.1, sem os cabeçalhos da Cloudflare) segue direto, como antes.
  const servidor = createServer((req, res) => {
    if (!veioPelaCloudflare(req)) return atender(req, res)
    portaria(req).then(
      (r) => {
        if (r.ok) return atender(req, res)
        console.log(`[mikoshi-web] pedido pela internet recusado (${r.motivo}): ${req.method} ${req.url} · ${req.headers['cf-connecting-ip'] ?? '-'}`)
        if (!res.headersSent) res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('Acesso negado: entre pelo login da Mikoshi (Cloudflare Access).')
      },
      (err: unknown) => {
        console.error('[mikoshi-web] portaria', err)
        if (!res.headersSent) res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('Acesso negado.')
      }
    )
  })
  function atender(req: IncomingMessage, res: ServerResponse) {
    const falhou = (err: unknown) => {
      if (!res.headersSent) json(res, 500, { erro: 'erro interno' })
      console.error('[mikoshi-web]', err)
    }
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const p = url.pathname
      // O preview da atividade aceita todo método (a API dele escreve na demonstração).
      const pv = ROTA_PREVIEW.exec(p)
      if (pv) return rotaPreview(cfg.raiz, req, res, pv[1] as string, pv[2] ?? '', url.search)
      if (req.method === 'POST') {
        const cb = ROTA_CONSOLE_BANCO.exec(p)
        if (cb && cb[2]) {
          const apelido = cb[1] as string
          return void (async () => {
            // A consulta pode passar de 16 KB (um SQL colado): o teto do corpo é o da mensagem da Conversa.
            const c = await corpoDeEscrita(req, res, autorizar, LIMITE_CORPO_MENSAGEM)
            if (!c) return
            if (cb[2] === 'lote') {
              const l = await gravarLoteNoConsole(cfg.raiz, apelido, c.corpo, opConsole)
              if (!l.ok) {
                console.log(`[mikoshi-web] ${apelido}: lote no banco recusado (${l.codigo})`)
                return json(res, l.status, { erro: l.codigo, mensagem: l.mensagem })
              }
              console.log(`[mikoshi-web] ${apelido}: lote ${l.resultado.lote} ${l.resultado.modo === 'gravado' ? 'GRAVADO' : 'em prévia'} no banco (${l.resultado.alvo}): ${l.resultado.comandos.length} instrução(ões) em ${l.resultado.ms} ms`)
              return json(res, 200, l)
            }
            const r = cb[2] === 'esquema' ? await esquemaDoConsole(cfg.raiz, apelido, c.corpo, opConsole) : await consultarNoConsole(cfg.raiz, apelido, c.corpo, opConsole)
            if (!r.ok) return json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })
            if ('resultado' in r) {
              const e = r.resultado.escrita
              console.log(`[mikoshi-web] ${apelido}: ${e ? `escrita ${e.modo === 'gravada' ? 'GRAVADA' : 'em prévia'} no banco (${r.resultado.alvo}): ${e.afetadas ?? '?'} linha(s)` : `consulta no banco (${r.resultado.alvo}): ${r.resultado.linhas.length} linha(s)`} em ${r.resultado.ms} ms`)
            }
            return json(res, 200, r)
          })().catch(falhou)
        }
        const vp = ROTA_VPN.exec(p)
        if (vp && vp[2]) {
          const apelido = vp[1] as string
          return void (async () => {
            const c = await corpoDeEscrita(req, res, autorizar)
            if (!c) return
            if (vp[2] === 'uso') {
              // O sinal da tela (clique, tecla, mensagem): só adia o prazo; sem log, vem no máximo um por minuto.
              const u = usoDaTela(cfg.raiz, apelido, opConsole)
              return 'status' in u ? json(res, u.status, { erro: u.codigo, mensagem: u.mensagem }) : json(res, 200, u)
            }
            const r = vp[2] === 'ligar' ? await ligarVpn(cfg.raiz, apelido, opConsole) : await desligarVpn(cfg.raiz, apelido, opConsole, c.corpo)
            if ('status' in r) return json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })
            console.log(`[mikoshi-web] ${apelido}: VPN ${vp[2] === 'ligar' ? 'ligada' : 'desligada'} pelo botão (${r.ligada ? 'de pé' : 'fora'})`)
            return json(res, 200, r)
          })().catch(falhou)
        }
        const tm = ROTA_TERMINAIS.exec(p)
        if (tm) {
          const id = tm[1]
          const acao = tm[2]
          return void (async () => {
            const c = await corpoDeEscrita(req, res, autorizar, LIMITE_ENTRADA * 2)
            if (!c) return
            const dados = c.corpo && typeof c.corpo === 'object' ? (c.corpo as Record<string, unknown>) : {}
            let r
            if (!id) {
              r = terminais.criar(dados)
              if (r.ok) console.log(`[mikoshi-web] terminal ${r.terminal.id} aberto (${r.terminal.titulo})`)
            } else if (acao === 'entrada') {
              const texto = typeof dados.dados === 'string' ? dados.dados : null
              r = texto === null || texto.length > LIMITE_ENTRADA ? recusaDoTerminal(400, 'entrada-invalida', `A entrada é um texto de até ${LIMITE_ENTRADA} caracteres.`) : terminais.entrada(id, Buffer.from(texto, 'utf8'))
            } else if (acao === 'tamanho') r = terminais.tamanho(id, dados)
            else if (acao === 'fechar') {
              r = terminais.fechar(id)
              if (r.ok) console.log(`[mikoshi-web] terminal ${id} fechado`)
            } else return json(res, 405, { erro: 'método não permitido' })
            if (!r.ok) return json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })
            return json(res, !id ? 201 : 200, r)
          })().catch(falhou)
        }
        const dp = ROTA_DERRUBAR_PREVIEW.exec(p)
        if (dp) return void rotaConfig(req, res, autorizar, () => derrubarPreviewDaAtividade(cfg.raiz, dp[1] as string)).catch(falhou)
        const asm = ROTA_ASSUMIR.exec(p)
        if (asm)
          return void rotaConfig(req, res, autorizar, async (corpo) => {
            const r = await assumirRegistrada(cfg.raiz, asm[1] as string, checar, lancar, corpo)
            if (!r.ok) return r
            // Sem executor a casca nasce como na Nova atividade, e a conversa dela nasce junto (o mesmo que `rotaAbrir` faz).
            if (r.casca && r.atividade && !r.casca.onboarding) await nascerConversaEAcompanhar(cfg.raiz, r.projeto, r.atividade, r.casca.pedido, systemd)
            console.log(`[mikoshi-web] ${r.projeto}: registrada ${asm[1]} iniciada pelo Jean na tela (${r.casca ? `casca ${r.atividade ?? 'na fila do onboarding'}` : 'executor'})`)
            return { ok: true, atividade: r.atividade, projeto: r.projeto, titulo: r.titulo, ...(r.pista ? { pista: r.pista } : {}), ...(r.pistaPor ? { pistaPor: r.pistaPor } : {}) }
          }).catch(falhou)
        const cn = ROTA_CANCELAR.exec(p)
        if (cn)
          return void rotaConfig(req, res, autorizar, () => {
            const r = cancelarRegistrada(cfg.raiz, cn[1] as string)
            if (r.ok) console.log(`[mikoshi-web] ${r.slug}: registrada cancelada pelo Jean na tela`)
            return r
          }).catch(falhou)
        const rc = ROTA_RECADO.exec(p)
        if (rc)
          return void rotaConfig(req, res, autorizar, async (corpo) => {
            const r = await (rc[2] === 'recado' ? mandarRecado : pedirCancelamento)(cfg.raiz, rc[1] as string, corpo, checar, lancar)
            if (r.ok) console.log(`[mikoshi-web] ${rc[1]}: ${rc[2] === 'recado' ? 'recado' : 'pedido de cancelamento'} ${r.entrega === 'relancada' ? 'entregue relançando a sessão' : 'gravado'}`)
            return r
          }, 202).catch(falhou)
        const r = ROTA_RESPONDER.exec(p)
        if (r) return void rotaResponder(cfg, req, res, r[1] as string, checar, autorizar, lancar).catch(falhou)
        const a = ROTA_ABRIR.exec(p)
        if (a) return void rotaAbrir(cfg, req, res, a[1] as string, checar, lancar, autorizar, systemd).catch(falhou)
        // 15/11: o aviso por push — o aparelho liga (assina) e desliga (cancela); só um navegador liberado escreve.
        if (p === '/api/push/assinar') return void rotaConfig(req, res, autorizar, (corpo) => assinarPush(cfg.raiz, corpo)).catch(falhou)
        if (p === '/api/push/cancelar') return void rotaConfig(req, res, autorizar, (corpo) => cancelarPush(cfg.raiz, corpo)).catch(falhou)
        // 31/10: as abas do chat principal — uma nova (o "+").
        if (p === '/api/chats')
          return void rotaConfig(req, res, autorizar, () => {
            const r = criarChatPrincipal(cfg.raiz)
            if (r.ok) console.log(`[mikoshi-web] chat principal novo: ${r.chat.chave}`)
            return r
          }, 201).catch(falhou)
        const cv = ROTA_CONVERSA.exec(p)
        if (cv) {
          // E2: as escritas da Conversa, todas pela porta das escritas (chave do navegador, mesma origem, JSON).
          const apelido = cv[1] as string
          const acao = cv[2]
          if (acao === 'fechar')
            return void rotaConfig(req, res, autorizar, async () => {
              const r = await fecharChatPrincipal(cfg.raiz, apelido, systemd)
              if (r.ok) console.log(`[mikoshi-web] chat principal fechado: ${apelido}`)
              return r
            }).catch(falhou)
          if (acao === 'reabrir') return void rotaConfig(req, res, autorizar, () => reabrirChatPrincipal(cfg.raiz, apelido)).catch(falhou)
          if (acao === 'renomear') return void rotaConfig(req, res, autorizar, (corpo) => renomearChatPrincipal(cfg.raiz, apelido, corpo)).catch(falhou)
          if (acao === 'excluir')
            return void rotaConfig(req, res, autorizar, async () => {
              const r = await excluirChatPrincipal(cfg.raiz, apelido, systemd)
              if (r.ok) console.log(`[mikoshi-web] chat principal excluído: ${apelido} (na lixeira: ${r.lixeira})`)
              return r
            }).catch(falhou)
          if (acao === 'anexos' && !cv[3])
            return void (async () => {
              const c = await corpoCruDeEscrita(req, res, autorizar, LIMITE_ANEXO)
              if (!c) return
              const r = guardarAnexo(cfg.raiz, apelido, url.searchParams.get('nome') ?? '', c.tipo, c.dados)
              if (!r.ok) return json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })
              console.log(`[mikoshi-web] ${apelido}: anexo ${r.anexo.id} guardado (${r.anexo.tamanho} bytes)`)
              return json(res, 201, { ok: true, ...r.anexo })
            })().catch(falhou)
          if (acao === 'mensagem')
            return void (async () => {
              const c = await corpoDeEscrita(req, res, autorizar, LIMITE_CORPO_MENSAGEM)
              if (!c) return
              const r = await enviarMensagem(cfg.raiz, apelido, c.corpo, systemd)
              if (!r.ok) return json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })
              console.log(`[mikoshi-web] ${apelido}: mensagem para a Conversa gravada na fila${r.subiu ? ' (unidade subida agora)' : ''}`)
              return json(res, 202, r)
            })().catch(falhou)
          if (acao === 'responder')
            return void rotaConfig(req, res, autorizar, (corpo) => {
              const r = responderNaConversa(cfg.raiz, apelido, corpo)
              if (r.ok) console.log(`[mikoshi-web] ${apelido}: resposta ao cartão da Conversa gravada${r.gravado.aprovado ? ' (permitiu)' : ''}`)
              return r
            }, 202).catch(falhou)
          if (acao === 'parar') return void rotaConfig(req, res, autorizar, () => pararConversa(cfg.raiz, apelido), 202).catch(falhou)
          if (acao === 'nova')
            return void rotaConfig(req, res, autorizar, async () => {
              const r = await novaConversa(cfg.raiz, apelido, systemd)
              if (r.ok) console.log(`[mikoshi-web] ${apelido}: nova Conversa (anterior ${r.sessionIdAnterior ?? '-'}${r.arquivado ? `, arquivada em ${r.arquivado}` : ''}${r.subiu ? '' : '; a unidade NÃO subiu'})`)
              return r
            }, 202).catch(falhou)
          if (acao === 'modelo') return void rotaConfig(req, res, autorizar, (corpo) => trocarModelo(cfg.raiz, apelido, corpo, systemd), 202).catch(falhou)
          return json(res, 405, { erro: 'método não permitido' })
        }
        if (p === '/api/projetos') return void rotaConfig(req, res, autorizar, (corpo) => criarProjeto(cfg.raiz, corpo), 201).catch(falhou)
        const tk = ROTA_TASKS.exec(p)
        if (tk) {
          const apelido = tk[1] as string
          const deps = () => ({ rodarTasks: rodarTasks(cfg.raiz), lista: listar(cfg.raiz, reter) })
          // Criar: do zero (título e pedido) ou a partir de uma atividade só registrada, que vira task (`{ atividade: slug }`).
          if (!tk[2])
            return void rotaConfig(
              req,
              res,
              autorizar,
              (corpo) => (corpo && typeof corpo === 'object' && 'atividade' in corpo ? registrarAtividadeComoTask(cfg.raiz, apelido, corpo, deps()) : criarTask(cfg.raiz, apelido, corpo, deps())),
              201
            ).catch(falhou)
          if (tk[3] === 'comentar') return void rotaConfig(req, res, autorizar, (corpo) => comentarNaTask(cfg.raiz, apelido, tk[2] as string, corpo, deps())).catch(falhou)
          if (tk[3] === 'status') return void rotaConfig(req, res, autorizar, (corpo) => mudarStatusDaTask(cfg.raiz, apelido, tk[2] as string, corpo, deps())).catch(falhou)
          if (tk[3] === 'responder') return void rotaConfig(req, res, autorizar, (corpo) => responderAPo(cfg.raiz, apelido, tk[2] as string, corpo, deps())).catch(falhou)
          // Entregar (a task aberta, com a SPEC) e iniciar (a task registrada, sem SPEC) abrem uma atividade e a ligam à task.
          if (tk[3] === 'entregar' || tk[3] === 'iniciar') {
            const id = tk[2] as string
            const abrirPelaTask = tk[3] === 'entregar' ? entregarTask : iniciarTask
            return void rotaConfig(
              req,
              res,
              autorizar,
              async (corpo) => {
                // `onde` (a pista) vem do corpo se vier; sem ele vale o padrão da abertura. O valor torto volta como 400 da própria `abrirAtividade`.
                const onde = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).onde : undefined
                // `prova` segue o mesmo caminho do `onde` e o valor torto volta como 400 de `abrirAtividade`, mas desde 22/12/2026 não muda a pista:
                // sessões abertas antes (lista antiga de ferramentas) ainda o mandam.
                const prova = corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>).prova : undefined
                const e = await abrirPelaTask(cfg.raiz, apelido, id, {
                  rodarTasks: rodarTasks(cfg.raiz),
                  lista: () => listar(cfg.raiz, reter),
                  abrir: (pedido) => abrirAtividade(cfg.raiz, apelido, { pedido, ...(onde !== undefined ? { onde } : {}), ...(prova !== undefined ? { prova } : {}) }, checar, lancar, { referencias: pastaDasReferencias(cfg) }),
                  faltaOnboarding: estadoOnboarding(cfg.raiz, apelido).falta
                })
                if (!e.ok) return e
                console.log(`[mikoshi-web] ${apelido}: task ${id} ${tk[3] === 'entregar' ? 'entregue à Arquiteta' : 'iniciada'} (atividade ${e.slug})`)
                const conversa = await nascerConversaEAcompanhar(cfg.raiz, apelido, e.slug, e.pedido, systemd)
                return { ok: true, slug: e.slug, task: e.task, ...(conversa ? { conversa } : {}) }
              },
              202
            ).catch(falhou)
          }
        }
        const lc = ROTA_LER_CARD.exec(p)
        if (lc) return void rotaConfig(req, res, autorizar, () => lerCardAgora(cfg.raiz, lc[1] as string, Number(lc[2]), { cliente: itensDoAzure })).catch(falhou)
        const ta = ROTA_TASKS_AZURE.exec(p)
        if (ta) {
          const apelido = ta[1] as string
          if (ta[2]) return void rotaConfig(req, res, autorizar, () => sincronizarTasksDoAzure(cfg.raiz, apelido, { cliente: itensDoAzure, rodarTasks: rodarTasks(cfg.raiz) })).catch(falhou)
          return void rotaConfig(req, res, autorizar, (corpo) => salvarConfigDeTasksDoAzure(cfg.raiz, apelido, corpo)).catch(falhou)
        }
        const g = ROTA_GIT.exec(p)
        if (g) {
          const apelido = g[1] as string
          if (g[2] === 'git') return void rotaConfig(req, res, autorizar, (corpo) => salvarGit(cfg.raiz, apelido, corpo, github, azure)).catch(falhou)
          if (g[2] === 'repositorio-regras') return void rotaConfig(req, res, autorizar, (corpo) => salvarRegrasRepositorio(cfg.raiz, apelido, corpo)).catch(falhou)
          if (g[2] === 'rede') return void rotaConfig(req, res, autorizar, (corpo) => salvarRede(cfg.raiz, apelido, corpo, rede)).catch(falhou)
          if (g[2] === 'testar-rede') return void rotaConfig(req, res, autorizar, () => testarRede(cfg.raiz, apelido, rede)).catch(falhou)
          if (g[2] === 'testar-banco') return void rotaConfig(req, res, autorizar, (corpo) => testarBanco(cfg.raiz, apelido, corpo, banco, rede)).catch(falhou)
          if (g[2] === 'banco/escrita') return void rotaConfig(req, res, autorizar, (corpo) => configurarEscritaDoBanco(cfg.raiz, apelido, corpo, banco)).catch(falhou)
          if (g[2] === 'integracoes') return void rotaConfig(req, res, autorizar, (corpo) => salvarIntegracao(cfg.raiz, apelido, corpo, servicos)).catch(falhou)
          if (g[2] === 'branch-base')
            return void rotaConfig(req, res, autorizar, async (corpo) => {
              const r = await salvarBranchBase(cfg.raiz, apelido, corpo)
              if (!r.ok) return r
              // Salva a base e leva o clone para ela (se não houver mudança local).
              return { ...r, checkout: await aposTrocarBase(cfg.raiz, apelido, (corpo as { repositorio?: unknown } | null)?.repositorio) }
            }).catch(falhou)
          if (g[2] === 'variaveis') return void rotaConfig(req, res, autorizar, (corpo) => salvarVariavel(cfg.raiz, apelido, corpo)).catch(falhou)
          if (g[2] === 'decisoes') return void rotaConfig(req, res, autorizar, (corpo) => salvarDecisao(cfg.raiz, apelido, corpo)).catch(falhou)
          if (g[2] === 'qa') return void rotaConfig(req, res, autorizar, (corpo) => salvarQa(cfg.raiz, apelido, corpo)).catch(falhou)
          if (g[2] === 'responder') return void rotaConfig(req, res, autorizar, (corpo) => responderNoProjeto(cfg.raiz, apelido, corpo, checar, lancar), 202).catch(falhou)
          if (g[2] === 'onboarding') return void rotaConfig(req, res, autorizar, (corpo) => acaoOnboarding(cfg.raiz, apelido, corpo, checar, lancar), 202).catch(falhou)
          return void rotaConfig(req, res, autorizar, (corpo) => clonar(cfg.raiz, apelido, corpo, github, azure), 202).catch(falhou)
        }
        return json(res, 405, { erro: 'método não permitido' })
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { erro: 'método não permitido' })

      if (p === '/api/saude') return json(res, 200, { ok: true, versao: VERSAO })
      // 03/11: o uso do plano do Claude (o anel do rodapé do chat); `null` fora da VPS ou quando o SDK não respondeu.
      // 15/11: a chave pública do VAPID (o navegador a usa para assinar o push); a privada nunca sai do arquivo de dados.
      if (p === '/api/push/chave') return json(res, 200, { chave: chavesVapid(cfg.raiz).publica })
      if (p === '/api/uso-do-plano') return json(res, 200, { uso: lerUsoDoPlano(cfg.raiz) })
      if (p === '/api/chave') {
        // Diz ao navegador se a chave que ele manda está liberada (nunca diz quais estão).
        if (op.autorizar) return json(res, 200, { liberado: op.autorizar(req), nome: null })
        const c = chaveDo(req)
        return json(res, 200, { liberado: c !== null, nome: c?.nome ?? null })
      }
      if (p === '/api/atividades') return json(res, 200, listar(cfg.raiz, reter))
      if (p === '/api/perguntas') return json(res, 200, perguntasAbertas(cfg.raiz, reter))
      // As tasks: leitura como a de `/api/atividades` (sem chave, com a mesma lista e o mesmo `reter`); a escrita é dos POST.
      if (p === '/api/tasks') {
        const lista = listar(cfg.raiz, reter)
        return json(res, 200, { projetos: lerProjetos(cfg.raiz).map((x) => lerTasksDoProjeto(cfg.raiz, x.apelido, lista)) })
      }
      const tkg = ROTA_TASKS.exec(p)
      if (tkg && !tkg[3]) {
        if (!lerProjetos(cfg.raiz).some((x) => x.apelido === tkg[1])) return json(res, 404, { erro: 'projeto-inexistente', mensagem: 'Projeto não encontrado.' })
        const lista = listar(cfg.raiz, reter)
        if (!tkg[2]) return json(res, 200, lerTasksDoProjeto(cfg.raiz, tkg[1] as string, lista))
        const d = detalheDaTask(cfg.raiz, tkg[1] as string, tkg[2], lista)
        return d ? json(res, 200, d) : json(res, 404, { erro: 'task-inexistente', mensagem: 'Task não encontrada.' })
      }
      // G30: as referências do modo teste (o que a tela oferece em "Rodada de teste") e a régua das rodadas que já rodaram.
      // Não têm segredo (pedido de teste, números da medição), então qualquer navegador desta origem lê, como as decisões.
      if (p === '/api/referencias') return json(res, 200, listarReferencias(pastaDasReferencias(cfg)))
      if (p === '/api/regua') return json(res, 200, listarRegua(pastaDaRegua(cfg)))
      const rg = ROTA_REGUA.exec(p)
      if (rg) {
        const referencia = rg[1] as string
        if (!rg[2]) {
          const regua = lerRegua(pastaDaRegua(cfg), referencia)
          return regua ? json(res, 200, regua) : naoEncontrado(res)
        }
        const doc = lerDocumentoDaRodada(pastaDaRegua(cfg), referencia, Number(rg[2]), decodeURIComponent(rg[3] ?? ''))
        return doc ? json(res, 200, doc) : naoEncontrado(res, 'documento não encontrado')
      }
      if (p === '/api/projetos') return void resumirProjetos(cfg.raiz, checar, reter).then((l) => json(res, 200, l), falhou)
      if (p === '/api/chats') return json(res, 200, listarChatsPrincipais(cfg.raiz, url.searchParams.get('todos') === '1'))
      const cbg = ROTA_CONSOLE_BANCO.exec(p)
      if (cbg && !cbg[2]) {
        if (!autorizar(req)) return json(res, 401, { erro: 'sem-chave', mensagem: SEM_CHAVE })
        if (!mesmaOrigem(req)) return json(res, 403, { erro: 'origem-recusada', mensagem: 'Pedido de outra origem.' })
        return void ambientesDoConsole(cfg.raiz, cbg[1] as string, banco).then((r) => (r.ok ? json(res, 200, r) : json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })), falhou)
      }
      const tg = ROTA_TERMINAIS.exec(p)
      if (tg) {
        // O terminal lê com a chave também: a saída de um shell pode ter qualquer coisa. O fluxo é um `fetch` (o EventSource não manda cabeçalho).
        if (!autorizar(req)) return json(res, 401, { erro: 'sem-chave', mensagem: SEM_CHAVE })
        if (!mesmaOrigem(req)) return json(res, 403, { erro: 'origem-recusada', mensagem: 'Pedido de outra origem.' })
        const id = tg[1]
        if (!id) return json(res, 200, { disponivel: terminais.disponivel(), terminais: terminais.listar() })
        if (tg[2] !== 'saida') return json(res, 405, { erro: 'método não permitido' })
        if (!terminais.existe(id)) return naoEncontrado(res, 'terminal não encontrado')
        const desde = inteiro(url.searchParams.get('desde'), 0)
        res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
        // Os cabeçalhos saem já: um terminal novo e calado não escreveria nada, e o `fetch` do navegador esperaria o primeiro byte.
        res.flushHeaders()
        let ping: ReturnType<typeof setInterval> | undefined
        let aberto = true
        const encerrar = () => {
          aberto = false
          clearInterval(ping)
          if (!res.writableEnded) res.end()
        }
        ping = setInterval(() => aberto && !res.writableEnded && res.write('\n'), op.pingMs ?? 15000)
        const parar = terminais.seguir(id, desde, (linha) => aberto && !res.writableEnded && res.write(linha), encerrar)
        const fechar = () => {
          aberto = false
          clearInterval(ping)
          parar?.()
        }
        req.on('close', fechar)
        res.on('close', fechar)
        return
      }
      const cv = ROTA_CONVERSA.exec(p)
      if (cv) {
        // E2: as leituras da Conversa seguem a regra das outras leituras (a web só roda atrás do túnel SSH; o EventSource não manda cabeçalho).
        const apelido = cv[1] as string
        const acao = cv[2]
        if (!acao) return void estadoDaConversa(cfg.raiz, apelido, systemd).then((e) => (e ? json(res, 200, e) : naoEncontrado(res, 'conversa não encontrada')), falhou)
        if (acao === 'anexos') {
          // O arquivo guardado, de volta ao navegador (miniatura e abrir). Sempre com o tipo certo e sem deixar o navegador adivinhar.
          const a = cv[3] ? lerAnexo(cfg.raiz, apelido, cv[3]) : null
          if (!a) return naoEncontrado(res, 'anexo não encontrado')
          res.writeHead(200, { 'content-type': a.tipo.startsWith('text/') || a.tipo === 'application/json' ? `${a.tipo}; charset=utf-8` : a.tipo, 'content-length': a.dados.length, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', ...(a.tipo === 'application/pdf' ? {} : { 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" }), 'content-disposition': 'inline' })
          return void res.end(a.dados)
        }
        if (acao === 'historico') {
          const h = historicoDaConversa(cfg.raiz, apelido, inteiro(url.searchParams.get('desde'), 0), inteiro(url.searchParams.get('limite'), 500))
          return h ? json(res, 200, h) : naoEncontrado(res, 'conversa não encontrada')
        }
        if (acao === 'eventos') {
          const ultimo = req.headers['last-event-id']
          const desde = typeof ultimo === 'string' && ultimo !== '' ? inteiro(ultimo, -1) + 1 : inteiro(url.searchParams.get('desde'), 0)
          return void fluxoDaConversa(cfg, req, res, apelido, desde, op, systemd).catch(falhou)
        }
        return json(res, 405, { erro: 'método não permitido' })
      }
      const v = /^\/api\/projetos\/([a-z0-9][a-z0-9._-]{0,40})\/variaveis$/.exec(p)
      if (v) {
        // Traz valores que não são segredo (host, usuário): só para o navegador liberado.
        if (!autorizar(req)) return json(res, 401, { erro: 'sem-chave', mensagem: SEM_CHAVE })
        if (!lerProjetos(cfg.raiz).some((x) => x.apelido === v[1])) return naoEncontrado(res)
        return json(res, 200, lerVariaveis(cfg.raiz, v[1] as string))
      }
      const dc = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/decisoes$/.exec(p)
      if (dc) {
        // Não é segredo (é o que a Arquiteta lê no prompt): qualquer navegador desta origem vê.
        if (!lerProjetos(cfg.raiz).some((x) => x.apelido === dc[1])) return naoEncontrado(res)
        return json(res, 200, { decisoes: lerDecisoes(cfg.raiz, dc[1] as string) })
      }
      const qa = /^\/api\/projetos\/([a-z0-9][a-z0-9-]{0,39})\/qa$/.exec(p)
      if (qa) {
        // Como as decisões: é o que a ponte põe no prompt (hosts e NOMES de variáveis, nunca valores), então qualquer
        // navegador desta origem lê; só a escrita exige a chave. Sem a chave a tela mostra a ficha só para ler.
        if (!lerProjetos(cfg.raiz).some((x) => x.apelido === qa[1])) return naoEncontrado(res)
        return json(res, 200, lerQa(cfg.raiz, qa[1] as string))
      }
      const vpe = ROTA_VPN.exec(p)
      if (vpe && !vpe[2]) {
        if (!autorizar(req)) return json(res, 401, { erro: 'sem-chave', mensagem: SEM_CHAVE })
        return void estadoDaVpn(cfg.raiz, vpe[1]!, opConsole).then((r) => ('status' in r ? json(res, r.status, { erro: r.codigo, mensagem: r.mensagem }) : json(res, 200, r)), falhou)
      }
      const rb = ROTA_REDE_BANCO.exec(p)
      if (rb) {
        if (!autorizar(req)) return json(res, 401, { erro: 'sem-chave', mensagem: SEM_CHAVE })
        if (!lerProjetos(cfg.raiz).some((x) => x.apelido === rb[1])) return naoEncontrado(res)
        const leitura = rb[2] === 'rede' ? estadoRede(cfg.raiz, rb[1]!, rede) : estadoBanco(cfg.raiz, rb[1]!, banco)
        return void leitura.then((e) => json(res, 200, e), falhou)
      }
      const taz = ROTA_TASKS_AZURE.exec(p)
      if (taz && !taz[2]) {
        if (!autorizar(req)) return json(res, 401, { erro: 'sem-chave', mensagem: SEM_CHAVE })
        if (!lerProjetos(cfg.raiz).some((x) => x.apelido === taz[1])) return json(res, 404, { erro: 'projeto-inexistente', mensagem: 'Projeto não encontrado.' })
        return json(res, 200, estadoDeTasksDoAzure(cfg.raiz, taz[1] as string))
      }
      const ig = ROTA_INTEGRACOES.exec(p)
      if (ig) {
        if (!autorizar(req)) return json(res, 401, { erro: 'sem-chave', mensagem: SEM_CHAVE })
        if (!lerProjetos(cfg.raiz).some((x) => x.apelido === ig[1])) return naoEncontrado(res)
        if (!ig[2]) return json(res, 200, estadoIntegracoes(cfg.raiz, ig[1] as string))
        return void projetosDoServico(cfg.raiz, ig[1] as string, ig[2], servicos).then((r) => (r.ok ? json(res, 200, r.projetos) : json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })), falhou)
      }
      const br = ROTA_BRANCHES.exec(p)
      if (br) {
        // Pergunta ao remoto com a credencial do projeto: só para o navegador liberado.
        if (!autorizar(req)) return json(res, 401, { erro: 'sem-chave', mensagem: SEM_CHAVE })
        return void branchesDoRepositorio(cfg.raiz, br[1] as string, br[2]).then((r) => (r.ok ? json(res, 200, { branches: r.branches, base: r.base }) : json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })), falhou)
      }
      const gh = ROTA_GH_REPOS.exec(p)
      if (gh) {
        // Lista com o token do projeto: só para o navegador liberado.
        if (!autorizar(req)) return json(res, 401, { erro: 'sem-chave', mensagem: SEM_CHAVE })
        return void listarRepositorios(cfg.raiz, gh[1] as string, github, azure).then((r) => (r.ok ? json(res, 200, r.repositorios) : json(res, r.status, { erro: r.codigo, mensagem: r.mensagem })), falhou)
      }
      const conf = ROTA_CONFIGURACAO.exec(p)
      if (conf) return json(res, 200, lerConfiguracao(cfg.raiz, conf[1] as string))

      const m = ROTA_ATIVIDADE.exec(p)
      if (m) {
        const slug = m[1] as string
        const sub = m[2]
        const resto = m[3]
        if (!sub) {
          const d = detalhe(cfg.raiz, slug, reter)
          const onde = localizar(cfg.raiz, slug)
          if (!d || !onde) return naoEncontrado(res)
          // A página da atividade registrada mostra o aviso de cadeia longa (é ali que o Jean decide assumi-la,
          // sem abrir o Traço). Só vai para as registradas: nas outras o Traço continua sendo o lugar do aviso.
          const alerta = d.resumo.estado === 'registrada' ? alertaDeCadeia(profundidadeDaCadeia(cfg.raiz, slug)) : null
          return json(res, 200, { ...d, documentos: listarDocumentos(onde.pasta), ...(alerta ? { alertaDeCadeia: alerta } : {}) })
        }
        if (sub === 'documentos') {
          const onde = localizar(cfg.raiz, slug)
          if (!onde) return naoEncontrado(res)
          if (!resto) return json(res, 200, listarDocumentos(onde.pasta))
          const doc = lerDocumento(onde.pasta, decodeURIComponent(resto))
          return doc ? json(res, 200, doc) : naoEncontrado(res, 'documento não encontrado')
        }
        if (sub === 'traco' && !resto) {
          // O traço da atividade (2026-10-22): cada ação com quem, por quê, quanto tempo, modelo e custo.
          const t = eventosDaAtividade(cfg.raiz, slug)
          if (!t) return naoEncontrado(res)
          const onde = localizar(cfg.raiz, slug)
          const a = onde ? lerAtividade(onde.pasta) : null
          // O porte decide o teto de custo dos alertas; o total da conclusão cobre a cópia arquivada sem turno-fim.
          const traco = montarTraco(t.eventos, {
            porte: typeof a?.porte === 'string' ? a.porte : undefined,
            custoArquivadoUsd: typeof a?.custoTotalUsd === 'number' ? a.custoTotalUsd : undefined,
            // A cadeia de origens (atividade que nasce de achado de review) é lida das pastas, no servidor.
            cadeia: profundidadeDaCadeia(cfg.raiz, slug)
          })
          return json(res, 200, { ...traco, vivo: t.vivo })
        }
        if (sub === 'historico' && !resto) {
          const h = lerHistorico(cfg.raiz, slug, inteiro(url.searchParams.get('desde'), 0), inteiro(url.searchParams.get('limite'), 500))
          return h ? json(res, 200, h) : naoEncontrado(res)
        }
        if (sub === 'eventos' && !resto) {
          const ultimo = req.headers['last-event-id']
          const desde = typeof ultimo === 'string' && ultimo !== '' ? inteiro(ultimo, -1) + 1 : inteiro(url.searchParams.get('desde'), 0)
          return fluxoDaAtividade(cfg, req, res, slug, desde, opDaTela)
        }
        return naoEncontrado(res)
      }

      if (p.startsWith('/api/')) return naoEncontrado(res)
      if (estatico(cfg, p, res)) return
      return naoEncontrado(res)
    } catch (err) {
      if (!res.headersSent) json(res, 500, { erro: 'erro interno' })
      console.error('[mikoshi-web]', err)
    }
  }

  // O despacho da fila do onboarding: sobe o pedido que esperava quando o onboarding termina.
  const cada = op.despachoMs ?? 5000
  if (cada > 0) {
    let rodando = false
    const t = setInterval(() => {
      if (rodando) return
      rodando = true
      despachar(cfg.raiz, checar, lancar)
        .then((feitos) => feitos.forEach((f) => console.log(`[mikoshi-web] despacho: ${f}`)))
        .catch((err: unknown) => console.error('[mikoshi-web] despacho falhou', err))
        .finally(() => (rodando = false))
    }, cada)
    t.unref()
    servidor.on('close', () => clearInterval(t))
  }
  // 20/11: a VPN que a web segura cai por inatividade (10 min sem consulta, tráfego ou tela); quem confere é este tique.
  const confereVpn = op.vpnConferenciaMs ?? CONFERENCIA_VPN_MS
  if (confereVpn > 0) {
    let rodando = false
    const t = setInterval(() => {
      if (rodando) return
      rodando = true
      conferirVpns(cfg.raiz, opConsole)
        .catch((err: unknown) => console.error('[mikoshi-web] conferência da VPN falhou', err))
        .finally(() => (rodando = false))
    }, confereVpn)
    t.unref()
    servidor.on('close', () => clearInterval(t))
  }
  // 21/11: card novo no board do Azure aparece sozinho nas tasks. Em série, um projeto de cada vez; o log só fala quando muda
  // algo ou quando a falha é diferente da última (senão encheria a cada 5 minutos).
  const tasksAzureMs = op.tasksAzureMs ?? 300_000
  if (tasksAzureMs > 0) {
    let rodando = false
    const ultimaFalha = new Map<string, string>()
    const t = setInterval(() => {
      if (rodando) return
      rodando = true
      void (async () => {
        for (const projeto of lerProjetos(cfg.raiz)) {
          const config = lerConfigDeTasksDoAzure(cfg.raiz, projeto.apelido)
          if (!config || !config.itens.length) continue
          const r = await sincronizarTasksDoAzure(cfg.raiz, projeto.apelido, { cliente: itensDoAzure, rodarTasks: rodarTasks(cfg.raiz) })
          if (r.ok) {
            ultimaFalha.delete(projeto.apelido)
            if (r.atualizadas.length > 0) console.log(`[mikoshi-web] cards do Azure (${projeto.apelido}): ${r.atualizadas.length} task(s) de antes receberam o estado novo`)
          } else if (ultimaFalha.get(projeto.apelido) !== r.mensagem) {
            ultimaFalha.set(projeto.apelido, r.mensagem)
            console.log(`[mikoshi-web] tasks do Azure (${projeto.apelido}): ${r.mensagem}`)
          }
        }
      })()
        .catch((err: unknown) => console.error('[mikoshi-web] tasks do Azure falhou', err))
        .finally(() => (rodando = false))
    }, tasksAzureMs)
    t.unref()
    servidor.on('close', () => clearInterval(t))
  }
  // 21/11: a fila da PO das tasks. Uma chamada por vez (a rodada dura minutos, mais que o intervalo) e só com o arquivo `ligada`:
  // a PO gasta, então o interruptor é do dono. Quem decide qual task roda é o script; o tique só o chama. `rodou: false` não loga.
  const poDasTasksMs = op.poDasTasksMs ?? 120_000
  if (poDasTasksMs > 0) {
    let rodando = false
    const ultimaFalha = { msg: null as string | null }
    const t = setInterval(() => {
      if (rodando) return
      rodando = true
      void tiqueDaPo(cfg.raiz, rodarPo(cfg.raiz), ultimaFalha)
        .then((linha) => linha && console.log(linha))
        .catch((err: unknown) => console.error('[mikoshi-web] PO das tasks falhou', err))
        .finally(() => (rodando = false))
    }, poDasTasksMs)
    t.unref()
    servidor.on('close', () => clearInterval(t))
  }
  // §11 R4: a conversa de uma atividade que fechou para de gastar.
  const varrer = op.varreduraMs ?? 300_000
  if (varrer > 0 && systemd) {
    const t = setInterval(() => {
      varrerConversasDeAtividades(cfg.raiz, systemd, (chave) => acompanhamentoAberto(cfg.raiz, chave))
        .then((paradas) => paradas.forEach((c) => console.log(`[mikoshi-web] conversa ${c} parada: a atividade fechou`)))
        .catch((err: unknown) => console.error('[mikoshi-web] varredura das conversas falhou', err))
    }, varrer)
    t.unref()
    servidor.on('close', () => clearInterval(t))
  }
  // 02/11: o acompanhamento — os avisos da atividade (ok pedido, pergunta, erro, decisão, andamento) na conversa dela.
  const acompanhar = op.acompanhamentoMs ?? 30_000
  if (acompanhar > 0 && systemd) {
    let rodando = false
    let deNovo = false
    const rodar = () => {
      if (rodando) {
        deNovo = true
        return
      }
      rodando = true
      acompanharAtividades(cfg.raiz, systemd)
        .then((avisadas) => avisadas.forEach((c) => console.log(`[mikoshi-web] acompanhamento: aviso na conversa ${c}`)))
        // 15/11: o aviso no celular segue o mesmo tique (sem assinatura não faz nada; erro de envio não derruba nada).
        .then(() => avisarPorPush(cfg.raiz))
        .then((feitos) => feitos.forEach((id) => console.log(`[mikoshi-web] push: aviso enviado (${id})`)))
        .catch((err: unknown) => console.error('[mikoshi-web] acompanhamento falhou', err))
        .finally(() => {
          rodando = false
          if (deNovo) {
            deNovo = false
            rodar()
          }
        })
    }
    const t = setInterval(rodar, acompanhar)
    t.unref()
    servidor.on('close', () => clearInterval(t))
    // 04/11: o cartão novo acorda o acompanhamento na hora, sem esperar o tique de 30 s. O tique continua de reserva, se o aviso do sistema falhar.
    try {
      const olho = watch(join(cfg.raiz, 'mikoshi-ponte', 'sessoes'), (_tipo, nome) => {
        if (String(nome ?? '').endsWith('.pergunta.json')) rodar()
      })
      olho.on('error', () => olho.close())
      olho.unref()
      servidor.on('close', () => olho.close())
    } catch {
      // Sem a pasta ainda: fica o tique.
    }
  }
  // 06/11: o diário de cada atividade — um fato por linha, com o nível (para o Jean, resumo, técnico), e o redator passando
  // o texto técnico para a linguagem dele. Só na VPS (com systemd), como o acompanhamento: fora dela não há atividade viva.
  const diarioMs = op.diarioMs ?? 15_000
  if (diarioMs > 0 && systemd) {
    const redator = redatorDaPonte(cfg.raiz)
    let rodando = false
    const t = setInterval(() => {
      if (rodando) return
      rodando = true
      atualizarDiarios(cfg.raiz, redator)
        .catch((err: unknown) => console.error('[mikoshi-web] diário falhou', err))
        .finally(() => (rodando = false))
    }, diarioMs)
    t.unref()
    servidor.on('close', () => clearInterval(t))
  }
  // 03/11: o uso do plano — o script da ponte pergunta à Anthropic (sem turno, sem token) e regrava o arquivo que a rota serve.
  const usoMs = op.usoDoPlanoMs ?? 5 * 60_000
  if (usoMs > 0 && systemd) {
    const atualizar = () => void atualizarUsoDoPlano(cfg.raiz).catch((err: unknown) => console.error('[mikoshi-web] uso do plano falhou', err))
    atualizar()
    const t = setInterval(atualizar, usoMs)
    t.unref()
    servidor.on('close', () => clearInterval(t))
  }
  // Os shells do terminal não sobrevivem ao servidor (o ajudante vê o stdin fechar e derruba o shell).
  servidor.on('close', () => terminais.fecharTodos())
  return servidor
}
