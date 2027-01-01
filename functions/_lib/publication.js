// Public verification key only. Its non-exportable signing key lives in Windows CNG.
export const verifyKey = 'BB55W8lSo2Wcq28Iqgwd52e/CDkA183K1yoNGT+49J4n28EKFNzi2B+D3KYL70buanw8Z88eUCp3Zn5KWrE/Y1g='
const prefix = 'publication/mathspace/v1/'
const indexKey = prefix + 'index.json'
const convexKey = prefix + 'convex.json'
const hashPattern = /^[0-9a-f]{64}$/
const draftPattern = /^draft-\d{4}-\d{2}-\d{2}$/
const sections = ['atlas', 'front', 'library', 'network', 'reading']
const encoder = new TextEncoder()
const binary = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))
const response = (status, extra = {}) => new Response(null, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra }
})

async function digest(body) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', body))
  return Array.from(bytes, v => v.toString(16).padStart(2, '0')).join('')
}

async function authorize(request, resource, keyData) {
  const headers = request.headers
  const stamp = headers.get('X-MS-Date')
  const hash = headers.get('X-MS-Hash')
  const prev = headers.get('X-MS-Previous')
  const signature = headers.get('X-MS-Signature')
  if (!/^\d{10}$/.test(stamp) || Math.abs(Date.now() / 1000 - Number(stamp)) > 300 ||
      !hashPattern.test(hash) || !(prev === 'none' || hashPattern.test(prev)) ||
      !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return false
  const url = new URL(request.url)
  const message = ['MathSpace/1', 'PUT', url.hostname, resource, stamp, hash, prev].join('\n')
  const key = await crypto.subtle.importKey('raw', binary(keyData),
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, binary(signature), encoder.encode(message))
}

async function validIndex(data, convex = false) {
  const allowed = convex ? /^(?:overview|bridge|[pr][a-f0-9]|q[a-f0-9][0-3])$/ : draftPattern
  const mandatory = convex ? ['overview', 'bridge'] : sections
  if (!data || data.schema !== 1 || !hashPattern.test(data.version) || !data.files ||
      Object.keys(data).sort().join() !== 'files,schema,updated,version' ||
      !mandatory.every(section => Object.hasOwn(data.files, section)) ||
      Object.keys(data.files).some(k => !mandatory.includes(k) && !allowed.test(k)) ||
      (convex && !Object.keys(data.files).some(k => /^p[0-9a-f]$/.test(k))) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(data.updated) ||
      !Number.isFinite(Date.parse(data.updated))) return false
  const hashes = Object.fromEntries(Object.keys(data.files).sort().map(k => [k, data.files[k]]))
  return Object.values(hashes).every(h => typeof h === 'string' && hashPattern.test(h))
    && await digest(encoder.encode(JSON.stringify(hashes))) === data.version
}

async function commit(bucket, body, previous, convex = false, batch = null) {
  const dest = convex ? convexKey : indexKey
  let data
  try { data = JSON.parse(new TextDecoder().decode(body)) } catch { return response(400) }
  if (!(await validIndex(data, convex))) return response(422)
  const current = await bucket.get(dest)
  const before = current && await current.json()
  if ((before?.version || 'none') !== previous || (before && data.updated < before.updated)) return response(409)
  const changed = Object.entries(data.files).filter(([name, id]) => before?.files[name] !== id)
  if (!convex && changed.length > 40) return response(422)
  // Keep each signed request within the R2 subrequest budget. Receipts bind the
  // complete manifest bytes, so a different ordering or snapshot cannot reuse one.
  const receipt = convex ? prefix + 'verified/' + await digest(body) + '/' : ''
  let keys = changed.map(([name, id]) => prefix + (draftPattern.test(name) ? 'drafts/' : '') + id)
  if (convex) {
    if (batch !== null) {
      if (!/^[0-3]$/.test(batch)) return response(400)
      keys = Object.values(data.files).slice(Number(batch) * 32, (Number(batch) + 1) * 32).map(id => prefix + id)
      if (!keys.length) return response(400)
    } else {
      keys = Array.from({ length: Math.ceil(Object.keys(data.files).length / 32) }, (_, i) => receipt + i)
    }
  }
  for (let i = 0; i < keys.length; i += 5) {
    const objects = await Promise.all(keys.slice(i, i + 5).map(key => bucket.head(key)))
    if (objects.some(o => !o || !o.size)) return response(409)
  }
  if (convex && batch !== null) {
    await bucket.put(receipt + batch, encoder.encode(data.version))
    return response(204)
  }
  // Compare-and-swap prevents a delayed publisher from moving the front page backwards.
  const saved = await bucket.put(dest, body, {
    onlyIf: current ? { etagMatches: current.etag } : { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
    customMetadata: { version: data.version }
  })
  return response(saved ? 204 : 409)
}

async function write(bucket, request, resource, keyData) {
  if (!await authorize(request, resource, keyData)) return response(403)
  if (request.headers.get('Content-Type') !== 'application/octet-stream') return response(415)
  const size = Number(request.headers.get('Content-Length'))
  const max = resource === 'index' || resource === 'convex' ? 512 * 1024 : 8 * 1024 * 1024
  if (!Number.isSafeInteger(size) || size < 1 || size > max) return response(413)
  const body = await request.arrayBuffer()
  const hash = await digest(body)
  if (body.byteLength !== size || hash !== request.headers.get('X-MS-Hash')) return response(400)
  if (resource === 'convex') return commit(bucket, body, request.headers.get('X-MS-Previous'), true, request.headers.get('X-MS-Batch'))
  if (resource === 'index') return commit(bucket, body, request.headers.get('X-MS-Previous'))
  const header = new Uint8Array(body, 0, Math.min(3, size))
  if (resource !== hash) return response(422)
  const isGzip = header[0] === 31 && header[1] === 139 && header[2] === 8
  const isDraft = size > 12 && new TextDecoder().decode(body.slice(0, 5)) === '%PDF-'
    && new TextDecoder().decode(body.slice(-16)).trimEnd().endsWith('%%EOF')
  if (!isGzip && !isDraft) return response(422)
  // Separate PDF data from JSON. Neither API accepts an arbitrary storage key.
  const key = prefix + (isDraft ? 'drafts/' : '') + resource
  if (!(await bucket.head(key))) await bucket.put(key, body, { sha256: hash })
  return response(204)
}

async function read(bucket, request, resource) {
  const isIndex = resource === 'index' || resource === 'convex'
  const key = resource === 'convex' ? convexKey : isIndex ? indexKey : prefix + resource
  const onlyHeaders = request.method === 'HEAD'
  const blob = await bucket[onlyHeaders ? 'head' : 'get'](key)
  if (!blob) return response(404, isIndex ? { 'X-MathSpace': 'empty' } : {})
  const etag = '"' + (isIndex ? blob.customMetadata.version : resource) + '"'
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': isIndex ? 'no-store' : 'public, max-age=31536000, immutable',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-MathSpace': 'v1', ETag: etag
  }
  if (request.headers.get('If-None-Match')?.replace(/^W\//, '') === etag) {
    if (blob.body) await blob.body.cancel()
    return response(304, headers)
  }
  if (isIndex) return new Response(onlyHeaders ? null : blob.body, { headers })
  headers.Vary = 'Accept-Encoding'
  if (/\bgzip\b/.test(request.headers.get('Accept-Encoding') || '')) {
    headers['Content-Encoding'] = 'gzip'
    return new Response(onlyHeaders ? null : blob.body, { headers, encodeBody: 'manual' })
  }
  const body = onlyHeaders ? null : blob.body.pipeThrough(new DecompressionStream('gzip'))
  return new Response(body, { headers })
}

export async function serve({ request, env, params }, keyData = verifyKey) {
  const id = params.resource
  if (id !== 'index' && id !== 'convex' && !hashPattern.test(id)) return response(404)
  if (!env.PAPERS_BUCKET) return response(503)
  try {
    if (request.method === 'GET' || request.method === 'HEAD') return await read(env.PAPERS_BUCKET, request, id)
    if (request.method === 'PUT') return await write(env.PAPERS_BUCKET, request, id, keyData)
    return response(405, { Allow: 'GET, HEAD, PUT' })
  } catch {
    // No request body, signature, bucket diagnostics or internal ids in public failures.
    return response(503, { 'Retry-After': '20' })
  }
}

export function byteRange(value, size) {
  if (!value) return undefined
  const pair = /^bytes=(\d*)-(\d*)$/i.exec(value.trim())
  if (!pair || (!pair[1] && !pair[2])) return null
  const offset = pair[1] ? Number(pair[1]) : Math.max(0, size - Number(pair[2]))
  const end = pair[1] && pair[2] ? Math.min(size - 1, Number(pair[2])) : size - 1
  if (offset > end || offset >= size) return null
  return { offset, length: end - offset + 1 }
}

export async function draft({ request, env, params }) {
  const file = /^(\d{4}-\d{2}-\d{2})\.pdf$/.exec(params.file)
  if (!file) return response(404)
  if (!['GET', 'HEAD'].includes(request.method)) return response(405, { Allow: 'GET, HEAD' })
  try {
    const bucket = env.PAPERS_BUCKET
    const index = await bucket.get(indexKey)
    if (!index) return response(404)
    const id = (await index.json()).files['draft-' + file[1]]
    if (!hashPattern.test(id)) return response(404)
    const key = prefix + 'drafts/' + id
    const download = new URL(request.url).searchParams.get('download') === '1'
    const etag = '"' + id + '"'
    const headers = {
      'Content-Type': 'application/pdf',
      'Content-Disposition': (download ? 'attachment' : 'inline') + '; filename="MathSpace-' + file[1] + '.pdf"',
      'Cache-Control': 'public, max-age=0, must-revalidate', 'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "frame-ancestors 'self'; base-uri 'none'",
      'X-Frame-Options': 'SAMEORIGIN', ETag: etag
    }
    if (request.headers.get('If-None-Match') === etag) return response(304, headers)
    const head = await bucket.head(key)
    if (!head) return response(503)
    const ifRange = request.headers.get('If-Range')
    const range = byteRange(!ifRange || ifRange === etag ? request.headers.get('Range') : null, head.size)
    if (range === null) return response(416, { 'Content-Range': 'bytes */' + head.size })
    headers['Content-Length'] = String(range?.length || head.size)
    if (range) headers['Content-Range'] = 'bytes ' + range.offset + '-' + (range.offset + range.length - 1) + '/' + head.size
    const blob = request.method === 'HEAD' ? null : await bucket.get(key, range ? { range } : {})
    return new Response(blob?.body || null, { status: range ? 206 : 200, headers })
  } catch { return response(503) }
}
