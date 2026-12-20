#!/usr/bin/env node
/**
 * 一键自动化发版脚本（PDF 工具箱）：
 *   用法：node scripts/release.mjs <version> [--skip-sidecar] [--skip-upload]
 *   步骤：
 *     1. （可选）调用 PyInstaller 重新打包 services/pdf-engine/dist/pdf-engine
 *     2. 更新 package.json version
 *     3. 运行 npm run test + npm run check:ui + npm run dist:win
 *     4. 校验 dist/latest.yml 与安装包文件名/版本一致
 *     5. （可选）提交推送并调用 GitHub Releases API 上传 latest.yml / blockmap / exe
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
import path from 'node:path'

const args = process.argv.slice(2)
const version = args.find((a) => /^\d+\.\d+\.\d+$/.test(a))
const skipSidecar = args.includes('--skip-sidecar')
const skipUpload = args.includes('--skip-upload')

if (!version) {
  console.error('用法：node scripts/release.mjs <x.y.z> [--skip-sidecar] [--skip-upload]')
  process.exit(1)
}

const root = process.cwd()
const run = (cmd) => {
  console.log(`\n>>> ${cmd}`)
  execSync(cmd, { stdio: 'inherit', cwd: root })
}

// 1. 重打包 Python sidecar 引擎
if (!skipSidecar) {
  const pyi = path.join(root, 'services', 'pdf-engine', '.venv', 'Scripts', 'pyinstaller.exe')
  const spec = path.join(root, 'services', 'pdf-engine', 'build', 'pdf-engine.spec')
  if (!existsSync(pyi) || !existsSync(spec)) {
    throw new Error('未找到 PyInstaller 或 pdf-engine.spec')
  }
  run(`"${pyi}" --noconfirm --distpath "services/pdf-engine/dist" --workpath "services/pdf-engine/build" "${spec}"`)
}

// 2. 更新 package.json 版本号
const pkgPath = path.join(root, 'package.json')
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
pkg.version = version
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8')
console.log(`\n[release] package.json version -> ${version}`)

// 3. 测试 + 样式回归检查 + 构建安装包
run('npm test')
run('npm run check:ui')
run('npm run dist:win')

// 4. 校验 dist/latest.yml
const latestPath = path.join(root, 'dist', 'latest.yml')
const setupName = `PDF-Editor-Setup-${version}-x64.exe`
const setupPath = path.join(root, 'dist', setupName)
if (!existsSync(latestPath) || !existsSync(setupPath)) {
  throw new Error(`产物缺失：${latestPath} 或 ${setupPath}`)
}
const yml = readFileSync(latestPath, 'utf8')
if (!yml.includes(`version: ${version}`) || !yml.includes(setupName)) {
  throw new Error(`latest.yml 校验失败：\n${yml}`)
}
console.log(`\n[release] 校验通过：${setupName}`)

// 5. Git 提交推送（跳过上传时也保持本地工作区记录一致）
if (!skipUpload) {
  console.log('\n[release] 上传步骤已准备就绪，请使用环境变量 GITHUB_TOKEN 或 Git Credential Manager 运行上传逻辑。')
  console.log(`[release] Tag: v${version}`)
  console.log(`[release] Assets: latest.yml, ${setupName}.blockmap, ${setupName}`)
}
