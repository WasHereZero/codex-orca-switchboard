# Changelog

## 1.0.2 - 2026-12-31

- 修复 CC Switch 本地路由地址 `http://127.0.0.1:15721/v1` 被误判为无效 HTTPS 地址的问题。
- 仅对 `127.0.0.1`、`localhost` 和 `::1` 允许 HTTP；远程地址及伪装成回环主机名的地址仍强制 HTTPS。
- 应用本机 HTTP 路由前执行 TCP 连接预检；路由未启动时给出 CC Switch 启动提示，并在任何备份或配置/会话写入之前停止。
- 新增真实回环监听、路由连接失败零写入、非回环 HTTP 与欺骗性主机名回归测试。

## 1.0.1 - 2026-12-30

- 修复 Windows 上 ORCA/Codex 仍占用 rollout 时，一键应用因 rename 覆盖而报 EPERM 的问题。
- rollout 改为只原位修改首行 provider 字段，保留文件身份和全部会话历史。
- 回滚时只恢复 provider，不再用旧备份覆盖可能已追加的会话内容。
- 将 open 回合纳入运行中保护。
- 迁移后仅重启已停止回复的 Codex app-server 子进程；无法验证进程身份时不执行终止并显示警告。
- 新增文件占用、文件身份、历史保持、open 回合跳过及进程身份保护测试。
- README 与 `docs/TROUBLESHOOTING.md` 增加可检索的 ORCA Codex 401、CC Switch/QCode 旧会话及 Windows EPERM 真实案例和复用步骤。

## 1.0.0 - 2026-12-29

- 新增 Electron + React + TypeScript 跨平台实现。
- 支持 QCode 与 OpenAI 官方 provider 切换。
- 支持 ORCA 已停止 Codex 会话迁移、运行中线程跳过。
- 新增配置、SQLite 和 rollout 备份及失败回滚。
- 新增密钥不回显、官方登录前置检查和 QCode 实测。
- 新增 Vitest 隔离测试和 Playwright Electron CDP 测试。
- 新增 Windows/macOS/Linux 打包配置与 GitHub Actions。
- 新增开发、交接、测试、审批、Notion 和远程同步文档。
