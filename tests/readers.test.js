import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildLibrary, selectBooks, selectPaths, href, route, related, paginate, validManifest } from '../app/store.js'
import { html, home, paperRow } from '../app/view.js'
import { citation } from '../app/detail.js'
import { descent, field } from '../app/figures.js'

test('route and pagination round-trip Chinese keywords and skip empty options', () => {
  assert.deepEqual(route(href('library', '', { q: '分裂 #算法 & 1', page: 1, source: '' })),
    { page: 'library', id: '', query: { q: '分裂 #算法 & 1' } })
  assert.equal(route('#paper/p123').id, 'p123')
  assert.equal(route('').page, 'home')
  assert.equal(paginate([], -1).current, 1)
  assert.deepEqual(paginate([1, 2, 3, 4, 5], 500, 2).items, [5])
})

test('search understands DOI URLs, accents, Chinese topics, sources and bookmarks', () => {
  const lib = buildLibrary([
    { id: 'a', title: 'On Stochastic Optimization', year: '2023', authors: 'Kurdyka, Łojasiewicz, José', doi: '10.1234/x', focus: '梯度法', subject: '优化' },
    { id: 'b', title: 'Bregman', arxiv: '2602.30011', year: '2026', source: 'arXiv' }
  ])
  for (const q of ['梯度法', '优化', 'Jose stoCHastic', 'https://doi.org/10.1234/x']) {
    assert.equal(selectBooks(lib, { q })[0].id, 'a')
  }
  assert.equal(selectBooks(lib, { q: 'arXiv:2602.30011' })[0].id, 'b')
  assert.deepEqual(selectBooks(lib, { q: 'bregman', source: '期刊' }), [])
  assert.deepEqual(selectBooks(lib, {}, new Set(['a', 'missing'])).map(p => p.id), ['a'])
  const paths = [{ title: '测试', questions: [{ question: '可行解如何得到？' }] }]
  assert.equal(selectPaths(paths, { q: '可行解' }).length, 1)
})

test('metadata is escaped at all render boundaries', () => {
  const value = '<img src=x onerror="alert(1)">'
  const paper = { id: 'pa', title: value, authors: value, doi: '10.1234/x' }
  const row = String(paperRow(paper, new Set()))
  assert.ok(row.includes('&lt;img') && !row.includes('<img'))
  assert.equal(html`<p>${['&', false, null, html`<b>${'x'}</b>`]}</p>`.toString(), '<p>&amp;<b>x</b></p>')
  assert.match(citation(paper), /https:\/\/doi.org\/10\.1234\/x$/)
  const front = { recent: [paper], subjects: [], stats: {}, issues: [], journals: [], categories: [],
    themes: [{ id: 'r1', theme: value, question: value }], updated: '2026-12-20T10:00:00+08:00', checks: {} }
  const markup = String(home({ front }, new Set(), 0, '全部'))
  assert.ok(!markup.includes('<img src=x'))
})

test('citation directions and comparisons remain distinct', () => {
  const result = related({ links: [['a', 'b', 0], ['c', 'a', 1]], pairs: [{ left: 'a', right: 'b' }] }, 'a')
  assert.equal(result.cited[0].id, 'b')
  assert.equal(result.citing[0].id, 'c')
  assert.equal(result.citing[0].confirmed, 1)
  assert.equal(result.pairs.length, 1)
  assert.ok(!validManifest({ version: 'invalid', files: {} }))
})

test('every plotted descent step decreases the displayed objective', () => {
  for (let i = 0; i < 6; i++) {
    const points = descent(i)
    assert.ok(points.length > 2)
    for (let j = 1; j < points.length; j++) assert.ok(field(...points[j], i) < field(...points[j - 1], i))
  }
})
