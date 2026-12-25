import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { promises as fs } from 'fs'
import { basename, extname, join } from 'path'
import { IpcChannels, type OpenedFile, type RawImageFile, type Result } from '../shared/ipc'
import type { ExportImageFormat, ImageInput, PageOp, SplitSpec } from '../shared/ipc'
import { applyOp, imagesToPdf, splitDoc } from './pdf/ops'
import { addRecent, clearRecent, listRecent } from './recent'

async function wrap<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    return { ok: false, error: (e as Error).message || String(e) }
  }
}

const winOf = (e: IpcMainInvokeEvent): BrowserWindow | undefined =>
  BrowserWindow.fromWebContents(e.sender) ?? undefined

function ensurePdfPath(p: string): void {
  if (typeof p !== 'string' || extname(p).toLowerCase() !== '.pdf') {
    throw new Error('仅允许 .pdf 文件')
  }
}

async function readPdfFile(path: string): Promise<OpenedFile> {
  ensurePdfPath(path)
  const buf = await fs.readFile(path)
  await addRecent(path)
  return { path, name: basename(path), bytes: new Uint8Array(buf) }
}

async function uniquePath(dir: string, name: string): Promise<string> {
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let i = 0; i < 1000; i++) {
    const p = join(dir, i === 0 ? name : `${stem} (${i})${ext}`)
    try {
      await fs.access(p)
    } catch {
      return p
    }
  }
  throw new Error('无法生成不冲突的文件名')
}

async function pickDir(win: BrowserWindow | undefined, title: string): Promise<string | null> {
  const opts = { title, properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
}

const safeName = (n: string): string =>
  Array.from(basename(n), (ch) => {
    const code = ch.charCodeAt(0)
    return code <= 0x1f || '<>:"/\\|?*'.includes(ch) ? '_' : ch
  }).join('')

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

export function registerPdfIpc(): void {
  ipcMain.handle(IpcChannels.fileOpenDialog, (e) =>
    wrap(async () => {
      const win = winOf(e)
      const opts = {
        title: '打开 PDF',
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
        properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[]
      }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (r.canceled) return [] as OpenedFile[]
      return Promise.all(r.filePaths.map(readPdfFile))
    })
  )

  ipcMain.handle(IpcChannels.fileRead, (_e, path: string) => wrap(() => readPdfFile(path)))

  ipcMain.handle(IpcChannels.fileSave, (_e, path: string, bytes: Uint8Array) =>
    wrap(async () => {
      ensurePdfPath(path)
      const tmp = path + '.tmp-write'
      await fs.writeFile(tmp, bytes)
      await fs.rename(tmp, path)
      await addRecent(path)
      return true
    })
  )

  ipcMain.handle(IpcChannels.fileSaveAs, (e, bytes: Uint8Array, suggestedName: string) =>
    wrap(async () => {
      const win = winOf(e)
      const opts = {
        title: '另存为（副本导出）',
        defaultPath: safeName(suggestedName || '未命名.pdf'),
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      }
      const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
      if (r.canceled || !r.filePath) return null
      const path = extname(r.filePath).toLowerCase() === '.pdf' ? r.filePath : r.filePath + '.pdf'
      await fs.writeFile(path, bytes)
      await addRecent(path)
      return { path }
    })
  )

  ipcMain.handle(IpcChannels.fileOverwrite, (e, path: string, bytes: Uint8Array) =>
    wrap(async () => {
      ensurePdfPath(path)
      const win = winOf(e)
      const opts = {
        type: 'warning' as const,
        title: '覆盖原文件',
        message: '确定要覆盖原文件吗？',
        detail: `${path}\n\n此操作不可撤销，建议优先使用“另存为副本”。`,
        buttons: ['取消', '覆盖原文件'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      }
      const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
      if (r.response !== 1) return false
      const tmp = path + '.tmp-write'
      await fs.writeFile(tmp, bytes)
      await fs.rename(tmp, path)
      return true
    })
  )

  ipcMain.handle(IpcChannels.recentList, () => listRecent())
  ipcMain.handle(IpcChannels.recentClear, () => clearRecent())

  ipcMain.handle(IpcChannels.pdfApplyOp, (_e, bytes: Uint8Array, op: PageOp) =>
    wrap(() => applyOp(bytes, op))
  )

  ipcMain.handle(
    IpcChannels.pdfSplit,
    (e, bytes: Uint8Array, spec: SplitSpec, baseName: string) =>
      wrap(async () => {
        const parts = await splitDoc(bytes, spec) // 先校验再弹窗
        const dir = await pickDir(winOf(e), '选择拆分结果的保存文件夹')
        if (!dir) return null
        const base = safeName(baseName).replace(/\.pdf$/i, '') || 'split'
        const files: string[] = []
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i].pages
          const name = `${base}_${i + 1}_p${p[0] + 1}-${p[p.length - 1] + 1}.pdf`
          const path = await uniquePath(dir, name)
          await fs.writeFile(path, parts[i].bytes)
          files.push(path)
        }
        return { dir, files }
      })
  )

  ipcMain.handle(IpcChannels.imagePick, (e) =>
    wrap(async () => {
      const win = winOf(e)
      const opts = {
        title: '选择图片',
        filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
        properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[]
      }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (r.canceled) return [] as RawImageFile[]
      return Promise.all(
        r.filePaths.map(async (p) => ({
          name: basename(p),
          mime: IMAGE_MIME[extname(p).toLowerCase()] ?? 'application/octet-stream',
          bytes: new Uint8Array(await fs.readFile(p))
        }))
      )
    })
  )

  ipcMain.handle(IpcChannels.imagesToPdf, (_e, images: ImageInput[]) =>
    wrap(() => imagesToPdf(images))
  )

  ipcMain.handle(
    IpcChannels.imagesExport,
    (
      e,
      payload: { baseName: string; format: ExportImageFormat; files: { name: string; bytes: Uint8Array }[] }
    ) =>
      wrap(async () => {
        const dir = await pickDir(winOf(e), '选择导出图片的保存文件夹')
        if (!dir) return null
        for (const f of payload.files) {
          const path = await uniquePath(dir, safeName(f.name))
          await fs.writeFile(path, f.bytes)
        }
        return { dir, count: payload.files.length }
      })
  )
}
