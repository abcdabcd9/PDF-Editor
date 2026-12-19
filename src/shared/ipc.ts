/** 渲染层 ⇄ 主进程 IPC 契约 */

export const IpcChannels = {
  appPing: 'app:ping',
  appVersion: 'app:version',
  sidecarStatus: 'sidecar:status',
  sidecarStatusChanged: 'sidecar:statusChanged',
  sidecarRestart: 'sidecar:restart',
  sidecarParseText: 'sidecar:parseText',
  // P1
  fileOpenDialog: 'file:openDialog',
  fileRead: 'file:read',
  fileSaveAs: 'file:saveAs',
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
  pid?: number
  port?: number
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

export interface PdfWorkstationApi {
  ping(): Promise<'pong'>
  getVersion(): Promise<string>
  getSidecarStatus(): Promise<SidecarStatus>
  restartSidecar(): Promise<SidecarStatus>
  onSidecarStatusChange(listener: (status: SidecarStatus) => void): () => void
  parsePageText(bytes: Uint8Array, pageIndex: number): Promise<Result<ParseTextResult>>

  /** 从拖拽的 File 对象获取磁盘路径 */
  getPathForFile(file: File): string
  openPdfDialog(): Promise<Result<OpenedFile[]>>
  readPdf(path: string): Promise<Result<OpenedFile>>
  /** 另存为（副本导出）。用户取消返回 data=null */
  saveAs(bytes: Uint8Array, suggestedName: string): Promise<Result<{ path: string } | null>>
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
