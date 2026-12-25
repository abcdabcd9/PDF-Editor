import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import { IpcChannels, type UpdateStatus } from '../shared/ipc'

const isMac = process.platform === 'darwin'
const RELEASES_BASE = 'https://github.com/abcdabcd9/PDF-Editor/releases'

let currentStatus: UpdateStatus = { state: 'idle' }
let latestVersion: string | null = null
let initialized = false

function macDmgUrl(version?: string | null): string {
  if (version) return `${RELEASES_BASE}/download/v${version}/PDF-Editor-${version}-arm64.dmg`
  return `${RELEASES_BASE}/latest`
}

function broadcast(status: UpdateStatus): void {
  currentStatus = status
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(IpcChannels.updaterStatusChanged, status)
    }
  }
}

export function initUpdater(): void {
  if (initialized) return
  initialized = true

  // Windows 支持静默自动更新；macOS 未配置 Apple Developer 签名，Squirrel.Mac 会报 Code signature 错，改走直链下载
  autoUpdater.autoDownload = !isMac
  autoUpdater.autoInstallOnAppQuit = !isMac

  autoUpdater.on('checking-for-update', () => {
    broadcast({ state: 'checking', message: '正在检查更新…' })
  })
  autoUpdater.on('update-available', (info) => {
    latestVersion = info.version
    if (isMac) {
      broadcast({
        state: 'available',
        version: info.version,
        message: `发现新版本 v${info.version}（点击下载 DMG 覆盖安装即可，macOS 无付费签名暂不支持静默替换）`
      })
      return
    }
    broadcast({
      state: 'available',
      version: info.version,
      message: `发现新版本 v${info.version}，正在后台下载…`
    })
  })
  autoUpdater.on('update-not-available', () => {
    broadcast({ state: 'not-available', message: '当前已是最新版本' })
  })
  autoUpdater.on('download-progress', (progress) => {
    if (isMac) return
    broadcast({
      state: 'downloading',
      percent: Math.round(progress.percent),
      message: `后台下载更新 ${Math.round(progress.percent)}%`
    })
  })
  autoUpdater.on('update-downloaded', (info) => {
    latestVersion = info.version
    if (isMac) {
      broadcast({
        state: 'available',
        version: info.version,
        message: `发现新版本 v${info.version}（点击打开 DMG 下载，拖入「应用程序」覆盖即可）`
      })
      return
    }
    broadcast({
      state: 'downloaded',
      version: info.version,
      message: `新版本 v${info.version} 已下载，退出时自动升级（或点击立即重启安装）`
    })
  })
  autoUpdater.on('error', (err) => {
    const raw = err?.message || String(err)
    if (isMac && /code signature/i.test(raw)) {
      broadcast({
        state: 'available',
        version: latestVersion ?? undefined,
        message: `macOS 未配置 Apple 付费签名，请点击下载新版 DMG 拖入「应用程序」覆盖安装`
      })
      return
    }
    broadcast({
      state: 'error',
      message: `检查更新失败：${raw.slice(0, 120)}`
    })
  })

  // 打包版启动 5 秒后静默检查一次更新（断网/失败静默忽略，不弹窗打扰）
  if (app.isPackaged) {
    setTimeout(() => {
      void autoUpdater.checkForUpdates().catch(() => {
        broadcast({ state: 'idle' })
      })
    }, 5_000)
  }

  ipcMain.handle(IpcChannels.updaterCheck, async (): Promise<UpdateStatus> => {
    if (!app.isPackaged) {
      const s: UpdateStatus = { state: 'not-available', message: '开发模式下已跳过远程更新检查' }
      broadcast(s)
      return s
    }
    try {
      await autoUpdater.checkForUpdates()
      return currentStatus
    } catch (e) {
      const s: UpdateStatus = {
        state: 'error',
        message: `检查更新失败（尚未配置公开 GitHub 仓库时可忽略）：${((e as Error).message || String(e)).slice(0, 100)}`
      }
      broadcast(s)
      return s
    }
  })

  ipcMain.handle(IpcChannels.updaterDownload, async () => {
    if (!app.isPackaged) return
    if (isMac) {
      await shell.openExternal(macDmgUrl(latestVersion))
      return
    }
    await autoUpdater.downloadUpdate()
  })

  ipcMain.handle(IpcChannels.updaterInstall, async () => {
    if (!app.isPackaged) return
    if (isMac) {
      await shell.openExternal(macDmgUrl(latestVersion))
      return
    }
    // isSilent=true: 完全静默升级，不弹出 NSIS 安装向导窗口；isForceRunAfter=true: 升级后自动重新打开
    autoUpdater.quitAndInstall(true, true)
  })
}
