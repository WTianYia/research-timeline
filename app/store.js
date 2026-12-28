export const parts = ['front', 'library', 'atlas', 'reading', 'network']
const endpoint = '/api/space/'
const frontKey = 'mathspace:front:v1'
const savedKey = 'mathspace:bookmarks:v1'

export function route(hash = '') {
  const [path, query] = hash.replace(/^#\/?/, '').split('?')
  const [page, id] = path.split('/')
  const params = new URLSearchParams(query)
  return { page: page || 'home', id: id || '', query: Object.fromEntries(params) }
}

export function href(page, id = '', params = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== '' && value != null && !(key === 'page' && Number(value) === 1)) query.set(key, value)
  }
  return '#' + (page || 'home') + (id ? '/' + encodeURIComponent(id) : '') + (query.size ? '?' + query : '')
}

export function normalize(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/(?:https?:\/\/)?(?:dx\.)?doi\.org\/|(?:https?:\/\/)?arxiv\.org\/abs\/|(?:arxiv|doi)\s*:\s*/gi, '')
    .replace(/[\s–—-]+/g, ' ').trim()
}

export function matches(text, query) {
  return !query || normalize(query).split(' ').every(term => text.includes(term))
}

export function searchText(row) {
  return normalize([row.title, row.zh, row.authors, row.journal, row.jp, row.year, row.doi, row.arxiv,
    row.subject, row.source, row.theme, row.focus, ...(row.tags || [])].filter(Boolean).join(' '))
}

export function buildLibrary(rows) {
  const byId = new Map()
  const texts = new Map()
  for (const row of rows) {
    byId.set(row.id, row)
    texts.set(row.id, searchText(row))
  }
  const latest = rows.filter(x => x.source).sort((a, b) =>
    (b.day || '').localeCompare(a.day || '') || Number(!!b.zh) - Number(!!a.zh) || b.id.localeCompare(a.id))
  const sorted = rows.filter(x => !x.source).sort((a, b) => (b.year || '').localeCompare(a.year || '') ||
    a.title.localeCompare(b.title))
  return { byId, texts, all: [...latest, ...sorted] }
}

export function selectBooks(lib, query, saved) {
  let items = saved ? [...saved].reverse().map(id => lib.byId.get(id)).filter(Boolean) : lib.all
  const words = normalize(query.q).split(' ').filter(Boolean)
  if (words.length) items = items.filter(x => words.every(w => lib.texts.get(x.id).includes(w)))
  if (query.source === 'tracked') items = items.filter(p => p.source)
  else if (query.source === 'tracked-arxiv') items = items.filter(p => p.source === 'arXiv')
  else if (query.source === 'tracked-journals') items = items.filter(p => p.source === '期刊')
  else if (query.source === 'arXiv') items = items.filter(p => p.arxiv)
  else if (query.source === '期刊') items = items.filter(p => p.doi)
  else if (query.source) items = items.filter(p => p.source === query.source)
  if (query.subject) items = items.filter(p => p.subject === query.subject)
  // The journal directory counts tracked selections only. Archive records can have the same journal name.
  if (query.jp) items = items.filter(p => p.source === '期刊' && p.jp === query.jp)
  if (query.year) items = items.filter(p => p.year === query.year)
  if (query.sort === 'year') items = [...items].sort((a, b) => (b.year || '').localeCompare(a.year || ''))
  if (query.sort === 'title') items = [...items].sort((a, b) => a.title.localeCompare(b.title))
  return items
}

export function selectPaths(paths, query) {
  return paths.filter(p => (!query.subject || p.subject === query.subject) &&
    (!query.q || matches(normalize([p.title, p.subject, p.note, ...p.questions.flatMap(q => [q.question, q.name])].join(' ')), query.q)))
}

export function related(network, id) {
  const cited = [], citing = []
  for (const [source, target, confirmed] of network.links) {
    if (id === source) cited.push({ id: target, confirmed })
    if (id === target) citing.push({ id: source, confirmed })
  }
  return { cited, citing, pairs: network.pairs.filter(pair => pair.left === id || pair.right === id) }
}

export function paginate(rows, page, size = 15) {
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const current = Math.min(pages, Math.max(1, parseInt(page, 10) || 1))
  return { pages, current, total: rows.length, items: rows.slice((current - 1) * size, current * size) }
}

function local(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') } catch { return null }
}

export function bookmarks() {
  const value = local(savedKey)
  return new Set(Array.isArray(value) ? value.filter(id => /^p[a-f0-9]{15}$/.test(id)) : [])
}

export function saveBookmarks(set) {
  try { localStorage.setItem(savedKey, JSON.stringify([...set])); return true } catch { return false }
}

async function get(path, version) {
  const headers = version ? { 'If-None-Match': '"' + version + '"' } : {}
  const res = await fetch(endpoint + path, {
    cache: path === 'index' ? 'no-store' : 'default',
    credentials: 'omit', headers, signal: AbortSignal.timeout(15000)
  })
  if (res.status === 304) return null
  if (!res.ok) throw new Error('Data not available')
  return res.json()
}

export function validManifest(obj) {
  return obj?.schema === 1 && /^[a-f0-9]{64}$/.test(obj.version)
    && parts.every(key => /^[a-f0-9]{64}$/.test(obj.files?.[key]))
}

// A routine check of the literature sources must not reset zoom or scroll in an unchanged manuscript.
export function sameDraftPage(previous, next, day) {
  const hash = previous?.files?.['draft-' + day]
  return Boolean(hash && !previous.offline && !next.offline && hash === next.files?.['draft-' + day]
    && JSON.stringify(previous.front.issues) === JSON.stringify(next.front.issues))
}

export async function openEdition(previous, force = false) {
  let index, front, offline = false
  try {
    index = await get('index', force ? '' : previous?.version)
    if (!index || (!force && index.version === previous?.version)) return previous
    if (!validManifest(index)) throw new Error('Unsupported edition')
    front = await get(index.files.front)
    if (!front?.themes?.length || !front.recent || front.updated !== index.updated) throw new Error('Missing data')
    try { localStorage.setItem(frontKey, JSON.stringify({ index, front })) } catch { /* Optional cache. */ }
  } catch (error) {
    const cached = local(frontKey)
    if (previous || !validManifest(cached?.index) || !cached?.front?.themes?.length) throw error
    index = cached.index
    front = cached.front
    offline = true
  }
  const data = { version: index.version, files: index.files, front, offline }
  const pending = new Map()
  data.load = async (...names) => {
    await Promise.all(names.map(key => {
      if (!parts.includes(key)) throw new Error('Unknown section')
      if (data[key]) return
      if (!pending.has(key)) pending.set(key, get(index.files[key]).then(value => {
        data[key] = key === 'library' ? buildLibrary(value) : value
      }).finally(() => pending.delete(key)))
      return pending.get(key)
    }))
    return data
  }
  return data
}
