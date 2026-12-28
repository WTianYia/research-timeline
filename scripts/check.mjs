import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

for (const folder of ['app', 'scripts', 'functions', 'tests']) {
  for (const file of readdirSync(folder, { recursive: true })) {
    if (!/\.m?js$/.test(file)) continue
    const check = spawnSync(process.execPath, ['--check', join(folder, file)], { stdio: 'inherit' })
    if (check.status !== 0) process.exit(1)
  }
}
console.log('JavaScript syntax OK')
