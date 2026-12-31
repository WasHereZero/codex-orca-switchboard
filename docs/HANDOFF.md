# 项目交接

## 当前状态

原 Windows/Python/VBS 版本保留在上级目录，未修改或删除。本目录是独立的 Electron + React + TypeScript 跨平台实现。

本地源码、锁文件、测试、打包配置、GitHub Actions 和文档均已建立。GitHub 公有仓库已创建，`main` 已推送；最新 `v1.1.1` Release 已包含 Windows 修复版安装包（历次发布记录见 `docs/REMOTE_SYNC.md`）。公开故障案例见 `docs/TROUBLESHOOTING.md`。Notion 尚未同步，仍需项目所有者单独批准。

## 已验证事实

- TypeScript 严格类型检查通过。
- 19 个 Vitest 隔离测试通过（14 项服务 + 5 项自动迁移守护）。
- Electron 生产构建通过。
- 4 个 Playwright Electron CDP 端到端测试通过，覆盖源码生产构建、打包后的 Windows EXE、打包版通过真实 UI/IPC 使用 CC Switch 回环 HTTP 路由，以及打包版开启自动迁移后新官方线程被自动迁移。
- CDP 测试断言真实 Codex 配置哈希在测试前后不变；测试通过 `SWITCHBOARD_USER_DATA` 隔离设置与单实例锁。
- Windows unpacked、NSIS 安装版和 portable 便携版均已生成，两个 EXE 使用独立文件名。
- 官方 npm 安全审计在锁定修补版间接依赖后为 0 vulnerabilities；随后完整类型、单元和 CDP 测试再次通过。
- 1.0.1 已完成真实 Windows 生产迁移：3 条已停止回复的官方残留会话切到 QCode，2 个驻留 Codex 子进程安全重载，官方残留变为 0；原 ORCA 会话随后成功回复。
- 1.0.2 已完成真实 Windows 验证：QCode 直连预检 HTTP 200，53 条已停止回复会话迁移，官方残留变为 0；原 ORCA 会话最终状态为 `settled + success`。
- 1.0.2 逻辑另完成一次复发处理：ORCA 新建的 59 条官方通道会话全部迁移（复发根因是 ORCA 新建会话使用其自身选择的官方账号，与全局 config 无关；1.1.0 自动迁移即为此设计）。
- 1.1.1 处理“切回官方订阅后个别会话仍 401”：真实案例中默认通道/rollout/索引/登录 token 均正确，唯有一个两次应用之间新起的驻留 `app-server` 缓存过期登录态；已安全重载该进程，并把“重载 provider 已一致的驻留进程”固化进每次应用。原卡住会话经用户确认恢复正常回复。
- 已补充 rollout 文件占用、文件身份与历史保持、`open` 回合保护、非 Codex 进程保护、CC Switch 回环 HTTP 路由及自动迁移守护测试；详细案例见 `docs/TROUBLESHOOTING.md`。

## 当前未验证

- macOS/Linux 真实构建和启动，只有路径测试及三平台 CI 配置。
- Windows 安装版尚未人工安装验收；打包后的 win-unpacked EXE 已通过 CDP 测试，便携版已在真实机器替换运行。
- macOS/Linux 的真实生产迁移尚未验证；Windows 1.0.1 和 1.0.2 已完成上述真实案例验证。
- 自动迁移守护在真实机器上的长时间运行稳定性（守护逻辑已通过隔离单测与打包版 E2E）。
- 开机自启注册（默认关闭，需用户显式勾选；仅打包版支持）。
- 安装包签名、公证和自动更新。

## 交接给其他 AI

1. 先读 `README.md` 和 `docs/DEVELOPMENT.md`。
2. 按 `docs/APPROVAL.md` 做 P0/P1 审批。
3. 所有实验继续使用 `tests/fixture.ts` 的临时目录，不得直接写真实配置。
4. 重构后重跑 `docs/TESTING.md` 中的测试矩阵。
5. 将审批结论、修改提交和未解决风险追加到本文件。
6. 项目所有者已持续授权：每次修复验证通过后，直接提交、push `main` 并发布对应 GitHub Release；新版本在真实机器部署验证后，直接删除 Downloads 中被取代的旧版本便携版 exe（先确认旧版无进程占用，删除后确认新版仍在运行），只保留最新版。创建新仓库、修改 remote、改变可见性、同步 Notion 或上传敏感数据仍需单独批准。

## 备份与隐私

应用备份位于用户 Codex 目录下的 `backups/provider-switchboard-*`。备份可能含凭据或会话内容，不应上传 GitHub、Notion 或普通聊天工具。`.gitignore` 排除了依赖、构建产物、测试报告和环境文件，但不替代人工检查。

## 建议的后续里程碑

- [ ] 其他 AI 完成代码审批。
- [ ] 处理 P0/P1，追加回归测试。
- [ ] Windows 安装版和便携版人工验收。
- [ ] macOS、Linux runner 构建并分别实测。
- [ ] 决定图标、签名和发布策略。
- [x] 创建 GitHub 仓库、push、发布 `v1.0.0`，并在敏感信息扫描通过后转为 Public。
- [ ] 用户批准后再将 Notion 页面同步到指定工作区。
