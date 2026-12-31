import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { ApplyRequest, AutoState, SwitchboardApi } from '../shared/types'

const api: SwitchboardApi = {
  getStatus: () => ipcRenderer.invoke('status:get'),
  apply: (request: ApplyRequest) => ipcRenderer.invoke('provider:apply', request),
  testQcode: (model?: string) => ipcRenderer.invoke('qcode:test', model),
  getAuto: () => ipcRenderer.invoke('auto:get'),
  setAuto: (enabled: boolean) => ipcRenderer.invoke('auto:set', enabled),
  resumeAuto: () => ipcRenderer.invoke('auto:resume'),
  setAutoStart: (enabled: boolean) => ipcRenderer.invoke('autostart:set', enabled),
  onAutoUpdate: (callback: (state: AutoState) => void) => {
    const listener = (_event: IpcRendererEvent, state: AutoState) => callback(state)
    ipcRenderer.on('auto:update', listener)
    return () => { ipcRenderer.removeListener('auto:update', listener) }
  },
}

contextBridge.exposeInMainWorld('switchboard', api)