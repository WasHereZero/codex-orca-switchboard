import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SwitchboardService } from '../../src/main/switchboard'
import { AutoMigrateWatcher } from '../../src/main/watcher'
import { createFixture, type Fixture } from '../fixture'

let fixture: Fixture
beforeEach(() => { fixture = createFixture() })
afterEach(() => { fixture.cleanup() })

const FAST = { pollIntervalMs: 40, debounceMs: 10, backoffBaseMs: 10, maxFailures: 3 }

function providerOf(id: string): string {
  const db = new DatabaseSync(fixture.stateDb, { readOnly: true })
  try {
    return String((db.prepare('SELECT model_provider FROM threads WHERE id = ?').get(id) as { model_provider: string }).model_provider)
  } finally { db.close() }
}

function setTurnState(id: string, state: string): void {
  const db = new DatabaseSync(fixture.orcaDb)
  try {
    const row = db.prepare('SELECT record_json FROM agent_session_records WHERE adopted_native_id = ?').get(id) as { record_json: string }
    const record = JSON.parse(row.record_json)
    record.lastTurn.state = state
    db.prepare('UPDATE agent_session_records SET record_json = ? WHERE adopted_native_id = ?').run(JSON.stringify(record), id)
  } finally { db.close() }
}

async function setDefaultCustom(service: SwitchboardService): Promise<void> {
  await service.apply({ target: 'qcode', migrate: false })
}

describe('AutoMigrateWatcher', () => {
  it('auto-migrates a newly inserted official thread when the default is QCode', async () => {
    const service = new SwitchboardService({ env: fixture.env })
    await setDefaultCustom(service)
    const watcher = new AutoMigrateWatcher(service, { env: fixture.env, ...FAST })
    watcher.start()
    try {
      fixture.addThread({ id: 'auto-new' })
      await vi.waitFor(() => {
        expect(watcher.state().events.some((event) => event.kind === 'migrated' && event.message.includes('1 条'))).toBe(true)
      }, { timeout: 4000 })
      expect(providerOf('auto-new')).toBe('custom')
      expect(watcher.state().consecutiveFailures).toBe(0)
    } finally { watcher.stop() }
  })

  it('never migrates while the user keeps the official default provider', async () => {
    const service = new SwitchboardService({ env: fixture.env })
    const watcher = new AutoMigrateWatcher(service, { env: fixture.env, ...FAST })
    watcher.start()
    try {
      fixture.addThread({ id: 'official-default' })
      await new Promise((resolve) => setTimeout(resolve, 250))
      expect(providerOf('official-default')).toBe('openai')
      expect(watcher.state().events.some((event) => event.kind === 'migrated')).toBe(false)
    } finally { watcher.stop() }
  })

  it('skips running turns and migrates them after they settle', async () => {
    const service = new SwitchboardService({ env: fixture.env })
    await setDefaultCustom(service)
    const watcher = new AutoMigrateWatcher(service, { env: fixture.env, ...FAST })
    watcher.start()
    try {
      fixture.addThread({ id: 'busy-then-settled', state: 'running' })
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(providerOf('busy-then-settled')).toBe('openai')
      setTurnState('busy-then-settled', 'settled')
      await vi.waitFor(() => expect(providerOf('busy-then-settled')).toBe('custom'), { timeout: 4000 })
    } finally { watcher.stop() }
  })

  it('pauses after repeated failures without writing anything, and resumes on demand', async () => {
    const service = new SwitchboardService({
      env: fixture.env,
      probeLocalRoute: async () => { throw new Error('connect ECONNREFUSED') },
    })
    await setDefaultCustom(service)
    writeFileSync(fixture.configPath, readFileSync(fixture.configPath, 'utf8').replace('https://qcode.invalid/openai', 'http://127.0.0.1:15721/v1'))
    const before = readFileSync(fixture.configPath, 'utf8')
    const watcher = new AutoMigrateWatcher(service, { env: fixture.env, ...FAST })
    watcher.start()
    try {
      fixture.addThread({ id: 'route-down' })
      await vi.waitFor(() => expect(watcher.state().paused).toBe(true), { timeout: 4000 })
      expect(providerOf('route-down')).toBe('openai')
      expect(readFileSync(fixture.configPath, 'utf8')).toBe(before)
      expect(watcher.state().events.some((event) => event.kind === 'paused')).toBe(true)
      watcher.resume()
      expect(watcher.state().paused).toBe(false)
    } finally { watcher.stop() }
  })

  it('prunes only its own auto backups beyond the retention limit', async () => {
    const service = new SwitchboardService({ env: fixture.env })
    await setDefaultCustom(service)
    const backupsRoot = join(fixture.codexHome, 'backups')
    const autoDirs = () => readdirSync(backupsRoot).filter((name) => name.startsWith('provider-switchboard-2'))
    const baseline = autoDirs()
    const manualBackup = join(backupsRoot, 'provider-switchboard-manual-keep')
    mkdirSync(manualBackup, { recursive: true })
    const watcher = new AutoMigrateWatcher(service, { env: fixture.env, ...FAST, maxAutoBackups: 1 })
    watcher.start()
    try {
      fixture.addThread({ id: 'auto-one' })
      await vi.waitFor(() => expect(providerOf('auto-one')).toBe('custom'), { timeout: 4000 })
      await vi.waitFor(() => expect(autoDirs().length).toBe(baseline.length + 1), { timeout: 2000 })
      const firstAuto = autoDirs().filter((name) => !baseline.includes(name))
      expect(firstAuto).toHaveLength(1)
      fixture.addThread({ id: 'auto-two' })
      await vi.waitFor(() => expect(providerOf('auto-two')).toBe('custom'), { timeout: 4000 })
      await vi.waitFor(() => expect(existsSync(join(backupsRoot, firstAuto[0]!))).toBe(false), { timeout: 2000 })
      expect(existsSync(manualBackup)).toBe(true)
      for (const name of baseline) expect(existsSync(join(backupsRoot, name))).toBe(true)
      expect(autoDirs().length).toBe(baseline.length + 1)
    } finally { watcher.stop() }
  })
})