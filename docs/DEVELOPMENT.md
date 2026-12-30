# 开发文档

## 1. 技术决策

| 项目 | 选择 | 原因 |
| --- | --- | --- |
| 桌面壳 | Electron 45 | 主流跨平台桌面运行时，Windows/macOS/Linux 行为一致 |
| UI | React 19 + TypeScript | 组件化、类型安全、便于其他 AI 审查和重构 |
| 构建 | electron-vite + Vite 8 | 同时构建 main、preload、renderer |
| SQLite | Node 22.23+ 内置 `node:sqlite` | 已实测事务与备份；避免原生模块 ABI 和跨平台重编译 |
| TOML | `smol-toml` 只用于解析 | 修改时保留原始配置文本和其他字段，不整文件重新序列化 |
| 测试 | Vitest + Playwright Electron CDP | 隔离集成测试与真实 IPC/UI 测试，不使用 Computer Use |
| 打包 | electron-builder | 生成三平台主流安装格式 |

## 2. 架构

```text
React renderer（无 Node 权限）
  │  window.switchboard（类型化 API）
  ▼
contextBridge preload（唯一 IPC 边界）
  │  status:get / provider:apply / qcode:test
  ▼
Electron main
  ├── 输入校验与错误脱敏
  ├── SwitchboardService
  │     ├── config.toml 精确字段修改
  │     ├── ORCA 活跃线程读取
  │     ├── Codex state_5.sqlite 事务
  │     ├── rollout session_meta 原位 provider 修改
  │     ├── 已停止 Codex app-server 的安全重载
  │     └── QCode Responses API 实测
  └── 配置原子写入、备份与失败补偿回滚
```

### 目录职责

- `src/main/index.ts`：窗口、安全策略、IPC 输入校验。
- `src/main/paths.ts`：三平台路径解析，保持为纯函数。
- `src/main/switchboard.ts`：业务逻辑和持久化事务。
- `src/preload/index.ts`：只暴露三个必要方法。
- `src/shared/types.ts`：main、preload、renderer 共用契约。
- `src/renderer/`：展示与用户输入；不得直接读取文件或密钥。
- `tests/fixture.ts`：临时环境构造器，所有写入限制在系统临时目录。

## 3. 必须保持的业务不变量

1. **只改 provider**：不得改变 `model`、`reasoning_effort`、项目文件、任务内容或业务分支。
2. **运行中跳过**：`lastTurn.state` 属于运行状态时，不修改该线程。
3. **先备份后写入**：配置、受影响数据库和 rollout 必须可回滚。
4. **密钥不回显**：状态 API 只返回 `credentialConfigured` 布尔值。
5. **官方登录前置检查**：`auth.json` 不存在时不得切到 `openai`。
6. **无隐式远程行为**：不得自动创建仓库、push、上传备份或添加遥测。
7. **失败不留下半套状态**：rollout 或配置写入失败时恢复已改文件，数据库事务回滚。
8. **重复应用幂等**：没有差异时不创建新备份、不写文件。
9. **原位修改 rollout**：只改首行 provider，不用 rename 替换 JSONL；回滚也不得用旧文件覆盖新追加的历史。
10. **运行时安全重载**：仅处理已停止回复的 Codex `app-server`；终止前必须核验进程身份，无法确认时只警告，不得按 PID 强行结束。

## 4. 写入顺序与回滚

1. 解析并验证目标、URL、Key、官方登录状态。
2. 枚举已登记 ORCA Codex 会话，按 native thread ID 对照 Codex 数据库。
3. 计算配置差异和可迁移线程；无差异直接返回。
4. 备份配置、受影响 rollout；使用 SQLite Online Backup API 备份数据库。
5. 逐个原位修改 rollout 第一行 `session_meta` 的 provider，其余字节和文件身份保持不变。
6. 开启 SQLite `BEGIN IMMEDIATE`，更新线程 provider。
7. 原子替换配置，再提交数据库事务。
8. 任一步失败：回滚事务、恢复原配置，并把已改 rollout 的 provider 改回原值。
9. 提交成功后，核验并重载已停止回复的 Codex `app-server`；重载失败不撤销已提交的 provider 修改，但必须显示警告。

这是一套跨文件补偿机制，不是硬件级原子事务。进程被强制终止时仍可能需要从最近备份人工恢复，后续重构可考虑加入 journal。

## 5. 安全约束

- `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。
- 禁止新窗口和未预期导航。
- renderer 使用 CSP；不得为了功能方便加入远程脚本。
- IPC 输入在 main 再校验，不能信任 renderer 类型。
- 日志不得记录 Authorization、Key、配置全文或会话正文。
- URL 只允许 HTTPS，不允许 URL 内嵌用户名、密码、查询参数。
- 测试不得省略临时路径覆盖；测试窗口通过 `SWITCHBOARD_TEST_HIDDEN=1` 隐藏。

## 6. 重构指引

适合拆分：

- 将 TOML 文本操作独立为 `config-editor.ts` 并增加 CRLF、缺字段、重复 section 测试。
- 将 SQLite 访问独立为 repository，便于加入 WAL/锁冲突重试。
- 将备份与补偿写入独立为 transaction journal。
- 将 React 页面拆成 ProviderCards、StatusMetrics、ThreadList 等纯组件。

不要在没有新增测试的情况下：

- 更换 SQLite 为原生依赖；
- 把密钥复制到 renderer 状态存储、localStorage 或日志；
- 用整库替换代替事务和备份；
- 默认迁移正在运行的会话；
- 加入自动 GitHub/Notion 上传。

## 7. 依赖与构建

依赖版本在 `package.json` 精确固定，`package-lock.json` 用于可复现安装。Node 22.23 会显示内置 SQLite 的实验警告，但相关 API 已通过本地真实测试；升级 Node 后应重跑全套测试。

`electron-builder.yml` 不配置签名证书和自动更新。签名、图标、发布渠道属于后续发布决策，不应在审批前擅自添加。
