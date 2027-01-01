// Page through the sealed search partitions, without ever retaining the entire corpus.
import { normalize } from './store.js'

export function selected(row, terms, query) {
  if (query.method && !row[11].includes(query.method)) return false
  if (query.tier === 'relevant' && row[8] >= 3) return false
  if (/^[0-4]$/.test(query.tier) && String(row[8]) !== query.tier) return false
  if (query.kind && row[4] !== query.kind) return false
  if (query.year && String(row[3]) !== query.year) return false
  if (terms.length === 0) return true
  const text = normalize([row[1], row[2], row[3], row[5], row[6], row[7]].join(' '))
  return terms.every(t => text.includes(t))
}

export async function scan({ files, query, start, limit }, post) {
  const keys = Object.keys(files).filter(k => /^[pq]/.test(k) &&
    (!query.tier || (query.tier === '4' ? k[0] === 'q' : k[0] === 'p'))).sort()
  const terms = normalize(query.q).split(' ').filter(Boolean)
  let matched = 0
  const results = []
  for (let i = 0; i < keys.length; i += 3) {
    const blocks = await Promise.all(keys.slice(i, i + 3).map(async k => {
      const r = await fetch('/api/space/' + files[k], { credentials: 'omit', signal: AbortSignal.timeout(30000) })
      if (!r.ok) throw Error('part')
      return r.json()
    }))
    for (const block of blocks) {
      for (const record of block) {
        if (!selected(record, terms, query)) continue
        if (++matched > start) results.push(record)
        if (results.length > limit) return post({ results: results.slice(0, limit), more: true })
      }
    }
    post({ progress: Math.min(keys.length, i + 3), total: keys.length, partial: results })
  }
  post({ results, more: false })
}

if (typeof self !== 'undefined' && !self.document) {
  self.onmessage = ({ data }) => scan(data, value => self.postMessage(value)).catch(() => self.postMessage({ failed: true }))
}
