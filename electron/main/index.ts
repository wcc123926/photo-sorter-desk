import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'

process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true'

let mainWindow: BrowserWindow | null = null

const userDataPath = app.getPath('userData')
const recordsPath = path.join(userDataPath, 'process-records.json')

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
    icon: path.join(__dirname, '../../public/icon.png'),
    title: '图片整理工具',
  })

  mainWindow.setMenuBarVisibility(false)

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp']

function isImageFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  return imageExtensions.includes(ext)
}

async function scanDirectory(
  dirPath: string,
  onProgress: (file: string, total: number) => void
): Promise<string[]> {
  const images: string[] = []
  
  async function scan(currentPath: string) {
    const items = await fs.promises.readdir(currentPath, { withFileTypes: true })
    
    for (const item of items) {
      const fullPath = path.join(currentPath, item.name)
      
      if (item.isDirectory()) {
        await scan(fullPath)
      } else if (item.isFile() && isImageFile(item.name)) {
        images.push(fullPath)
        onProgress(fullPath, images.length)
      }
    }
  }
  
  await scan(dirPath)
  return images
}

async function getFileHash(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5')
    const stream = fs.createReadStream(filePath)
    stream.on('data', (data) => hash.update(data))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

async function getFileModifiedDate(filePath: string): Promise<Date> {
  const stats = await fs.promises.stat(filePath)
  return stats.mtime
}

async function getExifDate(filePath: string): Promise<Date | null> {
  try {
    const ExifReader = await import('exifreader')
    const buffer = await fs.promises.readFile(filePath)
    const tags = ExifReader.load(buffer)
    
    if (tags.DateTimeOriginal) {
      return new Date(tags.DateTimeOriginal.description)
    }
    if (tags.DateTime) {
      return new Date(tags.DateTime.description)
    }
    if (tags.DateTimeDigitized) {
      return new Date(tags.DateTimeDigitized.description)
    }
    
    return null
  } catch {
    return null
  }
}

function ensureDir(dirPath: string) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true })
  }
}

async function copyFile(src: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const readStream = fs.createReadStream(src)
    const writeStream = fs.createWriteStream(dest)
    
    readStream.on('error', reject)
    writeStream.on('error', reject)
    writeStream.on('finish', resolve)
    
    readStream.pipe(writeStream)
  })
}

ipcMain.handle('select-directory', async () => {
  if (!mainWindow) return null
  
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: '选择图片文件夹',
  })
  
  if (result.canceled || result.filePaths.length === 0) {
    return null
  }
  
  return result.filePaths[0]
})

ipcMain.handle('scan-images', async (_, dirPath: string) => {
  const webContents = mainWindow?.webContents
  
  try {
    const images = await scanDirectory(dirPath, (file, total) => {
      if (webContents) {
        webContents.send('scan-progress', { file, total })
      }
    })
    
    const imageDetails = []
    
    for (let i = 0; i < images.length; i++) {
      const imagePath = images[i]
      
      try {
        const exifDate = await getExifDate(imagePath)
        const modifiedDate = await getFileModifiedDate(imagePath)
        const hash = await getFileHash(imagePath)
        const stats = await fs.promises.stat(imagePath)
        
        imageDetails.push({
          path: imagePath,
          name: path.basename(imagePath),
          size: stats.size,
          exifDate: exifDate ? exifDate.toISOString() : null,
          modifiedDate: modifiedDate.toISOString(),
          hash,
        })
      } catch (error) {
        imageDetails.push({
          path: imagePath,
          name: path.basename(imagePath),
          size: 0,
          exifDate: null,
          modifiedDate: null,
          hash: null,
          error: error instanceof Error ? error.message : '读取失败',
        })
      }
      
      if (webContents && i % 10 === 0) {
        webContents.send('read-progress', { current: i + 1, total: images.length })
      }
    }
    
    return { success: true, images: imageDetails }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : '扫描失败',
    }
  }
})

ipcMain.handle('create-test-folder', async (_, targetDir: string) => {
  const testDir = path.join(targetDir, 'test-photos')
  
  try {
    ensureDir(testDir)
    
    const months = ['01', '03', '06', '08', '11', '12']
    
    for (let i = 0; i < 10; i++) {
      const month = months[i % months.length]
      const monthDir = path.join(testDir, `2024-${month}`)
      ensureDir(monthDir)
      
      for (let j = 0; j < 3; j++) {
        const fileName = `photo_${i}_${j}.jpg`
        const filePath = path.join(monthDir, fileName)
        
        const imageHeader = Buffer.from([
          0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
          0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
          0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
        ])
        
        await fs.promises.writeFile(filePath, imageHeader)
        
        const date = new Date(2024, parseInt(month) - 1, 15, 12, 0, 0)
        await fs.promises.utimes(filePath, date, date)
      }
    }
    
    const dupDir = path.join(testDir, 'duplicates')
    ensureDir(dupDir)
    const dupContent = Buffer.from([0xff, 0xd8, 0xff, 0xe0])
    await fs.promises.writeFile(path.join(dupDir, 'dup1.jpg'), dupContent)
    await fs.promises.writeFile(path.join(dupDir, 'dup2.jpg'), dupContent)
    await fs.promises.writeFile(path.join(dupDir, 'dup3.jpg'), dupContent)
    
    const nonPicDir = path.join(testDir, 'non-images')
    ensureDir(nonPicDir)
    await fs.promises.writeFile(path.join(nonPicDir, 'document.txt'), '这是一个文本文件')
    await fs.promises.writeFile(path.join(nonPicDir, 'data.json'), '{"name": "test"}')
    
    const emptyDir = path.join(testDir, 'empty-folder')
    ensureDir(emptyDir)
    
    const corruptDir = path.join(testDir, 'corrupted')
    ensureDir(corruptDir)
    await fs.promises.writeFile(path.join(corruptDir, 'corrupted.jpg'), Buffer.from([0x00, 0x00, 0x00, 0x00]))
    await fs.promises.writeFile(path.join(corruptDir, 'invalid.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x00]))
    
    return { success: true, path: testDir }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : '创建测试文件夹失败',
    }
  }
})

ipcMain.handle('copy-images', async (_, { images, outputDir, dateField }) => {
  const results = {
    pending: 0,
    completed: 0,
    failed: 0,
    skipped: 0,
    records: [] as any[],
  }
  
  const existingHashes = new Set<string>()
  const existingPaths = new Set<string>()
  
  try {
    const monthDirs = await fs.promises.readdir(outputDir, { withFileTypes: true })
    
    for (const monthDir of monthDirs) {
      if (monthDir.isDirectory() && /^\d{4}-\d{2}$/.test(monthDir.name)) {
        const monthPath = path.join(outputDir, monthDir.name)
        const files = await fs.promises.readdir(monthPath, { withFileTypes: true })
        
        for (const file of files) {
          if (file.isFile() && isImageFile(file.name)) {
            const filePath = path.join(monthPath, file.name)
            try {
              const hash = await getFileHash(filePath)
              existingHashes.add(hash)
              existingPaths.add(filePath)
            } catch {
              // 忽略无法读取的文件
            }
          }
        }
      }
    }
  } catch {
    // 输出目录不存在，继续处理
  }
  
  for (const image of images) {
    const record: any = {
      originalPath: image.path,
      name: image.name,
      timestamp: new Date().toISOString(),
    }
    
    if (image.error) {
      results.failed++
      record.status = 'failed'
      record.error = `源文件读取失败: ${image.error}`
      results.records.push(record)
      continue
    }
    
    try {
      let date: Date
      if (dateField === 'exif' && image.exifDate) {
        date = new Date(image.exifDate)
      } else if (image.modifiedDate) {
        date = new Date(image.modifiedDate)
      } else {
        date = new Date()
      }
      
      const yearMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      const targetMonthDir = path.join(outputDir, yearMonth)
      ensureDir(targetMonthDir)
      
      let targetFileName = image.name
      let targetPath = path.join(targetMonthDir, targetFileName)
      let counter = 1
      
      while (existingPaths.has(targetPath)) {
        const ext = path.extname(image.name)
        const baseName = path.basename(image.name, ext)
        targetFileName = `${baseName}_${counter}${ext}`
        targetPath = path.join(targetMonthDir, targetFileName)
        counter++
      }
      
      if (image.hash && existingHashes.has(image.hash)) {
        results.skipped++
        record.status = 'skipped'
        record.reason = '重复文件'
        record.targetDir = targetMonthDir
        results.records.push(record)
        continue
      }
      
      await copyFile(image.path, targetPath)
      
      const srcStats = await fs.promises.stat(image.path)
      const destStats = await fs.promises.stat(targetPath)
      
      if (srcStats.size !== destStats.size) {
        results.failed++
        record.status = 'failed'
        record.error = '文件大小不匹配，复制可能失败'
        results.records.push(record)
        continue
      }
      
      results.completed++
      record.status = 'completed'
      record.targetPath = targetPath
      record.targetDir = targetMonthDir
      results.records.push(record)
      
      if (image.hash) {
        existingHashes.add(image.hash)
      }
      existingPaths.add(targetPath)
      
    } catch (error) {
      results.failed++
      record.status = 'failed'
      record.error = error instanceof Error ? error.message : '复制失败'
      results.records.push(record)
    }
  }
  
  results.pending = 0
  
  try {
    let allRecords: any[] = []
    if (fs.existsSync(recordsPath)) {
      const content = await fs.promises.readFile(recordsPath, 'utf-8')
      allRecords = JSON.parse(content)
    }
    
    allRecords = [...results.records, ...allRecords].slice(0, 500)
    
    await fs.promises.writeFile(recordsPath, JSON.stringify(allRecords, null, 2))
  } catch (error) {
    console.error('保存记录失败:', error)
  }
  
  return results
})

ipcMain.handle('load-records', async () => {
  try {
    if (!fs.existsSync(recordsPath)) {
      return { success: true, records: [] }
    }
    
    const content = await fs.promises.readFile(recordsPath, 'utf-8')
    const records = JSON.parse(content)
    
    return { success: true, records }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : '加载记录失败',
      records: [],
    }
  }
})

ipcMain.handle('open-directory', async (_, dirPath: string) => {
  try {
    await shell.openPath(dirPath)
    return { success: true }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : '打开目录失败',
    }
  }
})

ipcMain.handle('clear-records', async () => {
  try {
    if (fs.existsSync(recordsPath)) {
      await fs.promises.unlink(recordsPath)
    }
    return { success: true }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : '清除记录失败',
    }
  }
})
