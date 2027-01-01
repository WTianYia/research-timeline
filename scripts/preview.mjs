// Loopback only. Serve the build plus an explicitly projected, offline JSON preview.
import './build.mjs'
import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { resolve, extname } from 'node:path'

const root = resolve('dist/client')
const sample = resolve(process.argv[2] || '../../018.数学空间/tmp/网站预览')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname
  const draft = path.match(/^\/drafts\/(\d{4}-\d{2}-\d{2})\.pdf$/)
  const capture = path.match(/^\/api\/space\/(index|convex|[a-f0-9]{64})$/)
  try {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end()
    } else if (draft) {
      const index = JSON.parse(await readFile(resolve(sample, 'index'), 'utf8'))
      const id = index.files['draft-' + draft[1]]
      if (!/^[0-9a-f]{64}$/.test(id)) throw new Error('not found')
      const body = await readFile(resolve(sample, id))
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', (req.url.includes('download=1') ? 'attachment' : 'inline') +
        '; filename="MathSpace-' + draft[1] + '.pdf"')
      res.end(body)
    } else if (capture) {
      const name = capture[1]
      const index = JSON.parse(await readFile(resolve(sample, 'index'), 'utf8'))
      let base = sample
      if (name !== 'index' && !['front', 'library', 'atlas', 'reading', 'network'].some(k => index.files[k] === name)) {
        base = resolve(sample, '../凸优化网站分片')
        const manifest = JSON.parse(await readFile(resolve(base, 'convex'), 'utf8'))
        if (name !== 'convex' && !Object.values(manifest.files).includes(name)) throw new Error('not found')
      }
      const body = await readFile(resolve(base, name))
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      if (!['index', 'convex'].includes(name)) res.setHeader('Content-Encoding', 'gzip')
      res.end(body)
    } else {
      const name = path === '/' ? 'index.html' : path.slice(1)
      const staticFiles = new Set((await readdir(root, { recursive: true })).map(n => n.replaceAll('\\', '/')))
      if (!staticFiles.has(name) || name.startsWith('_')) throw new Error('not found')
      const body = await readFile(resolve(root, name))
      res.setHeader('Content-Type', (types[extname(name)] || 'text/plain') + '; charset=utf-8')
      res.end(body)
    }
  } catch {
    res.removeHeader('Content-Encoding')
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(await readFile(resolve(root, '404.html')))
  }
}).listen(Number(process.env.PORT) || 4173, '127.0.0.1', () => console.log('MathSpace local preview ready'))
