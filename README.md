# AIPoweredTRPG

新版面向在本机自建世界、亲自跑团的作者。玩家通过桌面应用发送一次行动，AI 主持人和在场角色共同推进剧情，整幕写完后一次呈现。

2026 年 12 月 10 日已确定七个开发阶段与验收顺序。当前交付为重构规划，首次真实试玩安排在第三阶段，从晨星庄园 `0.14.0` 的前庭以中档开局。[新版开发总则](docs/REBUILD_CHARTER.md) · [七阶段路线与验收](docs/ROADMAP.md)

## 历史版本与发行状态

| 历史线             | 最后标记                                                                                                                                                                                                      | 用途                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| 单人技术模板 0.7.0 | [基线标签](https://github.com/FoxMoreland/AIPoweredTRPG/tree/baseline/singleplayer-v0.7.0) · [原版说明](https://github.com/FoxMoreland/AIPoweredTRPG/blob/1016aa73d185da199c6d7cea5d5528765ddbe1aa/README.md) | 回看旧引擎、运行文档和当时的设计 |
| 多人实验分支       | [历史快照](https://github.com/FoxMoreland/AIPoweredTRPG/tree/874ca89df49ab9968df3d56a9049c915704f1114)                                                                                                        | 回看旧多人实验                   |

仓库保留旧版源码供查阅，旧版停止发行，不再提供 GitHub Release。下方的启动方法、能力和路线记录均属于 0.7.0。

<details>
<summary>展开 0.7.0 历史文档</summary>

一个本地优先、与具体世界观解耦的 AI 文字冒险技术骨架。

项目负责保存和校验游戏事实、地图、人物、关系、记忆、任务、通信、回合与存档；具体名称、角色、地点和剧情由可替换的世界包提供。目标不是把模型输出直接当作游戏状态，而是让模型提出候选，由程序掌握规则、权限和正式事务提交。

> 当前版本：`0.7.0`
>
> 开发阶段：可运行的技术模板，尚未达到面向普通玩家的稳定发行版本。

## 当前能力

- 本机 Fastify API、React 桌面工作台和 SQLite 权威状态。
- 15 项模型职责，包括意图、检索、导演、NPC、地点、叙事、连续性、剧情覆盖、记忆和待办处理。
- OpenAI-compatible 与 Anthropic-compatible 模型协议；每项职责可独立配置主模型和备用模型。
- 结构化输出 Schema 校验、一次受控修复、失败分类、职责级 checkpoint、取消和断点恢复。
- Area/Gate 地图规则、访问条件、动态地点和地点档案。
- NPC 正典、人物声纹、知识边界、五维关系和动态人物建档。
- 分层记忆、主线任务与日常待办分离、剧情历史、撤销、分支和存档导入导出。
- 通信系统、延迟回复、主动通信和知识安全上下文。
- 模型调用诊断、脱敏错误、Token 和耗时记录。

仓库自带中性示例世界 `content/worlds/template-demo`，用于验证完整技术链路。创建实际游戏时，通常只需要新增或替换 `content/worlds` 下的世界包。

## 核心原则

- 模型只能提出候选，程序负责状态、地图、权限、关系、任务和正式回合提交。
- `narrative` 只返回纯文本；其他结构化职责必须经过 Schema、领域规则和 checkpoint 校验。
- Area 只能由世界包定义。模型不能创建、删除或修改 Area/Gate。
- 动态地点继承父地点 Area；跨 Area 移动只能 Gate 到 Gate。
- 主线任务由世界包和程序推进，不复制到日常 `open_threads`。
- 模型调用不持有数据库事务；验证通过后才在短事务中提交权威状态。
- 正文生成、扩写和硬性校验共享十分钟工作流预算，并支持一次限时延长。

## 技术结构

```text
apps/web          React 19 + Vite 7 桌面工作台
apps/server       Fastify 5 本机 API、回合编排与运行时服务
packages/domain   公共 Schema、类型和领域规则
packages/database SQLite、Drizzle 迁移与仓储
packages/ai       模型协议适配和结构化输出处理
packages/content  世界包加载、解析和交叉引用校验
packages/memory   记忆、待办召回和提案校验
content/worlds    可运行世界包
```

生产模式由 Server 托管 Web 构建结果。服务默认只绑定 `127.0.0.1`，浏览器无法直接读取数据库或模型密钥。

## 环境要求

- Windows 10/11（当前启动器为 Windows 批处理脚本）
- Node.js `>=22.12.0 <25`
- pnpm `>=10`

仓库锁定的包管理器版本为 pnpm `11.15.0`。

## 快速开始

```powershell
git clone https://github.com/FoxofCAUC/AIPoweredTRPG.git
cd AIPoweredTRPG
pnpm install --frozen-lockfile
pnpm check
pnpm content:validate
./Start_Game.bat
```

启动器会检查 Node.js 和 pnpm 版本、复用已有有效实例、寻找可用端口，并在服务健康后打开页面。默认 Web 地址为 `http://127.0.0.1:5173`。

首次启动会在 `apps/server/.data` 创建本地数据库和运行文件。该目录以及模型密钥、日志和归档都已被 Git 忽略。

## 配置模型

应用可以在“模型设置”页面保存多套模型方案，并为每项职责分别设置协议、端点、模型、结构化输出模式和备用模型。方案和本机加密密钥保存在 `.data` 中，不会提交到仓库。

也可以复制 `.env.example` 为 `.env`，使用以下旧版单模型后备项：

```dotenv
AI_BASE_URL=
AI_API_KEY=
AI_MODEL=
```

这三项必须全部填写或全部留空。未配置模型时，服务和世界包仍可启动、浏览和校验，但不能执行真实 AI 回合。

## 创建世界包

1. 复制 `content/templates/world` 到 `content/worlds/<world-id>`。
2. 填写 `manifest.yaml`、`campaign.yaml`、`characters.yaml`、`dossiers.yaml` 和 Lore。
3. 在战役中定义 Area、地点、Gate、主角、NPC、剧情任务和场景。
4. 修改世界内容后提升 `manifest.yaml` 的版本。
5. 运行 `pnpm content:validate`。

详细格式和约束见 [世界包文档](docs/WORLD_PACKAGE.md)。

## 开发与验证

```powershell
pnpm dev               # 启动 Server 与 Web 开发服务
pnpm check             # lint、格式、类型、模板测试、内容校验和构建
pnpm test:e2e          # 模板复制与入口完整性验收
pnpm content:validate  # 校验全部世界包
pnpm security:check    # 审计生产依赖
pnpm data:diagnose     # 检查数据库、迁移、归档和数据根
```

提交前应运行：

```powershell
pnpm check
pnpm test:e2e
pnpm content:validate
pnpm security:check
```

## 当前开发阶段

当前仓库是从较完整的游戏项目抽离出的世界无关模板，已经具备可启动、可构建、可校验的技术基线。默认示例世界、空库迁移、生产构建和模板验收均可运行。

现阶段重点是提高“复制模板后只替换世界包即可得到新游戏”的可靠性，而不是扩充某个具体世界的剧情内容。核心事务边界、Area/Gate 权威规则、模型职责和本地数据安全已基本稳定，面向发行的内容、安装体验和自动化覆盖仍在完善。

## 已知问题与限制

- 默认 `pnpm test` 当前只运行可独立复制的模板验收。仓库中保留的部分历史单元测试仍引用已抽离的旧世界夹具，需要逐步迁移到 `template-demo` 后才能纳入默认门禁。
- `pnpm test:e2e` 当前验证模板入口与必要文件，不会自动配置真实模型，也不执行完整交互式 AI 回合。
- Windows 启动器已实现；macOS/Linux 尚无同等的一键启动脚本，可使用 `pnpm dev` 手动启动。
- 世界包展示配置尚未在前端所有页面完全统一，部分内部兼容键仍使用 `telex`。
- NPC 自主模拟、支线任务、更多区域、向量检索和完整发行内容仍属于后续开发。
- 真实模型效果、费用和延迟取决于使用者选择的模型服务与端点兼容性。

## 近期路线图

- 将历史测试夹具迁移为中性 `template-demo`，扩大默认测试覆盖。
- 增加“复制到临时目录并仅替换世界包”的自动验收。
- 统一前端所有页面对世界展示配置的读取。
- 完善跨平台启动与首次模型配置引导。
- 继续开发 NPC 自主模拟、支线任务和多区域内容，但不改变权威规则边界。

更详细的规划见 [ROADMAP](docs/ROADMAP.md)，架构说明见 [ARCHITECTURE](docs/ARCHITECTURE.md)，当前交接状态见 [codex-handoff](docs/codex-handoff.md)。

## 数据与安全

- 不要提交 `.env`、`.data`、SQLite、模型配置、密钥、日志、归档、`node_modules`、`dist`、覆盖率或 Playwright 报告。
- 模型方案 API 不返回 API Key；错误和调用诊断必须脱敏。
- 外部模型会收到完成对应职责所需的上下文。配置第三方端点前，请自行确认其隐私政策和数据处理方式。
- 默认服务仅允许配置的本机回环页面访问，不应暴露到局域网或公网。

安全与隐私设计详见 [PRIVACY](docs/PRIVACY.md)。

## 参与开发

开始修改前请阅读 [AGENTS.md](AGENTS.md)、[开发指导](docs/DEVELOPMENT_GUIDE.md) 和 [交接文档](docs/codex-handoff.md)。修改数据库结构必须生成新的 Drizzle 迁移；修改模型职责或提示时必须同步更新职责测试、诊断和文档。

</details>

## 许可证

本仓库目前尚未指定开源许可证。源码公开不等于授予复制、修改或再分发许可；如计划接受外部贡献或允许复用，应在后续版本中选择并加入明确的 `LICENSE`。
