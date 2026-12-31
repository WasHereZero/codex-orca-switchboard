import { watch, type FSWatcher } from 'node:fs'
import { rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { AutoEvent, AutoState } from '../shared/types'
import { resolvePaths } from './paths'
import type { SwitchboardService } from './switchboard'

export interface WatcherOptions {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  pollIntervalMs?: number
  debounceMs?: number
  backoffBaseMs?: number
  maxFailures?: number
  maxAutoBackups?: number
  onUpdate?: (state: AutoState, event: AutoEvent | null) => void
}

const MAX_EVENTS = 100

/**
 * Auto-migration daemon: watches the ORCA and Codex SQLite directories (WAL
 * writes) plus a low-frequency poll fallback, debounces, and reuses the exact
 * same SwitchboardService.apply() path as the manual button. It only acts when
 * the current default provider is QCode/custom, never touches running turns,
 * backs off on failures and pauses after repeated failures.
 */
export class AutoMigrateWatcher {
  private readonly service: SwitchboardService
  private readonly env: NodeJS.ProcessEnv
  private readonly platform: NodeJS.Platform
  private readonly pollIntervalMs: number
  private readonly debounceMs: number
  private readonly backoffBaseMs: number
  private readonly maxFailures: number
  private readonly maxAutoBackups: number
  private readonly onUpdate?: (state: AutoState, event: AutoEvent | null) => void

  private enabled = false
  private paused = false
  private busy = false
  private consecutiveFailures = 0
  private lastRunAt = ''
  private events: AutoEvent[] = []
  private autoBackups: string[] = []
  private watchers: FSWatcher[] = []
  private pollTimer: NodeJS.Timeout | undefined
  private debounceTimer: NodeJS.Timeout | undefined

  constructor(service: SwitchboardService, options: WatcherOptions = {}) {
    this.service = service
    this.env = options.env || process.env
    this.platform = options.platform || process.platform
    this.pollIntervalMs = options.pollIntervalMs ?? 10_000
    this.debounceMs = options.debounceMs ?? 2_000
    this.backoffBaseMs = options.backoffBaseMs ?? 5_000
    this.maxFailures = options.maxFailures ?? 3
    this.maxAutoBackups = options.maxAutoBackups ?? 20
    this.onUpdate = options.onUpdate
  }

  state(): AutoState {
    return {
      enabled: this.enabled,
      paused: this.paused,
      consecutiveFailures: this.consecutiveFailures,
      lastRunAt: this.lastRunAt,
      autoStart: false,
      autoStartSupported: false,
      events: [...this.events],
    }
  }

  start(): void {
    if (this.enabled) return
    this.enabled = true
    this.paused = false
    this.consecutiveFailures = 0
    const paths = resolvePaths(this.env, this.platform)
    for (const dir of new Set([dirname(paths.orcaDb), dirname(paths.stateDb)])) {
      try {
        const watcher = watch(dir, () => this.bump())
        watcher.on('error', () => undefined)
        this.watchers.push(watcher)
      } catch {
        // Directory may not exist yet; the poll fallback still covers it.
      }
    }
    this.pollTimer = setInterval(() => this.bump(), this.pollIntervalMs)
    this.pollTimer.unref?.()
    this.record('started', '自动迁移已开启：检测到新的官方通道会话时自动迁移到 QCode。')
    this.schedule(this.debounceMs)
  }

  stop(): void {
    if (!this.enabled) return
    this.enabled = false
    this.paused = false
    for (const watcher of this.watchers) {
      try { watcher.close() } catch { /* already closed */ }
    }
    this.watchers = []
    if (this.pollTimer) clearInterval(this.pollTimer)
    this.pollTimer = undefined
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    this.debounceTimer = undefined
    this.record('stopped', '自动迁移已关闭。')
  }

  resume(): void {
    if (!this.enabled) return
    this.paused = false
    this.consecutiveFailures = 0
    this.schedule(this.debounceMs)
  }

  private bump(): void {
    if (!this.enabled || this.paused || this.busy) return
    this.schedule(this.debounceMs)
  }

  private schedule(delayMs: number): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    this.debounceTimer = setTimeout(() => { void this.tick() }, delayMs)
    this.debounceTimer.unref?.()
  }

  private async tick(): Promise<void> {
    if (!this.enabled || this.paused || this.busy) return
    this.busy = true
    try {
      const status = await this.service.getStatus()
      this.lastRunAt = new Date().toISOString()
      // Never fight the user's explicit choice of the official provider.
      if (status.defaultProvider !== 'custom') return
      const migratable = status.threads.officialLeftovers.filter((item) => !item.running)
      if (migratable.length === 0) return
      const result = await this.service.apply({ target: 'qcode', migrate: true })
      this.consecutiveFailures = 0
      if (!result.noop && result.changedThreads > 0) {
        if (result.backupDir) {
          this.autoBackups.push(result.backupDir)
          void this.pruneBackups()
        }
        const skipped = result.skippedRunning.length
        const suffix = skipped ? `，跳过 ${skipped} 条正在回复的会话` : ''
        const warning = result.runtimeWarning ? `（${result.runtimeWarning}）` : ''
        this.record('migrated', `自动迁移 ${result.changedThreads} 条官方通道会话到 QCode${suffix}${warning}`)
      }
    } catch (error) {
      this.consecutiveFailures += 1
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 300)
      this.record('error', `自动迁移失败（第 ${this.consecutiveFailures} 次）：${message}`)
      if (this.consecutiveFailures >= this.maxFailures) {
        this.paused = true
        this.record('paused', `连续失败 ${this.consecutiveFailures} 次，自动迁移已暂停；排除故障后可在面板点击“恢复自动迁移”。`)
      } else if (this.enabled) {
        this.schedule(this.backoffBaseMs * 2 ** (this.consecutiveFailures - 1))
      }
    } finally {
      this.busy = false
    }
  }

  private async pruneBackups(): Promise<void> {
    while (this.autoBackups.length > this.maxAutoBackups) {
      const dir = this.autoBackups.shift()
      if (!dir) break
      try { await rm(dir, { recursive: true, force: true }) } catch { /* best effort */ }
    }
  }

  private record(kind: AutoEvent['kind'], message: string): void {
    const event: AutoEvent = { at: new Date().toISOString(), kind, message }
    this.events.unshift(event)
    if (this.events.length > MAX_EVENTS) this.events.length = MAX_EVENTS
    this.onUpdate?.(this.state(), event)
  }
}