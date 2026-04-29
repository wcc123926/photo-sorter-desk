import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron'

export interface ImageInfo {
  path: string
  name: string
  size: number
  exifDate: string | null
  modifiedDate: string | null
  hash: string | null
  error?: string
}

export interface ProcessRecord {
  originalPath: string
  name: string
  timestamp: string
  status: 'completed' | 'failed' | 'skipped'
  targetPath?: string
  targetDir?: string
  error?: string
  reason?: string
}

export interface ProcessResult {
  pending: number
  completed: number
  failed: number
  skipped: number
  records: ProcessRecord[]
}

interface ElectronAPI {
  selectDirectory: () => Promise<string | null>
  scanImages: (dirPath: string) => Promise<{ success: boolean; images: ImageInfo[]; error?: string }>
  createTestFolder: (targetDir: string) => Promise<{ success: boolean; path?: string; error?: string }>
  copyImages: (params: {
    images: ImageInfo[]
    outputDir: string
    dateField: 'exif' | 'modified'
  }) => Promise<ProcessResult>
  loadRecords: () => Promise<{ success: boolean; records: ProcessRecord[]; error?: string }>
  clearRecords: () => Promise<{ success: boolean; error?: string }>
  openDirectory: (dirPath: string) => Promise<{ success: boolean; error?: string }>
  onScanProgress: (callback: (event: IpcRendererEvent, data: { file: string; total: number }) => void) => void
  onReadProgress: (callback: (event: IpcRendererEvent, data: { current: number; total: number }) => void) => void
  removeScanProgressListener: () => void
  removeReadProgressListener: () => void
}

const electronAPI: ElectronAPI = {
  selectDirectory: () => ipcRenderer.invoke('select-directory'),
  scanImages: (dirPath: string) => ipcRenderer.invoke('scan-images', dirPath),
  createTestFolder: (targetDir: string) => ipcRenderer.invoke('create-test-folder', targetDir),
  copyImages: (params) => ipcRenderer.invoke('copy-images', params),
  loadRecords: () => ipcRenderer.invoke('load-records'),
  clearRecords: () => ipcRenderer.invoke('clear-records'),
  openDirectory: (dirPath: string) => ipcRenderer.invoke('open-directory', dirPath),
  onScanProgress: (callback) => ipcRenderer.on('scan-progress', callback),
  onReadProgress: (callback) => ipcRenderer.on('read-progress', callback),
  removeScanProgressListener: () => ipcRenderer.removeAllListeners('scan-progress'),
  removeReadProgressListener: () => ipcRenderer.removeAllListeners('read-progress'),
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)
