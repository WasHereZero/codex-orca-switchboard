import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { SwitchboardService, PanelError } from './switchboard'
import type { ApplyRequest } from '../shared/types'

const service = new SwitchboardService()

function validApplyRequest(value: unknown): ApplyRequest {
  if (!value || typeof value !== 'object') throw new PanelError('请求格式无效')
  const input = value as Record<string, unknown>
  if (input.target !== 'qcode' && input.target !== 'official') throw new PanelError('目标通道无效')
  if (typeof input.migrate !== 'boolean') throw new PanelError('migrate 必须是布尔值')
  if (input.baseUrl !== undefined && typeof input.baseUrl !== 'string') throw new PanelError('Base URL 无效')
  if (input.token !== undefined && typeof input.token !== 'string') throw new PanelError('Key 格式无效')
  return {
    target: input.target,
    migrate: input.migrate,
    baseUrl: (input.baseUrl as string | undefined)?.slice(0, 2048),
    token: (input.token as string | undefined)?.slice(0, 8192),
  }
}

function publicError(error: unknown): Error {
  if (error instanceof PanelError) return new Error(error.message)
  return new Error(error instanceof Error ? error.message : '操作失败')
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1180,
    height: 860,
    minWidth: 820,
    minHeight: 640,
    show: process.env.SWITCHBOARD_TEST_HIDDEN !== '1',
    backgroundColor: '#f4f6fa',
    title: 'Codex / ORCA 通道控制',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, target) => {
    const current = window.webContents.getURL()
    if (target !== current) event.preventDefault()
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

app.whenReady().then(() => {
  ipcMain.handle('status:get', () => service.getStatus().catch((error) => { throw publicError(error) }))
  ipcMain.handle('provider:apply', (_event, input) => {
    const request = validApplyRequest(input)
    return service.apply(request).catch((error) => { throw publicError(error) })
  })
  ipcMain.handle('qcode:test', (_event, model) => {
    if (model !== undefined && typeof model !== 'string') throw new PanelError('模型名称无效')
    return service.testQcode(model).catch((error) => { throw publicError(error) })
  })
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}).catch((error) => {
  console.error(error)
  app.quit()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
