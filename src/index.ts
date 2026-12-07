import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { join, basename, extname } from 'path'
import { existsSync } from 'fs'
import { readFile, writeFile, stat } from 'fs/promises'
import { MinecraftItemAssetIndex } from './minecraft-item-assets'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'

const MAX_PROJECT_BYTES = 16 * 1024 * 1024
const MAX_CLIENT_JAR_BYTES = 512 * 1024 * 1024
const MAX_TEXTURE_REQUEST = 48
let minecraftItemAssetIndex: MinecraftItemAssetIndex | null = null
let minecraftItemAssetRevision = 0

function getMinecraftVersionsDirectory(): string {
  if (process.platform === 'win32') return join(app.getPath('appData'), '.minecraft', 'versions')
  if (process.platform === 'darwin') return join(app.getPath('appData'), 'minecraft', 'versions')
  return join(app.getPath('home'), '.minecraft', 'versions')
}

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1050,
    minHeight: 700,
    show: false,
    fullscreen: false,
    frame: true,
    resizable: true,
    minimizable: true,
    maximizable: true,
    closable: true,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.maximize()
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.mgui.studio')
  app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

  ipcMain.handle('mgui:save-json', async (event, payload: unknown) => {
    try {
      if (!payload || typeof payload !== 'object') throw new Error('저장 요청 데이터가 올바르지 않습니다.')
      const request = payload as { suggestedName?: unknown; content?: unknown }
      if (typeof request.content !== 'string') throw new Error('JSON 내용이 문자열이 아닙니다.')
      const buffer = Buffer.from(request.content, 'utf8')
      if (buffer.byteLength > MAX_PROJECT_BYTES) throw new Error('프로젝트 JSON은 최대 16MB까지 저장할 수 있습니다.')

      const suggestedName = typeof request.suggestedName === 'string'
        ? request.suggestedName.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120)
        : 'mgui-server-project.json'
      const parent = BrowserWindow.fromWebContents(event.sender)
      const options = {
        title: '서버 GUI 프로젝트 저장',
        defaultPath: join(app.getPath('documents'), suggestedName.endsWith('.json') ? suggestedName : `${suggestedName}.json`),
        filters: [{ name: 'MGUI Server JSON', extensions: ['json'] }]
      }
      const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { canceled: true }
      const targetPath = result.filePath.toLowerCase().endsWith('.json') ? result.filePath : `${result.filePath}.json`
      await writeFile(targetPath, buffer)
      return { canceled: false, filePath: targetPath }
    } catch (error) {
      return { canceled: false, error: error instanceof Error ? error.message : 'JSON 저장 중 오류가 발생했습니다.' }
    }
  })

  ipcMain.handle('mgui:open-json', async (event) => {
    try {
      const parent = BrowserWindow.fromWebContents(event.sender)
      const options = { title: '서버 GUI 프로젝트 열기', properties: ['openFile'] as Array<'openFile'>, filters: [{ name: 'MGUI Server JSON', extensions: ['json'] }] }
      const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
      if (result.canceled || result.filePaths.length === 0) return { canceled: true }
      const filePath = result.filePaths[0]
      const fileInfo = await stat(filePath)
      if (!fileInfo.isFile()) throw new Error('선택한 경로가 파일이 아닙니다.')
      if (fileInfo.size <= 0) throw new Error('선택한 JSON 파일이 비어 있습니다.')
      if (fileInfo.size > MAX_PROJECT_BYTES) throw new Error('프로젝트 JSON은 최대 16MB까지 불러올 수 있습니다.')
      const content = await readFile(filePath, 'utf8')
      return { canceled: false, fileName: basename(filePath), content }
    } catch (error) {
      return { canceled: false, error: error instanceof Error ? error.message : 'JSON 불러오기 중 오류가 발생했습니다.' }
    }
  })

  ipcMain.handle('mgui:load-item-catalogue', async (event) => {
    try {
      const parent = BrowserWindow.fromWebContents(event.sender)
      const defaultPath = existsSync(getMinecraftVersionsDirectory()) ? getMinecraftVersionsDirectory() : app.getPath('home')
      const dialogOptions = {
        title: 'Minecraft 버전 client.jar 선택 (전체 아이템 목록과 실제 리소스 읽기)',
        defaultPath,
        properties: ['openFile'] as Array<'openFile'>,
        filters: [{ name: 'Minecraft Client JAR', extensions: ['jar'] }]
      }
      const picked = parent ? await dialog.showOpenDialog(parent, dialogOptions) : await dialog.showOpenDialog(dialogOptions)
      if (picked.canceled || picked.filePaths.length === 0) return { canceled: true }

      const jarPath = picked.filePaths[0]
      if (extname(jarPath).toLowerCase() !== '.jar') throw new Error('Minecraft 버전 client.jar 파일을 선택해 주세요.')
      const fileInfo = await stat(jarPath)
      if (!fileInfo.isFile() || fileInfo.size <= 0) throw new Error('선택한 JAR 파일이 비어 있거나 올바르지 않습니다.')
      if (fileInfo.size > MAX_CLIENT_JAR_BYTES) throw new Error('JAR 파일은 최대 512MB까지 지원합니다.')

      const jarBuffer = await readFile(jarPath)
      const version = basename(jarPath, '.jar')
      const index = new MinecraftItemAssetIndex(jarBuffer, version)
      const catalogue = index.getCatalogue()
      if (catalogue.length === 0) throw new Error('이 JAR에서 Minecraft 아이템 목록을 찾지 못했습니다. 실제 client.jar인지 확인해 주세요.')

      // Keep one selected version's resource index in the main process. Renderer requests
      // small batches of visible icons; the full JAR never crosses IPC as one huge payload.
      minecraftItemAssetIndex = index
      minecraftItemAssetRevision += 1
      return { canceled: false, version, revision: minecraftItemAssetRevision, catalogue }
    } catch (error) {
      console.error('Minecraft item catalogue loading failed:', error)
      return { canceled: false, error: error instanceof Error ? error.message : 'Minecraft 아이템 목록을 불러오지 못했습니다.' }
    }
  })

  ipcMain.handle('mgui:get-gui-textures', async (_event, payload: unknown) => {
    try {
      const request = payload && typeof payload === 'object' ? payload as { revision?: unknown } : null
      if (!minecraftItemAssetIndex) throw new Error('먼저 Minecraft 버전 client.jar를 불러와 주세요.')
      if (!Number.isInteger(request?.revision) || request?.revision !== minecraftItemAssetRevision) return { stale: true }
      return { textures: minecraftItemAssetIndex.getGuiTextures(), revision: minecraftItemAssetRevision }
    } catch (error) {
      console.error('Minecraft GUI texture request failed:', error)
      return { error: error instanceof Error ? error.message : 'Minecraft GUI 텍스처를 가져오지 못했습니다.' }
    }
  })

  ipcMain.handle('mgui:get-item-textures', async (_event, payload: unknown) => {
    try {
      const request = payload && typeof payload === 'object'
        ? payload as { materials?: unknown; revision?: unknown }
        : null
      const materials = request && Array.isArray(request.materials) ? request.materials : null
      if (!materials || materials.length === 0 || materials.length > MAX_TEXTURE_REQUEST) {
        throw new Error(`아이템 텍스처 요청은 한 번에 1~${MAX_TEXTURE_REQUEST}개까지 가능합니다.`)
      }
      if (!minecraftItemAssetIndex) throw new Error('먼저 Minecraft 버전 client.jar에서 아이템 목록을 불러와 주세요.')
      if (!Number.isInteger(request?.revision) || request?.revision !== minecraftItemAssetRevision) {
        return { stale: true, items: [] }
      }
      const validated = materials.map((value) => {
        if (typeof value !== 'string' || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value)) {
          throw new Error('지원하지 않는 Material ID가 포함되어 있습니다.')
        }
        return value
      })
      return { items: minecraftItemAssetIndex.getTextures(validated) }
    } catch (error) {
      console.error('Minecraft item texture request failed:', error)
      return { error: error instanceof Error ? error.message : '아이템 텍스처를 가져오지 못했습니다.' }
    }
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
