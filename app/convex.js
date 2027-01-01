import { html, fmt, ico, selector, pageLinks, empty, time, link } from './view.js'
import { href, normalize, matches, paginate } from './store.js'

const api = '/api/space/'
const tiers = ['核心理论与算法', '直接应用', '凸子问题与松弛', '相邻工具', '待核候选']
const levels = ['正文定位', '摘要依据', '题录推断', '证据待补']
const isPaper = id => /^[pq][0-9a-f]{16}$/.test(id)
const go = (id = '', params = {}) => href('convex', id, params)
const browse = params => go('', { tab: 'papers', ...params })
const corpus = new Map()
let latest, checked = 0

async function load(path, fresh = false) {
  const res = await fetch(api + path, { cache: fresh ? 'no-store' : 'default', credentials: 'omit', signal: AbortSignal.timeout(24000) })
  if (!res.ok) throw Error('convex data')
  return res.json()
}

export function bucket(id) {
  return id[0] === 'p' ? id.slice(0, 2) : id.slice(0, 2) + (parseInt(id[2], 16) % 4)
}

async function part(manifest, key) {
  const hash = manifest.files[key]
  if (!/^[0-9a-f]{64}$/.test(hash)) throw Error('missing part')
  if (!corpus.has(hash)) {
    const pending = load(hash).catch(error => { corpus.delete(hash); throw error })
    corpus.set(hash, pending)
    if (corpus.size > 14) corpus.delete(corpus.keys().next().value)
  }
  return corpus.get(hash)
}

async function edition(force = false) {
  if (latest && !force && Date.now() - checked < 35000) return latest
  const manifest = await load('convex', true)
  if (manifest.schema !== 1 || !manifest.files?.overview || !manifest.files?.bridge) throw Error('unavailable')
  if (!latest || manifest.version !== latest.version) {
    const [o, bridge] = await Promise.all([part(manifest, 'overview'), part(manifest, 'bridge')])
    const back = new Map()
    for (const [p, ids] of Object.entries(bridge)) if (ids.length === 1) back.set(ids[0], p)
    latest = { ...manifest, o, bridge, back }
  }
  checked = Date.now()
  return latest
}

const short = (v, n = 16) => v.length > n ? v.slice(0, n - 1) + '…' : v
const codeSort = ([a], [b]) => a.localeCompare(b, 'en', { numeric: true })
const searchBox = (value, tab = 'papers') => html`<form data-convex="${tab}" class="inline-search" role="search">
  ${ico('search', 19)}<input name="q" type="search" aria-label="搜索图谱" placeholder="${tab === 'papers' ? '题名、作者、DOI 或 arXiv 编号' : '方法名称、旧称或研究问题'}" maxlength="180" value="${value}"><button>搜索</button></form>`
const rowLink = (id, name) => html`<a href="${go(id)}">${name}</a>`

function nav(tab, o) {
  return html`<div class="cx-nav"><nav aria-label="图谱栏目">${[
    ['', '图谱概览'], ['methods', '方法与演变'], ['papers', '文献检索'], ['scope', '收录说明']
  ].map(([k, label]) => html`<a class="${tab === k ? 'active' : ''}" href="${go('', { tab: k })}">${label}</a>`)}</nav>
  <small>${o.stage} · ${time(o.closed)} 北京时间</small></div>`
}

// Positions are stable across visits. Width encodes co-occurrence, never priority or causality.
function constellation(o, code) {
  const center = o.methods[code]
  const nearby = center.neighbors.slice(0, 6)
  if (!nearby.length) return ''
  const small = typeof matchMedia === 'function' && matchMedia('(max-width: 620px)').matches
  const points = small ? [[101,49],[299,49],[101,245],[299,245],[101,334],[299,334]] : [[112, 52], [488, 52], [112, 160], [488, 160], [112, 268], [488, 268]]
  const names = (v, n) => {
    const cut = v.length <= n ? n : Math.min(n, Math.ceil(v.length / 2))
    return [v.slice(0, cut), short(v.slice(cut), n)]
  }
  const node = (key, v, x, y, n, count, core = false) => {
    const [a, b] = names(v, n)
    return html`<a class="cx-node ${core ? 'core' : ''}" href="${go(key)}" aria-label="${v}">
      <title>${v}</title><rect x="${x - (core ? 80 : 94)}" y="${y - 38}" width="${core ? 160 : 188}" height="76" rx="13" />
      <text x="${x}" y="${y + (b ? -14 : -5)}">${a}</text><text x="${x}" y="${y + 5}">${b}</text>
      <text class="cx-no" x="${x}" y="${y + 25}">${count}</text></a>`
  }
  return html`<figure class="cx-map">
    <svg viewBox="${small ? '0 0 400 385' : '0 0 600 320'}"  role="group" aria-label="可点击的方法共现图">
    ${nearby.map(([, count], i) => {
      const [x, y] = points[i]
      return html`<path d="M${small ? 200:300} ${small ? 147:160} Q${small ? 200:300} ${y} ${x} ${y}" fill="none" stroke="#91a3e9" stroke-width="${1 + 4 * Math.sqrt(count / nearby[0][1])}"/>`
    })}
    ${nearby.map(([k, n], i) => node(k, o.methods[k].name, ...points[i], 10, '共现 ' + fmt(n)))}
    ${node(code, center.name, small ? 200:300, small ? 147:160, 8, fmt(center.size) + ' 组', true)}</svg>
    <figcaption>点选节点切换方法。线越粗，共同标注的文献越多。</figcaption></figure>`
}

function home(o) {
  const groups = Object.entries(o.methods).filter(([k]) => /^[A-P]1$/.test(k))
  const codes = Object.keys(o.methods)
  const active = ['X01', 'G6', 'D1'].find(k => o.methods[k]?.neighbors.length) || codes.find(k => o.methods[k].neighbors.length)
  return html`<div class="cx-hero"><div>
    <div class="cx-label">数学空间　/　专题图谱</div>
    <h1>凸优化知识图谱</h1>
    <p>从一个优化问题出发，沿着算法、原始论文和引用关系，追踪不同方法如何解决同一类困难。</p>
    ${searchBox('')}
    <div class="cx-suggestions">${[['G6','ADMM'],['D1','最速下降法'],['U01.2','有限记忆空间伸缩法']].filter(([k]) => o.methods[k]).map(([k,name]) => rowLink(k, name))}</div>
    </div>${active && constellation(o, active)}</div>
    <div class="cx-stats">${[[o.total, '可检索作品组', browse({})], [o.counts[0]+o.counts[1]+o.counts[2], '初筛相关', browse({ tier:'relevant' })],
      [codes.length, '方法与检索线索', '#convex?tab=methods'], [o.edges, '库内引用关系', '#convex?tab=scope']].map(([n, label, url]) =>
      html`<a href="${url}"><b>${fmt(n)}</b><span>${label} ${ico('arrow', 14)}</span></a>`)}</div>
    <div class="cx-heading"><h2>按问题探索</h2>${link('查看全部方法', '#convex?tab=methods')}</div>
    <div class="cx-grid">${groups.map(([k, m]) => html`<a href="${go('', { tab:'methods', group:k[0] })}"><em>${k[0]}</em>
      <strong>${m.problem || m.name}</strong><span>${m.name}</span></a>`)}</div>
    <div class="cx-heading"><h2>容易忽略的技术</h2>${link('更多冷门分支', '#convex?tab=methods&group=U')}</div>
    <div class="cx-grid">${Object.entries(o.methods).filter(([k,m])=>k.startsWith('U') && m.size).filter((_,i)=>i%9===0).slice(0,8)
    .map(([k,m])=>methodTile(k,m))}</div>`
}

function methodTile(k, m) {
  return html`<a href="${go(k)}"><em>${k}　·　${fmt(m.size)} 组</em><strong>${m.name}</strong><span>${short(m.problem || m.note || m.aliases.join(' · '), 56)}</span></a>`
}

function methods(o, state) {
  const { group, q } = state.query
  const all = Object.entries(o.methods).sort(codeSort)
  const groups = [...new Set(all.map(([k]) => k[0]))]
  const block = paginate(all.filter(([k, m]) => (!group || k[0] === group)
    && matches(normalize([k, m.name, m.problem, m.note, ...m.aliases].join(' ')), q)), state.query.page, 24)
  return html`<div class="cx-heading"><h1>方法与演变</h1>${searchBox(q, 'methods')}</div>
    <div class="subject-cloud cx-groups">${['', ...groups].map(g => html`<a href="${go('', { tab:'methods', group:g, q })}" class="${g === (group || '') ? 'on':''}">${g ? g + ' · ' + (o.methods[g+'1']?.problem || (g === 'U' ? '冷门技术' : '检索线索')) : '全部'}</a>`)}</div>
    <p class="cx-sub">找到 ${block.total} 个方法与检索线索。组数包含待核题录，同一篇可能对应多个方法。</p>
    ${block.total ? html`<div class="cx-grid">${block.items.map(([k, m]) => methodTile(k, m))}</div>${pageLinks(state, block)}`
      : empty('没有匹配的方法', '可以尝试更短的关键词，或直接检索文献。', browse({ q }), '检索文献')}`
}

function method(o, code) {
  const m = o.methods[code]
  return html`<section class="cx-hero"><div><div class="cx-label">${code} · ${m.family}</div><h1>${m.name}</h1>
    <p>${m.problem}</p>${m.size > 0 && html`<a class="primary" href="${browse({ method:code })}">查阅 ${fmt(m.size)} 组题录 ${ico('arrow', 16)}</a>`}
    </div>${constellation(o,code)}</section>
    <div class="cx-info">${[['方法与模型',m.form],['辨析与条件',m.note],['术语与别名',m.aliases.join(' · ')],['应用',m.application !== m.name && m.application]]
      .map(([label, val])=>val && html`<section><h2>${label}</h2><p>${val}</p></section>`)}</div>
    <div class="cx-heading"><h2>代表文献时间线</h2></div>
    <p class="cx-sub">按出版年排列，时间相邻不代表继承关系。点选题名可继续查阅引用与被引。</p>
    ${m.examples.length ? html`<ol class="cx-history">${[...m.examples].sort((a,b)=>(a[2]||9999)-(b[2]||9999))
      .map(([id,t,y,role,loc,reason])=>html`<li><b>${y||'—'}</b><div><h3>${rowLink(id,t)}</h3>
        ${reason && html`<p>${reason}</p>`}<small>${[role,loc].filter(Boolean).join(' · ')}</small></div></li>`)}</ol>`
      : html`<p>这一分支的代表文献尚缺可公开的 DOI 或 arXiv 标识。</p>`}`
}

function paperList(rows, ed) {
  return rows.map(r => html`<article class="cx-row"><div class="meta">
    <span class="cx-tag t${r[8]}">${tiers[r[8]]}</span> ${r[3] || '年份待补'} · ${r[4]} · ${levels[r[9]]}</div>
    <h3>${rowLink(r[0],r[1])}</h3><p class="authors">${[r[2],r[5]].filter(Boolean).join('　/　')}</p>
    <small>引用 ${fmt(r[12])}　被引 ${fmt(r[13])}　${ed.back.has(r[0]) && link('在文献库阅读', href('paper',ed.back.get(r[0])))}</small></article>`)
}

function papers(ed, state) {
  const q = state.query, o = ed.o
  const current = Object.hasOwn(o.methods, q.method) ? o.methods[q.method] : null
  const hints = q.q && Object.entries(o.methods).filter(([,m]) =>
    matches(normalize([m.name, ...m.aliases].join(' ')), q.q)).slice(0, 5)
  return html`<div class="cx-heading"><h1>文献检索</h1>${searchBox(q.q)}</div>
    ${current && html`<div class="cx-sub">限定方法　${rowLink(q.method,current.name)}　${link('取消限定',browse({...q,method:'',page:''}))}</div>`}
    ${hints?.length > 0 && html`<div class="cx-suggestions">相关方法　${hints.map(([k,m])=>rowLink(k,m.name))}</div>`}
    <div class="toolbar">
    ${selector('tier','相关性',[['','全部题录'],['relevant','初筛相关'],...tiers.map((v,i)=>[String(i),v])],q.tier)}
    ${selector('kind','文献类型',[['','全部类型'],...['期刊论文','会议论文','综述','预印本','学位论文','报告','书籍','章节','未定'].map(v=>[v,v])],q.kind)}
    ${selector('year','出版年份',[['','所有年份'], ...Object.keys(o.years).sort().reverse().map(v=>[v,v])],q.year)}
    ${link('清除筛选',browse({}))}</div>
    <p class="cx-sub">先展示已分类题录。检索在本机按需读取分片，查找罕见词时可能需要加载完整索引。</p>
    <div id="cx-progress" role="status">正在检索…</div><div id="cx-rows"></div>`
}

async function getRow(ed, id, alternate = true) {
  const k = bucket(id)
  const rows = ed.files[k] ? await part(ed, k) : []
  const row = rows.find(r => r[0] === id)
  if (!row && alternate) return getRow(ed, (id[0] === 'p' ? 'q' : 'p') + id.slice(1), false)
  return row
}

function relationPage(state, ids, incoming, rows) {
  const block = paginate(ids, state.query.page, 6)
  return html`<div class="cx-heading"><h2>库内引文</h2></div>
    <div class="subject-cloud"><a class="${!incoming?'on':''}" href="${go(state.id, {dir:'out'})}">它引用的文献</a>
    <a class="${incoming?'on':''}" href="${go(state.id, {dir:'in'})}">引用它的文献</a></div>
    <p class="cx-sub">${ids.length ? html`本方向有 ${fmt(ids.length)} 条库内关系，按来源登记，重要引用请回到原文核对。` : '本版未匹配到这个方向的引用。'}</p>
    ${rows}${pageLinks({ ...state,query:{dir:incoming?'in':'out'} },block)}`
}

async function paper(ed, state) {
  const r = await getRow(ed,state.id)
  if (!r) return empty('当前版本未找到该作品','可能发生了版本合并，可以用 DOI 或原题重新检索。',browse({}),'检索题录')
  const [id,title,author,y,kind,venue,doi,ax,tier,evidence,source,tags,outCount,inCount] = r
  const incoming = state.query.dir === 'in' || (!state.query.dir && !outCount && inCount > 0)
  const local = ed.back.get(id)
  const related = outCount || inCount ? (await part(ed,'r'+id[1]))[id] : [[],[]]
  const ids = related[incoming ? 1 : 0]
  const block = paginate(ids, state.query.page, 6)
  const rows = await Promise.all(block.items.map(other=>getRow(ed, other, false)))
  const ext = (url, label) => html`<a class="secondary" href="${url}" target="_blank" rel="noopener noreferrer">${label} ${ico('out',16)}</a>`
  return html`<article class="cx-paper"><div class="trail">${link('文献检索',browse({}))}
      <button data-do="copy" class="quiet">${ico('link', 16)} 复制链接</button></div>
    <div class="meta"><span class="cx-tag t${tier}">${tiers[tier]}</span> ${levels[evidence]} · ${source}</div>
    <h1>${title}</h1><p>${author}</p><p>${[y || '',kind,venue].filter(Boolean).join(' · ')}</p>
    <div class="paper-actions">
      ${local && html`<a class="primary" href="${href('paper',local)}">阅读站内导读 ${ico('arrow',16)}</a>`}
      ${doi && ext('https://doi.org/'+encodeURIComponent(doi).replaceAll('%2F','/'),'DOI 原文')}
      ${ax && ext('https://arxiv.org/abs/'+ax,'arXiv')}
    </div>
    <small>${[doi, ax].filter(Boolean).join(' · ')}　库内引用 ${fmt(outCount)}　库内被引 ${fmt(inCount)}</small>
    ${tags.length > 0 && html`<div class="cx-suggestions">${tags.map(k=>rowLink(k,ed.o.methods[k]?.name || k))}</div>`}
    ${relationPage(state,ids,incoming,paperList(rows.filter(Boolean),ed))}
  </article>`
}

function coverage(o) {
  return html`<h1>收录与遗漏</h1><div class="cx-info">
    <section><h2>可公开题录</h2><p>本版共 ${fmt(o.total)} 组，按可核对的 DOI 或 arXiv 号收录。版本归组可能有误，未匹配的论文也可能存在。</p>
    ${tiers.map((k,i)=>html`<a class="cx-count" href="${browse({ tier:String(i) })}">${k}<b>${fmt(o.counts[i] || 0)} ${ico('arrow',14)}</b></a>`)}</section>
    <section><h2>证据与关系</h2><p>核心理论、直接应用和凸松弛计入初筛相关。候选记录仍待核实。证据按代表题录统计，正文定位只说明检查过具体位置。</p>
    ${levels.map((k,i)=>html`<div class="cx-count">${k}<b>${fmt(o.evidence[i]||0)}</b></div>`)}
    <p>收录 ${fmt(o.edges)} 条两端均可识别的库内引用。方法间连线按共同标注文献计算，排除单篇超过 20 个标签的情形。引文数会随版本变化。</p></section></div>
    <h2>来源与更新</h2><p class="cx-sub">数据来自 OpenAlex、Crossref、arXiv、dblp、OpenCitations、PMLR 等公开登记及专题整理。<a href="https://zbmath.org/" target="_blank" rel="noreferrer">zbMATH Open</a> 的题录由 FIZ Karlsruhe 提供，筛选、归组与标注后的相应数据沿用 <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>。各篇原文权利归原权利人。历史译本、非英语、无标识和仅在正文中出现的方法更容易漏检。</p>
    <p class="cx-sub">仅在新版本校验完成后同步。网页展示公开字段，不含本地附件、私人记录或评审材料。</p>`
}

export async function convexPage(state) {
  try {
    const ed = await edition()
    const o = ed.o
    let { id, query:q } = state
    let tab = q.tab || '', view
    if (/^p[0-9a-f]{15}$/.test(q.paper)) {
      const list = ed.bridge[q.paper] || []
      if (list.length === 1) id = list[0]
      else {
        tab = 'papers'
        const rows = await Promise.all(list.map(uid=>getRow(ed,uid)))
        view = rows.length ? html`<h1>请核对同标识的不同作品</h1>${paperList(rows.filter(Boolean), ed)}`
          : empty('暂未匹配到图谱作品','该题录尚未进入公开图谱，或缺少一致的出版标识。',browse({}),'按原题检索')
      }
    }
    if (!view && isPaper(id)) {
      tab = 'papers'
      view = await paper(ed, { ...state, id })
    } else if (!view && Object.hasOwn(o.methods,id)) {
      tab = 'methods'
      view = method(o,id)
    } else if (!view) {
      view = tab === 'methods' ? methods(o,state) : tab === 'papers' ? papers(ed,state)
        : tab === 'scope' ? coverage(o) : home(o)
    }
    return html`<div class="wrap cx" data-release="${ed.version}">${nav(tab,o)}${view}</div>`
  } catch {
    checked = 0
    return html`<div class="wrap pad-page"><section class="empty"><h1>图谱暂时不可用</h1><p>请稍后重试，原有问题地图和其他栏目仍可访问。</p>
      <button class="primary" data-do="retry">重试</button>　${link('问题地图','#atlas')}</section></div>`
  }
}

export function activate(main, state, rerender) {
  let worker, live = true
  const panel = main.querySelector('#cx-rows')
  const version = main.querySelector('[data-release]')?.dataset.release
  const ed = latest
  if (panel && version && ed) {
    const progress = main.querySelector('#cx-progress')
    const page = Math.max(1, Math.min(100000, parseInt(state.query.page, 10) || 1))
    worker = new Worker(new URL('./convex-worker.js', import.meta.url), {type:'module'})
    const failure = () => { progress.innerHTML = html`部分分片无法读取，请检查连接。 <button class="quiet" data-do="retry">重新检索</button>` }
    worker.onerror = failure
    worker.onmessage = ({ data }) => {
      if (!live) return
      if (data.failed) return failure()
      if (data.progress) {
        progress.textContent = '正在检索 ' + data.progress + ' / ' + data.total + ' 个分片'
        panel.innerHTML = html`${paperList(data.partial, ed)}`
        return
      }
      const jump = p => browse({ ...state.query, page:p })
      progress.textContent = ''
      panel.innerHTML = html`${data.results.length ? paperList(data.results,ed) : empty('未找到匹配的题录','请缩短关键词或放宽年份与类型限制。',browse({}),'清除筛选')}
        <nav class="pagination">${page > 1 && html`<a href="${jump(page-1)}" aria-label="上一页">${ico('left',16)}</a>`}
        <span>第 ${page} 页</span>${data.more && html`<a href="${jump(page+1)}" aria-label="下一页">${ico('right',16)}</a>`}</nav>`
      worker.terminate()
    }
    worker.postMessage({ files:ed.files, query:state.query, start:(page-1)*12, limit:12 })
  }
  const check = async () => {
    if (!live || document.hidden || main.querySelector(':focus:is(input,select)') || window.getSelection()?.toString()) return
    try {
      const next = await edition(true)
      if (live && version !== next.version) rerender()
    } catch { /* Retain the last usable view. */ }
  }
  const timer = setInterval(check,45000)
  document.addEventListener('visibilitychange',check)
  return () => {
    live = false
    worker?.terminate()
    clearInterval(timer)
    document.removeEventListener('visibilitychange',check)
  }
}
