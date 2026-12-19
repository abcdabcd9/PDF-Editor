import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import {
  IpcChannels,
  type DocumentFont,
  type EditTextRequest,
  type EditTextResult,
  type ElementPayload,
  type ParseTextResult,
  type Result,
  type SearchMatch,
  type SystemFont
} from '@shared/ipc'
import { registerPdfIpc } from './ipc'
import { sidecar } from './sidecar'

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
