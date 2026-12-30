# 远程同步与发布记录

## 已完成：GitHub v1.0.0

- 仓库：`https://github.com/WasHereZero/codex-orca-switchboard`
- 可见性：**Public**（初始为 Private；完整敏感信息扫描通过并取得所有者批准后公开）
- 分支：`main`
- Release：`v1.0.0`
- 资产：源码 ZIP、Windows x64 NSIS 安装版、Windows x64 portable 便携版。
- Notion：未同步；仍需指定目标工作区并单独批准。

以下约束和检查项继续适用于后续远程操作。

## 当前约束

没有项目所有者的明确许可，不得：

- 创建 GitHub 仓库；
- 添加或修改 Git remote；
- push 代码或 tag；
- 触发 GitHub Actions；
- 将文档、备份或会话内容上传 Notion；
- 将仓库设为公开。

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
- [ ] 再取得一次“现在可以远程发送”的确认。

## Notion 方案

`docs/NOTION.md` 是导入源。只同步项目说明、任务和文档链接，不同步配置、Key、备份、完整会话正文或本机敏感路径。目标工作区和可见范围由所有者指定后再操作。
