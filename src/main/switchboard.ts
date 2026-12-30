import { DatabaseSync, backup } from 'node:sqlite'
import { constants, existsSync } from 'node:fs'
import { access, copyFile, chmod, mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import type {
  ApplyRequest,
  ApplyResult,
  SwitchboardStatus,
  TestResult,
  ThreadInfo,
} from '../shared/types'
import { resolvePaths, type AppPaths } from './paths'

const TARGETS = { qcode: 'custom', official: 'openai' } as const
const RUNNING_STATES = new Set(['running', 'working', 'replying', 'queued', 'started', 'in_progress'])

interface CodexConfig {
  model_provider?: string
  model?: string
  model_reasoning_effort?: string
  model_providers?: {
    custom?: {
      base_url?: string
      experimental_bearer_token?: string
    }
  }
}

interface ServiceOptions {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  fetchImpl?: typeof fetch
}

interface OrcaRow {
  session_id: string
  adopted_native_id: string
  record_json: string
}

interface ThreadRow {
  model_provider: string
  model: string | null
  cwd: string | null
  rollout_path: string | null
  updated_at: number | null
}

export class PanelError extends Error {}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function cleanPath(value: unknown): string {
  const text = String(value || '')
  return text.startsWith('\\\\?\\') ? text.slice(4) : text
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK)
    return true
  } catch {
    return false
  }
}

function tomlString(value: string): string {
  return JSON.stringify(value)
}

function replaceRootKey(text: string, key: string, value: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const end = lines.findIndex((line) => line.trimStart().startsWith('['))
  const rootEnd = end < 0 ? lines.length : end
  const pattern = new RegExp(`^\\s*${key}\\s*=`)
  const replacement = `${key} = ${tomlString(value)}`
  for (let index = 0; index < rootEnd; index += 1) {
    if (pattern.test(lines[index] || '')) {
      if (lines[index] === replacement) return text
      lines[index] = replacement
      return lines.join(eol)
    }
  }
  lines.splice(0, 0, replacement)
  return lines.join(eol)
}

function replaceSectionKey(text: string, section: string, key: string, value: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const header = `[${section}]`
  const start = lines.findIndex((line) => line.trim() === header)
  const replacement = `${key} = ${tomlString(value)}`
  if (start < 0) {
    return `${text.trimEnd()}${eol}${eol}${header}${eol}${replacement}${eol}`
  }
  let end = lines.length
  for (let index = start + 1; index < lines.length; index += 1) {
    if ((lines[index] || '').trimStart().startsWith('[')) {
      end = index
      break
    }
  }
  const pattern = new RegExp(`^\\s*${key}\\s*=`)
  for (let index = start + 1; index < end; index += 1) {
    if (pattern.test(lines[index] || '')) {
      lines[index] = replacement
      return lines.join(eol)
    }
  }
  lines.splice(end, 0, replacement)
  return lines.join(eol)
}

function validateBaseUrl(raw: string): string {
  const value = raw.trim().replace(/\/+$/, '')
  if (value.length > 2048) throw new PanelError('QCode 地址过长')
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new PanelError('QCode 地址无效')
  }
  if (url.protocol !== 'https:' || !url.hostname || url.search || url.hash || url.username || url.password) {
    throw new PanelError('QCode 地址必须是有效的 HTTPS 地址，且不能携带凭据或查询参数')
  }
  return value
}

function outputText(data: unknown): string {
  const root = asRecord(data)
  if (typeof root.output_text === 'string') return root.output_text
  const chunks: string[] = []
  const output = Array.isArray(root.output) ? root.output : []
  for (const rawItem of output) {
    const item = asRecord(rawItem)
    if (item.type !== 'message' || !Array.isArray(item.content)) continue
    for (const rawContent of item.content) {
      const content = asRecord(rawContent)
      if (content.type === 'output_text' && typeof content.text === 'string') chunks.push(content.text)
    }
  }
  return chunks.join('\n')
}

export class SwitchboardService {
  private readonly env: NodeJS.ProcessEnv
  private readonly platform: NodeJS.Platform
  private readonly fetchImpl: typeof fetch

  constructor(options: ServiceOptions = {}) {
    this.env = options.env || process.env
    this.platform = options.platform || process.platform
    this.fetchImpl = options.fetchImpl || globalThis.fetch
  }

  private paths(): AppPaths {
    return resolvePaths(this.env, this.platform)
  }

  private async readConfig(paths: AppPaths): Promise<{ text: string; config: CodexConfig }> {
    let text: string
    try {
      text = await readFile(paths.configPath, 'utf8')
    } catch {
      throw new PanelError(`找不到 Codex 配置：${paths.configPath}`)
    }
    try {
      return { text, config: parse(text) as unknown as CodexConfig }
    } catch {
      throw new PanelError('Codex config.toml 解析失败；未做任何修改')
    }
  }

  private activeThreads(paths: AppPaths): ThreadInfo[] {
    if (!requireFile(paths.orcaDb) || !requireFile(paths.stateDb)) return []
    const orca = new DatabaseSync(paths.orcaDb, { readOnly: true })
    const codex = new DatabaseSync(paths.stateDb, { readOnly: true })
    try {
      const rows = orca.prepare(
        "SELECT session_id, adopted_native_id, record_json FROM agent_session_records " +
        "WHERE adopted_native_id IS NOT NULL AND json_extract(record_json, '$.provider') = 'codex'",
      ).all() as unknown as OrcaRow[]
      const statement = codex.prepare(
        'SELECT model_provider, model, cwd, rollout_path, updated_at FROM threads WHERE id = ?',
      )
      const result: ThreadInfo[] = []
      for (const row of rows) {
        const thread = statement.get(row.adopted_native_id) as unknown as ThreadRow | undefined
        if (!thread) continue
        const record = asRecord(JSON.parse(row.record_json))
        const lastTurn = asRecord(record.lastTurn)
        const state = typeof lastTurn.state === 'string' ? lastTurn.state : ''
        result.push({
          sessionId: row.session_id,
          threadId: row.adopted_native_id,
          title: String(record.conversationName || 'Codex 会话').slice(0, 160),
          provider: thread.model_provider,
          model: thread.model || '',
          cwd: cleanPath(thread.cwd),
          rolloutPath: cleanPath(thread.rollout_path),
          updatedAt: Number(thread.updated_at || 0),
          state,
          running: RUNNING_STATES.has(state.toLowerCase()),
        })
      }
      return result.sort((a, b) => b.updatedAt - a.updatedAt)
    } finally {
      codex.close()
      orca.close()
    }
  }

  async getStatus(): Promise<SwitchboardStatus> {
    const paths = this.paths()
    const { config } = await this.readConfig(paths)
    const custom = config.model_providers?.custom || {}
    const threads = this.activeThreads(paths)
    const officialLeftovers = threads.filter((item) => item.provider === 'openai')
    const models = [...new Set(threads.map((item) => item.model).filter(Boolean))]
    const currentModel = config.model || ''
    if (currentModel && !models.includes(currentModel)) models.unshift(currentModel)
    let lastBackup = ''
    try {
      const entries = await readdir(join(paths.codexHome, 'backups'), { withFileTypes: true })
      lastBackup = entries
        .filter((entry) => entry.isDirectory() && entry.name.startsWith('provider-switchboard-'))
        .map((entry) => entry.name)
        .sort()
        .reverse()[0] || ''
    } catch {
      // No backup directory yet.
    }
    return {
      platform: this.platform,
      codexHome: paths.codexHome,
      defaultProvider: config.model_provider || 'openai',
      model: currentModel,
      effort: config.model_reasoning_effort || '',
      qcode: {
        ready: Boolean(custom.base_url && custom.experimental_bearer_token),
        baseUrl: custom.base_url || '',
        credentialConfigured: Boolean(custom.experimental_bearer_token),
      },
      official: { authPresent: await fileExists(paths.authPath) },
      threads: {
        total: threads.length,
        custom: threads.filter((item) => item.provider === 'custom').length,
        openai: officialLeftovers.length,
        other: threads.filter((item) => !['custom', 'openai'].includes(item.provider)).length,
        officialLeftovers: officialLeftovers.slice(0, 40),
      },
      models,
      suggestedTestModel: officialLeftovers[0]?.model || currentModel,
      lastBackup,
    }
  }

  private desiredConfig(text: string, target: string, baseUrl: string, token: string): string {
    let result = replaceRootKey(text, 'model_provider', target)
    if (target === 'custom') {
      if (baseUrl) result = replaceSectionKey(result, 'model_providers.custom', 'base_url', baseUrl)
      if (token) result = replaceSectionKey(result, 'model_providers.custom', 'experimental_bearer_token', token)
    }
    return result
  }

  private async atomicWrite(path: string, text: string): Promise<void> {
    const metadata = await stat(path)
    const temp = `${path}.switchboard-${process.pid}-${Date.now()}.tmp`
    try {
      await writeFile(temp, text, { encoding: 'utf8', mode: metadata.mode })
      await chmod(temp, metadata.mode)
      await rename(temp, path)
    } finally {
      try { await unlink(temp) } catch { /* already renamed */ }
    }
  }

  private async updateRollout(path: string, threadId: string, target: string): Promise<boolean> {
    const text = await readFile(path, 'utf8')
    const newline = text.indexOf('\n')
    const first = newline < 0 ? text : text.slice(0, newline)
    const rest = newline < 0 ? '' : text.slice(newline)
    const root = asRecord(JSON.parse(first))
    const payload = asRecord(root.payload)
    if (root.type !== 'session_meta' || payload.id !== threadId) {
      throw new PanelError(`线程 ${threadId} 的 rollout 元数据不匹配`)
    }
    if (payload.model_provider === target) return false
    payload.model_provider = target
    root.payload = payload
    await this.atomicWrite(path, JSON.stringify(root) + rest)
    return true
  }

  private async backupDatabase(source: string, destination: string): Promise<void> {
    const db = new DatabaseSync(source, { readOnly: true })
    try {
      await backup(db, destination)
    } finally {
      db.close()
    }
  }

  async apply(request: ApplyRequest): Promise<ApplyResult> {
    const target = TARGETS[request.target]
    if (!target) throw new PanelError('不支持的目标通道')
    const paths = this.paths()
    const { text, config } = await this.readConfig(paths)
    const custom = config.model_providers?.custom || {}
    let baseUrl = ''
    let token = ''
    if (target === 'custom') {
      baseUrl = validateBaseUrl(request.baseUrl || custom.base_url || '')
      token = (request.token || custom.experimental_bearer_token || '').trim()
      if (token.length > 8192) throw new PanelError('QCode Key 过长')
      if (!token) throw new PanelError('尚未配置 QCode Key')
    } else if (!await fileExists(paths.authPath)) {
      throw new PanelError('官方订阅当前未登录；请先恢复 Codex 官方登录，再切换')
    }

    const nextText = this.desiredConfig(text, target, baseUrl, token)
    const configChanged = nextText !== text
    const threads = this.activeThreads(paths)
    const mismatched = threads.filter((item) => item.provider !== target)
    const skippedRunning = request.migrate ? mismatched.filter((item) => item.running) : []
    const candidates = request.migrate ? mismatched.filter((item) => !item.running) : []
    if (!configChanged && candidates.length === 0) {
      return {
        ok: true,
        noop: true,
        message: '当前已经是所选通道，没有需要修改的项目。',
        changedThreads: 0,
        skippedRunning,
        status: await this.getStatus(),
      }
    }

    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')
    let backupDir = join(paths.codexHome, 'backups', `provider-switchboard-${stamp}`)
    let suffix = 1
    while (await fileExists(backupDir)) {
      backupDir = join(paths.codexHome, 'backups', `provider-switchboard-${stamp}-${suffix}`)
      suffix += 1
    }
    await mkdir(backupDir, { recursive: true })
    await copyFile(paths.configPath, join(backupDir, 'config.toml'))
    const rolloutDir = join(backupDir, 'rollouts')
    if (candidates.length) {
      await mkdir(rolloutDir)
      for (const item of candidates) {
        await copyFile(item.rolloutPath, join(rolloutDir, `${item.threadId}.jsonl`))
      }
      await this.backupDatabase(paths.stateDb, join(backupDir, 'state_5.sqlite'))
    }

    const changedFiles: Array<{ source: string; backup: string }> = []
    let db: DatabaseSync | undefined
    let transactionOpen = false
    let committed = false
    try {
      for (const item of candidates) {
        const backupPath = join(rolloutDir, `${item.threadId}.jsonl`)
        if (await this.updateRollout(item.rolloutPath, item.threadId, target)) {
          changedFiles.push({ source: item.rolloutPath, backup: backupPath })
        }
      }
      db = new DatabaseSync(paths.stateDb)
      db.exec('BEGIN IMMEDIATE')
      transactionOpen = true
      const update = db.prepare('UPDATE threads SET model_provider = ? WHERE id = ?')
      for (const item of candidates) update.run(target, item.threadId)
      if (configChanged) await this.atomicWrite(paths.configPath, nextText)
      db.exec('COMMIT')
      transactionOpen = false
      committed = true
    } catch (error) {
      if (db && transactionOpen) db.exec('ROLLBACK')
      if (configChanged && await fileExists(join(backupDir, 'config.toml'))) {
        await copyFile(join(backupDir, 'config.toml'), paths.configPath)
      }
      for (const item of changedFiles) await copyFile(item.backup, item.source)
      throw error
    } finally {
      if (db) db.close()
    }
    if (!committed) throw new PanelError('切换事务未提交')

    const manifest = {
      appliedAt: new Date().toISOString(),
      target,
      configChanged,
      threads: candidates.map((item) => item.threadId),
      skippedRunning: skippedRunning.map((item) => item.threadId),
    }
    await writeFile(join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8').catch(() => undefined)
    return {
      ok: true,
      noop: false,
      message: `已切换到 ${target}，并迁移 ${candidates.length} 条已停止的 ORCA 会话。`,
      changedThreads: candidates.length,
      skippedRunning,
      backupDir,
      status: await this.getStatus(),
    }
  }

  async testQcode(model = ''): Promise<TestResult> {
    const paths = this.paths()
    const { config } = await this.readConfig(paths)
    if (config.model_provider !== 'custom') throw new PanelError('当前默认通道不是 QCode，请先应用 QCode')
    const custom = config.model_providers?.custom || {}
    const baseUrl = validateBaseUrl(custom.base_url || '')
    const token = custom.experimental_bearer_token || ''
    if (!token) throw new PanelError('QCode Key 未配置')
    const selectedModel = (model || config.model || '').trim()
    if (!/^[A-Za-z0-9._-]+$/.test(selectedModel)) throw new PanelError('测试模型名称无效')
    try {
      const response = await this.fetchImpl(`${baseUrl}/responses`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: selectedModel,
          input: 'Reply with exactly QCODE_PANEL_OK and nothing else.',
          max_output_tokens: 64,
          store: false,
        }),
        signal: AbortSignal.timeout(90_000),
      })
      const raw = (await response.text()).slice(0, 64_000)
      let data: unknown = {}
      try { data = JSON.parse(raw) } catch { /* handled below */ }
      if (!response.ok) {
        const error = asRecord(asRecord(data).error)
        return {
          ok: false,
          status: response.status,
          model: selectedModel,
          error: String(error.message || raw || `HTTP ${response.status}`).slice(0, 500),
        }
      }
      const text = outputText(data)
      return {
        ok: text.includes('QCODE_PANEL_OK'),
        status: response.status,
        model: selectedModel,
        text: text.slice(0, 500),
        requestId: String(asRecord(data).id || ''),
      }
    } catch (error) {
      return {
        ok: false,
        status: 0,
        model: selectedModel,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }
}

function requireFile(path: string): boolean {
  // Avoid creating an empty SQLite database when checking optional ORCA state.
  return existsSync(path)
}
