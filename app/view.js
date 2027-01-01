import { icon } from './icons.js'
import { href, paginate, selectBooks, selectPaths } from './store.js'

class SafeHTML {
  constructor(value) { this.value = value }
  toString() { return this.value }
}

export const raw = value => new SafeHTML(value)
export function escape(value) {
  if (value == null || value === false) return ''
  if (value instanceof SafeHTML) return value.value
  if (Array.isArray(value)) return value.map(escape).join('')
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

export function html(segments, ...args) {
  return raw(segments.map((s, i) => s + escape(args[i])).join(''))
}
export const ico = (...args) => raw(icon(...args))
export const fmt = n => Number(n).toLocaleString('en-US')
export const pad = n => String(n).padStart(2, '0')
export const date = day => day ? day.slice(0, 10).replaceAll('-', '.') : ''
export const time = stamp => date(stamp) + ' ' + stamp.slice(11, 16)
export const link = (label, url, arrow = 'arrow') => html`<a class="textlink" href="${url}">${label} ${ico(arrow, 16)}</a>`
export const brand = html`<a class="brand" href="#home" aria-label="数学空间首页"><img src="/favicon.svg" alt="" width="38" height="38"><strong>数学空间</strong></a>`
export const tabs = [
  ['home', '首页'], ['daily', '每日一稿'], ['library', '文献库'], ['atlas', '问题地图'], ['convex', '凸优化图谱'], ['guides', '专题研读'], ['progress', '研究进展']
]
const parent = { draft: 'daily', paper: 'library', path: 'atlas', guide: 'guides', sources: 'progress' }
export const section = page => parent[page] || page

export function header(page, count) {
  return html`<div class="wrap topbar">
    ${brand}
    <nav id="nav" aria-label="主导航">${tabs.map(([key, title]) =>
      html`<a href="#${key}" ${section(page) === key && raw('aria-current="page"')}>${title}</a>`)}</nav>
    <div class="tools">
      <button type="button" class="quick" data-do="search" aria-label="搜索数学空间">${ico('search', 18)}<span>搜索文献、日稿或问题</span><kbd>/</kbd></button>
      <a class="saved-link ${page === 'saved' ? 'chosen' : ''}" href="#saved" aria-label="我的收藏" title="我的收藏">${ico('bookmark', 20, page === 'saved')}<span>收藏</span><i ${!count && raw('hidden')}>${count || ''}</i></a>
      <button type="button" class="mobilemenu" data-do="menu" aria-label="展开导航" aria-controls="nav" aria-expanded="false">${ico('menu', 24)}</button>
    </div>
  </div>`
}

export function footer(data) {
  return html`<div class="wrap">
    <div class="footline">${brand}
      <div><a href="#library">文献库</a><a href="#convex">凸优化图谱</a><a href="#sources">追踪来源</a><a href="#progress">关于数据</a></div>
    </div>
    <div class="footnote"><div><p>阅读提要、问题归类与引文线索由模型辅助整理，重要结论请核对原文。</p>
      <p>${data?.front && html`数据更新于 ${time(data.front.updated)}（北京时间）`}</p></div>
      <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">豫ICP备2026034155号-1</a></div>
  </div>`
}

export function empty(title, info, target = '#home', label = '返回首页') {
  return html`<section class="empty">${ico('search', 28)}<h2>${title}</h2><p>${info}</p>${link(label, target)}</section>`
}

export const errorPage = html`<div class="wrap pad-page"><section class="empty">
  ${ico('refresh', 32)}<h1>暂时无法读取这部分内容</h1>
  <p>请检查网络，稍后重试。</p><button type="button" class="primary" data-do="retry">重新加载</button>
  </section></div>`

export function saveButton(id, saved, full = false) {
  const selected = saved.has(id)
  const title = selected ? '取消收藏' : '收藏文献'
  return html`<button class="save ${full ? 'secondary' : 'button-icon'}" data-save="${id}" type="button"
    aria-label="${title}" title="${title}" aria-pressed="${String(selected)}">${ico('bookmark', 18, selected)}${full && html`<span>${selected ? '已收藏' : '收藏'}</span>`}</button>`
}

export function formSearch(value, placeholder, key = 'q') {
  return html`<form class="inline-search" role="search">
    ${ico('search', 19)}
    <input type="search" aria-label="${placeholder}" placeholder="${placeholder}" name="${key}" maxlength="180" value="${value || ''}" autocomplete="off">
    <button type="submit">搜索</button></form>`
}

export function selector(key, label, options, value) {
  return html`<label class="select"><select aria-label="${label}" data-query="${key}">
    ${options.map(([v, name]) => html`<option value="${v}" ${v === (value || '') && raw('selected')}>${name}</option>`)}
    </select>${ico('down', 14)}</label>`
}

export function pageLinks(state, block) {
  if (block.pages <= 1) return ''
  const to = p => href(state.page, state.id, { ...state.query, page: p })
  const { pages, current } = block
  const near = [...new Set([1, current - 1, current, current + 1, pages])].filter(p => p > 0 && p <= pages)
  return html`<nav class="pagination" aria-label="翻页">
    ${current > 1 && html`<a href="${to(current - 1)}" aria-label="上一页">${ico('left', 16)}</a>`}
    ${near.map((p, i) => html`${i > 0 && near[i - 1] < p - 1 && html`<span>…</span>`}
    <a href="${to(p)}" ${p === current && raw('aria-current="page"')}>${p}</a>`)}
    ${current < pages && html`<a href="${to(current + 1)}" aria-label="下一页">${ico('right', 16)}</a>`}
    </nav>`
}

export function paperRow(paper, saved, { focus = false, hint = '' } = {}) {
  const p = paper
  const title = p.zh || p.title
  const venue = p.source === 'arXiv' || (!p.doi && p.arxiv) ? 'arXiv' : (p.journal || '期刊')
  return html`<article class="paper-row">
    <div class="paper-head">
      <div class="meta"><span class="source ${venue === 'arXiv' ? 'arxiv' : 'journal'}">${venue}</span>
        ${(p.theme || p.subject) && html`<span>${p.theme || p.subject}</span>`}
        ${(p.day || p.year) && html`<time>${date(p.day) || p.year}</time>`}
      </div>
      ${saveButton(p.id, saved)}
    </div>
    <h3><a href="${href('paper', p.id)}">${title}</a></h3>
    ${p.zh && html`<p lang="en" class="original">${p.title}</p>`}
    ${p.authors && html`<p class="authors">${p.authors}</p>`}
    ${(hint || (focus && p.focus)) && html`<p class="row-focus">${hint || p.focus}</p>`}
    </article>`
}

export function subjectMark(index) {
  const colors = ['#4853d5', '#087f83', '#9164ce', '#ce6438', '#287ac5', '#a64b77']
  const paths = []
  for (let k = 0; k < 6; k++) {
    const coordinates = []
    for (let i = 0; i <= 40; i++) {
      const x = i / 40
      const phase = x * Math.PI * 2
      let y = 0, dx = x
      switch (index % 6) {
        case 0: y = 0.47 + 0.25 * Math.cos(phase * 0.8 + k * 0.3) + k * 0.026; break
        case 1: y = 0.5 + Math.cos(phase * 2 + k * 0.33) * 0.28; dx = 0.5 + 0.43 * Math.sin(phase); break
        case 2: y = 0.5 + Math.sin(phase) * 0.39; dx = 0.5 + Math.cos(phase) * (0.4 - k * 0.06); break
        case 3: y = 0.23 + 0.54 * Math.sin(Math.PI * x + k * 0.4) ** 2; break
        case 4: y = 0.5 + 0.35 * Math.sin(phase + k * 0.5); dx = 0.5 + 0.39 * Math.cos(phase); break
        default: y = 0.52 + Math.cos(phase * 2) * (0.08 + k * 0.053)
      }
      coordinates.push((i ? 'L' : 'M') + (4 + dx * 36).toFixed(1) + ',' + (3 + y * 36).toFixed(1))
    }
    paths.push(html`<path d="${coordinates.join('')}"/>`)
  }
  return html`<svg aria-hidden="true" class="subject-mark" width="44" height="42" viewBox="0 0 44 42" stroke="${colors[index % 6]}" fill="none" stroke-width="1.15">${paths}</svg>`
}

export function featureList(front) {
  return front.issues.length ? front.issues.slice(0, 7) : front.themes
}

export function hero(front, index) {
  const list = featureList(front)
  const current = list[index] || list[0]
  const day = current.day
  const headline = day ? (current.headline || current.title) : current.theme
  const prompt = day ? (current.prompt || current.field) : current.question
  const url = day ? href('draft', day) : href('guide', current.id)
  const label = day ? '日稿' : '专题'
  return html`<div class="wrap hero-in">
    <div class="hero-copy">
      <div class="kicker">${ico(day ? 'file' : 'book', 19)} ${day ? '每日一稿' : '专题研读'} <span class="kicker-rule"></span>
        <span class="number">${day ? date(day) : pad(index + 1) + ' / ' + pad(list.length)}</span></div>
      <h1 class="${headline.length > 20 ? 'eng-heading' : headline.length > 10 ? 'long-heading' : ''}">${headline}</h1>
      <p>${prompt}</p>
      <div class="hero-action">
        <a class="primary" href="${url}">${day ? '阅读初稿' : '开始研读'} ${ico('arrow', 18)}</a>
        ${day ? html`<span>${current.pages} 页<i>·</i>${current.reviewed ? '已独立审阅' : '待独立审阅'}</span>` :
          html`<span>${current.steps} 个步骤<i>·</i>${current.count} 篇文献</span>`}
      </div>
      <div class="slide-tools">
        ${list.length > 1 && html`<button class="round" data-do="prev" aria-label="上一个${label}">${ico('left', 17)}</button>
          <button class="round" data-do="next" aria-label="下一个${label}">${ico('right', 17)}</button>
          <div class="slide-rail">${list.map((r, i) =>
            html`<button data-slide="${i}" aria-label="${r.headline || r.title || r.theme}" title="${r.headline || r.title || r.theme}" aria-pressed="${i === index ? 'true' : 'false'}"></button>`)}</div>`}
        ${day && link('全部日稿', '#daily')}
      </div>
    </div>
    <figure class="hero-art">
      <canvas id="surface" role="img" aria-label="在一个示例目标函数曲面上，橙色折线展示梯度下降的迭代轨迹"></canvas>
      <figcaption><span>梯度下降示意</span><button type="button" data-do="rotate" title="旋转视角" aria-label="旋转曲面视角">${ico('refresh', 16)}</button></figcaption>
    </figure>
  </div>`
}

export function feed(front, saved, active) {
  const source = active === 'arXiv' ? 'tracked-arxiv' : active === '期刊' ? 'tracked-journals' : 'tracked'
  return html`<div class="section-head">
    <h2>最新收录</h2>
    <div class="feed-filters">${['全部', 'arXiv', '期刊'].map(x =>
      html`<button type="button" data-feed="${x}" aria-pressed="${(x === active).toString()}">${x}</button>`)}</div>
    ${link('全部文献', '#library')}
  </div>
  <div class="feed-body">
    ${front.recent.filter(p => active === '全部' || p.source === active).slice(0, 6).map(p => paperRow(p, saved))}
    <a class="wide-link" href="${href('library', '', { source })}">浏览更多文献 ${ico('arrow', 17)}</a>
  </div>`
}

export function home(data, saved, index, active) {
  const front = data.front
  const check = Object.values(front.checks).map(v => v.finished).sort().at(-1)
  return html`<section class="hero" aria-label="最新研究成果">${hero(front, index)}</section>
    <div class="wrap home-grid">
      <section id="recent" aria-label="最近收录的文献">${feed(front, saved, active)}</section>
      <aside class="home-side">
        <div class="section-head"><h2>问题地图</h2>${link('全部方向', '#atlas')}</div>
        <p class="side-summary">${front.subjects.length} 个方向 <i>·</i> ${fmt(front.stats.paths)} 条阅读路径</p>
        ${front.subjects.slice(0, 5).map((sub, i) => html`<a class="subject-row" href="${href('atlas', '', { subject: sub.name })}">
          ${subjectMark(i)}
          <span>${sub.name}<small>${sub.paths} 条路径</small></span>${ico('right', 16)}</a>`)}
        <section class="home-progress">
          <div class="section-head"><h2>研究进展</h2>${link('查看详情', '#progress')}</div>
          <p class="status"><i></i>${data.offline ? '离线快照' : '最近更新'}　${time(front.updated)}</p>
          <a href="${href('guide', front.themes[0].id)}" class="issue-teaser"><span>专题研读　共 ${front.themes.length} 个专题</span>
          <strong>${front.themes[0].theme} ${ico('arrow', 16)}</strong></a>
          <p>文献追踪覆盖 ${front.categories.length} 个 arXiv 分类和 ${front.journals.length} 本期刊。</p>
          ${check && html`<a href="#sources">最近查收　${time(check)} ${ico('right', 15)}</a>`}
        </section>
      </aside>
    </div>`
}

export function heading(title, intro, extra = '') {
  return html`<header class="page-heading"><div><h1>${title}</h1><p>${intro}</p></div>${extra}</header>`
}

export function libraryPage(data, saved, state) {
  const { library, front } = data
  const q = state.query
  const mine = state.page === 'saved'
  const filtered = selectBooks(library, q, mine ? saved : null)
  const block = paginate(filtered, q.page)
  const options = front.subjects.map(s => [s.name, s.name])
  const years = [...new Set(library.all.map(p => p.year).filter(Boolean))].sort().reverse()
  const base = mine ? '#saved' : '#library'
  const label = mine ? '我的收藏' : '文献库'
  const intro = mine ? '收藏仅保存在这台设备当前浏览器中。' :
    html`共 ${fmt(front.stats.papers)} 篇公开题录，其中 ${front.recent.length} 篇来自近期追踪。${link('查看追踪来源', '#sources')}`
  return html`<div class="wrap pad-page">
    ${heading(label, intro, formSearch(q.q, '题名、作者或编号'))}
    <div class="toolbar">
      ${selector('source', '文献类型', [['', '全部来源'], ['tracked', '近期追踪'],
        ['tracked-arxiv', 'arXiv 追踪'], ['tracked-journals', '期刊追踪'], ['arXiv', '有 arXiv 版本'], ['期刊', '有 DOI 版本']], q.source)}
      ${selector('subject', '研究方向', [['', '全部方向'], ...options], q.subject)}
      ${selector('year', '出版年份', [['', '全部年份'], ...years.map(y => [y, y])], q.year)}
      ${selector('sort', '排序方式', [['', mine ? '最近收藏' : '追踪优先'], ['year', '年份从新到旧'], ['title', '题名排序']], q.sort)}
      ${q.jp && html`<a href="${href(state.page, '', { ...q, jp: '', page: 1 })}" class="chip">${q.jp} ${ico('close', 13)}</a>`}
      ${Object.keys(q).some(k => k !== 'page') && html`<a class="reset" href="${base}">重置</a>`}
      <span class="results">${fmt(block.total)} 篇文献</span>
    </div>
    <div class="library-grid">
      <div>
        ${block.items.map(p => paperRow(p, saved, { focus: true }))}
        ${!block.total && (mine && !saved.size ? empty('还没有收藏文献', '点击论文旁的书签图标，就能在这里找到它。', '#library', '浏览文献库') :
          empty('没有匹配的文献', '试试简短的题名、作者姓氏或其他筛选条件。', base, '清除筛选条件'))}
        ${pageLinks(state, block)}
      </div>
      <aside class="side-box">
        <h2>按方向浏览</h2>
        ${front.subjects.map(s => html`<a href="${href(state.page, '', { ...q, subject: s.name, page: 1 })}" class="${s.name === q.subject ? 'on' : ''}">${s.name}<span>${s.papers}</span></a>`)}
        <p>右侧数字为各方向的全部公开题录数。</p>
      </aside>
    </div>
  </div>`
}

export function pathCard(path) {
  const count = path.questions.reduce((n, q) => n + q.ids.length, 0)
  return html`<a class="path-card" href="${href('path', path.id)}">
      <span class="field-label">${path.subject}</span>
      <h2>${path.title}</h2>
      <p>${path.note}</p>
      <div class="card-base">${ico('route', 17)} ${path.questions.length} 组问题 <i>·</i> ${count ? count + ' 篇文献' : '问题导读'}${ico('arrow', 19)}</div>
    </a>`
}

export function atlasPage(data, state) {
  const { front, atlas } = data
  const q = state.query
  const block = paginate(selectPaths(atlas, q), q.page, 12)
  return html`<div class="wrap pad-page">${heading('问题地图',
    html`从 ${front.subjects.length} 个方向、${fmt(front.stats.questions)} 组问题中，找到适合自己的阅读顺序。 ${link('探索凸优化图谱', '#convex')}`, formSearch(q.q, '搜索研究问题与阅读路径'))}
    <div class="subject-cloud" role="group" aria-label="研究方向">
      <a href="${href('atlas', '', { q: q.q })}" class="${!q.subject ? 'on' : ''}">全部方向</a>
      ${front.subjects.map(s => html`<a href="${href('atlas', '', { subject: s.name, q: q.q })}" class="${q.subject === s.name ? 'on' : ''}">${s.name}</a>`)}
    </div>
    <div class="map-results"><h2>${q.subject || '全部阅读路径'}</h2><span class="results">${block.total} 条路径</span>
       ${(q.subject || q.q) && html`<a href="#atlas" class="reset">重置筛选</a>`}</div>
    <div class="path-grid">${block.items.map(pathCard)}</div>
    ${!block.total && empty('没有找到相关路径', '可以只保留一个关键词，或选择其他方向。', '#atlas', '查看全部路径')}
    ${pageLinks(state, block)}</div>`
}

export function guidesPage(data) {
  const front = data.front
  return html`<div class="wrap pad-page">${heading('专题研读', '沿着一个核心问题，按步骤对读论文的条件、方法与结论。')}
    <div class="guide-grid">
    ${front.themes.map((r, i) => html`<a class="guide-card" href="${href('guide', r.id)}">
       <div class="guide-top">${subjectMark(i)}<span>${pad(i + 1)}</span></div>
       <h2>${r.theme}</h2><p>${r.question}</p>
       <div class="card-base">${r.steps} 个步骤 <i>·</i> ${r.count} 篇文献${ico('arrow', 19)}</div>
     </a>`)}
    </div>
  </div>`
}
