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
- Windows `EPERM: operation not permitted, rename` while replacing a locked rollout JSONL file.

Version 1.0.1 patches only the rollout provider field in place, updates the SQLite index transactionally, skips active turns, and safely reloads settled Codex app-server processes after validating their identity.
