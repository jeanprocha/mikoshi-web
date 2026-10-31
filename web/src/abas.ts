// As abas de cada workstation (um projeto), como as de um navegador.
//
// Quais abas aparecem:
//   - as que o Jean abriu (clicando numa atividade), na ordem em que abriu;
//   - toda atividade em curso do projeto, sozinha, a menos que ele a tenha
//     fechado. Fechada, ela volta sozinha quando passa a esperar o Jean de um
//     jeito novo (outra pergunta, ou o ok do plano), para nada que pede você
//     ficar escondido.
// A Configuração também é uma aba que se abre (pelo atalho da Visão geral ou
// pelo endereço) e se fecha no ×.
// A memória (abertas, fechadas, a Configuração e a última aba vista) fica no navegador, por
// projeto. Sem armazenamento, vale só enquanto a página estiver aberta.

import { useState } from 'react'
import type { Resumo } from '../../compartilhado/tipos.ts'
import type { Lista } from './dados.ts'
import { pede } from './Ficha.tsx'
import type { Rota } from './navegacao.ts'

/** `geral` é a Visão geral, `conversa` a Conversa (fixa, 30/10), `config` a Configuração, `nova` o "+"; o resto é o slug de uma atividade. */
export type Ativa = 'geral' | 'conversa' | 'config' | 'nova' | string

type Memoria = { abertas: string[]; fechadas: Record<string, string>; ultima: Ativa; config: boolean }

const vazia = (): Memoria => ({ abertas: [], fechadas: {}, ultima: 'geral', config: false })
const chave = (apelido: string) => `mikoshi-web:abas:${apelido}`
const emMemoria = new Map<string, Memoria>()

function ler(apelido: string): Memoria {
  const local = emMemoria.get(apelido)
  if (local) return local
  let m = vazia()
  try {
    const cru = localStorage.getItem(chave(apelido))
    if (cru) {
      const j = JSON.parse(cru) as Partial<Memoria>
      m = {
        abertas: Array.isArray(j.abertas) ? j.abertas.filter((s): s is string => typeof s === 'string') : [],
        fechadas: j.fechadas && typeof j.fechadas === 'object' ? (j.fechadas as Record<string, string>) : {},
        ultima: typeof j.ultima === 'string' ? j.ultima : 'geral',
        config: j.config === true
      }
    }
  } catch {
    /* armazenamento indisponível ou corrompido: começa vazia */
  }
  emMemoria.set(apelido, m)
  return m
}

function gravar(apelido: string, m: Memoria) {
  emMemoria.set(apelido, m)
  try {
    localStorage.setItem(chave(apelido), JSON.stringify(m))
  } catch {
    /* sem armazenamento: fica só em memória */
  }
}

/** O que a atividade pede agora: muda quando chega outra pergunta ou o ok do plano. */
const pedidoDe = (a: Resumo) => (pede(a) ? `${a.estado}|${a.perguntaAberta?.id ?? ''}` : '')

/** As abas da workstation, na ordem da barra. */
export function abasDe(apelido: string, lista: Lista | null): Resumo[] {
  if (!lista) return []
  const m = ler(apelido)
  const deste = new Map([...lista.emCurso, ...lista.backlog].filter((a) => a.apelido === apelido).map((a) => [a.slug, a]))
  const abas = m.abertas.map((s) => deste.get(s)).filter((a): a is Resumo => !!a)
  const ja = new Set(abas.map((a) => a.slug))
  const sozinhas = lista.emCurso
    .filter((a) => a.apelido === apelido && !ja.has(a.slug))
    .filter((a) => !(a.slug in m.fechadas) || (pede(a) && pedidoDe(a) !== m.fechadas[a.slug]))
    .sort((x, y) => Date.parse(x.criadaEm) - Date.parse(y.criadaEm))
  return [...abas, ...sozinhas]
}

/** Para onde ir ao entrar numa workstation: a última aba vista, se ainda existe. */
export function rotaDaWorkstation(apelido: string, lista: Lista | null): Rota {
  const u = ler(apelido).ultima
  if (u === 'nova') return { tipo: 'nova', apelido }
  if (u === 'conversa') return { tipo: 'conversa', apelido }
  if (u === 'config' && ler(apelido).config) return { tipo: 'config', apelido }
  if (u !== 'geral' && u !== 'config' && abasDe(apelido, lista).some((a) => a.slug === u)) return { tipo: 'atividade', slug: u }
  return { tipo: 'projeto', apelido }
}

export function useAbas(apelido: string | null, lista: Lista | null) {
  const [, setVersao] = useState(0)
  const mudar = (fn: (m: Memoria) => Memoria) => {
    if (!apelido) return
    gravar(apelido, fn(ler(apelido)))
    setVersao((v) => v + 1)
  }
  return {
    abas: apelido ? abasDe(apelido, lista) : [],
    /** A aba Configuração está na barra. */
    config: apelido ? ler(apelido).config : false,
    abrirConfig() {
      if (apelido && !ler(apelido).config) mudar((m) => ({ ...m, config: true }))
    },
    fecharConfig() {
      mudar((m) => ({ ...m, config: false, ultima: m.ultima === 'config' ? 'geral' : m.ultima }))
    },
    /** Abre (ou traz de volta) a aba de uma atividade. */
    abrir(slug: string) {
      if (!apelido) return
      // As abas que já estão na barra (inclusive as que entraram sozinhas)
      // ficam onde estão; a nova vai para o fim, como no navegador.
      const naBarra = abasDe(apelido, lista).map((a) => a.slug)
      mudar((m) => {
        const { [slug]: _, ...fechadas } = m.fechadas
        return { ...m, fechadas, abertas: naBarra.includes(slug) ? naBarra : [...naBarra, slug] }
      })
    },
    /** Fecha a aba; uma atividade em curso volta sozinha se passar a pedir você de um jeito novo. */
    fechar(a: Resumo) {
      mudar((m) => ({ ...m, abertas: m.abertas.filter((s) => s !== a.slug), fechadas: { ...m.fechadas, [a.slug]: pedidoDe(a) } }))
    },
    lembrar(ativa: Ativa) {
      if (apelido && ler(apelido).ultima !== ativa) mudar((m) => ({ ...m, ultima: ativa }))
    }
  }
}
