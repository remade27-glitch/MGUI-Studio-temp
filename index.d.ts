import type { ElectronAPI } from '@electron-toolkit/preload'
import type { MguiElectronApi } from '../renderer/src/types/gui'

declare global {
  interface Window {
    electron: ElectronAPI
    mgui: MguiElectronApi
  }
}

export {}
