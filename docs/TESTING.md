# 测试文档

## 原则

- **零真实写入**：测试数据全部位于系统临时目录。
- **真实 IPC**：E2E 不 mock Electron 主进程，使用生产构建和真实 `SwitchboardService`。
- **无 Computer Use**：Playwright Electron 通过 Chrome DevTools Protocol（CDP）驱动隐藏窗口。
- **真实配置对照**：E2E 在测试前后计算用户真实 `config.toml` 的 SHA-256，必须一致。
- **网络隔离**：单元测试中的外部 QCode 请求使用注入的伪 fetch；本机路由测试使用临时 TCP 回环监听，不访问外部网络；E2E 不点击真实 QCode 测试按钮。

## 已执行命令

| 命令 | 覆盖 | 本地结果 |
| --- | --- | --- |
| `npm run typecheck` | 全部 TypeScript 严格类型检查 | 通过 |
| `npm run test:unit` | 19 项隔离测试（14 项服务 + 5 项自动迁移守护） | 19/19 通过 |
| `npm run build` | main、preload、renderer 生产构建 | 通过 |
| `npm run test:e2e` | 源码版与打包 EXE 的 Electron CDP + 真实 IPC/UI，包括 CC Switch 回环 HTTP 路由与自动迁移守护 | 4/4 通过 |
| `npm run pack` | Windows unpacked 打包 | 通过 |
| `npm run dist` | Windows NSIS 安装版与 portable 便携版分别生成 | 通过 |
| Windows 真实生产迁移 | 3 条已停止回复的官方残留会话迁移到 QCode | 2 个驻留 Codex 子进程安全重载；官方残留 0；原 ORCA 会话随后成功回复 |
| Windows 真实生产迁移（1.0.2） | QCode 直连预检及 53 条已停止回复会话迁移 | 预检 HTTP 200；1 个驻留子进程安全重载；官方残留 0；原 ORCA 会话最终状态 `settled + success` |
| Windows 真实生产修复（1.1.1） | 切回官方订阅后个别会话缓存过期登录态仍 401 | 核验身份后安全重载该驻留 `app-server`；原卡住会话经用户确认恢复正常回复 |
| `npm ci --registry=https://registry.npmjs.org` | 官方地址锁文件、干净可复现安装 | 348 packages；0 vulnerabilities |
| `npm audit --registry=https://registry.npmjs.org` | 全部直接与间接依赖 | 0 vulnerabilities |

## 单元测试明细

1. QCode 应用后配置和 rollout 均为 `custom`，模型及 High 推理强度保持不变。
2. 正在运行的线程保持原 provider，并出现在 skipped 列表。
3. 配置、数据库和受影响 rollout 均生成备份。
4. 重复应用返回 no-op，不增加备份。
5. 官方登录文件缺失时，在任何写入前拒绝切换。
6. 后一个 rollout 元数据异常时，前一个已修改 rollout 被恢复，数据库和配置不变。
7. 状态 API 和测试 API 返回值不包含伪 Key。
8. Windows/macOS/Linux ORCA 路径解析符合平台约定。
9. rollout 在另一文件句柄保持打开时仍能原位修改，文件身份和首行后的历史不变，不遗留临时替换文件。
10. 已停止回复的 Codex `app-server` 会安全重载；`open` 回合被视为运行中并跳过。
11. 非 Codex 或无法确认身份的进程不会被终止，并返回手动重载警告。
12. CC Switch 回环 HTTP 路由在真实临时 TCP 监听可连接时允许应用。
13. 本机路由连接失败时，在备份、配置、数据库和 rollout 写入之前停止。
14. 非回环 HTTP 及 `127.0.0.1.evil.invalid` 一类欺骗性主机名被拒绝，且不触发连接探测。
15. 变更应用中，provider 已一致但仍驻留的已停止 Codex `app-server` 与被迁移线程的进程一并被重载。
16. 无变更（no-op）应用也会重载缓存旧登录态的驻留进程，且不写文件、不创建备份。

其中部分断言合并在同一个测试用例中，因此服务测试计数为 14，而不是断言数量。

### 自动迁移守护测试（1.1.0，5 项）

17. 默认通道为 QCode 时，新插入的官方通道线程被自动迁移，并产生 `migrated` 事件。
18. 默认通道为官方订阅时完全静默，不迁移、不产生 `migrated` 事件。
19. 运行中的回合先跳过，回合结束（`settled`）后自动完成迁移。
20. 本机路由不可达时连续失败 3 次自动暂停，期间配置零写入；`resume` 后恢复。
21. 自动备份超出保留上限时只清理守护自己记录的备份，用户手动备份不受影响。

守护测试使用毫秒级轮询/防抖/退避参数加速，生产默认值为 10s 轮询、2s 防抖、5s 起步指数退避。

## Electron CDP 测试

测试启动生产构建的 Electron，注入：

- `SWITCHBOARD_CODEX_HOME=<临时目录>`
- `SWITCHBOARD_ORCA_DB=<临时数据库>`
- `SWITCHBOARD_TEST_HIDDEN=1`（同时抑制系统通知，避免测试弹真实桌面通知）
- `SWITCHBOARD_USER_DATA=<临时 userData>`（隔离设置文件与单实例锁，用例之间及与用户正在运行的实例互不冲突）

随后验证：

- 页面标题与真实状态加载；
- 页面无 Node `require` 权限；
- 点击“一键应用”后真实临时配置改变；
- 打包版通过真实 UI/IPC 使用 CC Switch 回环 HTTP 地址成功应用；
- 打包版开启“自动迁移”后，插入新的官方通道线程即被自动迁移（无需点击应用），事件日志出现“已自动迁移”，关闭开关后恢复正常退出行为；
- 运行中线程被跳过；
- 再次点击显示无变更；
- 浏览器 `pageerror` 和 `console.error` 均为空；
- 用户真实配置文件哈希不变。

## 尚未覆盖

- macOS 和 Linux 的真实 UI/安装包启动；当前只有路径单测和 CI 构建配置。
- ORCA 数据库被另一进程独占、磁盘满、断电等故障注入。
- 真实官方订阅登录与切换；当前机器没有官方登录文件。
- QCode 长连接在真实生产环境中的长时间稳定性。
- 安装包签名、公证、自动更新和系统安全提示。

这些项目必须在交接文档中保持“未验证”，不能用单元测试推断为已通过。

## 手工验收清单

- [ ] 在目标系统启动应用，平台名称正确。
- [ ] 状态页不显示完整 Key。
- [ ] 选择 QCode，应用后当前 provider 和遗留线程数符合预期。
- [ ] 原 ORCA 会话能继续回复，无 401/402。
- [ ] 重复应用无副作用。
- [ ] 关闭应用后无监听端口；自动迁移关闭时无后台进程，开启时按设计保留托盘守护（托盘菜单可退出）。
- [ ] 备份目录权限符合本机敏感文件要求。
