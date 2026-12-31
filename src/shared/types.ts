export type ProviderId = 'qcode' | 'official'
export type CodexProvider = 'custom' | 'openai'

export interface ThreadInfo {
  sessionId: string
  threadId: string
  title: string
  provider: string
  model: string
  cwd: string
  rolloutPath: string
  updatedAt: number
  state: string
  running: boolean
  runtimePid: number | null
}

export interface SwitchboardStatus {
  platform: NodeJS.Platform
  codexHome: string
  defaultProvider: string
  model: string
  effort: string
  qcode: {
    ready: boolean
    baseUrl: string
    credentialConfigured: boolean
  }
  official: { authPresent: boolean }
  threads: {
    total: number
    custom: number
    openai: number
    other: number
    officialLeftovers: ThreadInfo[]
  }
  models: string[]
  suggestedTestModel: string
  lastBackup: string
}

export interface ApplyRequest {
  target: ProviderId
  migrate: boolean
  baseUrl?: string
  token?: string
}

export interface ApplyResult {
  ok: true
  noop: boolean
  message: string
  changedThreads: number
  skippedRunning: ThreadInfo[]
  restartedRuntimes: number
  runtimeWarning?: string
  backupDir?: string
  status: SwitchboardStatus
}

export interface TestResult {
  ok: boolean
  status: number
  model: string
  text?: string
  error?: string
  requestId?: string
}

export interface AutoEvent {
  at: string
  kind: 'migrated' | 'error' | 'paused' | 'started' | 'stopped'
  message: string
}

export interface AutoState {
  enabled: boolean
  paused: boolean
  consecutiveFailures: number
  lastRunAt: string
  autoStart: boolean
  autoStartSupported: boolean
  events: AutoEvent[]
}

export interface SwitchboardApi {
  getStatus(): Promise<SwitchboardStatus>
  apply(request: ApplyRequest): Promise<ApplyResult>
  testQcode(model?: string): Promise<TestResult>
  getAuto(): Promise<AutoState>
  setAuto(enabled: boolean): Promise<AutoState>
  resumeAuto(): Promise<AutoState>
  setAutoStart(enabled: boolean): Promise<AutoState>
  onAutoUpdate(callback: (state: AutoState) => void): () => void
}
