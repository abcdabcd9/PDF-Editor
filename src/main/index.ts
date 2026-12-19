import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { IpcChannels, type SidecarStatus } from '@shared/ipc'
import { registerPdfIpc } from './ipc'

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
  // P0 占位：Sidecar 尚未实现
  ipcMain.handle(
    IpcChannels.sidecarStatus,
    (): SidecarStatus => ({ state: 'not_installed', message: 'P0 占位，未实现' })
  )
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
