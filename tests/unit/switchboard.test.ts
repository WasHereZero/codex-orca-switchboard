import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { closeSync, existsSync, openSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SwitchboardService, PanelError } from '../../src/main/switchboard'
import { defaultOrcaDb } from '../../src/main/paths'
import { createFixture, type Fixture } from '../fixture'

let fixture: Fixture
beforeEach(() => { fixture = createFixture() })
afterEach(() => { fixture.cleanup() })

function providerOf(id: string): string {
  const db = new DatabaseSync(fixture.stateDb, { readOnly: true })
  try {
    return String((db.prepare('SELECT model_provider FROM threads WHERE id = ?').get(id) as { model_provider: string }).model_provider)
  } finally { db.close() }
}

function rolloutPathOf(id: string): string {
  const db = new DatabaseSync(fixture.stateDb, { readOnly: true })
  try {
    const row = db.prepare('SELECT rollout_path FROM threads WHERE id = ?').get(id) as { rollout_path: string }
    return row.rollout_path
  } finally { db.close() }
}

function rolloutProvider(id: string): string {
  const db = new DatabaseSync(fixture.stateDb, { readOnly: true })
  try {
    const row = db.prepare('SELECT rollout_path FROM threads WHERE id = ?').get(id) as { rollout_path: string }
    return JSON.parse(readFileSync(row.rollout_path, 'utf8').split('\n')[0]!).payload.model_provider
  } finally { db.close() }
}

describe('SwitchboardService isolated integration', () => {
  it('applies QCode, preserves model and effort, skips running threads, and redacts secrets', async () => {
    fixture.addThread({ id: 'settled' })
    fixture.addThread({ id: 'running', state: 'running' })
    const service = new SwitchboardService({ env: fixture.env, platform: 'linux' })
    const result = await service.apply({ target: 'qcode', migrate: true })
    expect(result.changedThreads).toBe(1)
    expect(result.skippedRunning.map((item) => item.threadId)).toEqual(['running'])
    expect(providerOf('settled')).toBe('custom')
    expect(providerOf('running')).toBe('openai')
    expect(rolloutProvider('settled')).toBe('custom')
    expect(rolloutProvider('running')).toBe('openai')
    const text = readFileSync(fixture.configPath, 'utf8')
    expect(text).toContain('model_provider = "custom"')
    expect(text).toContain('model = "gpt-6.3-astra"')
    expect(text).toContain('model_reasoning_effort = "high"')
    expect(result.status.platform).toBe('linux')
    expect(result.status.threads.openai).toBe(1)
    expect(JSON.stringify(result.status)).not.toContain('test-token-not-real')
    expect(existsSync(join(result.backupDir!, 'config.toml'))).toBe(true)
    expect(existsSync(join(result.backupDir!, 'state_5.sqlite'))).toBe(true)
    expect(existsSync(join(result.backupDir!, 'rollouts', 'settled.jsonl'))).toBe(true)
  })

  it('is idempotent and does not create another backup on a repeated apply', async () => {
    fixture.addThread({ id: 'settled' })
    const service = new SwitchboardService({ env: fixture.env })
    const first = await service.apply({ target: 'qcode', migrate: true })
    const second = await service.apply({ target: 'qcode', migrate: true })
    expect(second.noop).toBe(true)
    expect(second.changedThreads).toBe(0)
    expect(readdirSync(join(fixture.codexHome, 'backups'))).toHaveLength(1)
    expect(second.backupDir).toBeUndefined()
    expect(first.backupDir).toBeDefined()
  })

  it('patches an open rollout in place without replacing the file or changing its history', async () => {
    fixture.addThread({ id: 'locked' })
    const path = rolloutPathOf('locked')
    const before = statSync(path)
    const beforeTail = readFileSync(path, 'utf8').split('\n').slice(1).join('\n')
    const heldOpen = openSync(path, 'r+')
    try {
      const service = new SwitchboardService({ env: fixture.env })
      const result = await service.apply({ target: 'qcode', migrate: true })
      expect(result.changedThreads).toBe(1)
      expect(providerOf('locked')).toBe('custom')
      expect(rolloutProvider('locked')).toBe('custom')
      const after = statSync(path)
      expect(after.dev).toBe(before.dev)
      expect(after.ino).toBe(before.ino)
      expect(readFileSync(path, 'utf8').split('\n').slice(1).join('\n')).toBe(beforeTail)
      expect(readdirSync(fixture.root).filter((name) => name.includes('.switchboard-'))).toEqual([])
    } finally {
      closeSync(heldOpen)
    }
  })

  it('restarts a settled Codex app-server and treats open turns as running', async () => {
    fixture.addThread({ id: 'settled', runtimePid: 4321 })
    fixture.addThread({ id: 'open', state: 'open', runtimePid: 5678 })
    const stopped: number[] = []
    const service = new SwitchboardService({
      env: fixture.env,
      describeProcess: async () => 'codex.exe -c hooks app-server',
      stopProcess: async (pid) => { stopped.push(pid) },
    })
    const result = await service.apply({ target: 'qcode', migrate: true })
    expect(stopped).toEqual([4321])
    expect(result.restartedRuntimes).toBe(1)
    expect(result.skippedRunning.map((item) => item.threadId)).toEqual(['open'])
    expect(providerOf('settled')).toBe('custom')
    expect(providerOf('open')).toBe('openai')
  })

  it('never stops an unrecognized process and reports a reload warning', async () => {
    fixture.addThread({ id: 'settled', runtimePid: 9999 })
    const stopped: number[] = []
    const service = new SwitchboardService({
      env: fixture.env,
      describeProcess: async () => 'Orca.exe daemon-entry.js',
      stopProcess: async (pid) => { stopped.push(pid) },
    })
    const result = await service.apply({ target: 'qcode', migrate: true })
    expect(stopped).toEqual([])
    expect(result.restartedRuntimes).toBe(0)
    expect(result.runtimeWarning).toContain('未能自动重启')
  })

  it('accepts a running CC Switch loopback HTTP route and probes it before applying', async () => {
    let connections = 0
    const listener = createServer((socket) => { connections += 1; socket.end() })
    listener.listen(0, '127.0.0.1')
    await once(listener, 'listening')
    try {
      const address = listener.address()
      if (!address || typeof address === 'string') throw new Error('Missing test listener address')
      const baseUrl = `http://127.0.0.1:${address.port}/v1`
      writeFileSync(fixture.configPath, readFileSync(fixture.configPath, 'utf8').replace('https://qcode.invalid/openai', baseUrl))
      fixture.addThread({ id: 'routed' })
      const service = new SwitchboardService({ env: fixture.env })
      const result = await service.apply({ target: 'qcode', migrate: true })
      expect(connections).toBe(1)
      expect(result.changedThreads).toBe(1)
      expect(providerOf('routed')).toBe('custom')
      expect(readFileSync(fixture.configPath, 'utf8')).toContain(`base_url = "${baseUrl}"`)
    } finally {
      await new Promise<void>((resolve, reject) => listener.close((error) => { if (error) reject(error); else resolve() }))
    }
  })

  it('rejects a stopped CC Switch local route before writing or creating backups', async () => {
    fixture.addThread({ id: 'settled' })
    writeFileSync(fixture.configPath, readFileSync(fixture.configPath, 'utf8').replace('https://qcode.invalid/openai', 'http://127.0.0.1:15721/v1'))
    const before = readFileSync(fixture.configPath, 'utf8')
    const service = new SwitchboardService({
      env: fixture.env,
      probeLocalRoute: async () => { throw new Error('connect ECONNREFUSED') },
    })
    await expect(service.apply({ target: 'qcode', migrate: true })).rejects.toThrow('未修改任何配置')
    expect(readFileSync(fixture.configPath, 'utf8')).toBe(before)
    expect(providerOf('settled')).toBe('openai')
    expect(rolloutProvider('settled')).toBe('openai')
    expect(existsSync(join(fixture.codexHome, 'backups'))).toBe(false)
  })

  it('rejects non-loopback HTTP and loopback-looking attacker hostnames without probing', async () => {
    fixture.addThread({ id: 'settled' })
    const before = readFileSync(fixture.configPath, 'utf8')
    let probed = false
    const service = new SwitchboardService({
      env: fixture.env,
      probeLocalRoute: async () => { probed = true },
    })
    for (const baseUrl of ['http://api.qcode.cc/openai', 'http://127.0.0.1.evil.invalid/v1']) {
      await expect(service.apply({ target: 'qcode', migrate: true, baseUrl })).rejects.toThrow('必须使用 HTTPS')
    }
    expect(probed).toBe(false)
    expect(readFileSync(fixture.configPath, 'utf8')).toBe(before)
    expect(providerOf('settled')).toBe('openai')
    expect(existsSync(join(fixture.codexHome, 'backups'))).toBe(false)
  })

  it('rejects an official switch before writing when login is absent', async () => {
    fixture.addThread({ id: 'settled' })
    const before = readFileSync(fixture.configPath, 'utf8')
    const service = new SwitchboardService({ env: fixture.env })
    await expect(service.apply({ target: 'official', migrate: true })).rejects.toThrow(PanelError)
    expect(readFileSync(fixture.configPath, 'utf8')).toBe(before)
    expect(providerOf('settled')).toBe('openai')
    expect(existsSync(join(fixture.codexHome, 'backups'))).toBe(false)
  })

  it('rolls back earlier rollout edits when a later rollout fails validation', async () => {
    fixture.addThread({ id: 'valid' })
    fixture.addThread({ id: 'invalid', invalidMeta: true })
    const before = readFileSync(fixture.configPath, 'utf8')
    const service = new SwitchboardService({ env: fixture.env })
    await expect(service.apply({ target: 'qcode', migrate: true })).rejects.toThrow('元数据不匹配')
    expect(rolloutProvider('valid')).toBe('openai')
    expect(providerOf('valid')).toBe('openai')
    expect(readFileSync(fixture.configPath, 'utf8')).toBe(before)
  })

  it('tests QCode through an injected fetch without exposing the credential', async () => {
    writeFileSync(fixture.configPath, readFileSync(fixture.configPath, 'utf8').replace('model_provider = "openai"', 'model_provider = "custom"'))
    let authorization = ''
    const fetchImpl: typeof fetch = async (_url, init) => {
      authorization = String((init?.headers as Record<string, string>).Authorization)
      return new Response(JSON.stringify({
        id: 'resp_test',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'QCODE_PANEL_OK' }] }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    const service = new SwitchboardService({ env: fixture.env, fetchImpl })
    const result = await service.testQcode('gpt-6.3-astra')
    expect(result.ok).toBe(true)
    expect(authorization).toBe('Bearer test-token-not-real')
    expect(JSON.stringify(result)).not.toContain('test-token-not-real')
  })

  it('reloads a settled resident whose provider already matches during a changing apply', async () => {
    fixture.addThread({ id: 'already-custom', provider: 'custom', runtimePid: 1111 })
    fixture.addThread({ id: 'new-official', provider: 'openai', runtimePid: 2222 })
    const stopped: number[] = []
    const service = new SwitchboardService({
      env: fixture.env,
      describeProcess: async () => 'codex.exe -c hooks app-server',
      stopProcess: async (pid) => { stopped.push(pid) },
    })
    const result = await service.apply({ target: 'qcode', migrate: true })
    expect([...stopped].sort()).toEqual([1111, 2222])
    expect(result.restartedRuntimes).toBe(2)
    expect(result.changedThreads).toBe(1)
    expect(providerOf('already-custom')).toBe('custom')
    expect(providerOf('new-official')).toBe('custom')
  })

  it('reloads a stale settled resident even on a no-op apply without writing files', async () => {
    writeFileSync(fixture.configPath, readFileSync(fixture.configPath, 'utf8').replace('model_provider = "openai"', 'model_provider = "custom"'))
    fixture.addThread({ id: 'stale-resident', provider: 'custom', runtimePid: 3333 })
    const stopped: number[] = []
    const service = new SwitchboardService({
      env: fixture.env,
      describeProcess: async () => 'codex.exe -c hooks app-server',
      stopProcess: async (pid) => { stopped.push(pid) },
    })
    const result = await service.apply({ target: 'qcode', migrate: true })
    expect(result.noop).toBe(true)
    expect(stopped).toEqual([3333])
    expect(result.restartedRuntimes).toBe(1)
    expect(result.message).toContain('没有需要修改的项目')
    expect(existsSync(join(fixture.codexHome, 'backups'))).toBe(false)
  })
})

describe('cross-platform paths', () => {
  it('uses the native ORCA config location for each platform', () => {
    expect(defaultOrcaDb('win32', { APPDATA: 'C:\\Users\\test\\AppData\\Roaming' })).toContain('agent-session-domain.db')
    expect(defaultOrcaDb('darwin', {})).toContain(join('Library', 'Application Support', 'orca'))
    expect(defaultOrcaDb('linux', { XDG_CONFIG_HOME: '/tmp/test-config' })).toBe(join('/tmp/test-config', 'orca', 'agent-session-domain.db'))
  })
})
