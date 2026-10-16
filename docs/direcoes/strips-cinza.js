// Strips em escala de cinza: a mesma lógica da direção Strips, com a pasta de
// documentos numa gaveta que desliza sobre a mesa. O tema (mono ou papel) vem
// do atributo data-tema do <html>; o resto é igual nas duas versões.

const { esc, hora, dur, relogio, usd, md, diff, fases, agoraDe, transicao } = M
const estado = { slug: null, fase: null, doc: null, extras: {}, respondidas: {}, mudancas: {}, gaveta: false, quemAbriu: null }

const GRUPOS = [
  ['Esperam você', (a) => a.local === 'atividades' && (a.perguntaAberta || a.estado === 'aguardando-ok')],
  ['Em execução', (a) => a.local === 'atividades' && ['executando', 'spec'].includes(a.estado) && !a.perguntaAberta],
  ['Registradas', (a) => a.local === 'atividades' && a.estado === 'registrada'],
  ['Concluídas', (a) => a.local === 'backlog']
]
const siglas = { laboratorio: 'LAB', demo: 'DEM', dkt: 'DKT', ctrle2: 'CTE' }
const atual = (r) => (estado.mudancas[r.slug] ? { ...r, ...estado.mudancas[r.slug] } : r)
const espera = (r) => r.local === 'atividades' && (r.perguntaAberta || r.estado === 'aguardando-ok')

function fixosMini(slug) {
  const a = M.atividade(slug)
  return a ? fases(a).map((f) => `<i class="${f.estado === 'ok' ? 'ok' : f.estado === 'em-curso' ? 'curso' : ''}"></i>`).join('') : ''
}

function desenharBaia() {
  const todas = [...M.lista.emCurso, ...M.lista.backlog].map(atual)
  document.getElementById('baias').innerHTML = GRUPOS.map(([titulo, filtro]) => {
    const itens = todas.filter(filtro)
    return `<section class="grupo"><h2 class="grupo-titulo">${titulo}<b>${itens.length}</b></h2>
      ${itens.length ? `<ul>${itens.map((r) => `<li><button class="ficha ${espera(r) ? 'espera' : ''}" data-estado="${r.estado}" data-slug="${r.slug}" aria-current="${r.slug === estado.slug}" style="view-transition-name: ${r.slug === estado.slug ? 'l-' + r.slug : 'f-' + r.slug}">
          <span class="ind">${siglas[r.apelido] ?? r.apelido.slice(0, 3).toUpperCase()}<small>${r.fases.ok}/${r.fases.total}</small></span>
          <span class="nome"><strong>${esc(r.titulo)}</strong><span class="fixos">${fixosMini(r.slug)}</span></span>
          <span class="num"><b>${r.local === 'backlog' ? M.data(r.concluidaEm) : M.relativo(r.criadaEm)}</b>${usd(r.custo.totalUsd)}</span>
        </button></li>`).join('')}</ul>` : `<p class="vazio-baia">Nenhuma agora.</p>`}
    </section>`
  }).join('')
}

const tempo = (l) => (l.em ? Date.parse(l.em) : 0)
function linhasDe(a) {
  let ls = [...a.linhas, ...(estado.extras[a.resumo.slug] || [])].map((l, i) => [l, i]).sort((x, y) => tempo(x[0]) - tempo(y[0]) || x[1] - y[1]).map((x) => x[0])
  if (estado.respondidas[a.resumo.slug]) ls = ls.filter((l) => l.tipo !== 'pergunta')
  return ls
}
const perguntaDe = (a) => (estado.respondidas[a.resumo.slug] ? null : a.pergunta)
const docsDe = (a) => a.documentos.filter((d) => a.conteudos[d.caminho] != null)

function desenharTrabalho() {
  const el = document.getElementById('trabalho')
  const a = M.atividade(estado.slug)
  const r = atual(a.resumo)
  const fs = fases(a)
  const total = fs.reduce((s, f) => s + (f.ms ?? 0), 0)
  const p = perguntaDe(a)
  const ag = agoraDe(a, estado.extras[r.slug] || [])
  const vivo = r.local === 'atividades' && r.estado === 'executando'
  const nDocs = docsDe(a).length

  const cab = `<header class="cab">
    <div class="ficha-grande ${p ? 'espera' : ''}" data-estado="${r.estado}" style="view-transition-name: f-${r.slug}">
      <div class="ind">${siglas[r.apelido] ?? '—'}<small>${esc(M.PROJETO[r.apelido] ?? r.apelido)}</small></div>
      <div><h1>${esc(r.titulo)}</h1><div class="sub">${esc(M.ESTADO[r.estado])} · ${esc(r.slug)}</div></div>
      <div class="campo"><span>Tempo</span><b data-relogio-atividade>${relogio(M.duracaoDe(a))}</b></div>
      <div class="campo"><span>Custo</span><b>${usd(r.custo.totalUsd)}</b></div>
      <div class="campo"><span>Critérios</span><b>${r.criterios || '—'}</b></div>
    </div>
    <button class="chamar-pasta" data-chamar-pasta aria-expanded="${estado.gaveta}" aria-controls="gaveta"><strong>Documentos<kbd>D</kbd></strong><span>${nDocs} ${nDocs === 1 ? 'arquivo' : 'arquivos'}</span></button>
  </header>`

  let foco = ''
  const agoraCompacta = vivo && ag.fase ? `<section class="agora compacta" aria-live="polite"><div class="rotulo"><span class="ponto"></span>Agora</div><div class="oque"><strong>Fase ${ag.fase.numero} · ${esc(ag.fase.nome)}</strong><p id="agora-passo">${passo(ag)}</p></div><div class="tempo"><span data-relogio-fase>${relogio(M.agora() - Date.parse(ag.fase.inicio))}</span></div></section>` : ''
  if (p && p.tipo === 'gate-plano') foco = agoraCompacta + pedidoGate(p)
  else if (p) foco = agoraCompacta + pedidoPergunta(p)
  else if (vivo && ag.fase) {
    foco = `<section class="agora" aria-live="polite"><div class="rotulo"><span class="ponto"></span>Agora</div>
      <div class="oque"><strong>Fase ${ag.fase.numero} · ${esc(ag.fase.nome)}</strong><p id="agora-passo">${passo(ag)}</p></div>
      <div class="tempo"><span data-relogio-fase>${relogio(M.agora() - Date.parse(ag.fase.inicio))}</span><small>nesta fase</small></div></section>`
  }

  const rota = fs.length
    ? `<nav class="rota" aria-label="Fases">${fs.map((f) => `<div class="fixo ${f.estado === 'em-curso' ? 'curso' : f.estado === 'pendente' ? 'pendente' : 'feito'}${estado.fase === f.numero ? ' ativo' : ''}"><button class="fixo-alvo" data-fase="${f.numero}" aria-pressed="${estado.fase === f.numero}" title="Mostrar só a fase ${f.numero} na frequência">
        <span class="n">${f.numero}<span class="tags">${f.tentativa > 1 ? `<span class="tag">T${f.tentativa}</span>` : ''}${f.acrescentada ? '<span class="tag">+</span>' : ''}</span></span>
        <span class="t">${esc(f.nome)}</span>
        <span class="d"><span>${f.estado === 'ok' ? (f.codigo === 0 ? 'passou' : 'ok') : f.estado === 'em-curso' ? 'em curso' : 'pendente'}</span><span>${f.ms != null ? relogio(f.ms) : '—'}</span></span>
      </button>${a.conteudos[`fases/fase-${f.numero}.diff`] != null ? `<button class="ver" data-ver-diff="${f.numero}">ver diff</button>` : ''}</div>`).join('')}<div class="fixo total"><span class="n">Total</span><span></span><span class="d">${relogio(total)}</span></div></nav>`
    : ''

  const filtro = estado.fase ? `<span class="filtro">só a fase ${estado.fase}<button data-limpar>ver tudo</button></span>` : `<span class="filtro">${linhasDe(a).length} registros</span>`
  el.innerHTML = cab + foco + rota + `<div class="freq-cab"><h2>Frequência</h2>${filtro}</div><div class="freq" id="freq">${frequencia(a)}</div>`
  const fq = document.getElementById('freq')
  fq.scrollTop = estado.fase ? 0 : fq.scrollHeight
}

function passo(ag) {
  const f = ag.ultimaFerr?.itens.at(-1)
  if (ag.ultimo?.tipo === 'ferramentas' && f) return `${M.ATOR[ag.ultimo.ator]}: <code>${esc(f.alvo || f.nome)}</code>`
  return ag.ultimaFala ? `${M.ATOR[ag.ultimaFala.ator]}: ${esc(ag.ultimaFala.texto.replace(/[#*`]/g, '').slice(0, 160))}` : ''
}

function pedidoGate(p) {
  const decisoes = (p.decisoes || []).map((d) => `<li>${md(d).replace(/^<p>|<\/p>\s*$/g, '')}</li>`).join('')
  return `<section class="pedido" aria-live="polite"><div class="rotulo">Pede o seu ok</div><div class="corpo">
    <div class="texto">${md(p.texto)}</div>
    ${decisoes ? `<div><div class="quem">Decidiu sem você</div><ul class="decisoes">${decisoes}</ul></div>` : ''}
    <textarea class="comentario" id="comentario" placeholder="Para devolver o plano, diga o que mudar."></textarea>
    <div class="acoes"><button class="botao principal" data-gate="aprovar">Aprovar plano</button><button class="botao" data-gate="devolver" disabled>Devolver com comentário</button></div>
  </div></section>`
}
function pedidoPergunta(p) {
  return `<section class="pedido" aria-live="polite"><div class="rotulo">Pergunta</div><div class="corpo">
    <div class="texto">${md(p.texto)}</div>
    <div class="acoes">${(p.opcoes || []).map((o) => `<button class="botao ${o === p.recomendacao ? 'principal' : ''}" data-opcao="${esc(o)}">${esc(o)}${o === p.recomendacao ? '<span class="rec">recomendada</span>' : ''}</button>`).join('')}</div>
  </div></section>`
}

function frequencia(a) {
  const ls = linhasDe(a).filter((l) => !estado.fase || l.fase === estado.fase)
  if (!ls.length) return `<div class="vazio"><strong>${a.resumo.estado === 'registrada' ? 'Registrada, ainda sem rodar.' : 'Nada nesta frequência ainda.'}</strong>${a.resumo.estado === 'registrada' ? 'Ela nasceu de um achado de outra atividade e espera a vez. A SPEC está nos documentos.' : 'Quando a Arquiteta começar, cada passo aparece aqui.'}</div>`
  return `<ol>${ls.map((l) => linha(l)).join('')}</ol>`
}

function linha(l, nova = false) {
  return linhaHtml(l).replace(/^<li class="/, `<li data-em="${tempo(l)}" class="${nova ? 'nova ' : ''}`)
}
function linhaHtml(l) {
  const h = `<span class="h">${hora(l.em)}</span>`
  const pista = (ator) => `<span class="pistas"><i class="${ator}"></i></span>`
  switch (l.tipo) {
    case 'fase-inicio':
      return `<li class="separador">Fase ${l.fase} · ${esc(l.nome)} ${l.tentativa > 1 ? `<small>tentativa ${l.tentativa}</small>` : ''}<small>${hora(l.em)}</small></li>`
    case 'fala':
      return `<li class="linha">${h}${pista(l.ator)}<div class="c"><div class="quem">${M.ATOR[l.ator]}</div><div class="fala ${l.marco ? 'marco' : ''}">${md(l.texto)}</div></div></li>`
    case 'ferramentas':
      return `<li class="linha">${h}${pista(l.ator)}<div class="c"><details class="ferrs"><summary>${M.ATOR[l.ator]} · ${l.itens.length} ${l.itens.length === 1 ? 'passo' : 'passos'}: <span style="font-family:var(--mono);font-size:12px">${esc(l.itens.at(-1).alvo || l.itens.at(-1).nome)}</span></summary><ul>${l.itens.map((i) => `<li><b>${esc(i.nome)}</b><span>${esc(i.alvo)}</span></li>`).join('')}</ul></details></div></li>`
    case 'fase-fim':
      return `<li class="linha">${h}${pista('executor')}<div class="c resultado"><span class="sel ${l.codigo === 0 ? 'ok' : 'falhou'}">${l.codigo === 0 ? 'PASSOU' : l.codigo == null ? 'SEM TESTE' : 'FALHOU'}</span><span>Teste da fase ${l.fase}: <code>${esc(l.comando ?? '—')}</code></span><span class="m">${dur(l.ms)} · ${usd(l.custoUsd)}</span></div></li>`
    case 'gate':
      return `<li class="linha">${h}${pista('arquiteta')}<div class="c"><div class="quem">Jean</div><div class="fala marco">${l.aprovado ? 'Plano aprovado' : 'Plano devolvido'}${l.previa ? ' antes de começar (/exec-plan)' : ''}.</div></div></li>`
    case 'pergunta':
      return `<li class="linha">${h}${pista('arquiteta')}<div class="c pergunta-linha"><div class="quem">Arquiteta perguntou</div><div class="fala">${md(l.texto)}</div>${estado.slug && !estado.respondidas[estado.slug] && M.atividade(estado.slug).pergunta?.id === l.perguntaId ? '<div class="aberta">aberta, responda acima</div>' : ''}</div></li>`
    case 'resposta':
      return `<li class="linha">${h}${pista('arquiteta')}<div class="c"><div class="quem">Jean respondeu</div><div class="fala marco">${esc(l.texto)}</div></div></li>`
    case 'review':
      return `<li class="linha">${h}${pista('revisor')}<div class="c review-linha"><div class="quem">Revisor · ${l.final ? (l.sintese ? 'review final, síntese' : 'review final') : 'review da fase'}</div>${l.achados ? `<b>${l.achados.bloqueia}</b> bloqueia · <b>${l.achados.corrige}</b> corrige · <b>${l.achados.nit}</b> nit` : ''} <span class="m">${dur(l.ms)}</span></div></li>`
    case 'conclusao':
      return `<li class="linha">${h}${pista('arquiteta')}<div class="c"><div class="boletim">${md(l.texto)}${l.custo ? `<p><code>fases ${usd(l.custo.fases)} · condução ${usd(l.custo.conducao)} · total ${usd(l.custo.total)}</code></p>` : ''}</div></div></li>`
  }
  return ''
}

// ------------------------------------------------ gaveta de documentos
function desenharGaveta() {
  const el = document.getElementById('gaveta')
  const a = M.atividade(estado.slug)
  const docs = docsDe(a)
  if (!estado.doc || a.conteudos[estado.doc] == null) estado.doc = docs[0]?.caminho ?? null
  el.innerHTML = `<div class="gaveta-cab"><h2>Documentos<span class="sub">${esc(a.resumo.titulo)}</span></h2><button class="fechar" data-fechar-gaveta>Fechar<kbd>Esc</kbd></button></div>
    <nav class="indice">${docs.map((d) => `<button data-doc="${d.caminho}" aria-pressed="${d.caminho === estado.doc}">${esc(M.nomeDoc(d.caminho))}</button>`).join('')}</nav>
    <div class="leitor" id="leitor">${leitor(a)}</div>`
}

function leitor(a) {
  const c = estado.doc
  if (!c) return '<p class="vazio" style="margin:0">Sem documentos ainda.</p>'
  const texto = a.conteudos[c]
  const d = a.documentos.find((x) => x.caminho === c)
  const meta = `<div class="meta"><span>${esc(c)}</span><span>${(d.bytes / 1024).toFixed(1)} KB</span></div>`
  if (d.tipo === 'diff') {
    const st = M.diffStat(texto)
    return meta + `<div class="diff"><div class="meta"><span>+${st.mais}</span><span>−${st.menos}</span><span>${st.arquivos.length} arquivo(s)</span></div>${diff(texto).map((l) =>
      l.t === 'arquivo' ? `<div class="arq">${esc(l.s)}</div>` : l.t === 'trecho' ? `<div class="trecho">${esc(l.s) || '·'}</div>` : `<div class="l ${l.t}"><i>${l.b ?? l.a ?? ''}</i><b>${l.t === 'mais' ? '+' : l.t === 'menos' ? '−' : ''}</b><span>${esc(l.s)}</span></div>`).join('')}</div>`
  }
  return meta + `<div class="doc">${md(texto)}</div>`
}

function abrirGaveta(doc) {
  const a = M.atividade(estado.slug)
  if (!doc && estado.fase && a.conteudos[`fases/fase-${estado.fase}.diff`] != null) doc = `fases/fase-${estado.fase}.diff`
  if (doc) estado.doc = doc
  estado.quemAbriu = document.activeElement
  estado.gaveta = true
  desenharGaveta()
  document.getElementById('mesa').classList.add('gaveta-aberta')
  document.getElementById('mesa').inert = true
  document.querySelector('[data-chamar-pasta]')?.setAttribute('aria-expanded', 'true')
  requestAnimationFrame(() => document.querySelector('#gaveta .fechar')?.focus())
}
function fecharGaveta() {
  if (!estado.gaveta) return
  estado.gaveta = false
  const mesa = document.getElementById('mesa')
  mesa.classList.remove('gaveta-aberta')
  mesa.inert = false
  document.querySelector('[data-chamar-pasta]')?.setAttribute('aria-expanded', 'false')
  // O foco volta para quem abriu (o botão ou a fase); aberta pela tecla D, volta para o botão.
  const q = estado.quemAbriu
  const destino = q && q !== document.body && document.contains(q) && !q.closest('#gaveta') ? q : document.querySelector('[data-chamar-pasta]')
  destino?.focus()
}

function abrir(slug) {
  if (!M.temDetalhe(slug)) return
  fecharGaveta()
  transicao(() => {
    estado.slug = slug
    estado.fase = null
    estado.doc = null
    desenharBaia()
    desenharTrabalho()
  })
}

// ------------------------------------------------ eventos
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-chamar-pasta]')) return estado.gaveta ? fecharGaveta() : abrirGaveta()
  if (e.target.closest('[data-fechar-gaveta]') || e.target.closest('.veu')) return fecharGaveta()
  const f = e.target.closest('.ficha')
  if (f) return abrir(f.dataset.slug)
  const vd = e.target.closest('[data-ver-diff]')
  if (vd) return abrirGaveta(`fases/fase-${vd.dataset.verDiff}.diff`)
  const fx = e.target.closest('.fixo-alvo[data-fase]')
  if (fx) {
    const n = Number(fx.dataset.fase)
    const a = M.atividade(estado.slug)
    // A View Transition roda o update depois da foto: decidir antes.
    const nova = estado.fase === n ? null : n
    void a
    return transicao(() => {
      estado.fase = nova
      desenharTrabalho()
    })
  }
  if (e.target.closest('[data-limpar]')) return transicao(() => { estado.fase = null; desenharTrabalho() })
  const d = e.target.closest('[data-doc]')
  if (d) return transicao(() => { estado.doc = d.dataset.doc; desenharGaveta() })
  const op = e.target.closest('[data-opcao]')
  if (op) return responder(op.dataset.opcao, false)
  const g = e.target.closest('[data-gate]')
  if (g) {
    const aprovar = g.dataset.gate === 'aprovar'
    const texto = aprovar ? 'Plano aprovado pela tela.' : document.getElementById('comentario').value.trim()
    if (!aprovar && !texto) return
    responder(texto, true, aprovar)
  }
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'comentario') document.querySelector('[data-gate="devolver"]').disabled = !e.target.value.trim()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return fecharGaveta()
  const digitando = e.target.closest?.('textarea, input, [contenteditable]')
  if (!digitando && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'd') {
    e.preventDefault()
    estado.gaveta ? fecharGaveta() : abrirGaveta()
  }
})

function responder(texto, gate, aprovado = true) {
  const slug = estado.slug
  const em = new Date(M.agora()).toISOString()
  transicao(() => {
    estado.respondidas[slug] = true
    estado.extras[slug] = [...(estado.extras[slug] || []), gate ? { tipo: 'gate', em, aprovado, texto, previa: false } : { tipo: 'resposta', em, texto, aprovado: true }]
    estado.mudancas[slug] = { perguntaAberta: null, ...(gate && aprovado ? { estado: 'executando' } : {}) }
    desenharBaia()
    desenharTrabalho()
  })
}

M.replay((l) => {
  const slug = M.VIVA
  estado.extras[slug] = [...(estado.extras[slug] || []), l]
  if (estado.slug !== slug) return
  const fq = document.getElementById('freq')
  const noFim = fq && fq.scrollHeight - fq.scrollTop - fq.clientHeight < 80
  const ol = fq?.querySelector('ol')
  if (ol && !estado.fase) {
    const depois = [...ol.children].find((li) => Number(li.dataset.em) > tempo(l))
    depois ? depois.insertAdjacentHTML('beforebegin', linha(l, true)) : ol.insertAdjacentHTML('beforeend', linha(l, true))
  }
  const p = document.getElementById('agora-passo')
  if (p) p.innerHTML = passo(agoraDe(M.atividade(slug), estado.extras[slug]))
  if (noFim && fq) fq.scrollTo({ top: fq.scrollHeight, behavior: M.reduz.matches ? 'auto' : 'smooth' })
})

setInterval(() => {
  document.getElementById('relogio').textContent = hora(new Date(M.agora()).toISOString())
  const a = estado.slug && M.atividade(estado.slug)
  if (!a || a.resumo.local !== 'atividades') return
  const t = document.querySelector('[data-relogio-atividade]')
  if (t) t.textContent = relogio(M.duracaoDe(a))
  const f = document.querySelector('[data-relogio-fase]')
  const ag = agoraDe(a)
  if (f && ag.fase) f.textContent = relogio(M.agora() - Date.parse(ag.fase.inicio))
}, 1000)

abrir(M.VIVA)
