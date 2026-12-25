import { app, BrowserWindow } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import { randomBytes } from 'crypto'
import { existsSync } from 'fs'
import { createServer } from 'net'
import { join } from 'path'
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
  type ParseTextResult,
  type PdfMetadata,
  type PreprocessOptions,
  type RepairResult,
  type SearchMatch,
  type SecurityOptions,
  type SidecarStatus,
  type SummarizeResult,
  type SystemFont
} from '../shared/ipc'

const HEALTH_TIMEOUT_MS = 15_000
const HEALTH_POLL_MS = 200
const HEARTBEAT_INTERVAL_MS = 10_000
const MAX_HEARTBEAT_FAILS = 3
const MAX_AUTO_RESTARTS = 3
const REQUEST_TIMEOUT_MS = 15_000

function getSidecarPaths(): { dir: string; executable: string; args: string[]; exists: boolean } {
  if (app.isPackaged) {
    const dir = join(process.resourcesPath, 'pdf-engine')
    const bundledName = process.platform === 'win32' ? 'pdf-engine.exe' : 'pdf-engine'
    const bundledExe = join(dir, bundledName)
    if (existsSync(bundledExe)) {
      return { dir, executable: bundledExe, args: [], exists: true }
    }
    const python =
      process.platform === 'win32'
        ? join(dir, '.venv', 'Scripts', 'python.exe')
        : join(dir, '.venv', 'bin', 'python')
    const script = join(dir, 'main.py')
    return { dir, executable: python, args: [script], exists: existsSync(python) && existsSync(script) }
  }
  const dir = join(app.getAppPath(), 'services', 'pdf-engine')
  const python =
    process.platform === 'win32'
      ? join(dir, '.venv', 'Scripts', 'python.exe')
      : join(dir, '.venv', 'bin', 'python')
  const script = join(dir, 'main.py')
  return { dir, executable: python, args: [script], exists: existsSync(python) && existsSync(script) }
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => (port ? resolve(port) : reject(new Error('无法分配空闲端口'))))
    })
  })
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

class SidecarManager {
  private proc: ChildProcess | null = null
  private port = 0
  private token = ''
  private status: SidecarStatus = { state: 'stopped' }
  private heartbeatTimer: NodeJS.Timeout | null = null
  private heartbeatFails = 0
  private restartCount = 0
  private shuttingDown = false
  private startPromise: Promise<SidecarStatus> | null = null

  public getStatus(): SidecarStatus {
    return this.status
  }

  private setStatus(next: SidecarStatus): void {
    this.status = next
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(IpcChannels.sidecarStatusChanged, next)
      }
    }
  }

  public start(): Promise<SidecarStatus> {
    if (this.startPromise) return this.startPromise
    this.startPromise = this.doStart().finally(() => {
      this.startPromise = null
    })
    return this.startPromise
  }

  private async doStart(): Promise<SidecarStatus> {
    this.shuttingDown = false
    const { dir, executable, args, exists } = getSidecarPaths()
    if (!exists) {
      const s: SidecarStatus = {
        state: 'not_installed',
        message: '未检测到 pdf-engine.exe 或 services/pdf-engine/.venv'
      }
      this.setStatus(s)
      return s
    }

    this.stopHeartbeat()
    if (this.proc) await this.killProcessTree(this.proc)

    this.setStatus({ state: 'starting', message: '正在启动 Python 引擎…' })

    let port: number
    try {
      port = await getFreePort()
    } catch (e) {
      const s: SidecarStatus = { state: 'error', message: `分配端口失败：${(e as Error).message}` }
      this.setStatus(s)
      return s
    }

    const token = randomBytes(32).toString('hex')
    this.port = port
    this.token = token

    const child = spawn(
      executable,
      [...args, '--host', '127.0.0.1', '--port', String(port), '--parent-pid', String(process.pid)],
      {
        cwd: dir,
        env: { ...process.env, SIDECAR_TOKEN: token, PYTHONUNBUFFERED: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      }
    )
    this.proc = child

    let stderrBuf = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBuf = (stderrBuf + chunk.toString('utf-8')).slice(-2000)
    })

    child.on('exit', (code, signal) => {
      if (this.proc === child) this.proc = null
      this.stopHeartbeat()
      if (this.shuttingDown) {
        this.setStatus({ state: 'stopped' })
        return
      }
      const detail = stderrBuf.trim() || `exit code=${code} signal=${signal}`
      void this.handleCrash(`Sidecar 异常退出：${detail}`)
    })

    child.on('error', (err) => {
      if (this.proc === child) this.proc = null
      this.stopHeartbeat()
      if (!this.shuttingDown) {
        void this.handleCrash(`Sidecar 启动失败：${err.message}`)
      }
    })

    const ready = await this.waitForHealth(port, child)
    if (!ready) {
      await this.killProcessTree(child)
      if (this.proc === child) this.proc = null
      const s: SidecarStatus = {
        state: 'error',
        message: stderrBuf.trim() || '健康检查超时（15s）'
      }
      this.setStatus(s)
      return s
    }

    this.restartCount = 0
    this.heartbeatFails = 0
    const next: SidecarStatus = {
      state: 'running',
      version: ready.version,
      pymupdfVersion: ready.pymupdfVersion,
      ocrAvailable: ready.ocrAvailable,
      cv2Available: ready.cv2Available,
      pid: ready.pid ?? child.pid,
      port
    }
    this.setStatus(next)
    this.startHeartbeat()
    return next
  }

  private async waitForHealth(
    port: number,
    child: ChildProcess
  ): Promise<{
    version?: string
    pymupdfVersion?: string
    ocrAvailable?: boolean
    cv2Available?: boolean
    pid?: number
  } | null> {
    const deadline = Date.now() + HEALTH_TIMEOUT_MS
    while (Date.now() < deadline) {
      if (child.exitCode !== null || this.shuttingDown) return null
      const res = await this.fetchHealth(port)
      if (res) return res
      await sleep(HEALTH_POLL_MS)
    }
    return null
  }

  private async fetchHealth(port: number): Promise<{
    version?: string
    pymupdfVersion?: string
    ocrAvailable?: boolean
    cv2Available?: boolean
    pid?: number
  } | null> {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(2000)
      })
      if (!r.ok) return null
      const d = (await r.json()) as {
        ok?: boolean
        version?: string
        pymupdfVersion?: string
        ocrAvailable?: boolean
        cv2Available?: boolean
        pid?: number
      }
      return d.ok ? d : null
    } catch {
      return null
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(async () => {
      if (this.shuttingDown || !this.proc || !this.port) return
      const ok = await this.fetchHealth(this.port)
      if (ok) {
        this.heartbeatFails = 0
        return
      }
      this.heartbeatFails++
      if (this.heartbeatFails >= MAX_HEARTBEAT_FAILS) {
        this.stopHeartbeat()
        await this.handleCrash(`心跳连续 ${MAX_HEARTBEAT_FAILS} 次失败`)
      }
    }, HEARTBEAT_INTERVAL_MS)
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  private async handleCrash(reason: string): Promise<void> {
    if (this.shuttingDown) return
    if (this.restartCount >= MAX_AUTO_RESTARTS) {
      this.setStatus({
        state: 'error',
        message: `${reason}（已自动重启 ${MAX_AUTO_RESTARTS} 次仍失败，请手动重启）`
      })
      return
    }
    this.restartCount++
    const delay = 500 * Math.pow(2, this.restartCount - 1)
    this.setStatus({
      state: 'starting',
      message: `${reason}，${delay}ms 后第 ${this.restartCount} 次自动重启…`
    })
    await sleep(delay)
    if (!this.shuttingDown) await this.start()
  }

  public async restart(): Promise<SidecarStatus> {
    this.restartCount = 0
    await this.stop()
    return this.start()
  }

  public async stop(): Promise<void> {
    this.shuttingDown = true
    this.stopHeartbeat()
    const child = this.proc
    const port = this.port
    const token = this.token
    this.proc = null

    if (port && token && child && child.exitCode === null) {
      try {
        await fetch(`http://127.0.0.1:${port}/shutdown`, {
          method: 'POST',
          headers: { 'X-Sidecar-Token': token },
          signal: AbortSignal.timeout(2000)
        })
        await sleep(150)
      } catch {
        // 忽略优雅退出失败，走进程树强杀兜底
      }
    }
    if (child) await this.killProcessTree(child)
    this.setStatus({ state: 'stopped' })
  }

  private killProcessTree(child: ChildProcess): Promise<void> {
    return new Promise((resolve) => {
      if (!child.pid || child.exitCode !== null) {
        resolve()
        return
      }
      if (process.platform === 'win32') {
        const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true
        })
        killer.on('close', () => resolve())
        killer.on('error', () => {
          try {
            child.kill('SIGKILL')
          } catch {
            /* ignore */
          }
          resolve()
        })
      } else {
        try {
          child.kill('SIGKILL')
        } catch {
          /* ignore */
        }
        resolve()
      }
    })
  }

  public async parsePageText(bytes: Uint8Array, pageIndex: number): Promise<ParseTextResult> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error(`Python Sidecar 未就绪（当前状态：${this.status.state}）`)
    }
    const form = new FormData()
    form.append('file', new Blob([bytes.slice()], { type: 'application/pdf' }), 'doc.pdf')
    form.append('page_index', String(pageIndex))

    const res = await fetch(`http://127.0.0.1:${this.port}/v1/pdf/parse-text`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': this.token },
      body: form,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })

    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      try {
        const err = (await res.json()) as { code?: string; message?: string }
        if (err.message) msg = `${err.code ? `[${err.code}] ` : ''}${err.message}`
      } catch {
        /* ignore */
      }
      throw new Error(msg)
    }

    return (await res.json()) as ParseTextResult
  }

  public async listSystemFonts(): Promise<SystemFont[]> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error(`Python Sidecar 未就绪（当前状态：${this.status.state}）`)
    }
    const res = await fetch(`http://127.0.0.1:${this.port}/v1/fonts`, {
      headers: { 'X-Sidecar-Token': this.token },
      signal: AbortSignal.timeout(5000)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { fonts: SystemFont[] }
    return data.fonts
  }

  public async listDocumentFonts(bytes: Uint8Array): Promise<DocumentFont[]> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error(`Python Sidecar 未就绪（当前状态：${this.status.state}）`)
    }
    const form = new FormData()
    form.append('file', new Blob([bytes.slice()], { type: 'application/pdf' }), 'doc.pdf')
    const res = await fetch(`http://127.0.0.1:${this.port}/v1/pdf/doc-fonts`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': this.token },
      body: form,
      signal: AbortSignal.timeout(15_000)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { fonts: DocumentFont[] }
    return data.fonts
  }

  public async searchText(bytes: Uint8Array, query: string): Promise<SearchMatch[]> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error(`Python Sidecar 未就绪（当前状态：${this.status.state}）`)
    }
    const form = new FormData()
    form.append('file', new Blob([bytes.slice()], { type: 'application/pdf' }), 'doc.pdf')
    form.append('query', query)
    const res = await fetch(`http://127.0.0.1:${this.port}/v1/pdf/search`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': this.token },
      body: form,
      signal: AbortSignal.timeout(15_000)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { matches: SearchMatch[] }
    return data.matches
  }

  public async editText(bytes: Uint8Array, payload: EditTextRequest): Promise<EditTextResult> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error(`Python Sidecar 未就绪（当前状态：${this.status.state}）`)
    }
    const form = new FormData()
    form.append('file', new Blob([bytes.slice()], { type: 'application/pdf' }), 'doc.pdf')
    form.append('payload', JSON.stringify(payload))

    const res = await fetch(`http://127.0.0.1:${this.port}/v1/pdf/edit-text`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': this.token },
      body: form,
      signal: AbortSignal.timeout(30_000)
    })

    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      try {
        const err = (await res.json()) as { code?: string; message?: string }
        if (err.message) msg = `${err.code ? `[${err.code}] ` : ''}${err.message}`
      } catch {
        /* ignore */
      }
      throw new Error(msg)
    }

    const out = new Uint8Array(await res.arrayBuffer())
    const strategy = (res.headers.get('X-Edit-Strategy') as 'strategy_a' | 'strategy_b') || 'strategy_b'
    const fallbackUsed = res.headers.get('X-Fallback-Used') === 'true'
    const fallbackReason = decodeURIComponent(res.headers.get('X-Fallback-Reason') || '')
    const fontUsed = decodeURIComponent(res.headers.get('X-Font-Used') || '')
    return { bytes: out, strategyUsed: strategy, fallbackUsed, fallbackReason, fontUsed }
  }

  public async addElement(
    bytes: Uint8Array,
    payload: ElementPayload,
    image?: { name: string; mime: string; bytes: Uint8Array }
  ): Promise<Uint8Array> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error(`Python Sidecar 未就绪（当前状态：${this.status.state}）`)
    }
    const form = new FormData()
    form.append('file', new Blob([bytes.slice()], { type: 'application/pdf' }), 'doc.pdf')
    form.append('payload', JSON.stringify(payload))
    if (image) {
      form.append('image', new Blob([image.bytes.slice()], { type: image.mime }), image.name)
    }

    const res = await fetch(`http://127.0.0.1:${this.port}/v1/pdf/add-element`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': this.token },
      body: form,
      signal: AbortSignal.timeout(30_000)
    })

    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      try {
        const err = (await res.json()) as { code?: string; message?: string }
        if (err.message) msg = `${err.code ? `[${err.code}] ` : ''}${err.message}`
      } catch {
        /* ignore */
      }
      throw new Error(msg)
    }

    return new Uint8Array(await res.arrayBuffer())
  }

  private async postPdfForm(
    path: string,
    bytes: Uint8Array,
    fields: Record<string, string>,
    timeoutMs: number
  ): Promise<Response> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error(`Python Sidecar 未就绪（当前状态：${this.status.state}）`)
    }
    const form = new FormData()
    form.append('file', new Blob([bytes.slice()], { type: 'application/pdf' }), 'doc.pdf')
    for (const [k, v] of Object.entries(fields)) form.append(k, v)
    const res = await fetch(`http://127.0.0.1:${this.port}${path}`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': this.token },
      body: form,
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      try {
        const err = (await res.json()) as { code?: string; message?: string }
        if (err.message) msg = `${err.code ? `[${err.code}] ` : ''}${err.message}`
      } catch {
        /* ignore */
      }
      throw new Error(msg)
    }
    return res
  }

  public async runOcr(
    bytes: Uint8Array,
    pages: number[] | 'all',
    dpi = 180
  ): Promise<OcrResult> {
    const res = await this.postPdfForm(
      '/v1/pdf/ocr',
      bytes,
      { payload: JSON.stringify({ pages, dpi }) },
      180_000
    )
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      pagesProcessed: Number(res.headers.get('X-OCR-Pages') || 0),
      linesDetected: Number(res.headers.get('X-OCR-Lines') || 0),
      avgConfidence: Number(res.headers.get('X-OCR-Confidence') || 0)
    }
  }

  public async preprocessPdf(bytes: Uint8Array, opts: PreprocessOptions): Promise<Uint8Array> {
    const res = await this.postPdfForm(
      '/v1/pdf/preprocess',
      bytes,
      { payload: JSON.stringify(opts) },
      120_000
    )
    return new Uint8Array(await res.arrayBuffer())
  }

  public async redactPdf(
    bytes: Uint8Array,
    pageIndex: number,
    boxes: [number, number, number, number][],
    color = '#000000'
  ): Promise<Uint8Array> {
    const res = await this.postPdfForm(
      '/v1/pdf/redact',
      bytes,
      { payload: JSON.stringify({ pageIndex, boxes, color }) },
      30_000
    )
    return new Uint8Array(await res.arrayBuffer())
  }

  public async applySecurity(bytes: Uint8Array, opts: SecurityOptions): Promise<Uint8Array> {
    const res = await this.postPdfForm(
      '/v1/pdf/security',
      bytes,
      { payload: JSON.stringify(opts) },
      30_000
    )
    return new Uint8Array(await res.arrayBuffer())
  }

  public async signPades(
    pdfBytes: Uint8Array,
    certBytes: Uint8Array,
    opts: {
      password?: string
      reason?: string
      location?: string
      visible?: boolean
      pageIndex?: number
      sigBox?: [number, number, number, number]
      layer2Text?: string
    }
  ): Promise<Uint8Array> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error('Sidecar 引擎未运行，请先重启引擎')
    }
    const form = new FormData()
    form.append('file', new Blob([pdfBytes.slice()], { type: 'application/pdf' }), 'doc.pdf')
    form.append('cert', new Blob([certBytes.slice()], { type: 'application/x-pkcs12' }), 'cert.p12')
    form.append('password', opts.password || '')
    form.append('reason', opts.reason || '')
    form.append('location', opts.location || '')
    form.append('visible', opts.visible === false ? 'false' : 'true')
    form.append('page_index', String(Math.max(0, opts.pageIndex || 0)))
    if (opts.sigBox && opts.sigBox.length === 4) {
      form.append('sig_box', opts.sigBox.join(','))
    }
    if (opts.layer2Text && opts.layer2Text.trim()) {
      form.append('layer2_text', opts.layer2Text.trim())
    }
    const res = await fetch(`http://127.0.0.1:${this.port}/v1/pdf/sign-pades`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}` },
      body: form,
      signal: AbortSignal.timeout(45_000)
    })
    if (!res.ok) {
      let detail = `HTTP ${res.status}`
      try {
        const j = (await res.json()) as { error?: { message?: string } }
        if (j?.error?.message) detail = j.error.message
      } catch {
        /* ignore */
      }
      throw new Error(detail)
    }
    return new Uint8Array(await res.arrayBuffer())
  }

  public async compressPdf(
    bytes: Uint8Array,
    level: 'low' | 'medium' | 'high'
  ): Promise<CompressResult> {
    const res = await this.postPdfForm(
      '/v1/pdf/compress',
      bytes,
      { payload: JSON.stringify({ level }) },
      60_000
    )
    const out = new Uint8Array(await res.arrayBuffer())
    return {
      bytes: out,
      origSize: Number(res.headers.get('X-Orig-Size') || bytes.length),
      newSize: Number(res.headers.get('X-New-Size') || out.length),
      imagesCompressed: Number(res.headers.get('X-Images-Compressed') || 0)
    }
  }

  public async readMetadata(bytes: Uint8Array): Promise<PdfMetadata> {
    const res = await this.postPdfForm('/v1/pdf/metadata/read', bytes, {}, 15_000)
    return (await res.json()) as PdfMetadata
  }

  public async writeMetadata(bytes: Uint8Array, meta: Partial<PdfMetadata>): Promise<Uint8Array> {
    const res = await this.postPdfForm(
      '/v1/pdf/metadata/write',
      bytes,
      { payload: JSON.stringify(meta) },
      30_000
    )
    return new Uint8Array(await res.arrayBuffer())
  }

  public async exportText(bytes: Uint8Array, fmt: 'txt' | 'md' | 'html'): Promise<string> {
    const res = await this.postPdfForm('/v1/pdf/export-text', bytes, { fmt }, 30_000)
    return res.text()
  }

  public async convertPdfToDocx(bytes: Uint8Array): Promise<Uint8Array> {
    const res = await this.postPdfForm('/v1/pdf/to-docx', bytes, {}, 120_000)
    return new Uint8Array(await res.arrayBuffer())
  }

  public async repairPdf(bytes: Uint8Array): Promise<RepairResult> {
    const res = await this.postPdfForm('/v1/pdf/repair', bytes, {}, 60_000)
    const out = new Uint8Array(await res.arrayBuffer())
    return {
      bytes: out,
      pageCount: Number(res.headers.get('X-Repair-Pages') || 0),
      verifiedPages: Number(res.headers.get('X-Repair-Verified-Pages') || 0),
      origSize: Number(res.headers.get('X-Orig-Size') || bytes.length),
      newSize: Number(res.headers.get('X-New-Size') || out.length)
    }
  }

  public async cropPdf(bytes: Uint8Array, opts: CropOptions): Promise<Uint8Array> {
    const res = await this.postPdfForm(
      '/v1/pdf/crop',
      bytes,
      { payload: JSON.stringify(opts) },
      30_000
    )
    return new Uint8Array(await res.arrayBuffer())
  }

  public async comparePdfs(bytesA: Uint8Array, bytesB: Uint8Array): Promise<CompareResult> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error(`Python Sidecar 未就绪（当前状态：${this.status.state}）`)
    }
    const form = new FormData()
    form.append('fileA', new Blob([bytesA.slice()], { type: 'application/pdf' }), 'a.pdf')
    form.append('fileB', new Blob([bytesB.slice()], { type: 'application/pdf' }), 'b.pdf')
    const res = await fetch(`http://127.0.0.1:${this.port}/v1/pdf/compare`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': this.token },
      body: form,
      signal: AbortSignal.timeout(60_000)
    })
    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      try {
        const err = (await res.json()) as { code?: string; message?: string }
        if (err.message) msg = `${err.code ? `[${err.code}] ` : ''}${err.message}`
      } catch {
        /* ignore */
      }
      throw new Error(msg)
    }
    return (await res.json()) as CompareResult
  }

  public async convertPdfToXlsx(bytes: Uint8Array): Promise<{ bytes: Uint8Array; tablesFound: number }> {
    const res = await this.postPdfForm('/v1/pdf/to-xlsx', bytes, {}, 90_000)
    const out = new Uint8Array(await res.arrayBuffer())
    return {
      bytes: out,
      tablesFound: Number(res.headers.get('X-Tables-Found') || 0)
    }
  }

  public async convertPdfToPptx(bytes: Uint8Array, dpi = 150): Promise<Uint8Array> {
    const res = await this.postPdfForm('/v1/pdf/to-pptx', bytes, { dpi: String(dpi) }, 120_000)
    return new Uint8Array(await res.arrayBuffer())
  }

  public async summarizePdf(
    bytes: Uint8Array,
    maxSentences = 8,
    maxKeywords = 12
  ): Promise<SummarizeResult> {
    const res = await this.postPdfForm(
      '/v1/pdf/summarize',
      bytes,
      { maxSentences: String(maxSentences), maxKeywords: String(maxKeywords) },
      30_000
    )
    return (await res.json()) as SummarizeResult
  }

  public async listFormFields(bytes: Uint8Array): Promise<FormField[]> {
    const res = await this.postPdfForm('/v1/pdf/forms/list', bytes, {}, 30_000)
    const data = (await res.json()) as { fields: FormField[] }
    return data.fields
  }

  public async fillFormFields(
    bytes: Uint8Array,
    values: Record<string, string | boolean>
  ): Promise<{ bytes: Uint8Array; updated: number }> {
    const res = await this.postPdfForm(
      '/v1/pdf/forms/fill',
      bytes,
      { payload: JSON.stringify(values) },
      30_000
    )
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      updated: Number(res.headers.get('X-Fields-Updated') || 0)
    }
  }

  public async extractFlowIr(bytes: Uint8Array): Promise<FlowIr> {
    const res = await this.postPdfForm('/v1/pdf/flow/extract', bytes, {}, 60_000)
    return (await res.json()) as FlowIr
  }

  public async renderFlowPdf(
    ir: FlowIr,
    sourceBytes?: Uint8Array,
    keepVerticalMargin = true
  ): Promise<FlowRenderResult> {
    if (this.status.state !== 'running' || !this.port) {
      throw new Error(`Python Sidecar 未就绪（当前状态：${this.status.state}）`)
    }
    const form = new FormData()
    form.append('payload', JSON.stringify(ir))
    form.append('keepVerticalMargin', keepVerticalMargin ? 'true' : 'false')
    if (sourceBytes) {
      form.append('source', new Blob([sourceBytes.slice()], { type: 'application/pdf' }), 'src.pdf')
    }
    const res = await fetch(`http://127.0.0.1:${this.port}/v1/pdf/flow/render`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': this.token },
      body: form,
      signal: AbortSignal.timeout(90_000)
    })
    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      try {
        const err = (await res.json()) as { code?: string; message?: string }
        if (err.message) msg = `${err.code ? `[${err.code}] ` : ''}${err.message}`
      } catch {
        /* ignore */
      }
      throw new Error(msg)
    }
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      pageCount: Number(res.headers.get('X-Flow-Pages') || 1),
      blocksRendered: Number(res.headers.get('X-Flow-Blocks') || 0)
    }
  }
}

export const sidecar = new SidecarManager()
