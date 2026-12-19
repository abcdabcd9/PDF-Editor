import type { PdfWorkstationApi } from '@shared/ipc'

declare global {
  interface Window {
    api: PdfWorkstationApi
  }
}

export {}
