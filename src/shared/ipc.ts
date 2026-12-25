/** 渲染层 ⇄ 主进程 IPC 契约 */

export const IpcChannels = {
  appPing: 'app:ping',
  appVersion: 'app:version',
  sidecarStatus: 'sidecar:status',
  sidecarStatusChanged: 'sidecar:statusChanged',
  sidecarRestart: 'sidecar:restart',
  sidecarParseText: 'sidecar:parseText',
  sidecarFonts: 'sidecar:fonts',
  sidecarDocFonts: 'sidecar:docFonts',
  sidecarSearch: 'sidecar:search',
  sidecarEditText: 'sidecar:editText',
  sidecarAddElement: 'sidecar:addElement',
  // P3
  sidecarOcr: 'sidecar:ocr',
  sidecarPreprocess: 'sidecar:preprocess',
  sidecarRedact: 'sidecar:redact',
  sidecarSecurity: 'sidecar:security',
  sidecarCompress: 'sidecar:compress',
  sidecarMetaRead: 'sidecar:metaRead',
  sidecarMetaWrite: 'sidecar:metaWrite',
  sidecarExportText: 'sidecar:exportText',
  convertStatus: 'convert:status',
  convertInstallLibreOffice: 'convert:installLibreOffice',
  convertToPdf: 'convert:toPdf',
  convertFromPdf: 'convert:fromPdf',
  // Hub 扩展
  sidecarRepair: 'sidecar:repair',
  sidecarCrop: 'sidecar:crop',
  sidecarCompare: 'sidecar:compare',
  sidecarToXlsx: 'sidecar:toXlsx',
  sidecarToPptx: 'sidecar:toPptx',
  sidecarSummarize: 'sidecar:summarize',
  sidecarFormsList: 'sidecar:formsList',
  sidecarFormsFill: 'sidecar:formsFill',
  sidecarFlowExtract: 'sidecar:flowExtract',
  sidecarFlowRender: 'sidecar:flowRender',
  convertToPdfA: 'convert:toPdfA',
  fileSaveText: 'file:saveText',
  // 默认打开关联与开源自动更新
  fileConsumePendingOpen: 'file:consumePendingOpen',
  fileOpenExternal: 'file:openExternal',
  updaterCheck: 'updater:check',
  updaterDownload: 'updater:download',
  updaterInstall: 'updater:install',
  updaterStatusChanged: 'updater:statusChanged',
  // P1
  fileOpenDialog: 'file:openDialog',
  fileRead: 'file:read',
  fileSave: 'file:save',
  fileSaveAs: 'file:saveAs',
  filePrint: 'file:print',
  printerList: 'printer:list',
  certList: 'cert:list',
  certOpenAutoFirma: 'cert:openAutoFirma',
  certAutoFirmaStatus: 'cert:autoFirmaStatus',
  certPickAnyFile: 'cert:pickAnyFile',
  certSignWithAutoFirma: 'cert:signWithAutoFirma',
  certPickP12: 'cert:pickP12',
  certSignPades: 'cert:signPades',
  draftSave: 'draft:save',
  draftLoad: 'draft:load',
  draftClear: 'draft:clear',
  fileOverwrite: 'file:overwrite',
  recentList: 'recent:list',
  recentClear: 'recent:clear',
  pdfApplyOp: 'pdf:applyOp',
  pdfSplit: 'pdf:split',
  imagePick: 'image:pick',
  imagesToPdf: 'image:toPdf',
  imagesExport: 'image:export'
} as const

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels]

export type SidecarState = 'not_installed' | 'stopped' | 'starting' | 'running' | 'error'

export interface SidecarStatus {
  state: SidecarState
  message?: string
  version?: string
  pymupdfVersion?: string
  ocrAvailable?: boolean
  cv2Available?: boolean
  pid?: number
  port?: number
}

export interface LibreOfficeStatus {
  available: boolean
  path?: string
  version?: string
  installHint?: string
}

export interface OcrResult {
  bytes: Uint8Array
  pagesProcessed: number
  linesDetected: number
  avgConfidence: number
}

export interface PreprocessOptions {
  pages: number[] | 'all'
  deskew: boolean
  removeShadow: boolean
  removeWatermark: boolean
  watermarkThreshold?: number
  dpi?: number
}

export interface SecurityOptions {
  mode: 'encrypt' | 'decrypt'
  password?: string
  currentPassword?: string
  userPassword?: string
  ownerPassword?: string
  allowPrint?: boolean
  allowCopy?: boolean
  allowModify?: boolean
  allowAnnotate?: boolean
}

export interface CompressResult {
  bytes: Uint8Array
  origSize: number
  newSize: number
  imagesCompressed: number
}

export interface PdfMetadata {
  title: string
  author: string
  subject: string
  keywords: string
  creator: string
  producer: string
  hasXmp?: boolean
  pageCount?: number
  isEncrypted?: boolean
  clearAll?: boolean
  clearXmp?: boolean
  clearAnnots?: boolean
}

export interface TextSpan {
  id: string
  blockIndex: number
  lineIndex: number
  spanIndex: number
  text: string
  /** [x0, y0, x1, y1]，PDF 页面逻辑点（左上角原点，y 向下） */
  bbox: [number, number, number, number]
  /** [x, y]，文字基线起点 */
  origin: [number, number]
  font: string
  size: number
  color: string
  /** 角度（度），水平从左到右为 0 */
  rotation: number
  flags: number
}

export interface ParseTextResult {
  pageIndex: number
  width: number
  height: number
  rotation: number
  spans: TextSpan[]
}

export interface SystemFont {
  name: string
  path: string
  family: string
}

export interface DocumentFont {
  name: string
  rawName: string
  subset: boolean
  pageCount: number
  matchedPath: string
  matchedName: string
  base14: string
}

export interface SearchMatch {
  pageIndex: number
  bbox: [number, number, number, number]
  text: string
}

export interface EditTextRequest {
  pageIndex: number
  bbox: [number, number, number, number]
  origin: [number, number]
  originalText: string
  newText: string
  font: string
  size: number
  color: string
  rotation: number
  preferredFontPath?: string | null
  forceFallback?: boolean
}

export interface EditTextResult {
  bytes: Uint8Array
  strategyUsed: 'strategy_a' | 'strategy_b'
  fallbackUsed: boolean
  fallbackReason: string
  fontUsed: string
}

export type ElementPayload =
  | {
      type: 'text'
      pageIndex: number
      x: number
      y: number
      width: number
      height: number
      text: string
      size: number
      color: string
      bold?: boolean
      fontPath?: string
    }
  | {
      type: 'image'
      pageIndex: number
      x: number
      y: number
      width: number
      height: number
      replaceRect?: [number, number, number, number]
      keepAspect?: boolean
    }
  | {
      type: 'highlight'
      pageIndex: number
      bbox: [number, number, number, number]
      /** 可选：多行选区合并为单个标准 PDF Highlight 批注，防止重叠加深 */
      bboxes?: [number, number, number, number][]
      color: string
      opacity: number
    }
  | {
      type: 'deleteHighlight'
      pageIndex: number
      x: number
      y: number
    }
  | {
      type: 'note'
      pageIndex: number
      x: number
      y: number
      content: string
      title?: string
    }
  | {
      type: 'ink'
      pageIndex: number
      points: [number, number][]
      color: string
      width: number
    }
  | {
      type: 'watermark'
      pages: number[] | 'all'
      text: string
      size: number
      color: string
      opacity: number
      rotation: number
      offsetX?: number
      offsetY?: number
      fontPath?: string
    }
  | {
      type: 'headerFooter'
      pages: number[] | 'all'
      headerLeft?: string
      headerCenter?: string
      headerRight?: string
      footerLeft?: string
      footerCenter?: string
      footerRight?: string
      size: number
      color: string
      margin: number
      fontPath?: string
    }
  | {
      type: 'shiftContent'
      pageIndex: number
      splitY: number
      deltaY: number
      extendPage?: boolean
      overflowMode?: 'flow' | 'extend' | 'clip'
      topMargin?: number
      bottomMargin?: number
      insertText?: {
        text: string
        x: number
        y: number
        size: number
        color: string
        bold?: boolean
        font?: string
        fontPath?: string
      }
    }
  | {
      type: 'distributeLines'
      pageIndex: number
      spans: TextSpan[]
      targetStep?: number
      alignLeft?: boolean
      alignMode?: 'none' | 'left' | 'center' | 'right'
      distribute?: boolean
    }
  | {
      type: 'nudgeSpans'
      pageIndex: number
      spans: TextSpan[]
      dx: number
      dy: number
      eraseOnly?: boolean
    }

export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

export interface OpenedFile {
  /** 磁盘路径；新生成的文档为空串 */
  path: string
  name: string
  bytes: Uint8Array
}

/** 页面操作。页码均为 0 起始。 */
export type PageOp =
  | { type: 'delete'; pages: number[] }
  | { type: 'rotate'; pages: number[]; angle: 90 | -90 | 180 }
  | { type: 'reorder'; order: number[] }
  | { type: 'extract'; pages: number[] }
  | { type: 'insertBlank'; afterIndex: number; count: number }
  | { type: 'merge'; others: Uint8Array[] }

export type SplitSpec =
  | { mode: 'ranges'; ranges: string } // 例 "1-3,5,7-"（1 起始）
  | { mode: 'every'; n: number }

export interface ImageInput {
  name: string
  /** 仅支持 image/jpeg 与 image/png（webp 等由渲染层先转 png） */
  mime: string
  bytes: Uint8Array
}

export interface RawImageFile {
  name: string
  mime: string
  bytes: Uint8Array
}

export type ExportImageFormat = 'png' | 'jpeg' | 'webp'

export interface RepairResult {
  bytes: Uint8Array
  pageCount: number
  verifiedPages: number
  origSize: number
  newSize: number
}

export interface CropOptions {
  top: number
  right: number
  bottom: number
  left: number
  pages: number[] | 'all'
}

export interface CompareResult {
  pagesA: number
  pagesB: number
  changedPages: number
  totalAdded: number
  totalRemoved: number
  diffs: { page: number; added: number; removed: number; diff: string }[]
  htmlReport: string
}

export interface SummarizeResult {
  pageCount: number
  charCount: number
  keywords: string[]
  sentences: string[]
  markdown: string
}

export interface FormField {
  name: string
  type: string
  value: string
  page: number
  choices: string[]
  readonly: boolean
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
  version?: string
  percent?: number
  message?: string
}

export interface FlowParagraphBlock {
  id: string
  type: 'paragraph'
  srcPage?: number
  text: string
  font: string
  size: number
  color: string
  bold: boolean
  italic: boolean
  align: 'left' | 'center' | 'right'
  lineHeight: number
  spaceAfter: number
}

export interface FlowImageBlock {
  id: string
  type: 'image'
  srcPage?: number
  width: number
  height: number
  align: 'left' | 'center' | 'right'
  spaceAfter: number
  dataUrl: string
}

export type FlowBlock = FlowParagraphBlock | FlowImageBlock

export interface FlowIr {
  pageWidth: number
  pageHeight: number
  margins: { top: number; right: number; bottom: number; left: number }
  sourcePages: number
  hasVerticalMargin: boolean
  verticalMarginX: number | null
  blocks: FlowBlock[]
}

export interface FlowRenderResult {
  bytes: Uint8Array
  pageCount: number
  blocksRendered: number
}

export interface PdfWorkstationApi {
  ping(): Promise<'pong'>
  getVersion(): Promise<string>
  getSidecarStatus(): Promise<SidecarStatus>
  restartSidecar(): Promise<SidecarStatus>
  onSidecarStatusChange(listener: (status: SidecarStatus) => void): () => void
  parsePageText(bytes: Uint8Array, pageIndex: number): Promise<Result<ParseTextResult>>
  listSystemFonts(): Promise<Result<SystemFont[]>>
  listDocumentFonts(bytes: Uint8Array): Promise<Result<DocumentFont[]>>
  searchText(bytes: Uint8Array, query: string): Promise<Result<SearchMatch[]>>
  editText(bytes: Uint8Array, payload: EditTextRequest): Promise<Result<EditTextResult>>
  addElement(
    bytes: Uint8Array,
    payload: ElementPayload,
    image?: { name: string; mime: string; bytes: Uint8Array }
  ): Promise<Result<Uint8Array>>
  // P3
  runOcr(bytes: Uint8Array, pages: number[] | 'all', dpi?: number): Promise<Result<OcrResult>>
  preprocessPdf(bytes: Uint8Array, opts: PreprocessOptions): Promise<Result<Uint8Array>>
  redactPdf(
    bytes: Uint8Array,
    pageIndex: number,
    boxes: [number, number, number, number][],
    color?: string
  ): Promise<Result<Uint8Array>>
  applySecurity(bytes: Uint8Array, opts: SecurityOptions): Promise<Result<Uint8Array>>
  compressPdf(
    bytes: Uint8Array,
    level: 'low' | 'medium' | 'high'
  ): Promise<Result<CompressResult>>
  readMetadata(bytes: Uint8Array): Promise<Result<PdfMetadata>>
  writeMetadata(bytes: Uint8Array, meta: Partial<PdfMetadata>): Promise<Result<Uint8Array>>
  exportText(
    bytes: Uint8Array,
    fmt: 'txt' | 'md' | 'html',
    suggestedName: string
  ): Promise<Result<{ path: string } | null>>
  getLibreOfficeStatus(): Promise<LibreOfficeStatus>
  installLibreOffice(): Promise<{ ok: boolean; message: string; status: LibreOfficeStatus }>
  convertOfficeToPdf(extensions?: string[]): Promise<Result<OpenedFile | null>>
  convertPdfToDocx(bytes: Uint8Array, suggestedName: string): Promise<Result<{ path: string } | null>>
  convertPdfToPdfA(bytes: Uint8Array, suggestedName: string): Promise<Result<{ path: string } | null>>
  // Hub 扩展
  repairPdf(bytes: Uint8Array): Promise<Result<RepairResult>>
  cropPdf(bytes: Uint8Array, opts: CropOptions): Promise<Result<Uint8Array>>
  comparePdfs(bytesA: Uint8Array, bytesB: Uint8Array): Promise<Result<CompareResult>>
  convertPdfToXlsx(bytes: Uint8Array, suggestedName: string): Promise<Result<{ path: string; tablesFound: number } | null>>
  convertPdfToPptx(bytes: Uint8Array, suggestedName: string, dpi?: number): Promise<Result<{ path: string } | null>>
  summarizePdf(bytes: Uint8Array, maxSentences?: number, maxKeywords?: number): Promise<Result<SummarizeResult>>
  listFormFields(bytes: Uint8Array): Promise<Result<FormField[]>>
  fillFormFields(bytes: Uint8Array, values: Record<string, string | boolean>): Promise<Result<{ bytes: Uint8Array; updated: number }>>
  extractFlowIr(bytes: Uint8Array): Promise<Result<FlowIr>>
  renderFlowPdf(ir: FlowIr, sourceBytes?: Uint8Array, keepVerticalMargin?: boolean): Promise<Result<FlowRenderResult>>
  saveTextFile(content: string, suggestedName: string, ext: 'md' | 'txt' | 'html'): Promise<Result<{ path: string } | null>>
  // 默认打开关联与自动更新
  consumePendingOpenFiles(): Promise<string[]>
  onExternalOpenFiles(listener: (paths: string[]) => void): () => void
  checkForUpdates(): Promise<UpdateStatus>
  downloadUpdate(): Promise<void>
  installUpdate(): Promise<void>
  onUpdateStatusChange(listener: (status: UpdateStatus) => void): () => void

  /** 从拖拽的 File 对象获取磁盘路径 */
  getPathForFile(file: File): string
  openPdfDialog(): Promise<Result<OpenedFile[]>>
  readPdf(path: string): Promise<Result<OpenedFile>>
  /** 直接保存到原路径（原子写入，类似 Word 的 Ctrl+S，不退出） */
  saveFile(path: string, bytes: Uint8Array): Promise<Result<boolean>>
  /** 另存为（副本导出）。用户取消返回 data=null */
  saveAs(bytes: Uint8Array, suggestedName: string): Promise<Result<{ path: string } | null>>
  /** 枚举系统已安装的打印机列表 */
  listPrinters(): Promise<Result<{ name: string; displayName: string; isDefault: boolean }[]>>
  /** 调用打印预览或带双面/份数/色彩参数的静默打印 */
  printPdf(
    bytes: Uint8Array,
    suggestedName?: string,
    opts?: {
      deviceName?: string
      copies?: number
      color?: boolean
      duplexMode?: 'simplex' | 'longEdge' | 'shortEdge'
      landscape?: boolean
    }
  ): Promise<Result<boolean>>
  /** 枚举 Windows 个人证书存储区中的电子证书（含西班牙 FNMT/ACCV/DNIe） */
  listCertificates(): Promise<Result<{ subject: string; issuer: string; notAfter: string; thumbprint: string; hasPrivateKey: boolean; isSpanishCa: boolean }[]>>
  /** 检测并启动西班牙官方 AutoFirma 执行具备法律效力的 PAdES 密码学签名 */
  openAutoFirma(bytes: Uint8Array, fileName?: string): Promise<Result<{ launched: boolean; downloadUrl?: string }>>
  /** 检测本机是否安装西班牙官方 AutoFirma（Win/Mac 双端统一） */
  getAutoFirmaStatus(): Promise<Result<{ installed: boolean; cliPath?: string; downloadUrl: string }>>
  /** 选择任意本地文件用于电子证书签名（PDF / Word / XML / ZIP / 图片等） */
  pickAnyFileForSign(): Promise<Result<{ path: string; name: string; size: number; isPdf: boolean; isXml: boolean } | null>>
  /** 通过官方 AutoFirma CLI 执行签名并自动回传结果（PDF→PAdES / XML→XAdES / 其他→CAdES） */
  signWithAutoFirma(opts: {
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
  }): Promise<Result<{
    signedBytes?: Uint8Array
    savedPath?: string
    format: 'pades' | 'xades' | 'cades'
    outputName: string
  }>>
  /** 选择本地 .p12 / .pfx 数字证书文件 */
  pickP12Cert(): Promise<Result<{ path: string; name: string } | null>>
  /** 内置 pyHanko 直接执行标准 PAdES 密码学签名（无需 AutoFirma） */
  signPades(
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
  ): Promise<Result<Uint8Array>>
  /** 静默保存未保存草稿（防抖自动恢复，无退出弹窗） */
  saveDraft(meta: { key: string; name: string; path: string | null }, bytes: Uint8Array): Promise<Result<boolean>>
  /** 读取上次未保存的草稿列表 */
  loadDrafts(): Promise<Result<{ key: string; name: string; path: string | null; savedAt: number; bytes: Uint8Array }[]>>
  /** 保存后清除对应草稿 */
  clearDraft(key: string): Promise<void>
  /** 覆盖原文件：主进程弹出二次确认；用户拒绝返回 data=false */
  overwrite(path: string, bytes: Uint8Array): Promise<Result<boolean>>
  recentList(): Promise<string[]>
  recentClear(): Promise<void>

  applyOp(bytes: Uint8Array, op: PageOp): Promise<Result<Uint8Array>>
  /** 拆分并写入用户选择的文件夹；取消返回 null */
  splitPdf(
    bytes: Uint8Array,
    spec: SplitSpec,
    baseName: string
  ): Promise<Result<{ dir: string; files: string[] } | null>>

  pickImages(): Promise<Result<RawImageFile[]>>
  imagesToPdf(images: ImageInput[]): Promise<Result<Uint8Array>>
  exportImages(payload: {
    baseName: string
    format: ExportImageFormat
    files: { name: string; bytes: Uint8Array }[]
  }): Promise<Result<{ dir: string; count: number } | null>>
}

/** 顶层工作模式 */
export const WORK_MODES = ['编辑', '页面', '转换', 'OCR与脱敏', '安全与导出'] as const
export type WorkMode = (typeof WORK_MODES)[number]
