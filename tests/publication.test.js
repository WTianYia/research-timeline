import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync, gunzipSync } from 'node:zlib'
import { createHash, webcrypto } from 'node:crypto'
import { onRequest as retire } from '../functions/_middleware.js'
import { serve, draft, byteRange, verifyKey } from '../functions/_lib/publication.js'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const prefix = 'publication/mathspace/v1/'
const host = 'wtianyia.site'
const endpoint = 'https://' + host + '/api/space/'
const signer = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const key = Buffer.from(await webcrypto.subtle.exportKey('raw', signer.publicKey)).toString('base64')

function newBucket() {
  const map = new Map()
  const head = async k => map.get(k)?.meta || null
  return {
    map, head,
    async get(k, opts = {}) {
      const entry = map.get(k)
      if (!entry) return null
      const range = opts.range
      const chunk = range ? entry.bytes.subarray(range.offset, range.offset + range.length) : entry.bytes
      return { ...entry.meta, json: () => JSON.parse(entry.bytes), body: new Response(chunk).body }
    },
    async put(k, body, opts = {}) {
      assert.ok(k.startsWith(prefix))
      const bytes = Buffer.from(body)
      const previous = await head(k)
      if (opts.onlyIf?.etagMatches && previous?.etag !== opts.onlyIf.etagMatches) return null
      if (opts.onlyIf?.etagDoesNotMatch === '*' && previous) return null
      if (opts.sha256) assert.equal(sha(bytes), opts.sha256)
      const meta = { size: bytes.length, etag: sha(bytes), customMetadata: opts.customMetadata }
      map.set(k, { meta, bytes })
      return meta
    }
  }
}

function client(bucket) {
  const env = { PAPERS_BUCKET: bucket }
  const call = (resource, init, pub = key) =>
    serve({ env, request: new Request(endpoint + resource, init), params: { resource } }, pub)
  const pdf = (file, init = {}, query = '') => draft({ env, params: { file },
    request: new Request('https://' + host + '/drafts/' + file + query, init) })
  async function write(resource, body, prev = 'none', options = {}) {
    const stamp = String(options.time || Math.trunc(Date.now() / 1000))
    const hash = sha(body)
    const message = ['MathSpace/1', 'PUT', host, resource, stamp, hash, prev].join('\n')
    const signature = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' },
      signer.privateKey, Buffer.from(message))
    return call(resource, { method: 'PUT', body: options.changedBody || body, headers: {
      'Content-Type': 'application/octet-stream', 'Content-Length': String(body.length),
      'X-MS-Date': stamp, 'X-MS-Hash': hash, 'X-MS-Previous': prev,
      'X-MS-Signature': Buffer.from(signature).toString('base64'),
      ...(options.batch === undefined ? {} : { 'X-MS-Batch': String(options.batch) })
    } }, options.pub)
  }
  return { call, write, pdf }
}

test('production public key has the expected nonsecret verification format', async () => {
  const pub = await webcrypto.subtle.importKey('raw', Buffer.from(verifyKey, 'base64'),
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  assert.equal(pub.type, 'public')
})

test('untrusted writes, incorrect payloads, stale dates and unknown paths cannot reach storage', async () => {
  const bucket = newBucket()
  const { call, write, pdf } = client(bucket)
  const body = gzipSync('{"x":1}')
  assert.equal((await call('index')).status, 404)
  assert.equal((await call('index', { method: 'PUT', body })).status, 403)
  assert.equal((await write(sha(body), body, 'none', { pub: verifyKey })).status, 403)
  assert.equal((await write(sha(body), body, 'none', { time: 1700000000 })).status, 403)
  assert.equal((await write(sha(body), body, 'none', { changedBody: gzipSync('{"x":2}') })).status, 400)
  assert.equal((await write(sha(body), Buffer.from('not gzip'))).status, 422)
  assert.equal((await call('other')).status, 404)
  assert.equal((await pdf('2026-01-01.zip')).status, 404)
  assert.equal((await call('index', { method: 'DELETE' })).status, 405)
  assert.equal(bucket.map.size, 0)
})

test('publish once all documents are available, then enforce conditional updates, caching, and PDF byte ranges', async () => {
  const bucket = newBucket()
  const { call, write, pdf } = client(bucket)
  const raw = Buffer.from('%PDF-1.7\nexample\n%%EOF\n')
  const front = gzipSync('{"ok":true}')
  const g = sha(front), p = sha(raw)
  const files = { atlas: g, 'draft-2026-12-27': p, front: g, library: g, network: g, reading: g }
  const version = sha(JSON.stringify(files))
  const content = Buffer.from(JSON.stringify({ schema: 1, updated: '2026-12-27T10:00:00+08:00', version, files }))
  assert.equal((await write(g, front)).status, 204)
  assert.equal((await write('index', content)).status, 409)
  assert.equal((await pdf('2026-12-27.pdf')).status, 404)
  assert.equal((await write(p, raw)).status, 204)
  assert.equal((await write('index', content)).status, 204)
  assert.equal((await write('index', content)).status, 409)
  const index = await call('index')
  assert.deepEqual(await index.json(), JSON.parse(content))
  assert.equal((await call('index', { headers: { 'If-None-Match': index.headers.get('ETag') } })).status, 304)
  assert.deepEqual(await (await call(g)).json(), { ok: true })
  const zip = await call(g, { headers: { 'Accept-Encoding': 'gzip' } })
  assert.equal(zip.headers.get('content-encoding'), 'gzip')
  assert.deepEqual(gunzipSync(await zip.arrayBuffer()), gunzipSync(front))
  assert.equal((await call(p)).status, 404)
  const file = '2026-12-27.pdf'
  const whole = await pdf(file)
  assert.equal(whole.headers.get('content-type'), 'application/pdf')
  assert.deepEqual(Buffer.from(await whole.arrayBuffer()), raw)
  assert.match((await pdf(file, {}, '?download=1')).headers.get('content-disposition'), /attachment/)
  const partial = await pdf(file, { headers: { Range: 'bytes=0-4' } })
  assert.equal(partial.status, 206)
  assert.equal(await partial.text(), '%PDF-')
  assert.equal((await pdf(file, { headers: { Range: 'bytes=9999-' } })).status, 416)
  assert.deepEqual(byteRange('bytes=-6', raw.length), { offset: raw.length - 6, length: 6 })
  assert.equal((await pdf(file, { method: 'HEAD' })).headers.get('content-length'), String(raw.length))
  assert.equal((await pdf('2026-12-28.pdf')).status, 404)
})

test('retired content cannot fall through to cached Pages assets', () => {
  const run = (path, method) => retire({
    request: new Request('https://wtianyia.site' + path, { method }), next: () => 'continue'
  })
  for (const name of ['/timeline','/timeline/','/timeline.html?profile=old']) {
    const r = run(name)
    assert.equal(r.status, 308)
    assert.equal(r.headers.get('location'), 'https://wtianyia.site/#home')
  }
  for (const name of ['/data/feeds/latest.json', '/data/papers.csv', '/js/old.js', '/css/style.css',
    '/api/papers/1/pdf', '/api/papers/1/chat']) {
    assert.equal(run(name).status, 410)
    assert.equal(run(name, 'POST').status, 410)
  }
  for (const name of ['/', '/api/space/index', '/drafts/2026-12-27.pdf', '/res/hash/app.js']) {
    assert.equal(run(name), 'continue')
  }
})

test('convex snapshots require every part before switching, with their own conditional manifest', async () => {
  const b = newBucket()
  const c = client(b)
  const blob = gzipSync('[]')
  const hash = sha(blob)
  const files = { bridge: hash, overview: hash, p0: hash }
  const version = sha(JSON.stringify(files))
  const manifest = Buffer.from(JSON.stringify({ files, schema: 1, updated: '2026-12-31T00:00:00+08:00', version }))
  assert.equal((await c.call('convex')).status, 404)
  assert.equal((await c.write('convex', manifest, 'none', { batch:0 })).status, 409)
  assert.equal((await c.write(hash, blob)).status, 204)
  assert.equal((await c.write('convex', manifest)).status, 409)
  assert.equal((await c.write('convex', manifest, 'none', { batch:0 })).status, 204)
  assert.equal((await c.call('convex')).status, 404)
  assert.equal((await c.write('convex', manifest)).status, 204)
  assert.deepEqual(await (await c.call('convex')).json(), JSON.parse(manifest))
  assert.equal((await c.write('convex', manifest)).status, 409)
  assert.equal((await c.call('index')).status, 404)
  assert.equal((await c.write('index', manifest)).status, 422)
  const extra = { ...files, private: hash }
  const invalid = Buffer.from(JSON.stringify({ ...JSON.parse(manifest), files:extra, version:sha(JSON.stringify(extra)) }))
  assert.equal((await c.write('convex', invalid, version)).status, 422)
})
