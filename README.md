# Codex / ORCA 通道控制

跨平台本地桌面工具，用于在 **QCode（`custom`）** 与 **OpenAI 官方订阅（`openai`）** 之间切换 Codex provider，并同步迁移已停止的 ORCA Codex 会话。

## 功能

- Windows、macOS、Linux 共用一套 Electron + React + TypeScript 代码。
- 保留模型、推理强度、任务和项目文件，只修改 provider 相关字段。
- 修改 Codex 数据库和 rollout 前自动备份；失败时回滚已改文件。
- 正在运行的会话会被跳过，不在回复中途改写。
- 已保存的 API Key 只在 Electron 主进程读取，不返回 React 页面。
- 官方登录文件缺失时拒绝切到官方通道，避免制造 401。
- 无 HTTP 监听端口、无自动启动、无远程同步、无遥测。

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
5. 如有正在运行的线程，等其结束后再次应用。
6. 默认通道为 QCode 时，可点击“测试 QCode”发起一次少量 token 的真实请求。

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
- 本地 Git 不配置远程仓库；创建 GitHub 仓库、push 或发布 Notion 前必须取得项目所有者明确批准。
