import { contextBridge, ipcRenderer, webUtils } from 'electron'
import {
  IpcChannels as C,
  type PdfWorkstationApi,
  type SidecarStatus,
  type UpdateStatus
} from '../shared/ipc'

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
  installLibreOffice: () => ipcRenderer.invoke(C.convertInstallLibreOffice),
  convertOfficeToPdf: (extensions) => ipcRenderer.invoke(C.convertToPdf, extensions),
  convertPdfToDocx: (bytes, suggestedName) =>
    ipcRenderer.invoke(C.convertFromPdf, bytes, suggestedName),
  convertPdfToPdfA: (bytes, suggestedName) =>
    ipcRenderer.invoke(C.convertToPdfA, bytes, suggestedName),
  repairPdf: (bytes) => ipcRenderer.invoke(C.sidecarRepair, bytes),
  cropPdf: (bytes, opts) => ipcRenderer.invoke(C.sidecarCrop, bytes, opts),
  comparePdfs: (bytesA, bytesB) => ipcRenderer.invoke(C.sidecarCompare, bytesA, bytesB),
  convertPdfToXlsx: (bytes, suggestedName) =>
    ipcRenderer.invoke(C.sidecarToXlsx, bytes, suggestedName),
  convertPdfToPptx: (bytes, suggestedName, dpi) =>
    ipcRenderer.invoke(C.sidecarToPptx, bytes, suggestedName, dpi),
  summarizePdf: (bytes, maxSentences, maxKeywords) =>
    ipcRenderer.invoke(C.sidecarSummarize, bytes, maxSentences, maxKeywords),
  listFormFields: (bytes) => ipcRenderer.invoke(C.sidecarFormsList, bytes),
  fillFormFields: (bytes, values) => ipcRenderer.invoke(C.sidecarFormsFill, bytes, values),
  extractFlowIr: (bytes) => ipcRenderer.invoke(C.sidecarFlowExtract, bytes),
  renderFlowPdf: (ir, sourceBytes, keepVerticalMargin) =>
    ipcRenderer.invoke(C.sidecarFlowRender, ir, sourceBytes, keepVerticalMargin),
  saveTextFile: (content, suggestedName, ext) =>
    ipcRenderer.invoke(C.fileSaveText, content, suggestedName, ext),
  consumePendingOpenFiles: () => ipcRenderer.invoke(C.fileConsumePendingOpen),
  onExternalOpenFiles: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, paths: string[]): void => listener(paths)
    ipcRenderer.on(C.fileOpenExternal, handler)
    return () => {
      ipcRenderer.removeListener(C.fileOpenExternal, handler)
    }
  },
  checkForUpdates: () => ipcRenderer.invoke(C.updaterCheck),
  downloadUpdate: () => ipcRenderer.invoke(C.updaterDownload),
  installUpdate: () => ipcRenderer.invoke(C.updaterInstall),
  onUpdateStatusChange: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, status: UpdateStatus): void => listener(status)
    ipcRenderer.on(C.updaterStatusChanged, handler)
    return () => {
      ipcRenderer.removeListener(C.updaterStatusChanged, handler)
    }
  },

  getPathForFile: (file) => webUtils.getPathForFile(file),
  openPdfDialog: () => ipcRenderer.invoke(C.fileOpenDialog),
  readPdf: (path) => ipcRenderer.invoke(C.fileRead, path),
  saveFile: (path, bytes) => ipcRenderer.invoke(C.fileSave, path, bytes),
  saveAs: (bytes, name) => ipcRenderer.invoke(C.fileSaveAs, bytes, name),
  listPrinters: () => ipcRenderer.invoke(C.printerList),
  printPdf: (bytes, name, opts) => ipcRenderer.invoke(C.filePrint, bytes, name, opts),
  listCertificates: () => ipcRenderer.invoke(C.certList),
  openAutoFirma: (bytes, name) => ipcRenderer.invoke(C.certOpenAutoFirma, bytes, name),
  getAutoFirmaStatus: () => ipcRenderer.invoke(C.certAutoFirmaStatus),
  pickAnyFileForSign: () => ipcRenderer.invoke(C.certPickAnyFile),
  signWithAutoFirma: (opts) => ipcRenderer.invoke(C.certSignWithAutoFirma, opts),
  pickP12Cert: () => ipcRenderer.invoke(C.certPickP12),
  signPades: (bytes, opts) => ipcRenderer.invoke(C.certSignPades, bytes, opts),
  saveDraft: (meta, bytes) => ipcRenderer.invoke(C.draftSave, meta, bytes),
  loadDrafts: () => ipcRenderer.invoke(C.draftLoad),
  clearDraft: (key) => ipcRenderer.invoke(C.draftClear, key),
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
