import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { IpcChannels, type ParseTextResult, type Result } from '@shared/ipc'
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
