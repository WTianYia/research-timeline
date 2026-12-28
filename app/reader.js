// Browser-independent, one-page-at-a-time PDF reader. The PDF bytes stay intact.
import { html, ico } from './view.js'

export function readerMarkup(issue) {
  return html`<section class="pdf-pane" id="reader" data-day="${issue.day}" data-pages="${issue.pages}" aria-label="日稿全文">
    <div class="section-head"><h2>全文阅读</h2><a class="quiet" href="/drafts/${issue.day}.pdf" target="_blank" rel="noopener">打开原始 PDF ${ico('out', 15)}</a></div>
    <div class="reader-box">
      <div class="reader-tools">
        <button type="button" data-turn="-1" aria-label="上一页">${ico('left', 17)}</button>
        <label><select aria-label="选择页码" data-pdf-number>
          ${Array.from({ length: issue.pages }, (_, i) => html`<option value="${i + 1}">${i + 1}</option>`)}
        </select> / ${issue.pages}</label>
        <button type="button" data-turn="1" aria-label="下一页">${ico('right', 17)}</button>
        <div class="reader-zoom"><button type="button" data-zoom aria-label="切换缩放比例">100%</button>
        <button type="button" data-expand aria-label="切换宽屏阅读" aria-pressed="false">${ico('out', 18)}</button></div>
      </div>
      <div class="pdf-area" tabindex="0" role="region" aria-label="使用左右方向键翻页"><p role="status" aria-live="polite">正在载入原稿…</p></div>
      <div class="reader-bottom">
        <button type="button" data-turn="-1">${ico('left', 15)} 上一页</button>
        <small aria-live="polite"></small>
        <button type="button" data-turn="1">下一页 ${ico('right', 15)}</button>
      </div>
    </div>
  </section>`
}

function fitPage(canvas) {
  // Remove only blank display margins. Include all printed objects, equations and page numbers.
  const { width: w, height: h } = canvas
  const img = canvas.getContext('2d').getImageData(0, 0, w, h).data
  let l = w, r = 0, t = h, b = 0
  for (let y = 0, at = 0; y < h; y++) {
    for (let x = 0; x < w; x++, at += 4) {
      if (img[at] > 246 && img[at + 1] > 246 && img[at + 2] > 246) continue
      if (x < l) l = x
      if (x > r) r = x
      if (y < t) t = y
      if (y > b) b = y
    }
  }
  if (!(r > l && b > t)) return canvas
  const padding = Math.ceil(w * .032)
  l = Math.max(0, Math.min(l - padding, Math.floor(w * .14)))
  r = Math.min(w, Math.max(r + padding, Math.floor(w * .83)))
  t = Math.max(0, t - padding)
  b = Math.min(h, b + padding)
  const out = document.createElement('canvas')
  out.width = r - l
  out.height = b - t
  out.getContext('2d').drawImage(canvas, l, t, out.width, out.height, 0, 0, out.width, out.height)
  return out
}

export function enableReader(section, state) {
  if (!section) return () => {}
  const area = section.querySelector('.pdf-area')
  const selector = section.querySelector('[data-pdf-number]')
  const message = area.querySelector('p')
  const zoom = section.querySelector('[data-zoom]')
  const count = Number(section.dataset.pages)
  const day = section.dataset.day
  const url = '/drafts/' + day + '.pdf'
  let stopped = false, number = 1, token = 0, loading, pdf, task, scale = 0
  const controller = new AbortController()
  const options = { signal: controller.signal }

  async function documentTask() {
    const lib = await import('./pdf.mjs')
    if (stopped) return null
    lib.GlobalWorkerOptions.workerSrc = new URL('./worker.mjs', import.meta.url).href
    loading = lib.getDocument({ url, useWasm: false, disableWorkerRendering: true, isEvalSupported: false })
    return loading.promise
  }

  async function show(next, jump = true) {
    number = Math.min(count, Math.max(1, Number.parseInt(next, 10) || 1))
    const run = ++token
    if (task) task.cancel()
    selector.value = String(number)
    section.querySelectorAll('[data-turn]').forEach(button => {
      button.disabled = +button.dataset.turn < 0 ? number === 1 : number === count
    })
    section.querySelector('.reader-bottom small').textContent = '第 ' + number + ' / ' + count + ' 页'
    message.textContent = '正在载入第 ' + number + ' 页…'
    message.hidden = false
    if (jump) {
      history.replaceState(null, '', '#draft/' + day + '?p=' + number)
      state.query.p = String(number)
      section.scrollIntoView({ block: 'start' })
    }
    try {
      pdf ||= documentTask()
      const doc = await pdf
      if (!doc || stopped || run !== token) return
      const page = await doc.getPage(number)
      if (stopped || run !== token) return
      const canvas = document.createElement('canvas')
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: Math.min(2310 / base.width, 3300 / base.height) })
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      task = page.render({ canvas, viewport, background: 'white' })
      await task.promise
      if (stopped || run !== token) return
      task = null
      const display = fitPage(canvas)
      display.setAttribute('role', 'img')
      display.setAttribute('aria-label', day + ' 研究初稿，第 ' + number + ' 页。可打开原始 PDF 阅读文本。')
      message.hidden = true
      area.replaceChildren(message, display)
      area.scrollLeft = 0
      page.cleanup()
    } catch {
      if (stopped || run !== token) return
      area.replaceChildren(message)
      message.hidden = false
      message.textContent = '页面暂时无法显示，请使用上方的“打开原始 PDF”。'
      if (!loading) pdf = null
    }
  }

  selector.addEventListener('change', () => show(selector.value), options)
  document.querySelectorAll('[data-pdf-page]').forEach(button => button.addEventListener('click', e => {
    e.preventDefault()
    show(button.dataset.pdfPage)
  }, options))
  section.querySelectorAll('[data-turn]').forEach(button =>
    button.addEventListener('click', () => show(number + Number(button.dataset.turn)), options))
  area.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    show(number + (e.key === 'ArrowLeft' ? -1 : 1))
  }, options)
  zoom.addEventListener('click', () => {
    scale = (scale + 1) % 3
    area.dataset.magnification = String(scale)
    zoom.textContent = ['100%', '150%', '200%'][scale]
  }, options)
  const expand = section.querySelector('[data-expand]')
  expand.addEventListener('click', () => {
    const wide = document.querySelector('.draft-page')?.classList.toggle('wide-reading')
    expand.setAttribute('aria-pressed', String(wide))
    section.scrollIntoView({ block: 'start' })
  }, options)
  show(state.query.p || 1, Boolean(state.query.p))
  return () => {
    stopped = true
    controller.abort()
    task?.cancel()
    loading?.destroy().catch(() => {})
  }
}
