import { readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf-8'))
const version = pkg.version
const distDir = join(process.cwd(), 'dist')

const keepPrefixes = [`PDF-Editor-Setup-${version}-`, `PDF编辑器-安装包-${version}-`]
let removed = 0

for (const name of readdirSync(distDir)) {
  const isInstaller = name.startsWith('PDF-Editor-Setup-') || name.startsWith('PDF编辑器-安装包-')
  if (!isInstaller) continue
  if (!name.endsWith('.exe') && !name.endsWith('.blockmap')) continue
  if (keepPrefixes.some((p) => name.startsWith(p))) continue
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
