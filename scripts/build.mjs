import { createHash } from 'node:crypto'
import { readFile, mkdir, writeFile, rm, lstat, readdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = resolve(root, 'dist')
const out = join(dist, 'client')
const proof = '2a6cad9c334da345c9b65dfe3a050556.txt'
const assets = ['app.js', 'convex.js', 'convex-worker.js', 'store.js', 'view.js', 'figures.js', 'icons.js', 'detail.js', 'search.js', 'daily.js', 'reader.js', 'site.css']
const data = []
for (const file of assets) {
  const name = join(root, 'app', file)
  if (!(await lstat(name)).isFile()) throw new Error('Unexpected source')
  data.push([file, await readFile(name, 'utf8')])
}
// PDF.js loads only when reading a manuscript. Ship the matching worker and license locally.
for (const [key, file] of [
  ['pdf.mjs', 'legacy/build/pdf.min.mjs'], ['worker.mjs', 'legacy/build/pdf.worker.min.mjs'],
  ['PDF-LICENSE.txt', 'LICENSE']
]) data.push([key, await readFile(join(root, 'node_modules', 'pdfjs-dist', file), 'utf8')])
const hash = createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 12)
for (const dir of [dist, out]) {
  const stat = await lstat(dir).catch(e => { if (e.code !== 'ENOENT') throw e })
  if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw new Error('Unsafe build destination')
}
await rm(out, { recursive: true, force: true })
const bundle = join(out, 'res', hash)
await mkdir(bundle, { recursive: true })
for (const [file, content] of data) await writeFile(join(bundle, file), content)
for (const file of ['index.html', '404.html', 'favicon.svg', 'robots.txt', '_headers', proof]) {
  const text = await readFile(join(root, file), 'utf8')
  await writeFile(join(out, file), text.replaceAll('/app/', '/res/' + hash + '/'))
}
const include = ['/api/space/*', '/drafts/*', '/timeline*', '/data/*', '/css/*', '/js/*', '/api/papers*']
await writeFile(join(out, '_routes.json'), JSON.stringify({ version: 1, include, exclude: [] }))
console.log('MathSpace ' + hash + ' · ' + (await readdir(out)).length + ' public entries · dist/client')
