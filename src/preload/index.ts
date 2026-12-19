import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannels, type PdfWorkstationApi } from '@shared/ipc'

const api: PdfWorkstationApi = {
  ping: () => ipcRenderer.invoke(IpcChannels.appPing),
  getVersion: () => ipcRenderer.invoke(IpcChannels.appVersion),
  getSidecarStatus: () => ipcRenderer.invoke(IpcChannels.sidecarStatus)
}

contextBridge.exposeInMainWorld('api', api)
