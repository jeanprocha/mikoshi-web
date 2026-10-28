import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export type Config = {
  /** Onde a Arquiteta guarda tudo: na VPS é o HOME do jean. Nas fixtures, `fixtures/raiz`. */
  raiz: string
  porta: number
  /** Sempre loopback: o acesso de fora é pelo túnel SSH (PLANO-V1 §2). */
  host: string
  /** Pasta do front compilado; `null` enquanto não existe (fases 0 e 1). */
  pastaWeb: string | null
  /** G30: as referências do modo teste (`<referencia>/{pedido.md,gabarito.json}`). Ausente: `<raiz>/mikoshi-ponte/referencias` (na VPS, `~/mikoshi-ponte/referencias`). */
  referencias?: string
  /** G30: a régua das rodadas de teste (`<referencia>/{REGUA.md,rodada-N/…}`). Ausente: `<raiz>/regua` (na VPS, `~/regua`). */
  regua?: string
}

export function lerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const raiz = resolve(env.MIKOSHI_RAIZ ?? homedir())
  const porta = Number(env.MIKOSHI_PORTA ?? 47840)
  if (!Number.isInteger(porta) || porta < 0 || porta > 65535) throw new Error(`MIKOSHI_PORTA inválida: ${env.MIKOSHI_PORTA}`)
  const web = resolve(env.MIKOSHI_WEB ?? 'web/dist')
  return {
    raiz,
    porta,
    host: env.MIKOSHI_HOST ?? '127.0.0.1',
    pastaWeb: existsSync(join(web, 'index.html')) ? web : null,
    ...(env.MIKOSHI_REFERENCIAS ? { referencias: resolve(env.MIKOSHI_REFERENCIAS) } : {}),
    ...(env.MIKOSHI_REGUA ? { regua: resolve(env.MIKOSHI_REGUA) } : {})
  }
}

/** A pasta das referências do modo teste: a da configuração, ou a da ponte na raiz. */
export const pastaDasReferencias = (c: Pick<Config, 'raiz' | 'referencias'>) => c.referencias ?? join(c.raiz, 'mikoshi-ponte', 'referencias')
/** A pasta da régua: a da configuração, ou `regua/` na raiz. */
export const pastaDaRegua = (c: Pick<Config, 'raiz' | 'regua'>) => c.regua ?? join(c.raiz, 'regua')

/** As três pastas da Arquiteta que a plataforma lê. Escritas só em `sessoes/`: a resposta (fase 5) e, ao abrir atividade, o pedido e a sessão do projeto (fase 7). */
export function caminhos(raiz: string) {
  return {
    atividades: join(raiz, 'atividades'),
    backlog: join(raiz, 'backlog'),
    sessoes: join(raiz, 'mikoshi-ponte', 'sessoes')
  }
}
