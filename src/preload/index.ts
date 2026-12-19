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
  listSystemFonts: () => ipcRenderer.invoke(C.sidecarFonts),
  listDocumentFonts: (bytes) => ipcRenderer.invoke(C.sidecarDocFonts, bytes),
  searchText: (bytes, query) => ipcRenderer.invoke(C.sidecarSearch, bytes, query),
  editText: (bytes, payload) => ipcRenderer.invoke(C.sidecarEditText, bytes, payload),
  addElement: (bytes, payload, image) =>
    ipcRenderer.invoke(C.sidecarAddElement, bytes, payload, image),
  runOcr: (bytes, pages, dpi) => ipcRenderer.invoke(C.sidecarOcr, bytes, pages, dpi),
  preprocessPdf: (bytes, opts) => ipcRenderer.invoke(C.sidecarPreprocess, bytes, opts),
  redactPdf: (bytes, pageIndex, boxes, color) =>
    ipcRenderer.invoke(C.sidecarRedact, bytes, pageIndex, boxes, color),
  applySecurity: (bytes, opts) => ipcRenderer.invoke(C.sidecarSecurity, bytes, opts),
  compressPdf: (bytes, level) => ipcRenderer.invoke(C.sidecarCompress, bytes, level),
  readMetadata: (bytes) => ipcRenderer.invoke(C.sidecarMetaRead, bytes),
  writeMetadata: (bytes, meta) => ipcRenderer.invoke(C.sidecarMetaWrite, bytes, meta),
  exportText: (bytes, fmt, suggestedName) =>
    ipcRenderer.invoke(C.sidecarExportText, bytes, fmt, suggestedName),
  getLibreOfficeStatus: () => ipcRenderer.invoke(C.convertStatus),
  convertOfficeToPdf: () => ipcRenderer.invoke(C.convertToPdf),
  convertPdfToDocx: (bytes, suggestedName) =>
    ipcRenderer.invoke(C.convertFromPdf, bytes, suggestedName),

  getPathForFile: (file) => webUtils.getPathForFile(file),
  openPdfDialog: () => ipcRenderer.invoke(C.fileOpenDialog),
  readPdf: (path) => ipcRenderer.invoke(C.fileRead, path),
  saveFile: (path, bytes) => ipcRenderer.invoke(C.fileSave, path, bytes),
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
