import { ImageInfo, ProcessRecord, ProcessResult, ElectronAPI } from '../../electron/preload'

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}

export { ImageInfo, ProcessRecord, ProcessResult }
