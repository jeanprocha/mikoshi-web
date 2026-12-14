// A rede de um projeto: a VPN que a VPS sobe para alcançar a rede do cliente,
// e os host:porta que o "Testar conexão" confere.
//
//   ~/acessos/<apelido>/vpn/config.json   { tipo, perfil, alvos } — nenhum segredo
//   ~/acessos/<apelido>/vpn/alvos         os mesmos alvos, para o `testar` da linha de comando
//
// Tipos conhecidos, nunca comando livre:
//   openvpn3  um perfil importado no openvpn3 da VPS, por ~/acessos/bin/vpn-openvpn3.sh
//   snx-rs    a VPN Check Point da DKT, pelo ~/mikoshi-ponte/vpn.sh (sudo só para ele)
//
// O padrão é o do vpn.sh: sobe, faz uma operação e derruba (se já estava de pé
// antes, deixa como estava). Quem dispara é o Jean, pelo botão na tela, que
// passa pela trava: é ele quem liga, como pede a regra da REIN.

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import type { ConfigRede, EstadoRede, EtapaTeste, ResultadoRede, TipoVpn } from '../compartilhado/tipos.ts'
import { lerProjetos } from './projetos.ts'

export type Recusa = { ok: false; status: 400 | 404 | 409 | 500; codigo: string; mensagem: string }
const recusa = (status: Recusa['status'], codigo: string, mensagem: string): Recusa => ({ ok: false, status, codigo, mensagem })

const TIPOS: TipoVpn[] = ['nenhuma', 'openvpn3', 'snx-rs']
const PERFIL = /^[A-Za-z0-9._-]{1,40}$/
const ALVO = /^([A-Za-z0-9.-]{1,253}):(\d{1,5})$/

/** O que mexe na rede de verdade; os testes trocam por um falso. */
export type ExecutorRede = {
  perfis(): Promise<string[]>
  snxDisponivel(): boolean
  dePe(cfg: ConfigRede): Promise<boolean>
  /** `limiteS`: o desligamento automático (rede de segurança) que o script arma; sem ele vale o padrão do script. */
  subir(cfg: ConfigRede, opcoes?: { limiteS?: number }): Promise<{ ok: boolean; linhas: string[] }>
  descer(cfg: ConfigRede): Promise<{ linhas: string[] }>
  tcp(host: string, porta: number, ms: number): Promise<boolean>
  /** rx + tx, em bytes, da interface do túnel (null se não dá para ler). Ausente: o tráfego não conta como uso. */
  trafego?(cfg: ConfigRede): Promise<number | null>
}

/** A interface do snx-rs é fixa (INTERFACE_VPN no vpn.sh da ponte). */
export const INTERFACE_SNX = 'snx-tun'
const INTERFACE_RE = /^[A-Za-z0-9._-]{1,15}$/

/**
 * Soma os contadores de bytes da interface (rx + tx). Leitura de arquivo em /sys: sem processo, sem sudo, de graça a cada
 * conferência. `base` é injetável para o teste.
 */
export function lerTrafegoDe(dispositivo: string, base = '/sys/class/net'): number | null {
  if (!INTERFACE_RE.test(dispositivo)) return null
  try {
    const n = (c: string) => Number(readFileSync(join(base, dispositivo, 'statistics', c), 'utf8').trim())
    const total = n('rx_bytes') + n('tx_bytes')
    return Number.isFinite(total) ? total : null
  } catch {
    return null
  }
}

function rodar(cmd: string, args: string[], ms: number, env: Record<string, string> = {}): Promise<{ codigo: number; saida: string }> {
  return new Promise((ok) => {
    execFile(cmd, args, { timeout: ms, maxBuffer: 256 * 1024, env: { ...process.env, LC_ALL: 'C.UTF-8', ...env } }, (erro, stdout, stderr) => {
      const codigo = erro ? (typeof (erro as { code?: unknown }).code === 'number' ? ((erro as { code: number }).code) : 124) : 0
      ok({ codigo, saida: `${stdout}${stderr}` })
    })
  })
}
const linhas = (s: string) => s.split('\n').map((l) => l.trimEnd()).filter(Boolean)
// O endereço do servidor de VPN não sai para a tela.
const semEndereco = (l: string) => l.replace(/\b\d{1,3}(\.\d{1,3}){3}:\d+\b/g, '<servidor>')

export function executorDeVerdade(raiz: string): ExecutorRede {
  const script = join(raiz, 'acessos', 'bin', 'vpn-openvpn3.sh')
  const snx = join(raiz, 'mikoshi-ponte', 'vpn.sh')
  const dispositivos = new Map<string, string>()
  return {
    async perfis() {
      const r = await rodar('openvpn3', ['configs-list'], 15_000)
      if (r.codigo !== 0) return []
      return linhas(r.saida)
        .filter((l) => !/^-+$/.test(l) && !/^Configuration Name/.test(l))
        .map((l) => l.split(/\s+/)[0]!)
        .filter((n) => PERFIL.test(n))
    },
    snxDisponivel: () => existsSync(snx),
    async dePe(cfg) {
      if (cfg.tipo === 'openvpn3') return /de pé\./.test((await rodar(script, [cfg.perfil!, 'estado'], 20_000)).saida)
      if (cfg.tipo === 'snx-rs') return (await rodar(snx, ['estado'], 20_000)).saida.trim() === 'conectada'
      return false
    },
    async subir(cfg, opcoes) {
      // O limite vai por VPN_LIMITE só no openvpn3; o vpn.sh do snx-rs tem o homem-morto fixo em 5 min (e o sudo -n não repassa env).
      const env: Record<string, string> = opcoes?.limiteS ? { VPN_LIMITE: String(opcoes.limiteS) } : {}
      const r = cfg.tipo === 'openvpn3' ? await rodar(script, [cfg.perfil!, 'subir'], 90_000, env) : await rodar('sudo', ['-n', snx, 'subir'], 90_000)
      return { ok: r.codigo === 0, linhas: linhas(r.saida).map(semEndereco).slice(-12) }
    },
    async descer(cfg) {
      const r = cfg.tipo === 'openvpn3' ? await rodar(script, [cfg.perfil!, 'descer'], 30_000) : await rodar('sudo', ['-n', snx, 'descer'], 30_000)
      return { linhas: linhas(r.saida).map(semEndereco).slice(-4) }
    },
    async trafego(cfg) {
      if (cfg.tipo === 'snx-rs') return lerTrafegoDe(INTERFACE_SNX)
      if (cfg.tipo !== 'openvpn3') return null
      // O nome da interface do openvpn3 muda a cada sessão (tun0, tun1…); o script o diz (ação `interface`). Guarda-se o nome
      // enquanto o contador dele lê; se a leitura falha, pergunta de novo (a sessão pode ter mudado).
      const chave = cfg.perfil!
      let dev = dispositivos.get(chave)
      let total = dev ? lerTrafegoDe(dev) : null
      if (total === null) {
        dev = (await rodar(script, [chave, 'interface'], 15_000)).saida.trim().split('\n')[0] ?? ''
        if (!dev) return null
        dispositivos.set(chave, dev)
        total = lerTrafegoDe(dev)
      }
      return total
    },
    tcp: (host, porta, ms) =>
      new Promise((ok) => {
        const s = connect({ host, port: porta })
        const fim = (v: boolean) => {
          s.destroy()
          ok(v)
        }
        s.setTimeout(ms, () => fim(false))
        s.once('connect', () => fim(true))
        s.once('error', () => fim(false))
      })
  }
}

const pastaVpn = (raiz: string, apelido: string) => join(raiz, 'acessos', apelido, 'vpn')
const arqConfig = (raiz: string, apelido: string) => join(pastaVpn(raiz, apelido), 'config.json')

function gravar600(arquivo: string, conteudo: string) {
  mkdirSync(join(arquivo, '..'), { recursive: true, mode: 0o700 })
  const tmp = `${arquivo}.tmp-${process.pid}`
  writeFileSync(tmp, conteudo, { mode: 0o600 })
  renameSync(tmp, arquivo)
}

export function lerConfigRede(raiz: string, apelido: string): ConfigRede {
  try {
    const j = JSON.parse(readFileSync(arqConfig(raiz, apelido), 'utf8')) as Partial<ConfigRede>
    return {
      tipo: TIPOS.includes(j.tipo as TipoVpn) ? (j.tipo as TipoVpn) : 'nenhuma',
      perfil: typeof j.perfil === 'string' && PERFIL.test(j.perfil) ? j.perfil : null,
      alvos: Array.isArray(j.alvos) ? j.alvos.filter((a): a is string => typeof a === 'string' && ALVO.test(a)) : [],
      ligarNaAtividade: j.ligarNaAtividade === true
    }
  } catch {
    return { tipo: 'nenhuma', perfil: null, alvos: [], ligarNaAtividade: false }
  }
}

export async function estadoRede(raiz: string, apelido: string, exec: ExecutorRede): Promise<EstadoRede> {
  const arq = arqConfig(raiz, apelido)
  return {
    ...lerConfigRede(raiz, apelido),
    perfis: await exec.perfis().catch(() => []),
    snxDisponivel: exec.snxDisponivel(),
    atualizadaEm: existsSync(arq) ? new Date(statSync(arq).mtimeMs).toISOString() : null
  }
}

export async function salvarRede(raiz: string, apelido: string, corpo: unknown, exec: ExecutorRede): Promise<{ ok: true } | Recusa> {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  if (!TIPOS.includes(c.tipo as TipoVpn)) return recusa(400, 'tipo-invalido', 'Tipo de VPN desconhecido.')
  const tipo = c.tipo as TipoVpn
  let perfil: string | null = null
  if (tipo === 'openvpn3') {
    if (typeof c.perfil !== 'string' || !PERFIL.test(c.perfil)) return recusa(400, 'perfil-invalido', 'Escolha o perfil do openvpn3.')
    if (!(await exec.perfis()).includes(c.perfil)) return recusa(400, 'perfil-inexistente', `O perfil ${c.perfil} não está importado no openvpn3 da VPS.`)
    perfil = c.perfil
  }
  if (tipo === 'snx-rs' && !exec.snxDisponivel()) return recusa(409, 'sem-snx', 'O vpn.sh da DKT não está na VPS (~/mikoshi-ponte/vpn.sh).')
  const brutos = Array.isArray(c.alvos) ? c.alvos : []
  if (brutos.length > 20) return recusa(400, 'alvos-demais', 'Até 20 endereços.')
  const alvos: string[] = []
  for (const a of brutos) {
    const t = typeof a === 'string' ? a.trim() : ''
    const m = ALVO.exec(t)
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 65535) return recusa(400, 'alvo-invalido', `"${String(a).slice(0, 60)}" não é host:porta (ex.: 192.168.2.89:22).`)
    if (!alvos.includes(t)) alvos.push(t)
  }
  // 13/12: quem não manda a opção (uma tela antiga, o celular) não a apaga: vale a que já estava gravada. Sem VPN, não há o que ligar.
  const ligarNaAtividade = tipo !== 'nenhuma' && (typeof c.ligarNaAtividade === 'boolean' ? c.ligarNaAtividade : lerConfigRede(raiz, apelido).ligarNaAtividade)
  gravar600(arqConfig(raiz, apelido), JSON.stringify({ tipo, perfil, alvos, ligarNaAtividade }, null, 2) + '\n')
  gravar600(join(pastaVpn(raiz, apelido), 'alvos'), `# host:porta que o "testar" confere (mantido pela mikoshi-web)\n${alvos.join('\n')}\n`)
  return { ok: true }
}

// Um teste por vez em cada projeto: dois cliques não sobem a VPN duas vezes.
const ocupados = new Set<string>()

/**
 * Roda `fn` com a VPN do projeto de pé: sobe antes e derruba depois (se já
 * estava de pé, deixa). As etapas vão para `etapas`, para a tela mostrar.
 */
export async function comRede<T>(raiz: string, apelido: string, exec: ExecutorRede, etapas: EtapaTeste[], fn: () => Promise<T>): Promise<{ ok: true; valor: T } | { ok: false; codigo: 'ocupado' | 'vpn' }> {
  if (ocupados.has(apelido)) return { ok: false, codigo: 'ocupado' }
  ocupados.add(apelido)
  try {
    const cfg = lerConfigRede(raiz, apelido)
    if (cfg.tipo === 'nenhuma') return { ok: true, valor: await fn() }
    const nome = cfg.tipo === 'openvpn3' ? `VPN ${cfg.perfil}` : 'VPN da DKT (snx-rs)'
    const ja = await exec.dePe(cfg)
    if (ja) etapas.push({ texto: `${nome} já estava de pé; fica como está.`, ok: null })
    else {
      const s = await exec.subir(cfg)
      for (const l of s.linhas) etapas.push({ texto: l, ok: null })
      if (!s.ok) {
        etapas.push({ texto: `${nome} não subiu.`, ok: false })
        await exec.descer(cfg).catch(() => undefined)
        return { ok: false, codigo: 'vpn' }
      }
      etapas.push({ texto: `${nome} de pé.`, ok: true })
    }
    try {
      return { ok: true, valor: await fn() }
    } finally {
      if (!ja) {
        const d = await exec.descer(cfg).catch(() => ({ linhas: ['não consegui derrubar; o desligamento automático derruba em até 5 min'] }))
        for (const l of d.linhas) etapas.push({ texto: l, ok: null })
      }
    }
  } finally {
    ocupados.delete(apelido)
  }
}

export async function testarRede(raiz: string, apelido: string, exec: ExecutorRede): Promise<{ ok: true; resultado: ResultadoRede } | Recusa> {
  if (!lerProjetos(raiz).some((p) => p.apelido === apelido)) return recusa(404, 'projeto-inexistente', 'Projeto não encontrado.')
  const cfg = lerConfigRede(raiz, apelido)
  if (cfg.tipo === 'nenhuma' && !cfg.alvos.length) return recusa(409, 'nada-a-testar', 'Escolha o tipo de VPN ou informe um endereço para testar.')
  const inicio = Date.now()
  const etapas: EtapaTeste[] = []
  let falhas = 0
  const r = await comRede(raiz, apelido, exec, etapas, async () => {
    for (const a of cfg.alvos) {
      const [, host, porta] = ALVO.exec(a)!
      const ok = await exec.tcp(host!, Number(porta), 5000)
      if (!ok) falhas++
      etapas.push({ texto: ok ? `${a} responde` : `${a} não respondeu em 5 s`, ok })
    }
    if (!cfg.alvos.length) etapas.push({ texto: 'nenhum endereço para conferir; testei só a VPN', ok: null })
  })
  if (!r.ok && r.codigo === 'ocupado') return recusa(409, 'ocupado', 'Já tem um teste rodando neste projeto. Espere ele terminar.')
  return { ok: true, resultado: { ok: r.ok && falhas === 0, etapas, ms: Date.now() - inicio } }
}
