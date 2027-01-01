import { bookmarks, saveBookmarks, href, openEdition, route, sameDraftPage } from './store.js'
import { atlasPage, errorPage, feed, footer, header, hero, featureList, home, html, libraryPage, guidesPage,
  saveButton, tabs, time, empty, ico } from './view.js'
import { details, progressPage, sourcePage } from './detail.js'
import { dailyPage, draftPage } from './daily.js'
import { enableReader } from './reader.js'
import { surface } from './figures.js'
import { installSearch, searchPage } from './search.js'

const $ = q => document.querySelector(q)
const headerEl = $('#header'), main = $('#main'), footerEl = $('#footer')
const toast = $('#toast')
let site, saved = bookmarks(), slide = 0, source = '全部'
let disconnect = () => {}, rendering = 0, busy = false, clearToast
let current = route(location.hash)
const required = {
  home: [], convex: [], daily: [], draft: [], library: ['library'], saved: ['library'], paper: ['library', 'atlas', 'reading', 'network'],
  atlas: ['atlas'], path: ['atlas', 'library'], guide: ['reading', 'library'], guides: [],
  search: ['library', 'atlas'], progress: [], sources: []
}
const title = { search: '搜索结果', saved: '我的收藏', sources: '追踪来源', ...Object.fromEntries(tabs) }
const scrollMemory = new Map()
history.scrollRestoration = 'manual'

function notify(message) {
  clearTimeout(clearToast)
  toast.textContent = message
  toast.classList.add('shown')
  clearToast = setTimeout(() => toast.classList.remove('shown'), 3100)
}

function renderSlide() {
  if (!$('.hero')) return
  disconnect()
  $('.hero').innerHTML = hero(site.front, slide)
  disconnect = surface($('#surface'), slide, $('[data-do="rotate"]'))
}

function content(data, state) {
  switch (state.page) {
    case 'home': return home(data, saved, slide, source)
    case 'daily': return dailyPage(data, state)
    case 'draft': return draftPage(data, state)
    case 'library': case 'saved': return libraryPage(data, saved, state)
    case 'atlas': return atlasPage(data, state)
    case 'guides': return guidesPage(data)
    case 'paper': case 'guide': case 'path': return details(data, saved, state)
    case 'sources': return sourcePage(data, state)
    case 'progress': return progressPage(data)
    case 'search': return searchPage(data, saved, state)
    default: return empty('找不到这一页', '请从首页重新选择内容。')
  }
}

function titleFor(state) {
  const key = state.page === 'home' ? '' : (title[state.page] || main.querySelector('h1')?.textContent)
  document.title = key ? key + ' · 数学空间' : '数学空间 · MathSpace'
}

function topbar() {
  headerEl.innerHTML = header(current.page, saved.size)
}

async function render({ maintain = false, back = false } = {}) {
  const run = ++rendering
  const state = current
  const oldY = window.scrollY
  const target = maintain ? oldY : (back ? scrollMemory.get(location.hash) || 0 : 0)
  const previous = main.querySelector('input:focus')?.name
  topbar()
  const wait = setTimeout(() => { if (rendering === run) headerEl.classList.add('fetching') }, 130)
  main.setAttribute('aria-busy', 'true')
  try {
    if (!site) site = await openEdition()
    if (slide >= featureList(site.front).length) slide = 0
    const needs = Object.hasOwn(required, state.page) ? required[state.page] : []
    await site.load(...needs)
    if (run !== rendering) return
    let convex
    if (state.page === 'convex') convex = await import('./convex.js')
    if (run !== rendering) return
    const page = convex ? await convex.convexPage(state) : content(site, state)
    if (run !== rendering) return
    disconnect()
    main.innerHTML = html`${site.offline && html`<div class="offline">暂时无法获取新版，当前为 ${time(site.front.updated)} 的缓存。<button data-do="retry">重试</button></div>`}${page}`
    if (window.matchMedia('(max-width: 970px)').matches && $('.toc')) $('.toc').open = false
    disconnect = state.page === 'draft' ? enableReader($('#reader'), state) : surface($('#surface'), slide, $('[data-do="rotate"]'))
    if (convex) disconnect = convex.activate(main, state, () => render({ maintain: true }))
    footerEl.innerHTML = footer(site)
    titleFor(state)
    if (!maintain) main.focus({ preventScroll: true })
    if (previous && maintain) main.querySelector('input')?.focus({ preventScroll: true })
    if (!(state.page === 'draft' && state.query.p && !maintain)) window.scrollTo({ top: target, behavior: 'instant' })
  } catch (error) {
    if (run !== rendering) return
    main.innerHTML = errorPage
    footerEl.innerHTML = footer(site)
    console.warn('MathSpace load failed', error.name, error.message)
  } finally {
    clearTimeout(wait)
    if (run === rendering) {
      headerEl.classList.remove('fetching')
      main.removeAttribute('aria-busy')
    }
  }
}

async function refresh(force = false) {
  if (busy || document.hidden) return
  busy = true
  try {
    const next = await openEdition(site, force || site?.offline)
    if (next !== site || force) {
      const changed = site && next.version !== site.version
      if (changed && !force && (document.querySelector('dialog[open], main input:focus, main select:focus') ||
        window.getSelection()?.toString())) return
      const needs = Object.hasOwn(required, current.page) ? required[current.page] : []
      await next.load(...needs)
      const reading = !force && current.page === 'draft' && $('#reader')?.dataset.day === current.id
        && sameDraftPage(site, next, current.id)
      site = next
      if (reading) footerEl.innerHTML = footer(site)
      else await render({ maintain: true })
      if (changed) notify('已同步最新研究成果')
      else if (force) notify(next.offline ? '暂时无法连接，保留之前的版本' : '已更新至最新版本')
    }
  } catch {
    if (force) notify('暂时无法连接，已保留当前版本')
  } finally { busy = false }
}

function updateSaved() {
  topbar()
  if (current.page === 'saved') {
    render({ maintain: true })
    return
  }
  document.querySelectorAll('[data-save]').forEach(button => {
    const replacement = document.createElement('template')
    replacement.innerHTML = saveButton(button.dataset.save, saved, button.classList.contains('secondary'))
    const next = replacement.content.firstElementChild
    const focused = button === document.activeElement
    button.replaceWith(next)
    if (focused) next.focus({ preventScroll: true })
  })
}

function change(params) {
  const hash = href(current.page, current.id, { ...current.query, page: '', ...params })
  if (location.hash !== hash) location.hash = hash
}

function toggleMenu(open) {
  headerEl.classList.toggle('expanded', open)
  const btn = $('.mobilemenu')
  if (btn) {
    btn.setAttribute('aria-expanded', String(open))
    btn.setAttribute('aria-label', open ? '收起导航' : '展开导航')
    btn.innerHTML = ico(open ? 'close' : 'menu', 24)
  }
}

const search = installSearch(() => site)
document.addEventListener('click', async event => {
  const anchor = event.target.closest('a')
  if (!event.target.closest('.mobilemenu')) toggleMenu(false)
  if (anchor?.getAttribute('href') === '#main') {
    event.preventDefault()
    main.focus()
    return
  }
  if (anchor?.hash && anchor.origin === location.origin && !event.ctrlKey && !event.metaKey && event.button === 0) {
    if (anchor.hash === location.hash) {
      window.scrollTo({ top: 0, behavior: 'instant' })
      return
    }
    scrollMemory.delete(anchor.hash)
  }
  const btn = event.target.closest('button')
  if (!btn) return
  const { save, do: action, slide: select, feed: filter } = btn.dataset
  if (save) {
    saved.has(save) ? saved.delete(save) : saved.add(save)
    const ok = saveBookmarks(saved)
    updateSaved()
    notify(ok ? (saved.has(save) ? '已加入我的收藏' : '已取消收藏') : '浏览器禁止存储，本次收藏仅在当前页面有效')
  }
  if (action === 'menu') toggleMenu(!headerEl.classList.contains('expanded'))
  if (action === 'search') search.show()
  if (action === 'retry') refresh(true)
  if (action === 'next' || action === 'prev' || select != null) {
    const n = featureList(site.front).length
    slide = select != null ? Number(select) : (slide + (action === 'next' ? 1 : -1) + n) % n
    renderSlide()
    const focus = select != null ? '[data-slide="' + slide + '"]' : '[data-do="' + action + '"]'
    $(focus).focus({ preventScroll: true })
  }
  if (filter) {
    source = filter
    $('#recent').innerHTML = feed(site.front, saved, filter)
    $('[data-feed="' + filter + '"]').focus({ preventScroll: true })
  }
  if (action === 'copy' || action === 'cite') {
    try {
      const text = action === 'copy' ? location.href : $('#citation').textContent
      await navigator.clipboard.writeText(text)
      notify(action === 'copy' ? '已复制页面链接' : '已复制引用信息')
    } catch {
      notify('复制受限，请选中内容后手动复制')
    }
  }
  if (action === 'step') {
    const target = document.getElementById('step-' + btn.dataset.index)
    if (target) { target.scrollIntoView({ block: 'start' }); target.focus({ preventScroll: true }) }
  }
})
main.addEventListener('change', event => {
  const key = event.target.dataset.query
  if (key === 'source') change({ source: event.target.value, jp: '' })
  else if (key) change({ [key]: event.target.value })
})
main.addEventListener('submit', event => {
  event.preventDefault()
  const fields = new FormData(event.target)
  const params = Object.fromEntries([...fields].map(([key, val]) => [key, val.trim()]))
  if (current.page === 'convex' && event.target.dataset.convex) {
    const tab = event.target.dataset.convex
    const query = tab === 'papers' && current.query.tab === 'papers' ? { ...current.query, page: '' } : {}
    location.hash = href('convex', '', { ...query, tab, ...params })
    return
  }
  if (current.page === 'search' && params.q !== current.query.q) params.type = ''
  change(params)
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') toggleMenu(false)
  if ((event.key === '/' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k'))
      && !event.target.closest('input,select,textarea,[contenteditable]')) {
    event.preventDefault()
    search.show()
  }
})
window.addEventListener('hashchange', event => {
  scrollMemory.set(new URL(event.oldURL).hash, window.scrollY)
  current = route(location.hash)
  search.hide()
  render({ back: scrollMemory.has(location.hash) })
})
window.addEventListener('storage', () => {
  const latest = bookmarks()
  if ([...latest].join() !== [...saved].join()) { saved = latest; updateSaved() }
})
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })
window.addEventListener('online', () => refresh())
setInterval(() => refresh(), 45000)
render()
