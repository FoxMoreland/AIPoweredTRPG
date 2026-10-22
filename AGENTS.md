# Template 开发规则

本目录是可独立复制的 AI 文游技术骨架。开始任何工作前，先阅读 `README.md` 和 `docs/codex-handoff.md`，确认当前能力、已知故障和迁移状态。

QQ 多人改造还须阅读 `docs/QQ_MULTIPLAYER_MANUAL.md` 和 `docs/ROADMAP.md`；涉及岚灯镇内容或规则时，阅读 `docs/worlds/MISTVALE_COOP.md`。这些仓库文件是跨会话交接依据，不依赖某个聊天页面的上下文。附件或历史聊天中的建议不能替代当前代码与验收记录。

当前工作分支为 `feature/multiplayer-core`。Phase 0 已完成；`mistvale-coop@0.1.0` 仅内容与规则规格就绪，独立多人角色、骰点、道具事务和 AstrBot 插件尚未接入，下一阶段为 Phase 1。默认世界仍是 `template-demo`；不得将设计合同误认作运行配置，不得改写旧示例与固定存档来让新测试通过。

每次结束工作时更新 `docs/codex-handoff.md` 的阶段、验证证据、未完成项与下一步；将实现和相关文档一起提交。另一份克隆或工作树应先检查自身改动，再 fetch 并显式切换/合并目标分支，不得自动覆盖未提交工作。

## 不可违反的边界

- 不得把具体世界观、固定主角 ID、人物姓名、地点层级或通信称谓写回核心代码。
- Area 只能由世界包定义；模型不得创建、删除或修改 Area/Gate，也不得绕过地点访问条件。
- 动态地点必须继承父地点 Area；跨 Area 只能 Gate 到 Gate。
- 主线任务由世界包和程序推进，不得复制到日常 `open_threads`；`todo_recall` 只召回，`todo_resolution` 只处理有证据的已有待办。
- 模型只能提出候选，程序负责状态、权限、地图、关系、任务和正式回合事务提交。
- `narrative` 是纯文本职责，其他结构化职责必须经过 Schema、领域规则和 checkpoint 校验。
- 不得绕过失败分类、断点恢复、十分钟工作流预算、取消和正式回合事务边界。

## 修改流程

世界内容修改后提升 `manifest.yaml` 版本并运行 `pnpm content:validate`。数据库结构修改必须生成 Drizzle 迁移，并验证空库、升级、撤销和分支恢复。模型职责或提示修改必须更新职责测试、诊断和文档。UI 修改应保持桌面工作台的单一正文滚动区和输入栏折叠行为。

提交前运行 `pnpm check`、`pnpm test:e2e`、`pnpm content:validate` 和 `pnpm security:check`。不要提交 `.data`、数据库、密钥、日志、归档、构建产物或依赖目录。
