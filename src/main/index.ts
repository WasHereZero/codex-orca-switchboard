import { app, BrowserWindow, ipcMain, Menu, nativeImage, Notification, Tray } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { SwitchboardService, PanelError } from './switchboard'
import { AutoMigrateWatcher } from './watcher'
import type { ApplyRequest, AutoState } from '../shared/types'

const TRAY_ICON_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAKElEQVR4nGOQ06z4TwlmABH+bk/JwoPUAEJg1ICRYcDAp0SyDKAEAwCThq4L4Ud8KgAAAABJRU5ErkJggg=='
const TEST_MODE = process.env.SWITCHBOARD_TEST_HIDDEN === '1'

if (process.env.SWITCHBOARD_USER_DATA) {
  mkdirSync(process.env.SWITCHBOARD_USER_DATA, { recursive: true })
  app.setPath('userData', process.env.SWITCHBOARD_USER_DATA)
}

// Single-instance lock: prevents an old copy or a second window from racing
// the same Codex config. The running instance is focused instead.
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    showWindow()
  })
}

const service = new SwitchboardService()
let mainWindow: BrowserWindow | undefined
let tray: Tray | undefined
let quitting = false

interface Settings { autoMigrate: boolean; autoStart: boolean }

function settingsPath(): string {
  return join(app.getPath('userData'), 'switchboard-settings.json')
}

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), 'utf8')) as Partial<Settings>
    return { autoMigrate: raw.autoMigrate === true, autoStart: raw.autoStart === true }
  } catch {
    return { autoMigrate: false, autoStart: false }
  }
}

function saveSettings(settings: Settings): void {
  try { writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf8') } catch { /* best effort */ }
}

let settings = loadSettings()

function autoStartSupported(): boolean {
  return app.isPackaged
}

function watcherState(): AutoState {
  return { ...watcher.state(), autoStart: settings.autoStart, autoStartSupported: autoStartSupported() }
}

const watcher = new AutoMigrateWatcher(service, {
  onUpdate: (state, event) => {
    const full: AutoState = { ...state, autoStart: settings.autoStart, autoStartSupported: autoStartSupported() }
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send('auto:update', full)
    }
    if (!TEST_MODE && event && ['migrated', 'error', 'paused'].includes(event.kind) && Notification.isSupported()) {
      new Notification({ title: 'Codex ORCA Switchboard · 自动迁移', body: event.message }).show()
    }
    if (tray) tray.setToolTip(`Codex ORCA Switchboard\n${event?.message || '自动迁移运行中'}`)
  },
})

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

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createWindow()
    return
  }
  mainWindow.show()
  mainWindow.focus()
}

function refreshTrayMenu(): void {
  if (!tray) return
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开主窗口', click: () => showWindow() },
    { label: watcher.state().paused ? '恢复自动迁移' : '自动迁移运行中', enabled: watcher.state().paused, click: () => { watcher.resume(); refreshTrayMenu() } },
    { type: 'separator' },
    { label: '关闭自动迁移并退出', click: () => { watcher.stop(); settings.autoMigrate = false; saveSettings(settings); quitting = true; app.quit() } },
    { label: '退出（保留自动迁移设置）', click: () => { quitting = true; app.quit() } },
  ]))
}

function ensureTray(): void {
  if (tray) return
  tray = new Tray(nativeImage.createFromDataURL(`data:image/png;base64,${TRAY_ICON_BASE64}`))
  tray.setToolTip('Codex ORCA Switchboard · 自动迁移')
  tray.on('click', () => showWindow())
  refreshTrayMenu()
}

function destroyTray(): void {
  if (!tray) return
  tray.destroy()
  tray = undefined
}

function applyAutoEnabled(enabled: boolean): void {
  settings.autoMigrate = enabled
  saveSettings(settings)
  if (enabled) {
    watcher.start()
    ensureTray()
  } else {
    watcher.stop()
    destroyTray()
    if (BrowserWindow.getAllWindows().length === 0) app.quit()
  }
  refreshTrayMenu()
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1180,
    height: 860,
    minWidth: 820,
    minHeight: 640,
    show: !TEST_MODE,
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
  window.on('close', (event) => {
    // With auto-migration on, closing the window keeps the tray daemon alive.
    if (!quitting && settings.autoMigrate) {
      event.preventDefault()
      window.hide()
    }
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return
  ipcMain.handle('status:get', () => service.getStatus().catch((error) => { throw publicError(error) }))
  ipcMain.handle('provider:apply', (_event, input) => {
    const request = validApplyRequest(input)
    return service.apply(request).catch((error) => { throw publicError(error) })
  })
  ipcMain.handle('qcode:test', (_event, model) => {
    if (model !== undefined && typeof model !== 'string') throw new PanelError('模型名称无效')
    return service.testQcode(model).catch((error) => { throw publicError(error) })
  })
  ipcMain.handle('auto:get', () => watcherState())
  ipcMain.handle('auto:set', (_event, enabled) => {
    if (typeof enabled !== 'boolean') throw new PanelError('enabled 必须是布尔值')
    applyAutoEnabled(enabled)
    return watcherState()
  })
  ipcMain.handle('auto:resume', () => {
    watcher.resume()
    refreshTrayMenu()
    return watcherState()
  })
  ipcMain.handle('autostart:set', (_event, enabled) => {
    if (typeof enabled !== 'boolean') throw new PanelError('enabled 必须是布尔值')
    if (!autoStartSupported()) throw new PanelError('开发模式不注册开机自启；请使用打包后的应用')
    // Portable builds run from a temp extraction dir; register the real exe.
    const executable = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath
    app.setLoginItemSettings({ openAtLogin: enabled, path: executable })
    settings.autoStart = enabled
    saveSettings(settings)
    return watcherState()
  })
  mainWindow = createWindow()
  if (settings.autoMigrate) {
    watcher.start()
    ensureTray()
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow()
  })
}).catch((error) => {
  console.error(error)
  app.quit()
})

app.on('before-quit', () => { quitting = true })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !settings.autoMigrate) app.quit()
})