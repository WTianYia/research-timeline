// Offline projection checks. This command does not contact the website.
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { parts, buildLibrary, validManifest, selectBooks, selectPaths } from '../app/store.js'
import { details } from '../app/detail.js'
import { draftPage } from '../app/daily.js'
import { home } from '../app/view.js'

const folder = resolve(process.argv[2] || '../../018.数学空间/tmp/网站预览')
const index = JSON.parse(await readFile(join(folder, 'index'), 'utf8'))
assert.ok(validManifest(index))
const data = {}
for (const [key, hash] of Object.entries(index.files)) {
  assert.match(hash, /^[a-f0-9]{64}$/)
  const raw = await readFile(join(folder, hash))
  assert.equal(createHash('sha256').update(raw).digest('hex'), hash)
  if (parts.includes(key)) {
    const content = gunzipSync(raw).toString('utf8')
    assert.doesNotMatch(content, /:\\\\|\\\\\\\\|file:|\.sqlite\b|[a-zA-Z0-9.\-_]+@[a-zA-Z0-9.-]+\.\w+|\"(?:team|private|provenance|paths_local|receipt|review_history|zip_sha256|pdf_sha256|evidence|proof)\":/i)
    data[key] = JSON.parse(content)
  } else {
    assert.match(key, /^draft-\d{4}-\d{2}-\d{2}$/)
    assert.equal(raw.subarray(0, 5).toString(), '%PDF-')
  }
}
const { front, atlas, reading, network } = data
data.library = buildLibrary(data.library)
const books = data.library.byId
const check = id => assert.ok(books.has(id), 'unresolved publication')
assert.equal(books.size, front.stats.papers)
assert.equal(front.updated, index.updated)
assert.equal(atlas.length, front.stats.paths)
assert.equal(front.stats.questions, atlas.flatMap(p => p.questions).length)
assert.equal(front.stats.links, network.links.length)
assert.equal(front.stats.comparisons, network.pairs.length)
assert.equal(front.themes.length, reading.routes.length)
assert.equal(front.issues.length + parts.length, Object.keys(index.files).length)
const saved = new Set()
const paths = new Set(atlas.map(row => row.id))
assert.equal(paths.size, atlas.length)
for (const p of books.values()) {
  assert.ok(p.arxiv || p.doi)
  assert.match(p.id, /^p[a-f0-9]{15}$/)
  if (p.path) assert.ok(paths.has(p.path))
}
for (const p of front.recent) check(p.id)
const ids = list => list.map(item => item.id).sort()
const library = data.library
assert.deepEqual(ids(selectBooks(library, { source: 'tracked' })), ids(front.recent))
for (const [source, name] of [['tracked-arxiv', 'arXiv'], ['tracked-journals', '期刊']]) {
  assert.deepEqual(ids(selectBooks(library, { source })), ids(front.recent.filter(p => p.source === name)))
}
for (const j of front.journals) {
  const matches = selectBooks(library, { jp: j.code })
  assert.equal(matches.length, j.count, 'unexpected selection for ' + j.code)
  assert.ok(matches.every(p => p.source === '期刊' && p.jp === j.code))
}
for (const s of front.subjects) {
  assert.equal(selectBooks(library, { subject: s.name }).length, s.papers)
  assert.equal(selectPaths(atlas, { subject: s.name }).length, s.paths)
}
for (const [a,b,s] of network.links) { check(a); check(b); assert.ok(s === 0 || s === 1) }
for (const pair of network.pairs) { check(pair.left); check(pair.right) }
for (const topic of reading.routes) {
  for (const step of topic.steps) step.ids.forEach(check)
  const rendered = String(details(data, saved, { page: 'guide', id: topic.id }))
  assert.ok(rendered.includes('class="sequence"'))
}
for (const path of atlas) {
  for (const q of path.questions) q.ids.forEach(check)
  assert.ok(String(details(data, saved, { page: 'path', id: path.id })).includes('class="sequence"'))
}
for (const draft of front.issues) {
  assert.ok(index.files['draft-' + draft.day])
  for (const section of draft.contents) assert.ok(section.page >= 1 && section.page <= draft.pages)
  for (const ref of draft.related) check(ref.id)
  assert.ok(String(draftPage(data, { id: draft.day })).includes('/drafts/' + draft.day + '.pdf'))
}
for (const p of front.recent) {
  const rendered = String(details(data, saved, { page: 'paper', id: p.id }))
  assert.ok(rendered.includes('class="paper-title"') && !rendered.includes('href="undefined"'))
}
assert.ok(String(home(data, saved, 0, '全部')).includes('id="recent"'))
console.log(JSON.stringify({ version: index.version.slice(0, 12), ...front.stats, tracked: front.recent.length,
  guides: reading.routes.length, journals: front.journals.length, drafts: front.issues.length }))
