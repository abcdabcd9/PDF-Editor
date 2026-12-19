/** 渲染层 ⇄ 主进程 IPC 契约（P0 仅类型与通道名，不含业务实现） */

export const IpcChannels = {
  appPing: 'app:ping',
  appVersion: 'app:version',
  sidecarStatus: 'sidecar:status'
} as const

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels]

export type SidecarState = 'not_installed' | 'stopped' | 'starting' | 'running' | 'error'

export interface SidecarStatus {
  state: SidecarState
  message?: string
}

/** 通道 → 请求/响应类型映射 */
export interface IpcContract {
  [IpcChannels.appPing]: { req: void; res: 'pong' }
  [IpcChannels.appVersion]: { req: void; res: string }
  [IpcChannels.sidecarStatus]: { req: void; res: SidecarStatus }
}

/** 通过 preload 暴露给渲染层的 API */
export interface PdfWorkstationApi {
  ping(): Promise<'pong'>
  getVersion(): Promise<string>
  getSidecarStatus(): Promise<SidecarStatus>
}

/** 顶层工作模式 */
export const WORK_MODES = ['编辑', '页面', '转换', 'OCR与脱敏', '安全与导出'] as const
export type WorkMode = (typeof WORK_MODES)[number]
