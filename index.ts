import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

const mguiAPI = {
  saveJson: (request: { suggestedName: string; content: string }) =>
    ipcRenderer.invoke('mgui:save-json', request),
  openJson: () => ipcRenderer.invoke('mgui:open-json'),
  loadItemCatalogue: () => ipcRenderer.invoke('mgui:load-item-catalogue'),
  getItemTextures: (materials: string[], revision: number) =>
    ipcRenderer.invoke('mgui:get-item-textures', { materials, revision }),
  getGuiTextures: (revision: number) =>
    ipcRenderer.invoke('mgui:get-gui-textures', { revision })
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('mgui', mguiAPI)
  } catch (error) {
    console.error('Failed to expose preload APIs:', error)
  }
} else {
  // @ts-ignore Electron preload fallback for non-isolated contexts.
  window.electron = electronAPI
  // @ts-ignore Electron preload fallback for non-isolated contexts.
  window.mgui = mguiAPI
}
