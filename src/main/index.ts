import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { randomUUID } from 'crypto'
import {
  IpcChannels,
  type CompressResult,
  type DocumentFont,
  type EditTextRequest,
  type EditTextResult,
  type ElementPayload,
  type OcrResult,
  type OpenedFile,
  type ParseTextResult,
  type PdfMetadata,
  type PreprocessOptions,
  type Result,
  type SearchMatch,
  type SecurityOptions,
  type SystemFont
} from '@shared/ipc'
import { registerPdfIpc } from './ipc'
import { sidecar } from './sidecar'
import { convertWithLibreOffice, getLibreOfficeStatus } from './libreoffice'

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    title: 'UES-PDF-WIN',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.on('ready-to-show', () => win.show())

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle(IpcChannels.appPing, () => 'pong' as const)
  ipcMain.handle(IpcChannels.appVersion, () => app.getVersion())
  registerPdfIpc()
  ipcMain.handle(IpcChannels.sidecarStatus, () => sidecar.getStatus())
  ipcMain.handle(IpcChannels.sidecarRestart, () => sidecar.restart())
  ipcMain.handle(
    IpcChannels.sidecarParseText,
    async (_e, bytes: Uint8Array, pageIndex: number): Promise<Result<ParseTextResult>> => {
      try {
        return { ok: true, data: await sidecar.parsePageText(bytes, pageIndex) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(IpcChannels.sidecarFonts, async (): Promise<Result<SystemFont[]>> => {
    try {
      return { ok: true, data: await sidecar.listSystemFonts() }
    } catch (e) {
      return { ok: false, error: (e as Error).message || String(e) }
    }
  })
  ipcMain.handle(
    IpcChannels.sidecarDocFonts,
    async (_e, bytes: Uint8Array): Promise<Result<DocumentFont[]>> => {
      try {
        return { ok: true, data: await sidecar.listDocumentFonts(bytes) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarSearch,
    async (_e, bytes: Uint8Array, query: string): Promise<Result<SearchMatch[]>> => {
      try {
        return { ok: true, data: await sidecar.searchText(bytes, query) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarEditText,
    async (_e, bytes: Uint8Array, payload: EditTextRequest): Promise<Result<EditTextResult>> => {
      try {
        return { ok: true, data: await sidecar.editText(bytes, payload) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarAddElement,
    async (
      _e,
      bytes: Uint8Array,
      payload: ElementPayload,
      image?: { name: string; mime: string; bytes: Uint8Array }
    ): Promise<Result<Uint8Array>> => {
      try {
        return { ok: true, data: await sidecar.addElement(bytes, payload, image) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )

  // P3 IPC
  ipcMain.handle(
    IpcChannels.sidecarOcr,
    async (_e, bytes: Uint8Array, pages: number[] | 'all', dpi?: number): Promise<Result<OcrResult>> => {
      try {
        return { ok: true, data: await sidecar.runOcr(bytes, pages, dpi) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarPreprocess,
    async (_e, bytes: Uint8Array, opts: PreprocessOptions): Promise<Result<Uint8Array>> => {
      try {
        return { ok: true, data: await sidecar.preprocessPdf(bytes, opts) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarRedact,
    async (
      _e,
      bytes: Uint8Array,
      pageIndex: number,
      boxes: [number, number, number, number][],
      color?: string
    ): Promise<Result<Uint8Array>> => {
      try {
        return { ok: true, data: await sidecar.redactPdf(bytes, pageIndex, boxes, color) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarSecurity,
    async (_e, bytes: Uint8Array, opts: SecurityOptions): Promise<Result<Uint8Array>> => {
      try {
        return { ok: true, data: await sidecar.applySecurity(bytes, opts) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarCompress,
    async (_e, bytes: Uint8Array, level: 'low' | 'medium' | 'high'): Promise<Result<CompressResult>> => {
      try {
        return { ok: true, data: await sidecar.compressPdf(bytes, level) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarMetaRead,
    async (_e, bytes: Uint8Array): Promise<Result<PdfMetadata>> => {
      try {
        return { ok: true, data: await sidecar.readMetadata(bytes) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarMetaWrite,
    async (_e, bytes: Uint8Array, meta: Partial<PdfMetadata>): Promise<Result<Uint8Array>> => {
      try {
        return { ok: true, data: await sidecar.writeMetadata(bytes, meta) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarExportText,
    async (
      _e,
      bytes: Uint8Array,
      fmt: 'txt' | 'md' | 'html',
      suggestedName: string
    ): Promise<Result<{ path: string } | null>> => {
      try {
        const text = await sidecar.exportText(bytes, fmt)
        const r = await dialog.showSaveDialog({
          title: `导出为 ${fmt.toUpperCase()}`,
          defaultPath: `${suggestedName}.${fmt}`,
          filters: [{ name: fmt.toUpperCase(), extensions: [fmt] }]
        })
        if (r.canceled || !r.filePath) return { ok: true, data: null }
        await fs.writeFile(r.filePath, text, 'utf-8')
        return { ok: true, data: { path: r.filePath } }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(IpcChannels.convertStatus, () => getLibreOfficeStatus())
  ipcMain.handle(IpcChannels.convertToPdf, async (): Promise<Result<OpenedFile | null>> => {
    try {
      const r = await dialog.showOpenDialog({
        title: '选择要转为 PDF 的文档',
        filters: [
          {
            name: 'Office / 文档',
            extensions: ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'rtf', 'html', 'htm', 'md', 'txt']
          }
        ],
        properties: ['openFile']
      })
      if (r.canceled || r.filePaths.length === 0) return { ok: true, data: null }
      const converted = await convertWithLibreOffice(r.filePaths[0], 'pdf')
      return { ok: true, data: { path: '', name: converted.name, bytes: converted.bytes } }
    } catch (e) {
      return { ok: false, error: (e as Error).message || String(e) }
    }
  })
  ipcMain.handle(
    IpcChannels.convertFromPdf,
    async (_e, bytes: Uint8Array, suggestedName: string): Promise<Result<{ path: string } | null>> => {
      const stemName = basename(suggestedName).replace(/\.pdf$/i, '') || 'document'
      const outName = `${stemName}.docx`
      const r = await dialog.showSaveDialog({
        title: '导出为 Word (.docx)',
        defaultPath: outName,
        filters: [{ name: 'Word 文档', extensions: ['docx'] }]
      })
      if (r.canceled || !r.filePath) return { ok: true, data: null }

      // 优先使用 LibreOffice（用户实测对当前样本还原更佳）；未安装或失败时回退 pdf2docx
      const workDir = join(tmpdir(), 'ues-pdf-win', `src-${randomUUID()}`)
      try {
        await fs.mkdir(workDir, { recursive: true })
        const srcPath = join(workDir, `${stemName}.pdf`)
        await fs.writeFile(srcPath, bytes)
        const converted = await convertWithLibreOffice(srcPath, 'docx', undefined, 'writer_pdf_import')
        await fs.writeFile(r.filePath, converted.bytes)
        return { ok: true, data: { path: r.filePath } }
      } catch (loErr) {
        if (sidecar.getStatus().state === 'running') {
          try {
            const docxBytes = await sidecar.convertPdfToDocx(bytes)
            await fs.writeFile(r.filePath, docxBytes)
            return { ok: true, data: { path: r.filePath } }
          } catch {
            /* 返回原始 LibreOffice 错误 */
          }
        }
        return { ok: false, error: (loErr as Error).message || String(loErr) }
      } finally {
        await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  )
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()
  void sidecar.start()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

let quitting = false
app.on('before-quit', (e) => {
  if (quitting) return
  e.preventDefault()
  quitting = true
  void sidecar.stop().finally(() => app.quit())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
