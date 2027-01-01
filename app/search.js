import { filterDrafts, issueCard } from './daily.js'
import { href, normalize, matches, paginate, selectBooks, selectPaths } from './store.js'
import { html, ico, empty, heading, formSearch, pageLinks, paperRow, pathCard, fmt } from './view.js'

const findGuides = (front, q) => front.themes.filter(r => matches(normalize(r.theme + ' ' + r.question), q))
const go = q => href('search', '', { q })
const resultLink = (to, label, kind) => html`<a class="hit" href="${to}"><span>${kind}</span><strong>${label}</strong>${ico('right', 16)}</a>`

export function installSearch(getSite) {
  const dialog = document.getElementById('search-dialog')
  const hide = () => { if (dialog.open) dialog.close() }
  let serial = 0
  async function update(input, results) {
    const run = ++serial
    const q = input.value.trim()
    const site = getSite()
    if (!site) {
      results.innerHTML = html`<p>数据正在加载，请稍后重试。</p>`
      return
    }
    if (!q) {
      results.innerHTML = html`<h2>从一个方向开始</h2><div class="suggestions">
       ${site.front.subjects.slice(0, 8).map(s => html`<a href="${href('atlas', '', { subject: s.name })}">${s.name}</a>`)}</div>`
      return
    }
    try {
      if (!site.library || !site.atlas) results.innerHTML = html`<p>正在载入索引…</p>`
      await site.load('library', 'atlas')
      if (serial !== run || !dialog.open) return
      const papers = selectBooks(site.library, { q })
      const paths = selectPaths(site.atlas, { q })
      const guides = findGuides(site.front, q)
      const drafts = filterDrafts(site.front, q)
      const total = paths.length + papers.length + guides.length + drafts.length
      results.innerHTML = html`${drafts.slice(0, 2).map(d => resultLink(href('draft', d.day), d.headline || d.title, '日稿'))}
        ${guides.slice(0, 2).map(r => resultLink(href('guide', r.id), r.theme, '专题'))}
        ${paths.slice(0, 3).map(p => resultLink(href('path', p.id), p.title, '路径'))}
        ${papers.slice(0, 5).map(p => resultLink(href('paper', p.id), p.zh || p.title, '文献'))}
        ${total ? html`<a class="wide-link" href="${go(q)}">查看全部 ${fmt(total)} 条结果 ${ico('arrow')}</a>` :
          html`<p>没有找到相关结果。可以尝试题名片段、作者姓氏或其他关键词。</p>`}`
    } catch {
      if (serial === run) results.innerHTML = html`<p>索引暂时不可用，请检查网络后重试。</p>`
    }
  }
  function show() {
    if (dialog.open) return
    dialog.innerHTML = html`<form role="search" class="lookup">${ico('search', 23)}
      <input type="search" autocomplete="off" maxlength="180" aria-label="全站搜索" placeholder="搜索文献、作者、DOI 或研究问题">
      <button class="dismiss" type="button" aria-label="关闭搜索">${ico('close', 20)}</button></form>
      <div class="hits" aria-live="polite"></div>`
    const input = dialog.querySelector('input'), output = dialog.querySelector('.hits')
    dialog.querySelector('.dismiss').onclick = hide
    dialog.querySelector('form').onsubmit = event => {
      event.preventDefault()
      if (input.value.trim()) { location.hash = go(input.value.trim()); hide() }
    }
    dialog.showModal()
    input.focus()
    let timer
    input.oninput = event => {
      clearTimeout(timer)
      if (!event.isComposing) timer = setTimeout(() => update(input, output), 90)
    }
    update(input, output)
  }
  dialog.addEventListener('click', event => {
    if (event.target.closest('a')) hide()
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) hide()
    }
  })
  dialog.addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const elements = [...dialog.querySelectorAll('input, a')]
    const index = elements.indexOf(document.activeElement)
    e.preventDefault()
    elements[(index + (e.key === 'ArrowDown' ? 1 : -1) + elements.length) % elements.length]?.focus()
  })
  return { show, hide }
}

export function searchPage(data, saved, state) {
  const q = state.query.q || ''
  const papers = selectBooks(data.library, { q })
  const paths = selectPaths(data.atlas, { q })
  const guides = findGuides(data.front, q)
  const drafts = filterDrafts(data.front, q)
  const results = { drafts, papers, paths, guides }
  const kinds = [['drafts', '日稿'], ['papers', '文献'], ['paths', '阅读路径'], ['guides', '研读专题']]
  const active = Object.hasOwn(results, state.query.type) ? state.query.type : kinds.find(([k]) => results[k].length)?.[0] || 'papers'
  const block = paginate(results[active], state.query.page, 12)
  const total = papers.length + paths.length + guides.length + drafts.length
  return html`<div class="wrap pad-page">
    ${heading('搜索结果', '共找到 ' + fmt(total) + ' 条与“' + q + '”相关的结果。', formSearch(q, '搜索文献、作者或问题'))}
    <div class="subject-cloud"><a href="${href('convex', '', { tab: 'papers', q })}">检索凸优化图谱 ${ico('arrow', 14)}</a>${kinds.map(([key, label]) =>
      html`<a class="${active === key ? 'on' : ''}" href="${href('search', '', { q, type: key })}">${label}　${fmt(results[key].length)}</a>`)}</div>
    <div class="${active === 'paths' ? 'path-grid' : 'search-body'}">
    ${block.items.map(item => active === 'drafts' ? issueCard(item) : active === 'papers' ? paperRow(item, saved, { focus: true }) :
      active === 'paths' ? pathCard(item) : resultLink(href('guide', item.id), item.theme + '　' + item.question, '专题'))}
    </div>${!block.total && empty('没有找到匹配内容', '请换一个关键词，或查看其他分类。', '#library', '浏览文献库')}
    ${pageLinks(state, block)}</div>`
}
