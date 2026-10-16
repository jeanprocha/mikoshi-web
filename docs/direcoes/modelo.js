// Núcleo compartilhado das três direções visuais (fase 2 do PLANO-V1).
// Só dados e formatação: cada direção desenha a própria tela. Lê window.DADOS
// (dados.js, gerado das fixtures) e expõe window.M.

(function () {
  const D = window.DADOS
  const reduz = matchMedia('(prefers-reduced-motion: reduce)')

  const ESTADO = {
    registrada: 'Registrada',
    spec: 'Escrevendo a SPEC',
    'aguardando-ok': 'Esperando o seu ok',
    executando: 'Executando',
    concluida: 'Concluída',
    cancelada: 'Cancelada'
  }
  const ATOR = { arquiteta: 'Arquiteta', executor: 'Executor', revisor: 'Revisor', jean: 'Jean', sistema: 'Sistema' }
  const PROJETO = { laboratorio: 'Laboratório', demo: 'Demo', dkt: 'DKT', ctrle2: 'Ctrl-e' }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  const dois = (n) => String(n).padStart(2, '0')

  function hora(iso, segundos = true) {
    if (!iso) return ''
    const d = new Date(iso)
    return `${dois(d.getHours())}:${dois(d.getMinutes())}${segundos ? ':' + dois(d.getSeconds()) : ''}`
  }
  function dur(ms) {
    if (ms == null || !isFinite(ms)) return '—'
    const s = Math.max(0, Math.round(ms / 1000))
    if (s < 60) return `${s} s`
    const m = Math.floor(s / 60)
    if (m < 60) return `${m} min ${dois(s % 60)} s`
    return `${Math.floor(m / 60)} h ${dois(m % 60)} min`
  }
  function relogio(ms) {
    const s = Math.max(0, Math.floor((ms ?? 0) / 1000))
    const h = Math.floor(s / 3600)
    return `${h ? dois(h) + ':' : ''}${dois(Math.floor(s / 60) % 60)}:${dois(s % 60)}`
  }
  const usd = (n) => (n == null ? '—' : 'US$ ' + n.toFixed(2).replace('.', ','))
  function data(iso) {
    if (!iso) return ''
    const d = new Date(iso)
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '')
  }

  // Relógio virtual: a atividade viva "acontece agora". O instante zero é o
  // último evento real dela; o relógio anda com o tempo desde que a página abriu.
  const viva = D.atividades['laboratorio-2026-10-16-tarefas-vencidas-simulada']
  const ultimoReal = Math.max(...viva.linhas.map((l) => Date.parse(l.em || 0)).filter(isFinite))
  const abriu = performance.now()
  const agora = () => ultimoReal + (performance.now() - abriu)
  function relativo(iso) {
    const ms = agora() - Date.parse(iso)
    if (ms < 60000) return 'agora'
    const m = Math.round(ms / 60000)
    if (m < 60) return `há ${m} min`
    const h = Math.round(m / 60)
    if (h < 48) return `há ${h} h`
    return `há ${Math.round(h / 24)} dias`
  }

  function md(texto) {
    if (!window.marked) return `<pre>${esc(texto)}</pre>`
    return window.marked.parse(String(texto ?? ''), { gfm: true, breaks: false })
  }

  /** Diff unificado em linhas tipadas. */
  function diff(texto) {
    const r = []
    let a = 0
    let b = 0
    for (const s of String(texto ?? '').split('\n')) {
      if (s.startsWith('diff --git')) r.push({ t: 'arquivo', s: s.replace(/^diff --git a\/(\S+) b\/\S+$/, '$1') })
      else if (s.startsWith('index ') || s.startsWith('--- ') || s.startsWith('+++ ') || s.startsWith('new file') || s.startsWith('deleted file')) continue
      else if (s.startsWith('@@')) {
        const m = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(s)
        a = m ? Number(m[1]) : 0
        b = m ? Number(m[2]) : 0
        r.push({ t: 'trecho', s: s.replace(/^@@[^@]*@@ ?/, '') })
      } else if (s.startsWith('+')) r.push({ t: 'mais', s: s.slice(1), b: b++ })
      else if (s.startsWith('-')) r.push({ t: 'menos', s: s.slice(1), a: a++ })
      else if (s !== '' || r.length) r.push({ t: 'ctx', s: s.slice(1), a: a++, b: b++ })
    }
    return r
  }
  function diffStat(texto) {
    let mais = 0
    let menos = 0
    const arquivos = new Set()
    for (const l of diff(texto)) {
      if (l.t === 'mais') mais++
      else if (l.t === 'menos') menos++
      else if (l.t === 'arquivo') arquivos.add(l.s)
    }
    return { mais, menos, arquivos: [...arquivos] }
  }

  /** As fases do atividade.json com as medidas tiradas do histórico. */
  function fases(a) {
    return a.atividade.fases.map((f) => {
      const m = a.medidas[String(f.numero)] || {}
      return {
        numero: f.numero,
        nome: f.nome,
        estado: f.estado,
        tentativa: m.tentativa || f.tentativa || 1,
        modelo: String(f.modelo || '').replace('claude-', '').replace(/-(\d)$/, ' $1'),
        atende: f.atende || [],
        teste: f.teste || '',
        instrucao: f.instrucao || '',
        depende: f.depende || [],
        acrescentada: Boolean(f.acrescentadaEm),
        inicio: m.inicio || null,
        ms: m.ms ?? null,
        custoUsd: m.custoUsd ?? null,
        codigo: m.codigo ?? null,
        diff: a.conteudos[`fases/fase-${f.numero}.diff`] ?? null
      }
    })
  }

  /** O que ela está fazendo agora: a fase em curso e o último passo. */
  function agoraDe(a, extras = []) {
    const fs = fases(a)
    const fase = fs.find((f) => f.estado === 'em-curso') || null
    const linhas = [...a.linhas, ...extras]
    const ultimo = [...linhas].reverse().find((l) => l.tipo !== 'pergunta') || null
    const ultimaFala = [...linhas].reverse().find((l) => l.tipo === 'fala') || null
    const ultimaFerr = [...linhas].reverse().find((l) => l.tipo === 'ferramentas') || null
    return { fase, ultimo, ultimaFala, ultimaFerr, pergunta: a.pergunta }
  }

  function inicioDe(a) {
    const l = a.linhas.find((x) => x.em)
    return l ? l.em : a.atividade.criadaEm
  }
  function duracaoDe(a) {
    const fim = a.atividade.concluidaEm ? Date.parse(a.atividade.concluidaEm) : a.resumo.local === 'atividades' && a.linhas.length ? agora() : null
    return fim ? fim - Date.parse(inicioDe(a)) : null
  }

  /** Muda o DOM dentro de uma View Transition, quando o navegador e a preferência permitem. */
  // A primeira renderização é direta: carregar a página não anima (o produto
  // abre numa tarefa). Aba invisível também não anima: sem quadros, a View
  // Transition fica presa na foto antiga. `?sem-transicao` desliga tudo, para
  // capturas de tela.
  let primeira = true
  const desligada = new URLSearchParams(location.search).has('sem-transicao')
  if (desligada) {
    const s = document.createElement('style')
    s.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }'
    document.head.append(s)
  }
  function transicao(fn, tipos = []) {
    if (primeira) {
      primeira = false
      return fn()
    }
    if (!document.startViewTransition || reduz.matches || desligada || document.visibilityState !== 'visible') return fn()
    try {
      return document.startViewTransition({ update: fn, types: tipos })
    } catch {
      return document.startViewTransition(fn)
    }
  }

  /** Toca o resto da fase 4 da viva, uma linha por intervalo. */
  function replay(aoLinha, intervalo = 2600) {
    let i = 0
    const t = setInterval(() => {
      if (i >= D.replay.length) return clearInterval(t)
      aoLinha(D.replay[i++], i === D.replay.length)
    }, intervalo)
    return () => clearInterval(t)
  }

  function nomeDoc(c) {
    const m = /^fases\/(fase|review)-(\d+)\.(\w+)$/.exec(c)
    if (m) return m[1] === 'fase' ? `Fase ${m[2]} · diff` : `Fase ${m[2]} · review`
    if (c === 'historico.md') return 'Histórico'
    if (c === 'JUIZ.md') return 'Juízo'
    if (c === 'fases/achados.jsonl') return 'Achados'
    if (c === 'atividade.json') return 'atividade.json'
    return c.replace(/\.md$/, '')
  }

  window.M = {
    D,
    lista: D.lista,
    atividade: (slug) => D.atividades[slug],
    temDetalhe: (slug) => Boolean(D.atividades[slug]),
    ESTADO,
    ATOR,
    PROJETO,
    esc,
    hora,
    dur,
    relogio,
    usd,
    data,
    agora,
    relativo,
    md,
    diff,
    diffStat,
    fases,
    agoraDe,
    inicioDe,
    duracaoDe,
    transicao,
    replay,
    nomeDoc,
    reduz,
    VIVA: 'laboratorio-2026-10-16-tarefas-vencidas-simulada'
  }
})()
