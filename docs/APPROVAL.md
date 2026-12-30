# 其他 AI 审批与重构清单

## 审批目标

请审查本项目是否适合在真实 Codex/ORCA 配置上使用，重点找出可能导致凭据泄露、数据损坏、错误迁移、远程泄露或跨平台失败的问题。不要只检查代码风格。

## 优先级

### P0：必须阻止发布

- 密钥、Authorization、配置全文或会话正文进入 renderer 持久化、日志、错误上报或远程请求。
- 未备份就修改真实数据库/rollout，或失败后没有恢复路径。
- 正在运行的会话被强制迁移。
- 测试可以直接写用户真实目录。
- 未经用户同意创建远程仓库、push、上传 Notion 或添加遥测。
- Electron renderer 获得 Node、文件系统或任意 IPC 能力。

### P1：建议合并前解决

- SQLite 锁冲突、磁盘满、进程中断的补偿不足。
- 配置 TOML 对重复 section、CRLF、无尾换行的处理不完整。
- ORCA `lastTurn` 缺失或状态未知时，运行判断过于乐观。
- 大批量 rollout 全文件读入造成内存压力。
- macOS/Linux 只构建但没有真实启动验证。

### P2：可维护性

- `switchboard.ts` 职责较多，可拆分配置编辑、存储、备份事务。
- React 主组件可拆成纯展示组件。
- 可增加结构化日志，但必须默认脱敏且不得记录正文。

## 必守不变量

见 [开发文档第 3 节](DEVELOPMENT.md#3-必须保持的业务不变量)。任何重构都必须保留这些行为并补充失败测试。

## 建议审批顺序

1. `src/main/index.ts`：Electron 与 IPC 攻击面。
2. `src/preload/index.ts`、`src/shared/types.ts`：最小权限和数据契约。
3. `src/main/switchboard.ts`：备份、写入顺序、回滚、错误路径。
4. `tests/fixture.ts`：确认不可能写真实目录。
5. `tests/unit/`、`tests/e2e/`：验证负例、幂等和真实配置哈希。
6. `electron-builder.yml`、`.github/workflows/`：三平台构建与发布边界。
7. renderer UI 和文档一致性。

## 建议输出格式

```text
结论：通过 / 有条件通过 / 不通过
P0：按文件和行号列出
P1：按风险与复现条件列出
P2：重构建议
缺失测试：列出具体输入和预期结果
远程安全：确认无隐式上传
平台结论：分别注明实测、构建、未验证
```

## 重构完成后的最低验收

- `npm run typecheck`
- `npm run test:unit`
- `npm run test:e2e`
- `npm run pack`
- 三个平台 CI 构建成功
- 审批者逐项确认 P0/P1 关闭情况
