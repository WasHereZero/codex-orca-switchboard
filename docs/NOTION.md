# Codex / ORCA Switchboard｜Notion 项目页

> 本文件可导入 Notion。当前仅是本地 Markdown，尚未同步到任何远程工作区。

## 项目概述

**目标：** 提供 Windows、macOS、Linux 通用的 Codex/ORCA provider 切换桌面工具。

**技术：** Electron、React、TypeScript、Vite、Node SQLite、Vitest、Playwright CDP、electron-builder。

**远程状态：** GitHub 私有仓库已创建，`main` 已 push，`v1.0.0` Release 已发布；Notion 尚未同步。

## 核心能力

- [x] QCode / 官方订阅一键切换
- [x] ORCA 已停止会话批量迁移
- [x] 运行中线程跳过
- [x] 自动备份与失败回滚
- [x] 密钥不回显
- [x] Windows 目录打包、安装版和便携版生成
- [x] 单元测试和 Electron CDP 测试
- [x] 三平台 CI 配置
- [ ] macOS/Linux 真实验收
- [ ] 代码审批与重构
- [x] GitHub 私有仓库与 `v1.0.0` Release
- [ ] Notion 远程同步（待批准）

## 关键决策

1. 使用 Electron，而不是 VBS 或仅浏览器页面，保证三平台桌面体验。
2. 使用 Node 内置 SQLite，避免原生模块跨平台 ABI 问题。
3. 使用 IPC，不启动本地 HTTP 服务，减少端口和 CSRF 风险。
4. 测试只操作临时目录，Playwright CDP 驱动隐藏窗口，不用 Computer Use。
5. 远程仓库默认建议私有；备份、Key 和会话内容不得上传。

## 文档索引

- 开发：`docs/DEVELOPMENT.md`
- 交接：`docs/HANDOFF.md`
- 测试：`docs/TESTING.md`
- 审批：`docs/APPROVAL.md`
- 远程同步：`docs/REMOTE_SYNC.md`

## 审批任务

- [ ] P0：凭据与数据安全
- [ ] P0：备份和回滚正确性
- [ ] P0：测试隔离
- [ ] P1：SQLite 锁与异常注入
- [ ] P1：macOS/Linux 真实验证
- [ ] P2：模块拆分和组件化

## 发布门槛

代码审批通过、目标平台验收通过、Git 状态干净、敏感文件检查完成，并取得所有者对远程仓库可见性和推送的明确许可。
