import { execFile, spawn } from 'child_process'
import { randomUUID } from 'crypto'
import { existsSync, promises as fs } from 'fs'
import { tmpdir } from 'os'
import { basename, extname, join } from 'path'
import { promisify } from 'util'
import type { LibreOfficeStatus } from '../shared/ipc'

const execFileAsync = promisify(execFile)

const CANDIDATES = [
  'C:\\Program Files\\LibreOffice\\program\\soffice.com',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.com',
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'
]

export async function findSoffice(): Promise<string | null> {
  if (process.platform === 'win32') {
    for (const p of CANDIDATES) {
      if (existsSync(p)) return p
    }
    try {
      const { stdout } = await execFileAsync('where.exe', ['soffice.com'], { timeout: 3000 })
      const first = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean)
      if (first && existsSync(first)) return first
    } catch {
      /* ignore */
    }
    try {
      const { stdout } = await execFileAsync('where.exe', ['soffice.exe'], { timeout: 3000 })
      const first = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean)
      if (first && existsSync(first)) return first
    } catch {
      /* ignore */
    }
  } else {
    try {
      const { stdout } = await execFileAsync('which', ['soffice'], { timeout: 3000 })
      const first = stdout.trim()
      if (first) return first
    } catch {
      /* ignore */
    }
  }
  return null
}

export async function getLibreOfficeStatus(): Promise<LibreOfficeStatus> {
  const path = await findSoffice()
  if (!path) {
    return {
      available: false,
      installHint:
        '未检测到 LibreOffice（soffice.exe）。如需 Word/Excel/PPT ⇄ PDF 高保真互转，请安装免费开源版 LibreOffice（https://www.libreoffice.org/download/）；TXT/MD/HTML 导出仍可在本地直接使用。'
    }
  }
  let version = ''
  try {
    const { stdout } = await execFileAsync(path, ['--version'], { timeout: 5000 })
    version = stdout.trim()
  } catch {
    /* ignore */
  }
  return { available: true, path, version }
}

/** 调用 LibreOffice 无头模式把源文档转换为指定格式，使用隔离临时目录并在 finally 中清理。 */
export async function convertWithLibreOffice(
  inputPath: string,
  targetExt: 'pdf' | 'docx',
  extraFilter?: string,
  inFilter?: string
): Promise<{ name: string; bytes: Uint8Array }> {
  const soffice = await findSoffice()
  if (!soffice) {
    throw new Error(
      '未检测到本机 LibreOffice（soffice.exe）。请先安装 LibreOffice 后再使用 Office 格式互转；导出 TXT/Markdown/HTML 可直接使用本地免依赖模式。'
    )
  }
  const workDir = join(tmpdir(), 'ues-pdf-win', `convert-${randomUUID()}`)
  await fs.mkdir(workDir, { recursive: true })
  try {
    const convertSpec = extraFilter ? `${targetExt}:${extraFilter}` : targetExt
    await new Promise<void>((resolve, reject) => {
      const args = ['--headless', '--norestore']
      if (inFilter) args.push(`--infilter=${inFilter}`)
      args.push('--convert-to', convertSpec, '--outdir', workDir, inputPath)
      const child = spawn(soffice, args, { windowsHide: true, stdio: 'pipe' })
      let stderr = ''
      const timer = setTimeout(() => {
        child.kill()
        reject(new Error('LibreOffice 转换超时（120s）'))
      }, 120_000)
      child.stderr?.on('data', (c: Buffer) => {
        stderr += c.toString('utf-8')
      })
      child.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error(`LibreOffice 转换失败（exit=${code}）：${stderr.trim()}`))
      })
    })
    const stem = basename(inputPath, extname(inputPath))
    const outPath = join(workDir, `${stem}.${targetExt}`)
    const buf = await fs.readFile(outPath)
    return { name: `${stem}.${targetExt}`, bytes: new Uint8Array(buf) }
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined)
  }
}
