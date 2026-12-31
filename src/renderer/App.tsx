import { useEffect, useState } from 'react'
import type { ApplyResult, AutoState, ProviderId, SwitchboardStatus, TestResult } from '../shared/types'

type Notice = { kind: 'ok' | 'error' | 'work'; text: string } | null

function messageOf(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

function providerName(value: string): string {
  if (value === 'custom') return 'QCode'
  if (value === 'openai') return '官方订阅'
  return value || '未知'
}

function platformName(value: string): string {
  if (value === 'win32') return 'Windows'
  if (value === 'darwin') return 'macOS'
  if (value === 'linux') return 'Linux'
  return value
}

export default function App() {
  const [status, setStatus] = useState<SwitchboardStatus | null>(null)
  const [selected, setSelected] = useState<ProviderId>('qcode')
  const [migrate, setMigrate] = useState(true)
  const [baseUrl, setBaseUrl] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [testNotice, setTestNotice] = useState<Notice>(null)
  const [testModel, setTestModel] = useState('')
  const [auto, setAuto] = useState<AutoState | null>(null)
  const [autoBusy, setAutoBusy] = useState(false)

  async function toggleAuto(enabled: boolean) {
    if (autoBusy) return
    setAutoBusy(true)
    try {
      setAuto(await window.switchboard.setAuto(enabled))
    } catch (error) {
      setNotice({ kind: 'error', text: `自动迁移设置失败：${messageOf(error)}` })
    } finally {
      setAutoBusy(false)
    }
  }

  async function resumeAuto() {
    if (autoBusy) return
    setAutoBusy(true)
    try {
      setAuto(await window.switchboard.resumeAuto())
    } catch (error) {
      setNotice({ kind: 'error', text: `恢复自动迁移失败：${messageOf(error)}` })
    } finally {
      setAutoBusy(false)
    }
  }

  async function toggleAutoStart(enabled: boolean) {
    if (autoBusy) return
    setAutoBusy(true)
    try {
      setAuto(await window.switchboard.setAutoStart(enabled))
    } catch (error) {
      setNotice({ kind: 'error', text: `开机自启设置失败：${messageOf(error)}` })
    } finally {
      setAutoBusy(false)
    }
  }

  useEffect(() => {
    if (!window.switchboard) return
    void window.switchboard.getAuto().then(setAuto).catch(() => undefined)
    return window.switchboard.onAutoUpdate((state) => {
      setAuto(state)
      if (state.events[0]?.kind === 'migrated') void refresh()
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function refresh() {
    if (busy) return
    setBusy(true)
    try {
      if (!window.switchboard) throw new Error('请通过 Electron 应用启动，而不是直接打开 HTML')
      const next = await window.switchboard.getStatus()
      setStatus(next)
      setBaseUrl(next.qcode.baseUrl)
      setTestModel((current) => current || next.suggestedTestModel)
    } catch (error) {
      setNotice({ kind: 'error', text: `读取状态失败：${messageOf(error)}` })
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => { void refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function apply() {
    if (busy) return
    setBusy(true)
    setNotice({ kind: 'work', text: '正在备份并应用配置…' })
    try {
      const result: ApplyResult = await window.switchboard.apply({ target: selected, migrate, baseUrl, token })
      setStatus(result.status)
      setToken('')
      const skipped = result.skippedRunning.length
      const suffix = skipped ? `\n跳过 ${skipped} 条正在运行的线程。` : ''
      const warning = result.runtimeWarning ? `\n注意：${result.runtimeWarning}` : ''
      const backup = result.backupDir ? `\n备份：${result.backupDir}` : ''
      setNotice({ kind: result.runtimeWarning ? 'work' : 'ok', text: `${result.message}${suffix}${warning}${backup}` })
    } catch (error) {
      setNotice({ kind: 'error', text: `应用失败：${messageOf(error)}` })
    } finally {
      setBusy(false)
    }
  }

  async function testQcode() {
    if (busy) return
    setBusy(true)
    setTestNotice({ kind: 'work', text: '正在发起真实 QCode 请求…' })
    try {
      const result: TestResult = await window.switchboard.testQcode(testModel)
      if (result.ok) {
        setTestNotice({ kind: 'ok', text: `测试通过（HTTP ${result.status}）\n模型：${result.model}\n回复：${result.text || ''}` })
      } else {
        setTestNotice({ kind: 'error', text: `测试失败（HTTP ${result.status}）\n${result.error || result.text || '未返回预期文本'}` })
      }
    } catch (error) {
      setTestNotice({ kind: 'error', text: `测试失败：${messageOf(error)}` })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="shell">
      <header>
        <div>
          <div className="eyebrow">Cross-platform desktop console</div>
          <h1>Codex / ORCA 通道控制</h1>
          <p className="subtitle">一键切换服务商，保留当前模型、推理强度和会话上下文。</p>
        </div>
        <span className="local-badge">{status ? platformName(status.platform) : '本机'} · Electron IPC · 无监听端口</span>
      </header>

      <section className="summary" aria-label="当前状态">
        <div className="metric"><div className="label">默认通道</div><div className="value">{status ? providerName(status.defaultProvider) : '读取中…'}</div><div className="detail">{status?.defaultProvider === 'custom' ? '新线程默认走 QCode' : '检查当前 provider'}</div></div>
        <div className="metric"><div className="label">QCode 会话</div><div className="value">{status?.threads.custom ?? '—'}</div><div className="detail">provider = custom</div></div>
        <div className="metric"><div className="label">官方残留</div><div className="value">{status?.threads.openai ?? '—'}</div><div className="detail">仍可能访问官方接口</div></div>
        <div className="metric"><div className="label">模型保持</div><div className="value wrap">{status?.model || '—'}</div><div className="detail">{status?.effort ? `默认推理强度：${status.effort}` : '推理强度保持不变'}</div></div>
      </section>

      <div className="layout">
        <section className="card card-pad">
          <h2>选择要使用的通道</h2>
          <p className="section-note">应用后同步迁移已停止的 ORCA Codex 会话；正在回复的会话会跳过。</p>
          <div className="providers">
            <button className={`provider ${selected === 'qcode' ? 'selected' : ''}`} onClick={() => setSelected('qcode')} aria-pressed={selected === 'qcode'} disabled={busy}>
              <div className="provider-top"><div><span className="provider-name">QCode</span><span className="provider-code">custom → api.qcode.cc</span></div><span className="radio-dot" /></div>
              <p className="provider-desc">使用中转站额度，避免订阅号耗尽后阻塞。</p>
              <span className={`status-pill ${status?.qcode.ready ? 'ready' : 'missing'}`}>{status?.qcode.ready ? '配置完整' : '检查地址和 Key'}</span>
            </button>
            <button className={`provider ${selected === 'official' ? 'selected' : ''}`} onClick={() => setSelected('official')} aria-pressed={selected === 'official'} disabled={busy}>
              <div className="provider-top"><div><span className="provider-name">官方订阅</span><span className="provider-code">openai → api.openai.com</span></div><span className="radio-dot" /></div>
              <p className="provider-desc">切回 Codex 官方登录及订阅额度。</p>
              <span className={`status-pill ${status?.official.authPresent ? 'ready' : 'missing'}`}>{status?.official.authPresent ? '检测到登录文件' : '当前未登录'}</span>
            </button>
          </div>

          {selected === 'qcode' && <div className="settings">
            <h3>QCode 连接设置</h3>
            <div className="field"><label htmlFor="base-url">Base URL</label><input id="base-url" type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} spellCheck={false} autoComplete="off" placeholder="https://api.qcode.cc/openai" /></div>
            <p className="section-note">支持 QCode HTTPS 直连和 CC Switch 本机路由（如 http://127.0.0.1:15721/v1）。使用本机路由前，必须先在 CC Switch 中启动路由服务。</p>
            <div className="field"><label htmlFor="api-key">API Key（留空沿用当前 Key）</label><input id="api-key" type="password" value={token} onChange={(event) => setToken(event.target.value)} spellCheck={false} autoComplete="new-password" placeholder="仅在需要更换 Key 时填写" /></div>
          </div>}

          <label className="check-row"><input type="checkbox" checked={migrate} onChange={(event) => setMigrate(event.target.checked)} /><span><strong>同步迁移现有 ORCA Codex 会话</strong><br />原位修改 rollout 和 Codex 数据库，操作前自动备份；迁移后自动重启已停止回复的 Codex 子进程。</span></label>
          <div className="actions"><button className="btn btn-primary" onClick={apply} disabled={busy || !status}>一键应用</button><button className="btn" onClick={refresh} disabled={busy}>刷新状态</button></div>
          {notice && <div className={`notice show ${notice.kind}`} role="status">{notice.text}</div>}
          <p className="fine-print">切换只修改 provider，不修改模型、推理强度、业务任务或项目源码。正在回复的线程会跳过；已停止回复的线程迁移后自动重载。</p>
        </section>

        <aside className="card">
          <section className="side-section card-pad">
            <h2>自动迁移</h2>
            <p className="section-note">开启后常驻托盘：ORCA 新建的官方通道会话在回复结束后自动迁移到 QCode，无需再点“一键应用”。当前默认通道是官方订阅时不会做任何修改。</p>
            <label className="check-row"><input id="auto-migrate" type="checkbox" checked={auto?.enabled ?? false} disabled={autoBusy || !auto} onChange={(event) => void toggleAuto(event.target.checked)} /><span><strong>自动迁移新的官方通道会话</strong><br />关闭窗口后继续在托盘运行；正在回复的会话仍会等结束后再迁移。</span></label>
            <label className="check-row"><input id="auto-start" type="checkbox" checked={auto?.autoStart ?? false} disabled={autoBusy || !auto?.autoStartSupported} onChange={(event) => void toggleAutoStart(event.target.checked)} /><span>开机自动启动（仅打包版可用，默认关闭）</span></label>
            {auto?.paused && <div className="notice show error" role="status">自动迁移已连续失败暂停，请查看下方日志排除故障。<div className="actions test-action"><button className="btn" onClick={() => void resumeAuto()} disabled={autoBusy}>恢复自动迁移</button></div></div>}
            <div className="leftovers" aria-label="自动迁移日志">
              {auto?.events.length ? auto.events.slice(0, 8).map((event, index) => <div className="thread" key={`${event.at}-${index}`}>
                <div className="thread-title">{event.kind === 'migrated' ? '✅ 已自动迁移' : event.kind === 'error' ? '⚠️ 失败' : event.kind === 'paused' ? '⏸ 已暂停' : event.kind === 'started' ? '▶ 已开启' : '⏹ 已关闭'}</div>
                <div className="thread-meta">{new Date(event.at).toLocaleString()}<br />{event.message}</div>
              </div>) : <div className="empty">暂无自动迁移事件。</div>}
            </div>
          </section>
          <section className="side-section card-pad">
            <h2>连接验证</h2>
            <p className="section-note">应用 QCode 后，可用少量 token 实测所选模型。</p>
            <div className="field"><label htmlFor="test-model">测试模型</label><select id="test-model" value={testModel} onChange={(event) => setTestModel(event.target.value)}>{(status?.models || []).map((model) => <option key={model} value={model}>{model}</option>)}</select></div>
            <div className="actions test-action"><button className="btn" onClick={testQcode} disabled={busy || status?.defaultProvider !== 'custom'}>测试 QCode</button></div>
            {testNotice && <div className={`notice show ${testNotice.kind}`} role="status">{testNotice.text}</div>}
          </section>
          <section className="side-section card-pad">
            <h2>官方通道遗留线程</h2>
            <p className="section-note">这些已登记会话仍可能在重试时访问 OpenAI 官方接口。</p>
            <div className="leftovers">
              {status?.threads.officialLeftovers.length ? status.threads.officialLeftovers.map((item) => <div className="thread" key={`${item.sessionId}-${item.threadId}`}>
                <div className="thread-title">{item.title}</div>
                <div className="thread-meta">{item.model} · {item.running ? '正在运行，应用时跳过' : item.state || '已停止'}<br />{item.cwd}</div>
              </div>) : <div className="empty">没有已登记的官方 provider 遗留线程。</div>}
            </div>
          </section>
        </aside>
      </div>
      <footer><span>{status?.lastBackup ? `最近备份：${status.lastBackup}` : '修改前自动备份；重复应用不会产生变更。'}</span><span>已保存的密钥只由主进程读取，不回显到页面或写入日志。</span></footer>
    </main>
  )
}
