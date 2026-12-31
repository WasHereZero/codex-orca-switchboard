# Codex / ORCA 通道控制

跨平台本地桌面工具，用于在 **QCode（`custom`）** 与 **OpenAI 官方订阅（`openai`）** 之间切换 Codex provider，并同步迁移已停止的 ORCA Codex 会话。

> **典型使用场景：**Codex 官方订阅额度耗尽后，CC Switch 已经切到 QCode，但 ORCA 原会话仍请求 `api.openai.com`，出现 `401 Missing bearer or basic authentication in header`、`Codex isn't signed in` 或 `Codex is out of usage`。本工具可以保留原会话和全部上下文，不需要新建对话。Windows 迁移 rollout 时的 `EPERM: operation not permitted, rename` 已在 1.0.1 中修复；CC Switch 本地路由 `http://127.0.0.1:15721/v1` 被 HTTPS 校验误拒的问题已在 1.0.2 中修复。
>
> **修好一次之后又复发？**ORCA **新建**的 Codex 会话使用 ORCA 自己选择的官方账号，与全局 `config.toml` 无关——所以每次新建会话都可能再次 401。1.1.0 的**自动迁移模式**常驻托盘，检测到新的官方通道会话就在回复结束后自动迁移到 QCode，连“一键应用”都不用点。
>
> **完整报错案例、根因和直接使用步骤：[ORCA Codex 401 / Windows EPERM 故障排查](docs/TROUBLESHOOTING.md)。**

## 直接使用

- **Windows：**从 [Release 页面](https://github.com/WasHereZero/codex-orca-switchboard/releases) 下载最新可用的 NSIS 安装版或 portable 便携版；便携版无需安装。
- **从源码运行：**安装 Node.js 22.23+ 和 npm 10+，执行 `npm ci`，再执行 `npm run dev`。
- **遇到 401 或 EPERM：**先阅读 [完整故障案例与排查步骤](docs/TROUBLESHOOTING.md)，不要急着删除原会话或反复点击官方 `Sign in`。

## 这个项目解决什么问题？

它解决的不是简单的“修改默认 API 地址”，而是 **ORCA 旧 Codex 会话在供应商切换后仍然使用旧通道** 的问题：

- CC Switch 已显示 QCode，但旧会话的 rollout 和 Codex SQLite 索引仍保存 `model_provider = "openai"`；
- 独立 Codex 请求已经成功，ORCA 原会话却继续报 `401 Missing bearer`，因为请求仍发往 `https://api.openai.com/v1/responses`；
- 会话显示 `settled` 后，驻留的 Codex `app-server` 仍可能缓存旧 provider；
- Windows 上，迁移工具用临时文件 `rename` 覆盖被占用的 rollout JSONL 时，可能报 `EPERM: operation not permitted, rename`；
- **ORCA 新建会话仍走官方账号**：ORCA 创建新 Codex 会话时使用它自己选择/登录的官方账号，不读全局 `config.toml` 的 provider——即使 CC Switch 和本工具都已切到 QCode，每个新会话仍可能再次 401 或提示额度耗尽；
- 用户需要修复原会话，而不是通过新建会话绕开问题。

## 实现了什么功能？

- Windows、macOS、Linux 共用一套 Electron + React + TypeScript 代码。
- **自动迁移模式（1.1.0）**：开启后常驻托盘，自动把 ORCA 新建的官方通道会话迁移到 QCode；默认通道为官方订阅时完全静默，正在回复的会话等结束后再迁移；失败指数退避、连败 3 次暂停并通知，可一键恢复；自动备份只保留最近 20 份。
- **驻留进程缓存清理（1.1.1）**：每次应用（含无变更应用）都会重载 provider 已一致但仍驻留、已停止回复的 Codex `app-server`，清除其内存中缓存的过期登录态/旧通道，修复“切回官方订阅后个别会话仍 `Codex isn't signed in` / 401”的问题；不写文件、不建备份。
- **单实例锁（1.1.0）**：同一时间只允许一个实例运行，防止新旧版本同时改写配置。
- 保留原会话 ID、全部对话历史、模型、推理强度、任务和项目文件，只修改 provider 相关字段。
- 修改 Codex 数据库和 rollout 前自动备份；失败时回滚已改 provider。
- rollout 仅原位修改首行 provider，Windows 文件被占用时也不通过 rename 替换文件。
- 支持 QCode HTTPS 直连和 CC Switch 本机 HTTP 路由；HTTP 仅限回环地址，路由未启动时在任何写入前停止。
- 正在运行的会话会被跳过，不在回复中途改写；已停止回复的 Codex 子进程会在迁移后安全重启以加载新通道。
- 已保存的 API Key 只在 Electron 主进程读取，不返回 React 页面。
- 官方登录文件缺失时拒绝切到官方通道，避免制造 401。
- 无 HTTP 监听端口、无远程同步、无遥测；开机自启默认关闭，仅在用户显式勾选后注册（便携版注册真实 exe 路径）。

## English problem summary

**Codex ORCA Switchboard** migrates existing ORCA Codex conversations between OpenAI and QCode/custom OpenAI-compatible providers without losing chat history. It is designed for cases where CC Switch already uses QCode but an old ORCA thread still calls `api.openai.com` and returns `401 Missing bearer authentication`. Version 1.0.1 fixes Windows `EPERM rename` failures by patching only the rollout provider field in place, updating the Codex SQLite index transactionally, skipping active turns, and safely reloading settled Codex app-server processes. Version 1.0.2 accepts CC Switch loopback HTTP routing such as `http://127.0.0.1:15721/v1`, while retaining HTTPS-only validation for remote hosts and checking local route connectivity before any write. Version 1.1.0 adds an **auto-migration tray daemon**: ORCA creates every new Codex session with its own selected official account regardless of the global `config.toml`, so 401 errors keep recurring on new threads; the daemon watches the ORCA/Codex SQLite directories (plus a poll fallback), and whenever the default provider is QCode it automatically migrates newly created official-provider threads through the exact same backup/transaction/in-place-write path as the manual button — skipping running turns, backing off on failures, pausing after three consecutive failures, keeping only the last 20 auto backups, and enforcing a single-instance lock so two app copies can never race on the same config. Optional login-item auto-start is off by default and explicitly opt-in. Version 1.1.1 closes a residual gap: after switching back to the official subscription, one session may still report `Codex isn't signed in` / `401 Missing bearer` even though the config, rollout, SQLite index and `auth.json` are all correct, because a resident Codex `app-server` cached an expired login state in memory and its on-disk provider already matched the target so it was never reloaded; every apply now also reloads settled resident app-servers whose provider already matches (including a no-op apply), clearing the stale cache without writing files or creating backups.

See the bilingual [ORCA Codex 401 / Windows EPERM troubleshooting guide](docs/TROUBLESHOOTING.md) for symptoms, root causes, and a reusable repair algorithm.

## 环境要求

- Node.js **22.23.0 或更高版本**（内置 SQLite 与备份 API 已在此版本实测）。
- npm 10 或更高版本。
- 构建 macOS 安装包需 macOS 构建环境；Linux 安装包建议由 Linux 构建环境生成。

## 本地开发

```sh
npm ci
npm run dev
```

## 构建安装包

```sh
npm run dist
```

产物位于 `release/`：

| 平台 | 配置产物 |
| --- | --- |
| Windows | NSIS 安装版、便携版 |
| macOS | DMG、ZIP |
| Linux | AppImage、DEB |

当前开发机只实际构建 Windows 产物；另外两种平台由 `.github/workflows/build.yml` 中的对应系统 runner 构建。未签名安装包可能触发系统安全提示，发布前应由项目所有者决定是否签名。

## 使用

1. 查看当前默认通道、模型及官方 provider 遗留线程数。
2. 选择 QCode 或官方订阅。
3. QCode 可修改 Base URL；Key 留空表示沿用已保存值。
4. 保持“同步迁移现有 ORCA Codex 会话”开启，点击“一键应用”。
5. 工具会跳过正在回复的线程，并安全重载已停止回复的 Codex 子进程；如有驻留线程被跳过，等其结束后再次应用。
6. 回到原 ORCA 会话继续，不需要新建会话；默认通道为 QCode 时，也可点击“测试 QCode”发起一次少量 token 的真实请求。
7. **想彻底免手动：**在右侧“自动迁移”面板打开开关。之后 ORCA 新建的官方通道会话会在回复结束后自动迁移到 QCode；关闭窗口会收进托盘继续守护，迁移结果通过系统通知和面板日志展示。切回官方订阅作为默认通道时，自动迁移完全静默。可选勾选“开机自动启动”（默认关闭）。

## 默认数据位置

| 数据 | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Codex | `~/.codex` | `~/.codex` | `~/.codex` |
| ORCA 数据库 | `%APPDATA%/orca/agent-session-domain.db` | `~/Library/Application Support/orca/agent-session-domain.db` | `${XDG_CONFIG_HOME:-~/.config}/orca/agent-session-domain.db` |

测试可通过 `SWITCHBOARD_CODEX_HOME` 和 `SWITCHBOARD_ORCA_DB` 指向临时目录；生产使用不需要设置环境变量。

## 测试

```sh
npm run typecheck
npm run test:unit
npm run test:e2e
```

测试使用临时伪数据库、伪 rollout 和伪 Key。Electron 端到端测试由 Playwright 通过 CDP 驱动隐藏窗口，不使用 Computer Use，并断言真实 `config.toml` 的哈希在测试前后不变。详见 [测试文档](docs/TESTING.md)。

## 文档

- [故障案例：ORCA Codex 401 / Windows EPERM rename](docs/TROUBLESHOOTING.md)
- [开发文档](docs/DEVELOPMENT.md)
- [交接文档](docs/HANDOFF.md)
- [测试文档](docs/TESTING.md)
- [其他 AI 审批清单](docs/APPROVAL.md)
- [Notion 导入页](docs/NOTION.md)
- [远程同步计划](docs/REMOTE_SYNC.md)

## 边界与注意事项

- 备份可能包含会话正文和配置中的凭据，应按敏感文件保护。
- 本工具不提供“安全擦除”，也不会清理历史备份或无关 rollout。
- ORCA 正在运行且线程状态无法确认时，先停止相关回合再迁移。
- 本项目已配置公开 GitHub 远程仓库；创建仓库、push、发布 Release 或同步到其他平台前，仍须取得项目所有者明确批准。
