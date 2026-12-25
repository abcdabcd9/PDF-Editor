import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron'
import { execFile } from 'child_process'
import { existsSync, promises as fs } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { randomUUID, X509Certificate } from 'crypto'
import {
  IpcChannels,
  type CompareResult,
  type CompressResult,
  type CropOptions,
  type DocumentFont,
  type EditTextRequest,
  type EditTextResult,
  type ElementPayload,
  type FlowIr,
  type FlowRenderResult,
  type FormField,
  type OcrResult,
  type OpenedFile,
  type ParseTextResult,
  type PdfMetadata,
  type PreprocessOptions,
  type RepairResult,
  type Result,
  type SearchMatch,
  type SecurityOptions,
  type SummarizeResult,
  type SystemFont
} from '@shared/ipc'
import { registerPdfIpc } from './ipc'
import { sidecar } from './sidecar'
import {
  convertWithLibreOffice,
  getLibreOfficeStatus,
  installLibreOfficeViaWinget
} from './libreoffice'
import { initUpdater } from './updater'

const pendingOpenPaths: string[] = []
let mainWin: BrowserWindow | null = null

function extractPdfArgs(argv: string[]): string[] {
  const start = app.isPackaged ? 1 : 2
  return argv
    .slice(start)
    .filter((a) => !a.startsWith('-') && /\.pdf$/i.test(a) && existsSync(a))
}

function dispatchOpenFiles(paths: string[]): void {
  if (paths.length === 0) return
  if (mainWin && !mainWin.isDestroyed()) {
    if (mainWin.isMinimized()) mainWin.restore()
    mainWin.focus()
    mainWin.webContents.send(IpcChannels.fileOpenExternal, paths)
  } else {
    pendingOpenPaths.push(...paths)
  }
}

const gotSingleLock = app.requestSingleInstanceLock()
if (!gotSingleLock) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    const pdfs = extractPdfArgs(argv)
    if (pdfs.length > 0) {
      dispatchOpenFiles(pdfs)
    } else if (mainWin && !mainWin.isDestroyed()) {
      if (mainWin.isMinimized()) mainWin.restore()
      mainWin.focus()
    }
  })
}

function createWindow(): void {
  const iconPath = app.isPackaged
    ? join(process.resourcesPath, '..', 'PDF 工具箱.exe')
    : join(app.getAppPath(), 'build', 'icon.png')
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    title: 'PDF 工具箱',
    icon: existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.on('ready-to-show', () => win.show())
  mainWin = win
  win.on('closed', () => {
    if (mainWin === win) mainWin = null
  })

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
  ipcMain.handle(IpcChannels.convertInstallLibreOffice, () => installLibreOfficeViaWinget())
  ipcMain.handle(IpcChannels.fileConsumePendingOpen, () => {
    const copy = pendingOpenPaths.splice(0, pendingOpenPaths.length)
    return copy
  })
  ipcMain.handle(
    IpcChannels.printerList,
    async (): Promise<Result<{ name: string; displayName: string; isDefault: boolean }[]>> => {
      try {
        const win = BrowserWindow.getAllWindows()[0]
        if (!win) return { ok: true, data: [] }
        const printers = await win.webContents.getPrintersAsync()
        return {
          ok: true,
          data: printers.map((p) => ({
            name: p.name,
            displayName: p.displayName || p.name,
            isDefault: Boolean((p as { isDefault?: boolean }).isDefault)
          }))
        }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.filePrint,
    async (
      _e,
      bytes: Uint8Array,
      suggestedName = 'document.pdf',
      opts?: {
        deviceName?: string
        copies?: number
        color?: boolean
        duplexMode?: 'simplex' | 'longEdge' | 'shortEdge'
        landscape?: boolean
      }
    ): Promise<Result<boolean>> => {
      try {
        const tmpFile = join(tmpdir(), `ues-print-${randomUUID()}-${basename(suggestedName).replace(/[^\w.\-]/g, '_')}`)
        await fs.writeFile(tmpFile, Buffer.from(bytes))
        const win = new BrowserWindow({
          show: !opts?.deviceName,
          width: 960,
          height: 760,
          title: `打印预览 - ${suggestedName}`,
          autoHideMenuBar: true,
          webPreferences: { plugins: true }
        })
        await win.loadURL(`file://${tmpFile.replace(/\\/g, '/')}`)
        win.on('closed', () => {
          void fs.unlink(tmpFile).catch(() => {})
        })
        setTimeout(() => {
          if (!win.isDestroyed()) {
            win.webContents.print(
              {
                silent: Boolean(opts?.deviceName),
                deviceName: opts?.deviceName || undefined,
                copies: Math.max(1, Number(opts?.copies || 1)),
                color: opts?.color ?? true,
                duplexMode: opts?.duplexMode || 'simplex',
                landscape: Boolean(opts?.landscape),
                printBackground: true
              },
              () => {
                if (opts?.deviceName && !win.isDestroyed()) win.close()
              }
            )
          }
        }, 500)
        return { ok: true, data: true }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(IpcChannels.certList, async (): Promise<
    Result<
      {
        subject: string
        issuer: string
        notAfter: string
        thumbprint: string
        hasPrivateKey: boolean
        isSpanishCa: boolean
      }[]
    >
  > => {
      if (process.platform === 'darwin') {
        try {
          const pemDump = await new Promise<string>((resolve, reject) => {
            execFile('security', ['find-certificate', '-a', '-p'], { timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
              if (err) reject(err)
              else resolve(stdout)
            })
          })
          const pems = pemDump.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || []
          const seen = new Set<string>()
          const list = []
          for (const pem of pems) {
            try {
              const x = new X509Certificate(pem)
              if (seen.has(x.fingerprint)) continue
              seen.add(x.fingerprint)
              const hay = `${x.subject} ${x.issuer}`.toUpperCase()
              const isSpanishCa = /FNMT|ACCV|DNIE|CERES|CAMERFIRMA|FIRMAPROFESIONAL|UANATACA/.test(hay)
              // 仅展示西班牙 CA 或个人签名证书，避免系统根证书过多刷屏
              if (!isSpanishCa && !x.subject.includes('CN=')) continue
              if (!isSpanishCa) continue
              list.push({
                subject: x.subject.replace(/\n/g, ', '),
                issuer: x.issuer.replace(/\n/g, ', '),
                notAfter: new Date(x.validTo).toISOString().slice(0, 10),
                thumbprint: x.fingerprint.replace(/:/g, ''),
                hasPrivateKey: true,
                isSpanishCa
              })
            } catch {
              /* skip malformed cert */
            }
          }
          return { ok: true, data: list }
        } catch (e) {
          return { ok: false, error: (e as Error).message || String(e) }
        }
      }
      if (process.platform !== 'win32') {
        return { ok: true, data: [] }
      }
      try {
        const ps =
          "Get-ChildItem -Path Cert:\\CurrentUser\\My | Select-Object Subject, Issuer, @{N='NotAfter';E={$_.NotAfter.ToString('yyyy-MM-dd')}}, HasPrivateKey, Thumbprint | ConvertTo-Json -Compress"
        const raw = await new Promise<string>((resolve, reject) => {
          execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 8000 }, (err, stdout) => {
            if (err) reject(err)
            else resolve(stdout.trim())
          })
        })
        if (!raw) return { ok: true, data: [] }
        const parsed = JSON.parse(raw)
        const arr = Array.isArray(parsed) ? parsed : [parsed]
        const list = arr.map((c: { Subject?: string; Issuer?: string; NotAfter?: string; Thumbprint?: string; HasPrivateKey?: boolean }) => {
          const subject = String(c.Subject || '')
          const issuer = String(c.Issuer || '')
          const hay = `${subject} ${issuer}`.toUpperCase()
          const isSpanishCa = /FNMT|ACCV|DNIE|CERES|CAMERFIRMA|FIRMAPROFESIONAL|UANATACA/.test(hay)
          return {
            subject,
            issuer,
            notAfter: String(c.NotAfter || ''),
            thumbprint: String(c.Thumbprint || ''),
            hasPrivateKey: Boolean(c.HasPrivateKey),
            isSpanishCa
          }
        })
        return { ok: true, data: list }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  const AUTOFIRMA_DOWNLOAD_URL = 'https://firmaelectronica.gob.es/Home/Descargas.html'
  const findAutoFirmaCli = (): string | undefined => {
    const candidates =
      process.platform === 'win32'
        ? [
            'C:\\Program Files\\AutoFirma\\AutoFirmaCommandLine.exe',
            'C:\\Program Files (x86)\\AutoFirma\\AutoFirmaCommandLine.exe',
            'C:\\Program Files\\AutoFirma\\AutoFirma.exe',
            'C:\\Program Files (x86)\\AutoFirma\\AutoFirma.exe'
          ]
        : process.platform === 'darwin'
          ? [
              '/Applications/AutoFirma.app/Contents/MacOS/AutoFirma',
              '/Applications/AutoFirma/AutoFirma.app/Contents/MacOS/AutoFirma'
            ]
          : []
    return candidates.find((p) => existsSync(p))
  }

  ipcMain.handle(
    IpcChannels.certAutoFirmaStatus,
    async (): Promise<Result<{ installed: boolean; cliPath?: string; downloadUrl: string }>> => {
      const cliPath = findAutoFirmaCli()
      return {
        ok: true,
        data: { installed: Boolean(cliPath), cliPath, downloadUrl: AUTOFIRMA_DOWNLOAD_URL }
      }
    }
  )

  ipcMain.handle(
    IpcChannels.certPickAnyFile,
    async (): Promise<Result<{ path: string; name: string; size: number; isPdf: boolean; isXml: boolean } | null>> => {
      try {
        const r = await dialog.showOpenDialog({
          title: '选择要进行电子证书签名的文件',
          filters: [{ name: '所有文件', extensions: ['*'] }],
          properties: ['openFile']
        })
        if (r.canceled || r.filePaths.length === 0) return { ok: true, data: null }
        const p = r.filePaths[0]
        const st = await fs.stat(p)
        const name = basename(p)
        const lower = name.toLowerCase()
        return {
          ok: true,
          data: {
            path: p,
            name,
            size: st.size,
            isPdf: lower.endsWith('.pdf'),
            isXml: lower.endsWith('.xml')
          }
        }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )

  ipcMain.handle(
    IpcChannels.certSignWithAutoFirma,
    async (
      _e,
      opts: {
        bytes?: Uint8Array
        filePath?: string
        fileName?: string
        certFilter?: string
        visible?: boolean
        pageIndex?: number
        sigBox?: [number, number, number, number]
        layer2Text?: string
        reason?: string
        location?: string
        saveToDisk?: boolean
      }
    ): Promise<
      Result<{
        signedBytes?: Uint8Array
        savedPath?: string
        format: 'pades' | 'xades' | 'cades'
        outputName: string
      }>
    > => {
      const cliPath = findAutoFirmaCli()
      if (!cliPath) {
        return {
          ok: false,
          error: `未检测到本地 AutoFirma，请先前往官网安装：${AUTOFIRMA_DOWNLOAD_URL}`
        }
      }
      const rawName = opts.fileName || (opts.filePath ? basename(opts.filePath) : 'document.pdf')
      const safeName = basename(rawName).replace(/[^\w.\-\u4e00-\u9fa5]/g, '_')
      const lower = safeName.toLowerCase()
      const format: 'pades' | 'xades' | 'cades' = lower.endsWith('.pdf')
        ? 'pades'
        : lower.endsWith('.xml')
          ? 'xades'
          : 'cades'
      const dotIdx = safeName.lastIndexOf('.')
      const stemName = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName
      const extOut = format === 'pades' ? '.pdf' : format === 'xades' ? '.xsig' : '.csig'
      const outputName = `${stemName}_firmado${extOut}`

      const token = randomUUID()
      let tmpIn: string | null = null
      const tmpOut = join(tmpdir(), `ues-af-out-${token}${extOut}`)

      try {
        let inputPath = opts.filePath || ''
        if (opts.bytes && opts.bytes.byteLength > 0) {
          tmpIn = join(tmpdir(), `ues-af-in-${token}-${safeName}`)
          await fs.writeFile(tmpIn, Buffer.from(opts.bytes))
          inputPath = tmpIn
        }
        if (!inputPath || !existsSync(inputPath)) {
          return { ok: false, error: '未找到待签名的源文件' }
        }

        const store = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'auto'
        const args: string[] = [
          'sign',
          '-i',
          inputPath,
          '-o',
          tmpOut,
          '-format',
          format,
          '-store',
          store
        ]
        if (opts.certFilter && opts.certFilter.trim()) {
          args.push('-filter', `subject.contains:${opts.certFilter.trim()}`)
        }

        const cfgLines: string[] = []
        if (format === 'pades') {
          if (opts.visible) {
            const pg = Math.max(1, (opts.pageIndex ?? 0) + 1)
            const [llx, lly, urx, ury] =
              opts.sigBox && opts.sigBox.length === 4 ? opts.sigBox : [40, 40, 250, 110]
            cfgLines.push(`signaturePage=${pg}`)
            cfgLines.push(`signaturePositionOnPageLowerLeftX=${Math.round(llx)}`)
            cfgLines.push(`signaturePositionOnPageLowerLeftY=${Math.round(lly)}`)
            cfgLines.push(`signaturePositionOnPageUpperRightX=${Math.round(urx)}`)
            cfgLines.push(`signaturePositionOnPageUpperRightY=${Math.round(ury)}`)
            if (opts.layer2Text && opts.layer2Text.trim()) {
              const oneLine = opts.layer2Text.trim().replace(/\r?\n/g, '\\n')
              cfgLines.push(`layer2Text=${oneLine}`)
            }
          }
          if (opts.reason && opts.reason.trim()) {
            cfgLines.push(`signReason=${opts.reason.trim().replace(/[\r\n]+/g, ' ')}`)
          }
          if (opts.location && opts.location.trim()) {
            cfgLines.push(`signatureProductionCity=${opts.location.trim().replace(/[\r\n]+/g, ' ')}`)
          }
        } else if (format === 'xades') {
          cfgLines.push('format=XAdES Enveloped')
        }
        if (cfgLines.length > 0) {
          args.push('-config', cfgLines.join('\n'))
        }

        await new Promise<void>((resolve, reject) => {
          execFile(
            cliPath,
            args,
            { windowsHide: false, timeout: 180000 },
            (err, _stdout, stderr) => {
              if (err) {
                const detail = (stderr || err.message || '').trim()
                reject(new Error(detail ? `AutoFirma 签名失败：${detail}` : 'AutoFirma 签名已取消或失败'))
                return
              }
              resolve()
            }
          )
        })

        if (!existsSync(tmpOut)) {
          return { ok: false, error: 'AutoFirma 未生成签名输出文件（可能已取消）' }
        }
        const outBuf = await fs.readFile(tmpOut)

        if (opts.saveToDisk) {
          const saveRes = await dialog.showSaveDialog({
            title: '保存已签名文件',
            defaultPath: outputName,
            filters: [
              format === 'pades'
                ? { name: '已签名 PDF (PAdES)', extensions: ['pdf'] }
                : format === 'xades'
                  ? { name: 'XAdES 签名文件', extensions: ['xsig'] }
                  : { name: 'CAdES 签名文件', extensions: ['csig'] }
            ]
          })
          if (saveRes.canceled || !saveRes.filePath) {
            return { ok: true, data: { format, outputName } }
          }
          await fs.writeFile(saveRes.filePath, outBuf)
          return { ok: true, data: { savedPath: saveRes.filePath, format, outputName: basename(saveRes.filePath) } }
        }

        return { ok: true, data: { signedBytes: new Uint8Array(outBuf), format, outputName } }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      } finally {
        if (tmpIn) await fs.unlink(tmpIn).catch(() => {})
        await fs.unlink(tmpOut).catch(() => {})
      }
    }
  )

  ipcMain.handle(
    IpcChannels.certOpenAutoFirma,
    async (_e, bytes: Uint8Array, fileName = 'document.pdf'): Promise<Result<{ launched: boolean; downloadUrl?: string }>> => {
      const downloadUrl = 'https://firmaelectronica.gob.es/Home/Descargas.html'
      try {
        const candidates =
          process.platform === 'win32'
            ? [
                'C:\\Program Files\\AutoFirma\\AutoFirma.exe',
                'C:\\Program Files (x86)\\AutoFirma\\AutoFirma.exe'
              ]
            : process.platform === 'darwin'
              ? ['/Applications/AutoFirma.app', '/Applications/AutoFirma/AutoFirma.app']
              : []
        const found = candidates.find((p) => existsSync(p))
        if (!found) {
          return { ok: true, data: { launched: false, downloadUrl } }
        }
        const tmpFile = join(tmpdir(), `ues-sign-${randomUUID()}-${basename(fileName).replace(/[^\w.\-]/g, '_')}`)
        await fs.writeFile(tmpFile, Buffer.from(bytes))
        if (process.platform === 'darwin') {
          execFile('open', ['-a', found, tmpFile], () => {})
        } else {
          execFile(found, ['-i', tmpFile], { windowsHide: false }, () => {})
        }
        return { ok: true, data: { launched: true } }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.certPickP12,
    async (): Promise<Result<{ path: string; name: string } | null>> => {
      try {
        const r = await dialog.showOpenDialog({
          title: '选择个人数字证书（.p12 / .pfx）',
          filters: [{ name: 'PKCS#12 证书', extensions: ['p12', 'pfx'] }],
          properties: ['openFile']
        })
        if (r.canceled || r.filePaths.length === 0) return { ok: true, data: null }
        const p = r.filePaths[0]
        return { ok: true, data: { path: p, name: basename(p) } }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.certSignPades,
    async (
      _e,
      bytes: Uint8Array,
      opts: {
        certPath: string
        password: string
        reason?: string
        location?: string
        visible?: boolean
        pageIndex?: number
        sigBox?: [number, number, number, number]
        layer2Text?: string
      }
    ): Promise<Result<Uint8Array>> => {
      try {
        const certBuf = await fs.readFile(opts.certPath)
        const signed = await sidecar.signPades(bytes, new Uint8Array(certBuf), opts)
        return { ok: true, data: signed }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  // 防抖草稿自动保存与恢复（退出时无弹窗，下次启动自动无损恢复未保存修改）
  const draftsDir = () => join(app.getPath('userData'), 'drafts')
  const safeDraftId = (key: string) => key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(-80)
  ipcMain.handle(
    IpcChannels.draftSave,
    async (_e, meta: { key: string; name: string; path: string | null }, bytes: Uint8Array): Promise<Result<boolean>> => {
      try {
        const dir = draftsDir()
        await fs.mkdir(dir, { recursive: true })
        const id = safeDraftId(meta.key)
        await fs.writeFile(join(dir, `${id}.pdf`), Buffer.from(bytes))
        await fs.writeFile(
          join(dir, `${id}.json`),
          JSON.stringify({ key: meta.key, name: meta.name, path: meta.path, savedAt: Date.now() }),
          'utf8'
        )
        return { ok: true, data: true }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.draftLoad,
    async (): Promise<
      Result<{ key: string; name: string; path: string | null; savedAt: number; bytes: Uint8Array }[]>
    > => {
      try {
        const dir = draftsDir()
        if (!existsSync(dir)) return { ok: true, data: [] }
        const files = await fs.readdir(dir)
        const out: { key: string; name: string; path: string | null; savedAt: number; bytes: Uint8Array }[] = []
        for (const f of files) {
          if (!f.endsWith('.json')) continue
          const id = f.slice(0, -5)
          const pdfPath = join(dir, `${id}.pdf`)
          if (!existsSync(pdfPath)) continue
          try {
            const meta = JSON.parse(await fs.readFile(join(dir, f), 'utf8'))
            const buf = await fs.readFile(pdfPath)
            out.push({
              key: String(meta.key || id),
              name: String(meta.name || 'document.pdf'),
              path: meta.path ?? null,
              savedAt: Number(meta.savedAt || 0),
              bytes: new Uint8Array(buf)
            })
          } catch {
            /* skip corrupted draft */
          }
        }
        out.sort((a, b) => b.savedAt - a.savedAt)
        return { ok: true, data: out }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(IpcChannels.draftClear, async (_e, key: string): Promise<void> => {
    try {
      const dir = draftsDir()
      const id = safeDraftId(key)
      await fs.unlink(join(dir, `${id}.pdf`)).catch(() => {})
      await fs.unlink(join(dir, `${id}.json`)).catch(() => {})
    } catch {
      /* ignore */
    }
  })
  ipcMain.handle(
    IpcChannels.convertToPdf,
    async (_e, extensions?: string[]): Promise<Result<OpenedFile | null>> => {
      try {
        const exts =
          extensions && extensions.length > 0
            ? extensions
            : ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'rtf', 'html', 'htm', 'md', 'txt']
        const r = await dialog.showOpenDialog({
          title: '选择要转为 PDF 的文档',
          filters: [{ name: '源文档', extensions: exts }],
          properties: ['openFile']
        })
        if (r.canceled || r.filePaths.length === 0) return { ok: true, data: null }
        const converted = await convertWithLibreOffice(r.filePaths[0], 'pdf')
        return { ok: true, data: { path: '', name: converted.name, bytes: converted.bytes } }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarRepair,
    async (_e, bytes: Uint8Array): Promise<Result<RepairResult>> => {
      try {
        return { ok: true, data: await sidecar.repairPdf(bytes) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarCrop,
    async (_e, bytes: Uint8Array, opts: CropOptions): Promise<Result<Uint8Array>> => {
      try {
        return { ok: true, data: await sidecar.cropPdf(bytes, opts) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarCompare,
    async (_e, bytesA: Uint8Array, bytesB: Uint8Array): Promise<Result<CompareResult>> => {
      try {
        return { ok: true, data: await sidecar.comparePdfs(bytesA, bytesB) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarToXlsx,
    async (
      _e,
      bytes: Uint8Array,
      suggestedName: string
    ): Promise<Result<{ path: string; tablesFound: number } | null>> => {
      try {
        const stemName = basename(suggestedName).replace(/\.pdf$/i, '') || 'document'
        const r = await dialog.showSaveDialog({
          title: '导出为 Excel (.xlsx)',
          defaultPath: `${stemName}.xlsx`,
          filters: [{ name: 'Excel 表格', extensions: ['xlsx'] }]
        })
        if (r.canceled || !r.filePath) return { ok: true, data: null }
        const res = await sidecar.convertPdfToXlsx(bytes)
        await fs.writeFile(r.filePath, res.bytes)
        return { ok: true, data: { path: r.filePath, tablesFound: res.tablesFound } }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarToPptx,
    async (
      _e,
      bytes: Uint8Array,
      suggestedName: string,
      dpi = 150
    ): Promise<Result<{ path: string } | null>> => {
      try {
        const stemName = basename(suggestedName).replace(/\.pdf$/i, '') || 'document'
        const r = await dialog.showSaveDialog({
          title: '导出为 PowerPoint (.pptx)',
          defaultPath: `${stemName}.pptx`,
          filters: [{ name: 'PowerPoint 演示文稿', extensions: ['pptx'] }]
        })
        if (r.canceled || !r.filePath) return { ok: true, data: null }
        const pptxBytes = await sidecar.convertPdfToPptx(bytes, dpi)
        await fs.writeFile(r.filePath, pptxBytes)
        return { ok: true, data: { path: r.filePath } }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarSummarize,
    async (
      _e,
      bytes: Uint8Array,
      maxSentences = 8,
      maxKeywords = 12
    ): Promise<Result<SummarizeResult>> => {
      try {
        return { ok: true, data: await sidecar.summarizePdf(bytes, maxSentences, maxKeywords) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarFormsList,
    async (_e, bytes: Uint8Array): Promise<Result<FormField[]>> => {
      try {
        return { ok: true, data: await sidecar.listFormFields(bytes) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarFormsFill,
    async (
      _e,
      bytes: Uint8Array,
      values: Record<string, string | boolean>
    ): Promise<Result<{ bytes: Uint8Array; updated: number }>> => {
      try {
        return { ok: true, data: await sidecar.fillFormFields(bytes, values) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarFlowExtract,
    async (_e, bytes: Uint8Array): Promise<Result<FlowIr>> => {
      try {
        return { ok: true, data: await sidecar.extractFlowIr(bytes) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.sidecarFlowRender,
    async (
      _e,
      ir: FlowIr,
      sourceBytes?: Uint8Array,
      keepVerticalMargin = true
    ): Promise<Result<FlowRenderResult>> => {
      try {
        return { ok: true, data: await sidecar.renderFlowPdf(ir, sourceBytes, keepVerticalMargin) }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
  ipcMain.handle(
    IpcChannels.convertToPdfA,
    async (_e, bytes: Uint8Array, suggestedName: string): Promise<Result<{ path: string } | null>> => {
      const stemName = basename(suggestedName).replace(/\.pdf$/i, '') || 'document'
      const r = await dialog.showSaveDialog({
        title: '导出为归档 PDF/A',
        defaultPath: `${stemName}_PDFA.pdf`,
        filters: [{ name: 'PDF/A 文档', extensions: ['pdf'] }]
      })
      if (r.canceled || !r.filePath) return { ok: true, data: null }
      const workDir = join(tmpdir(), 'ues-pdf-win', `pdfa-${randomUUID()}`)
      try {
        await fs.mkdir(workDir, { recursive: true })
        const srcPath = join(workDir, `${stemName}.pdf`)
        await fs.writeFile(srcPath, bytes)
        const filter = 'writer_pdf_Export:{"SelectPdfVersion":{"type":"long","value":"1"}}'
        const converted = await convertWithLibreOffice(srcPath, 'pdf', filter, 'writer_pdf_import')
        await fs.writeFile(r.filePath, converted.bytes)
        return { ok: true, data: { path: r.filePath } }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      } finally {
        await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  )
  ipcMain.handle(
    IpcChannels.fileSaveText,
    async (
      _e,
      content: string,
      suggestedName: string,
      ext: 'md' | 'txt' | 'html'
    ): Promise<Result<{ path: string } | null>> => {
      try {
        const r = await dialog.showSaveDialog({
          title: `保存 ${ext.toUpperCase()} 文件`,
          defaultPath: `${suggestedName}.${ext}`,
          filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
        })
        if (r.canceled || !r.filePath) return { ok: true, data: null }
        await fs.writeFile(r.filePath, content, 'utf-8')
        return { ok: true, data: { path: r.filePath } }
      } catch (e) {
        return { ok: false, error: (e as Error).message || String(e) }
      }
    }
  )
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
  if (!gotSingleLock) return
  pendingOpenPaths.push(...extractPdfArgs(process.argv))
  Menu.setApplicationMenu(null)
  registerIpc()
  initUpdater()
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
