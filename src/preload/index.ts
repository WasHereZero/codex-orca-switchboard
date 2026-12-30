import { contextBridge, ipcRenderer } from 'electron'
import type { ApplyRequest, SwitchboardApi } from '../shared/types'

const api: SwitchboardApi = {
  getStatus: () => ipcRenderer.invoke('status:get'),
  apply: (request: ApplyRequest) => ipcRenderer.invoke('provider:apply', request),
  testQcode: (model?: string) => ipcRenderer.invoke('qcode:test', model),
}

contextBridge.exposeInMainWorld('switchboard', api)
