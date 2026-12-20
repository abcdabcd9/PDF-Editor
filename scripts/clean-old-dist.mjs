import { readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf-8'))
const version = pkg.version
const distDir = join(process.cwd(), 'dist')

const keepPrefix = `PDF编辑器-安装包-${version}-`
let removed = 0

for (const name of readdirSync(distDir)) {
  if (!name.startsWith('PDF编辑器-安装包-')) continue
  if (!name.endsWith('.exe') && !name.endsWith('.blockmap')) continue
  if (name.startsWith(keepPrefix)) continue
  try {
    unlinkSync(join(distDir, name))
    console.log(`[clean-old-dist] removed old artifact: ${name}`)
    removed++
  } catch (err) {
    console.warn(`[clean-old-dist] skipped locked file: ${name} (${err.code || err.message})`)
  }
}

if (removed === 0) {
  console.log(`[clean-old-dist] no old installers to remove (current: v${version})`)
}
