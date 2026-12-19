import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IpcChannels as C, type PdfWorkstationApi, type SidecarStatus } from '../shared/ipc'

const api: PdfWorkstationApi = {
  ping: () => ipcRenderer.invoke(C.appPing),
  getVersion: () => ipcRenderer.invoke(C.appVersion),
  getSidecarStatus: () => ipcRenderer.invoke(C.sidecarStatus),
  restartSidecar: () => ipcRenderer.invoke(C.sidecarRestart),
  onSidecarStatusChange: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, status: SidecarStatus): void => listener(status)
    ipcRenderer.on(C.sidecarStatusChanged, handler)
    return () => {
      ipcRenderer.removeListener(C.sidecarStatusChanged, handler)
    }
  },
  parsePageText: (bytes, pageIndex) => ipcRenderer.invoke(C.sidecarParseText, bytes, pageIndex),

  getPathForFile: (file) => webUtils.getPathForFile(file),
  openPdfDialog: () => ipcRenderer.invoke(C.fileOpenDialog),
  readPdf: (path) => ipcRenderer.invoke(C.fileRead, path),
  saveAs: (bytes, name) => ipcRenderer.invoke(C.fileSaveAs, bytes, name),
  overwrite: (path, bytes) => ipcRenderer.invoke(C.fileOverwrite, path, bytes),
  recentList: () => ipcRenderer.invoke(C.recentList),
  recentClear: () => ipcRenderer.invoke(C.recentClear),

  applyOp: (bytes, op) => ipcRenderer.invoke(C.pdfApplyOp, bytes, op),
  splitPdf: (bytes, spec, baseName) => ipcRenderer.invoke(C.pdfSplit, bytes, spec, baseName),

  pickImages: () => ipcRenderer.invoke(C.imagePick),
  imagesToPdf: (images) => ipcRenderer.invoke(C.imagesToPdf, images),
  exportImages: (payload) => ipcRenderer.invoke(C.imagesExport, payload)
}

contextBridge.exposeInMainWorld('api', api)
