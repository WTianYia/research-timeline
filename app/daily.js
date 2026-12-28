import { readerMarkup } from './reader.js'
import { href, normalize, matches, paginate } from './store.js'
import { html, ico, pad, fmt, date, link, empty, heading, formSearch, pageLinks, subjectMark } from './view.js'

const slug = issue => href('draft', issue.day)
const pdf = issue => '/drafts/' + issue.day + '.pdf'
const notice = issue => issue.reviewed ? '研究初稿' : '研究初稿 · 待独立审阅'
const chapters = { Introduction: '引言', Preliminaries: '预备知识', Method: '方法', 'Convergence Analysis': '收敛性分析',
  Application: '应用', 'Numerical Experiments': '数值实验', Conclusion: '结论', References: '参考文献' }

export function filterDrafts(front, q) {
  return front.issues.filter(d => matches(normalize([d.day, d.field, d.title, d.headline, d.prompt, d.intro,
    ...(d.keywords || [])].join(' ')), q))
}

export function issueCard(issue) {
  return html`<article class="daily-card">
    <div class="issue-cover"><span>MATHSPACE</span>
      ${subjectMark(Number(issue.day.slice(-2)))}
      <strong>${issue.day.slice(5).replace('-', ' / ')}</strong>
    </div>
    <div>
      <div class="meta"><time>${date(issue.day)}</time><span>${notice(issue)}</span></div>
      <h2><a href="${slug(issue)}">${issue.headline || issue.title}</a></h2>
      ${issue.headline && html`<p class="daily-en" lang="en">${issue.title}</p>`}
      <p class="daily-prompt">${issue.prompt || issue.intro || issue.field}</p>
      <div class="daily-actions">${link('阅读初稿', slug(issue))}<i></i>
        <a class="quiet" target="_blank" rel="noopener" href="${pdf(issue)}">PDF 原稿 ${ico('out', 15)}</a><span>${issue.pages} 页</span>
      </div>
    </div>
  </article>`
}

export function dailyPage(data, state) {
  const { front } = data
  const q = state.query.q
  const block = paginate(filterDrafts(front, q), state.query.page, 10)
  return html`<div class="wrap pad-page">
    ${heading('每日一稿', '共 ' + fmt(front.issues.length) + ' 篇已交付的英文研究初稿，按日期从新到旧排列。', formSearch(q, '日期、标题或关键词'))}
    <div class="reading-layout"><div class="daily-list">
      ${block.items.map(issueCard)}
      ${!block.total && empty('暂无符合条件的日稿', '可以查找标题中的关键词或日期。', '#daily', '查看全部日稿')}
      ${pageLinks(state, block)}
    </div>
    <aside class="side-box about"><h2>阅读说明</h2>
      <p>每日一稿记录从文献出发的数学研究尝试。点击标题可查看研究问题、章节目录、相关题录和完整 PDF。</p>
      <p>研究与写作有模型参与。内部复核不能替代独立审阅，稿中的证明、创新性与实验结论仍需验证。</p>
      ${link('查看研究进展', '#progress')}
    </aside></div>
  </div>`
}

export function draftPage(data, state) {
  const issues = data.front.issues
  const index = issues.findIndex(row => row.day === state.id)
  const issue = issues[index]
  if (!issue) return empty('没有找到这一天的日稿', '只有通过交付检查的版本才会公开。', '#daily', '查看全部日稿')
  const url = pdf(issue)
  const next = issues[index + 1] || issues[index - 1]
  return html`<div class="wrap detail draft-page">
    <div class="trail"><a href="#daily">${ico('back', 17)} 每日一稿</a>
      <button type="button" class="quiet" data-do="copy">${ico('link', 17)} 复制链接</button></div>
    <div class="reading-layout">
      <article class="sequence">
        <p class="kicker">${date(issue.day)}　/　${issue.field}</p>
        <h1 class="paper-title">${issue.headline || issue.title}</h1>
        ${issue.headline && html`<p class="english" lang="en">${issue.title}</p>`}
        <div class="muted">${notice(issue)} <i>·</i> ${issue.pages} 页 <i>·</i> ${issue.references} 篇参考文献</div>
        <div class="paper-actions">
          <a class="primary" href="${url}" data-pdf-page="1">在线阅读 ${ico('book', 17)}</a>
          <a class="secondary" href="${url}?download=1" download="MathSpace-${issue.day}.pdf">下载原稿 ${ico('down', 15)}</a>
        </div>
        ${issue.prompt && html`<div class="note"><h3>研究问题</h3><p>${issue.prompt}</p></div>`}
        ${issue.intro && html`<h2 class="extract-heading">摘要节选</h2><p class="abstract" lang="en">${issue.intro}</p>`}
        <div class="keywords">${issue.keywords.map(k =>
          html`<a href="${href('library', '', { q: k })}">${k}</a>`)}</div>
        <p class="disclosure">本稿由模型辅助研究和写作，供讨论和复核。${!issue.reviewed && '尚未经独立审阅。'}证明与实验结果请以原稿为准。</p>
        ${readerMarkup(issue)}
        ${issue.related.length > 0 && html`<section class="step"><h2>参考文献中的站内题录</h2>
          ${issue.related.map(row => html`<a class="book-link" href="${href('paper', row.id)}"><strong>${row.title}</strong>${ico('right', 16)}</a>`)}
        </section>`}
        ${next && html`<div class="next">${link('另一篇日稿　' + (next.headline || next.title), slug(next))}</div>`}
      </article>
      <aside class="side-box chapter-box">
        <h2>章节目录</h2>
        <p>点击章节，跳转到原稿对应页码。</p>
        ${issue.contents.map((chapter, i) => html`<a href="${url}#page=${chapter.page}" data-pdf-page="${chapter.page}" target="_blank" rel="noopener">
          <em>${pad(i + 1)}</em>${chapters[chapter.title] || chapter.title}<span>p. ${chapter.page}</span></a>`)}
        ${!issue.contents.length && html`<a href="${url}" target="_blank" rel="noopener">阅读全文 ${ico('out', 15)}</a>`}
      </aside>
    </div>
  </div>`
}
