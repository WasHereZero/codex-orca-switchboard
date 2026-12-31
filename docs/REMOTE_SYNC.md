# 远程同步与发布记录

## 已完成：GitHub v1.1.1（2026-12-31）

- 分支：`main`；修复提交：`f4d46d5`（重载 provider 已一致但仍驻留的已停止 Codex `app-server`，清除内存中过期登录态缓存；no-op 应用同样执行）。
- Release：`v1.1.1`；资产包含 Windows x64 NSIS 安装版和 portable 便携版，digest 已独立核验：
  - portable SHA-256 `81c4ed4ce009547f738556d7e2fde08a1429fa7c4bb6c4033fe4425941ee0e6c`（110903197 B）
  - setup SHA-256 `eeb0892bdcc4e8e62c6008c31f4b68f583ee0350067c85de43cdcabd7d52f451`（122241042 B）
- 可检索症状：从 QCode 切回官方订阅后，个别 ORCA 会话仍 `Codex isn't signed in` / `401 Missing bearer`（url=api.openai.com），而 config/rollout/索引/auth.json 均正确——驻留进程缓存过期登录态，且其 provider 已一致故旧版不重载。
- 验证：19 个单元测试、4 个 Electron/打包版 CDP 测试通过；真实卡住会话的过期驻留进程已安全清除；1.1.1 便携版已部署运行，旧 1.1.0 便携版按持续授权删除。原卡住会话经用户确认恢复正常回复。

## 已完成：GitHub v1.1.0（2026-12-31）

- 分支：`main`；功能提交：`3d3efec`（自动迁移托盘守护、单实例锁、apply 串行互斥、守护测试与可检索复发案例）。
- Release：`v1.1.0`；资产包含 Windows x64 NSIS 安装版和 portable 便携版，digest 已独立核验：
  - portable SHA-256 `ab4a3a7f31f1b74c4a1a45ca1049222e2cd53af45dab7892678abf85dcddf267`（110905836 B）
  - setup SHA-256 `66cf790172610409e679e48ab947c066afa736ae241839151335eaf99e37ef40`（122240665 B）
- 可检索症状：旧会话修好后，ORCA **每新建一个 Codex 会话**又 401 / `Codex is out of usage`——ORCA 新建会话使用其自身选择的官方账号，与全局 `config.toml` 无关；1.1.0 自动迁移守护解决该复发模式。
- 验证：17 个单元测试（含 5 个守护用例）、4 个 Electron/打包版 CDP 测试通过；真实机器已替换运行 1.1.0 便携版并开启自动迁移；单实例锁实测第二实例自动退出。
- 开机自启默认关闭（显式 opt-in）；macOS/Linux 资产由 CI 构建，未宣称真实系统验证。

## 已完成：GitHub v1.0.2（2026-12-31）

- 分支：`main`；修复提交：`f50ea44`（CC Switch 回环 HTTP 路由兼容、应用前连接预检、回归测试及故障案例）。
- Release：`v1.0.2`；资产包含 Windows x64 NSIS 安装版和 portable 便携版。
- 可检索症状：CC Switch 使用 `http://127.0.0.1:15721/v1`，旧版误报“QCode 地址必须是有效的 HTTPS 地址”，导致迁移未执行及 ORCA 旧会话继续 401。
- 验证：12 个单元测试、3 个 Electron/打包版 CDP 测试通过；npm 官方审计 0 vulnerabilities；原 ORCA 会话最终 `settled + success`。
- 项目所有者已授权后续修复在验证通过后直接提交、push 和发布 Release，详见下方持续发布授权与边界。

## 已完成：GitHub v1.0.1（2026-12-30）

- 分支：`main`；修复提交：`d74cd4a`（Windows 原位 rollout 修改、运行时安全重载、回归测试及公开故障案例）。
- Release：`v1.0.1`；资产包含 Windows x64 NSIS 安装版和 portable 便携版。
- 可检索文档：`README.md` 与 `docs/TROUBLESHOOTING.md` 覆盖 ORCA、Codex、CC Switch、QCode、401 Missing bearer、Windows EPERM rename 等实际故障关键词及复用步骤。
- 仓库描述和 topics 已补充 ORCA、Codex、CC Switch、QCode、provider-switching、troubleshooting 等检索入口。
- 验证：9 个单元测试、2 个 Electron/打包版 CDP 测试通过；npm 官方审计 0 vulnerabilities。

## 已完成：GitHub v1.0.0

- 仓库：`https://github.com/WasHereZero/codex-orca-switchboard`
- 可见性：**Public**（初始为 Private；完整敏感信息扫描通过并取得所有者批准后公开）
- 分支：`main`
- Release：`v1.0.0`
- 资产：源码 ZIP、Windows x64 NSIS 安装版、Windows x64 portable 便携版。
- Notion：未同步；仍需指定目标工作区并单独批准。

以下约束和检查项继续适用于后续远程操作。

## 持续发布授权与边界

项目所有者已于 2026-12-31 明确给出持续授权：**本仓库每次修复验证通过后，应直接提交、push `main`、创建对应 GitHub Release 并上传已验证安装包，不需要等待再次提醒或逐次确认。**例行 push 触发的 GitHub Actions 也属于该授权范围。

项目所有者同日追加持续授权：**新版本发布并在真实机器部署验证后，应直接删除 Downloads 中被取代的旧版本便携版 exe，只保留最新版；删除前确认旧版无进程占用，删除后确认新版仍在运行。**（2026-12-31 已按此删除 1.0.1 与 1.0.2，仅保留 1.1.0。）

以下操作仍需项目所有者单独许可：

- 创建新仓库或添加、修改 Git remote；
- 改变仓库可见性；
- 将文档、备份或会话内容上传 Notion；
- 上传真实配置、凭据、备份或其他敏感数据。

## 建议的 GitHub 方案

- 仓库名：`codex-orca-switchboard`
- 初始可见性：Private；敏感信息扫描通过并经所有者批准后转为 **Public**。
- 初始分支：`main`
- 首个提交包含源码、锁文件、测试、文档和 CI；不包含 `node_modules`、`release`、备份、环境文件或真实配置。
- push 后由三平台 Actions 构建，安装包先作为 workflow artifacts，不自动发布 Release。

## 推送前检查

- [ ] 所有者明确同意仓库名称和可见性。
- [ ] `git status` 干净且本地提交已确认。
- [ ] 搜索 Key、token、Authorization 和真实用户路径。
- [ ] 检查 Git 历史中是否误加入备份或测试报告。
- [ ] 其他 AI 的 P0/P1 审批已处理或明确接受剩余风险。
- [ ] 确认本次属于已授权的例行修复发布；超出上述边界时再单独询问。

## Notion 方案

`docs/NOTION.md` 是导入源。只同步项目说明、任务和文档链接，不同步配置、Key、备份、完整会话正文或本机敏感路径。目标工作区和可见范围由所有者指定后再操作。
