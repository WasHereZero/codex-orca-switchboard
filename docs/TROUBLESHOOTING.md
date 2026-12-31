# ORCA Codex 切换 QCode 后仍 401 / Windows EPERM rename：故障案例与修复

本文记录一个可复用的真实故障案例，供遇到相同问题的用户、开发者和其他 AI 检索。

**本项目的作用不是单纯修改 CC Switch 的默认供应商，而是在不丢失原对话的前提下，迁移 ORCA 中已经存在的 Codex 会话，并处理 Windows 文件占用及驻留进程缓存。**

## 1. 可以通过这些现象识别问题

场景通常如下：

1. OpenAI Codex 官方订阅额度耗尽，或出现 `Codex is out of usage`。
2. 用户已经在 CC Switch 中切换到 QCode，当前配置也显示 `model_provider = "custom"`。
3. 新建的独立 Codex 请求可以成功，但 ORCA 中原来的会话仍然失败。
4. 用户希望继续使用原会话，而不是新建对话或丢失上下文。

ORCA 可能显示：

```text
Codex isn't signed in.
```

Details 中的典型错误为：

```text
401 Unauthorized: Missing bearer or basic authentication in header
url: https://api.openai.com/v1/responses
```

另一个 Windows 特有故障发生在迁移工具尝试覆盖会话文件时：

```text
EPERM: operation not permitted, rename
...rollout-....jsonl.switchboard-....tmp
...rollout-....jsonl
```

这些现象容易让人误以为 QCode 地址或 API Key 配错了。实际上，**全局配置正确并不代表已有会话已经切换。**

**修好之后又复发（1.1.0 解决的场景）：**如果旧会话已修复，但 ORCA 里**每新建一个 Codex 会话**又出现同样的 401 或 `Codex is out of usage`，这不是修复失效——ORCA 新建会话时使用它自己选择/登录的官方账号，**不读全局 `config.toml` 的 provider**。另外，如果报错文案仍是旧版的“QCode 地址必须是有效的 HTTPS 地址”，先确认你运行的不是 Downloads 里的旧版本便携版：1.0.2+ 的 Base URL 输入框下方有“支持 CC Switch 本机路由”说明文字，且 1.1.0 起有单实例锁，旧新两个实例不能同时运行。

## 2. 根因：同一个问题可能有多个层面

### 2.1 已有会话保存了自己的 provider

CC Switch 修改的是当前 Codex 配置，但已有会话还可能在两处保存旧值：

- rollout JSONL 第一行 `session_meta.payload.model_provider`；
- Codex `state_5.sqlite` 数据库 `threads.model_provider` 索引。

如果两处仍为 `openai`，恢复旧会话时就可能继续访问 OpenAI 官方接口，即使当前全局配置已经是 QCode `custom`。

### 2.2 已停止回复的 Codex 子进程仍可能驻留

ORCA 中的会话显示 `settled`，只表示当前回复已经结束，不代表对应的 Codex `app-server` 子进程已经退出。

驻留进程可能继续持有旧会话状态和旧 provider。只修改磁盘文件而不重载该进程，点击“继续”后仍可能重复旧的 401。

### 2.3 Windows 不允许用 rename 覆盖某些被占用的 rollout 文件

旧实现为了修改一个字段，采用以下步骤：

1. 把完整 rollout 写到临时文件；
2. 用 `rename(temp, original)` 替换原文件。

当 ORCA/Codex 仍持有原文件时，Windows 可能返回 `EPERM`。这不是 QCode 连接错误，而是本地文件替换方式不适配 Windows 的占用语义。

### 2.4 CC Switch 本地路由被 HTTPS-only 校验误拒

CC Switch 的 Codex 路由模式会把 live 配置写成：

```text
http://127.0.0.1:15721/v1
```

这是官方支持的本机路由地址，真实上游 Key 由 CC Switch 在转发时注入。1.0.1 及更早版本一刀切要求 HTTPS，因此会出现：

```text
应用失败：QCode 地址必须是有效的 HTTPS 地址，且不能携带凭据或查询参数
```

此时迁移尚未执行，旧会话仍可能请求 `api.openai.com` 并报 401。1.0.2 仅允许 `127.0.0.1`、`localhost`、`::1` 使用 HTTP；其他主机仍强制 HTTPS。应用前还会探测本机端口，服务未启动时提示先在 CC Switch 启动路由，且不写入配置或会话。

如果当前供应商是 Responses 原生直连，则不需要开启本地路由，使用其远程 HTTPS Base URL 即可。不要为了绕过校验，把一个当前未监听的回环地址填进去。

### 2.5 ORCA 新建会话不读全局配置，问题会随新会话复发

CC Switch 和本工具修改的都是 Codex 全局配置与**已存在**会话的元数据。但 ORCA **创建新 Codex 会话**时，用的是 ORCA 自己选择/登录的官方账号通道，与 `config.toml` 里的 `model_provider` 无关。因此：

- 修复完旧会话后，新建的会话仍可能 `model_provider = "openai"`，再次 401 或提示额度耗尽；
- 这不是配置被改回去了，也不是修复失效，而是每个新会话都要再迁移一次。

1.1.0 的**自动迁移模式**就是为此设计：常驻托盘监听 ORCA/Codex 数据库变更（含轮询兜底），只要当前默认通道是 QCode，就在会话回复结束后自动执行与手动按钮完全相同的迁移；默认通道是官方订阅时完全静默，不会跟用户的显式选择“打架”。

### 2.6 切回官方订阅后，个别会话仍“未登录”401（驻留进程缓存过期登录态）

另一个复发场景：**从 QCode 切回官方订阅后，大部分会话正常，但某一个仍报 `Codex isn't signed in` / `401 Missing bearer`**，且 Details 的 url 是 `https://api.openai.com/v1/responses`。

排查时会发现磁盘上一切都对：`config.toml` 的 `model_provider = "openai"`、该会话 rollout 首行和 Codex 索引也都是 `openai`、`auth.json` 存在且 access_token 未过期。问题出在**那个会话对应的驻留 Codex `app-server` 进程把一份过期/失效的登录态缓存在内存里**（例如 `id_token` 已过期），于是它发请求时不带 Authorization 头，被 OpenAI 拒为 401。新起的进程会用 refresh_token 自动续期，所以别的会话正常。

为什么旧版工具没修好它：旧版只重载“本次被迁移的线程”的驻留进程。这个会话的 provider 早已是 `openai`（上一次应用就迁好了），不在本次候选里；而它当前这个驻留进程偏偏是在两次应用之间被 ORCA 新起的，落进了空档，从未被重载。

**1.1.1 的修复**：每次应用都会额外重载“provider 已一致、已停止回复、仍驻留”的 Codex `app-server`，清掉内存里的旧登录/旧通道缓存；即使是一次无变更的应用也会做这一步。所以遇到这种卡住的会话，直接再点一次“一键应用”即可，无需新建会话或重新登录。该重载不写文件、不建备份，只处理已停止回复且身份核验为 Codex `app-server` 的进程。

## 3. 直接使用本项目修复

### 适用前提

- ORCA 中已有 Codex 会话需要保留；
- 目标自定义供应商已经配置好 Base URL 和 API Key；
- 当前没有需要中途修改的活动回复。正在回复的线程会被工具自动跳过。

### 操作步骤

1. 启动 **Codex ORCA Switchboard**。
2. 选择 **QCode**。
3. 检查 Base URL：直连使用供应商提供的 HTTPS 地址；CC Switch 路由模式可使用 `http://127.0.0.1:15721/v1`，但必须先在 CC Switch 启动路由服务。
4. API Key 留空可沿用本机已经保存的 Key；只有需要更换时才填写。
5. 保持 **同步迁移现有 ORCA Codex 会话** 开启。
6. 点击 **一键应用**。
7. 查看结果：官方 provider 残留数应变为 `0`，正在回复的线程如有跳过会单独列出。
8. 回到 ORCA 的原会话继续，不需要新建对话，也不需要点击 `Sign in`。
9. 如需验证连接，可点击 **测试 QCode**，用少量 token 检查所选模型。

应用会自动备份配置、受影响 rollout 和 SQLite 数据库。备份可能包含凭据及会话正文，**不要上传备份到公开仓库或聊天工具**。

### 免手动：开启自动迁移（1.1.0+）

1. 先按上面步骤完成一次“一键应用”，确认默认通道已是 QCode。
2. 在右侧“自动迁移”面板打开 **自动迁移新的官方通道会话** 开关。
3. 之后 ORCA 新建的官方通道会话会在回复结束后自动迁移；关闭窗口会收进托盘继续守护，结果通过系统通知和面板日志展示。
4. 连续失败 3 次会自动暂停并通知（例如本机路由未启动），排障后点“恢复自动迁移”。
5. 自动迁移产生的备份只保留最近 20 份；你手动应用产生的备份不受影响。
6. 可选勾选“开机自动启动”（默认关闭）。想暂时回到官方订阅，直接用主界面切回官方即可，自动迁移会完全静默。

## 4. 给其他 AI / 开发者的可复用修复算法

如果不使用本项目的 UI，实现同类工具时应遵循以下顺序：

1. **读取并验证状态**：对照 ORCA 会话的 native thread ID、Codex 索引和 rollout 第一行，不能只检查 `config.toml`。
2. **保护活动回合**：`open`、`running`、`working`、`replying`、`queued`、`started`、`in_progress` 等状态不得迁移。
3. **先备份**：保存配置、受影响 rollout，并使用 SQLite Online Backup API 备份数据库。
4. **原位修改 rollout**：只改第一行 provider 字段，不用临时文件 rename 覆盖整个 JSONL，不改会话 ID、模型、推理强度或历史内容。
5. **事务更新索引**：在 SQLite 事务中把对应 `threads.model_provider` 改为目标 provider。
6. **失败补偿**：回滚数据库和配置；rollout 只恢复 provider，不用旧备份覆盖可能已经追加的新历史。
7. **安全重载运行时**：仅对已经停止回复的会话处理驻留进程；先确认进程确实是 Codex `app-server`，再发送终止信号，让 ORCA 下次按新配置启动。无法确认身份时不要结束进程，应向用户显示手动重载警告。
8. **验证真实原会话**：确认磁盘和索引均为目标 provider 后，还应验证原 ORCA 会话能够完成一次新回复，不能只用独立 CLI 成功代替原会话验证。

### 不建议采用的做法

- 只修改 `config.toml`，然后断言所有旧会话都已恢复；
- 为绕过问题而要求用户新建会话；
- 对整个 rollout 执行全局字符串替换；
- 用旧备份覆盖正在追加的会话文件；
- 不核验进程身份就按 PID 强制结束进程；
- 把真实 API Key、`auth.json`、配置全文或会话备份写入日志和公开 issue。

## 5. 本案例的实现与验证结果

项目在 **1.0.1** 中加入了以下修复：

- rollout 改为原位修改 provider，不再通过 rename 替换文件；
- 保留 rollout 文件身份和首行之外的全部字节；
- 回滚只恢复 provider；
- `open` 回合纳入运行中保护；
- 迁移后仅重载已停止回复的 Codex 子进程；
- 终止进程前校验 Codex `app-server` 身份，无法确认时不终止并给出警告。

在 Windows、ORCA 1.4.x、Codex CLI 0.180.0 的真实案例中：

- 3 条官方 provider 残留会话被迁移到 QCode；
- 2 个已停止回复但仍驻留的 Codex 子进程被安全重载；
- 官方 provider 残留数变为 `0`；
- 原 ORCA 会话随后成功完成回复；
- 未再出现本次的 `EPERM rename`；
- TypeScript 类型检查、9 个 Vitest 单元测试和 2 个 Electron/打包版 CDP 端到端测试全部通过。

测试覆盖文件保持打开时的原位修改、文件身份不变、历史内容不变、重复应用幂等、活动回合跳过以及非 Codex 进程保护。测试数据使用临时伪配置和伪 Key，不会把真实凭据写入测试输出。

**1.0.2** 修复了 CC Switch 本机路由 `http://127.0.0.1:15721/v1` 被 HTTPS-only 校验误拒的问题（仅回环地址允许 HTTP，应用前 TCP 预检），并在真实环境迁移了 53 条会话。

**1.1.0** 针对“ORCA 新建会话复发 401”的场景（真实环境中先后出现 53 条、59 条官方通道会话）加入自动迁移守护：监听数据库目录 + 10 秒轮询兜底 + 2 秒防抖，完全复用手动应用的备份/事务/原位写入/回滚/安全重载路径；默认官方通道时静默、运行中跳过、失败指数退避、连败 3 次暂停、自动备份保留 20 份、单实例锁防止新旧实例并发写配置。测试扩展到 17 个单元测试和 4 个 Electron/打包版 CDP 端到端测试（含“开启自动迁移后插入新官方线程自动完成迁移”），全部在 Windows 实测通过。

**1.1.1** 修复“切回官方订阅后个别会话仍 401”的驻留进程缓存空档：真实案例中默认通道、rollout、索引、登录 token 全部正确，唯独一个在两次应用之间新起的驻留 `app-server` 缓存了过期登录态。修复后每次应用（含无变更应用）都会重载 provider 已一致但仍驻留的已停止 Codex 进程。单元测试增至 19 个，4 个打包版 CDP 端到端测试在 Windows 实测通过。真实卡住会话的过期驻留进程被安全清除后，原会话经用户确认恢复正常回复。

## 6. 适用边界

- 本工具处理的是 **provider 元数据、Windows 文件占用和驻留进程缓存**，不能修复错误的 Base URL、失效 Key、余额不足或供应商服务端故障。
- 如果切换到 QCode 后 Details 显示的是 QCode 域名而不是 `api.openai.com`，应继续检查该域名的 HTTP 状态和供应商账户，不要重复迁移 provider。
- macOS 和 Linux 有路径处理及 CI 构建配置，但本文的真实生产案例是在 Windows 上验证的。
- 本项目不是 OpenAI、ORCA、CC Switch 或 QCode 的官方产品；使用前仍应备份重要数据。

## 7. 英文检索说明 / English problem summary

**Codex ORCA Switchboard** migrates existing ORCA Codex threads between the OpenAI official provider and an OpenAI-compatible custom provider such as QCode, without creating a new conversation or losing chat history.

It addresses these specific problems:

- CC Switch is already using QCode, but an existing ORCA Codex thread still requests `https://api.openai.com/v1/responses`;
- `Codex isn't signed in` and `401 Unauthorized: Missing bearer or basic authentication in header` after a provider switch;
- stale `model_provider = "openai"` values in rollout JSONL and `state_5.sqlite`;
- settled ORCA sessions whose resident Codex `app-server` still caches the previous provider;
- Windows `EPERM: operation not permitted, rename` while replacing a locked rollout JSONL file;
- CC Switch loopback routing `http://127.0.0.1:15721/v1` rejected by an HTTPS-only validator;
- **the 401 keeps coming back on every newly created ORCA Codex session** (`Codex is out of usage`), because ORCA creates new sessions with its own selected official account and ignores the global `config.toml` provider.

Version 1.0.1 patches only the rollout provider field in place, updates the SQLite index transactionally, skips active turns, and safely reloads settled Codex app-server processes after validating their identity. Version 1.0.2 allows HTTP only for loopback hosts and probes the local route before any write. Version 1.1.0 adds an auto-migration tray daemon that watches the ORCA/Codex SQLite directories and automatically migrates newly created official-provider threads whenever the default provider is QCode — same backup/transaction/in-place-write path as the manual button, skipping running turns, exponential backoff, pause after three consecutive failures, retention of the last 20 auto backups, and a single-instance lock so two app copies can never race on the same config. Version 1.1.1 fixes a residual gap where, after switching back to the official subscription, one session still shows `Codex isn't signed in` / `401 Missing bearer` even though `config.toml`, the rollout, the SQLite index and `auth.json` are all correct: a resident Codex `app-server` (often spawned between two applies) cached an expired login state in memory, and because its on-disk provider already matched the target it was never reloaded. Every apply now also reloads settled resident app-servers whose provider already matches — including a no-op apply — clearing the stale in-memory auth/provider cache without writing files or creating backups.
