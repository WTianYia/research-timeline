import { href, related, normalize, matches } from './store.js'
import { html, ico, pad, fmt, date, time, link, empty, heading, formSearch, paperRow, saveButton } from './view.js'

const share = html`<button data-do="copy" type="button" class="quiet">${ico('link', 17)} 复制链接</button>`
const gone = html`<div class="wrap pad-page">${empty('该条目暂不可用', '它可能随来源更新发生了变化，请返回后重新查找。')}</div>`
const trail = (caption, url) => html`<div class="trail"><a href="${url}">${ico('back', 17)} ${caption}</a>${share}</div>`
const external = (url, label, style = 'secondary') => html`<a class="${style}" href="${url}" rel="noopener noreferrer" target="_blank">${label} ${ico('out', 16)}</a>`

function sequence(data, saved, state) {
  const { front, library } = data
  const guided = state.page === 'guide'
  const items = guided ? data.reading.routes : data.atlas
  const current = items.find(row => row.id === state.id)
  if (!current) return gone
  const steps = guided ? current.steps : current.questions
  const number = items.indexOf(current)
  const next = guided ? items[(number + 1) % items.length] : items.slice(number + 1).find(x => x.subject === current.subject)
  const count = new Set(steps.flatMap(s => s.ids)).size
  const parent = guided ? '#guides' : href('atlas', '', { subject: current.subject })
  return html`<div class="wrap detail">
    ${trail(guided ? '全部研读专题' : '问题地图', parent)}
    <div class="reading-layout">
      <article class="sequence">
        <div class="kicker">${guided ? '专题研读　' + pad(number + 1) + ' / ' + pad(front.themes.length) : current.subject}</div>
        <h1>${current.theme || current.title}</h1>
        ${guided && html`<p class="prompt">${current.question}</p>`}
        <p class="lead">${current.opening || current.note}</p>
        <div class="muted">${steps.length} ${guided ? '个步骤' : '组问题'} <i>·</i> ${count} 篇文献 <i>·</i> 模型辅助整理</div>
        ${steps.map((step, i) => html`<section class="step" id="step-${i}" tabindex="-1">
          <h2><span>${pad(i + 1)}</span>${step.title || step.name}</h2>
          <p class="body-copy">${step.compare || step.question}</p>
          ${step.ids.map(id => library.byId.get(id)).filter(Boolean).map(p => paperRow(p, saved, { focus: !guided }))}
          ${!step.ids.length && html`<p class="notice">该问题暂时没有可核对 DOI 或 arXiv 编号的题录。${link('按题名检索', href('library', '', { q: step.name }))}</p>`}
          ${step.check && html`<div class="note"><h3>对读时核实</h3><p>${step.check}</p></div>`}
        </section>`)}
        ${current.closing && html`<section class="step"><h2>研读小结</h2><p class="body-copy">${current.closing}</p></section>`}
        <div class="next">${next ? link('继续阅读　' + (next.theme || next.title), href(state.page, next.id)) : link('返回本方向', parent)}</div>
      </article>
      <aside class="side-box contents"><details open class="toc">
        <summary>阅读目录 ${ico('down', 17)}</summary>
        ${steps.map((step, i) => html`<button type="button" data-do="step" data-index="${i}"><span>${pad(i + 1)}</span>${step.title || step.name}</button>`)}
        <p>阅读建议用于梳理问题和比较假设。核对结论时请关注论文版本与定理条件。</p></details>
      </aside>
    </div>
  </div>`
}

export function citation(p) {
  const volume = (p.volume || '') + (p.issue ? '(' + p.issue + ')' : '')
  const ref = [p.journal, volume, p.pages, p.year].filter(Boolean).join(', ')
  return [p.authors, p.title, ref, p.doi ? 'https://doi.org/' + p.doi : 'arXiv:' + p.arxiv]
    .filter(Boolean).map(s => s.trim().replace(/\.$/, '')).join('. ')
}

function bookLink(p) {
  if (!p) return ''
  return html`<a class="book-link" href="${href('paper', p.id)}">
    <strong>${p.zh || p.title}</strong><small>${[p.journal || 'arXiv', p.year].filter(Boolean).join(' · ')}</small>${ico('right', 16)}</a>`
}

function connections(net, library, p) {
  const { cited, citing, pairs } = related(net, p.id)
  const groups = [['本文可能引用', cited], ['可能引用本文', citing]]
  if (!cited.length && !citing.length && !pairs.length) return ''
  return html`<section class="step">
    <h2>文献关系</h2>
    ${pairs.map(pair => html`<div class="compare">
      <h3>${pair.common}</h3><div class="ordered-papers">
        ${bookLink(library.byId.get(pair.left))}${bookLink(library.byId.get(pair.right))}
      </div>
      <p>${pair.difference}</p>
    </div>`)}
    ${(cited.length || citing.length) > 0 && html`<p class="muted">下列引文由参考文献条目自动匹配，未标注“已核对”的关系仍需回到原文确认。</p>
    ${groups.map(([label, rows]) => rows.length ? html`<details class="refs">
      <summary>${label} <span>${rows.length}</span>${ico('down')}</summary>
      ${rows.map(row => html`<div>${row.confirmed ? html`<small>已核对</small>` : ''}${bookLink(library.byId.get(row.id))}</div>`)}
    </details>` : '')}`}
  </section>`
}

function paper(data, saved, state) {
  const { library, atlas, reading, network } = data
  const p = library.byId.get(state.id)
  if (!p) return gone
  const note = reading.notes[p.id]
  const finding = note?.finding
  const guide = reading.routes.find(r => r.steps.some(s => s.ids.includes(p.id)))
  const path = atlas.find(a => a.id === p.path)
  const question = path?.questions.find(q => q.ids.includes(p.id))
  return html`<div class="wrap detail">
    ${trail('文献库', '#library')}
    <div class="reading-layout article-layout">
      <article class="sequence">
        <div class="meta"><span class="source ${p.doi ? 'journal' : 'arxiv'}">${p.journal || (p.arxiv ? 'arXiv' : '期刊')}</span>
          ${p.year && html`<span>${p.year}</span>`}${p.subject && html`<a href="${href('atlas', '', { subject: p.subject })}">${p.subject}</a>`}
        </div>
        <h1 class="paper-title">${p.zh || p.title}</h1>
        ${p.zh && html`<p class="english" lang="en">${p.title}</p>`}
        <p class="author-list">${p.authors || '署名请以原文为准'}</p>
        <div class="paper-actions">
          ${p.doi && external('https://doi.org/' + p.doi, '出版商原文', 'primary')}
          ${p.arxiv && external('https://arxiv.org/abs/' + p.arxiv, 'arXiv 原文', p.doi ? 'secondary' : 'primary')}
          <a class="secondary" href="${href('convex', '', { paper: p.id })}">在凸优化图谱中查找 ${ico('arrow', 16)}</a>
          ${saveButton(p.id, saved, true)}
        </div>
        ${(p.focus || note) && html`<section class="step first-note">
          <h2>阅读重点</h2>
          <p class="body-copy">${note?.focus || p.focus}</p>
          <p class="muted">模型辅助整理${note?.basis && html`　·　依据${note.basis}`}，请以对应版本原文为准。</p>
          ${note?.check && html`<div class="note"><h3>带着问题阅读</h3><p>${note.check}</p></div>`}
        </section>`}
        ${finding && html`<section class="step">
          <h2>原文定位与提要</h2>
          <p class="muted">${finding.locator}　·　所读版本 PDF 第 ${finding.page} 页，其他版本可能不同。</p>
          ${[['前提条件', finding.setup], ['主要结论', finding.conclusion], ['适用边界', finding.caution]].map(([label, content]) =>
            content && html`<h3 class="subhead">${label}</h3><p class="body-copy">${content}</p>`)}
        </section>`}
        ${note?.peer && html`<section class="step"><h2>建议对读</h2><p class="body-copy">${note.compare}</p>${bookLink(library.byId.get(note.peer))}</section>`}
        ${connections(network, library, p)}
        <section class="step citation"><div class="section-head"><h2>引用信息</h2><button type="button" data-do="cite" class="quiet">${ico('copy', 17)} 复制引用</button></div>
          <p id="citation">${citation(p)}</p></section>
      </article>
      <aside class="side-box related">
        <h2>文献索引</h2>
        ${p.doi && html`<p>DOI</p><strong>${p.doi}</strong>`}
        ${p.arxiv && html`<p>arXiv</p><strong>${p.arxiv}</strong>`}
        ${p.day && html`<p>${p.dateKind === 'announcement' ? '公告日' : p.dateKind === 'online' ? '在线出版日' : '登记日'}</p><strong>${date(p.day)}</strong>`}
        ${p.tags && html`<div class="keywords">${p.tags.map(tag => html`<a href="${href('library', '', { q: tag })}">${tag}</a>`)}</div>`}
        ${path && html`<div class="side-reading"><p>所属路径</p>${link(path.title, href('path', path.id))}<p>${question?.question}</p></div>`}
        ${guide && html`<div class="side-reading"><p>研读专题</p>${link(guide.theme, href('guide', guide.id))}</div>`}
      </aside>
    </div>
  </div>`
}

export function details(data, saved, state) {
  return state.page === 'paper' ? paper(data, saved, state) : sequence(data, saved, state)
}

function checks(front) {
  return html`<div class="sources-split">
    ${[['arxiv', 'arXiv', '公告'], ['journals', '期刊', '查收到']].map(([key, label, desc]) => {
      const row = front.checks[key]
      if (!row) return ''
      return html`<div><h3>${label} <span class="status ${!row.complete ? 'incomplete' : ''}"><i></i>${row.complete ? '已核对' : '待补查'}</span></h3>
      <strong>${date(row.date)} ${desc === '公告' ? '公告' : '查收截止'}</strong>
      <p>${key === 'arxiv' ? front.categories.length + ' 个分类' : front.journals.length + ' 本期刊'}　·　${front.recent.filter(item => item.source === label).length} 篇入选</p>
      <small>最近检查　${time(row.finished)}</small></div>`
    })}
  </div>`
}

export function progressPage(data) {
  const { front } = data
  const stats = front.stats
  return html`<div class="wrap pad-page">
    ${heading('研究进展', '更新于 ' + time(front.updated) + '（北京时间）',
      html`<button class="secondary" data-do="retry">${ico('refresh', 16)} 检查更新</button>`)}
    <div class="stats">
      ${[['公开题录', stats.papers, '#library'], ['阅读路径', stats.paths, '#atlas'],
        ['研究问题', stats.questions, '#atlas'], ['研读专题', front.themes.length, '#guides']].map(([label, n, url]) =>
        html`<a href="${url}"><small>${label} ${ico('out', 15)}</small><strong>${fmt(n)}</strong></a>`)}
    </div>
    <div class="process-grid">
      <article>
        ${front.issues.length > 0 && html`<section class="daily">
          <div class="section-head"><h2>每日一稿</h2><span class="results">${front.issues.length} 篇研究初稿</span></div>
          <p class="explain">点击方向可打开已交付的完整稿件。内部复核轮次不代表独立同行评审。${link('全部日稿', '#daily')}</p>
          ${front.issues.slice(0, 5).map(issue => html`<article class="issue">
            <time>${date(issue.day)}</time>
            <div><h3><a href="${href('draft', issue.day)}">${issue.headline || issue.title} ${ico('out', 15)}</a></h3>
              <p>${issue.pages} 页 <i>·</i> ${issue.references} 篇参考文献 <i>·</i> ${issue.rounds} 轮复核</p>
            </div><span>${issue.submitted ? '已投稿' : '未投稿'}${!issue.reviewed && ' · 待独立审阅'}</span></article>`)}
          </section>`}
        <section class="source-report"><div class="section-head"><h2>文献追踪</h2>${link('查看追踪来源', '#sources')}</div>
          ${checks(front)}
        </section>
        <section class="source-report"><h2>文献关系与组合研究</h2>
          <p class="body-copy">公开题录之间已整理出 ${fmt(stats.comparisons)} 组对读建议。共匹配到 ${fmt(stats.links)} 条引文线索，其中 ${fmt(stats.confirmed)} 条已人工核对。文献详情页可查看对应的文献与建议。</p>
          <p class="body-copy">组合研究记录了 ${fmt(stats.candidates)} 条候选组合。这个数字表示待考察的线索数量，具体假设和结论仍需验证。</p>
          ${link('从文献库开始', '#library')}
        </section>
      </article>
      <aside class="side-box about">
        <h2>关于数学空间</h2>
        <p>数学空间整理数学研究中的文献、问题与阅读顺序。你可以从一个具体问题出发，也可以跟随专题，逐步比较不同论文的结论。</p>
        <h3>内容怎样更新</h3>
        <p>文献查收、问题整理或研究稿交付完成后，网站同步通过检查的公开字段。打开的页面会自动检查更新。所有时间均为北京时间。</p>
        <h3>怎样使用资料</h3>
        <p>阅读提示和关系匹配有模型参与，可能存在偏差。引用前请以出版商或 arXiv 上对应版本的原文为准。</p>
        <h3>关于收藏</h3><p>无需账户，收藏只保存在当前浏览器。清除网站数据会同时清除收藏。</p>
      </aside>
    </div></div>`
}

export function sourcePage(data, state) {
  const { front } = data
  const q = state.query.q
  const journals = front.journals.filter(j => matches(normalize([j.code, j.zh, j.title, j.issn].join(' ')), q))
  return html`<div class="wrap detail sources">
    ${trail('研究进展', '#progress')}
    ${heading('追踪来源', '按公告和期刊查收记录整理。入选数为当前重点追踪文献的累计数量。')}
    ${checks(front)}
    <h2>arXiv 分类</h2><p>分类内的数字对应最近核对的公告。跨分类文献可能重复出现。</p>
    <div class="category-grid">
      ${front.categories.map(c => html`<a href="https://arxiv.org/list/${c.code}/recent" rel="noopener noreferrer" target="_blank">
        <strong>${c.code} ${ico('out', 17)}</strong><p>新稿 ${c.new} <i>·</i> 交叉 ${c.cross} <i>·</i> 修订 ${c.replacement}</p>
        </a>`)}
    </div>
    <div class="section-head"><h2>期刊目录 <small>${journals.length}</small></h2>${formSearch(q, '检索刊名、简称或 ISSN')}</div>
    ${journals.map(row => html`<div class="journal-row">
       <span>${row.code}</span><div><strong>${row.title}</strong><p>${row.zh} <i>·</i> ISSN ${row.issn}</p></div>
       ${row.count ? link(row.count + ' 篇入选', href('library', '', { source: 'tracked-journals', jp: row.code })) : html`<small>暂无入选</small>`}
    </div>`)}
    ${!journals.length && empty('没有匹配的期刊', '请尝试期刊简称或 ISSN。', '#sources', '查看全部来源')}
  </div>`
}
